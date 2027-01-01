//! Bitbucket published inline-thread count receipts. Only a complete Detail
//! read may publish a receipt, never a list request or provider comment_count.
//! No bodies, credentials, or React query cache entries are retained here.
use super::*;
use std::{
    collections::{HashMap, HashSet},
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};

const TTL: Duration = Duration::from_secs(30);
const CAPACITY: usize = 256;
const SOURCE_TTL: Duration = Duration::from_secs(120);
const MAX_ROWS: usize = 200;

#[derive(Clone, Debug, PartialEq, Eq)]
struct Target {
    repo: String,
    number: u64,
    url: String,
    route: String,
}
impl Target {
    fn new(repo: &str, number: u64) -> Option<Self> {
        if number == 0 || repo.len() > 512 {
            return None;
        }
        let route = format!("{}/{number}", global_search_route(repo).ok()?);
        Some(Self {
            repo: repo.into(),
            number,
            url: format!("https://{BB_HOST}/{repo}/pull-requests/{number}"),
            route,
        })
    }

    fn from_url(raw: &str) -> Option<Self> {
        if raw.len() > 2048 {
            return None;
        }
        let url = reqwest::Url::parse(raw).ok()?;
        if url.scheme() != "https" || url.host_str() != Some(BB_HOST)
            || url.port().is_some() || !url.username().is_empty() || url.password().is_some()
            || url.query().is_some() || url.fragment().is_some() {
            return None;
        }
        let parts: Vec<_> = url.path_segments()?.collect();
        let [owner, repo, "pull-requests", number] = parts.as_slice() else {
            return None;
        };
        let target = Self::new(&format!("{owner}/{repo}"), number.parse().ok()?)?;
        (target.url == raw).then_some(target)
    }
}

#[derive(Clone)]
struct Snapshot {
    updated_on: String,
    viewer: String,
    generation: u64,
}
struct Receipt {
    snapshot: Snapshot,
    count: u64,
    observed_at: Instant,
}
struct Slot {
    id: uuid::Uuid,
    started: Instant,
    receipt: Option<Receipt>,
}
#[derive(Default)]
struct Store {
    slots: HashMap<String, Slot>,
    sources: HashMap<String, (Snapshot, Instant)>,
    mutations: usize,
    revision: u64,
}
impl Store {
    fn advance(&mut self) { self.revision = self.revision.saturating_add(1); }
    fn prune(&mut self, now: Instant) {
        self.slots.retain(|_, slot| {
            let time = slot.receipt.as_ref().map_or(slot.started, |receipt| receipt.observed_at);
            now.saturating_duration_since(time) < TTL
        });
        self.sources.retain(|_, (_, observed)| now.saturating_duration_since(*observed) < SOURCE_TTL);
    }

    fn begin(&mut self, target: &Target, now: Instant) -> Option<uuid::Uuid> {
        self.prune(now);
        // Every explicit reread retires the previous receipt, even on failure.
        self.slots.remove(&target.url);
        self.advance();
        if self.mutations != 0 {
            return None;
        }
        if self.slots.len() >= CAPACITY {
            let oldest = self.slots.iter().min_by_key(|(_, slot)| slot.started)
                .map(|(url, _)| url.clone())?;
            self.slots.remove(&oldest);
        }
        let id = uuid::Uuid::new_v4();
        self.slots.insert(target.url.clone(), Slot { id, started: now, receipt: None });
        Some(id)
    }

    fn publish(&mut self, target: &Target, id: uuid::Uuid, receipt: Receipt, now: Instant) {
        self.prune(now);
        if self.mutations != 0 || now.saturating_duration_since(receipt.observed_at) >= TTL {
            return;
        }
        if let Some(slot) = self.slots.get_mut(&target.url).filter(|slot| slot.id == id) {
            slot.receipt = Some(receipt);
            self.advance();
        }
    }

