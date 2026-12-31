//! Provider-native auto-merge. No direct/manual merge fallback or stack cascade.
//! The user-confirmed URL, viewer, revision and armed state are checked again at
//! the write boundary. Provider authorization and branch protection remain authoritative.
use crate::error::{AppError, AppResult};
use crate::forge::{glab, gitlab, remote_authority, remote_path, is_safe_authority};
use crate::github::{gh_lens_slug, lens_remote};
use crate::github::runner::{gh_host_for_repo, run_gh_on_host, GH_NETWORK_TIMEOUT};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoMergeTarget {
    provider: String,
    lens: String,
    number: u64,
    url: String,
    viewer: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoMergeState {
    pub enabled: bool,
    pub can_enable: bool,
    pub can_disable: bool,
    pub status: String,
    pub pipeline_status: String,
    pub state: String,
    pub head_sha: String,
    pub request_key: String,
    pub url: String,
    pub viewer: String,
    pub id: String,
}

fn refused(message: &str) -> AppError {
    AppError::InvalidArgument(message.into())
}

fn required<'a>(v: &'a Value, field: &str) -> AppResult<&'a str> {
    v[field].as_str().filter(|s| !s.is_empty())
        .ok_or_else(|| refused("Auto-merge state is incomplete; refresh the request"))
}

fn boolean(v: &Value, field: &str) -> AppResult<bool> {
    v[field].as_bool().ok_or_else(|| refused("Auto-merge state or permission is unavailable"))
}

fn decode(body: &str) -> AppResult<Value> {
    let v: Value = serde_json::from_str(body).map_err(|_| refused("Could not read auto-merge state"))?;
    if v.get("errors").is_some_and(|e| !e.as_array().is_some_and(Vec::is_empty))
        || v["status"] == "error"
    {
        return Err(refused("The provider rejected auto-merge; inspect the request on the provider"));
    }
    Ok(v)
}

fn validate_target(target: &AutoMergeTarget, number: u64, url: &str, viewer: &str) -> AppResult<()> {
    if number == 0 || target.number != number || target.url != url || target.viewer.is_empty()
        || !target.viewer.eq_ignore_ascii_case(viewer)
    {
        return Err(refused("Auto-merge target or signed-in account changed; refresh the request"));
    }
    Ok(())
}

fn github_state(target: &AutoMergeTarget, data: &Value) -> AppResult<AutoMergeState> {
    let viewer = required(&data["viewer"], "login")?;
    let pr = &data["repository"]["pullRequest"];
    let url = required(pr, "url")?;
    validate_target(target, pr["number"].as_u64().unwrap_or_default(), url, viewer)?;
    let state = required(pr, "state")?;
    let status = required(pr, "mergeStateStatus")?;
    let enabled = !pr.get("autoMergeRequest").ok_or_else(|| refused("Auto-merge state unavailable"))?.is_null();
    let request_key = if enabled { required(&pr["autoMergeRequest"], "enabledAt")?.to_string() } else { String::new() };
    let can_enable = boolean(pr, "viewerCanEnableAutoMerge")?;
    let can_disable = boolean(pr, "viewerCanDisableAutoMerge")?;
    Ok(AutoMergeState {
        enabled,
        can_enable: !enabled && state == "OPEN" && !boolean(pr, "isDraft")? && can_enable,
        can_disable: enabled && state == "OPEN" && can_disable,
        status: status.into(),
        pipeline_status: String::new(),
        state: state.into(),
        head_sha: required(pr, "headRefOid")?.into(),
        request_key,
        url: url.into(),
        viewer: viewer.into(),
        id: required(pr, "id")?.into(),
    })
}

