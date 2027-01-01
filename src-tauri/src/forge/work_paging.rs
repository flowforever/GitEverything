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

// Bitbucket uses opaque provider next links, which must never be accepted as
// renderer-owned URL arguments. Keep a bounded process-only handle table; the
// renderer can consume one handle for the same proved source and account only.
const BB_SEARCH_HANDLES: usize = 512;
// Canceled searches can leave only bounded, process-local opaque handles and
// query digests. They become unusable at 15 minutes and the next table access
// prunes them. No provider continuation URL or account credentials crosses IPC; raw query text is not retained in the handle.
const BB_SEARCH_HANDLE_TTL: std::time::Duration = std::time::Duration::from_secs(900);
const BB_SEARCH_PAGE_CAP: usize = 1_000;
// The opt-in first repository page may schedule at most ten PRs. A resumed
// wave reads at most four pending PR comment pages plus exact parent proofs.
// Never issue another repository list read while discussion tasks remain.
const BB_SEARCH_TASK_WAVE: usize = 4;
const BB_SEARCH_TASK_LIMIT: usize = 10;

#[derive(Default)]
struct BbSearchPages {
    repo_cursor: Option<String>,
    tasks: std::collections::VecDeque<super::bitbucket::GlobalSearchDiscussion>,
    waves: usize,
}
impl BbSearchPages {
    fn pending(&self) -> bool { self.repo_cursor.is_some() || !self.tasks.is_empty() }
    fn queue(&mut self, task:super::bitbucket::GlobalSearchDiscussion, partial:&mut bool) {
        if self.tasks.len() >= BB_SEARCH_TASK_LIMIT { *partial=true; }
        else { self.tasks.push_back(task); }
    }
}
struct BbSearchContinuation {
    created: std::time::Instant,
    repo_path: String,
    repo: String,
    viewer: String,
    query_digest: [u8; 32],
    generation: u64,
    discussions: bool,
    pages: BbSearchPages,
}
type BbSearchHandles = std::collections::HashMap<String, BbSearchContinuation>;
static BB_SEARCH_CURSORS: std::sync::OnceLock<std::sync::Mutex<BbSearchHandles>> = std::sync::OnceLock::new();

fn bb_search_cursors() -> &'static std::sync::Mutex<BbSearchHandles> {
    BB_SEARCH_CURSORS.get_or_init(|| std::sync::Mutex::new(BbSearchHandles::new()))
}

fn bb_prune_handles(handles: &mut BbSearchHandles) {
    handles.retain(|_, handle| handle.created.elapsed() < BB_SEARCH_HANDLE_TTL);
}

fn bb_query_digest(query: &str) -> [u8; 32] {
    ring::digest::digest(&ring::digest::SHA256, query.as_bytes())
        .as_ref().try_into().expect("SHA256")
}

fn bb_take_handle(request: &GlobalRepoSearchRequest, generation: u64) -> AppResult<Option<BbSearchContinuation>> {
    let Some(token) = &request.cursor else { return Ok(None); };
    let mut handles = bb_search_cursors().lock().map_err(|_| invalid("Search continuation unavailable."))?;
    bb_prune_handles(&mut handles);
    let handle = handles.get(token).ok_or_else(|| invalid("Search continuation expired."))?;
    if request.provider != Provider::Bitbucket || request.host != super::http::BB_HOST
        || !request.review || handle.repo_path != request.repo_path || handle.repo != request.repo_full_name
        || handle.viewer != request.login || handle.discussions != request.discussions
        || handle.query_digest != bb_query_digest(&request.query) || handle.generation != generation {
        return Err(invalid("Search continuation identity changed."));
    }
    Ok(handles.remove(token))
}

fn bb_store_handle(request: &GlobalRepoSearchRequest, generation: u64, pages: BbSearchPages) -> AppResult<String> {
    if request.provider != Provider::Bitbucket || request.host != super::http::BB_HOST
        || !request.review || !pages.pending() || pages.waves >= BB_SEARCH_PAGE_CAP {
        return Err(invalid("Search continuation limit reached or invalid source."));
    }
    let mut handles = bb_search_cursors().lock().map_err(|_| invalid("Search continuation unavailable."))?;
    bb_prune_handles(&mut handles);
    if handles.len() >= BB_SEARCH_HANDLES {
        return Err(invalid("Search continuation limit reached."));
    }
    let token = uuid::Uuid::new_v4().to_string();
    handles.insert(token.clone(), BbSearchContinuation {
        created: std::time::Instant::now(),
        repo_path: request.repo_path.clone(), repo: request.repo_full_name.clone(),
        viewer: request.login.clone(), query_digest: bb_query_digest(&request.query), generation,
        discussions: request.discussions, pages,
    });
    Ok(token)
}

/// A fresh local origin read rather than the ordinary five-second status cache.
async fn bb_search_origin(repo_path: &str) -> AppResult<String> {
    let info = crate::git::repo::validate_repo(repo_path.to_string()).await?;
    let canonical = |path: &str| std::fs::canonicalize(path).map_err(|_| invalid("Could not verify repository root."));
    if canonical(repo_path)? != canonical(&info.root)? {
        return Err(invalid("Search requires the exact repository root."));
    }
    let out = crate::git::runner::run_git(Some(&info.root), &["remote", "get-url", "origin"], crate::git::runner::DEFAULT_TIMEOUT).await?;
    let raw = out.stdout_lossy();
    let url = raw.trim();
    if super::remote_host(url).as_deref() != Some(super::http::BB_HOST)
        || super::web_authority(url).as_deref() != Some(super::http::BB_HOST) {
        return Err(invalid("Search requires a Bitbucket Cloud repository."));
    }
    let repo = super::remote_path(url).ok_or_else(|| invalid("Unknown repository identity."))?;
    super::bitbucket::global_search_route(&repo)?;
    Ok(repo)
}

#[tauri::command]
pub async fn forge_bitbucket_global_search_identity(repo_path: String) -> AppResult<String> {
    let origin = bb_search_origin(&repo_path).await?;
    let generation = super::http::credential_generation();
    let creds = super::http::load_credentials().await?;
    let viewer = super::bitbucket::global_search_viewer(&creds).await?;
    if bb_search_origin(&repo_path).await? != origin
        || super::http::credential_generation() != generation {
        return Err(invalid("Search account or repository identity changed."));
    }
    Ok(viewer)
}

