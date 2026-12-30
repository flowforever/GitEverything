//! Closed Core contract for a shared notification inbox (AG005).
//!
//! The existing renderer inbox is still per-window. There is intentionally no
//! production constructor, Tauri command, guest permission, OS notification
//! call, or event emission in this module. A real internal route must first
//! qualify the native app-data/profile identity, secure durable CAS writer,
//! registered same-owner window identity, and native event/clock issuer.
//! A fixture commit models these receipts; it never proves filesystem ACLs,
//! fsync, cross-process exclusion, or actual cross-window delivery.
//!
//! Intended internal route: native snapshot, record with one-shot producer
//! event identity, mark/read and remove exact observed IDs; return durable
//! revision + receipt. Broadcast only invalidation to the exact registered
//! windows after acknowledged commit, not rows, paths, drafts or actions.
//! An origin-renderer action closure stays local and is never in this type.

use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashSet},
    sync::{Arc, Mutex, Weak},
};
use uuid::Uuid;

const SCHEMA_VERSION: u16 = 1;
const MAX_ROWS: usize = 50;
const MAX_RECEIPTS: usize = 256;
const MAX_WINDOWS: usize = 32;
const DEDUPE_WINDOW_MS: u64 = 8_000;
const MAX_SNAPSHOT_BYTES: usize = 2 * 1024 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Error {
    Denied,
    Invalid,
    Stale,
    Unavailable,
}
type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
enum Namespace {
    Normal,
    ColdStart(Option<String>),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Profile {
    app_id: String,
    // Native issuer must derive this from the retained canonical app-data
    // owner/identity, not a frontend path, environment guess or raw digest.
    root_identity: [u8; 32],
    namespace: Namespace,
}
impl Profile {
    fn valid(&self) -> bool {
        !self.app_id.is_empty()
            && self.app_id.len() <= 160
            && self.app_id.bytes().all(|b| {
                b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'.' | b'-')
            })
            && self.root_identity != [0; 32]
            && match &self.namespace {
                Namespace::ColdStart(Some(id)) => {
                    !id.is_empty()
                        && id.len() <= 32
                        && id.bytes().all(|b| {
                            b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-'
                        })
                }
                _ => true,
            }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum WindowRole {
    Main,
    Repository,
    Review,
}
struct WindowIdentity {
    id: Uuid,
    role: WindowRole,
}
struct WindowLease {
    profile: Profile,
    owner: Arc<()>,
    window: Arc<WindowIdentity>,
}

// A bounded native receipt of the exact visible snapshot for one registered
// live owner/window allocation. IDs are never supplied as an ambient grant;
// a user may acknowledge/delete a subset of this snapshot even after another
// window publishes a new row. No guest/renderer receipt constructor exists.
struct ObservedRows {
    profile: Profile,
    owner: Weak<()>,
    window: Weak<WindowIdentity>,
    snapshot: Token,
    ids: Vec<Id>,
}

// Real window registration must be derived from the actual native registry,
// never a renderer-supplied window label or an event payload.
enum MissingWindowIssuer {}
enum WindowIssuer {
    Production(MissingWindowIssuer),
    #[cfg(test)]
    Fixture,
}

// Closed producer/channel metadata. The existing notification settings gate
// computes the two channel booleans before this native transaction; a future
// verified native producer must bind that intent, not let guests claim keys.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum Source {
    PrChecks,
    PrActivity,
    PrCreate,
    PrReviews,
    ActionRuns,
    Reviews,
    Automations,
    Agents,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
enum Tone {
    Success,
    Warning,
    Danger,
    Info,
    Merged,
    Neutral,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
enum Target {
    Repo { tab: Option<String> },
    Pr { remote: bool, reference: String, lens: Option<String>, review_id: Option<String> },
    Run { run_id: u64 },
    AutomationResult { id: String },
    Agent,
}
fn valid_text(text: &str, max: usize) -> bool {
    !text.is_empty() && text.len() <= max && !text.contains('\0')
}
fn optional_text(text: &Option<String>, max: usize) -> bool {
    text.as_ref().is_none_or(|s| s.len() <= max && !s.contains('\0'))
}
impl Target {
    fn valid(&self) -> bool {
        match self {
            Self::Repo { tab } => tab.as_deref().is_none_or(|tab| matches!(tab,
                "changes" | "history" | "compare" | "pulls" | "worktrees" | "issues" |
                "projects" | "discussions" | "actions" | "findings" | "tags" |
                "insights" | "code-todos" | "tasks" | "agent" | "extensions")),
            Self::Pr { reference, lens, review_id, .. } => valid_text(reference, 512)
                && lens.as_deref().is_none_or(|v| matches!(v, "origin" | "upstream"))
                && optional_text(review_id, 512),
            Self::Run { run_id } => *run_id > 0,
            Self::AutomationResult { id } => valid_text(id, 128),
            Self::Agent => true,
        }
    }
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct RowContent {
    // Old persisted kinds remain renderable. The native new-event issuer
    // must use the closed NotificationKind roster, enforced below.
    kind: String,
    tone: Tone,
    title: String,
    subtitle: Option<String>,
    detail: Option<String>,
    repo_path: String,
    repo_name: String,
    repo_id: Option<String>,
    author_login: Option<String>,
    author_avatar_url: Option<String>,
    author_gh_host: Option<String>,
    target: Option<Target>,
}
impl RowContent {
    fn valid(&self, new_event: bool) -> bool {
        let kind = if new_event {
            matches!(self.kind.as_str(),
                "review-ready" | "review-posted" | "review-failed" | "review-requested" |
                "checks-passed" | "checks-failed" | "ci-run" | "pr-opened" |
                "pr-merged" | "pr-closed" | "pr-create-failed" | "pr-approved" |
                "pr-changes-requested" | "pr-review" | "pr-comment" | "agent-editing" |
                "agent-done" | "research-done" | "plan-done")
        } else { valid_text(&self.kind, 128) };
        kind && valid_text(&self.title, 1024)
            && optional_text(&self.subtitle, 4096)
            && optional_text(&self.detail, 32 * 1024)
            && valid_text(&self.repo_path, 8192)
            && valid_text(&self.repo_name, 512)
            && optional_text(&self.repo_id, 8192)
            && optional_text(&self.author_login, 512)
            && optional_text(&self.author_avatar_url, 4096)
            && optional_text(&self.author_gh_host, 512)
            && self.target.as_ref().is_none_or(Target::valid)
    }
}
// UUID bytes persisted natively without requiring a new serde UUID feature.
// The future internal UI route renders the canonical UUID string.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
struct Id([u8; 16]);
impl Id {
    fn fresh() -> Self { Self(*Uuid::new_v4().as_bytes()) }
    fn is_nil(&self) -> bool { self.0 == [0; 16] }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Row {
    id: Id,
    ts_ms: u64,
    read: bool,
    content: RowContent,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct EventIdentity {
    // Native producer one-shot id. It is not issued from a guest id or
    // automatically retried after an ambiguous commit or evicted receipt.
    event: Id,
    source: Source,
    repo_identity: String,
    dedupe_key: Option<String>,
}
impl EventIdentity {
    fn valid(&self) -> bool {
        !self.event.is_nil()
            && valid_text(&self.repo_identity, 8192)
            && self.dedupe_key.as_ref().is_none_or(|key| valid_text(key, 1024))
    }
    fn same_dedupe(&self, other: &Self) -> bool {
        self.source == other.source
            && self.repo_identity == other.repo_identity
            && self.dedupe_key.is_some()
            && self.dedupe_key == other.dedupe_key
    }
}
#[derive(Debug, Serialize)]
struct Emission {
    identity: EventIdentity,
    // OS-only intents carry no private inbox row; preference filtering is
    // outside this state machine. A true ping flag is only a receipt to the
    // existing native producer, never an OS invocation.
    row: Option<RowContent>,
    wants_ping: bool,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Seen {
    identity: EventIdentity,
    intent_digest: [u8; 32],
    ts_ms: u64,
    row_id: Option<Id>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Snapshot {
    schema_version: u16,
    profile: Profile,
    revision: u64,
    last_clock_ms: u64,
    // Original legacy bytes are never replaced or discarded by migration
    // unless the future protected native writer proves that transaction.
    legacy_digest: Option<[u8; 32]>,
    rows: Vec<Row>,
    seen: Vec<Seen>,
}
fn digest(bytes: &[u8]) -> [u8; 32] {
    ring::digest::digest(&ring::digest::SHA256, bytes).as_ref().try_into().expect("SHA256")
}
fn bounded_json<T: Serialize>(value: &T) -> Result<Vec<u8>> {
    let bytes = serde_json::to_vec(value).map_err(|_| Error::Invalid)?;
    if bytes.len() > MAX_SNAPSHOT_BYTES { return Err(Error::Invalid); }
    Ok(bytes)
}
#[derive(Debug, Clone, PartialEq, Eq)]
struct Token {
    profile: Profile,
    revision: u64,
    digest: [u8; 32],
}
impl Snapshot {
    // Pure staging of independently verified legacy rows. The future native
    // migration issuer must prove the exact original bytes and ACL/durability;
    // this function cannot write or retire that legacy file.
    fn stage_legacy(profile: Profile, source_digest: [u8; 32], rows: Vec<Row>, now_ms: u64) -> Result<Self> {
        let value = Self { schema_version: SCHEMA_VERSION, profile, revision: 0, last_clock_ms: now_ms,
            legacy_digest: Some(source_digest), rows, seen: Vec::new() };
        value.validate()?;
        Ok(value)
    }
    fn validate(&self) -> Result<()> {
        if self.schema_version != SCHEMA_VERSION || !self.profile.valid() || self.rows.len() > MAX_ROWS
            || self.seen.len() > MAX_RECEIPTS
            || self.legacy_digest == Some([0; 32]) { return Err(Error::Invalid); }
        let mut ids = HashSet::new();
        if self.rows.iter().any(|r| r.id.is_nil() || r.ts_ms > self.last_clock_ms
            || !ids.insert(r.id) || !r.content.valid(false)) { return Err(Error::Invalid); }
        if self.rows.windows(2).any(|rows| rows[0].ts_ms < rows[1].ts_ms) {
            return Err(Error::Invalid);
        }
        let mut events = HashSet::new();
        if self.seen.iter().any(|r| !r.identity.valid() || r.ts_ms > self.last_clock_ms
            || r.intent_digest == [0; 32] || !events.insert(r.identity.event)
            || r.row_id.is_some_and(|id| id.is_nil())) { return Err(Error::Invalid); }
        bounded_json(self)?;
        Ok(())
    }
    fn token(&self) -> Result<Token> {
        self.validate()?;
        Ok(Token { profile: self.profile.clone(), revision: self.revision,
            digest: digest(&bounded_json(self)?) })
    }
}
#[derive(Debug, PartialEq, Eq)]
struct CommitReceipt {
    prior: Token,
    committed: Token,
}

// Exact future production interface: secure profile-lifetime exclusive owner
// and durable compare-and-commit, returning native-authenticated prior/next
// token after durable publication. It must bound legacy/current bytes
// before allocating or decoding, preserve original history on failure, and
// prove private storage metadata and profile ownership. No fail-open store
// lock or untrusted application callback may implement it. The actual
// internal route must execute this bounded transaction off the UI thread.
// Only fixture memory exists today.
trait DurableInbox: Send {
    fn read(&mut self) -> Result<Snapshot>;
    fn commit(&mut self, prior: &Token, next: &Snapshot) -> Result<CommitReceipt>;
}
enum MissingProfileStorageIssuer {}
enum InboxIssuer {
    Production(MissingProfileStorageIssuer),
    #[cfg(test)]
    Fixture,
}
#[derive(Debug, PartialEq, Eq)]
enum Disposition {
    Recorded { id: Option<Id>, ping: bool },
    Duplicate { id: Option<Id> },
    Changed,
    Unchanged,
}
#[derive(Debug, PartialEq, Eq)]
struct Ack {
    revision: u64,
    disposition: Disposition,
    // Target IDs only. Internal UI service must emit a payload-free
    // invalidate event to these exact still-registered owner windows.
    invalidate: Vec<Uuid>,
}
#[derive(Clone, Copy)]
enum RowChange { Acknowledge, Delete }

struct State<D> {
    durable: D,
    snapshot: Snapshot,
    windows: BTreeMap<Uuid, Weak<WindowIdentity>>,
    faulted: bool,
}
struct Inbox<D> {
    profile: Profile,
    owner: Arc<()>,
    state: Mutex<State<D>>,
}
impl<D: DurableInbox> Inbox<D> {
    fn open(issuer: InboxIssuer, _profile: Profile, _durable: D) -> Result<Self> {
        match issuer {
            InboxIssuer::Production(sealed) => match sealed {},
            #[cfg(test)] InboxIssuer::Fixture => {
                let profile = _profile;
                let mut durable = _durable;
                if !profile.valid() { return Err(Error::Denied); }
                let snapshot = durable.read()?;
                snapshot.validate()?;
                if snapshot.profile != profile { return Err(Error::Denied); }
                Ok(Self { profile, owner: Arc::new(()),
                    state: Mutex::new(State { durable, snapshot, windows: BTreeMap::new(), faulted: false }) })
            }
        }
    }
    fn register(&self, issuer: WindowIssuer, _profile: &Profile, _role: WindowRole) -> Result<WindowLease> {
        match issuer {
            WindowIssuer::Production(sealed) => match sealed {},
            #[cfg(test)] WindowIssuer::Fixture => {
                let profile = _profile;
                let role = _role;
                if profile != &self.profile { return Err(Error::Denied); }
                let mut s = self.state.lock().map_err(|_| Error::Unavailable)?;
                if s.faulted { return Err(Error::Unavailable); }
                s.windows.retain(|_, w| w.strong_count() > 0);
                if s.windows.len() >= MAX_WINDOWS { return Err(Error::Unavailable); }
                let window = Arc::new(WindowIdentity { id: Uuid::new_v4(), role });
                if s.windows.contains_key(&window.id) { return Err(Error::Unavailable); }
                s.windows.insert(window.id, Arc::downgrade(&window));
                Ok(WindowLease { profile: self.profile.clone(), owner: Arc::clone(&self.owner), window })
            }
        }
    }
    fn authorize(&self, s: &State<D>, lease: &WindowLease) -> Result<()> {
        if lease.profile != self.profile || !Arc::ptr_eq(&lease.owner, &self.owner)
            || !matches!(lease.window.role, WindowRole::Main | WindowRole::Repository | WindowRole::Review)
            || s.windows.get(&lease.window.id).and_then(Weak::upgrade)
                .is_none_or(|w| !Arc::ptr_eq(&w, &lease.window)) { return Err(Error::Denied); }
        if s.faulted { return Err(Error::Unavailable); }
        Ok(())
    }
    fn close(&self, lease: &WindowLease) -> Result<()> {
        let mut s = self.state.lock().map_err(|_| Error::Unavailable)?;
        self.authorize(&s, lease)?;
        s.windows.remove(&lease.window.id);
        Ok(())
    }
    fn recheck(s: &mut State<D>) -> Result<()> {
        let result = (|| {
            let current = s.durable.read()?;
            if current.token()? != s.snapshot.token()? { return Err(Error::Stale); }
            Ok(())
        })();
        if result.is_err() { s.faulted = true; }
        result
    }
    fn snapshot(&self, lease: &WindowLease) -> Result<Snapshot> {
        let mut s = self.state.lock().map_err(|_| Error::Unavailable)?;
        self.authorize(&s, lease)?;
        Self::recheck(&mut s)?;
        Ok(s.snapshot.clone())
    }
    fn observe(&self, lease: &WindowLease) -> Result<(Snapshot, ObservedRows)> {
        let snapshot = self.snapshot(lease)?;
        let observed = ObservedRows { profile: self.profile.clone(),
            owner: Arc::downgrade(&lease.owner), window: Arc::downgrade(&lease.window),
            snapshot: snapshot.token()?, ids: snapshot.rows.iter().map(|r| r.id).collect() };
        Ok((snapshot, observed))
    }
    fn commit(s: &mut State<D>, mut next: Snapshot, disposition: Disposition, now_ms: u64) -> Result<Ack> {
        let prior = s.snapshot.token()?;
        next.revision = next.revision.checked_add(1).ok_or(Error::Unavailable)?;
        next.last_clock_ms = now_ms;
        let expected = next.token()?;
        let result = (|| {
            let ack = s.durable.commit(&prior, &next)?;
            if ack.prior != prior || ack.committed != expected { return Err(Error::Stale); }
            if s.durable.read()?.token()? != expected { return Err(Error::Stale); }
            Ok(())
        })();
        // A write may have committed before an error or lost acknowledgement.
        // Retire this owner, never retry or publish a possibly uncommitted row.
        if let Err(e) = result { s.faulted = true; return Err(e); }
        s.snapshot = next;
        s.windows.retain(|_, w| w.strong_count() > 0);
        Ok(Ack { revision: s.snapshot.revision, disposition,
            invalidate: s.windows.keys().copied().collect() })
    }
    fn unchanged(s: &State<D>, disposition: Disposition) -> Ack {
        Ack { revision: s.snapshot.revision, disposition, invalidate: Vec::new() }
    }
    fn record(&self, lease: &WindowLease, request: Emission, now_ms: u64) -> Result<Ack> {
        let mut s = self.state.lock().map_err(|_| Error::Unavailable)?;
        self.authorize(&s, lease)?;
        Self::recheck(&mut s)?;
        if now_ms < s.snapshot.last_clock_ms || !request.identity.valid()
            || (request.row.is_none() && !request.wants_ping)
            || request.row.as_ref().is_some_and(|row| !row.valid(true)
                || row.repo_id.as_deref().unwrap_or(&row.repo_path) != request.identity.repo_identity) {
            return Err(Error::Invalid);
        }
        // Same stable event, even after the short dedupe window: no second
        // delivery while this bounded receipt is retained. Conflicting reuse
        // is denied, never silently rebound to another row/target.
        let intent_digest = digest(&bounded_json(&request)?);
        if let Some(seen) = s.snapshot.seen.iter().find(|r| r.identity.event == request.identity.event) {
            return if seen.intent_digest == intent_digest {
                Ok(Self::unchanged(&s, Disposition::Duplicate { id: seen.row_id }))
            } else { Err(Error::Denied) };
        }
        // Never evict a receipt whose dedupe interval is still live. The
        // producer may not retry IDs after the documented receipt horizon.
        if s.snapshot.seen.len() == MAX_RECEIPTS && s.snapshot.seen.last()
            .is_some_and(|r| now_ms.saturating_sub(r.ts_ms) < DEDUPE_WINDOW_MS) {
            return Err(Error::Unavailable);
        }
        let duplicate = s.snapshot.seen.iter().find(|r| r.identity.same_dedupe(&request.identity)
            && now_ms.saturating_sub(r.ts_ms) < DEDUPE_WINDOW_MS)
            .map(|r| (r.ts_ms, r.row_id));
        let mut next = s.snapshot.clone();
        if let Some((first_ts, row_id)) = duplicate {
            // Store the second event identity too, but keep the original
            // dedupe window anchor (no sliding window, no second OS ping).
            next.seen.insert(0, Seen { identity: request.identity, intent_digest,
                ts_ms: first_ts, row_id });
            next.seen.truncate(MAX_RECEIPTS);
            return Self::commit(&mut s, next, Disposition::Duplicate { id: row_id }, now_ms);
        }
        let row_id = if let Some(content) = request.row {
            let id = Id::fresh();
            if next.rows.iter().any(|r| r.id == id)
                || next.seen.iter().any(|r| r.row_id == Some(id)) { return Err(Error::Unavailable); }
            next.rows.insert(0, Row { id, ts_ms: now_ms, read: false, content });
            next.rows.truncate(MAX_ROWS);
            Some(id)
        } else { None };
        next.seen.insert(0, Seen { identity: request.identity, intent_digest, ts_ms: now_ms, row_id });
        next.seen.truncate(MAX_RECEIPTS);
        Self::commit(&mut s, next, Disposition::Recorded { id: row_id, ping: request.wants_ping }, now_ms)
    }
    fn change_rows(&self, lease: &WindowLease, observed: &ObservedRows,
        observed_ids: &[Id], change: RowChange, now_ms: u64) -> Result<Ack> {
        let mut s = self.state.lock().map_err(|_| Error::Unavailable)?;
        self.authorize(&s, lease)?;
        Self::recheck(&mut s)?;
        if observed_ids.len() > MAX_ROWS { return Err(Error::Invalid); }
        if observed.profile != self.profile || observed.snapshot.profile != self.profile
            || observed.owner.upgrade().is_none_or(|owner| !Arc::ptr_eq(&owner, &lease.owner))
            || observed.window.upgrade().is_none_or(|window| !Arc::ptr_eq(&window, &lease.window))
            || observed.snapshot.revision > s.snapshot.revision
            || (observed.snapshot.revision == s.snapshot.revision
                && observed.snapshot != s.snapshot.token()?)
            || observed.ids.len() > MAX_ROWS
            || observed_ids.iter().any(|id| !observed.ids.contains(id)) {
            return Err(Error::Denied);
        }
        if now_ms < s.snapshot.last_clock_ms || observed_ids.iter().any(Id::is_nil) { return Err(Error::Invalid); }
        let ids: HashSet<_> = observed_ids.iter().copied().collect();
        if ids.len() != observed_ids.len() { return Err(Error::Invalid); }
        let mut next = s.snapshot.clone();
        match change {
            RowChange::Delete => next.rows.retain(|row| !ids.contains(&row.id)),
            RowChange::Acknowledge => for row in &mut next.rows {
                if ids.contains(&row.id) { row.read = true; }
            },
        }
        if next.rows == s.snapshot.rows { return Ok(Self::unchanged(&s, Disposition::Unchanged)); }
        // Bulk buttons act on only the IDs the user saw; concurrent pushes
        // are not silently marked/read/deleted by stale local lists.
        Self::commit(&mut s, next, Disposition::Changed, now_ms)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum Fault { None, Before, After, WrongReceipt, WrongReadback }
    struct Memory { value: Snapshot, fault: Fault }
    impl DurableInbox for Memory {
        fn read(&mut self) -> Result<Snapshot> {
            if self.fault == Fault::WrongReadback {
                let mut stale = self.value.clone();
                stale.revision = stale.revision.saturating_sub(1);
                return Ok(stale);
            }
            Ok(self.value.clone())
        }
        fn commit(&mut self, prior: &Token, next: &Snapshot) -> Result<CommitReceipt> {
            if &self.value.token()? != prior { return Err(Error::Stale); }
            if self.fault == Fault::Before { return Err(Error::Unavailable); }
            self.value = next.clone();
            if self.fault == Fault::After { return Err(Error::Unavailable); }
            let committed = if self.fault == Fault::WrongReceipt { prior.clone() }
                else { self.value.token()? };
            Ok(CommitReceipt { prior: prior.clone(), committed })
        }
    }
    fn profile(namespace: Namespace) -> Profile {
        Profile { app_id: "io.github.flowforever.gitdesktop".into(),
            root_identity: [7;32], namespace }
    }
    fn empty(profile: Profile) -> Snapshot {
        Snapshot { schema_version: SCHEMA_VERSION, profile, revision: 0, last_clock_ms: 0,
            legacy_digest: None, rows: vec![], seen: vec![] }
    }
    fn inbox(profile: Profile) -> Inbox<Memory> {
        Inbox::open(InboxIssuer::Fixture, profile.clone(),
            Memory { value: empty(profile), fault: Fault::None }).unwrap()
    }
    fn window(inbox: &Inbox<Memory>, role: WindowRole) -> WindowLease {
        inbox.register(WindowIssuer::Fixture, &inbox.profile, role).unwrap()
    }
    fn row(repo: &str) -> RowContent {
        RowContent { kind: "agent-done".into(), tone: Tone::Success,
            title: "Fixed synthetic progress".into(), subtitle: None, detail: None,
            repo_path: repo.into(), repo_name: "Fixture".into(), repo_id: None,
            author_login: None, author_avatar_url: None, author_gh_host: None,
            target: Some(Target::Agent) }
    }
    fn event(id: Id, repo: &str, key: &str) -> Emission {
        Emission { identity: EventIdentity { event: id, source: Source::Agents,
            repo_identity: repo.into(), dedupe_key: Some(key.into()) },
            row: Some(row(repo)), wants_ping: true }
    }
    fn id(ack: &Ack) -> Id {
        match &ack.disposition { Disposition::Recorded { id: Some(id), .. } => *id,
            _ => panic!("expected actual recorded row") }
    }

    #[test]
    fn notification_inbox_same_owner_cross_window_dedup_and_exact_one_shot_ack() {
        let core = inbox(profile(Namespace::Normal));
        let a = window(&core, WindowRole::Main);
        let b = window(&core, WindowRole::Review);
        let first = Id::fresh();
        let second = Id::fresh();
        let ack = core.record(&a, event(first, "/fixture/a", "completion"), 1).unwrap();
        let row_id = id(&ack);
        assert_eq!(ack.revision, 1);
        assert_eq!(ack.disposition, Disposition::Recorded { id: Some(row_id), ping: true });
        assert_eq!(ack.invalidate.len(), 2);
        assert!(ack.invalidate.contains(&a.window.id) && ack.invalidate.contains(&b.window.id));
        assert_eq!(core.snapshot(&b).unwrap().rows[0].id, row_id);
        let same = core.record(&b, event(first, "/fixture/a", "completion"), 2).unwrap();
        assert_eq!(same, Ack { revision: 1, disposition: Disposition::Duplicate { id: Some(row_id) }, invalidate: vec![] });
        let other_id_same_event = core.record(&b, event(second, "/fixture/a", "completion"), 3).unwrap();
        assert_eq!(other_id_same_event.disposition, Disposition::Duplicate { id: Some(row_id) });
        assert_eq!(core.snapshot(&a).unwrap().rows.len(), 1);
        // The suppressed second event remains replay-protected after the
        // original window expires; a genuinely new event can now notify.
        assert_eq!(core.record(&a, event(second, "/fixture/a", "completion"), 9_000).unwrap().disposition,
            Disposition::Duplicate { id: Some(row_id) });
        let new = core.record(&b, event(Id::fresh(), "/fixture/a", "completion"), 9_001).unwrap();
        assert_ne!(id(&new), row_id);
        assert_eq!(core.record(&b, event(first, "/fixture/a", "different"), 9_002), Err(Error::Denied));
    }

    #[test]
    fn notification_inbox_stale_bulk_ids_never_ack_or_delete_new_rows() {
        let core = inbox(profile(Namespace::Normal));
        let a = window(&core, WindowRole::Main);
        let b = window(&core, WindowRole::Repository);
        let first = id(&core.record(&a, event(Id::fresh(), "/fixture/a", "first"), 1).unwrap());
        let (visible, observed) = core.observe(&a).unwrap();
        let observed_ids = visible.rows.iter().map(|r| r.id).collect::<Vec<_>>();
        let second = id(&core.record(&b, event(Id::fresh(), "/fixture/a", "second"), 2).unwrap());
        // Same profile doesn't authorize a row the exact window never saw.
        assert_eq!(core.change_rows(&a, &observed, &[second], RowChange::Delete, 3), Err(Error::Denied));
        assert_eq!(core.change_rows(&b, &observed, &[first], RowChange::Acknowledge, 3), Err(Error::Denied));
        assert_eq!(core.snapshot(&a).unwrap().revision, 2);
        assert_eq!(core.change_rows(&a, &observed, &observed_ids, RowChange::Acknowledge, 3).unwrap().revision, 3);
        let rows = core.snapshot(&b).unwrap().rows;
        assert_eq!(rows.iter().map(|r| (r.id,r.read)).collect::<Vec<_>>(), vec![(second,false),(first,true)]);
        assert_eq!(core.change_rows(&a, &observed, &observed_ids, RowChange::Delete, 4).unwrap().revision, 4);
        assert_eq!(core.snapshot(&b).unwrap().rows[0].id, second);
        assert_eq!(core.change_rows(&a, &observed, &observed_ids, RowChange::Delete, 5).unwrap().disposition, Disposition::Unchanged);
        assert_eq!(core.snapshot(&b).unwrap().revision, 4);
        let (_, fresh) = core.observe(&a).unwrap();
        let (_, closed_observation) = core.observe(&b).unwrap();
        core.close(&b).unwrap();
        assert_eq!(core.snapshot(&b), Err(Error::Denied));
        // Simulate an exact recycled label/ID but a different native allocation.
        let replacement = WindowLease { profile: b.profile.clone(), owner: Arc::clone(&b.owner),
            window: Arc::new(WindowIdentity { id: b.window.id, role: WindowRole::Repository }) };
        core.state.lock().unwrap().windows.insert(replacement.window.id, Arc::downgrade(&replacement.window));
        assert_eq!(core.change_rows(&replacement, &closed_observation, &[second], RowChange::Delete, 6), Err(Error::Denied));
        core.close(&replacement).unwrap();
        let ack = core.change_rows(&a, &fresh, &[second], RowChange::Acknowledge, 6).unwrap();
        assert_eq!(ack.invalidate, vec![a.window.id]);
    }

    #[test]
    fn notification_inbox_profile_cold_start_and_exact_owner_generation_are_distinct() {
        let normal = profile(Namespace::Normal);
        let cold = profile(Namespace::ColdStart(None));
        let extra = profile(Namespace::ColdStart(Some("fixture-2".into())));
        let a = inbox(normal.clone());
        let b = inbox(cold.clone());
        let c = inbox(extra.clone());
        let wa = window(&a, WindowRole::Main);
        let wb = window(&b, WindowRole::Main);
        let wc = window(&c, WindowRole::Main);
        assert_eq!(b.snapshot(&wa), Err(Error::Denied));
        assert_eq!(c.snapshot(&wb), Err(Error::Denied));
        assert_eq!(a.record(&wc, event(Id::fresh(), "/fixture/a", "key"), 1), Err(Error::Denied));
        assert!(a.register(WindowIssuer::Fixture, &cold, WindowRole::Review).is_err());
        let same_description = inbox(normal.clone());
        let foreign = window(&same_description, WindowRole::Main);
        assert_eq!(a.snapshot(&foreign), Err(Error::Denied));
        let imitation = WindowLease { profile: normal, owner: Arc::clone(&wa.owner),
            window: Arc::new(WindowIdentity { id: wa.window.id, role: WindowRole::Main }) };
        assert_eq!(a.snapshot(&imitation), Err(Error::Denied));
        assert!(Inbox::open(InboxIssuer::Fixture, extra,
            Memory { value: empty(cold), fault: Fault::None }).is_err());
        assert!(!profile(Namespace::ColdStart(Some("../foreign".into()))).valid());
    }

    #[test]
    fn notification_inbox_commit_failure_or_lost_ack_never_publishes_and_sticks() {
        for fault in [Fault::Before, Fault::After, Fault::WrongReceipt, Fault::WrongReadback] {
            let core = inbox(profile(Namespace::Normal));
            let a = window(&core, WindowRole::Main);
            let b = window(&core, WindowRole::Repository);
            core.state.lock().unwrap().durable.fault = fault;
            let event_id = Id::fresh();
            assert!(core.record(&a, event(event_id, "/fixture/a", "first"), 1).is_err());
            assert_eq!(core.snapshot(&b), Err(Error::Unavailable));
            assert_eq!(core.record(&a, event(event_id, "/fixture/a", "first"), 2), Err(Error::Unavailable));
            let s = core.state.lock().unwrap();
            assert!(s.faulted);
            assert_eq!(s.snapshot.revision, 0); // never published
            assert_eq!(s.durable.value.revision, if fault == Fault::Before {0} else {1});
            if fault != Fault::Before {
                // A newly qualified owner may observe the committed row and
                // its exact receipt; the old owner cannot retry it.
                let reopened = Inbox::open(InboxIssuer::Fixture, core.profile.clone(),
                    Memory { value: s.durable.value.clone(), fault: Fault::None }).unwrap();
                let w = window(&reopened, WindowRole::Main);
                assert!(matches!(reopened.record(&w, event(event_id, "/fixture/a", "first"), 2).unwrap().disposition,
                    Disposition::Duplicate { .. }));
            }
        }
    }

    #[test]
    fn notification_inbox_stale_durable_revision_and_legacy_snapshot_are_not_overwritten() {
        let p = profile(Namespace::Normal);
        let legacy = Row { id: Id::fresh(), ts_ms: 1, read: false,
            content: RowContent { kind: "older-kind".into(), ..row("/fixture/a") } };
        let staged = Snapshot::stage_legacy(p.clone(), [3;32], vec![legacy.clone()], 1).unwrap();
        assert_eq!(staged.legacy_digest, Some([3;32]));
        assert!(Snapshot::stage_legacy(p.clone(), [3;32], vec![legacy.clone(),legacy], 1).is_err());
        assert!(Snapshot::stage_legacy(p.clone(), [0;32], vec![], 1).is_err());
        let mut unknown_version = staged.clone();
        unknown_version.schema_version = 2;
        assert!(Inbox::open(InboxIssuer::Fixture, p.clone(),
            Memory { value: unknown_version, fault: Fault::None }).is_err());
        let core = Inbox::open(InboxIssuer::Fixture,p,
            Memory { value: staged, fault: Fault::None }).unwrap();
        let w = window(&core, WindowRole::Main);
        core.state.lock().unwrap().durable.value.revision = 1;
        assert_eq!(core.snapshot(&w), Err(Error::Stale));
        assert_eq!(core.record(&w,event(Id::fresh(),"/fixture/a","key"),2),Err(Error::Unavailable));
        assert_eq!(core.state.lock().unwrap().durable.value.legacy_digest,Some([3;32]));
    }

    #[test]
    fn notification_inbox_cross_repo_source_os_only_and_bounds_never_share_authority() {
        let core = inbox(profile(Namespace::Normal));
        let w = window(&core, WindowRole::Main);
        core.record(&w,event(Id::fresh(),"/fixture/a","key"),1).unwrap();
        core.record(&w,event(Id::fresh(),"/fixture/b","key"),2).unwrap();
        let mut other_source = event(Id::fresh(),"/fixture/a","key");
        other_source.identity.source = Source::Reviews;
        core.record(&w,other_source,3).unwrap();
        let mut os = event(Id::fresh(),"/fixture/a","os-only");
        os.row = None;
        assert_eq!(core.record(&w,os,4).unwrap().disposition,Disposition::Recorded{id:None,ping:true});
        assert_eq!(core.snapshot(&w).unwrap().rows.len(),3);
        let mut wrong = event(Id::fresh(),"/fixture/a","bad");
        wrong.identity.repo_identity = "/foreign".into();
        assert_eq!(core.record(&w,wrong,5),Err(Error::Invalid));
        let mut oversized = event(Id::fresh(),"/fixture/a","bad");
        oversized.row.as_mut().unwrap().title = "x".repeat(1025);
        assert_eq!(core.record(&w,oversized,5),Err(Error::Invalid));
        assert_eq!(core.record(&w,event(Id::fresh(),"/fixture/a","backwards"),1),Err(Error::Invalid));
        let (_, observed) = core.observe(&w).unwrap();
        assert_eq!(core.change_rows(&w,&observed,&[Id([0;16])],RowChange::Delete,5),Err(Error::Denied));
        assert_eq!(core.snapshot(&w).unwrap().revision,4);
    }
}