fn gitlab_state(target: &AutoMergeTarget, mr: &Value, viewer: &str) -> AppResult<AutoMergeState> {
    let url = required(mr, "web_url")?;
    validate_target(target, mr["iid"].as_u64().unwrap_or_default(), url, viewer)?;
    let state = match required(mr, "state")? { "opened" => "OPEN", "merged" => "MERGED", _ => "CLOSED" };
    let status = required(mr, "detailed_merge_status")?;
    let pipeline = mr["head_pipeline"]["status"].as_str().unwrap_or_default();
    let enabled = boolean(mr, "merge_when_pipeline_succeeds")?;
    // Only documented waiting checks. If GitLab cannot tell us the server state,
    // the unavailable option stays unavailable rather than attempting a merge.
    let waiting = matches!(status, "ci_still_running" | "ci_must_pass" | "not_approved"
        | "discussions_not_resolved" | "status_checks_must_pass" | "security_policy_violations"
        | "policies_denied" | "merge_time");
    let permitted = boolean(&mr["user"], "can_merge")?;
    let draft = mr["draft"].as_bool().or_else(|| mr["work_in_progress"].as_bool())
        .ok_or_else(|| refused("GitLab could not determine draft state"))?;
    let id = mr["id"].as_u64().ok_or_else(|| refused("GitLab MR identity unavailable"))?.to_string();
    let request_key = if enabled { required(mr, "updated_at")?.to_string() } else { String::new() };
    Ok(AutoMergeState {
        enabled,
        can_enable: !enabled && state == "OPEN" && !draft && permitted && waiting,
        can_disable: enabled && state == "OPEN" && permitted,
        status: status.into(),
        pipeline_status: pipeline.into(),
        state: state.into(),
        head_sha: required(mr, "sha")?.into(),
        request_key,
        url: url.into(),
        viewer: viewer.into(),
        id,
    })
}

struct Route {
    host: String,
    slug: String,
    gitlab: bool,
}

async fn route(repo: &str, target: &AutoMergeTarget) -> AppResult<Route> {
    let remote = lens_remote(Some(&target.lens))?;
    let raw = crate::git::runner::run_git(Some(repo), &["remote", "get-url", remote], crate::git::runner::DEFAULT_TIMEOUT).await?;
    let url = raw.stdout_lossy();
    let url = url.trim();
    let host = remote_authority(url).filter(|h| is_safe_authority(h))
        .ok_or_else(|| refused("Auto-merge remote host unavailable"))?;
    if target.provider == "github" {
        let gh_host = gh_host_for_repo(repo).await.ok_or_else(|| refused("GitHub account unavailable"))?;
        if !gh_host.eq_ignore_ascii_case(&host) {
            return Err(refused("Auto-merge requires a matching authenticated repository host"));
        }
        let slug = gh_lens_slug(repo, Some(&target.lens)).await?;
        if remote_path(url).as_deref() != Some(slug.as_str()) {
            return Err(refused("The repository remote changed; refresh the request"));
        }
        Ok(Route { host, slug, gitlab: false })
    } else if target.provider == "gitlab" && target.lens == "origin" {
        if !matches!(super::detect_non_github(repo).await, Some((super::model::Provider::GitLab, _))) {
            return Err(refused("GitLab repository identity unavailable"));
        }
        let slug = gitlab::project_path(repo).await?;
        if remote_path(url).as_deref() != Some(slug.as_str()) {
            return Err(refused("The repository remote changed; refresh the request"));
        }
        Ok(Route { host, slug, gitlab: true })
    } else {
        Err(refused("Native auto-merge is unsupported for this provider"))
    }
}

const GH_STATE: &str = "query($owner:String!,$name:String!,$number:Int!){viewer{login} repository(owner:$owner,name:$name){nameWithOwner pullRequest(number:$number){id number url headRefOid state isDraft mergeStateStatus viewerCanEnableAutoMerge viewerCanDisableAutoMerge autoMergeRequest{enabledAt}}}}";
const GH_ENABLE: &str = "mutation($id:ID!,$method:PullRequestMergeMethod!,$sha:GitObjectID!){enablePullRequestAutoMerge(input:{pullRequestId:$id,mergeMethod:$method,expectedHeadOid:$sha}){pullRequest{id}}}";
const GH_DISABLE: &str = "mutation($id:ID!){disablePullRequestAutoMerge(input:{pullRequestId:$id}){pullRequest{id}}}";

async fn gh(repo: &str, route: &Route, args: &[&str]) -> AppResult<Value> {
    let mut argv = vec!["api", "graphql", "--hostname", route.host.as_str()];
    argv.extend_from_slice(args);
    let out = run_gh_on_host(Some(repo), Some(&route.host), &argv, GH_NETWORK_TIMEOUT).await?;
    decode(&out.stdout_lossy())
}

async fn gl(route: &Route, args: &[&str]) -> AppResult<Value> {
    let out = glab::run_glab_api_for_repo_host(&route.host, args, glab::GLAB_NETWORK_TIMEOUT).await?;
    // GitLab cancellation can return an empty success body. Only readback
    // determines that it actually canceled; nonempty service errors still fail.
    let body = out.stdout_lossy();
    if body.trim().is_empty() {
        Ok(Value::Null)
    } else {
        decode(&body)
    }
}

fn gl_endpoint(route: &Route, number: u64) -> String {
    format!("projects/{}/merge_requests/{number}", gitlab::encode_project(&route.slug))
}

