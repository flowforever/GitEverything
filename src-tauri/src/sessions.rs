//! Append-only, per-session transcript persistence for agent sessions.
//!
//! Each session is one JSON-Lines file at `<app_data>/sessions/<id>.jsonl`
//! (beside `worktrees/`, so a session's transcript and its throwaway worktree
//! share the same app-data isolation). Line 1 is the immutable `session` header;
//! a turn appends a `turn` line (the prompt) when it starts and a `result` line
//! (status + narration + the checkpoint commit) when it ends. Mutable session
//! fields (model, kept) are appended as `meta`/`status` events and folded
//! last-wins on read.
//!
//! Nothing is ever rewritten — appends are O(1), so a long, resumable
//! conversation never re-serializes its whole history (the failure mode of the
//! previous single growing blob). Diffs are deliberately NOT stored: a result
//! carries its commit hash and the diff is reconstructed from git (`base..commit`).
//! See docs/agent-sessions.md.

use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::error::{AppError, AppResult};

/// Serializes every transcript append process-wide. Writes are tiny and happen
/// at turn granularity, so contention is negligible; this guarantees line
/// ordering (the header stays line 1) and prevents interleaving when, say, a
/// model change races a turn result on the same file.
static WRITE_LOCK: Mutex<()> = Mutex::new(());
/// Serialize migration/initial history load across windows; never take this
/// lock from an append (migration itself appends under WRITE_LOCK).
static MIGRATION_LOCK: Mutex<()> = Mutex::new(());

/// Back-compat default for sessions persisted before isolation was a field:
/// they ran on the host, confined only by the worktree.
fn default_isolation() -> String {
    "worktree".to_string()
}

/// Back-compat default for sessions persisted before the agent was a field.
fn default_agent() -> String {
    "claude".to_string()
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

// ----------------------------------------------------------------- on-disk schema (v1)

/// One transcript line. Internally tagged on `t`; variants serialize to
/// `"session" | "turn" | "result" | "status" | "meta"`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "camelCase")]
enum Event {
    Session(Header),
    Turn(TurnEvent),
    Result(ResultEvent),
    Status(StatusEvent),
    Meta(MetaEvent),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Header {
    v: u32,
    id: String,
    created_at: i64,
    repo_path: String,
    worktree_path: String,
    branch: String,
    base: String,
    claude_session_id: String,
    model: String,
    /// How the session runs: "worktree" (host, worktree-only) or "container".
    /// Fixed at creation — every turn must run the same way (`--resume` keeps its
    /// transcript in a mode-specific place).
    #[serde(default = "default_isolation")]
    isolation: String,
    /// Which CLI drives the session: "claude" or "codex". Fixed at creation.
    #[serde(default = "default_agent")]
    agent: String,
    /// Reasoning/effort level ("" = provider default; else low/medium/high/xhigh).
    /// Mapped per-CLI at invocation. Changeable mid-session (folded last-wins like
    /// `model`); the header carries the creation value. New field → defaults "".
    #[serde(default)]
    effort: String,
    /// Ids of the MCP servers this session opted into (from the settings
    /// registry). Fixed at creation. New field → defaults to empty (no MCP).
    #[serde(default)]
    mcp_servers: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TurnEvent {
    seq: u32,
    ts: i64,
    prompt: String,
    model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ResultEvent {
    seq: u32,
    ts: i64,
    /// Terminal turn status as persisted: "done" or "error".
    status: String,
    narration: String,
    /// The turn's interleaved transcript (prose + tool steps) as opaque JSON — the
    /// frontend `TranscriptSegment[]`, stored verbatim so the activity log survives
    /// a restart. Absent on turns persisted before this field existed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    segments: Option<serde_json::Value>,
    commit_hash: Option<String>,
    cost_usd: Option<f64>,
    error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StatusEvent {
    ts: i64,
    /// "kept" or "active".
    status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MetaEvent {
    ts: i64,
    /// A mid-session model change. Absent on a resume-id-only meta event.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    model: Option<String>,
    /// The CLI's native resume id, captured from turn 1 (Codex thread / opencode
    /// sessionID) — lets a host session resume the right conversation (the CLI
    /// shares its home across sessions). Absent for Claude / container / a model-only
    /// meta event. The `codexThreadId` alias reads sessions persisted before the rename.
    #[serde(
        default,
        alias = "codexThreadId",
        skip_serializing_if = "Option::is_none"
    )]
    native_session_id: Option<String>,
    /// A mid-session effort change. Absent on a model/resume-id-only meta event.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    effort: Option<String>,
    /// A mid-session MCP-server selection change (the full opted-in id list).
    /// Absent on other meta events; folded last-wins like the rest.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mcp_servers: Option<Vec<String>>,
}

// ----------------------------------------------------------------- folded (read) view

/// Mirrors the frontend `SessionTurn` exactly (camelCase), so a loaded session
/// drops straight into the store. `statusText` is always "" on load.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedTurn {
    prompt: String,
    narration: String,
    /// The interleaved transcript (`TranscriptSegment[]`), restored so the activity
    /// log shows on reload instead of the flat prose. None on legacy turns.
    #[serde(skip_serializing_if = "Option::is_none")]
    segments: Option<serde_json::Value>,
    status: String,
    status_text: String,
    commit_hash: Option<String>,
    cost_usd: Option<f64>,
    error: Option<String>,
}

/// Mirrors the frontend `AgentSession`. `running` is always false (the CLI
/// process is gone after a load); interrupted turns are already marked.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoadedSession {
    id: String,
    transcript_writable: bool,
    repo_path: String,
    worktree_path: String,
    branch: String,
    base: String,
    head_hash: String,
    claude_session_id: String,
    model: String,
    isolation: String,
    agent: String,
    effort: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    native_session_id: Option<String>,
    /// MCP server ids the session opted into (empty = none). From the header.
    mcp_servers: Vec<String>,
    running: bool,
    kept: bool,
    turns: Vec<LoadedTurn>,
}

/// New-session header fields supplied by the frontend on create.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewSession {
    id: String,
    repo_path: String,
    worktree_path: String,
    branch: String,
    base: String,
    claude_session_id: String,
    model: String,
    isolation: String,
    agent: String,
    #[serde(default)]
    effort: String,
    #[serde(default)]
    mcp_servers: Vec<String>,
}

// ----------------------------------------------------------------- paths + io

fn sessions_dir(app: &AppHandle) -> AppResult<PathBuf> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| AppError::Io(std::io::Error::other(e.to_string())))?
        .join("sessions");
    Ok(dir)
}