async fn bb_global_repo_search_page(request: GlobalRepoSearchRequest) -> AppResult<GlobalRepoSearchPage> {
    if !request.review || request.host != super::http::BB_HOST {
        return Err(invalid("Bitbucket Cloud search supports pull requests only."));
    }
    let origin = bb_search_origin(&request.repo_path).await?;
    if !origin.eq_ignore_ascii_case(&request.repo_full_name) {
        return Err(invalid("Repository identity changed."));
    }
    let generation = super::http::credential_generation();
    let creds = super::http::load_credentials().await?;
    let viewer = super::bitbucket::global_search_viewer(&creds).await?;
    if viewer != request.login || super::http::credential_generation() != generation {
        return Err(invalid("The active account changed."));
    }
    let mut pages = bb_take_handle(&request,generation)?.map(|handle|handle.pages).unwrap_or_default();
    pages.waves += 1;
    let mut partial=false;
    let mut items=Vec::new();
    if !pages.tasks.is_empty() {
        let budget=pages.tasks.len().min(BB_SEARCH_TASK_WAVE);
        for _ in 0..budget {
            let Some(task)=pages.tasks.pop_front() else {break;};
            match super::bitbucket::global_search_resume_discussion(
                &creds,&request.repo_full_name,task,|body|request.matches_text(body),
            ).await {
                Ok(page)=> {
                    partial |= page.partial;
                    items.push((page.item,page.content));
                    if let Some(next)=page.next {pages.queue(next,&mut partial);}
                }
                Err(_) => partial=true,
            }
        }
    } else {
        let page=super::bitbucket::global_search_page(
            &creds,&request.repo_full_name,pages.repo_cursor.as_deref(),
            request.discussions,|body|request.matches_text(body),
        ).await?;
        items=page.items;
        pages.repo_cursor=page.next;
        partial |= page.partial;
        for task in page.pending {pages.queue(task,&mut partial);}
    }
    let after_creds = super::http::load_credentials().await?;
    if creds.email != after_creds.email || creds.token != after_creds.token
        || super::bitbucket::global_search_viewer(&after_creds).await? != viewer
        || bb_search_origin(&request.repo_path).await? != origin
        || super::http::credential_generation() != generation {
        return Err(invalid("Search account or repository identity changed."));
    }
    let next_cursor=if pages.pending() {
        match bb_store_handle(&request,generation,pages) {
            Ok(handle)=>Some(handle),
            Err(_)=>{partial=true;None}
        }
    } else {None};
    Ok(GlobalRepoSearchPage { items: items.into_iter().filter_map(|(item, content)| request.hit(item, content)).collect(),
        next_cursor, partial })
}

#[cfg(test)]
mod bb_search_continuation_tests {
    use super::*;

    #[test]
    fn repo_continuation_cannot_outlive_wave_limit_or_empty_state() {
        let request=GlobalRepoSearchRequest{
            repo_path:"/synthetic/repo".into(),provider:Provider::Bitbucket,
            host:"bitbucket.org".into(),repo_full_name:"team/repo".into(),
            login:"{f0000000-0000-0000-0000-000000000001}".into(),review:true,
            query:"needle".into(),cursor:None,discussions:true,
        };
        assert!(!BbSearchPages::default().pending());
        assert!(bb_store_handle(&request,1,BbSearchPages::default()).is_err());
        let pages=BbSearchPages{repo_cursor:Some("native-only".into()),waves:BB_SEARCH_PAGE_CAP,..Default::default()};
        assert!(pages.pending());
        assert!(bb_store_handle(&request,1,pages).is_err());
    }

    #[test]
    fn pending_discussion_without_repo_cursor_gets_opaque_handle_and_bounded_queue() {
        let mut request=GlobalRepoSearchRequest{
            repo_path:"/synthetic/repo".into(),provider:Provider::Bitbucket,
            host:"bitbucket.org".into(),repo_full_name:"team/repo".into(),
            login:"{f0000000-0000-0000-0000-000000000001}".into(),review:true,
            query:"needle".into(),cursor:None,discussions:true,
        };
        let mut pages=BbSearchPages::default();
        let mut partial=false;
        for number in 1..=BB_SEARCH_TASK_LIMIT {
            pages.queue(super::super::bitbucket::global_search_discussion_fixture(number as u64),&mut partial);
        }
        assert!(pages.pending() && !partial);
        assert_eq!(pages.tasks.len(),BB_SEARCH_TASK_LIMIT);
        pages.queue(super::super::bitbucket::global_search_discussion_fixture(99),&mut partial);
        assert!(partial);
        assert_eq!(pages.tasks.len(),BB_SEARCH_TASK_LIMIT);
        let token=bb_store_handle(&request,1,pages).unwrap();
        assert!(!token.contains("http"));
        request.cursor=Some(token);
        let pages=bb_take_handle(&request,1).unwrap().unwrap().pages;
        assert_eq!(pages.tasks.len(),BB_SEARCH_TASK_LIMIT);
        assert!(pages.repo_cursor.is_none());
        assert!(bb_take_handle(&request,1).is_err());
    }