async fn read(repo: &str, route: &Route, target: &AutoMergeTarget) -> AppResult<AutoMergeState> {
    if route.gitlab {
        let user = gl(route, &["user"]).await?;
        let mr = gl(route, &[&gl_endpoint(route, target.number)]).await?;
        gitlab_state(target, &mr, required(&user, "username")?)
    } else {
        let (owner, name) = route.slug.split_once('/').ok_or_else(|| refused("Invalid GitHub repository"))?;
        let value = gh(repo, route, &[
            "-f", &format!("query={GH_STATE}"), "-f", &format!("owner={owner}"),
            "-f", &format!("name={name}"), "-F", &format!("number={}", target.number),
        ]).await?;
        let data = &value["data"];
        if !required(&data["repository"], "nameWithOwner")?.eq_ignore_ascii_case(&route.slug) {
            return Err(refused("GitHub repository identity changed"));
        }
        github_state(target, data)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AutoMergeChange {
    target: AutoMergeTarget,
    enable: bool,
    strategy: String,
    delete_branch: bool,
    head_sha: String,
    request_key: String,
}

fn check_change(change: &AutoMergeChange, current: &AutoMergeState) -> AppResult<()> {
    if !matches!(change.head_sha.len(), 40 | 64) || !change.head_sha.bytes().all(|b| b.is_ascii_hexdigit())
        || change.head_sha != current.head_sha || change.request_key != current.request_key
    {
        return Err(refused("The auto-merge state or revision changed; refresh and confirm again"));
    }
    if (change.enable && !current.can_enable) || (!change.enable && !current.can_disable) {
        return Err(refused("Auto-merge is no longer eligible or permitted"));
    }
    Ok(())
}

#[tauri::command]
pub async fn forge_pr_auto_merge_state(repo_path: String, target: AutoMergeTarget) -> AppResult<AutoMergeState> {
    let route = route(&repo_path, &target).await?;
    read(&repo_path, &route, &target).await
}

#[tauri::command]
pub async fn forge_pr_set_auto_merge(repo_path: String, change: AutoMergeChange) -> AppResult<AutoMergeState> {
    let route = route(&repo_path, &change.target).await?;
    let fresh = read(&repo_path, &route, &change.target).await?;
    check_change(&change, &fresh)?;
    if route.gitlab {
        let endpoint = gl_endpoint(&route, change.target.number);
        if change.enable {
            let squash = match change.strategy.as_str() { "merge" => false, "squash" => true, _ => return Err(refused("Unsupported GitLab auto-merge strategy")) };
            // Set the MR attributes as in manual merge, so persisted defaults cannot
            // silently override the user's squash/delete decision. Never fall back.
            gl(&route, &["--method", "PUT", &endpoint, "-f", &format!("squash={squash}"), "-f", &format!("remove_source_branch={}", change.delete_branch)]).await?;
            let again = read(&repo_path, &route, &change.target).await?;
            check_change(&change, &again)?;
            gl(&route, &["--method", "PUT", &format!("{endpoint}/merge"), "-f", "auto_merge=true", "-f", "merge_when_pipeline_succeeds=true", "-f", &format!("sha={}", change.head_sha), "-f", &format!("squash={squash}"), "-f", &format!("should_remove_source_branch={}", change.delete_branch)]).await?;
        } else {
            gl(&route, &["--method", "POST", &format!("{endpoint}/cancel_merge_when_pipeline_succeeds")]).await?;
        }
    } else {
        if change.enable {
            let method = match change.strategy.as_str() { "merge" => "MERGE", "squash" => "SQUASH", "rebase" => "REBASE", _ => return Err(refused("Unsupported GitHub auto-merge strategy")) };
            if change.delete_branch { return Err(refused("GitHub controls auto-merge branch deletion in repository settings")); }
            let result = gh(&repo_path, &route, &["-f", &format!("query={GH_ENABLE}"), "-f", &format!("id={}", fresh.id), "-f", &format!("method={method}"), "-f", &format!("sha={}", change.head_sha)]).await?;
            if result["data"]["enablePullRequestAutoMerge"]["pullRequest"]["id"].as_str() != Some(fresh.id.as_str()) { return Err(refused("Auto-merge request outcome unverified; refresh before retrying")); }
        } else {
            let result = gh(&repo_path, &route, &["-f", &format!("query={GH_DISABLE}"), "-f", &format!("id={}", fresh.id)]).await?;
            if result["data"]["disablePullRequestAutoMerge"]["pullRequest"]["id"].as_str() != Some(fresh.id.as_str()) { return Err(refused("Auto-merge cancel outcome unverified; refresh before retrying")); }
        }
    }
    // No optimistic success. A server may complete an authorized merge between
    // the mutation and this read; report the actual final state instead.
    let after = read(&repo_path, &route, &change.target).await?;
    if after.id != fresh.id || (after.state == "OPEN" && after.enabled != change.enable) {
        return Err(refused("Auto-merge outcome could not be confirmed; refresh before retrying"));
    }
    Ok(after)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn target() -> AutoMergeTarget { AutoMergeTarget { provider: "github".into(), lens: "origin".into(), number: 42, url: "https://github.com/demo/repo/pull/42".into(), viewer: "me".into() } }
    fn data() -> Value { json!({"viewer":{"login":"me"},"repository":{"pullRequest":{"id":"PR42","number":42,"url":target().url,"headRefOid":"a".repeat(40),"state":"OPEN","isDraft":false,"mergeStateStatus":"BLOCKED","viewerCanEnableAutoMerge":true,"viewerCanDisableAutoMerge":false,"autoMergeRequest":null}}}) }
    #[test]
    fn exact_identity_permission_and_revision() {
        let mut d=data(); let target=target();
        let state=github_state(&target,&d).unwrap();
        assert!(state.can_enable);
        let mut change=AutoMergeChange{target:target.clone(),enable:true,strategy:"squash".into(),delete_branch:false,head_sha:"a".repeat(40),request_key:String::new()};
        assert!(check_change(&change,&state).is_ok());
        change.head_sha="b".repeat(40); assert!(check_change(&change,&state).is_err());
        d["viewer"]["login"]=json!("other"); assert!(github_state(&target,&d).is_err());
        d["viewer"]["login"]=json!("me"); d["repository"]["pullRequest"]["viewerCanEnableAutoMerge"]=json!(false);
        assert!(!github_state(&target,&d).unwrap().can_enable);
        d["repository"]["pullRequest"]["url"]=json!("https://github.com/other/repo/pull/42"); assert!(github_state(&target,&d).is_err());
    }
    #[test]
    fn gitlab_waiting_permission_and_unavailable_state() {
        let target = AutoMergeTarget {
            provider: "gitlab".into(), url: "https://gitlab.example/demo/repo/-/merge_requests/42".into(), ..target()
        };
        let mut mr = json!({
            "iid":42,"id":420,"web_url":target.url,"state":"opened",
            "detailed_merge_status":"not_approved","merge_when_pipeline_succeeds":false,
            "draft":false,"user":{"can_merge":true},"sha":"a".repeat(40),"updated_at":"time"
        });
        assert!(gitlab_state(&target,&mr,"me").unwrap().can_enable);
        mr["detailed_merge_status"]=json!("conflict");
        assert!(!gitlab_state(&target,&mr,"me").unwrap().can_enable);
        mr["merge_when_pipeline_succeeds"]=json!(true);
        assert!(gitlab_state(&target,&mr,"me").unwrap().can_disable);
        mr["user"]["can_merge"]=json!(false);
        assert!(!gitlab_state(&target,&mr,"me").unwrap().can_disable);
        mr["merge_when_pipeline_succeeds"]=Value::Null;
        assert!(gitlab_state(&target,&mr,"me").is_err());
    }

    #[test]
    fn native_cancel_detects_replaced_request_and_errors() {
        let mut d=data(); let target=target(); d["repository"]["pullRequest"]["viewerCanDisableAutoMerge"]=json!(true);
        d["repository"]["pullRequest"]["autoMergeRequest"]=json!({"enabledAt":"new"});
        let state=github_state(&target,&d).unwrap(); assert!(!state.can_enable && state.can_disable);
        let mut change=AutoMergeChange{target,enable:false,strategy:String::new(),delete_branch:false,head_sha:"a".repeat(40),request_key:"old".into()};
        assert!(check_change(&change,&state).is_err()); change.request_key="new".into(); assert!(check_change(&change,&state).is_ok());
        let mut sha256_state = state; sha256_state.head_sha = "b".repeat(64);
        change.head_sha = sha256_state.head_sha.clone(); assert!(check_change(&change, &sha256_state).is_ok());
        sha256_state.head_sha = "b".repeat(12); change.head_sha = sha256_state.head_sha.clone();
        assert!(check_change(&change, &sha256_state).is_err());
        assert!(decode(r#"{"data":{},"errors":[{"message":"Denied"}]}"#).is_err());
        assert!(decode(r#"{"status":"error","message":"Denied"}"#).is_err());
    }
}