/// Session ids are app-generated (`worktree.rs::new_session_id` → hex), but they
/// arrive from the frontend, so guard against path traversal before using one in
/// a filename.
pub(crate) fn validate_id(id: &str) -> AppResult<()> {
    if id.is_empty()
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return Err(AppError::InvalidArgument(format!(
            "invalid session id: {id:?}"
        )));
    }
    Ok(())
}

fn append_to_dir(dir: &Path, id: &str, event: &Event) -> AppResult<()> {
    validate_id(id)?;
    let line = serde_json::to_string(event)
        .map_err(|e| AppError::Command(format!("serialize transcript event: {e}")))?;
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| AppError::Command("transcript write lock poisoned".into()))?;
    std::fs::create_dir_all(dir)?;
    let path = dir.join(format!("{id}.jsonl"));
    // The process-wide lock serializes individual writes, not IPC arrival
    // order. Refuse out-of-order appends and duplicate creation without
    // modifying an existing (even malformed) transcript.
    let mut f = match event {
        Event::Session(header) => {
            if header.id != id {
                return Err(AppError::InvalidArgument(
                    "transcript header id mismatch".into(),
                ));
            }
            std::fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(&path)?
        }
        _ => {
            use std::io::{Read, Seek, SeekFrom};
            // Validate the exact same held read+append handle we write to.
            // A torn trailing event must not be silently concatenated with
            // a new valid row, nor may an invalid file be rewritten.
            let mut held = std::fs::OpenOptions::new()
                .read(true)
                .append(true)
                .open(&path)?;
            held.seek(SeekFrom::Start(0))?;
            if !read_header_from(&mut held, true).is_some_and(|header| header.id == id) {
                return Err(AppError::InvalidArgument(
                    "transcript header missing or invalid".into(),
                ));
            }
            let mut tail = [0u8; 1];
            held.seek(SeekFrom::End(-1))?;
            held.read_exact(&mut tail)?;
            if tail != *b"\n" {
                return Err(AppError::InvalidArgument(
                    "transcript trailing event is incomplete".into(),
                ));
            }
            held
        }
    };
    f.write_all(line.as_bytes())?;
    f.write_all(b"\n")?;
    Ok(())
}

/// Reads only a session file's header (line 1), without folding the whole
/// transcript — the worktree manager's exclusion gate only needs each session's
/// owned worktree path, and a kept session's log can be long.
fn read_header(path: &Path) -> Option<Header> {
    read_header_from(std::fs::File::open(path).ok()?, false)
}

fn read_header_from(reader: impl std::io::Read, require_newline: bool) -> Option<Header> {
    use std::io::BufRead;
    let mut line = String::new();
    std::io::BufReader::new(reader).read_line(&mut line).ok()?;
    // A complete JSON object without its line delimiter may be a torn header
    // write. Do not concatenate a later event onto it. Reads remain historical.
    if require_newline && !line.ends_with('\n') {
        return None;
    }
    match serde_json::from_str::<Event>(line.trim()).ok()? {
        Event::Session(h) => Some(h),
        _ => None,
    }
}

/// The set of absolute worktree paths owned by persisted agent sessions (active
/// or kept), normalized (lower-cased, forward-slashed) for path comparison.
///
/// This is the **authoritative** exclusion set for the user-facing worktree
/// manager: a worktree a live/kept session depends on must never be listed to,
/// switched into, or deleted by the user (the user dogfoods `gd/session/*` in a
/// real repo). The manager pairs this with a secondary `gd/session/*`-branch +
/// app-data-path filter as defense-in-depth, so a real session worktree stays
/// hidden even if the registry entry is missing.
pub(crate) fn session_worktree_paths(app: &AppHandle) -> std::collections::HashSet<String> {
    let mut set = std::collections::HashSet::new();
    let Ok(dir) = sessions_dir(app) else {
        return set;
    };
    let Ok(rd) = std::fs::read_dir(&dir) else {
        return set;
    };
    for entry in rd.flatten() {
        let path = entry.path();
        if path.extension().and_then(|s| s.to_str()) != Some("jsonl") {
            continue;
        }
        if let Some(h) = read_header(&path) {
            if !h.worktree_path.is_empty() {
                set.insert(crate::git::worktree::normalize_wt_path(&h.worktree_path));
            }
        }
    }
    set
}

/// Preserve the historical readable prefix of an undelimited final line,
/// but never silently skip a damaged header/interior line or an I/O error.
/// The second value marks an incomplete tail read-only.
fn read_events(path: &Path) -> AppResult<(Vec<Event>, bool)> {
    let file = open_history_file(path)?;
    let text = String::from_utf8(history_bytes(&file)?)
        .map_err(|_| AppError::SessionHistoryUnreadable)?;
    let complete_tail = text.ends_with('\n');
    let mut lines = text.lines().peekable();
    let mut events = Vec::new();
    while let Some(line) = lines.next() {
        if line.trim().is_empty() && !events.is_empty() {
            continue;
        }
        match serde_json::from_str::<Event>(line) {
            Ok(event) => events.push(event),
            Err(_) if !events.is_empty() && !complete_tail && lines.peek().is_none() => break,
            Err(_) => return Err(AppError::SessionHistoryUnreadable),
        }
    }
    if !matches!(events.first(), Some(Event::Session(_))) {
        return Err(AppError::SessionHistoryUnreadable);
    }
    Ok((events, complete_tail))
}