    #[test]
    fn opaque_handles_are_single_use_and_bound_to_source_account_and_mode() {
        let mut request = GlobalRepoSearchRequest {
            repo_path: "/synthetic/repo".into(), provider: Provider::Bitbucket,
            host: "bitbucket.org".into(), repo_full_name: "team/repo".into(),
            login: "{f0000000-0000-0000-0000-000000000001}".into(), review: true,
            query: "private local query".into(), cursor: None, discussions: false,
        };
        let url = "https://api.bitbucket.org/2.0/repositories/team/repo/pullrequests?page=2";
        let pages = BbSearchPages { repo_cursor:Some(url.into()), waves:1, ..Default::default() };
        let token = bb_store_handle(&request, 1, pages).unwrap();
        assert!(!token.contains("http"));
        request.cursor = Some(url.into());
        assert!(bb_take_handle(&request, 1).is_err());
        request.cursor = Some(token);
        assert!(bb_take_handle(&request, 2).is_err());
        request.host = "evil.test".into();
        assert!(bb_take_handle(&request,1).is_err());
        request.host = "bitbucket.org".into();
        request.review=false;
        assert!(bb_take_handle(&request,1).is_err());
        request.review=true;
        request.provider=Provider::GitHub;
        assert!(bb_take_handle(&request,1).is_err());
        request.provider=Provider::Bitbucket;
        request.repo_full_name="team/other".into();
        assert!(bb_take_handle(&request,1).is_err());
        request.repo_full_name="team/repo".into();
        request.query = "different search".into();
        assert!(bb_take_handle(&request, 1).is_err());
        request.query = "private local query".into();
        request.discussions = true;
        assert!(bb_take_handle(&request, 1).is_err());
        request.discussions = false;
        request.login = "another viewer".into();
        assert!(bb_take_handle(&request, 1).is_err());
        request.login = "{f0000000-0000-0000-0000-000000000001}".into();
        request.repo_path = "/synthetic/other".into();
        assert!(bb_take_handle(&request, 1).is_err());
        request.repo_path = "/synthetic/repo".into();
        let hit = bb_take_handle(&request, 1).unwrap().unwrap();
        assert_eq!(hit.pages.repo_cursor.as_deref(),Some(url));
        assert_eq!(hit.pages.waves,1);
        assert!(bb_take_handle(&request, 1).is_err());
        let stale = bb_store_handle(&request, 1, hit.pages).unwrap();
        bb_search_cursors().lock().unwrap().get_mut(&stale).unwrap().created =
            std::time::Instant::now() - BB_SEARCH_HANDLE_TTL;
        request.cursor = Some(stale);
        assert!(bb_take_handle(&request, 1).is_err());
    }
}

// Native-only continuation of repository and discussion pages. The renderer
// receives an unguessable one-shot handle, never a GraphQL or API cursor. Pending
// tasks contain provider IDs, exact work identities and cursors, not note text.
const SEARCH_CONTINUATION_LIMIT: usize = 512;
const SEARCH_TASK_LIMIT: usize = 240;
const SEARCH_GLOBAL_TASK_LIMIT: usize = 4_096;
const SEARCH_WAVE_LIMIT: usize = 1_000;
const SEARCH_TASK_WAVE: usize = 10;
const SEARCH_CONTINUATION_TTL: std::time::Duration = std::time::Duration::from_secs(900);

#[derive(Clone, Debug, PartialEq, Eq)]
struct SearchViewer {
    login: String,
    id: u64,
}

async fn search_viewer(provider: Provider, host: &str) -> AppResult<SearchViewer> {
    let (row, field) = match provider {
        Provider::GitHub => {
            if !gh_work_hosts().await.contains(&host.to_owned()) {
                return Err(invalid("Connect the GitHub host first."));
            }
            (gh_json(host, &["api", "--hostname", host, "user"]).await.map_err(|_|invalid("GitHub account verification unavailable."))?, "/login")
        }
        Provider::GitLab => {
            if !gitlab_work::gitlab_work_hosts().await.contains(&host.to_owned()) {
                return Err(invalid("Connect the GitLab host first."));
            }
            (gitlab_work::read_json(host, "user").await.map_err(|_|invalid("GitLab account verification unavailable."))?, "/username")
        }
        Provider::Bitbucket => return Err(invalid("Unsupported search provider.")),
    };
    Ok(SearchViewer {
        login: string(&row, field).ok_or_else(|| invalid("Provider did not report your login."))?.into(),
        id: row.get("id").and_then(Value::as_u64).filter(|id| *id != 0)
            .ok_or_else(|| invalid("Provider did not report your account identity."))?,
    })
}

async fn fresh_search_origin(request: &GlobalRepoSearchRequest) -> AppResult<crate::git::repo::RepoOrigin> {
    let info = crate::git::repo::validate_repo(request.repo_path.clone()).await?;
    let canonical = |path: &str| std::fs::canonicalize(path).map_err(|_| invalid("Could not verify repository root."));
    if canonical(&request.repo_path)? != canonical(&info.root)? {
        return Err(invalid("Search requires the exact repository root."));
    }
    let out = crate::git::runner::run_git(Some(&info.root), &["remote", "get-url", "origin"], crate::git::runner::DEFAULT_TIMEOUT).await?;
    let raw = out.stdout_lossy();
    let url = raw.trim();
    let host = super::remote_host(url).ok_or_else(|| invalid("Unknown repository host."))?;
    let authority = super::web_authority(url).ok_or_else(|| invalid("Unknown repository authority."))?;
    let path = super::remote_path(url).ok_or_else(|| invalid("Unknown repository path."))?;
    // Use the same provider classifier as landing, but never trust its cached
    // origin if it disagrees with our uncached local read.
    let classified = crate::git::repo::repo_origin_path(request.repo_path.clone()).await?;
    let provider = match request.provider {
        Provider::GitHub => "github",
        Provider::GitLab => "gitlab",
        Provider::Bitbucket => "bitbucket",
    };
    if classified.host != host || classified.authority != authority || classified.path != path
        || classified.provider != provider || host != authority
        || !host.eq_ignore_ascii_case(&request.host) || !path.eq_ignore_ascii_case(&request.repo_full_name) {
        return Err(invalid("Repository identity changed or unsupported origin."));
    }
    Ok(classified)
}