    fn get(&self, target: &Target, snapshot: &Snapshot, now: Instant) -> Option<u64> {
        if self.mutations != 0 {
            return None;
        }
        let receipt = self.slots.get(&target.url)?.receipt.as_ref()?;
        (now.saturating_duration_since(receipt.observed_at) < TTL
            && receipt.snapshot.viewer == snapshot.viewer
            && receipt.snapshot.generation == snapshot.generation
            && receipt.snapshot.updated_on == snapshot.updated_on)
            .then_some(receipt.count)
    }

    fn mutation_begin(&mut self) {
        self.slots.clear();
        self.mutations = self.mutations.saturating_add(1);
        self.advance();
    }
    fn mutation_end(&mut self) {
        // A transport error may mean the write landed. Invalidate on both
        // success and failure, and do not publish while any write is in flight.
        self.slots.clear();
        self.mutations = self.mutations.saturating_sub(1);
        self.advance();
    }
}

static STORE: OnceLock<Mutex<Store>> = OnceLock::new();
fn store() -> &'static Mutex<Store> {
    STORE.get_or_init(|| Mutex::new(Store::default()))
}

#[derive(Clone, Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CountState {
    generation: String,
    revision: String,
    busy: bool,
}
fn state(cache: &Store) -> CountState {
    CountState {
        generation: http::credential_generation().to_string(),
        revision: cache.revision.to_string(),
        busy: cache.mutations != 0,
    }
}
static EVENT_APP: OnceLock<tauri::AppHandle> = OnceLock::new();
pub(crate) fn install_events(app: tauri::AppHandle) {
    let _ = EVENT_APP.set(app);
}
fn notify_state() {
    use tauri::Emitter;
    if let (Some(app), Ok(cache)) = (EVENT_APP.get(), store().lock()) {
        let snapshot = state(&cache);
        drop(cache);
        let _ = app.emit("bb-discussion-count-state", snapshot);
    }
}
#[tauri::command]
pub(crate) async fn forge_bb_discussion_count_state() -> Option<CountState> {
    store().lock().ok().map(|cache| state(&cache))
}

pub(super) struct MutationGuard(bool);
pub(super) fn mutation() -> MutationGuard {
    let active = store().lock().is_ok_and(|mut cache| {
        cache.mutation_begin();
        true
    });
    if active {notify_state();}
    MutationGuard(active)
}
impl Drop for MutationGuard {
    fn drop(&mut self) {
        if self.0 {
            if let Ok(mut cache) = store().lock() {
                cache.mutation_end();
            }
            notify_state();
        }
    }
}

fn clear_receipts() {
    if let Ok(mut cache) = store().lock() {
        cache.slots.clear();
        cache.advance();
    }
    notify_state();
}

async fn exact_local_target(repo_path: &str, number: u64) -> Option<Target> {
    let info = crate::git::repo::validate_repo(repo_path.to_owned()).await.ok()?;
    if std::fs::canonicalize(repo_path).ok()? != std::fs::canonicalize(&info.root).ok()? {
        return None;
    }
    let out = crate::git::runner::run_git(
        Some(&info.root), &["remote", "get-url", "origin"], crate::git::runner::DEFAULT_TIMEOUT,
    ).await.ok()?;
    let raw = out.stdout_lossy();
    let url = raw.trim();
    if crate::forge::remote_host(url).as_deref() != Some(BB_HOST)
        || crate::forge::web_authority(url).as_deref() != Some(BB_HOST) {
        return None;
    }
    Target::new(&crate::forge::remote_path(url)?, number)
}

/// Raw timestamp, not the neutral model's lossy millisecond sort key. Exact
/// URL, destination repo and number must come back from the authenticated GET.
fn proved_updated_on(row: &serde_json::Value, target: &Target) -> Option<String> {
    let item = global_search_item(row, &target.repo)?;
    if item.number != target.number || item.url != target.url
        || item.repo_full_name != target.repo {
        return None;
    }
    let raw = row.get("updated_on")?.as_str()?;
    if raw.len() > 128 || chrono::DateTime::parse_from_rfc3339(raw).is_err() {
        return None;
    }
    Some(raw.to_owned())
}