/// Folds an event log into a session view. A turn with no matching `result` is
/// rendered as interrupted (nothing is running after a load). Returns None if
/// the first line isn't a header.
fn fold(events: &[Event]) -> Option<LoadedSession> {
    let header = match events.first() {
        Some(Event::Session(h)) => h.clone(),
        _ => return None,
    };
    // Results are keyed by the recorded turn sequence, not the last row
    // appended. Historic IPC completion order can differ from invocation
    // order. Keep the first event for each sequence and fold matching results
    // even if their native append beat the corresponding turn.
    let mut ordered = std::collections::BTreeMap::new();
    let mut transcript_writable = !events[1..].iter().any(|e| matches!(e, Event::Session(_)));
    for e in events {
        if let Event::Turn(t) = e {
            if ordered.contains_key(&t.seq) {
                transcript_writable = false;
            }
            ordered.entry(t.seq).or_insert_with(|| LoadedTurn {
                prompt: t.prompt.clone(),
                narration: String::new(),
                segments: None,
                status: "error".into(),
                status_text: String::new(),
                commit_hash: None,
                cost_usd: None,
                error: Some("Interrupted by restart.".into()),
            });
        }
    }
    // Sparse/duplicate historic sequences remain readable, but cannot be
    // resumed by the frontend's contiguous next-seq allocation.
    if ordered.keys().enumerate().any(|(i, seq)| i != *seq as usize) {
        transcript_writable = false;
    }
    let mut model = header.model.clone();
    let mut effort = header.effort.clone();
    let mut kept = false;
    let mut commits_by_seq = std::collections::BTreeMap::new();
    let mut results_by_seq: std::collections::BTreeMap<u32, &ResultEvent> =
        std::collections::BTreeMap::new();
    let mut native_session_id: Option<String> = None;
    let mut mcp_servers = header.mcp_servers.clone();

    for e in events {
        match e {
            Event::Session(_) => {}
            Event::Turn(t) => {
                model = t.model.clone();
            }
            Event::Result(r) => {
                if let Some(turn) = ordered.get_mut(&r.seq) {
                    if let Some(first) = results_by_seq.get(&r.seq) {
                        // Only semantically identical duplicate delivery is safe
                        // (the append timestamps can differ). Ambiguous terminal
                        // records remain on disk; keep the first observed result
                        // in the view and prohibit a future Send.
                        if first.status != r.status
                            || first.narration != r.narration
                            || first.segments != r.segments
                            || first.commit_hash != r.commit_hash
                            || first.cost_usd != r.cost_usd
                            || first.error != r.error
                        {
                            transcript_writable = false;
                        }
                        continue;
                    }
                    results_by_seq.insert(r.seq, r);
                    turn.status = r.status.clone();
                    turn.narration = r.narration.clone();
                    turn.segments = r.segments.clone();
                    turn.commit_hash = r.commit_hash.clone();
                    turn.cost_usd = r.cost_usd;
                    turn.error = r.error.clone();
                    if let Some(h) = &r.commit_hash {
                        commits_by_seq.insert(r.seq, h.clone());
                    }
                } else {
                    transcript_writable = false;
                }
            }
            Event::Status(s) => match s.status.as_str() {
                "kept" => kept = true,
                "active" => kept = false,
                _ => {}
            },
            Event::Meta(m) => {
                if let Some(mm) = &m.model {
                    model = mm.clone();
                }
                if let Some(ef) = &m.effort {
                    effort = ef.clone();
                }
                if let Some(sid) = &m.native_session_id {
                    native_session_id = Some(sid.clone());
                }
                if let Some(servers) = &m.mcp_servers {
                    mcp_servers = servers.clone();
                }
            }
        }
    }

    let head_hash = commits_by_seq
        .into_values()
        .next_back()
        .unwrap_or_else(|| header.base.clone());
    Some(LoadedSession {
        id: header.id,
        transcript_writable,
        repo_path: header.repo_path,
        worktree_path: header.worktree_path,
        branch: header.branch,
        base: header.base,
        head_hash,
        claude_session_id: header.claude_session_id,
        model,
        isolation: header.isolation,
        agent: header.agent,
        effort,
        native_session_id,
        mcp_servers,
        running: false,
        kept,
        turns: ordered.into_values().collect(),
    })
}

/// Loads + folds every `*.jsonl` in `dir`, in session creation order.
fn load_dir(dir: &Path) -> AppResult<Vec<LoadedSession>> {
    // A complete read cannot race our own append and mistake its temporarily
    // undelimited suffix for a crash. A missing directory is a genuine first run.
    let _guard = WRITE_LOCK
        .lock()
        .map_err(|_| AppError::SessionHistoryUnreadable)?;
    match std::fs::symlink_metadata(dir) {
        Ok(metadata) if metadata.file_type().is_dir() => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        _ => return Err(AppError::SessionHistoryUnreadable),
    }
    let rd = std::fs::read_dir(dir).map_err(|_| AppError::SessionHistoryUnreadable)?;
    let mut sessions: Vec<(i64, LoadedSession)> = Vec::new();
    for entry in rd {
        let path = entry.map_err(|_| AppError::SessionHistoryUnreadable)?.path();
        if path.extension().and_then(|s| s.to_str()) != Some("jsonl") {
            continue;
        }
        let (events, complete_tail) = read_events(&path)?;
        let Some(Event::Session(header)) = events.first() else {
            return Err(AppError::SessionHistoryUnreadable);
        };
        if path.file_stem().and_then(|s| s.to_str()) != Some(header.id.as_str())
            || validate_id(&header.id).is_err()
        {
            return Err(AppError::SessionHistoryUnreadable);
        }
        let mut session = fold(&events).ok_or(AppError::SessionHistoryUnreadable)?;
        session.transcript_writable &= complete_tail;
        sessions.push((header.created_at, session));
    }
    sessions.sort_by_key(|(created, _)| *created);
    Ok(sessions.into_iter().map(|(_, s)| s).collect())
}

// ----------------------------------------------------------------- legacy migration

fn str_field(v: &serde_json::Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

/// One-shot migration of the previous single-file store
/// (`agent-sessions.json`, a tauri-plugin-store blob of `{ "sessions": [...] }`)
/// into per-session `.jsonl` files. Runs only when the `sessions/` dir does not
/// yet exist; renames the legacy blob aside afterwards so it never repeats.
fn migrate_legacy_if_needed(app: &AppHandle) -> AppResult<()> {
    let dir = sessions_dir(app)?;
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|_| AppError::SessionHistoryUnreadable)?;
    migrate_legacy_at(&dir, &app_data.join("agent-sessions.json"))
}

// Read the existing regular file through a held, no-follow handle. Do not
// treat an unreadable or foreign object as an empty history.
fn open_history_file(path: &Path) -> AppResult<std::fs::File> {
    let mut options = std::fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Open reparse point itself; deny concurrent writes, allow the
        // unchanged legacy rename operation on the held original.
        options.custom_flags(0x00200000).share_mode(0x1 | 0x4);
    }
    let file = options.open(path).map_err(|_| AppError::SessionHistoryUnreadable)?;
    let meta = file.metadata().map_err(|_| AppError::SessionHistoryUnreadable)?;
    if !meta.is_file() {
        return Err(AppError::SessionHistoryUnreadable);
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes() & 0x400 != 0 {
            return Err(AppError::SessionHistoryUnreadable);
        }
    }
    Ok(file)
}

fn history_bytes(file: &std::fs::File) -> AppResult<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    let mut held = file;
    held.seek(SeekFrom::Start(0)).map_err(|_| AppError::SessionHistoryUnreadable)?;
    let mut bytes = Vec::new();
    held.read_to_end(&mut bytes).map_err(|_| AppError::SessionHistoryUnreadable)?;
    Ok(bytes)
}

