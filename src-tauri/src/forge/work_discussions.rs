//! Compact, viewer-scoped discussion metadata for MR/PR rows.
//! These count the same published file-anchored review threads as Review Detail,
//! not conversation comments, individual replies, approvals, or system notes.
//! A bounded partial read is unknown. No per-row full discussion/body reads.
use serde::Serialize;
use serde_json::Value;

use super::{gitlab_work::gitlab_work_hosts, glab, model::Provider};
use crate::{
    error::{AppError, AppResult},
    github::{
        auth::gh_work_hosts,
        runner::{gh_auth_epoch, run_gh_on_host, GH_NETWORK_TIMEOUT},
    },
};

const BATCH_LIMIT: usize = 8;

#[derive(Debug, PartialEq, Eq)]
struct Target {
    url: String,
    project: String,
    number: u64,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct WorkDiscussionCount {
    url: String,
    count: u64,
}

fn target(url: &str, provider: Provider, host: &str) -> Option<Target> {
    let parsed = tauri::Url::parse(url).ok()?;
    if !matches!(parsed.scheme(), "https" | "http")
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.query().is_some()
        || parsed.fragment().is_some()
        || !super::remote_authority(url)?.eq_ignore_ascii_case(host)
    {
        return None;
    }
    let path = parsed.path().strip_prefix('/')?.trim_end_matches('/');
    let (project, number) = match provider {
        Provider::GitHub => path.split_once("/pull/")?,
        Provider::GitLab => path.split_once("/-/merge_requests/")?,
        Provider::Bitbucket => return None,
    };
    let (owner, repo) = project.rsplit_once('/')?;
    if provider == Provider::GitHub && owner.contains('/') {
        return None;
    }
    super::validate_owner(owner).ok()?;
    super::validate_repo_name(repo).ok()?;
    if number.is_empty() || !number.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let number = number.parse::<u64>().ok().filter(|n| *n > 0)?;
    Some(Target { url: url.into(), project: project.into(), number })
}

fn query(provider: Provider, targets: &[Target]) -> String {
    let mut fields = match provider {
        Provider::GitHub => "viewer { login } ".to_owned(),
        Provider::GitLab => "currentUser { username id } ".to_owned(),
        Provider::Bitbucket => return String::new(),
    };
    for (i, target) in targets.iter().enumerate() {
        let project = Value::String(target.project.clone());
        match provider {
            Provider::GitHub => {
                let (owner, name) = target.project.split_once('/').expect("validated project");
                let owner = Value::String(owner.into());
                let name = Value::String(name.into());
                // The first comment owns the thread; a pending reply doesn't
                // remove an already-submitted thread. Read state only.
                fields.push_str(&format!(
                    "slot{i}: repository(owner:{owner},name:{name}) {{ nameWithOwner pullRequest(number:{}) {{ number reviewThreads(first:100) {{ pageInfo {{ hasNextPage }} nodes {{ id comments(first:1) {{ nodes {{ pullRequestReview {{ state }} }} }} }} }} }} }} ",
                    target.number
                ));
            }
            Provider::GitLab => {
                // REST detail counts discussions with at least one non-system
                // positioned note. The metadata selection mirrors that test;
                // a capped unpositioned prefix cannot prove absence.
                fields.push_str(&format!(
                    "slot{i}: project(fullPath:{project}) {{ fullPath mergeRequest(iid:\"{}\") {{ iid discussions(first:20) {{ pageInfo {{ hasNextPage }} nodes {{ id notes(first:2) {{ pageInfo {{ hasNextPage }} nodes {{ system position {{ __typename }} }} }} }} }} }} }} ",
                    target.number
                ));
            }
            Provider::Bitbucket => unreachable!(),
        }
    }
    format!("query {{ {fields} }}")
}

fn complete_nodes(connection: &Value) -> Option<&Vec<Value>> {
    if connection.pointer("/pageInfo/hasNextPage")?.as_bool()? {
        return None;
    }
    connection.get("nodes")?.as_array()
}

fn github_count(pr: &Value) -> Option<u64> {
    let threads = complete_nodes(pr.get("reviewThreads")?)?;
    let mut seen = std::collections::HashSet::new();
    let mut count = 0;
    for thread in threads {
        let id = thread.get("id")?.as_str()?;
        if id.is_empty() || !seen.insert(id) {
            return None;
        }
        let notes = thread.pointer("/comments/nodes")?.as_array()?;
        if notes.len() != 1 {
            return None;
        }
        let state = notes[0].pointer("/pullRequestReview/state")?.as_str()?;
        match state {
            "PENDING" => {}
            "APPROVED" | "COMMENTED" | "CHANGES_REQUESTED" | "DISMISSED" => count += 1,
            // An unrecognized or missing owning review is not proof.
            _ => return None,
        }
    }
    Some(count)
}

fn gitlab_count(mr: &Value) -> Option<u64> {
    let discussions = complete_nodes(mr.get("discussions")?)?;
    let mut seen = std::collections::HashSet::new();
    let mut count = 0;
    for discussion in discussions {
        let id = discussion.get("id")?.as_str()?;
        if id.is_empty() || !seen.insert(id) {
            return None;
        }
        let notes = discussion.get("notes")?;
        let nodes = notes.get("nodes")?.as_array()?;
        let mut positioned = false;
        for note in nodes {
            if !note.get("system")?.as_bool()? {
                let position = note.get("position")?;
                if position.is_object() {
                    positioned = true;
                } else if !position.is_null() {
                    return None;
                }
            }
        }
        if positioned {
            count += 1;
        } else if notes.pointer("/pageInfo/hasNextPage")?.as_bool()? {
            return None;
        }
    }
    Some(count)
}

fn parse(
    response: &Value,
    provider: Provider,
    login: &str,
    account_id: Option<&str>,
    targets: &[Target],
) -> Vec<WorkDiscussionCount> {
    // Failed/partial GraphQL data cannot prove a complete thread count.
    if response.get("errors").is_some_and(|errors| {
        errors.as_array().is_none_or(|entries| !entries.is_empty())
    }) {
        return Vec::new();
    }
    let Some(data) = response.get("data") else { return Vec::new() };
    let viewer_matches = match provider {
        Provider::GitHub => data.pointer("/viewer/login").and_then(Value::as_str)
            .is_some_and(|actual| actual.eq_ignore_ascii_case(login)),
        Provider::GitLab => {
            data.pointer("/currentUser/username").and_then(Value::as_str) == Some(login)
                && account_id.is_some_and(|id| {
                    data.pointer("/currentUser/id").and_then(Value::as_str)
                        == Some(format!("gid://gitlab/User/{id}").as_str())
                })
        }
        Provider::Bitbucket => false,
    };
    if !viewer_matches {
        return Vec::new();
    }
    targets.iter().enumerate().filter_map(|(i, target)| {
        let slot = data.get(format!("slot{i}"))?;
        let count = match provider {
            Provider::GitHub => {
                if !slot.get("nameWithOwner")?.as_str()?.eq_ignore_ascii_case(&target.project) {
                    return None;
                }
                let pr = slot.get("pullRequest")?;
                if pr.get("number")?.as_u64()? != target.number { return None; }
                github_count(pr)?
            }
            Provider::GitLab => {
                if slot.get("fullPath")?.as_str()? != target.project { return None; }
                let mr = slot.get("mergeRequest")?;
                if mr.get("iid")?.as_str()?.parse::<u64>().ok()? != target.number { return None; }
                gitlab_count(mr)?
            }
            Provider::Bitbucket => return None,
        };
        Some(WorkDiscussionCount { url: target.url.clone(), count })
    }).collect()
}

/// One bounded, host/account-pinned metadata batch. A missing row is unknown,
/// including older GitLab schema, unsupported Bitbucket, limits or permission
/// errors. GraphQL selects only identities, booleans and review state.
#[tauri::command]
pub async fn forge_work_discussion_counts(
    provider: Provider,
    host: String,
    login: String,
    account_id: Option<String>,
    urls: Vec<String>,
) -> AppResult<Vec<WorkDiscussionCount>> {
    if urls.len() > BATCH_LIMIT {
        return Err(AppError::InvalidArgument("Too many review discussion summaries.".into()));
    }
    if login.is_empty() || !super::is_safe_authority(&host) {
        return Ok(Vec::new());
    }
    let configured = match provider {
        Provider::GitHub => gh_work_hosts().await,
        Provider::GitLab => gitlab_work_hosts().await,
        Provider::Bitbucket => return Ok(Vec::new()),
    };
    if !configured.iter().any(|h| h.eq_ignore_ascii_case(&host)) {
        return Ok(Vec::new());
    }
    let mut seen = std::collections::HashSet::new();
    let targets: Vec<_> = urls.iter().filter(|url| seen.insert(*url))
        .filter_map(|url| target(url, provider, &host)).collect();
    if targets.is_empty() {
        return Ok(Vec::new());
    }
    // GitLab's GraphQL complexity limit is lower; two slots per call, not one
    // full discussion request per visible MR. Both calls remain cheap metadata.
    let chunk = if provider == Provider::GitLab { 2 } else { 4 };
    let mut counts = Vec::new();
    let epoch = gh_auth_epoch();
    for batch in targets.chunks(chunk) {
        let field = format!("query={}", query(provider, batch));
        let raw = match provider {
            Provider::GitHub => run_gh_on_host(None, Some(&host), &["api", "--hostname", &host, "graphql", "-f", &field], GH_NETWORK_TIMEOUT)
                .await.map(|out| out.stdout_lossy()),
            Provider::GitLab => glab::run_glab_api_for_host(&host, &["graphql", "-f", &field], glab::GLAB_NETWORK_TIMEOUT)
                .await.map(|out| out.stdout_lossy()),
            Provider::Bitbucket => unreachable!(),
        };
        if let Ok(raw) = raw {
            if let Ok(response) = serde_json::from_str::<Value>(&raw) {
                counts.extend(parse(&response, provider, &login, account_id.as_deref(), batch));
            }
        }
    }
    if provider == Provider::GitHub && epoch != gh_auth_epoch() {
        counts.clear();
    }
    Ok(counts)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn connection(nodes: Value, next: bool) -> Value {
        json!({"pageInfo":{"hasNextPage":next},"nodes":nodes})
    }
    #[test]
    fn github_counts_only_posted_thread_roots_not_replies_or_ordinary_comments() {
        let thread = |id, state| json!({"id":id,"comments":{"nodes":[{"pullRequestReview":{"state":state}}]}});
        let threads = json!([thread("a","APPROVED"),thread("b","PENDING"),thread("c","COMMENTED")]);
        let pr = json!({"reviewThreads":connection(threads.clone(),false),"comments":{"totalCount":99}});
        assert_eq!(github_count(&pr), Some(2));
        assert_eq!(github_count(&json!({"reviewThreads":connection(threads,true)})),None);
        assert_eq!(github_count(&json!({"reviewThreads":connection(json!([]),false)})),Some(0));
    }
    #[test]
    fn gitlab_counts_positioned_non_system_discussions_not_notes_and_requires_complete_absence() {
        let note = |system, positioned| json!({"system":system,"position":if positioned { json!({"__typename":"DiffPosition"}) } else { Value::Null }});
        let discussion = |id, nodes, next| json!({"id":id,"notes":connection(nodes,next)});
        let discussions = json!([
            discussion("a",json!([note(false,true),note(false,false)]),true),
            discussion("b",json!([note(true,true),note(false,false)]),false),
            discussion("c",json!([note(false,false),note(false,true)]),false)
        ]);
        assert_eq!(gitlab_count(&json!({"discussions":connection(discussions.clone(),false)})),Some(2));
        assert_eq!(gitlab_count(&json!({"discussions":connection(discussions,true)})),None);
        assert_eq!(gitlab_count(&json!({"discussions":connection(json!([discussion("d",json!([note(false,false)]),true)]),false)})),None);
    }
    #[test]
    fn host_provider_and_identity_checked_before_count() {
        let u = "https://github.example.test/team/repo/pull/7";
        let t = target(u,Provider::GitHub,"github.example.test").unwrap();
        assert!(target(u,Provider::GitHub,"elsewhere.test").is_none());
        assert!(target(u,Provider::GitLab,"github.example.test").is_none());
        assert!(target("https://user@github.example.test/team/repo/pull/7",Provider::GitHub,"github.example.test").is_none());
        let rows = [t];
        let response = json!({"data":{"viewer":{"login":"viewer"},"slot0":{"nameWithOwner":"team/repo","pullRequest":{"number":7,"reviewThreads":connection(json!([]),false)}}}});
        assert_eq!(parse(&response,Provider::GitHub,"viewer",None,&rows),vec![WorkDiscussionCount{url:u.into(),count:0}]);
        assert!(parse(&response,Provider::GitHub,"other",None,&rows).is_empty());
        let mut wrong = response.clone();
        wrong["data"]["slot0"]["pullRequest"]["number"] = json!(8);
        assert!(parse(&wrong,Provider::GitHub,"viewer",None,&rows).is_empty());
        let mut partial=response;
        partial["errors"]=json!([{"message":"partial"}]);
        assert!(parse(&partial,Provider::GitHub,"viewer",None,&rows).is_empty());
    }
    #[test]
    fn gitlab_viewer_id_not_only_username() {
        let url="https://git.example.test/team/sub/repo/-/merge_requests/5";
        let rows=[target(url,Provider::GitLab,"git.example.test").unwrap()];
        let response=json!({"data":{"currentUser":{"username":"viewer","id":"gid://gitlab/User/42"},"slot0":{"fullPath":"team/sub/repo","mergeRequest":{"iid":"5","discussions":connection(json!([]),false)}}}});
        assert_eq!(parse(&response,Provider::GitLab,"viewer",Some("42"),&rows).len(),1);
        assert!(parse(&response,Provider::GitLab,"viewer",Some("9"),&rows).is_empty());
        assert!(parse(&response,Provider::GitLab,"viewer",None,&rows).is_empty());
    }
}