/// Qualify only a Detail that could be consumed by a currently known list
/// source. Direct remote-MR opens with no recent row do not pay extra proof I/O.
pub(super) fn remember_source(url: &str, source: &crate::forge::model::BitbucketDiscussionSource) {
    let Some(target) = Target::from_url(url) else { return; };
    let Ok(generation) = source.generation.parse::<u64>() else { return; };
    if http::credential_generation() != generation {return;}
    let mut changed=false;
    if let Ok(mut cache) = store().lock() {
        let now=Instant::now();cache.prune(now);
        if cache.mutations!=0 {return;}
        if cache.sources.len()>=CAPACITY && !cache.sources.contains_key(&target.url) {
            if let Some(oldest)=cache.sources.iter().min_by_key(|(_,(_,at))|*at).map(|(url,_)|url.clone()) {
                cache.sources.remove(&oldest);
            }
        }
        let next=Snapshot{viewer:source.viewer_uuid.clone(),generation,updated_on:source.updated_on.clone()};
        if let Some((old,_))=cache.sources.get(&target.url) {
            if old.viewer==next.viewer && old.generation==next.generation
                && chrono::DateTime::parse_from_rfc3339(&old.updated_on).ok()>chrono::DateTime::parse_from_rfc3339(&next.updated_on).ok() {
                // A slow older list read never rolls the active revision back.
                return;
            }
            if old.viewer!=next.viewer || old.generation!=next.generation || old.updated_on!=next.updated_on {
                cache.slots.remove(&target.url);
                cache.advance();
                changed=true;
            }
        }
        cache.sources.insert(target.url,(next,now));
    }
    if changed {notify_state();}
}

fn expected_source(url:&str,generation:u64)->Option<Snapshot> {
    let mut cache=store().lock().ok()?;
    cache.prune(Instant::now());
    if cache.mutations!=0 {return None;}
    cache.sources.get(url).filter(|(row,_)|row.generation==generation).map(|(row,_)|row.clone())
}

pub(super) async fn account_unchanged(creds: &BbCredentials, viewer: &str, generation: u64) -> bool {
    let current = http::load_credentials().await.ok();
    current.as_ref().is_some_and(|current| current.email == creds.email && current.token == creds.token)
        && http::credential_generation() == generation
        && global_search_viewer(creds).await.ok().as_deref() == Some(viewer)
        && http::credential_generation() == generation
}

pub(super) fn source_for_pr(pr: &BbPr, repo: &str, viewer: &str, generation: u64)
    -> Option<crate::forge::model::BitbucketDiscussionSource> {
    let target = Target::new(repo, pr.id)?;
    if html_href(&pr.links) != target.url || endpoint_repo(&pr.destination) != target.repo
        || !matches!(pr.state.as_str(), "OPEN"|"MERGED"|"DECLINED"|"SUPERSEDED")
        || pr.updated_on.len() > 128 || chrono::DateTime::parse_from_rfc3339(&pr.updated_on).is_err() {
        return None;
    }
    Some(crate::forge::model::BitbucketDiscussionSource {
        viewer_uuid: viewer.into(), generation: generation.to_string(), updated_on: pr.updated_on.clone(),
    })
}

pub(super) async fn local_repo_matches(repo_path:&str,repo:&str)->bool {
    exact_local_target(repo_path,1).await.is_some_and(|target|target.repo==repo)
}

async fn read_updated_on(creds: &BbCredentials, target: &Target) -> Option<String> {
    let row: serde_json::Value = http::bb_global_search_json(creds, &target.route).await.ok()?;
    proved_updated_on(&row, target)
}

