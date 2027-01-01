//! My Works personal GitHub PRs and repository-local continuation. The initial
//! inbox is bounded (a discovery page). Continuation walks actual repository PR
//! lists, not a search API with a 1,000-result ceiling.
use std::collections::{BTreeMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::gitlab_work::{self, MrListStatus, WorkSection};
use super::model::Provider;
use super::my_work::{merge_legs, normalize_updated_at, MyWorkItem, MyWorkLeg, MyWorkPage, MY_WORK_LIMIT};
use super::{encode_query_value, gitlab};
use crate::error::{AppError, AppResult};
use crate::github::{auth::gh_work_hosts, runner::{run_gh_on_host, GH_NETWORK_TIMEOUT}};

const REMOTE_PAGE: usize = 100;
const GROUP_BATCH: usize = 200;
// One click scans enough pages for sparse filters without pretending a budget
// boundary is exhaustion. Its continuation resumes at the first unread page.
const SCAN_BUDGET: usize = 30;

fn invalid(message: &str) -> AppError { AppError::InvalidArgument(message.into()) }
fn gh_error(message: &str) -> AppError { AppError::Gh(message.into()) }
fn string<'a>(row: &'a Value, pointer: &str) -> Option<&'a str> {
    row.pointer(pointer).and_then(Value::as_str).filter(|s| !s.is_empty())
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Account {
    host: String,
    login: Option<String>,
}

async fn gh_json(host: &str, args: &[&str]) -> AppResult<Value> {
    let out = run_gh_on_host(None, Some(host), args, GH_NETWORK_TIMEOUT).await?;
    serde_json::from_str(&out.stdout_lossy()).map_err(|_| gh_error("GitHub returned an unreadable work list."))
}
async fn gh_viewer(host: &str) -> AppResult<String> {
    let row = gh_json(host, &["api", "--hostname", host, "user"]).await?;
    string(&row, "/login").map(str::to_owned).ok_or_else(|| gh_error("GitHub did not report your username."))
}

#[tauri::command]
pub async fn github_work_accounts() -> Vec<Account> {
    let mut accounts = Vec::new();
    for host in gh_work_hosts().await {
        let login = gh_viewer(&host).await.ok();
        accounts.push(Account { host, login });
    }
    accounts
}

const PR_FIELDS: &str = "number title url isDraft state updatedAt createdAt baseRefName author { login } repository { nameWithOwner } labels(first:100) { nodes { name color } }";
const MEMBERS: &str = "assignees(first:100) { nodes { login } pageInfo { hasNextPage } } reviewRequests(first:100) { nodes { requestedReviewer { ... on User { login } } } pageInfo { hasNextPage } }";

fn gh_item(row: &Value, host: &str) -> Option<MyWorkItem> {
    let full = string(row, "/repository/nameWithOwner")?;
    let (owner, name) = full.split_once('/')?;
    let url = string(row, "/url")?;
    if !super::remote_authority(url).is_some_and(|authority| authority.eq_ignore_ascii_case(host)) { return None; }
    let labels = row.pointer("/labels/nodes").and_then(Value::as_array);
    let label_names = labels.into_iter().flatten().filter_map(|v| string(v, "/name").map(str::to_owned)).collect();
    let label_colors: BTreeMap<_, _> = labels.into_iter().flatten().filter_map(|v| {
        let name = string(v, "/name")?;
        let color = string(v, "/color")?;
        (color.len() == 6 && color.bytes().all(|b| b.is_ascii_hexdigit())).then(|| (name.to_owned(), color.to_owned()))
    }).collect();
    Some(MyWorkItem {
        provider: Provider::GitHub, number: row.get("number")?.as_u64()?, title: string(row, "/title")?.into(),
        is_pull_request: true, is_draft: row.get("isDraft").and_then(Value::as_bool).unwrap_or(false),
        repo_full_name: full.into(), repo_owner: owner.into(), repo_name: name.into(),
        host: host.into(), url: url.into(), updated_at: normalize_updated_at(string(row, "/updatedAt").unwrap_or_default()),
        target_branch: string(row, "/baseRefName").map(str::to_owned),
        created_at: string(row, "/createdAt").map(normalize_updated_at),
        author_login: string(row, "/author/login").map(str::to_owned),
        labels: label_names, label_colors,
    })
}