fn exact_search_item(request: &GlobalRepoSearchRequest, item: &MyWorkItem) -> bool {
    if !request.identity(item) || item.number == 0 { return false; }
    let Ok(url) = tauri_plugin_http::reqwest::Url::parse(&item.url) else { return false; };
    let route = match (request.provider, item.is_pull_request) {
        (Provider::GitHub, true) => "pull",
        (Provider::GitHub, false) => "issues",
        (Provider::GitLab, true) => "-/merge_requests",
        (Provider::GitLab, false) => "-/issues",
        _ => return false,
    };
    matches!(url.scheme(), "https" | "http") && url.port().is_none() && url.username().is_empty()
        && url.password().is_none() && url.query().is_none() && url.fragment().is_none()
        && url.host_str().is_some_and(|host| host.eq_ignore_ascii_case(&request.host))
        && url.path().eq_ignore_ascii_case(&format!("/{}/{route}/{}", request.repo_full_name, item.number))
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DiscussionKind { GhComments, GhReviews, GhInline, GlDiscussions }

#[derive(Clone, Debug)]
struct DiscussionTask {
    kind: DiscussionKind,
    work_number: u64,
    work_url: String,
    work_stamp: String,
    node_id: Option<String>,
    cursor: String,
}
impl DiscussionTask {
    fn new(kind: DiscussionKind, item: &MyWorkItem, node_id: Option<&str>, cursor: &str) -> Option<Self> {
        if item.url.len() > 2048 || item.updated_at.len() > 64
            || chrono::DateTime::parse_from_rfc3339(&item.updated_at).is_err()
            || cursor.is_empty() || cursor.len() > 2048
            || node_id.is_some_and(|id| id.is_empty() || id.len() > 512)
            || (kind != DiscussionKind::GlDiscussions && node_id.is_none()) {
            return None;
        }
        Some(Self {kind, work_number: item.number, work_url: item.url.clone(), work_stamp: item.updated_at.clone(),
            node_id: node_id.map(str::to_owned), cursor: cursor.to_owned()})
    }
    fn same_work(&self, request: &GlobalRepoSearchRequest, item: &MyWorkItem) -> bool {
        exact_search_item(request, item) && item.number == self.work_number
            && item.url == self.work_url && item.updated_at == self.work_stamp
    }
}

#[derive(Default)]
struct SearchPages {
    repo_cursor: Option<String>,
    tasks: std::collections::VecDeque<DiscussionTask>,
    waves: usize,
}
impl SearchPages {
    fn queue(&mut self, kind: DiscussionKind, item: &MyWorkItem, id: Option<&str>,
        next: &str, previous: Option<&str>, partial: &mut bool) {
        if Some(next) == previous || self.tasks.len() >= SEARCH_TASK_LIMIT {
            *partial = true;
            return;
        }
        if let Some(task) = DiscussionTask::new(kind,item,id,next) {
            self.tasks.push_back(task);
        } else {
            *partial = true;
        }
    }
    fn pending(&self) -> bool {
        self.repo_cursor.is_some() || !self.tasks.is_empty()
    }
}

struct SearchHandle {
    created: std::time::Instant,
    provider: Provider,
    host: String,
    repo: String,
    repo_path: String,
    viewer: SearchViewer,
    review: bool,
    discussions: bool,
    query_digest: [u8; 32],
    pages: SearchPages,
}
type SearchHandles = std::collections::HashMap<String, SearchHandle>;
static SEARCH_HANDLES: std::sync::OnceLock<std::sync::Mutex<SearchHandles>> = std::sync::OnceLock::new();
fn search_handles() -> &'static std::sync::Mutex<SearchHandles> {
    SEARCH_HANDLES.get_or_init(|| std::sync::Mutex::new(SearchHandles::new()))
}
fn prune_search_handles(handles: &mut SearchHandles) {
    handles.retain(|_, row| row.created.elapsed() < SEARCH_CONTINUATION_TTL);
}
fn take_search_pages(request: &GlobalRepoSearchRequest, viewer: &SearchViewer) -> AppResult<SearchPages> {
    let Some(token) = &request.cursor else { return Ok(SearchPages::default()); };
    let mut handles = search_handles().lock().map_err(|_| invalid("Search continuation unavailable."))?;
    prune_search_handles(&mut handles);
    let row = handles.get(token).ok_or_else(|| invalid("Search continuation expired."))?;
    if row.provider != request.provider || row.host != request.host || row.repo != request.repo_full_name
        || row.repo_path != request.repo_path || &row.viewer != viewer || row.review != request.review
        || row.discussions != request.discussions || row.query_digest != bb_query_digest(&request.query) {
        return Err(invalid("Search continuation identity changed."));
    }
    Ok(handles.remove(token).expect("handle verified while locked").pages)
}
fn store_search_pages(request: &GlobalRepoSearchRequest, viewer: &SearchViewer, pages: SearchPages) -> Option<String> {
    if !pages.pending() || pages.waves >= SEARCH_WAVE_LIMIT { return None; }
    let mut handles = search_handles().lock().ok()?;
    prune_search_handles(&mut handles);
    let queued: usize = handles.values().map(|row|row.pages.tasks.len()).sum();
    if handles.len() >= SEARCH_CONTINUATION_LIMIT || queued + pages.tasks.len() > SEARCH_GLOBAL_TASK_LIMIT {
        return None;
    }
    let token = uuid::Uuid::new_v4().to_string();
    handles.insert(token.clone(), SearchHandle {
        created: std::time::Instant::now(), provider: request.provider, host: request.host.clone(),
        repo: request.repo_full_name.clone(), repo_path: request.repo_path.clone(), viewer: viewer.clone(),
        review: request.review, discussions: request.discussions, query_digest: bb_query_digest(&request.query), pages,
    });
    Some(token)
}

const GH_ISSUE_FIELDS: &str = "number title url state updatedAt createdAt author { login } repository { nameWithOwner } labels(first:100) { nodes { name color } }";
const GH_COMMENTS_FIELDS: &str = "comments(first:100) { nodes { bodyText } pageInfo { hasNextPage endCursor } }";
const GH_REVIEWS_FIELDS: &str = "reviews(first:20) { nodes { id bodyText comments(first:20) { nodes { body } pageInfo { hasNextPage endCursor } } } pageInfo { hasNextPage endCursor } }";

fn match_body(request: &GlobalRepoSearchRequest, row: &Value, field: &str, partial: &mut bool) -> bool {
    match row.pointer(field).and_then(Value::as_str) {
        Some(body) => request.matches_text(body),
        None => { *partial = true; false }
    }
}

// Parse exactly one GraphQL connection; missing pageInfo is not exhaustion.
fn gh_discussion_page(request: &GlobalRepoSearchRequest, pages: &mut SearchPages, item: &MyWorkItem,
    parent: &Value, kind: DiscussionKind, previous: Option<&str>, partial: &mut bool) -> bool {
    let field = if kind == DiscussionKind::GhReviews {"/reviews"} else {"/comments"};
    let Ok((nodes, next)) = connection(parent, field) else {
        *partial = true;
        return false;
    };
    let mut matched = false;
    let max = if kind == DiscussionKind::GhReviews {20} else {100};
    *partial |= nodes.len() > max;
    for node in nodes.iter().take(max) {
        matched |= match_body(request,node,if kind == DiscussionKind::GhInline {"/body"} else {"/bodyText"},partial);
        if kind == DiscussionKind::GhReviews {
            matched |= gh_discussion_page(request,pages,item,node,DiscussionKind::GhInline,None,partial);
        }
    }
    if let Some(next) = next {
        pages.queue(kind,item,string(parent,"/id"),&next,previous,partial);
    }
    matched
}