pub(super) struct DetailProof {
    target: Target,
    snapshot: Snapshot,
    ticket: uuid::Uuid,
}
impl DetailProof {
    pub(super) fn viewer(&self) -> &str {
        &self.snapshot.viewer
    }
}

/// Strict qualification is optional: Detail still works on the ordinary path
/// if the extra identity/revision proof is unavailable.
pub(super) async fn begin_detail(
    creds: &BbCredentials, repo_path: &str, base: &str, number: u64, generation: u64,
) -> Option<DetailProof> {
    let expected = Target::new(base.strip_prefix("repositories/")?, number)?;
    let Some(expected_row)=expected_source(&expected.url,generation) else {
        // No current list row asked for this receipt. Retire any old publication
        // without triggering an unrelated account/Detail network proof.
        let retired=store().lock().ok().is_some_and(|mut cache| {
            let retired=cache.slots.remove(&expected.url).is_some();
            if retired {cache.advance();}
            retired
        });
        if retired {notify_state();}
        return None;
    };
    let ticket = store().lock().ok()?.begin(&expected, Instant::now());
    notify_state();
    let ticket = ticket?;
    let Some(target) = exact_local_target(repo_path, number).await else {
        clear_receipts();
        return None;
    };
    if target != expected {return None;}
    if target.route != format!("{base}/pullrequests/{number}")
        || http::credential_generation() != generation {
        return None;
    }
    let (viewer, updated_on) = tokio::join!(global_search_viewer(creds), read_updated_on(creds, &target));
    let viewer = viewer.ok()?;
    let updated_on = updated_on?;
    if http::credential_generation() != generation
        || viewer != expected_row.viewer || updated_on != expected_row.updated_on {
        return None;
    }
    Some(DetailProof { target, snapshot: Snapshot { updated_on, viewer, generation }, ticket })
}

#[derive(Deserialize)]
struct StrictCommentPage {
    // Missing values are NOT an empty page.
    values: Vec<BbComment>,
    next: Option<String>,
}
fn valid_comment_ids(rows: &[BbComment], seen: &mut HashSet<u64>) -> bool {
    rows.len() <= 100 && rows.iter().all(|row| row.id != 0 && seen.insert(row.id)
        && row.parent.as_ref().is_none_or(|parent| parent.id != 0)
        && row.inline.as_ref().is_none_or(|inline| !inline.path.is_empty()))
}

/// Same normalized Detail input, but qualify every page with the precise
/// authenticated PR route (no redirects, malformed/duplicate IDs or cycles).
/// At the cap retain the ordinary partial Detail UX without publishing count.
pub(super) async fn read_comments(
    creds: &BbCredentials, proof: &DetailProof,
) -> AppResult<(Vec<BbComment>, bool)> {
    let route = format!("{}/comments", proof.target.route);
    let mut next = format!("{BB_API_BASE}{route}?pagelen=100");
    let mut urls = HashSet::new();
    let mut ids = HashSet::new();
    let mut all = Vec::new();
    for _ in 0..BB_MAX_PAGES {
        if !urls.insert(global_search_cursor_digest(&next)) {
            return Err(AppError::Bitbucket("Discussion proof unavailable.".into()));
        }
        let page: StrictCommentPage = http::bb_global_search_json(creds, &next).await?;
        if !valid_comment_ids(&page.values, &mut ids) {
            return Err(AppError::Bitbucket("Discussion proof unavailable.".into()));
        }
        if page.values.is_empty() && page.next.is_some() {
            return Err(AppError::Bitbucket("Discussion proof unavailable.".into()));
        }
        all.extend(page.values);
        match page.next {
            None => return Ok((all, false)),
            Some(value) => match global_search_comment_next(&route, &value) {
                Some(url) => next = url,
                None => return Err(AppError::Bitbucket("Discussion proof unavailable.".into())),
            },
        }
    }
    Ok((all, true))
}