fn gh_state(status: MrListStatus) -> &'static str {
    match status { MrListStatus::Open => "OPEN", MrListStatus::Merged => "MERGED", MrListStatus::Closed => "CLOSED" }
}
fn gh_qualifiers(section: WorkSection) -> AppResult<Vec<&'static str>> {
    Ok(match section {
        WorkSection::Mine => vec!["author", "assignee", "review-requested"],
        WorkSection::Authored => vec!["author"],
        WorkSection::Assigned => vec!["assignee"],
        WorkSection::Reviewing => vec!["review-requested"],
        _ => return Err(invalid("This GitHub work queue is not supported.")),
    })
}
fn github_login(login: &str) -> AppResult<()> {
    if login.is_empty() || !login.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) {
        return Err(gh_error("GitHub returned an unreadable username."));
    }
    Ok(())
}
fn connection<'a>(response: &'a Value, pointer: &str) -> AppResult<(&'a Vec<Value>, Option<String>)> {
    if response.get("errors").and_then(Value::as_array).is_some_and(|e| !e.is_empty()) {
        return Err(gh_error("GitHub could not complete the work query."));
    }
    let data = response.pointer(pointer).ok_or_else(|| gh_error("GitHub did not return a work page."))?;
    let nodes = data.get("nodes").and_then(Value::as_array).ok_or_else(|| gh_error("GitHub returned an unreadable work page."))?;
    let has_next = data.pointer("/pageInfo/hasNextPage").and_then(Value::as_bool)
        .ok_or_else(|| gh_error("GitHub did not return pagination information."))?;
    let cursor = if has_next {
        Some(string(data, "/pageInfo/endCursor").ok_or_else(|| gh_error("GitHub omitted a continuation cursor."))?.to_owned())
    } else { None };
    Ok((nodes, cursor))
}
async fn graphql(host: &str, query: &str, fields: &[(&str, &str)], cursor: Option<&str>) -> AppResult<Value> {
    let mut values = vec!["api".to_owned(), "--hostname".into(), host.into(), "graphql".into(), "-f".into(), format!("query={query}")];
    for (key, value) in fields {
        values.push("-f".into()); values.push(format!("{key}={value}"));
    }
    if let Some(cursor) = cursor { values.push("-f".into()); values.push(format!("cursor={cursor}")); }
    let argv: Vec<_> = values.iter().map(String::as_str).collect();
    gh_json(host, &argv).await
}
async fn github_initial_host(account: &Account, section: WorkSection, status: MrListStatus) -> AppResult<MyWorkPage> {
    let login = gh_viewer(&account.host).await?;
    if account.login.as_ref().is_some_and(|previous| !login.eq_ignore_ascii_case(previous)) {
        return Err(gh_error("GitHub account changed. Refresh your work."));
    }
    github_login(&login)?;
    let state = match status { MrListStatus::Open => "is:open", MrListStatus::Merged => "is:merged", MrListStatus::Closed => "is:closed is:unmerged" };
    let query = format!("query($q:String!,$cursor:String) {{ search(query:$q,type:ISSUE,first:100,after:$cursor) {{ nodes {{ ... on PullRequest {{ {PR_FIELDS} }} }} pageInfo {{ hasNextPage endCursor }} }} }}");
    let mut legs = Vec::new();
    for qualifier in gh_qualifiers(section)? {
        let q = format!("is:pr {state} {qualifier}:{login} sort:updated-desc");
        let mut cursor: Option<String> = None;
        let mut items = Vec::new();
        for _ in 0..2 {
            let value = graphql(&account.host, &query, &[("q", &q)], cursor.as_deref()).await?;
            let (rows, next) = connection(&value, "/data/search")?;
            // Check the actual PR state too; CLOSED in GraphQL excludes MERGED.
            items.extend(rows.iter().filter(|r| string(r, "/state") == Some(gh_state(status))).filter_map(|r| gh_item(r, &account.host)));
            cursor = next;
            if cursor.is_none() { break; }
        }
        legs.push(MyWorkLeg {items, capped: cursor.is_some()});
    }
    Ok(merge_legs(legs, MY_WORK_LIMIT))
}