fn validate_legacy_rows(arr: &[serde_json::Value]) -> AppResult<()> {
    let mut ids = std::collections::HashSet::new();
    for session in arr {
        let row = session.as_object().ok_or(AppError::LegacySessionHistoryDamaged)?;
        let id = str_field(session, "id");
        // Generated IDs are lowercase; reject ambiguous case-only aliases
        // before any writes on case-insensitive Windows/macOS filesystems.
        if validate_id(&id).is_err() || !ids.insert(id.to_ascii_lowercase()) {
            return Err(AppError::LegacySessionHistoryDamaged);
        }
        for key in ["repoPath", "worktreePath", "branch", "base", "claudeSessionId", "model"] {
            if row.get(key).is_some_and(|v| !v.is_string()) {
                return Err(AppError::LegacySessionHistoryDamaged);
            }
        }
        if row.get("kept").is_some_and(|v| !v.is_boolean()) {
            return Err(AppError::LegacySessionHistoryDamaged);
        }
        if let Some(turns) = row.get("turns") {
            for turn in turns.as_array().ok_or(AppError::LegacySessionHistoryDamaged)? {
                let t = turn.as_object().ok_or(AppError::LegacySessionHistoryDamaged)?;
                for key in ["prompt", "narration", "status"] {
                    if t.get(key).is_some_and(|v| !v.is_string()) {
                        return Err(AppError::LegacySessionHistoryDamaged);
                    }
                }
                for key in ["commitHash", "error"] {
                    if t.get(key).is_some_and(|v| !v.is_null() && !v.is_string()) {
                        return Err(AppError::LegacySessionHistoryDamaged);
                    }
                }
                if t.get("costUsd").is_some_and(|v| !v.is_null() && !v.is_number()) {
                    return Err(AppError::LegacySessionHistoryDamaged);
                }
            }
        }
    }
    Ok(())
}

fn migrate_legacy_at(dir: &Path, legacy: &Path) -> AppResult<()> {
    let _guard = MIGRATION_LOCK
        .lock()
        .map_err(|_| AppError::SessionHistoryUnreadable)?;
    match std::fs::symlink_metadata(legacy) {
        Ok(metadata) if metadata.file_type().is_file() => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        _ => return Err(AppError::SessionHistoryUnreadable),
    }
    // Validate every row before the existing migration may write or rename
    // anything. Even a legacy file beside an existing sessions directory
    // must not be silently treated as empty/recovered.
    let held = open_history_file(legacy)?;
    let original = history_bytes(&held)?;
    let parsed: serde_json::Value = serde_json::from_slice(&original)
        .map_err(|_| AppError::LegacySessionHistoryDamaged)?;
    let arr = parsed
        .get("sessions")
        .and_then(|v| v.as_array())
        .ok_or(AppError::LegacySessionHistoryDamaged)?;
    validate_legacy_rows(arr)?;
    // A partial previous migration is ambiguous. Do not overwrite it or
    // move the original on retry. No new staging/copy path or ACL behavior.
    if !matches!(std::fs::symlink_metadata(dir), Err(e) if e.kind() == std::io::ErrorKind::NotFound) {
        return Err(AppError::SessionHistoryUnreadable);
    }
    let backup = legacy.with_extension("json.bak");
    if !matches!(std::fs::symlink_metadata(&backup), Err(e) if e.kind() == std::io::ErrorKind::NotFound) {
        return Err(AppError::SessionHistoryUnreadable);
    }
    // Preserve the established valid cross-platform event migration and
    // rename mechanism, without introducing a second plaintext stage.
    // This is process-local serialization, not a power-loss transaction
    // or a hostile same-user pathname/ACL security guarantee.
    if history_bytes(&held)? != original || history_bytes(&open_history_file(legacy)?)? != original {
        return Err(AppError::SessionHistoryUnreadable);
    }
    for s in arr {
        let id = str_field(s, "id");
        append_to_dir(
            dir,
            &id,
            &Event::Session(Header {
                v: 1,
                id: id.clone(),
                created_at: now_ms(),
                repo_path: str_field(s, "repoPath"),
                worktree_path: str_field(s, "worktreePath"),
                branch: str_field(s, "branch"),
                base: str_field(s, "base"),
                claude_session_id: str_field(s, "claudeSessionId"),
                model: str_field(s, "model"),
                isolation: "worktree".into(),
                agent: "claude".into(),
                effort: String::new(),
                mcp_servers: Vec::new(),
            }),
        ).map_err(|_| AppError::SessionHistoryUnreadable)?;
        let turns = s
            .get("turns")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
        for (i, t) in turns.iter().enumerate() {
            let seq = i as u32;
            append_to_dir(
                dir,
                &id,
                &Event::Turn(TurnEvent {
                    seq,
                    ts: now_ms(),
                    prompt: str_field(t, "prompt"),
                    model: str_field(s, "model"),
                }),
            ).map_err(|_| AppError::SessionHistoryUnreadable)?;
            // Transient statuses (running/committing) become "error" — a session
            // that was mid-flight when last persisted was interrupted.
            let status = if str_field(t, "status") == "done" {
                "done"
            } else {
                "error"
            };
            append_to_dir(
                dir,
                &id,
                &Event::Result(ResultEvent {
                    seq,
                    ts: now_ms(),
                    status: status.into(),
                    narration: str_field(t, "narration"),
                    // Legacy plan/session JSON never carried segments.
                    segments: None,
                    commit_hash: t
                        .get("commitHash")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                    cost_usd: t.get("costUsd").and_then(|v| v.as_f64()),
                    error: t.get("error").and_then(|v| v.as_str()).map(String::from),
                }),
            ).map_err(|_| AppError::SessionHistoryUnreadable)?;
        }
        if s.get("kept").and_then(|v| v.as_bool()).unwrap_or(false) {
            append_to_dir(
                dir,
                &id,
                &Event::Status(StatusEvent {
                    ts: now_ms(),
                    status: "kept".into(),
                }),
            ).map_err(|_| AppError::SessionHistoryUnreadable)?;
        }
    }

    // A known backup is never replaced by this application. The original
    // remains if an ordinary rename fails, and coexistence refuses retries.
    // An external same-user pathname race is outside this process-local lock.
    if !matches!(std::fs::symlink_metadata(&backup), Err(e) if e.kind() == std::io::ErrorKind::NotFound)
        || history_bytes(&held)? != original
        || history_bytes(&open_history_file(legacy)?)? != original {
        return Err(AppError::SessionHistoryUnreadable);
    }
    std::fs::rename(legacy, &backup).map_err(|_| AppError::SessionHistoryUnreadable)?;
    Ok(())
}