fn exact_normalized_count(threads: &[ReviewThreadOut], truncated: bool) -> Option<u64> {
    if truncated || threads.len() > BB_MAX_PAGES * 100 {
        return None;
    }
    let mut ids = HashSet::new();
    threads.iter().all(|thread| !thread.id.is_empty() && ids.insert(&thread.id)
        && !thread.comments.is_empty()).then_some(threads.len() as u64)
}

/// Finish asynchronously after the existing Detail response's normalized
/// result is ready. Do not make opening the MR wait for the trailing proof.
pub(super) fn finish_detail(
    creds: BbCredentials, repo_path: String, proof: DetailProof,
    threads: &[ReviewThreadOut], truncated: bool,
) {
    let Some(count) = exact_normalized_count(threads, truncated) else { return; };
    let observed_at = Instant::now();
    tauri::async_runtime::spawn(async move {
        if http::credential_generation() != proof.snapshot.generation {
            return;
        }
        let (viewer, updated_on, origin) = tokio::join!(
            global_search_viewer(&creds), read_updated_on(&creds, &proof.target),
            exact_local_target(&repo_path, proof.target.number),
        );
        let current = http::load_credentials().await.ok();
        if viewer.ok().as_deref() != Some(proof.snapshot.viewer.as_str())
            || updated_on.as_deref() != Some(proof.snapshot.updated_on.as_str())
            || origin.as_ref() != Some(&proof.target)
            || current.as_ref().is_none_or(|current| current.email != creds.email || current.token != creds.token)
            || http::credential_generation() != proof.snapshot.generation {
            return;
        }
        if let Ok(mut cache) = store().lock() {
            cache.publish(&proof.target, proof.ticket, Receipt {
                snapshot: proof.snapshot, count, observed_at,
            }, Instant::now());
        }
        notify_state();
    });
}

/// Future list source must supply the raw provider updated_on and the stable
/// account envelope from its own fetched row, not a stale display login or the
/// existing millisecond sort key. The displayed repository PR list supplies these exact axes.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CachedDiscussionRow {
    url: String,
    updated_on: String,
}
#[derive(Serialize, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CachedDiscussionCount {
    url: String,
    count: u64,
    valid_for_ms: u64,
}

fn parse_rows(rows: Vec<CachedDiscussionRow>) -> Vec<(Target, String)> {
    let mut seen = HashMap::<String, Option<(Target, String)>>::new();
    for row in rows {
        if row.updated_on.len() > 128 || chrono::DateTime::parse_from_rfc3339(&row.updated_on).is_err() {
            continue;
        }
        let Some(target) = Target::from_url(&row.url) else { continue; };
        match seen.entry(target.url.clone()) {
            std::collections::hash_map::Entry::Vacant(slot) => {
                slot.insert(Some((target, row.updated_on)));
            }
            std::collections::hash_map::Entry::Occupied(mut slot) => {
                if slot.get().as_ref().is_some_and(|(_, stamp)| stamp != &row.updated_on) {
                    slot.insert(None);
                }
            }
        }
    }
    seen.into_values().flatten().collect()
}

fn matching_counts(cache: &Store, rows: &[(Target, String)], viewer: &str, generation: u64,
    now: Instant) -> Vec<CachedDiscussionCount> {
    rows.iter().filter_map(|(target, updated_on)| {
        let snapshot = Snapshot { updated_on: updated_on.clone(), viewer: viewer.into(), generation };
        let count = cache.get(target, &snapshot, now)?;
        let observed_at = cache.slots.get(&target.url)?.receipt.as_ref()?.observed_at;
        let valid_for_ms = TTL.saturating_sub(now.saturating_duration_since(observed_at)).as_millis() as u64;
        (valid_for_ms > 0).then_some(CachedDiscussionCount { url: target.url.clone(), count, valid_for_ms })
    }).collect()
}