#[tauri::command]
pub async fn github_work_items(accounts: Vec<Account>, section: WorkSection, status: MrListStatus) -> AppResult<MyWorkPage> {
    gh_qualifiers(section)?;
    let configured = gh_work_hosts().await;
    let mut legs = Vec::new();
    let mut failed = None;
    for account in accounts {
        if !configured.contains(&account.host) { continue; }
        match github_initial_host(&account, section, status).await {
            Ok(page) => legs.push(MyWorkLeg { items:page.items, capped:page.truncated }),
            Err(error) => failed = Some(error),
        }
    }
    if legs.is_empty() {
        return match failed { Some(error) => Err(error), None => Ok(MyWorkPage::empty()) };
    }
    let mut result = merge_legs(legs, MY_WORK_LIMIT);
    result.truncated |= failed.is_some();
    Ok(result)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoPageRequest {
    provider: Provider,
    host: String,
    repo_full_name: String,
    login: Option<String>,
    section: WorkSection,
    status: MrListStatus,
    labels: Vec<String>,
    watched_urls: Vec<String>,
    query: String,
    author: Option<String>,
    label: Option<String>,
    known_urls: Vec<String>,
    cursor: Option<String>,
    limit: Option<usize>,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoPage {
    items: Vec<MyWorkItem>,
    // None means actual provider exhaustion. A same-page cursor is permitted
    // when matching rows overflow the 200-row delivery.
    next_cursor: Option<String>,
}
impl RepoPageRequest {
    fn limit(&self) -> usize { self.limit.unwrap_or(GROUP_BATCH) }
    fn valid_repo(&self) -> bool {
        let segments: Vec<_> = self.repo_full_name.split('/').collect();
        self.repo_full_name.len() <= 512 && segments.len() >= 2 && (self.provider != Provider::GitHub || segments.len() == 2)
            && segments.iter().all(|s| !s.is_empty() && *s != "." && *s != ".." && s.bytes().all(|b|b.is_ascii_alphanumeric() || matches!(b,b'.'|b'-'|b'_')))
    }
    fn matches(&self, item: &MyWorkItem) -> bool {
        if item.provider != self.provider || !item.host.eq_ignore_ascii_case(&self.host) ||
            !item.repo_full_name.eq_ignore_ascii_case(&self.repo_full_name) { return false; }
        if self.author.as_ref().is_some_and(|a| item.author_login.as_ref() != Some(a))
            || self.label.as_ref().is_some_and(|label| !item.labels.contains(label)) { return false; }
        let q = self.query.trim().to_lowercase();
        q.is_empty() || item.title.to_lowercase().contains(&q) || item.repo_full_name.to_lowercase().contains(&q)
            || format!("#{}",item.number).contains(&q) || (item.is_pull_request && format!("!{}",item.number).contains(&q))
    }
    fn check_viewer(&self, viewer: &str) -> AppResult<()> {
        if self.login.as_ref().is_some_and(|login| !login.eq_ignore_ascii_case(viewer)) {
            return Err(invalid("The active account changed. Refresh your work."));
        }
        Ok(())
    }
}

fn includes_login(row: &Value, pointer: &str, field: &str, viewer: &str) -> bool {
    row.pointer(pointer).and_then(Value::as_array).into_iter().flatten().any(|person| string(person, field).is_some_and(|login| login.eq_ignore_ascii_case(viewer)))
}
fn gh_member(row: &Value, section: WorkSection, viewer: &str) -> AppResult<bool> {
    let author = string(row, "/author/login").is_some_and(|v| v.eq_ignore_ascii_case(viewer));
    let assigned = includes_login(row, "/assignees/nodes", "/login", viewer);
    let reviewer = includes_login(row,"/reviewRequests/nodes","/requestedReviewer/login",viewer);
    let result = match section {
        WorkSection::Mine => author || assigned || reviewer,
        WorkSection::Authored => author,
        WorkSection::Assigned => assigned,
        WorkSection::Reviewing => reviewer,
        _ => return Err(invalid("This GitHub work queue is not supported.")),
    };
    if !result {
        let incomplete = |p: &str| row.pointer(p).and_then(Value::as_bool).unwrap_or(false);
        if (matches!(section, WorkSection::Mine | WorkSection::Assigned) && incomplete("/assignees/pageInfo/hasNextPage"))
            || (matches!(section, WorkSection::Mine | WorkSection::Reviewing) && incomplete("/reviewRequests/pageInfo/hasNextPage")) {
            return Err(gh_error("GitHub returned an incomplete participant list."));
        }
    }
    Ok(result)
}
fn accept(request: &RepoPageRequest, item: MyWorkItem, seen: &mut HashSet<String>, items: &mut Vec<MyWorkItem>) -> bool {
    if !request.matches(&item) || !seen.insert(item.url.clone()) { return false; }
    if items.len() == request.limit() { return true; }
    items.push(item);
    false
}

async fn github_repo_page(request: RepoPageRequest) -> AppResult<RepoPage> {
    if !gh_work_hosts().await.contains(&request.host) { return Err(invalid("Connect the GitHub host first.")); }
    gh_qualifiers(request.section)?;
    let viewer = gh_viewer(&request.host).await?;
    request.check_viewer(&viewer)?;
    let (owner, name) = request.repo_full_name.split_once('/').ok_or_else(|| invalid("Invalid repository."))?;
    let query = format!("query($owner:String!,$name:String!,$state:PullRequestState!,$cursor:String) {{ repository(owner:$owner,name:$name) {{ pullRequests(states:[$state],orderBy:{{field:UPDATED_AT,direction:DESC}},first:100,after:$cursor) {{ nodes {{ {PR_FIELDS} {MEMBERS} }} pageInfo {{ hasNextPage endCursor }} }} }} }}");
    let mut cursor = request.cursor.clone();
    let mut seen: HashSet<_> = request.known_urls.iter().cloned().collect();
    let mut items = Vec::new();
    for _ in 0..SCAN_BUDGET {
        let response = graphql(&request.host, &query, &[("owner",owner),("name",name),("state",gh_state(request.status))], cursor.as_deref()).await?;
        let (rows,next) = connection(&response,"/data/repository/pullRequests")?;
        for row in rows {
            if gh_member(row,request.section,&viewer)? {
                let item = gh_item(row,&request.host).ok_or_else(|| gh_error("GitHub returned an unreadable pull request."))?;
                if accept(&request,item,&mut seen,&mut items) {
                    // Revisit this page; the caller sends the newly visible URLs,
                    // so no overflow is lost. Empty string denotes the first page.
                    return Ok(RepoPage{items,next_cursor:Some(cursor.unwrap_or_default())});
                }
            }
        }
        if next.is_none() { return Ok(RepoPage{items,next_cursor:None}); }
        if next == cursor { return Err(gh_error("GitHub did not advance its work cursor.")); }
        cursor = next;
        if items.len() == request.limit() { return Ok(RepoPage{items,next_cursor:cursor}); }
    }
    Ok(RepoPage{items,next_cursor:cursor})
}

async fn gitlab_mentioned(request: &RepoPageRequest) -> AppResult<HashSet<u64>> {
    let project = gitlab_work::read_json(&request.host,&format!("projects/{}",encode_query_value(&request.repo_full_name))).await?;
    let id = project.get("id").and_then(Value::as_u64).ok_or_else(|| invalid("GitLab did not report the project ID."))?;
    let mut mentions = HashSet::new();
    for action in ["mentioned","directly_addressed"] {
        for state in ["pending","done"] {
            for page in 1..=100 {
                let value = gitlab_work::read_json(&request.host,&format!("todos?type=MergeRequest&project_id={id}&action={action}&state={state}&per_page=100&page={page}")).await?;
                let rows = value.as_array().ok_or_else(|| invalid("GitLab returned an unreadable mention list."))?;
                for row in rows {
                    if row.pointer("/project/id").and_then(Value::as_u64) == Some(id) {
                        if let Some(iid) = row.pointer("/target/iid").and_then(Value::as_u64) { mentions.insert(iid); }
                    }
                }
                if rows.len() < REMOTE_PAGE { break; }
                if page == 100 { return Err(invalid("GitLab mention history is incomplete. Retry after narrowing your queue.")); }
            }
        }
    }
    Ok(mentions)
}

fn gl_member(request: &RepoPageRequest, raw: &Value, item: &MyWorkItem, viewer: &str, mentions: &HashSet<u64>) -> AppResult<bool> {
    let author = item.author_login.as_ref().is_some_and(|login| login.eq_ignore_ascii_case(viewer));
    let assigned = includes_login(raw,"/assignees","/username",viewer) || string(raw,"/assignee/username").is_some_and(|login| login.eq_ignore_ascii_case(viewer));
    let reviewer = includes_login(raw,"/reviewers","/username",viewer);
    Ok(match request.section {
        WorkSection::Mine => author || assigned || reviewer || request.watched_urls.contains(&item.url),
        WorkSection::Watched => request.watched_urls.contains(&item.url),
        WorkSection::Authored => author,
        WorkSection::Assigned => assigned,
        WorkSection::Reviewing => reviewer,
        WorkSection::Issues => author || assigned,
        WorkSection::Team => item.labels.iter().any(|label| request.labels.contains(label)),
        WorkSection::Mentioned => mentions.contains(&item.number) && gitlab_work::mention_is_other_work(raw,viewer,request.status)?,
    })
}
async fn gitlab_repo_page(request: RepoPageRequest) -> AppResult<RepoPage> {
    if !gitlab_work::gitlab_work_hosts().await.iter().any(|host| host.eq_ignore_ascii_case(&request.host)) { return Err(invalid("Connect the GitLab host first.")); }
    let raw = gitlab_work::read_json(&request.host,"user").await?;
    let viewer = string(&raw,"/username").ok_or_else(|| invalid("GitLab did not report your username."))?;
    request.check_viewer(viewer)?;
    let mentions = if request.section == WorkSection::Mentioned { gitlab_mentioned(&request).await? } else { HashSet::new() };
    let is_pr = request.section != WorkSection::Issues;
    let kind = if is_pr {"merge_requests"} else {"issues"};
    let state = if is_pr { request.status.gitlab_state() } else {"opened"};
    let base = format!("projects/{}/{kind}?scope=all&state={state}&order_by=updated_at&sort=desc&per_page=100&with_labels_details=true",encode_query_value(&request.repo_full_name));
    let mut page: usize = match &request.cursor { Some(value) => value.parse().map_err(|_|invalid("Invalid work continuation."))?, None => 1 };
    if page == 0 { return Err(invalid("Invalid work continuation.")); }
    let mut seen: HashSet<_> = request.known_urls.iter().cloned().collect();
    let mut items = Vec::new();
    for _ in 0..SCAN_BUDGET {
        let value = gitlab_work::read_json(&request.host,&format!("{base}&page={page}")).await?;
        let rows = value.as_array().ok_or_else(|| invalid("GitLab returned an unreadable work page."))?;
        for row in rows {
            let item = gitlab::my_work_item_from_value(row,is_pr).ok_or_else(||invalid("GitLab returned an unreadable work item."))?;
            if gl_member(&request,row,&item,viewer,&mentions)? && accept(&request,item,&mut seen,&mut items) {
                return Ok(RepoPage{items,next_cursor:Some(page.to_string())});
            }
        }
        if rows.len() < REMOTE_PAGE { return Ok(RepoPage{items,next_cursor:None}); }
        page += 1;
        if items.len() == request.limit() { return Ok(RepoPage{items,next_cursor:Some(page.to_string())}); }
    }
    Ok(RepoPage{items,next_cursor:Some(page.to_string())})
}
#[tauri::command]
pub async fn work_repo_page(mut request: RepoPageRequest) -> AppResult<RepoPage> {
    if !request.valid_repo() || !(1..=GROUP_BATCH).contains(&request.limit()) || request.known_urls.len() > 100_000 || request.cursor.as_ref().is_some_and(|c| c.len() > 2048) || request.labels.len() > 6 || request.watched_urls.len() > 100 {
        return Err(invalid("Invalid work continuation."));
    }
    if request.cursor.as_deref() == Some("") { request.cursor = None; }
    match request.provider {
        Provider::GitHub => github_repo_page(request).await,
        Provider::GitLab => gitlab_repo_page(request).await,
        Provider::Bitbucket => Err(invalid("This work provider is not supported.")),
    }
}


/// Global search deliberately has no My Works membership restriction. It
/// searches a proved local origin using the active provider account, one real
/// repository page at a time. Search text never leaves the local process.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalRepoSearchRequest {
    repo_path: String,
    provider: Provider,
    host: String,
    repo_full_name: String,
    login: String,
    review: bool,
    query: String,
    cursor: Option<String>,
    #[serde(default)]
    discussions: bool,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalRepoSearchPage {
    items: Vec<GlobalRepoSearchHit>,
    next_cursor: Option<String>,
    partial: bool,
}
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct GlobalRepoSearchHit {
    item: MyWorkItem,
    content_match: bool,
}
impl GlobalRepoSearchRequest {
    fn identity(&self, item: &MyWorkItem) -> bool {
        item.provider == self.provider && item.is_pull_request == self.review
            && item.host.eq_ignore_ascii_case(&self.host)
            && item.repo_full_name.eq_ignore_ascii_case(&self.repo_full_name)
    }
    fn matches_text(&self, text: &str) -> bool {
        let haystack = text.to_lowercase().replace('-', "");
        let mut tokens = self.query.split_whitespace().map(|q| q.to_lowercase().replace('-', "")).filter(|q| !q.is_empty()).peekable();
        tokens.peek().is_some() && tokens.all(|q| haystack.contains(&q))
    }
    fn matches(&self, item: &MyWorkItem) -> bool {
        self.identity(item) && self.matches_text(&format!("{} {} {} #{} !{} {} {}", item.title, item.repo_full_name,
            item.host, item.number, item.number, item.author_login.as_deref().unwrap_or(""),
            item.labels.join(" ")))
    }
    fn hit(&self, item: MyWorkItem, content: bool) -> Option<GlobalRepoSearchHit> {
        (self.identity(&item) && (content || self.matches(&item))).then_some(GlobalRepoSearchHit {item, content_match:content})
    }
}

#[tauri::command]
pub async fn forge_global_repo_search_page(request: GlobalRepoSearchRequest) -> AppResult<GlobalRepoSearchPage> {
    if request.query.trim().is_empty() || request.query.len() > 512
        || request.login.is_empty()
        || request.cursor.as_ref().is_some_and(|c| c.is_empty() || c.len() > 2048) {
        return Err(invalid("Invalid global search request."));
    }
    let origin = crate::git::repo::repo_origin_path(request.repo_path.clone()).await?;
    // Nonstandard web ports are not safely handled by these CLI adapters.
    if origin.host != origin.authority || !origin.host.eq_ignore_ascii_case(&request.host)
        || !origin.path.eq_ignore_ascii_case(&request.repo_full_name) {
        return Err(invalid("Repository identity changed or unsupported origin."));
    }
    let viewer = match request.provider {
        Provider::GitHub if origin.provider == "github" => {
            if !gh_work_hosts().await.contains(&request.host) {
                return Err(invalid("Connect the GitHub host first."));
            }
            gh_viewer(&request.host).await?
        }
        Provider::GitLab if origin.provider == "gitlab" => {
            if !gitlab_work::gitlab_work_hosts().await.contains(&request.host) {
                return Err(invalid("Connect the GitLab host first."));
            }
            let row = gitlab_work::read_json(&request.host, "user").await?;
            string(&row, "/username").ok_or_else(|| invalid("GitLab did not report your username."))?.to_owned()
        }
        _ => return Err(invalid("Global repository search does not support this provider.")),
    };
    if !viewer.eq_ignore_ascii_case(&request.login) {
        return Err(invalid("The active account changed."));
    }
    let mut partial = false;
    let page_size = if request.discussions {10} else {REMOTE_PAGE};
    let (items, next_cursor) = match request.provider {
        Provider::GitHub => {
            let (owner, name) = request.repo_full_name.split_once('/').ok_or_else(|| invalid("Invalid repository."))?;
            let kind = if request.review {"pullRequests"} else {"issues"};
            let fields = if request.review {PR_FIELDS} else {
                "number title url state updatedAt createdAt author { login } repository { nameWithOwner } labels(first:100) { nodes { name color } }"
            };
            let comments = if request.discussions {"comments(first:100) { nodes { bodyText } pageInfo { hasNextPage } }"} else {""};
            let reviews = if request.discussions && request.review {"reviews(first:20) { nodes { bodyText comments(first:20) { nodes { body } pageInfo { hasNextPage } } } pageInfo { hasNextPage } }"} else {""};
            let query = format!("query($owner:String!,$name:String!,$cursor:String) {{ repository(owner:$owner,name:$name) {{ {kind}(first:{page_size},after:$cursor,orderBy:{{field:UPDATED_AT,direction:DESC}}) {{ nodes {{ {fields} bodyText {comments} {reviews} }} pageInfo {{ hasNextPage endCursor }} }} }} }}");
            let data = graphql(&request.host, &query, &[("owner",owner),("name",name)], request.cursor.as_deref()).await?;
            let (rows, next) = connection(&data, &format!("/data/repository/{kind}"))?;
            if next.is_some() && next == request.cursor { return Err(gh_error("Search cursor did not advance.")); }
            let rows = rows.iter().map(|row| {
                let mut item = gh_item(row, &request.host).ok_or_else(|| gh_error("Unreadable repository result."))?;
                item.is_pull_request = request.review;
                let mut content = string(row, "/bodyText").is_some_and(|body| request.matches_text(body));
                if request.discussions {
                    for field in ["/comments", "/reviews"] {
                        if let Some(connection) = row.pointer(field) {
                            partial |= connection.pointer("/pageInfo/hasNextPage").and_then(Value::as_bool) != Some(false);
                            for note in connection.get("nodes").and_then(Value::as_array).into_iter().flatten() {
                                content |= string(note, "/bodyText").is_some_and(|body| request.matches_text(body));
                                if let Some(inline) = note.get("comments") {
                                    partial |= inline.pointer("/pageInfo/hasNextPage").and_then(Value::as_bool) != Some(false);
                                    content |= inline.get("nodes").and_then(Value::as_array).into_iter().flatten()
                                        .any(|comment| string(comment, "/body").is_some_and(|body| request.matches_text(body)));
                                }
                            }
                        }
                    }
                }
                Ok((item,content))
            }).collect::<AppResult<Vec<_>>>()?;
            (rows, next)
        }
        Provider::GitLab => {
            let kind = if request.review {"merge_requests"} else {"issues"};
            let page: u32 = match &request.cursor {
                Some(cursor) => cursor.parse().map_err(|_| invalid("Invalid search page."))?,
                None => 1,
            };
            if page == 0 || page == u32::MAX { return Err(invalid("Invalid search page.")); }
            let url = format!("projects/{}/{kind}?scope=all&order_by=updated_at&sort=desc&per_page={page_size}&page={page}", encode_query_value(&request.repo_full_name));
            let data = gitlab_work::read_json(&request.host, &url).await?;
            let rows = data.as_array().ok_or_else(|| invalid("GitLab returned an unreadable search page."))?;
            let mut items = Vec::new();
            for row in rows {
                let item = gitlab::my_work_item_from_value(row,request.review).ok_or_else(|| invalid("GitLab returned an unreadable search result."))?;
                let mut content = string(row, "/description").is_some_and(|body| request.matches_text(body));
                // Do not use a guessed route or read a cross-project row.
                if request.discussions && request.identity(&item)
                    && row.get("user_notes_count").and_then(Value::as_u64) != Some(0) {
                    let notes = format!("projects/{}/{kind}/{}/notes?per_page=100&page=1", encode_query_value(&request.repo_full_name), item.number);
                    match gitlab_work::read_json(&request.host,&notes).await {
                        Ok(value) => if let Some(notes) = value.as_array() {
                            partial |= notes.len() >= REMOTE_PAGE;
                            content |= notes.iter().any(|note| note.get("system").and_then(Value::as_bool) != Some(true)
                                && string(note,"/body").is_some_and(|body| request.matches_text(body)));
                        } else { partial = true; },
                        Err(_) => partial = true,
                    }
                }
                items.push((item,content));
            }
            (items, (rows.len() == page_size).then(|| (page + 1).to_string()))
        }
        Provider::Bitbucket => unreachable!(),
    };
    let after = match request.provider {
        Provider::GitHub => gh_viewer(&request.host).await?,
        Provider::GitLab => {
            let row = gitlab_work::read_json(&request.host, "user").await?;
            string(&row, "/username").ok_or_else(|| invalid("GitLab did not report your username."))?.to_owned()
        }
        Provider::Bitbucket => unreachable!(),
    };
    let current_origin = crate::git::repo::repo_origin_path(request.repo_path.clone()).await?;
    if !after.eq_ignore_ascii_case(&viewer) || current_origin.host != origin.host ||
        current_origin.authority != origin.authority || current_origin.path != origin.path ||
        current_origin.provider != origin.provider {
        return Err(invalid("Search account or repository identity changed."));
    }
    Ok(GlobalRepoSearchPage {items: items.into_iter().filter(|(item,_)|
        super::remote_authority(&item.url).is_some_and(|a| a.eq_ignore_ascii_case(&origin.authority)))
        .filter_map(|(item,content)| request.hit(item,content)).collect(), next_cursor, partial})
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn batch_deduplicates_and_does_not_consume_overflow() {
        let request = RepoPageRequest{provider:Provider::GitHub,host:"github.com".into(),repo_full_name:"team/project".into(),login:Some("me".into()),section:WorkSection::Mine,status:MrListStatus::Merged,labels:vec![],watched_urls:vec![],query:"".into(),author:None,label:None,known_urls:vec![],cursor:None,limit:None};
        let item = |i| gh_item(&json!({"repository":{"nameWithOwner":"team/project"},"url":format!("https://github.com/team/project/pull/{i}"),"number":i,"title":"fix","author":{"login":"me"},"state":"MERGED"}),"github.com").unwrap();
        let mut seen = HashSet::new();
        let mut items=Vec::new();
        for i in 1..=200 {assert!(!accept(&request,item(i),&mut seen,&mut items));}
        assert!(!accept(&request,item(100),&mut seen,&mut items));
        assert!(accept(&request,item(201),&mut seen,&mut items));
        assert_eq!(items.len(),200);
        let mut seen:HashSet<_> = items.iter().map(|i|i.url.clone()).collect();
        let mut tail=Vec::new();
        for i in 190..=260 {assert!(!accept(&request,item(i),&mut seen,&mut tail));}
        assert_eq!(tail.len(),60);
    }
    #[test]
    fn global_repository_search_is_literal_and_identity_scoped() {
        let request = GlobalRepoSearchRequest {
            repo_path: "/checkout".into(), provider: Provider::GitHub,
            host: "github.com".into(), repo_full_name: "team/project".into(),
            login: "me".into(), review: true, query: "resolve pkg-source".into(), cursor: None, discussions:false,
        };
        let item = gh_item(&json!({"repository":{"nameWithOwner":"team/project"},"url":"https://github.com/team/project/pull/1","number":1,"title":"Resolve the pkg source","author":{"login":"other"}}),"github.com").unwrap();
        assert!(!request.matches(&item)); // Literal normalized tokens, not fuzzy.
        let mut request = request;
        request.query = "resolve source".into();
        assert!(request.matches(&item)); // No personal-inbox membership restriction.
        request.query = "description-only".into();
        assert!(request.hit(item.clone(),true).unwrap().content_match);
        assert!(request.hit(item.clone(),false).is_none());
        request.repo_full_name = "other/project".into();
        assert!(!request.matches(&item));
    }
    #[test]
    fn state_and_authority_are_exact() {
        assert_eq!(gh_state(MrListStatus::Closed),"CLOSED");
        assert_eq!(gh_state(MrListStatus::Merged),"MERGED");
        assert!(gh_item(&json!({"repository":{"nameWithOwner":"team/project"},"url":"https://other.test/team/project/pull/1","number":1,"title":"x"}),"github.com").is_none());
    }
}