async fn resume_gh_discussion(request: &GlobalRepoSearchRequest, task: &DiscussionTask, pages: &mut SearchPages,
    partial: &mut bool) -> AppResult<(MyWorkItem,bool)> {
    let node_id = task.node_id.as_deref().ok_or_else(|| invalid("Unproved discussion identity."))?;
    let fields = if request.review {PR_FIELDS} else {GH_ISSUE_FIELDS};
    let details = match task.kind {
        DiscussionKind::GhComments => {
            let ty = if request.review {"PullRequest"} else {"Issue"};
            format!("... on {ty} {{id {fields} comments(first:100,after:$cursor) {{ nodes {{bodyText}} pageInfo {{hasNextPage endCursor}} }} }}")
        }
        DiscussionKind::GhReviews if request.review => format!("... on PullRequest {{id {fields} reviews(first:20,after:$cursor) {{ nodes {{id bodyText comments(first:20) {{ nodes {{body}} pageInfo {{hasNextPage endCursor}} }} }} pageInfo {{hasNextPage endCursor}} }} }}"),
        DiscussionKind::GhInline if request.review => format!("... on PullRequestReview {{id pullRequest {{{fields}}} comments(first:100,after:$cursor) {{ nodes {{body}} pageInfo {{hasNextPage endCursor}} }} }}"),
        _ => return Err(invalid("Unsupported discussion continuation.")),
    };
    let query = format!("query($nodeId:ID!,$cursor:String!) {{node(id:$nodeId) {{{details}}}}}");
    let data = graphql(&request.host,&query,&[("nodeId",node_id)],Some(&task.cursor)).await?;
    if data.get("errors").and_then(Value::as_array).is_some_and(|errors| !errors.is_empty()) {
        return Err(gh_error("GitHub discussion page unavailable."));
    }
    let node = data.pointer("/data/node").ok_or_else(|| gh_error("GitHub discussion node unavailable."))?;
    if string(node,"/id") != Some(node_id) { return Err(invalid("Discussion identity changed.")); }
    let work = if task.kind == DiscussionKind::GhInline {node.get("pullRequest").ok_or_else(||invalid("Discussion parent unavailable."))?} else {node};
    let mut item = gh_item(work,&request.host).ok_or_else(||invalid("Discussion parent unreadable."))?;
    item.is_pull_request = request.review;
    if !task.same_work(request,&item) { return Err(invalid("Discussion parent changed.")); }
    let matched = gh_discussion_page(request,pages,&item,node,task.kind,Some(&task.cursor),partial);
    Ok((item,matched))
}

// DiscussionNote objects are omitted by GitLab's Notes API. Use the paginated
// Discussions endpoint, including standalone comments and inline thread replies.
const GL_DISCUSSION_NOTES_CAP: usize = 1_000;
fn gl_discussion_matches(request: &GlobalRepoSearchRequest, rows: &[Value], partial: &mut bool) -> bool {
    let mut matched = false;
    let mut remaining = GL_DISCUSSION_NOTES_CAP;
    *partial |= rows.len() > REMOTE_PAGE;
    for row in rows.iter().take(REMOTE_PAGE) {
        let Some(notes) = row.get("notes").and_then(Value::as_array) else {
            *partial = true;
            continue;
        };
        *partial |= notes.len() > remaining;
        for note in notes.iter().take(remaining) {
            match note.get("system").and_then(Value::as_bool) {
                Some(true) => {},
                Some(false) => matched |= match_body(request,note,"/body",partial),
                None => *partial = true,
            }
        }
        remaining = remaining.saturating_sub(notes.len());
    }
    matched
}