/// Cache-only for rows: the only possible provider request is a bounded
/// account verification for the entire batch; never load per-row discussions.
/// The displayed repository PR list supplies the qualified source envelope.
#[tauri::command]
pub(crate) async fn forge_bb_cached_discussion_counts(
    viewer_uuid: String, generation: String, revision: String, rows: Vec<CachedDiscussionRow>,
) -> AppResult<Vec<CachedDiscussionCount>> {
    if rows.len() > MAX_ROWS {
        return Err(AppError::InvalidArgument("Too many cached discussion summaries.".into()));
    }
    let Ok(generation) = generation.parse::<u64>() else { return Ok(Vec::new()); };
    let Ok(revision) = revision.parse::<u64>() else { return Ok(Vec::new()); };
    if !valid_search_uuid(&viewer_uuid) || http::credential_generation() != generation {
        return Ok(Vec::new());
    }
    let rows = parse_rows(rows);
    let possible = store().lock().ok().is_some_and(|mut cache| {
        cache.prune(Instant::now());
        cache.revision == revision && !matching_counts(&cache, &rows, &viewer_uuid, generation, Instant::now()).is_empty()
    });
    if !possible {
        return Ok(Vec::new());
    }
    let Ok(creds) = http::load_credentials().await else { return Ok(Vec::new()); };
    if global_search_viewer(&creds).await.ok().as_deref() != Some(viewer_uuid.as_str())
        || http::credential_generation() != generation {
        return Ok(Vec::new());
    }
    let current = http::load_credentials().await.ok();
    if current.as_ref().is_none_or(|current| current.email != creds.email || current.token != creds.token)
        || http::credential_generation() != generation {
        return Ok(Vec::new());
    }
    let counts = store().lock().ok().filter(|cache| cache.revision == revision).map(|cache| matching_counts(
        &cache, &rows, &viewer_uuid, generation, Instant::now(),
    )).unwrap_or_default();
    if http::credential_generation() != generation {
        return Ok(Vec::new());
    }
    Ok(counts)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const VIEWER: &str = "{12345678-1234-1234-1234-123456789abc}";
    const OTHER: &str = "{22345678-1234-1234-1234-123456789abc}";
    const STAMP: &str = "2026-01-01T12:00:00.123456+00:00";

    fn target() -> Target {
        Target::new("team/project", 42).unwrap()
    }
    fn snapshot(viewer: &str, generation: u64, stamp: &str) -> Snapshot {
        Snapshot { viewer: viewer.into(), generation, updated_on: stamp.into() }
    }
    fn receipt(viewer: &str, generation: u64, stamp: &str, observed_at: Instant) -> Receipt {
        Receipt {snapshot: snapshot(viewer, generation, stamp), count: 1, observed_at}
    }

    #[test]
    fn normalized_complete_threads_not_raw_comments_count_one() {
        let page: StrictCommentPage = serde_json::from_value(json!({"values":[
            {"id":1,"content":{"raw":"ordinary one"}},
            {"id":2,"content":{"raw":"ordinary two"}},
            {"id":10,"content":{"raw":"live inline root"},"inline":{"path":"src/lib.rs","to":7}},
            {"id":11,"content":{"raw":"first reply"},"parent":{"id":10}},
            {"id":12,"content":{"raw":"nested reply"},"parent":{"id":11}},
            {"id":20,"deleted":true,"inline":{"path":"src/other.rs","to":1}},
            {"id":30,"pending":true,"inline":{"path":"src/draft.rs","to":1}}
        ]})).unwrap();
        assert!(valid_comment_ids(&page.values,&mut HashSet::new()));
        let threads = group_bb_threads(page.values, VIEWER);
        assert_eq!(threads.len(),1);
        assert_eq!(threads[0].id,"10");
        assert_eq!(threads[0].comments.len(),3);
        assert_eq!(exact_normalized_count(&threads,false),Some(1));
        assert_eq!(exact_normalized_count(&threads,true),None);
        assert_eq!(exact_normalized_count(&[],false),Some(0));
        assert_eq!(exact_normalized_count(&[],true),None);
    }

    #[test]
    fn exact_count_receipt_refuses_other_viewer_generation_revision_and_url() {
        let now=Instant::now();
        let target=target();
        let mut cache=Store::default();
        let ticket=cache.begin(&target,now).unwrap();
        cache.publish(&target,ticket,receipt(VIEWER,7,STAMP,now),now);
        let exact=snapshot(VIEWER,7,STAMP);
        assert_eq!(cache.get(&target,&exact,now),Some(1));
        assert_eq!(cache.get(&target,&snapshot(OTHER,7,STAMP),now),None);
        assert_eq!(cache.get(&target,&snapshot(VIEWER,8,STAMP),now),None);
        // Same millisecond but different provider revision is not equal.
        assert_eq!(cache.get(&target,&snapshot(VIEWER,7,"2026-01-01T12:00:00.123457+00:00"),now),None);
        assert_eq!(cache.get(&target,&snapshot(VIEWER,7,"2026-01-01T12:00:00.123Z"),now),None);
        assert_eq!(cache.get(&Target::new("team/other",42).unwrap(),&exact,now),None);
        assert_eq!(cache.get(&Target::new("team/project",43).unwrap(),&exact,now),None);
        assert_eq!(cache.get(&target,&exact,now+TTL),None);
        let rows=parse_rows(vec![
            CachedDiscussionRow{url:target.url.clone(),updated_on:STAMP.into()},
            CachedDiscussionRow{url:"https://evil.test/team/project/pull-requests/42".into(),updated_on:STAMP.into()},
            CachedDiscussionRow{url:"https://bitbucket.org/team/project/pull-requests/43".into(),updated_on:STAMP.into()},
        ]);
        assert_eq!(matching_counts(&cache,&rows,VIEWER,7,now),vec![CachedDiscussionCount{url:target.url.clone(),count:1,valid_for_ms:30_000}]);
    }

    #[test]
    fn detail_reread_truncation_or_mutation_cannot_republish_old_receipt() {
        let now=Instant::now();
        let target=target();
        let mut cache=Store::default();
        let old=cache.begin(&target,now).unwrap();
        cache.publish(&target,old,receipt(VIEWER,1,STAMP,now),now);
        let exact=snapshot(VIEWER,1,STAMP);
        assert_eq!(cache.get(&target,&exact,now),Some(1));
        let reread=cache.begin(&target,now).unwrap();
        assert_eq!(cache.get(&target,&exact,now),None);
        // A prior async completion cannot overwrite the latest incomplete read.
        cache.publish(&target,old,receipt(VIEWER,1,STAMP,now),now);
        assert_eq!(cache.get(&target,&exact,now),None);
        cache.mutation_begin();
        assert!(cache.begin(&target,now).is_none());
        cache.mutation_end();
        cache.publish(&target,reread,receipt(VIEWER,1,STAMP,now),now);
        assert_eq!(cache.get(&target,&exact,now),None);
        let fresh=cache.begin(&target,now).unwrap();
        cache.publish(&target,fresh,receipt(VIEWER,1,STAMP,now),now);
        assert_eq!(cache.get(&target,&exact,now),Some(1));
        cache.mutation_begin();
        cache.mutation_end(); // success, failure or ambiguous remote commit
        assert_eq!(cache.get(&target,&exact,now),None);
    }

    #[test]
    fn receipt_state_event_has_only_generation_revision_and_busy() {
        let mut cache=Store::default();
        cache.mutation_begin();
        let event=serde_json::to_value(state(&cache)).unwrap();
        assert_eq!(event.as_object().unwrap().len(),3);
        assert!(event.get("generation").unwrap().is_string());
        assert!(event.get("revision").unwrap().is_string());
        assert_eq!(event.get("busy").unwrap().as_bool(),Some(true));
        cache.mutation_end();
        assert!(!state(&cache).busy);
    }

    #[test]
    fn list_source_preserves_raw_provider_revision_and_viewer_generation() {
        let target=target();
        let row=json!({"id":42,"state":"OPEN","title":"synthetic",
            "destination":{"repository":{"full_name":"team/project"}},
            "links":{"html":{"href":target.url.clone()}},"updated_on":STAMP});
        let pr: BbPr=serde_json::from_value(row).unwrap();
        let source=source_for_pr(&pr,"team/project",VIEWER,7).unwrap();
        assert_eq!(source.updated_on,STAMP);
        assert_eq!(source.viewer_uuid,VIEWER);
        assert_eq!(source.generation,"7");
        assert!(source_for_pr(&pr,"team/other",VIEWER,7).is_none());
    }

    #[test]
    fn strict_api_identity_revision_and_pages_fail_closed() {
        let target=target();
        let row=json!({"id":42,"state":"OPEN","title":"synthetic",
            "destination":{"repository":{"full_name":"team/project"}},
            "links":{"html":{"href":target.url.clone()}},
            "updated_on":STAMP});
        assert_eq!(proved_updated_on(&row,&target).as_deref(),Some(STAMP));
        let mut wrong=row.clone();
        wrong["updated_on"]=json!("unknown");
        assert!(proved_updated_on(&wrong,&target).is_none());
        wrong=row.clone();wrong["id"]=json!(43);
        assert!(proved_updated_on(&wrong,&target).is_none());
        wrong=row.clone();wrong["destination"]["repository"]["full_name"]=json!("team/other");
        assert!(proved_updated_on(&wrong,&target).is_none());
        wrong=row.clone();wrong["links"]["html"]["href"]=json!("https://evil.test/team/project/pull-requests/42");
        assert!(proved_updated_on(&wrong,&target).is_none());
        for url in [
            "https://bitbucket.org/team/project/pull-requests/042",
            "https://bitbucket.org/team/project/pull-requests/42?foo",
            "https://bitbucket.org/team/project/pull-requests/42/extra",
            "https://wrong@bitbucket.org/team/project/pull-requests/42",
            "https://bitbucket.org/team/project/pull-requests/42#anchor",
        ] {
            assert!(Target::from_url(url).is_none());
        }
        assert!(serde_json::from_value::<StrictCommentPage>(json!({})).is_err());
        let duplicates: StrictCommentPage=serde_json::from_value(json!({"values":[{"id":1},{"id":1}]})).unwrap();
        assert!(!valid_comment_ids(&duplicates.values,&mut HashSet::new()));
        let route=format!("{}/comments",target.route);
        assert!(global_search_comment_next(&route,"https://api.bitbucket.org/2.0/repositories/team/project/pullrequests/43/comments?page=2").is_none());
        assert!(global_search_comment_next(&route,"https://evil.test/2.0/repositories/team/project/pullrequests/42/comments?page=2").is_none());
        assert!(global_search_comment_next(&route,"https://api.bitbucket.org/2.0/repositories/team/project/pullrequests/42/comments?page=2").is_some());
        assert!(global_search_comment_next(&route,"https://api.bitbucket.org/2.0/repositories/team/project/pullrequests/42/comments?page=2&q=private").is_none());
        assert!(global_search_comment_next(&route,"https://api.bitbucket.org/2.0/repositories/team/project/pullrequests/42/comments?page=2&fields=values").is_none());
        assert!(global_search_comment_next(&route,"").is_none());
        assert_eq!(global_search_cursor_digest("https://api.bitbucket.org/2.0/repositories/team/project/pullrequests/42/comments?page=2&pagelen=100"),global_search_cursor_digest("https://api.bitbucket.org/2.0/repositories/team/project/pullrequests/42/comments?pagelen=100&page=2"));
    }
}