// ----------------------------------------------------------------- commands

/// Loads all persisted sessions (folded, in creation order), migrating the
/// legacy single-file store on first run.
#[tauri::command]
pub async fn transcript_load_all(app: AppHandle) -> AppResult<Vec<LoadedSession>> {
    migrate_legacy_if_needed(&app)?;
    load_dir(&sessions_dir(&app)?)
}

/// Writes a new session's header line (call once, when the session is created).
#[tauri::command]
pub async fn transcript_create(app: AppHandle, session: NewSession) -> AppResult<()> {
    migrate_legacy_if_needed(&app)?;
    let dir = sessions_dir(&app)?;
    drop(load_dir(&dir)?);
    append_to_dir(
        &dir,
        &session.id,
        &Event::Session(Header {
            v: 1,
            id: session.id.clone(),
            created_at: now_ms(),
            repo_path: session.repo_path,
            worktree_path: session.worktree_path,
            branch: session.branch,
            base: session.base,
            claude_session_id: session.claude_session_id,
            model: session.model,
            isolation: session.isolation,
            agent: session.agent,
            effort: session.effort,
            mcp_servers: session.mcp_servers,
        }),
    )
}

/// Records the start of a turn (its prompt + the model it runs with).
#[tauri::command]
pub async fn transcript_append_turn(
    app: AppHandle,
    id: String,
    seq: u32,
    prompt: String,
    model: String,
) -> AppResult<()> {
    append_to_dir(
        &sessions_dir(&app)?,
        &id,
        &Event::Turn(TurnEvent {
            seq,
            ts: now_ms(),
            prompt,
            model,
        }),
    )
}

/// Records a turn's terminal result (status + coalesced narration + checkpoint).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn transcript_append_result(
    app: AppHandle,
    id: String,
    seq: u32,
    status: String,
    narration: String,
    segments: Option<serde_json::Value>,
    commit_hash: Option<String>,
    cost_usd: Option<f64>,
    error: Option<String>,
) -> AppResult<()> {
    append_to_dir(
        &sessions_dir(&app)?,
        &id,
        &Event::Result(ResultEvent {
            seq,
            ts: now_ms(),
            status,
            narration,
            segments,
            commit_hash,
            cost_usd,
            error,
        }),
    )
}

/// Records a mid-session `meta` change (folded last-wins): a model switch and/or
/// the CLI's captured native resume id (Codex thread / opencode session). Pass only
/// the field that changed.
#[tauri::command]
pub async fn transcript_append_meta(
    app: AppHandle,
    id: String,
    model: Option<String>,
    native_session_id: Option<String>,
    effort: Option<String>,
    mcp_servers: Option<Vec<String>>,
) -> AppResult<()> {
    append_to_dir(
        &sessions_dir(&app)?,
        &id,
        &Event::Meta(MetaEvent {
            ts: now_ms(),
            model,
            native_session_id,
            effort,
            mcp_servers,
        }),
    )
}

/// Records a Keep (`kept=true`) or Resume (`kept=false`).
#[tauri::command]
pub async fn transcript_set_kept(app: AppHandle, id: String, kept: bool) -> AppResult<()> {
    append_to_dir(
        &sessions_dir(&app)?,
        &id,
        &Event::Status(StatusEvent {
            ts: now_ms(),
            status: if kept { "kept" } else { "active" }.into(),
        }),
    )
}