fn gl_work_route(request:&GlobalRepoSearchRequest, number: u64) -> String {
    let kind = if request.review {"merge_requests"} else {"issues"};
    format!("projects/{}/{kind}/{number}",encode_query_value(&request.repo_full_name))
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
enum GlNextPage { Exhausted, More(u32), Unknown, Invalid }

// glab --include supplies the provider's pagination header. Do not follow
// server URLs: a validated numeric next page always targets the fixed endpoint.
// Some GitLab versions/proxies omit headers; in that case a non-empty page
// remains pending until an empty page proves exhaustion.
fn gl_parse_page(text:&str,page:u32)->AppResult<(Vec<Value>,GlNextPage)> {
    let text=text.trim_start();
    let (headers,body)=if text.starts_with("HTTP/") {
        let boundary=[("\r\n\r\n",4),("\n\n",2)].into_iter()
            .filter_map(|(sep,len)|text.find(sep).map(|index|(index,len)))
            .min_by_key(|(index,_)|*index).ok_or_else(||invalid("GitLab response headers unreadable."))?;
        (Some(&text[..boundary.0]),&text[boundary.0+boundary.1..])
    } else {(None,text)};
    let rows=serde_json::from_str::<Vec<Value>>(body).map_err(|_|invalid("GitLab discussion page unreadable."))?;
    let expected=page.checked_add(1).filter(|next|*next<u32::MAX);
    let mut next=GlNextPage::Unknown;
    let mut seen_next=false;
    if let Some(headers)=headers {
        if !headers.lines().next().and_then(|line|line.split_whitespace().nth(1))
            .and_then(|status|status.parse::<u16>().ok()).is_some_and(|code|(200..300).contains(&code)) {
            return Err(invalid("GitLab response status unreadable."));
        }
        for line in headers.lines().skip(1) {
            let Some((name,value))=line.split_once(':') else {continue;};
            if name.eq_ignore_ascii_case("x-page") && value.trim().parse::<u32>().ok()!=Some(page) {
                return Err(invalid("GitLab returned a different page."));
            }
            if name.eq_ignore_ascii_case("x-next-page") {
                if seen_next {return Ok((rows,GlNextPage::Invalid));}
                seen_next=true;
                let value=value.trim();
                next=if value.is_empty() {GlNextPage::Exhausted}
                    else if let Some(number)=value.parse::<u32>().ok().filter(|number|Some(*number)==expected) {
                        GlNextPage::More(number)
                    } else {GlNextPage::Invalid};
            }
        }
    }
    if rows.is_empty() && matches!(next,GlNextPage::More(_)) {next=GlNextPage::Invalid;}
    Ok((rows,next))
}
async fn gl_read_page(host:&str,path:&str,page:u32)->AppResult<(Vec<Value>,GlNextPage)> {
    let out=super::glab::run_glab_api_for_host(host,&[path,"--include"],super::glab::GLAB_NETWORK_TIMEOUT).await
        .map_err(|_|invalid("GitLab search page unavailable."))?;
    gl_parse_page(&out.stdout_lossy(),page)
}
fn gl_next_page(next:GlNextPage,rows:usize,page:u32,partial:&mut bool)->Option<u32> {
    match next {
        GlNextPage::More(next)=>Some(next),
        GlNextPage::Exhausted=>None,
        GlNextPage::Unknown if rows==0=>None,
        GlNextPage::Unknown=>page.checked_add(1).filter(|next|*next<u32::MAX).or_else(||{*partial=true;None}),
        GlNextPage::Invalid=>{*partial=true;None},
    }
}
fn gl_collect_page(request:&GlobalRepoSearchRequest,pages:&mut SearchPages,item:&MyWorkItem,
    page:u32,rows:&[Value],next:GlNextPage,partial:&mut bool) -> bool {
    let matched=gl_discussion_matches(request,rows,partial);
    if let Some(next)=gl_next_page(next,rows.len(),page,partial) {
        pages.queue(DiscussionKind::GlDiscussions,item,None,&next.to_string(),None,partial);
    }
    matched
}
async fn gl_discussion_page(request: &GlobalRepoSearchRequest, pages: &mut SearchPages, item:&MyWorkItem,
    page:u32, partial:&mut bool) -> AppResult<bool> {
    if page == 0 || page == u32::MAX || !exact_search_item(request,item) {
        return Err(invalid("Invalid discussion source or page."));
    }
    let path = format!("{}/discussions?per_page=100&page={page}",gl_work_route(request,item.number));
    let (rows,next)=gl_read_page(&request.host,&path,page).await?;
    Ok(gl_collect_page(request,pages,item,page,&rows,next,partial))
}
async fn resume_gl_discussion(request:&GlobalRepoSearchRequest, task:&DiscussionTask, pages:&mut SearchPages,
    partial:&mut bool) -> AppResult<(MyWorkItem,bool)> {
    if task.kind != DiscussionKind::GlDiscussions || task.node_id.is_some() {
        return Err(invalid("Unsupported discussion continuation."));
    }
    let page = task.cursor.parse::<u32>().map_err(|_|invalid("Invalid discussion page."))?;
    let value = gitlab_work::read_json(&request.host,&gl_work_route(request,task.work_number)).await?;
    let item = gitlab::my_work_item_from_value(&value,request.review).ok_or_else(||invalid("Discussion parent unreadable."))?;
    if !task.same_work(request,&item) { return Err(invalid("Discussion parent changed.")); }
    let matched = gl_discussion_page(request,pages,&item,page,partial).await?;
    Ok((item,matched))
}

#[cfg(test)]
mod deeper_discussion_search_tests {
    use super::*;
    use serde_json::json;

    fn request(provider:Provider,review:bool)->GlobalRepoSearchRequest {
        GlobalRepoSearchRequest {repo_path:"/synthetic/checkout".into(), provider,
            host:(if provider==Provider::GitHub {"github.com"} else {"gitlab.example.test"}).into(),
            repo_full_name:"team/project".into(),login:"synthetic".into(),review,
            query:"needle".into(),cursor:None,discussions:true}
    }
    fn gh_work()->MyWorkItem {
        gh_item(&json!({"id":"work-1","number":7,"title":"Unrelated title","url":"https://github.com/team/project/pull/7",
            "repository":{"nameWithOwner":"team/project"},"updatedAt":"2026-01-01T00:00:00Z"}),"github.com").unwrap()
    }
    fn gl_work(review:bool)->MyWorkItem {
        let route=if review {"merge_requests"} else {"issues"};
        gitlab::my_work_item_from_value(&json!({"iid":7,"title":"Unrelated title","web_url":format!("https://gitlab.example.test/team/project/-/{route}/7"),
            "updated_at":"2026-01-01T00:00:00Z"}),review).unwrap()
    }

    #[test]
    fn github_later_review_and_nested_inline_pages_keep_work_identity() {
        let request=request(Provider::GitHub,true);
        let item=gh_work();
        let mut pages=SearchPages::default();
        let mut partial=false;
        let initial=json!({"id":"work-1","comments":{"nodes":[{"bodyText":"unrelated"}],"pageInfo":{"hasNextPage":true,"endCursor":"comment-next"}},
            "reviews":{"nodes":[{"id":"review-1","bodyText":"unrelated","comments":{"nodes":[{"body":"irrelevant"}],"pageInfo":{"hasNextPage":true,"endCursor":"inline-next"}}}],
                "pageInfo":{"hasNextPage":true,"endCursor":"review-next"}}});
        assert!(!gh_discussion_page(&request,&mut pages,&item,&initial,DiscussionKind::GhComments,None,&mut partial));
        assert!(!gh_discussion_page(&request,&mut pages,&item,&initial,DiscussionKind::GhReviews,None,&mut partial));
        assert!(!partial);
        assert_eq!(pages.tasks.len(),3);
        assert!(pages.tasks.iter().all(|task|task.same_work(&request,&item)));
        assert!(request.hit(item.clone(),false).is_none());
        let comment=pages.tasks.pop_front().unwrap();
        assert_eq!(comment.cursor,"comment-next");
        let later_comment=json!({"id":"work-1","comments":{"nodes":[{"bodyText":"needle only on second page"}],"pageInfo":{"hasNextPage":false}}});
        assert!(gh_discussion_page(&request,&mut pages,&item,&later_comment,comment.kind,Some(&comment.cursor),&mut partial));
        let inline=pages.tasks.pop_front().unwrap();
        assert_eq!(inline.node_id.as_deref(),Some("review-1"));
        let later_inline=json!({"id":"review-1","comments":{"nodes":[{"body":"needle only in reply"}],"pageInfo":{"hasNextPage":false}}});
        assert!(gh_discussion_page(&request,&mut pages,&item,&later_inline,inline.kind,Some(&inline.cursor),&mut partial));
        let review=pages.tasks.pop_front().unwrap();
        let later_review=json!({"id":"work-1","reviews":{"nodes":[{"id":"review-2","bodyText":"unrelated","comments":{"nodes":[{"body":"needle in nested review"}],"pageInfo":{"hasNextPage":true,"endCursor":"review2-next"}}}],"pageInfo":{"hasNextPage":false}}});
        assert!(gh_discussion_page(&request,&mut pages,&item,&later_review,review.kind,Some(&review.cursor),&mut partial));
        assert_eq!(pages.tasks.front().unwrap().node_id.as_deref(),Some("review-2"));
        assert!(request.hit(item.clone(),true).is_some());
        assert!(!partial);
        let mut stale=item.clone();
        stale.updated_at="2026-01-02T00:00:00Z".into();
        assert!(!review.same_work(&request,&stale));
        stale=item.clone();stale.url="https://github.com/team/project/pull/8".into();
        assert!(!review.same_work(&request,&stale));
        let repeated=json!({"id":"work-1","comments":{"nodes":[],"pageInfo":{"hasNextPage":true,"endCursor":"comment-next"}}});
        gh_discussion_page(&request,&mut pages,&item,&repeated,comment.kind,Some(&comment.cursor),&mut partial);
        assert!(partial);
    }

    #[test]
    fn gitlab_nested_discussion_note_on_later_page_matches_both_work_kinds() {
        for review in [true,false] {
            let mut request=request(Provider::GitLab,review);
            let item=gl_work(review);
            let route=gl_work_route(&request,item.number);
            assert_eq!(route,format!("projects/team%2Fproject/{}/7",if review {"merge_requests"} else {"issues"}));
            let mut partial=false;
            let mut pages=SearchPages::default();
            let first=vec![json!({"id":"unrelated","notes":[{"system":false,"body":"ordinary comment"}]});REMOTE_PAGE];
            assert!(!gl_collect_page(&request,&mut pages,&item,1,&first,GlNextPage::More(2),&mut partial));
            assert!(!partial);
            let task=pages.tasks.pop_front().unwrap();
            assert_eq!(task.kind,DiscussionKind::GlDiscussions);
            assert_eq!(task.cursor,"2");
            assert!(task.same_work(&request,&item));
            assert!(request.hit(item.clone(),false).is_none());
            let later=vec![json!({"id":"thread","notes":[{"system":false,"body":"ordinary"},{"system":false,"type":"DiscussionNote","body":"needle in nested reply"}]})];
            assert!(gl_collect_page(&request,&mut pages,&item,2,&later,GlNextPage::Exhausted,&mut partial));
            assert!(!partial && !pages.pending());
            assert!(request.hit(item.clone(),true).is_some());
            request.repo_full_name="team/other".into();
            assert!(!task.same_work(&request,&item));
            let malformed=vec![json!({"id":"malformed","notes":[{"system":true,"body":"needle"},{"system":false}]})];
            assert!(!gl_discussion_matches(&request,&malformed,&mut partial));
            assert!(partial);
        }
    }

    #[test]
    fn gitlab_pagination_headers_are_numeric_and_missing_headers_never_silently_exhaust() {
        let fixture="HTTP/2.0 200 OK\r\nX-Page: 1\r\nX-Next-Page: 2\r\n\r\n[{}]";
        let (rows,next)=gl_parse_page(fixture,1).unwrap();
        assert_eq!(rows.len(),1);assert_eq!(next,GlNextPage::More(2));
        let (_,next)=gl_parse_page("HTTP/1.1 200 OK\nX-Page: 2\nX-Next-Page: \n\n[{}]",2).unwrap();
        assert_eq!(next,GlNextPage::Exhausted);
        let (_,next)=gl_parse_page("HTTP/2.0 200 OK\nX-Next-Page: https://evil.test/page\n\n[{}]",1).unwrap();
        assert_eq!(next,GlNextPage::Invalid);
        assert!(gl_parse_page("HTTP/2.0 200 OK\nX-Page: 999\nX-Next-Page: 2\n\n[{}]",1).is_err());
        let (rows,next)=gl_parse_page("[{}]",1).unwrap();
        let mut partial=false;
        assert_eq!(gl_next_page(next,rows.len(),1,&mut partial),Some(2));
        assert!(!partial);
        assert_eq!(gl_next_page(GlNextPage::Unknown,0,2,&mut partial),None);
        assert_eq!(gl_next_page(GlNextPage::Invalid,1,2,&mut partial),None);
        assert!(partial);
    }

    #[test]
    fn opaque_discussion_handles_are_single_use_expiring_and_scope_bound() {
        let mut request=request(Provider::GitHub,true);
        let viewer=SearchViewer{login:"synthetic".into(),id:123};
        let pages=SearchPages { repo_cursor:Some("provider-cursor".into()), ..SearchPages::default() };
        let token=store_search_pages(&request,&viewer,pages).unwrap();
        request.cursor=Some("provider-cursor".into());
        assert!(take_search_pages(&request,&viewer).is_err());
        request.cursor=Some(token);
        assert!(take_search_pages(&request,&SearchViewer{login:"synthetic".into(),id:456}).is_err());
        request.provider=Provider::GitLab;
        assert!(take_search_pages(&request,&viewer).is_err());
        request.provider=Provider::GitHub;
        request.query="changed".into();
        assert!(take_search_pages(&request,&viewer).is_err());
        request.query="needle".into();
        request.review=false;
        assert!(take_search_pages(&request,&viewer).is_err());
        request.review=true;
        request.discussions=false;
        assert!(take_search_pages(&request,&viewer).is_err());
        request.discussions=true;
        request.repo_path="/synthetic/other".into();
        assert!(take_search_pages(&request,&viewer).is_err());
        request.repo_path="/synthetic/checkout".into();
        let pages=take_search_pages(&request,&viewer).unwrap();
        assert_eq!(pages.repo_cursor.as_deref(),Some("provider-cursor"));
        assert!(take_search_pages(&request,&viewer).is_err());
        let expired=store_search_pages(&request,&viewer,pages).unwrap();
        search_handles().lock().unwrap().get_mut(&expired).unwrap().created=std::time::Instant::now()-SEARCH_CONTINUATION_TTL;
        request.cursor=Some(expired);
        assert!(take_search_pages(&request,&viewer).is_err());
    }
}

#[tauri::command]
pub async fn forge_global_repo_search_page(request: GlobalRepoSearchRequest) -> AppResult<GlobalRepoSearchPage> {
    if request.query.trim().is_empty() || request.query.len() > 512
        || request.login.is_empty()
        || request.cursor.as_ref().is_some_and(|c| c.is_empty() || c.len() > 2048) {
        return Err(invalid("Invalid global search request."));
    }
    if request.provider == Provider::Bitbucket {
        return bb_global_repo_search_page(request).await;
    }
    let origin = fresh_search_origin(&request).await?;
    let viewer = search_viewer(request.provider,&request.host).await?;
    if !viewer.login.eq_ignore_ascii_case(&request.login) {
        return Err(invalid("The active account changed."));
    }
    let mut pages = take_search_pages(&request,&viewer)?;
    pages.waves += 1;
    let mut partial = false;
    let mut items = Vec::new();
    if !pages.tasks.is_empty() {
        // One bounded wave advances the tasks already queued, never recursively
        // follows a new cursor within that same wave.
        let budget = pages.tasks.len().min(SEARCH_TASK_WAVE);
        for _ in 0..budget {
            let Some(task) = pages.tasks.pop_front() else { break; };
            let result = match request.provider {
                Provider::GitHub => resume_gh_discussion(&request,&task,&mut pages,&mut partial).await,
                Provider::GitLab => resume_gl_discussion(&request,&task,&mut pages,&mut partial).await,
                Provider::Bitbucket => unreachable!(),
            };
            match result {
                Ok(item) => items.push(item),
                Err(_) => partial = true,
            }
        }
    } else {
        let previous = pages.repo_cursor.take();
        let page_size = if request.discussions {10} else {REMOTE_PAGE};
        let next = match request.provider {
            Provider::GitHub => {
                let (owner, name) = request.repo_full_name.split_once('/').ok_or_else(||invalid("Invalid repository."))?;
                let kind = if request.review {"pullRequests"} else {"issues"};
                let fields = if request.review {PR_FIELDS} else {GH_ISSUE_FIELDS};
                let comments = if request.discussions {GH_COMMENTS_FIELDS} else {""};
                let reviews = if request.discussions && request.review {GH_REVIEWS_FIELDS} else {""};
                let query = format!("query($owner:String!,$name:String!,$cursor:String) {{ repository(owner:$owner,name:$name) {{ {kind}(first:{page_size},after:$cursor,orderBy:{{field:UPDATED_AT,direction:DESC}}) {{ nodes {{ id {fields} bodyText {comments} {reviews} }} pageInfo {{ hasNextPage endCursor }} }} }} }}");
                let data = graphql(&request.host,&query,&[("owner",owner),("name",name)],previous.as_deref()).await.map_err(|_|invalid("GitHub repository search unavailable."))?;
                let (rows,next) = connection(&data,&format!("/data/repository/{kind}"))?;
                partial |= rows.len() > page_size;
                for row in rows.iter().take(page_size) {
                    let Some(mut item) = gh_item(row,&request.host) else {partial=true; continue;};
                    item.is_pull_request = request.review;
                    if !exact_search_item(&request,&item) {partial=true; continue;}
                    let mut content=match_body(&request,row,"/bodyText",&mut partial);
                    if request.discussions {
                        content |= gh_discussion_page(&request,&mut pages,&item,row,DiscussionKind::GhComments,None,&mut partial);
                        if request.review {
                            content |= gh_discussion_page(&request,&mut pages,&item,row,DiscussionKind::GhReviews,None,&mut partial);
                        }
                    }
                    items.push((item,content));
                }
                next
            }
            Provider::GitLab => {
                let kind = if request.review {"merge_requests"} else {"issues"};
                let page:u32 = match &previous {
                    Some(cursor) => cursor.parse().map_err(|_|invalid("Invalid search page."))?,
                    None => 1,
                };
                if page==0 || page==u32::MAX {return Err(invalid("Invalid search page."));}
                let url=format!("projects/{}/{kind}?scope=all&order_by=updated_at&sort=desc&per_page={page_size}&page={page}",encode_query_value(&request.repo_full_name));
                let (rows,next_page)=gl_read_page(&request.host,&url,page).await?;
                partial |= rows.len() > page_size;
                for row in rows.iter().take(page_size) {
                    let Some(item)=gitlab::my_work_item_from_value(row,request.review) else {partial=true;continue;};
                    if !exact_search_item(&request,&item) {partial=true;continue;}
                    let mut content=match_body(&request,row,"/description",&mut partial);
                    if request.discussions {
                        match gl_discussion_page(&request,&mut pages,&item,1,&mut partial).await {
                            Ok(matched) => content |= matched,
                            Err(_) => partial=true,
                        }
                    }
                    items.push((item,content));
                }
                gl_next_page(next_page,rows.len(),page,&mut partial).map(|next|next.to_string())
            }
            Provider::Bitbucket=>unreachable!(),
        };
        pages.repo_cursor=next.filter(|cursor| {
            if cursor.is_empty() || cursor.len()>2048 || Some(cursor)==previous.as_ref() {
                partial=true;
                false
            } else {true}
        });
    }
    let after = search_viewer(request.provider,&request.host).await?;
    let current_origin = fresh_search_origin(&request).await?;
    if after != viewer || current_origin != origin {
        return Err(invalid("Search account or repository identity changed."));
    }
    let has_more = pages.pending();
    let next_cursor = store_search_pages(&request,&viewer,pages);
    partial |= has_more && next_cursor.is_none();
    Ok(GlobalRepoSearchPage {
        items:items.into_iter().filter_map(|(item,content)|request.hit(item,content)).collect(),
        next_cursor,partial,
    })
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