/// Deletes a session's transcript (on discard / record removal). No-op if absent.
#[tauri::command]
pub async fn transcript_remove(app: AppHandle, id: String) -> AppResult<()> {
    validate_id(&id)?;
    let path = sessions_dir(&app)?.join(format!("{id}.jsonl"));
    match std::fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::Builder::new()
            .prefix(&format!("gd-transcript-{tag}-"))
            .tempdir()
            .expect("create temp dir");
        let path = dir.path().to_path_buf();
        (dir, path)
    }

    fn header(id: &str, created: i64) -> Event {
        Event::Session(Header {
            v: 1,
            id: id.into(),
            created_at: created,
            repo_path: "C:/repo".into(),
            worktree_path: format!("C:/wt/{id}"),
            branch: format!("gd/session/{id}"),
            base: "base000".into(),
            claude_session_id: "uuid".into(),
            model: "opus".into(),
            isolation: "worktree".into(),
            agent: "claude".into(),
            effort: String::new(),
            mcp_servers: Vec::new(),
        })
    }

    #[test]
    fn validate_id_rejects_traversal() {
        assert!(validate_id("../etc").is_err());
        assert!(validate_id("a/b").is_err());
        assert!(validate_id("").is_err());
        assert!(validate_id("abc123-_").is_ok());
    }

    #[test]
    fn fold_pairs_results_and_tracks_head_and_kept() {
        let events = vec![
            header("s1", 10),
            Event::Turn(TurnEvent {
                seq: 0,
                ts: 1,
                prompt: "do x".into(),
                model: "opus".into(),
            }),
            Event::Result(ResultEvent {
                seq: 0,
                ts: 2,
                status: "done".into(),
                narration: "did x".into(),
                segments: None,
                commit_hash: Some("c1".into()),
                cost_usd: Some(0.5),
                error: None,
            }),
            Event::Meta(MetaEvent {
                ts: 3,
                model: Some("sonnet".into()),
                native_session_id: None,
                effort: Some("high".into()),
                mcp_servers: None,
            }),
            Event::Meta(MetaEvent {
                ts: 4,
                model: None,
                native_session_id: Some("thread-xyz".into()),
                effort: None,
                mcp_servers: None,
            }),
            Event::Status(StatusEvent {
                ts: 5,
                status: "kept".into(),
            }),
        ];
        let s = fold(&events).unwrap();
        assert_eq!(s.turns.len(), 1);
        assert_eq!(s.turns[0].status, "done");
        assert_eq!(s.turns[0].narration, "did x");
        assert_eq!(s.turns[0].commit_hash.as_deref(), Some("c1"));
        assert_eq!(s.head_hash, "c1");
        assert_eq!(s.model, "sonnet"); // meta last-wins
        assert_eq!(s.effort, "high"); // effort meta folds like model
        // a model-only meta then a resume-id-only meta each apply their own field
        assert_eq!(s.native_session_id.as_deref(), Some("thread-xyz"));
        assert!(s.kept);
        assert!(!s.running);
    }

    #[test]
    fn fold_marks_resultless_turn_interrupted_even_when_not_last() {
        // turn0 interrupted (no result), then a fresh turn1 completes.
        let events = vec![
            header("s2", 1),
            Event::Turn(TurnEvent {
                seq: 0,
                ts: 1,
                prompt: "first".into(),
                model: "opus".into(),
            }),
            Event::Turn(TurnEvent {
                seq: 1,
                ts: 2,
                prompt: "second".into(),
                model: "opus".into(),
            }),
            Event::Result(ResultEvent {
                seq: 1,
                ts: 3,
                status: "done".into(),
                narration: "ok".into(),
                segments: None,
                commit_hash: Some("c2".into()),
                cost_usd: None,
                error: None,
            }),
        ];
        let s = fold(&events).unwrap();
        assert_eq!(s.turns[0].status, "error");
        assert_eq!(s.turns[0].error.as_deref(), Some("Interrupted by restart."));
        assert_eq!(s.turns[1].status, "done");
        assert_eq!(s.head_hash, "c2");
    }

    #[test]
    fn fold_matches_exact_sequences_when_results_arrive_out_of_order() {
        let turn = |seq, prompt: &str| Event::Turn(TurnEvent {
            seq,
            ts: 1,
            prompt: prompt.into(),
            model: "opus".into(),
        });
        let result = |seq, narration: &str, hash: &str| Event::Result(ResultEvent {
            seq,
            ts: 2,
            status: "done".into(),
            narration: narration.into(),
            segments: None,
            commit_hash: Some(hash.into()),
            cost_usd: None,
            error: None,
        });
        let events = vec![
            header("s3", 1),
            turn(0, "first"),
            result(1, "second reply", "head-second"), // before own prompt append
            turn(1, "second"),
            result(0, "first reply", "head-first"), // late older result
        ];
        let s = fold(&events).unwrap();
        assert_eq!(s.turns.len(), 2);
        assert_eq!(s.turns[0].prompt, "first");
        assert_eq!(s.turns[0].narration, "first reply");
        assert_eq!(s.turns[1].prompt, "second");
        assert_eq!(s.turns[1].narration, "second reply");
        assert!(s.transcript_writable);
        assert_eq!(s.head_hash, "head-second");

        let sparse = vec![
            header("s4", 1),
            turn(0, "first"),
            turn(2, "third"),
            result(2, "third reply", "head-third"),
        ];
        let sparse_loaded = fold(&sparse).unwrap();
        assert!(!sparse_loaded.transcript_writable);
        assert_eq!(sparse_loaded.turns.len(), 2);
        assert_eq!(sparse_loaded.turns[1].prompt, "third");
        assert_eq!(sparse_loaded.turns[1].narration, "third reply");
        let duplicate = vec![
            header("s5", 1),
            turn(0, "first"),
            turn(0, "duplicate"),
        ];
        let duplicate_loaded = fold(&duplicate).unwrap();
        assert!(!duplicate_loaded.transcript_writable);
        assert_eq!(duplicate_loaded.turns[0].prompt, "first");
        let unmatched = vec![
            header("s6", 1),
            turn(0, "first"),
            result(9, "foreign", "head-foreign"),
        ];
        let unmatched_loaded = fold(&unmatched).unwrap();
        assert!(!unmatched_loaded.transcript_writable);
        assert_eq!(unmatched_loaded.head_hash, "base000");
    }

    #[test]
    fn fold_refuses_conflicting_duplicate_results_without_commit_hashes() {
        let turn = Event::Turn(TurnEvent {
            seq: 0,
            ts: 1,
            prompt: "first".into(),
            model: "opus".into(),
        });
        let first = ResultEvent {
            seq: 0,
            ts: 2,
            status: "error".into(),
            narration: "partial first response".into(),
            segments: None,
            commit_hash: None,
            cost_usd: None,
            error: Some("first failure".into()),
        };
        let mut identical = first.clone();
        identical.ts = 3;
        let same = vec![
            header("same", 1),
            turn.clone(),
            Event::Result(first.clone()),
            Event::Result(identical),
        ];
        let loaded = fold(&same).unwrap();
        assert!(loaded.transcript_writable);
        assert_eq!(loaded.turns[0].status, "error");
        assert_eq!(loaded.turns[0].narration, "partial first response");

        let mut conflicting = first.clone();
        conflicting.ts = 4;
        conflicting.status = "done".into();
        conflicting.narration = "different response".into();
        conflicting.error = None;
        let ambiguous = vec![
            header("ambiguous", 1),
            turn,
            Event::Result(first),
            Event::Result(conflicting),
        ];
        let loaded = fold(&ambiguous).unwrap();
        assert!(!loaded.transcript_writable);
        assert_eq!(loaded.turns.len(), 1);
        assert_eq!(loaded.turns[0].status, "error");
        assert_eq!(loaded.turns[0].narration, "partial first response");
        assert_eq!(loaded.turns[0].error.as_deref(), Some("first failure"));
        assert_eq!(loaded.head_hash, "base000");
    }

    #[test]
    fn meta_reads_legacy_codex_thread_id_key() {
        // Sessions persisted before the rename wrote `codexThreadId`; the serde
        // alias must still fold it into `native_session_id` so a host Codex session
        // created earlier still resumes the right thread.
        let line = r#"{"t":"meta","ts":7,"codexThreadId":"thread-legacy"}"#;
        let ev: Event = serde_json::from_str(line).unwrap();
        match ev {
            Event::Meta(m) => assert_eq!(m.native_session_id.as_deref(), Some("thread-legacy")),
            other => panic!("expected Meta, got {other:?}"),
        }
    }

    #[test]
    fn fold_requires_header_first() {
        let events = vec![Event::Turn(TurnEvent {
            seq: 0,
            ts: 1,
            prompt: "x".into(),
            model: "m".into(),
        })];
        assert!(fold(&events).is_none());
    }

    #[test]
    fn append_then_load_roundtrip_and_orders_by_creation() {
        let (_dir, dir) = temp_dir("roundtrip");
        // Two sessions written out of creation order on disk.
        append_to_dir(&dir, "bbb", &header("bbb", 200)).unwrap();
        append_to_dir(&dir, "aaa", &header("aaa", 100)).unwrap();
        append_to_dir(
            &dir,
            "aaa",
            &Event::Turn(TurnEvent {
                seq: 0,
                ts: 1,
                prompt: "hi".into(),
                model: "opus".into(),
            }),
        )
        .unwrap();
        append_to_dir(
            &dir,
            "aaa",
            &Event::Result(ResultEvent {
                seq: 0,
                ts: 2,
                status: "done".into(),
                narration: "hello".into(),
                segments: None,
                commit_hash: Some("c9".into()),
                cost_usd: None,
                error: None,
            }),
        )
        .unwrap();

        let loaded = load_dir(&dir).unwrap();

        assert_eq!(loaded.len(), 2);
        assert_eq!(loaded[0].id, "aaa"); // created 100 sorts before 200
        assert_eq!(loaded[1].id, "bbb");
        assert_eq!(loaded[0].turns[0].narration, "hello");
        assert_eq!(loaded[0].head_hash, "c9");
    }

    #[test]
    fn rejects_early_append_and_duplicate_header_without_modifying_bytes() {
        let (_dir, dir) = temp_dir("header-order");
        let turn = Event::Turn(TurnEvent {
            seq: 0,
            ts: 1,
            prompt: "first".into(),
            model: "opus".into(),
        });
        let path = dir.join("one.jsonl");
        assert!(append_to_dir(&dir, "one", &turn).is_err());
        assert!(!path.exists());
        append_to_dir(&dir, "one", &header("one", 1)).unwrap();
        append_to_dir(&dir, "one", &turn).unwrap();
        let before = std::fs::read(&path).unwrap();
        assert!(append_to_dir(&dir, "one", &header("one", 2)).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), before);
        let loaded = load_dir(&dir).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].turns.len(), 1);
        assert_eq!(loaded[0].turns[0].prompt, "first");
    }

    #[test]
    fn preserves_invalid_existing_transcript_and_allows_legacy_header() {
        let (_dir, dir) = temp_dir("legacy-order");
        let broken = dir.join("broken.jsonl");
        let bytes = b"{\"t\":\"turn\",\"seq\":0}\n";
        std::fs::write(&broken, bytes).unwrap();
        let meta = Event::Meta(MetaEvent {
            ts: 2,
            model: Some("new-model".into()),
            native_session_id: None,
            effort: None,
            mcp_servers: None,
        });
        assert!(append_to_dir(&dir, "broken", &meta).is_err());
        assert!(append_to_dir(&dir, "broken", &header("broken", 1)).is_err());
        assert_eq!(std::fs::read(&broken).unwrap(), bytes);
        // A torn (undelimited) first line must not gain concatenated events.
        let torn = dir.join("torn-header.jsonl");
        let torn_bytes = serde_json::to_vec(&header("torn-header", 1)).unwrap();
        std::fs::write(&torn, &torn_bytes).unwrap();
        assert!(append_to_dir(&dir, "torn-header", &meta).is_err());
        assert_eq!(std::fs::read(&torn).unwrap(), torn_bytes);
        std::fs::remove_file(&torn).unwrap();
        let path = dir.join("legacy.jsonl");
        let legacy = r#"{"t":"session","v":1,"id":"legacy","createdAt":1,"repoPath":"C:/repo","worktreePath":"C:/wt/legacy","branch":"gd/session/legacy","base":"base000","claudeSessionId":"uuid","model":"opus"}"#;
        std::fs::write(&path, format!("{legacy}\n")).unwrap();
        append_to_dir(&dir, "legacy", &meta).unwrap();
        assert!(matches!(load_dir(&dir), Err(AppError::SessionHistoryUnreadable)));
        assert_eq!(std::fs::read(&broken).unwrap(), bytes);
        std::fs::remove_file(&broken).unwrap(); // discard only the test's malformed fixture
        let loaded = load_dir(&dir).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].agent, "claude");
        assert_eq!(loaded[0].isolation, "worktree");
        assert_eq!(loaded[0].model, "new-model");
    }

    #[test]
    fn read_events_skips_a_torn_final_line() {
        let (_dir, dir) = temp_dir("torn");
        append_to_dir(&dir, "t1", &header("t1", 1)).unwrap();
        // Simulate a crash mid-append: a partial trailing line.
        let path = dir.join("t1.jsonl");
        let mut f = std::fs::OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap();
        f.write_all(b"{\"t\":\"turn\",\"seq\":0,\"ts\":1,\"prom")
            .unwrap();
        let before = std::fs::read(&path).unwrap();
        let next = Event::Meta(MetaEvent {
            ts: 2,
            model: Some("new-model".into()),
            native_session_id: None,
            effort: None,
            mcp_servers: None,
        });
        assert!(append_to_dir(&dir, "t1", &next).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), before);
        // Windows history reads deny sharing with an outstanding writer.
        // A real crashed append process closes its handle before reopening.
        #[cfg(windows)]
        {
            assert!(matches!(
                read_events(&path),
                Err(AppError::SessionHistoryUnreadable)
            ));
            assert_eq!(std::fs::read(&path).unwrap(), before);
        }
        drop(f);
        let (events, complete_tail) = read_events(&path).unwrap();
        assert!(!complete_tail);
        assert!(!load_dir(&dir).unwrap()[0].transcript_writable);
        assert_eq!(events.len(), 1); // header survived, torn line dropped
        assert!(fold(&events).is_some());
    }
    #[test]
    fn malformed_legacy_blocks_without_creating_or_renaming_even_with_existing_sessions() {
        let (_temp, root) = temp_dir("malformed-legacy");
        let dir = root.join("sessions");
        let legacy = root.join("agent-sessions.json");
        let bytes = b"{\"sessions\":[{";
        std::fs::write(&legacy, bytes).unwrap();
        assert!(matches!(migrate_legacy_at(&dir, &legacy), Err(AppError::LegacySessionHistoryDamaged)));
        assert!(!dir.exists());
        assert!(!legacy.with_extension("json.bak").exists());
        assert_eq!(std::fs::read(&legacy).unwrap(), bytes);
        append_to_dir(&dir, "existing", &header("existing", 1)).unwrap();
        let existing = std::fs::read(dir.join("existing.jsonl")).unwrap();
        assert!(matches!(migrate_legacy_at(&dir, &legacy), Err(AppError::LegacySessionHistoryDamaged)));
        assert_eq!(std::fs::read(&legacy).unwrap(), bytes);
        assert_eq!(std::fs::read(dir.join("existing.jsonl")).unwrap(), existing);
        assert!(!legacy.with_extension("json.bak").exists());
    }

    #[test]
    fn malformed_legacy_schema_is_validated_before_any_migration_row() {
        let (_temp, root) = temp_dir("legacy-schema");
        let dir = root.join("sessions");
        let legacy = root.join("agent-sessions.json");
        for bytes in [
            br#"{"sessions":[{"id":"first"},{"id":"../bad"}]}"#.as_slice(),
            br#"{"sessions":[{"id":"duplicate"},{"id":"duplicate"}]}"#.as_slice(),
            br#"{"sessions":[{"id":"Fixture"},{"id":"fixture"}]}"#.as_slice(),
            br#"{"sessions":[{"id":"first","turns":3}]}"#.as_slice(),
            br#"{"sessions":[{"id":"first","turns":[7]}]}"#.as_slice(),
            br#"{"sessions":[{"id":"first","repoPath":7}]}"#.as_slice(),
            br#"{"sessions":[{"id":"first","kept":"yes"}]}"#.as_slice(),
            br#"{"sessions":[{"id":"first","turns":[{"prompt":false}]}]}"#.as_slice(),
            br#"{"sessions":[{"id":"first","turns":[{"costUsd":"unknown"}]}]}"#.as_slice(),
            br#"{"sessions":null}"#.as_slice(),
        ] {
            std::fs::write(&legacy, bytes).unwrap();
            assert!(matches!(migrate_legacy_at(&dir, &legacy), Err(AppError::LegacySessionHistoryDamaged)));
            assert_eq!(std::fs::read(&legacy).unwrap(), bytes);
            assert!(!dir.exists());
            assert!(!legacy.with_extension("json.bak").exists());
        }
    }

    #[test]
    fn valid_legacy_migrates_once_with_exact_backup_and_serialized_callers() {
        let (_temp, root) = temp_dir("valid-legacy");
        let dir = root.join("sessions");
        let legacy = root.join("agent-sessions.json");
        let bytes = br#"{"sessions":[{"id":"legacy","repoPath":"C:/repo","worktreePath":"C:/wt/legacy","branch":"gd/session/legacy","base":"base000","claudeSessionId":"uuid","model":"opus","turns":[{"prompt":"old prompt","narration":"old result","status":"done","commitHash":null,"costUsd":null,"error":null}]}]}"#;
        std::fs::write(&legacy, bytes).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&legacy, std::fs::Permissions::from_mode(0o600)).unwrap();
        }
        #[cfg(unix)]
        let original_identity = {
            use std::os::unix::fs::MetadataExt;
            let metadata = std::fs::metadata(&legacy).unwrap();
            (metadata.dev(), metadata.ino())
        };
        std::thread::scope(|scope| {
            let first = scope.spawn(|| migrate_legacy_at(&dir, &legacy));
            let second = scope.spawn(|| migrate_legacy_at(&dir, &legacy));
            first.join().unwrap().unwrap();
            second.join().unwrap().unwrap();
        });
        assert!(!legacy.exists());
        assert!(!root.join("sessions-migration-stage").exists());
        let backup = legacy.with_extension("json.bak");
        assert_eq!(std::fs::read(&backup).unwrap(), bytes);
        #[cfg(unix)]
        {
            use std::os::unix::fs::{MetadataExt, PermissionsExt};
            let metadata = std::fs::metadata(&backup).unwrap();
            assert_eq!((metadata.dev(), metadata.ino()), original_identity);
            assert_eq!(metadata.permissions().mode() & 0o777, 0o600);
        }
        let loaded = load_dir(&dir).unwrap();
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].id, "legacy");
        assert_eq!(loaded[0].turns[0].prompt, "old prompt");
        assert_eq!(loaded[0].turns[0].narration, "old result");
        assert!(loaded[0].transcript_writable);
        let migrated = std::fs::read(dir.join("legacy.jsonl")).unwrap();
        migrate_legacy_at(&dir, &legacy).unwrap();
        assert_eq!(std::fs::read(dir.join("legacy.jsonl")).unwrap(), migrated);
    }

    #[test]
    fn existing_unreadable_or_interior_corruption_is_not_empty_or_rewritten() {
        let (_temp, root) = temp_dir("existing-damage");
        let dir = root.join("sessions");
        assert!(load_dir(&dir).unwrap().is_empty());
        append_to_dir(&dir, "one", &header("one", 1)).unwrap();
        let path = dir.join("one.jsonl");
        let mut bytes = std::fs::read(&path).unwrap();
        bytes.extend_from_slice(b"{malformed}\n");
        std::fs::write(&path, &bytes).unwrap();
        assert!(matches!(load_dir(&dir), Err(AppError::SessionHistoryUnreadable)));
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
        assert!(!dir.join("new.jsonl").exists());
        let non_directory = root.join("not-a-directory");
        std::fs::write(&non_directory, b"keep").unwrap();
        assert!(matches!(load_dir(&non_directory), Err(AppError::SessionHistoryUnreadable)));
        assert_eq!(std::fs::read(&non_directory).unwrap(), b"keep");
    }

    #[test]
    fn session_history_errors_have_fixed_non_sensitive_wire_kinds() {
        let legacy = serde_json::to_value(AppError::LegacySessionHistoryDamaged).unwrap();
        assert_eq!(legacy["kind"], "legacySessionHistoryDamaged");
        assert_eq!(legacy["message"], "Legacy Agent session history is damaged. The original file was not changed.");
        let unreadable = serde_json::to_value(AppError::SessionHistoryUnreadable).unwrap();
        assert_eq!(unreadable["kind"], "sessionHistoryUnreadable");
        assert_ne!(unreadable["kind"], legacy["kind"]);
    }

    #[test]
    fn preexisting_backup_and_legacy_directory_coexistence_never_overwrite() {
        let (_temp, root) = temp_dir("legacy-ambiguous");
        let dir = root.join("sessions");
        let legacy = root.join("agent-sessions.json");
        let backup = legacy.with_extension("json.bak");
        let original = br#"{"sessions":[{"id":"legacy"}]}"#;
        std::fs::write(&legacy, original).unwrap();
        std::fs::write(&backup, b"existing backup").unwrap();
        assert!(matches!(migrate_legacy_at(&dir, &legacy), Err(AppError::SessionHistoryUnreadable)));
        assert!(!dir.exists());
        assert_eq!(std::fs::read(&legacy).unwrap(), original);
        assert_eq!(std::fs::read(&backup).unwrap(), b"existing backup");
        std::fs::remove_file(&backup).unwrap(); // fixture setup, never product cleanup
        append_to_dir(&dir, "partial", &header("partial", 1)).unwrap();
        let prior = std::fs::read(dir.join("partial.jsonl")).unwrap();
        assert!(matches!(migrate_legacy_at(&dir, &legacy), Err(AppError::SessionHistoryUnreadable)));
        assert_eq!(std::fs::read(&legacy).unwrap(), original);
        assert!(!backup.exists());
        assert_eq!(std::fs::read(dir.join("partial.jsonl")).unwrap(), prior);
    }

}
