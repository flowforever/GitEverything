//! Local, opt-in observations from external coding agents. This is a status
//! channel, never a permission hook or a transport for source or prompts.
use std::cmp::Reverse;
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};

use crate::error::{AppError, AppResult};

const MAX_CONFIG: usize = 2 * 1024 * 1024;
const MAX_INPUT: usize = 512 * 1024;
const MAX_EVENT: usize = 32 * 1024;
const MAX_FILES: usize = 24;
const MAX_SHELL_SNAPSHOT_FILES: usize = 64;
#[cfg(test)]
const TRAY_RECENT_MS: u64 = 15_000;
const MAX_ENTRIES: usize = 256;
const MAX_REPOS: usize = 64;
const MAX_REGISTERED_REPOS: usize = 200;
const PENDING_MS: u64 = 120_000;
const RETENTION_MS: u64 = 2 * 60 * 60 * 1000;
const REPOSITORY_ACTIVITY_MS: u64 = 4 * 60 * 60 * 1000;
const GIT_TIMEOUT: Duration = Duration::from_millis(550);
const HOOK_ARG: &str = "giteverything-agent-progress-v1";
static CONFIG_WRITER: Mutex<()> = Mutex::new(());

#[derive(Clone, Copy, Debug, Deserialize, Serialize, Ord, PartialOrd, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Provider {
    Codex,
    Claude,
}

impl Provider {
    fn name(self) -> &'static str {
        match self {
            Self::Codex => "codex",
            Self::Claude => "claude",
        }
    }

    fn subscription(self) -> &'static [(&'static str, Option<&'static str>)] {
        match self {
            Self::Codex => &[
                ("PreToolUse", Some("^apply_patch$|^Bash$")),
                ("PostToolUse", Some("^apply_patch$|^Bash$")),
                ("SessionEnd", None),
            ],
            Self::Claude => &[
                ("PreToolUse", Some("^(Edit|Write|Bash)$")),
                ("PostToolUse", Some("^(Edit|Write|Bash)$")),
                ("PostToolUseFailure", Some("^(Edit|Write|Bash)$")),
                ("PermissionDenied", Some("^(Edit|Write|Bash)$")),
                ("SessionEnd", None),
            ],
        }
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum ConfigureAction {
    Preview,
    Install,
    Remove,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Installed {
    config_path: PathBuf,
    command: String,
}

#[derive(Clone, Deserialize, Serialize)]
struct Scope {
    root: PathBuf,
    common: PathBuf,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
struct Preferences {
    auto_track_registered: bool,
    scopes: Vec<Scope>,
    installed: BTreeMap<Provider, Installed>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderInfo {
    provider: Provider,
    config_path: String,
    installed: bool,
    last_event_at: Option<u64>,
    supported: bool,
    changes: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SettingsView {
    auto_track_registered: bool,
    scope_roots: Vec<String>,
    providers: Vec<ProviderInfo>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ScopeView {
    scope_roots: Vec<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ReadView {
    scope_enabled: bool,
    events: Vec<Event>,
}

#[derive(Clone, Copy, Deserialize, Serialize, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Status {
    Pending,
    Reported,
    Observed,
    Uncertain,
    Ended,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Event {
    provider: Provider,
    session_id: String,
    tool_use_id: String,
    worktree_path: String,
    paths: Vec<String>,
    status: Status,
    timestamp: u64,
}

#[derive(Clone, Deserialize, Serialize)]
struct ScopedEvent {
    common: PathBuf,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    registered_anchors: Vec<PathBuf>,
    event: Event,
    // Only private, bounded metadata from the pre-tool Git snapshot; never commands or source.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    before: Option<BTreeMap<String, DirtyFile>>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
struct DirtyFile {
    status: String,
    size: Option<u64>,
    modified_ns: Option<u64>,
}

#[derive(Debug)]
struct Worktree {
    root: PathBuf,
    common: PathBuf,
    registered: BTreeSet<PathBuf>,
}

fn invalid(message: &str) -> AppError {
    AppError::InvalidArgument(message.into())
}

fn clock_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

fn data_root() -> AppResult<PathBuf> {
    Ok(dirs::data_local_dir()
        .ok_or_else(|| invalid("Could not locate the local app data directory."))?
        .join(crate::app_identity::APP_IDENTIFIER)
        .join("agent-progress-v1"))
}

fn private_dir(path: &Path) -> AppResult<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(path)?;
    let meta = fs::symlink_metadata(path)?;
    if !meta.is_dir() {
        return Err(invalid("Agent progress data is not a regular directory."));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if meta.permissions().mode() & 0o077 != 0 {
            return Err(invalid("Agent progress data requires user-only permissions."));
        }
    }
    Ok(())
}

// Read only regular files with a strict byte limit. Source config files and the
// event inbox reject symlinks instead of silently writing through a redirect.
fn read_bytes(path: &Path, limit: usize) -> AppResult<Option<Vec<u8>>> {
    let meta = match fs::symlink_metadata(path) {
        Ok(meta) => meta,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(err) => return Err(err.into()),
    };
    if !meta.is_file() || meta.len() > limit as u64 {
        return Err(invalid("Agent progress file is unsafe or exceeds its size limit."));
    }
    let mut data = Vec::new();
    let file = File::open(path)?;
    file.take(limit as u64 + 1).read_to_end(&mut data)?;
    if data.len() > limit {
        return Err(invalid("Agent progress file exceeds its size limit."));
    }
    Ok(Some(data))
}

fn parse(data: &[u8]) -> AppResult<Value> {
    serde_json::from_slice(data)
        .map_err(|_| invalid("The hook settings are not valid JSON; no changes were saved."))
}

fn encode(value: &impl Serialize) -> AppResult<Vec<u8>> {
    let mut bytes = serde_json::to_vec_pretty(value)
        .map_err(|_| invalid("Could not encode agent progress data."))?;
    bytes.push(b'\n');
    Ok(bytes)
}

// tempfile uses owner-only files on Unix. Persist only after writing the
// entire payload; unrelated processes never see partially written JSON.
fn write_private(path: &Path, data: &[u8]) -> AppResult<()> {
    let parent = path
        .parent()
        .ok_or_else(|| invalid("Agent progress file has no parent."))?;
    let mut file = tempfile::NamedTempFile::new_in(parent)?;
    file.write_all(data)?;
    file.persist(path).map_err(|err| err.error)?;
    Ok(())
}

fn prefs_path(data: &Path) -> PathBuf {
    data.join("preferences.json")
}

fn preferences(data: &Path) -> AppResult<Preferences> {
    let Some(bytes) = read_bytes(&prefs_path(data), MAX_CONFIG)? else {
        return Ok(Preferences::default());
    };
    serde_json::from_slice(&bytes).map_err(|_| invalid("Agent progress preferences could not be read."))
}

fn save_preferences(data: &Path, prefs: &Preferences) -> AppResult<()> {
    private_dir(data)?;
    write_private(&prefs_path(data), &encode(prefs)?)
}

#[derive(Deserialize)]
struct RepositoryStore {
    settings: RepositorySettings,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RepositorySettings {
    recent_repos: Vec<RegisteredRepo>,
    #[cfg(any(target_os = "macos", windows))]
    #[serde(default)]
    hide_ai: bool,
}

#[derive(Deserialize)]
struct RegisteredRepo {
    path: PathBuf,
}

fn repository_store_path() -> Option<PathBuf> {
    Some(dirs::data_dir()?.join(crate::app_identity::APP_IDENTIFIER).join("settings.json"))
}

// Read only the saved catalog. Event payloads and environment variables cannot
// add repositories. A missing, corrupt or unreadable catalog admits nothing.
fn registered_roots(store: Option<&Path>, prefs: &Preferences) -> BTreeSet<PathBuf> {
    if !prefs.auto_track_registered {
        return BTreeSet::new();
    }
    store
        .and_then(|path| read_bytes(path, MAX_CONFIG).ok().flatten())
        .and_then(|bytes| serde_json::from_slice::<RepositoryStore>(&bytes).ok())
        .filter(|doc| doc.settings.recent_repos.len() <= MAX_REGISTERED_REPOS)
        .into_iter()
        .flat_map(|doc| doc.settings.recent_repos)
        .map(|repo| repo.path)
        .filter(|path| path.is_absolute())
        .filter_map(|path| dunce::canonicalize(path).ok())
        .collect()
}

fn has_tracking_scope(prefs: &Preferences, registered: &BTreeSet<PathBuf>) -> bool {
    if prefs.auto_track_registered {
        !registered.is_empty()
    } else {
        !prefs.scopes.is_empty()
    }
}

fn scope_matches(
    prefs: &Preferences,
    registered: &BTreeSet<PathBuf>,
    common: &Path,
    anchors: &[PathBuf],
) -> bool {
    if prefs.auto_track_registered {
        anchors.iter().any(|path| registered.contains(path))
    } else {
        prefs.scopes.iter().any(|scope| scope.common == common)
    }
}

fn config_path(provider: Provider, prefs: &Preferences, config_root: Option<&str>) -> AppResult<PathBuf> {
    if let Some(root) = config_root {
        if provider != Provider::Codex || !Path::new(root).is_absolute() {
            return Err(invalid("The Codex Home override must be an absolute directory."));
        }
        return Ok(Path::new(root).join("hooks.json"));
    }
    if let Some(entry) = prefs.installed.get(&provider) {
        return Ok(entry.config_path.clone());
    }
    let home = dirs::home_dir().ok_or_else(|| invalid("Could not locate your home directory."))?;
    Ok(match provider {
        Provider::Codex => std::env::var_os("CODEX_HOME")
            .filter(|p| !p.is_empty())
            .map_or_else(|| home.join(".codex"), PathBuf::from)
            .join("hooks.json"),
        Provider::Claude => home.join(".claude").join("settings.json"),
    })
}

fn automatic_hook_setup(provider: Provider) -> bool {
    cfg!(any(target_os = "macos", target_os = "linux"))
        || (cfg!(windows) && provider == Provider::Codex)
}

#[cfg(windows)]
fn windows_launcher_command(exe: &str, provider: Provider) -> String {
    use base64::Engine as _;

    let path = exe.replace('\'', "''");
    // No user or event strings enter the command. Pass the input bytes directly
    // to the existing bounded hook executable rather than rewriting JSON in PS.
    let script = format!(
        "$ErrorActionPreference='Stop';try{{\
         $info=New-Object System.Diagnostics.ProcessStartInfo;\
         $info.FileName='{path}';$info.Arguments='agent-progress {} {HOOK_ARG}';\
         $info.UseShellExecute=$false;$info.CreateNoWindow=$true;\
         $info.RedirectStandardInput=$true;\
         $child=[System.Diagnostics.Process]::Start($info);\
         try{{[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream)}}\
         finally{{$child.StandardInput.Close()}};\
         $child.WaitForExit()}}catch{{}}",
        provider.name()
    );
    let utf16: Vec<u8> = script.encode_utf16().flat_map(u16::to_le_bytes).collect();
    format!(
        "powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand {}",
        base64::engine::general_purpose::STANDARD.encode(utf16)
    )
}

fn launcher_command(path: &Path, provider: Provider) -> AppResult<String> {
    let exe = path
        .to_str()
        .filter(|p| !p.contains(['\n', '\r']))
        .ok_or_else(|| invalid("The application path cannot be used for a hook command."))?;
    #[cfg(windows)]
    {
        Ok(windows_launcher_command(exe, provider))
    }
    // A static single-quoted shell word, never interpolating input from a tool.
    #[cfg(not(windows))]
    Ok(format!(
        "'{}' agent-progress {} {HOOK_ARG}",
        exe.replace('\'', "'\"'\"'"),
        provider.name()
    ))
}

fn is_owned(hook: &Value, command: &str) -> bool {
    hook["type"] == "command" && hook["command"].as_str() == Some(command)
}

fn is_installed(doc: &Value, provider: Provider, command: &str) -> bool {
    provider.subscription().iter().all(|(name, matcher)| {
        doc["hooks"][name].as_array().is_some_and(|groups| {
            groups.iter().any(|group| {
                group.get("matcher").and_then(Value::as_str) == *matcher
                    && group["hooks"].as_array().is_some_and(|handlers| {
                        handlers.iter().any(|hook| is_owned(hook, command))
                    })
            })
        })
    })
}

fn hooks_object(doc: &mut Value) -> AppResult<&mut serde_json::Map<String, Value>> {
    doc.as_object_mut()
        .ok_or_else(|| invalid("The hook settings must be a JSON object."))?
        .entry("hooks")
        .or_insert_with(|| json!({}))
        .as_object_mut()
        .ok_or_else(|| invalid("The existing hooks value is not a JSON object."))
}

fn configured(
    doc: &mut Value,
    provider: Provider,
    command: &str,
    previous: Option<&str>,
    install: bool,
) -> AppResult<()> {
    let hooks = hooks_object(doc)?;
    for (name, matcher) in provider.subscription() {
        if !install && !hooks.contains_key(*name) {
            continue;
        }
        let groups = hooks.entry(*name).or_insert_with(|| json!([]));
        let groups = groups
            .as_array_mut()
            .ok_or_else(|| invalid("An existing hook event is not a JSON array."))?;
        groups.retain_mut(|group| {
            // Never shrink an unrelated empty group, or a co-owned group that
            // still includes one of the user's pre-existing handlers.
            let Some(handlers) = group.get_mut("hooks").and_then(Value::as_array_mut) else {
                return true;
            };
            let count = handlers.len();
            handlers.retain(|h| !is_owned(h, command) && !previous.is_some_and(|p| is_owned(h, p)));
            handlers.len() == count || !handlers.is_empty()
        });
        if install {
            let hook = json!({"type": "command", "command": command, "timeout": 3});
            let group = match matcher {
                Some(m) => json!({"matcher": m, "hooks": [hook]}),
                None => json!({"hooks": [hook]}),
            };
            groups.push(group);
        } else if groups.is_empty() {
            hooks.remove(*name);
        }
    }
    Ok(())
}

fn provider_info(
    data: &Path,
    provider: Provider,
    prefs: &Preferences,
    path: PathBuf,
    strict: bool,
) -> AppResult<ProviderInfo> {
    let loaded = read_bytes(&path, MAX_CONFIG).and_then(|data| data.map(|b| parse(&b)).transpose());
    let loaded = if strict { loaded? } else { loaded.ok().flatten() };
    let installed = loaded.as_ref().is_some_and(|doc| {
        prefs.installed.get(&provider).is_some_and(|entry| {
            entry.config_path == path && is_installed(doc, provider, &entry.command)
        })
    });
    let registered = registered_roots(repository_store_path().as_deref(), prefs);
    let last_event_at = recent(data, clock_ms())?
        .into_iter()
        .filter(|e| {
            e.event.provider == provider
                && scope_matches(prefs, &registered, &e.common, &e.registered_anchors)
        })
        .map(|e| e.event.timestamp)
        .max();
    Ok(ProviderInfo {
        provider,
        config_path: path.to_string_lossy().into_owned(),
        installed,
        last_event_at,
        supported: automatic_hook_setup(provider),
        changes: provider
            .subscription()
            .iter()
            .map(|(event, matcher)| match matcher {
                Some(m) => format!("{event}: {m}"),
                None => (*event).to_string(),
            })
            .collect(),
    })
}

fn configure(
    data: &Path,
    provider: Provider,
    action: ConfigureAction,
    config_root: Option<&str>,
    binary: &Path,
) -> AppResult<ProviderInfo> {
    let _writer = CONFIG_WRITER.lock().map_err(|_| invalid("Agent progress configuration is busy."))?;
    let mut prefs = preferences(data)?;
    let path = config_path(provider, &prefs, config_root)?;
    if !path.is_absolute() {
        return Err(invalid("The hook settings path must be absolute."));
    }
    if matches!(action, ConfigureAction::Preview) {
        if let Some(bytes) = read_bytes(&path, MAX_CONFIG)? {
            let mut doc = parse(&bytes)?;
            configured(&mut doc, provider, &launcher_command(binary, provider)?, None, true)?;
        }
        return provider_info(data, provider, &prefs, path, true);
    }
    if !automatic_hook_setup(provider) {
        return Err(invalid("Automatic setup for this agent is not available on this platform."));
    }
    let install = matches!(action, ConfigureAction::Install);
    let previous = prefs.installed.get(&provider);
    if previous.is_some_and(|p| p.config_path != path) {
        return Err(invalid("Disconnect the currently configured hook before changing its location."));
    }
    if !install && previous.is_none() {
        return provider_info(data, provider, &prefs, path, true);
    }
    let command = launcher_command(binary, provider)?;
    let before = read_bytes(&path, MAX_CONFIG)?;
    let original = before.as_deref().map(parse).transpose()?.unwrap_or_else(|| json!({}));
    let mut doc = original.clone();
    configured(&mut doc, provider, &command, previous.map(|p| p.command.as_str()), install)?;
    if doc != original && (install || before.is_some()) {
        let bytes = encode(&doc)?;
        if bytes.len() > MAX_CONFIG {
            return Err(invalid("The hook settings would exceed the size limit."));
        }
        let parent = path.parent().ok_or_else(|| invalid("Hook settings path has no parent."))?;
        fs::create_dir_all(parent)?;
        if read_bytes(&path, MAX_CONFIG)? != before {
            return Err(invalid("Hook settings changed while you were editing; try again."));
        }
        write_private(&path, &bytes)?;
    }
    if install {
        prefs.installed.insert(provider, Installed { config_path: path.clone(), command });
    } else {
        prefs.installed.remove(&provider);
    }
    if let Err(err) = save_preferences(data, &prefs) {
        // Do not leave a Hook installed but unowned if recording preferences
        // fails. Restore only our own just-written bytes, not a later user edit.
        let current = read_bytes(&path, MAX_CONFIG);
        if doc != original && current.ok().flatten() == encode(&doc).ok() {
            if let Some(bytes) = before {
                let _ = write_private(&path, &bytes);
            } else {
                let _ = fs::remove_file(&path);
            }
        }
        return Err(err);
    }
    provider_info(data, provider, &prefs, path, true)
}

async fn git_read(path: &Path, args: &[&str]) -> AppResult<String> {
    let binary = crate::git::runner::git_bin().await?;
    let mut command = tokio::process::Command::new(binary);
    command
        .current_dir(path)
        .args(args)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .stdout(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    // Do not let an agent's alternate index or injected checkout override cwd.
    for (key, _) in std::env::vars_os() {
        if key.to_string_lossy().to_ascii_uppercase().starts_with("GIT_") {
            command.env_remove(key);
        }
    }
    command.env("GIT_OPTIONAL_LOCKS", "0");
    let timeout = if cfg!(test) { Duration::from_secs(10) } else { GIT_TIMEOUT };
    let mut child=command.spawn()?;
    let result=tokio::time::timeout(timeout,async{
        let stdout=child.stdout.take().ok_or_else(||invalid("Could not read Git output."))?;
        let bytes=read_bounded_git_output(stdout,MAX_CONFIG).await?;
        let status=child.wait().await?;
        if !status.success(){return Err(invalid("Could not identify the current Git worktree."))}
        String::from_utf8(bytes).map_err(|_|invalid("This worktree path is not UTF-8."))
    }).await;
    match result{
        Ok(Ok(value))=>Ok(value),
        failure=>{
            // Exact owned child only; on overflow, I/O failure or timeout
            // never wait on an unbounded pipe. kill_on_drop remains fallback.
            let _=child.start_kill();let _=tokio::time::timeout(Duration::from_secs(2),child.wait()).await;
            match failure{Ok(Err(error))=>Err(error),Err(_)=>Err(invalid("Worktree lookup took too long.")),_=>unreachable!()}
        }
    }
}

async fn read_bounded_git_output<R:tokio::io::AsyncRead+Unpin>(reader:R,limit:usize)->AppResult<Vec<u8>>{
    use tokio::io::AsyncReadExt;
    let max=limit.checked_add(1).ok_or_else(||invalid("Invalid Git output limit."))?;
    let mut bytes=Vec::new();
    reader.take(max as u64).read_to_end(&mut bytes).await?;
    if bytes.len()>limit{return Err(invalid("Git output exceeded the permitted limit."))}
    Ok(bytes)
}

async fn worktree(cwd: &Path, check_registered: bool) -> AppResult<Worktree> {
    if !cwd.is_absolute() {
        return Err(invalid("Worktree paths must be absolute."));
    }
    let cwd = dunce::canonicalize(cwd)?;
    let output = git_read(
        &cwd,
        &["rev-parse", "--path-format=absolute", "--show-toplevel", "--git-common-dir"],
    )
    .await?;
    let lines: Vec<_> = output.lines().collect();
    let [root, common] = lines.as_slice() else {
        return Err(invalid("Git did not report a unique worktree path."));
    };
    let root = dunce::canonicalize(root)?;
    let common = dunce::canonicalize(common)?;
    if !cwd.starts_with(&root) {
        return Err(invalid("The working directory is outside the verified worktree."));
    }
    let registered = if check_registered {
        let list = git_read(&root, &["worktree", "list", "--porcelain", "-z"]).await?;
        let registered: BTreeSet<_> = list.split('\0')
            .filter_map(|field| field.strip_prefix("worktree "))
            .filter_map(|path| dunce::canonicalize(path).ok())
            .collect();
        if !registered.contains(&root) {
            return Err(invalid("This directory is not a registered Git worktree."));
        }
        registered
    } else {
        BTreeSet::new()
    };
    Ok(Worktree { root, common, registered })
}

// A stale linked worktree can still be named by Git after its directory was
// reused for a different repo. Verify the saved checkout really shares this
// common dir, not merely a path in the worktree list.
async fn verified_anchors(scope: &Worktree, registered: &BTreeSet<PathBuf>) -> Vec<PathBuf> {
    let mut anchors = Vec::new();
    for root in registered.intersection(&scope.registered) {
        if root == &scope.root
            || worktree(root, false).await.is_ok_and(|peer| peer.root == *root && peer.common == scope.common)
        {
            anchors.push(root.clone());
        }
    }
    anchors
}

// Resolve only inside the checkout. Closest existing ancestor also handles a
// proposed new file or a file already deleted by the edit tool. Refuse symlink
// escapes, noncanonical inputs, and administrative .git paths.
fn scoped_path(root: &Path, cwd: &Path, input: &str) -> Option<String> {
    if input.is_empty() || input.len() > 1024 || input.chars().any(char::is_control) {
        return None;
    }
    let input = Path::new(input);
    let candidate = if input.is_absolute() { input.to_owned() } else { cwd.join(input) };
    let relative = candidate.strip_prefix(root).ok()?;
    if relative.as_os_str().is_empty() || relative.components().any(|c| {
        !matches!(c, Component::Normal(s) if !s.eq_ignore_ascii_case(".git"))
    }) {
        return None;
    }
    for ancestor in candidate.ancestors() {
        match fs::symlink_metadata(ancestor) {
            Ok(_) => {
                let canonical = dunce::canonicalize(ancestor).ok()?;
                let inside = canonical.strip_prefix(root).ok()?;
                if inside.components().any(|c| {
                    !matches!(c, Component::Normal(s) if !s.eq_ignore_ascii_case(".git"))
                }) {
                    return None;
                }
                // Do not assign a file in a nested checkout to this worktree,
                // even if the provider ran with the outer worktree as cwd.
                if canonical.ancestors().take_while(|p| *p != root)
                    .any(|p| p.join(".git").exists())
                {
                    return None;
                }
                return Some(
                    relative
                        .components()
                        .map(|part| part.as_os_str().to_str())
                        .collect::<Option<Vec<_>>>()?
                        .join("/"),
                );
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => {}
            Err(_) => return None,
        }
    }
    None
}

fn explicitly_named_paths(
    provider: Provider,
    tool: &str,
    input: &Value,
    root: &Path,
    cwd: &Path,
) -> Vec<String> {
    let candidates: Vec<&str> = match (provider, tool) {
        (Provider::Claude, "Edit" | "Write") => {
            input["file_path"].as_str().into_iter().collect()
        }
        (Provider::Codex, "apply_patch") => input["command"]
            .as_str()
            .unwrap_or_default()
            .lines()
            .filter_map(|line| {
                const HEADERS: &[&str] = &[
                    "*** Update File: ",
                    "*** Add File: ",
                    "*** Delete File: ",
                    "*** Move to: ",
                ];
                HEADERS.iter().find_map(|prefix| line.strip_prefix(prefix))
            })
            .take(MAX_FILES * 2)
            .collect(),
        _ => Vec::new(),
    };
    let mut result = Vec::new();
    for name in candidates {
        if let Some(path) = scoped_path(root, cwd, name) {
            if !result.contains(&path) {
                result.push(path);
                if result.len() == MAX_FILES {
                    break;
                }
            }
        }
    }
    result
}

// Shell commands are opaque. Compare bounded Git and filesystem metadata rather
// than guessing paths from commands or assigning every pre-existing dirty file.
async fn dirty_snapshot(root: &Path) -> Option<BTreeMap<String, DirtyFile>> {
    let output = git_read(root, &["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames", "--ignore-submodules=all"]).await.ok()?;
    parse_dirty_snapshot(root, &output)
}

fn parse_dirty_snapshot(root: &Path, output:&str)->Option<BTreeMap<String,DirtyFile>>{
    let mut result = BTreeMap::new();
    for (index, entry) in output.split_terminator('\0').enumerate() {
        if index >= MAX_SHELL_SNAPSHOT_FILES {
            return None;
        }
        let status = entry.get(..2)?;
        if entry.as_bytes().get(2) != Some(&b' ') {
            return None;
        }
        let Some(path) = scoped_path(root, root, entry.get(3..)?) else { continue; };
        let metadata = fs::symlink_metadata(root.join(&path)).ok();
        let modified_ns = metadata.as_ref().and_then(|m| m.modified().ok())
            .and_then(|m| m.duration_since(UNIX_EPOCH).ok())
            .and_then(|d| u64::try_from(d.as_nanos()).ok());
        result.insert(path, DirtyFile { status: status.to_owned(), size: metadata.map(|m| m.len()), modified_ns });
    }
    Some(result)
}

fn observed_paths(before: &BTreeMap<String, DirtyFile>, after: &BTreeMap<String, DirtyFile>) -> Vec<String> {
    after.iter().filter(|(path, meta)| before.get(*path) != Some(*meta))
        .map(|(path, _)| path.clone()).take(MAX_FILES).collect()
}

/// Opaque native-only metadata observation. No serialization, constructor
/// from provider data, path inference or claim of process authorship.
pub(crate) struct ExternalHarnessSnapshot{root:PathBuf,common:PathBuf,dirty:BTreeMap<String,DirtyFile>}
pub(crate) async fn capture_external_harness_snapshot(root:&Path)->Option<ExternalHarnessSnapshot>{
    let selected=worktree(root,true).await.ok()?;
    if selected.root!=root{return None}
    // Disable the executable fsmonitor hook for this fixed read-only call.
    // git_read clears ambient GIT_* overrides and sets GIT_OPTIONAL_LOCKS=0.
    let output=git_read(root,&["-c","core.fsmonitor=false","status","--porcelain=v1","-z","--untracked-files=all","--no-renames","--ignore-submodules=all"]).await.ok()?;
    let dirty=parse_dirty_snapshot(root,&output)?;
    let after=worktree(root,true).await.ok()?;
    if after.root!=selected.root||after.common!=selected.common{return None}
    Some(ExternalHarnessSnapshot{root:selected.root,common:selected.common,dirty})
}
impl ExternalHarnessSnapshot{
    pub(crate) fn changed_since(&self,previous:&Self)->Option<Vec<String>>{
        if self.root!=previous.root||self.common!=previous.common{return None}
        // Independent current checkout observation, not tool attribution.
        // Existing dirty baseline entries that are unchanged do not count.
        Some(observed_paths(&previous.dirty,&self.dirty))
    }
}

fn event_file_key(provider: Provider, common: &Path, root: &str, session: &str, call: &str) -> String {
    let parts = json!([provider, common, root, session, call]);
    let hex: String = Sha1::digest(parts.to_string().as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    format!("{hex}.json")
}

fn entries(data: &Path, now: u64) -> AppResult<Vec<(u64, PathBuf)>> {
    let event_dir = data.join("events");
    let meta = match fs::symlink_metadata(&event_dir) {
        Ok(meta) => meta,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e.into()),
    };
    if !meta.is_dir() || !fs::symlink_metadata(data)?.is_dir() {
        return Err(invalid("Agent progress inbox is not a regular directory."));
    }
    let mut list = Vec::new();
    for item in fs::read_dir(event_dir)?.flatten().take(MAX_ENTRIES * 4) {
        let file = item.path();
        if !item.file_type().is_ok_and(|ty| ty.is_file()) {
            continue;
        }
        let Some(modified) = item.metadata().ok().and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .and_then(|t| u64::try_from(t.as_millis()).ok())
        else {
            continue;
        };
        if file.extension().is_none_or(|e| e != "json") {
            // tempfile's random side files are only ever left by a killed
            // process. Never sweep a live concurrent writer.
            if now.saturating_sub(modified) > REPOSITORY_ACTIVITY_MS {
                let _ = fs::remove_file(file);
            }
            continue;
        }
        if now.saturating_sub(modified) > REPOSITORY_ACTIVITY_MS {
            let _ = fs::remove_file(file);
            continue;
        }
        list.push((modified, file));
    }
    list.sort_unstable_by_key(|entry| Reverse(entry.0));
    Ok(list)
}

fn recent(data: &Path, now: u64) -> AppResult<Vec<ScopedEvent>> {
    recent_with_window(data, now, RETENTION_MS)
}

fn recent_with_window(data: &Path, now: u64, window: u64) -> AppResult<Vec<ScopedEvent>> {
    let mut result: Vec<ScopedEvent> = entries(data, now)?
        .into_iter()
        .take(MAX_ENTRIES)
        .filter_map(|(_, path)| {
            let bytes = read_bytes(&path, MAX_EVENT).ok().flatten()?;
            let item: ScopedEvent = serde_json::from_slice(&bytes).ok()?;
            (item.event.timestamp <= now && now - item.event.timestamp <= window).then_some(item)
        })
        .collect();
    result.sort_unstable_by_key(|entry| Reverse(entry.event.timestamp));
    let mut endings = BTreeMap::new();
    for scoped in &result {
        let e = &scoped.event;
        if e.status == Status::Ended {
            endings.insert(
                (e.provider, e.worktree_path.clone(), e.session_id.clone()),
                e.timestamp,
            );
        }
    }
    for scoped in &mut result {
        let e = &mut scoped.event;
        if e.status == Status::Pending
            && (now.saturating_sub(e.timestamp) > PENDING_MS ||
                endings.get(&(e.provider, e.worktree_path.clone(), e.session_id.clone()))
                    .is_some_and(|end| *end >= e.timestamp))
        {
            e.status = Status::Uncertain;
        }
    }
    Ok(result)
}

fn identifier(input: &Value) -> Option<&str> {
    input.as_str().filter(|id| {
        !id.is_empty() && id.len() <= 180 &&
            id.bytes().all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
    })
}

fn hook_json_bytes(input: &[u8]) -> &[u8] {
    // Windows PowerShell's .NET Framework child pipe may prepend a UTF-8
    // preamble even when copying raw bytes to the underlying stream.
    input.strip_prefix(b"\xef\xbb\xbf").unwrap_or(input)
}

async fn receive(data: &Path, store: Option<&Path>, provider: Provider, input: &[u8]) -> AppResult<()> {
    let config = preferences(data)?;
    if !config.installed.contains_key(&provider) {
        return Ok(());
    }
    let registered = registered_roots(store, &config);
    if !has_tracking_scope(&config, &registered) {
        return Ok(());
    }
    let payload = parse(hook_json_bytes(input))?;
    // A remote tool may report the host cwd; never attribute remote edits to it.
    if payload["tool_target_is_remote"] == true {
        return Ok(());
    }
    let session = identifier(&payload["session_id"])
        .ok_or_else(|| invalid("Missing or invalid agent session ID."))?;
    let event_name = payload["hook_event_name"].as_str().unwrap_or("");
    let ended = event_name == "SessionEnd";
    let tool = payload["tool_name"].as_str().unwrap_or("");
    let expected = match provider {
        Provider::Codex => matches!(tool, "apply_patch" | "Bash"),
        Provider::Claude => matches!(tool, "Edit" | "Write" | "Bash"),
    };
    if !ended && !expected {
        return Ok(());
    }
    let call_id = if ended {
        "_giteverything_session_end"
    } else {
        identifier(&payload["tool_use_id"])
            .ok_or_else(|| invalid("Missing or invalid tool call ID."))?
    };
    let cwd = Path::new(payload["cwd"].as_str().unwrap_or(""));
    let scope = worktree(cwd, true).await?;
    let anchors = verified_anchors(&scope, &registered).await;
    if !scope_matches(&config, &registered, &scope.common, &anchors) {
        return Ok(());
    }
    let cwd = dunce::canonicalize(cwd)?;
    let worktree_path = scope.root.to_str().ok_or_else(|| invalid("Non-UTF-8 worktree path."))?;
    let filename = event_file_key(provider, &scope.common, worktree_path, session, call_id);
    private_dir(data)?;
    let event_dir = data.join("events");
    private_dir(&event_dir)?;
    let target = event_dir.join(&filename);
    if event_name == "PreToolUse" && target.exists() {
        return Ok(());
    }
    let prior = read_bytes(&target, MAX_EVENT).ok().flatten()
        .and_then(|bytes| serde_json::from_slice::<ScopedEvent>(&bytes).ok())
        .filter(|entry| entry.common == scope.common && entry.event.provider == provider
            && entry.event.session_id == session && entry.event.tool_use_id == call_id
            && entry.event.worktree_path == worktree_path);
    if event_name == "PostToolUse" && prior.as_ref().is_some_and(|entry| matches!(entry.event.status, Status::Reported | Status::Observed)) {
        return Ok(());
    }
    let mut paths = explicitly_named_paths(provider, tool, &payload["tool_input"], &scope.root, &cwd);
    let shell = provider == Provider::Codex && tool == "Bash";
    let mut before = None;
    let mut observed = false;
    if shell && event_name == "PreToolUse" {
        before = dirty_snapshot(&scope.root).await;
    } else if shell && event_name == "PostToolUse" {
        if let (Some(previous), Some(after)) = (prior.as_ref().and_then(|p| p.before.as_ref()), dirty_snapshot(&scope.root).await) {
            paths = observed_paths(previous, &after);
            observed = !paths.is_empty();
        }
    } else if !shell && event_name == "PostToolUse" && paths.is_empty() {
        // A terminal event may omit the original arguments. Use only the paired,
        // already validated file names, never shell command text.
        if let Some(previous) = &prior {
            paths = previous.event.paths.clone();
        }
    }
    let status = match event_name {
        "SessionEnd" => Status::Ended,
        "PreToolUse" if !paths.is_empty() => Status::Pending,
        "PostToolUse" if observed => Status::Observed,
        "PostToolUse" if !paths.is_empty() && payload["tool_response"]["isError"] != true => {
            Status::Reported
        }
        // Claude's auto-mode classifier denial resolves this particular tool
        // use without applying it. Do not request a retry or record its reason.
        "PermissionDenied" if provider == Provider::Claude => Status::Uncertain,
        "PreToolUse" | "PostToolUse" | "PostToolUseFailure" => Status::Uncertain,
        _ => return Ok(()),
    };
    // Never serialize the original input. Only the allowlisted, validated
    // metadata below belongs in app data.
    let now = clock_ms();
    let mut event = ScopedEvent {
        common: scope.common,
        registered_anchors: anchors,
        event: Event {
            provider,
            session_id: session.to_owned(),
            tool_use_id: call_id.to_owned(),
            worktree_path: worktree_path.to_owned(),
            paths,
            status,
            timestamp: now,
        },
        before,
    };
    let mut bytes = encode(&event)?;
    if bytes.len() > MAX_EVENT && event.before.is_some() {
        event.before = None;
        bytes = encode(&event)?;
    }
    if bytes.len() > MAX_EVENT {
        return Ok(());
    }
    // Re-check immediately before writing; disabling a scope during Git lookup
    // must not keep adding events under an earlier capture of the preference.
    let current = preferences(data)?;
    let registered = registered_roots(store, &current);
    if !current.installed.contains_key(&provider)
        || !scope_matches(&current, &registered, &event.common, &event.registered_anchors)
    {
        return Ok(());
    }
    // A late duplicate of PreToolUse must not roll back an already reported edit.
    if event_name == "PreToolUse" && target.exists() {
        return Ok(());
    }
    let list = entries(data, now)?;
    for (_, stale) in list.into_iter().filter(|(_, p)| p != &target).skip(MAX_ENTRIES - 1) {
        let _ = fs::remove_file(stale);
    }
    write_private(&target, &bytes)
}

fn scope_roots(prefs: &Preferences) -> Vec<String> {
    prefs.scopes.iter().map(|s| s.root.to_string_lossy().into_owned()).collect()
}

#[tauri::command]
pub(crate) async fn agent_progress_settings() -> AppResult<SettingsView> {
    if crate::app_identity::REFACTOR_PREVIEW {
        let providers = [Provider::Codex, Provider::Claude].into_iter().map(|provider| ProviderInfo { provider, config_path: String::new(), installed: false, last_event_at: None, supported: false, changes: Vec::new() }).collect();
        return Ok(SettingsView { auto_track_registered: false, scope_roots: Vec::new(), providers });
    }
    let data = data_root()?;
    let prefs = preferences(&data)?;
    let providers = [Provider::Codex, Provider::Claude].into_iter().map(|provider| {
        provider_info(&data, provider, &prefs, config_path(provider, &prefs, None)?, false)
    }).collect::<AppResult<Vec<_>>>()?;
    Ok(SettingsView { auto_track_registered: prefs.auto_track_registered, scope_roots: scope_roots(&prefs), providers })
}

#[tauri::command]
pub(crate) async fn agent_progress_configure(
    provider: Provider,
    action: ConfigureAction,
    config_root: Option<String>,
) -> AppResult<ProviderInfo> {
    crate::app_identity::require_external_registration()?;
    configure(
        &data_root()?,
        provider,
        action,
        config_root.as_deref(),
        &hook_executable()?,
    )
}

fn hook_executable() -> AppResult<PathBuf> {
    // current_exe() inside an AppImage points into a temporary mount that
    // disappears with the UI process; the AppImage itself can run the subcommand
    // later, including when no GitEverything windows are open.
    #[cfg(target_os = "linux")]
    if let Some(image) = std::env::var_os("APPIMAGE")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute() && path.is_file())
    {
        return Ok(image);
    }
    Ok(std::env::current_exe()?)
}

#[tauri::command]
pub(crate) async fn agent_progress_set_scope(repo_path: String, enabled: bool) -> AppResult<ScopeView> {
    let selected = worktree(Path::new(&repo_path), true).await;
    let _writer = CONFIG_WRITER.lock().map_err(|_| invalid("Agent progress configuration is busy."))?;
    let data = data_root()?;
    let mut prefs = preferences(&data)?;
    if enabled {
        let selected = selected?;
        if !prefs.scopes.iter().any(|s| s.common == selected.common) {
            if prefs.scopes.len() >= MAX_REPOS {
                return Err(invalid("Too many repositories are enabled for agent progress."));
            }
            prefs.scopes.push(Scope { root: selected.root, common: selected.common });
        }
    } else {
        let requested = Path::new(&repo_path);
        // A deleted checkout can still be removed from the allowlist.
        let canonical = dunce::canonicalize(requested).ok();
        prefs.scopes.retain(|s| s.root != requested && canonical.as_ref() != Some(&s.root)
            && !selected.as_ref().is_ok_and(|selected| s.common == selected.common));
    }
    save_preferences(&data, &prefs)?;
    Ok(ScopeView { scope_roots: scope_roots(&prefs) })
}

fn set_auto_tracking(data: &Path, enabled: bool) -> AppResult<()> {
    let _writer = CONFIG_WRITER.lock().map_err(|_| invalid("Agent progress configuration is busy."))?;
    let mut prefs = preferences(data)?;
    prefs.auto_track_registered = enabled;
    save_preferences(data, &prefs)
}

#[tauri::command]
pub(crate) async fn agent_progress_set_auto_tracking(enabled: bool) -> AppResult<()> {
    set_auto_tracking(&data_root()?, enabled)
}

fn active_scoped_events(data: &Path, prefs: &Preferences, registered: &BTreeSet<PathBuf>, now: u64) -> AppResult<Vec<ScopedEvent>> {
    if prefs.installed.is_empty() || !has_tracking_scope(prefs, registered) {
        return Ok(Vec::new());
    }
    // Intake validated the Git group and intersecting registered paths. Recheck
    // the live catalog without launching git for every active tab or tray poll.
    Ok(recent(data, now)?
        .into_iter()
        .filter(|entry| {
            entry.event.status == Status::Pending
                && !entry.event.paths.is_empty()
                && prefs.installed.contains_key(&entry.event.provider)
                && scope_matches(prefs, registered, &entry.common, &entry.registered_anchors)
        })
        .collect())
}

fn active_inbox(data: &Path, store: Option<&Path>, now: u64) -> AppResult<Vec<Event>> {
    let prefs = preferences(data)?;
    let registered = registered_roots(store, &prefs);
    Ok(active_scoped_events(data, &prefs, &registered, now)?
        .into_iter()
        .map(|entry| entry.event)
        .collect())
}

#[cfg(any(target_os = "macos", windows, test))]
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, Serialize)]
pub(crate) struct TrayWorktree {
    pub path: String,
    pub project: String,
    pub worktree: String,
    pub file_count: usize,
    pub editing: bool,
    pub timestamp: u64,
    pub common: PathBuf,
}

#[cfg(test)]
fn tray_events(data: &Path, prefs: &Preferences, registered: &BTreeSet<PathBuf>, now: u64) -> AppResult<Vec<ScopedEvent>> {
    if prefs.installed.is_empty() || !has_tracking_scope(prefs, registered) {
        return Ok(Vec::new());
    }
    Ok(recent(data, now)?.into_iter().filter(|entry| {
        let e = &entry.event;
        !e.paths.is_empty() && prefs.installed.contains_key(&e.provider)
            && scope_matches(prefs, registered, &entry.common, &entry.registered_anchors)
            && (e.status == Status::Pending || (matches!(e.status, Status::Reported | Status::Observed)
                && now.saturating_sub(e.timestamp) <= TRAY_RECENT_MS))
    }).collect())
}

#[cfg(any(target_os = "macos", windows, test))]
fn tray_rows(entries: Vec<ScopedEvent>, prefs: &Preferences, registered: &BTreeSet<PathBuf>) -> Vec<TrayWorktree> {
    struct WorktreeActivity {
        timestamp: u64,
        common: PathBuf,
        project: String,
        files: BTreeSet<String>,
        editing: bool,
    }
    fn label(path: &Path) -> String {
        path.file_name()
            .map(|name| name.to_string_lossy().chars().filter(|c| !c.is_control()).take(60).collect())
            .filter(|name: &String| !name.is_empty())
            .unwrap_or_else(|| "Repository".to_string())
    }
    let mut groups: BTreeMap<String, WorktreeActivity> = BTreeMap::new();
    for entry in entries {
        let e = entry.event;
        let path = Path::new(&e.worktree_path);
        if !path.is_absolute() {
            continue;
        }
        let project_root = if prefs.auto_track_registered {
            entry.registered_anchors.iter().find(|anchor| registered.contains(*anchor))
        } else {
            prefs.scopes.iter().find(|scope| scope.common == entry.common).map(|scope| &scope.root)
        };
        let group = groups.entry(e.worktree_path.clone()).or_insert_with(|| WorktreeActivity {
            timestamp: 0,
            common: entry.common.clone(),
            project: label(project_root.map(PathBuf::as_path).unwrap_or(path)),
            files: BTreeSet::new(),
            editing: false,
        });
        group.editing |= e.status == Status::Pending;
        group.timestamp = group.timestamp.max(e.timestamp);
        group.files.extend(e.paths);
    }
    let mut rows: Vec<_> = groups.into_iter().collect();
    rows.sort_by_key(|(_, group)| (Reverse(group.editing), Reverse(group.timestamp)));
    rows.into_iter()
        .map(|(path, group)| TrayWorktree {
            worktree: label(Path::new(&path)),
            path,
            project: group.project,
            file_count: group.files.len(),
            editing: group.editing,
            timestamp: group.timestamp,
            common: group.common,
        })
        .collect()
}

// A separate, bounded 3-day summary retains only checkout identity, timestamp,
// count and scope proof. Never extend the raw hook event/file-name retention.
#[cfg(any(target_os = "macos", windows, test))]
const TRAY_HISTORY_MS: u64 = 3 * 24 * 60 * 60 * 1000;
#[cfg(any(target_os = "macos", windows, test))]
#[derive(Clone, Deserialize, Serialize, PartialEq, Eq)]
struct TrayHistoryEntry {
    row: TrayWorktree,
    provider: Provider,
    common: PathBuf,
    anchors: Vec<PathBuf>,
}

#[cfg(any(target_os = "macos", windows, test))]
fn update_tray_history(data: &Path, prefs: &Preferences, registered: &BTreeSet<PathBuf>, now: u64, entries: Vec<ScopedEvent>) -> AppResult<Vec<TrayWorktree>> {
    let file = data.join("tray-history.json");
    let old: Vec<TrayHistoryEntry> = read_bytes(&file, MAX_CONFIG)?
        .and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
    let active = tray_rows(entries.iter().filter(|entry| entry.event.status == Status::Pending).cloned().collect(), prefs, registered);
    let mut history: Vec<_> = old.iter().filter(|entry| {
        let path = Path::new(&entry.row.path);
        entry.row.timestamp <= now && now - entry.row.timestamp <= TRAY_HISTORY_MS
            && prefs.installed.contains_key(&entry.provider)
            && scope_matches(prefs, registered, &entry.common, &entry.anchors)
            && path.is_absolute() && path.join(".git").exists()
    }).cloned().collect();
    for entry in entries.iter().filter(|entry| matches!(entry.event.status, Status::Reported | Status::Observed)) {
        let e = &entry.event;
        if let Some(mut row) = tray_rows(vec![entry.clone()], prefs, registered).pop() {
            row.editing = false;
            if let Some(existing) = history.iter_mut().find(|item| item.row.path == row.path && item.provider == e.provider) {
                if existing.row.timestamp < row.timestamp {
                    *existing = TrayHistoryEntry { row, provider: e.provider, common: entry.common.clone(), anchors: entry.registered_anchors.clone() };
                }
            } else {
                history.push(TrayHistoryEntry { row, provider: e.provider, common: entry.common.clone(), anchors: entry.registered_anchors.clone() });
            }
        }
    }
    history.sort_by_key(|item| Reverse(item.row.timestamp));
    history.truncate(MAX_REGISTERED_REPOS);
    if history != old {
        private_dir(data)?;
        write_private(&file, &encode(&history)?)?;
    }
    let mut rows = active;
    for item in history {
        if !rows.iter().any(|row| row.path == item.row.path) {
            rows.push(item.row);
        }
    }
    Ok(rows)
}

#[cfg(any(target_os = "macos", windows))]
pub(crate) fn active_tray_worktrees() -> AppResult<Vec<TrayWorktree>> {
    let data = data_root()?;
    let prefs = preferences(&data)?;
    let store = repository_store_path();
    let hidden = store.as_deref()
        .and_then(|path| read_bytes(path, MAX_CONFIG).ok().flatten())
        .and_then(|bytes| serde_json::from_slice::<RepositoryStore>(&bytes).ok())
        .is_some_and(|doc| doc.settings.hide_ai);
    let registered = registered_roots(store.as_deref(), &prefs);
    if prefs.installed.is_empty() || !has_tracking_scope(&prefs, &registered) {
        let _ = fs::remove_file(data.join("tray-history.json"));
        return Ok(Vec::new());
    }
    if hidden {
        return Ok(Vec::new());
    }
    let now = clock_ms();
    let entries = recent_with_window(&data, now, REPOSITORY_ACTIVITY_MS)?
        .into_iter().filter(|entry| {
            let e = &entry.event;
            !e.paths.is_empty() && prefs.installed.contains_key(&e.provider)
                && scope_matches(&prefs, &registered, &entry.common, &entry.registered_anchors)
                && matches!(e.status, Status::Pending | Status::Reported | Status::Observed)
        }).collect();
    update_tray_history(&data, &prefs, &registered, now, entries)
}

#[cfg(any(target_os = "macos", windows))]
pub(crate) async fn verify_tray_checkout(row: &TrayWorktree) -> bool {
    let Ok(data) = data_root() else { return false; };
    let Ok(prefs) = preferences(&data) else { return false; };
    if prefs.installed.is_empty() { return false; }
    let store = repository_store_path();
    let registered = registered_roots(store.as_deref(), &prefs);
    let Ok(selected) = worktree(Path::new(&row.path), true).await else { return false; };
    selected.root == Path::new(&row.path) && selected.common == row.common
        && scope_matches(&prefs, &registered, &selected.common, &verified_anchors(&selected, &registered).await)
}

#[tauri::command]
pub(crate) async fn agent_progress_active() -> AppResult<Vec<Event>> {
    active_inbox(&data_root()?, repository_store_path().as_deref(), clock_ms())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RepositoryActivity {
    repo_path: String,
    timestamp: u64,
    editing: bool,
}

fn repository_activity(data: &Path, store: Option<&Path>, now: u64) -> AppResult<Vec<RepositoryActivity>> {
    let prefs = preferences(data)?;
    let registered = registered_roots(store, &prefs);
    if prefs.installed.is_empty() || !has_tracking_scope(&prefs, &registered) {
        return Ok(Vec::new());
    }
    let mut repos: BTreeMap<PathBuf, (u64, bool)> = BTreeMap::new();
    for entry in recent_with_window(data, now, REPOSITORY_ACTIVITY_MS)? {
        let event = entry.event;
        if event.paths.is_empty()
            || !matches!(event.status, Status::Pending | Status::Reported | Status::Observed)
            || !prefs.installed.contains_key(&event.provider)
            || !scope_matches(&prefs, &registered, &entry.common, &entry.registered_anchors)
        {
            continue;
        }
        let mut attribute = |root: &Path| {
            let item = repos.entry(root.to_path_buf()).or_default();
            item.0 = item.0.max(event.timestamp);
            item.1 |= event.status == Status::Pending;
        };
        if prefs.auto_track_registered {
            for anchor in entry.registered_anchors.iter().filter(|path| registered.contains(*path)) {
                attribute(anchor);
            }
        } else {
            for scope in prefs.scopes.iter().filter(|scope| scope.common == entry.common) {
                attribute(&scope.root);
            }
        }
    }
    let mut result: Vec<_> = repos
        .into_iter()
        .filter_map(|(root, (timestamp, editing))| {
            Some(RepositoryActivity {
                repo_path: root.into_os_string().into_string().ok()?,
                timestamp,
                editing,
            })
        })
        .collect();
    result.sort_unstable_by_key(|item| Reverse(item.timestamp));
    Ok(result)
}

#[tauri::command]
pub(crate) async fn agent_progress_recent_repositories() -> AppResult<Vec<RepositoryActivity>> {
    repository_activity(&data_root()?, repository_store_path().as_deref(), clock_ms())
}

async fn checkout_activity(data: &Path, store: Option<&Path>, repo_path: &Path) -> AppResult<ReadView> {
    let prefs = preferences(data)?;
    let registered = registered_roots(store, &prefs);
    if !has_tracking_scope(&prefs, &registered) {
        return Ok(ReadView { scope_enabled: false, events: Vec::new() });
    }
    let selected = worktree(repo_path, prefs.auto_track_registered).await?;
    let anchors = verified_anchors(&selected, &registered).await;
    let scope_enabled = scope_matches(&prefs, &registered, &selected.common, &anchors);
    let events = if scope_enabled {
        recent(data, clock_ms())?.into_iter()
            .filter(|entry| entry.common == selected.common && prefs.installed.contains_key(&entry.event.provider))
            .map(|entry| entry.event)
            .collect()
    } else {
        Vec::new()
    };
    Ok(ReadView { scope_enabled, events })
}

#[tauri::command]
pub(crate) async fn agent_progress_read(repo_path: String) -> AppResult<ReadView> {
    checkout_activity(&data_root()?, repository_store_path().as_deref(), Path::new(&repo_path)).await
}

fn codex_session_url(session: &str) -> AppResult<String> {
    let id = uuid::Uuid::parse_str(session).map_err(|_| invalid("Invalid Codex session ID."))?;
    if id.hyphenated().to_string() != session {
        return Err(invalid("Invalid Codex session ID."));
    }
    Ok(format!("codex://threads/{id}"))
}

async fn scoped_codex_session(data: &Path, store: Option<&Path>, repo: &Path, session: &str) -> AppResult<String> {
    let url = codex_session_url(session)?;
    let root = dunce::canonicalize(repo)?;
    let view = checkout_activity(data, store, &root).await?;
    if !view.scope_enabled || !view.events.iter().any(|event| {
        event.provider == Provider::Codex && event.session_id == session
            && Path::new(&event.worktree_path) == root.as_path()
    }) {
        return Err(invalid("This Codex session is not recorded for the selected worktree."));
    }
    Ok(url)
}

#[tauri::command]
pub(crate) async fn agent_progress_open_codex_session(repo_path: String, session_id: String) -> AppResult<()> {
    let url = scoped_codex_session(&data_root()?, repository_store_path().as_deref(), Path::new(&repo_path), &session_id).await?;
    tauri_plugin_opener::open_url(url, None::<&str>)
        .map_err(|_| invalid("Could not open Codex. Make sure the Codex app is installed."))
}

pub fn run_agent_progress_hook(provider: Option<&str>, marker: Option<&str>) {
    let provider = match (provider, marker) {
        (Some("codex"), Some(HOOK_ARG)) => Provider::Codex,
        (Some("claude"), Some(HOOK_ARG)) => Provider::Claude,
        _ => return,
    };
    let Ok(data) = data_root() else { return };
    let mut bytes = Vec::new();
    // Fail open and emit nothing to either agent, even when the inbox is not
    // accessible or the provider replaces its event schema.
    if io::stdin().take(MAX_INPUT as u64 + 1).read_to_end(&mut bytes).is_err() || bytes.len() > MAX_INPUT {
        return;
    }
    tauri::async_runtime::block_on(async {
        let _ = tokio::time::timeout(Duration::from_secs(2), receive(&data, repository_store_path().as_deref(), provider, &bytes)).await;
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn external_harness_git_output_bounded_before_allocation(){
        let exact=std::io::Cursor::new(vec![b'x';8]);
        assert_eq!(read_bounded_git_output(exact,8).await.unwrap(),vec![b'x';8]);
        let oversized=std::io::Cursor::new(vec![b'x';1024]);
        assert!(read_bounded_git_output(oversized,8).await.is_err());
    }

    #[test]
    fn external_harness_snapshot_correlates_only_same_checkout_metadata(){
        use std::{collections::BTreeMap,path::PathBuf};
        let dirty=|size|DirtyFile{status:" M".into(),size:Some(size),modified_ns:Some(100)};
        let before=ExternalHarnessSnapshot{root:PathBuf::from("/synthetic/repo"),common:PathBuf::from("/synthetic/common"),
            dirty:BTreeMap::from([("same.txt".into(),dirty(1)),("changed.txt".into(),dirty(1)),("reverted.txt".into(),dirty(1))])};
        let snapshot=|root:&str,common:&str|ExternalHarnessSnapshot{root:PathBuf::from(root),common:PathBuf::from(common),
            dirty:BTreeMap::from([("same.txt".into(),dirty(1)),("changed.txt".into(),dirty(2)),("new.txt".into(),dirty(3))])};
        assert_eq!(snapshot("/synthetic/repo","/synthetic/common").changed_since(&before),Some(vec!["changed.txt".to_owned(),"new.txt".to_owned()]));
        assert!(snapshot("/synthetic/peer","/synthetic/common").changed_since(&before).is_none());
        assert!(snapshot("/synthetic/repo","/synthetic/foreign").changed_since(&before).is_none());
        assert_eq!(before.changed_since(&before),Some(Vec::<String>::new()));
    }


    #[test]
    fn tray_groups_distinct_files_by_exact_worktree_and_sorts_newest_first() {
        let temp = tempfile::tempdir().unwrap();
        let main = temp.path().join("project");
        let common = main.join(".git");
        let older = temp.path().join("older-worktree");
        let newer = temp.path().join("newer-worktree");
        let event = |provider, root: &Path, paths: &[&str], timestamp| ScopedEvent {
            common: common.clone(),
            registered_anchors: vec![main.clone()],
            event: Event {
                provider,
                session_id: "test".into(),
                tool_use_id: format!("id-{timestamp}"),
                worktree_path: root.to_str().unwrap().into(),
                paths: paths.iter().map(|path| (*path).into()).collect(),
                status: Status::Pending,
                timestamp,
            },
            before: None,
        };
        let prefs = Preferences { auto_track_registered: true, ..Preferences::default() };
        let registered = BTreeSet::from([main.clone()]);
        let rows = tray_rows(vec![
            event(Provider::Codex, &older, &["src/lib.rs"], 1),
            event(Provider::Codex, &newer, &["src/lib.rs", "src/main.rs"], 2),
            event(Provider::Claude, &newer, &["src/main.rs"], 3),
        ], &prefs, &registered);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].path, newer.to_str().unwrap());
        assert_eq!(rows[0].project, "project");
        assert_eq!(rows[0].worktree, "newer-worktree");
        assert_eq!(rows[0].file_count, 2);
        assert_eq!(rows[1].path, older.to_str().unwrap());
        assert_eq!(rows[1].file_count, 1);
        assert!(tray_rows(Vec::new(), &prefs, &registered).is_empty());
    }

    #[test]
    fn tray_summary_retains_only_bounded_verified_metadata_and_prunes_scope() {
        let temp = tempfile::tempdir().unwrap();
        let data = temp.path().join("private");
        private_dir(&data).unwrap();
        let main = temp.path().join("project");
        let common = main.join(".git");
        fs::create_dir_all(&common).unwrap();
        let mut prefs = Preferences::default();
        prefs.installed.insert(Provider::Codex, Installed { config_path: "hooks.json".into(), command: "test".into() });
        prefs.scopes.push(Scope { root: main.clone(), common: common.clone() });
        let now = TRAY_HISTORY_MS;
        let event = ScopedEvent {
            common: common.clone(),
            registered_anchors: vec![],
            event: Event {
                provider: Provider::Codex, session_id: "private-session".into(),
                tool_use_id: "private-tool".into(), worktree_path: main.to_str().unwrap().into(),
                paths: vec!["private-filename".into()], status: Status::Observed, timestamp: now,
            },
            before: None,
        };
        let registered = BTreeSet::new();
        let first = update_tray_history(&data, &prefs, &registered, now, vec![event]).unwrap();
        assert_eq!(first.len(), 1);
        assert!(!first[0].editing);
        assert_eq!(first[0].file_count, 1);
        let persisted = fs::read_to_string(data.join("tray-history.json")).unwrap();
        assert!(!persisted.contains("private-filename"));
        assert!(!persisted.contains("private-session"));
        let later = update_tray_history(&data, &prefs, &registered, now + 5 * 3_600_000, vec![]).unwrap();
        assert_eq!(later.len(), 1);
        assert!(update_tray_history(&data, &prefs, &registered, now + TRAY_HISTORY_MS + 1, vec![]).unwrap().is_empty());
        prefs.scopes.clear();
        assert!(update_tray_history(&data, &prefs, &registered, now, vec![]).unwrap().is_empty());
    }

    #[test]
    fn installation_keeps_other_entries_and_removal_is_selective() {
        let command = "/example/cli agent-progress codex giteverything-agent-progress-v1";
        let mut doc = json!({
            "userData": {"theme": "dark"},
            "hooks": {
                "PreToolUse": [
                    {"matcher": "Read", "hooks": [{"type": "command", "command": "user-hook"}]},
                    {"matcher": "Bash", "hooks": []}
                ],
                "Stop": [{"hooks": [{"type": "command", "command": "own-stop"}]}]
            }
        });
        let original = doc.clone();
        configured(&mut doc, Provider::Codex, command, None, true).unwrap();
        assert!(is_installed(&doc, Provider::Codex, command));
        let once = doc.clone();
        configured(&mut doc, Provider::Codex, command, None, true).unwrap();
        assert_eq!(doc, once);
        // The next update replaces unequal old app commands without touching
        // another tool's unrelated handler.
        let next = "new-agent-progress";
        configured(&mut doc, Provider::Codex, next, Some(command), true).unwrap();
        assert!(!is_installed(&doc, Provider::Codex, command));
        assert!(is_installed(&doc, Provider::Codex, next));
        configured(&mut doc, Provider::Codex, next, None, false).unwrap();
        assert_eq!(doc, original);
    }

    #[cfg(windows)]
    #[test]
    fn windows_launcher_encodes_path_and_keeps_hook_input_on_stdin() {
        use base64::Engine as _;
        let path = Path::new(r"C:\Program Files\Judd's & Tools\GitEverything.exe");
        let command = launcher_command(path, Provider::Codex).unwrap();
        let encoded = command.strip_prefix("powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ").unwrap();
        let bytes = base64::engine::general_purpose::STANDARD.decode(encoded).unwrap();
        let code: Vec<_> = bytes.as_chunks::<2>().0.iter().copied().map(u16::from_le_bytes).collect();
        let script = String::from_utf16(&code).unwrap();
        assert!(script.contains(r"$info.FileName='C:\Program Files\Judd''s & Tools\GitEverything.exe';"));
        assert!(script.contains(&format!("$info.Arguments='agent-progress codex {HOOK_ARG}';")));
        assert!(script.contains("[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream)"));
        assert!(automatic_hook_setup(Provider::Codex));
        assert!(!automatic_hook_setup(Provider::Claude));
    }

    #[test]
    fn hook_json_accepts_at_most_one_utf8_preamble() {
        let raw = br#"{"tool_name":"apply_patch"}"#;
        let bom = b"\xef\xbb\xbf";
        assert_eq!(hook_json_bytes(raw), raw);
        assert_eq!(parse(hook_json_bytes(&[bom.as_slice(), raw].concat())).unwrap()["tool_name"], "apply_patch");
        assert!(parse(hook_json_bytes(&[bom.as_slice(), bom.as_slice(), raw].concat())).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn windows_launcher_relays_exact_hook_input_to_a_child_process() {
        use std::fs::OpenOptions;
        use std::io::{Read as _, Write as _};
        use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
        use std::process::{Command, Stdio};
        use std::time::{Duration, Instant};

        let sandbox = tempfile::tempdir().unwrap();
        let dir = sandbox.path().join("Judd's & tools");
        std::fs::create_dir(&dir).unwrap();
        let source = dir.join("relay.rs");
        let executable = dir.join("Hook receiver.exe");
        std::fs::write(
            &source,
            r#"
use std::io::Read;
fn main() -> std::io::Result<()> {
    let parent = std::env::current_exe()?.with_file_name("received.bin");
    let mut received = Vec::new();
    std::io::stdin().read_to_end(&mut received)?;
    std::fs::write(&parent, received)?;
    let args: Vec<_> = std::env::args().skip(1).collect();
    std::fs::write(parent.with_extension("args"), args.join("\n"))
}
"#,
        )
        .unwrap();
        let compiler = std::env::var_os("RUSTC").unwrap_or_else(|| "rustc".into());
        let build = Command::new(compiler)
            .arg(&source)
            .arg("-o")
            .arg(&executable)
            .output()
            .unwrap();
        assert!(
            build.status.success(),
            "fixture compile failed: {}",
            String::from_utf8_lossy(&build.stderr)
        );

        let command = launcher_command(&executable, Provider::Codex).unwrap();
        let mut args = command.split_ascii_whitespace();
        assert_eq!(args.next(), Some("powershell.exe"));
        // The real same-host preflight uses ordinary private files for
        // diagnostics, not the inherited nextest capture pipes. Keep the
        // actual stdin pipe and exact production launcher command unchanged.
        let stdout_path = dir.join("relay.stdout");
        let stderr_path = dir.join("relay.stderr");
        let new_output = |path: &Path| {
            OpenOptions::new().write(true).create_new(true)
                .share_mode(1) // FILE_SHARE_READ; no other writer or delete.
                .open(path).expect("exclusive private relay diagnostic")
        };
        let mut launcher = Command::new("powershell.exe")
            .args(args)
            .stdin(Stdio::piped())
            .stdout(Stdio::from(new_output(&stdout_path)))
            .stderr(Stdio::from(new_output(&stderr_path)))
            .spawn()
            .unwrap();
        let event = "{\"tool_name\":\"apply_patch\",\"path\":\"测试.rs\"}\r\n".as_bytes();
        let mut input = launcher.stdin.take().expect("actual launcher stdin pipe");
        let sent = input.write_all(event);
        drop(input); // Explicitly close the same real anonymous pipe (EOF).
        // Hosted Windows relay diagnostics measured >30s in process startup,
        // with exact payload and EOF afterward. Keep a bounded test-only wait.
        let deadline = Instant::now() + Duration::from_secs(60);
        let status = if sent.is_ok() {
            loop {
                if let Some(status) = launcher.try_wait().expect("poll exact launcher") {
                    break Some(status);
                }
                if Instant::now() >= deadline { break None; }
                std::thread::sleep(Duration::from_millis(25));
            }
        } else { None };
        let reaped = if status.is_none() {
            // Only the exact Child we own; cleanup never changes failure
            // into success. The extra bound is solely for failed cleanup.
            let _ = launcher.kill();
            let cleanup = Instant::now() + Duration::from_secs(5);
            loop {
                if launcher.try_wait().ok().flatten().is_some() { break true; }
                if Instant::now() >= cleanup { break false; }
                std::thread::sleep(Duration::from_millis(25));
            }
        } else { true };
        let diagnostic = |path: &Path| -> std::io::Result<usize> {
            // Fail if any inherited output handle is still open. Read only
            // bounded diagnostics; never print their contents into CI logs.
            let mut file = OpenOptions::new().read(true).share_mode(0).open(path)?;
            let meta = file.metadata()?;
            if !meta.is_file() || meta.file_attributes() & 0x400 != 0 || meta.len() > 65_536 {
                return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "relay diagnostic file bound"));
            }
            let mut bytes = Vec::new();
            (&mut file).take(65_537).read_to_end(&mut bytes)?;
            if bytes.len() as u64 != meta.len() || file.metadata()?.len() != meta.len() {
                return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "relay diagnostic file changed"));
            }
            Ok(bytes.len())
        };
        let stdout_len = diagnostic(&stdout_path).map_err(|error| error.kind());
        let stderr_len = diagnostic(&stderr_path).map_err(|error| error.kind());
        // Every reaped=true path has already observed Some(exit status)
        // from this exact Child::try_wait. Only then call wait for the
        // cached terminal observation; never block on an unreaped child.
        assert!(reaped, "the exact launcher cleanup timed out; diagnostics bytes={stdout_len:?}/{stderr_len:?}");
        let cached_exit = launcher.wait().expect("read already observed launcher exit");
        assert!(sent.is_ok(), "the exact hook input could not be sent; direct reaped={reaped}; diagnostics bytes={stdout_len:?}/{stderr_len:?}");
        let status = status.unwrap_or_else(|| panic!(
            "the hook relay did not close its child's input; direct reaped={reaped}; diagnostics bytes={stdout_len:?}/{stderr_len:?}; receiver files present={}/{}",
            dir.join("received.bin").is_file(), dir.join("received.args").is_file()
        ));
        assert_eq!(status, cached_exit, "the exact launcher terminal observation changed");
        assert!(status.success(), "the PowerShell launcher failed; diagnostics bytes={stdout_len:?}/{stderr_len:?}");
        assert!(reaped && stdout_len.is_ok() && stderr_len.is_ok(), "relay output writer still held or diagnostics unavailable");
        let received = std::fs::read(dir.join("received.bin")).unwrap();
        assert_eq!(hook_json_bytes(&received), event);
        assert_eq!(
            parse(hook_json_bytes(&received)).unwrap()["path"],
            "测试.rs"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("received.args")).unwrap(),
            format!("agent-progress\ncodex\n{HOOK_ARG}"),
        );
    }

    #[cfg(unix)]
    #[test]
    fn launcher_path_remains_one_literal_shell_argument() {
        let path = Path::new("/Applications/Judd's folder; not a second command");
        let command = launcher_command(path, Provider::Codex).unwrap();
        let output = std::process::Command::new("/bin/sh")
            .args(["-c", &format!("printf '%s\\n' {command}")])
            .output()
            .unwrap();
        assert!(output.status.success());
        let result = String::from_utf8(output.stdout).unwrap();
        assert_eq!(
            result.lines().collect::<Vec<_>>(),
            vec![
                path.to_str().unwrap(),
                "agent-progress",
                "codex",
                HOOK_ARG,
            ],
        );
    }

    #[cfg(unix)]
    #[test]
    fn path_checks_allow_new_files_but_not_traversal_or_symlink_escapes() {
        use std::os::unix::fs::symlink;
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        let root = dunce::canonicalize(root.path()).unwrap();
        let nested = root.join("src");
        fs::create_dir(&nested).unwrap();
        symlink(outside.path(), root.join("escape")).unwrap();
        assert_eq!(
            scoped_path(&root, &nested, "new/file.rs").as_deref(),
            Some("src/new/file.rs")
        );
        assert!(scoped_path(&root, &nested, "../test.txt").is_none());
        assert!(scoped_path(&root, &root, ".git/config").is_none());
        assert!(scoped_path(&root, &root, "escape/private.txt").is_none());
        assert!(scoped_path(&root, &root, outside.path().to_str().unwrap()).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn private_hook_config_refuses_symlink_and_preserves_invalid_json() {
        use std::os::unix::fs::symlink;
        let sandbox = tempfile::tempdir().unwrap();
        let config = sandbox.path().join("configuration");
        fs::create_dir(&config).unwrap();
        let file = config.join("hooks.json");
        let data = sandbox.path().join("app");
        let target = sandbox.path().join("untouched.json");
        fs::write(&target, "{}").unwrap();
        symlink(&target, &file).unwrap();
        let invoke = || configure(
            &data,
            Provider::Codex,
            ConfigureAction::Install,
            config.to_str(),
            Path::new("/fixture/bin"),
        );
        assert!(invoke().is_err());
        assert_eq!(fs::read_to_string(&target).unwrap(), "{}");
        fs::remove_file(&file).unwrap();
        fs::write(&file, "{not a JSON object").unwrap();
        assert!(invoke().is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), "{not a JSON object");
    }

    async fn sandbox_git(path: &Path, args: &[&str]) {
        let output = tokio::process::Command::new(
            crate::git::runner::git_bin().await.unwrap(),
        )
        .current_dir(path)
        .args(args)
        .output()
        .await
        .unwrap();
        assert!(output.status.success(), "{}", String::from_utf8_lossy(&output.stderr));
    }

    #[tokio::test]
    async fn codex_quick_edits_and_shell_changes_reach_tray_and_exact_session() {
        let sandbox = tempfile::tempdir().unwrap();
        let main = sandbox.path().join("main");
        let linked = sandbox.path().join("linked");
        let data = sandbox.path().join("data");
        fs::create_dir(&main).unwrap();
        sandbox_git(&main, &["init"]).await;
        sandbox_git(&main, &["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", "commit", "-m", "base", "--allow-empty"]).await;
        sandbox_git(&main, &["worktree", "add", "-b", "linked", linked.to_str().unwrap()]).await;
        let root = worktree(&main, true).await.unwrap();
        let mut prefs = Preferences::default();
        prefs.scopes.push(Scope { root: root.root, common: root.common });
        prefs.installed.insert(Provider::Codex, Installed { config_path: sandbox.path().join("hooks.json"), command: "test".into() });
        save_preferences(&data, &prefs).unwrap();
        let session = "01234567-89ab-cdef-0123-456789abcdef";
        let registered = BTreeSet::new();
        let payload = |event: &str, tool: &str, call: &str, command: &str| {
            serde_json::to_vec(&json!({"cwd": linked, "session_id": session, "tool_use_id": call,
                "hook_event_name": event, "tool_name": tool,
                "tool_input": {"command": command}, "tool_response": {"ok": true}})).unwrap()
        };
        fs::write(linked.join("old.txt"), "old dirty file").unwrap();
        receive(&data, None, Provider::Codex, &payload("PreToolUse", "Bash", "read", "cat old.txt")).await.unwrap();
        receive(&data, None, Provider::Codex, &payload("PostToolUse", "Bash", "read", "cat old.txt")).await.unwrap();
        assert!(tray_events(&data, &prefs, &registered, clock_ms()).unwrap().is_empty());
        receive(&data, None, Provider::Codex, &payload("PreToolUse", "Bash", "write", "fixture-do-not-store")).await.unwrap();
        fs::write(linked.join("new.txt"), "new").unwrap();
        fs::write(linked.join("old.txt"), "new and longer").unwrap();
        receive(&data, None, Provider::Codex, &payload("PostToolUse", "Bash", "write", "fixture-do-not-store")).await.unwrap();
        // A duplicate terminal hook must not erase the previously observed paths.
        receive(&data, None, Provider::Codex, &payload("PostToolUse", "Bash", "write", "fixture-do-not-store")).await.unwrap();
        let now = clock_ms();
        let events = checkout_activity(&data, None, &linked).await.unwrap().events;
        let observed = events.iter().find(|e| e.tool_use_id == "write").unwrap();
        assert!(observed.status == Status::Observed);
        assert_eq!(observed.paths, ["new.txt", "old.txt"]);
        assert!(active_inbox(&data, None, now).unwrap().is_empty());
        let rows = tray_rows(tray_events(&data, &prefs, &registered, now).unwrap(), &prefs, &registered);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].file_count, 2);
        assert!(!rows[0].editing);
        assert_eq!(Path::new(&rows[0].path), dunce::canonicalize(&linked).unwrap());
        assert!(tray_events(&data, &prefs, &registered, now + TRAY_RECENT_MS + 1).unwrap().is_empty());
        assert!(scoped_codex_session(&data, None, &linked, session).await.unwrap().ends_with(session));
        assert!(scoped_codex_session(&data, None, &main, session).await.is_err());
        assert!(codex_session_url("new?prompt=oops").is_err());
        assert!(!String::from_utf8(encode(&recent(&data, now).unwrap()).unwrap()).unwrap().contains("fixture-do-not-store"));
        // A successful patch can finish between two tray polls.
        let patch = "*** Begin Patch\n*** Add File: patch.txt\n+fixture-do-not-store\n*** End Patch";
        receive(&data, None, Provider::Codex, &payload("PreToolUse", "apply_patch", "quick", patch)).await.unwrap();
        fs::write(linked.join("patch.txt"), "patch").unwrap();
        receive(&data, None, Provider::Codex, &payload("PostToolUse", "apply_patch", "quick", "")).await.unwrap();
        let now = clock_ms();
        let recent = tray_events(&data, &prefs, &registered, now).unwrap();
        assert!(recent.iter().any(|e| e.event.tool_use_id == "quick" && e.event.status == Status::Reported && e.event.paths == ["patch.txt"]));
        assert!(active_inbox(&data, None, now).unwrap().is_empty());
        assert!(tray_events(&data, &prefs, &registered, now + TRAY_RECENT_MS + 1).unwrap().is_empty());
    }

    #[tokio::test]
    async fn receives_only_metadata_for_real_enabled_worktrees() {
        let sandbox = tempfile::tempdir().unwrap();
        let main = sandbox.path().join("main");
        let linked = sandbox.path().join("linked");
        let outside = sandbox.path().join("other/main");
        let data = sandbox.path().join("app");
        fs::create_dir(&main).unwrap();
        fs::create_dir_all(&outside).unwrap();
        sandbox_git(&main, &["init"]).await;
        sandbox_git(&outside, &["init"]).await;
        sandbox_git(
            &main,
            &[
                "-c",
                "user.name=Test",
                "-c",
                "user.email=test@example.com",
                "-c",
                "commit.gpgsign=false",
                "commit",
                "-m",
                "base",
                "--allow-empty",
            ],
        )
        .await;
        sandbox_git(
            &main,
            &["worktree", "add", "-b", "edit-branch", linked.to_str().unwrap()],
        )
        .await;
        let root = worktree(&main, true).await.unwrap();
        let linked_git = worktree(&linked, true).await.unwrap();
        assert_eq!(root.common, linked_git.common);
        assert_ne!(root.root, linked_git.root);
        let mut prefs = Preferences::default();
        prefs.scopes.push(Scope { root: root.root, common: root.common });
        for provider in [Provider::Codex, Provider::Claude] {
            prefs.installed.insert(provider, Installed {
                config_path: sandbox.path().join("unused.json"),
                command: "test".into(),
            });
        }
        save_preferences(&data, &prefs).unwrap();
        let claude_payload = |event: &str, cwd: &Path| {
            serde_json::to_vec(&json!({
                "cwd": cwd,
                "session_id": "session-1",
                "tool_use_id": "tool-1",
                "hook_event_name": event,
                "tool_name": "Edit",
                "tool_input": {"file_path": "src/file.rs", "new_string": "fixture-do-not-store"},
                "tool_response": {"some": "fixture-do-not-store"},
            })).unwrap()
        };
        receive(&data, None, Provider::Claude, &claude_payload("PreToolUse", &outside)).await.unwrap();
        assert!(recent(&data, clock_ms()).unwrap().is_empty());
        receive(&data, None, Provider::Claude, &claude_payload("PreToolUse", &linked)).await.unwrap();
        let entries = recent(&data, clock_ms()).unwrap();
        assert_eq!(entries.len(), 1);
        assert!(entries[0].event.status == Status::Pending);
        assert_eq!(entries[0].event.paths, vec!["src/file.rs"]);
        assert_eq!(Path::new(&entries[0].event.worktree_path), linked_git.root);
        let raw = encode(&entries[0]).unwrap();
        assert!(!String::from_utf8(raw).unwrap().contains("fixture-do-not-store"));
        assert!(recent(&data, clock_ms() + PENDING_MS + 1).unwrap()[0].event.status == Status::Uncertain);
        receive(&data, None, Provider::Claude, &claude_payload("PostToolUseFailure", &linked)).await.unwrap();
        assert!(recent(&data, clock_ms()).unwrap()[0].event.status == Status::Uncertain);
        receive(&data, None, Provider::Claude, &claude_payload("PostToolUse", &linked)).await.unwrap();
        receive(&data, None, Provider::Claude, &claude_payload("PreToolUse", &linked)).await.unwrap();
        let entries = recent(&data, clock_ms()).unwrap();
        assert_eq!(entries.len(), 1);
        assert!(entries[0].event.status == Status::Reported);
        let codex = serde_json::to_vec(&json!({
            "cwd": main,
            "session_id": "codex-1",
            "tool_use_id": "call-99",
            "hook_event_name": "PreToolUse",
            "tool_name": "apply_patch",
            "tool_input": {"command": "*** Begin Patch\n*** Add File: src/file.rs\n+fixture-do-not-store\n*** End Patch"}
        })).unwrap();
        receive(&data, None, Provider::Codex, &codex).await.unwrap();
        let entries = recent(&data, clock_ms()).unwrap();
        assert_eq!(entries.len(), 2);
        assert!(entries.iter().any(|e| e.event.provider == Provider::Codex &&
            e.event.paths == ["src/file.rs"] && e.event.worktree_path != entries.iter()
                .find(|e| e.event.provider == Provider::Claude).unwrap().event.worktree_path));
        let claude_edit = |event: &str, call: &str| {
            serde_json::to_vec(&json!({
                "cwd": linked,
                "session_id": "session-1",
                "tool_use_id": call,
                "hook_event_name": event,
                "tool_name": "Edit",
                "tool_input": {"file_path": "src/file.rs"},
                "reason": "fixture-denial-do-not-store",
            }))
            .unwrap()
        };
        for call in ["parallel-a", "parallel-b"] {
            receive(&data, None, Provider::Claude, &claude_edit("PreToolUse", call))
                .await
                .unwrap();
        }
        let active = active_inbox(&data, None, clock_ms()).unwrap();
        assert_eq!(active.iter().filter(|e| e.provider == Provider::Claude).count(), 2);
        receive(
            &data,
            None,
            Provider::Claude,
            &claude_edit("PermissionDenied", "parallel-a"),
        )
        .await
        .unwrap();
        let active = active_inbox(&data, None, clock_ms()).unwrap();
        let claude: Vec<_> = active.iter().filter(|e| e.provider == Provider::Claude).collect();
        assert_eq!(claude.len(), 1);
        assert_eq!(claude[0].tool_use_id, "parallel-b");
        assert_eq!(claude[0].paths, ["src/file.rs"]);
        let terminal = recent(&data, clock_ms())
            .unwrap()
            .into_iter()
            .find(|e| e.event.tool_use_id == "parallel-a")
            .unwrap();
        assert!(terminal.event.status == Status::Uncertain);
        assert!(!String::from_utf8(encode(&terminal).unwrap())
            .unwrap()
            .contains("fixture-denial-do-not-store"));

        let now = clock_ms();
        let active_repos = repository_activity(&data, None, now).unwrap();
        assert_eq!(active_repos.len(), 1);
        assert_eq!(Path::new(&active_repos[0].repo_path), prefs.scopes[0].root);
        assert!(active_repos[0].editing);
        let three_hours = now + 3 * 60 * 60 * 1000;
        assert!(recent(&data, three_hours).unwrap().is_empty());
        let retained = repository_activity(&data, None, three_hours).unwrap();
        assert_eq!(retained.len(), 1);
        assert!(!retained[0].editing);
        prefs.installed.remove(&Provider::Claude);
        save_preferences(&data, &prefs).unwrap();
        let active = active_inbox(&data, None, clock_ms()).unwrap();
        assert_eq!(active.len(), 1);
        assert!(active[0].provider == Provider::Codex);
        prefs.scopes.clear();
        save_preferences(&data, &prefs).unwrap();
        assert!(active_inbox(&data, None, clock_ms()).unwrap().is_empty());

        assert!(repository_activity(&data, None, now).unwrap().is_empty());

        // The headless receiver reads the current persisted catalog. It
        // requires neither an open window nor per-repo enablement.
        let settings_path = sandbox.path().join("settings.json");
        let write_catalog = |repos: &[&Path]| {
            let items: Vec<_> = repos.iter().map(|path| json!({ "path": path })).collect();
            write_private(&settings_path, &encode(&json!({ "settings": { "recentRepos": items } })).unwrap()).unwrap();
        };
        prefs.installed.insert(Provider::Claude, Installed {
            config_path: sandbox.path().join("unused.json"),
            command: "test".into(),
        });
        save_preferences(&data, &prefs).unwrap();
        assert!(!preferences(&data).unwrap().auto_track_registered);
        set_auto_tracking(&data, true).unwrap();
        let store = Some(settings_path.as_path());
        write_catalog(&[&main]);
        let automatic = claude_edit("PreToolUse", "automatic-edit");
        receive(&data, store, Provider::Claude, &automatic).await.unwrap();
        assert!(active_inbox(&data, store, clock_ms()).unwrap().iter().any(|event| event.tool_use_id == "automatic-edit"));
        assert!(checkout_activity(&data, store, &linked).await.unwrap().scope_enabled);
        assert!(preferences(&data).unwrap().scopes.is_empty());
        let shelf = repository_activity(&data, store, clock_ms()).unwrap();
        assert_eq!(shelf.len(), 1);
        assert_eq!(Path::new(&shelf[0].repo_path), dunce::canonicalize(&main).unwrap());
        assert!(shelf[0].editing);
        receive(&data, store, Provider::Claude, &claude_edit("PostToolUse", "automatic-edit")).await.unwrap();
        let after = clock_ms();
        let shelf = repository_activity(&data, store, after).unwrap();
        assert_eq!(shelf.len(), 1);
        assert!(!shelf[0].editing);
        receive(&data, store, Provider::Claude, &claude_payload("PreToolUse", &outside)).await.unwrap();
        assert!(!checkout_activity(&data, store, &outside).await.unwrap().scope_enabled);
        assert!(!recent(&data, clock_ms()).unwrap().iter().any(|entry| Path::new(&entry.event.worktree_path) == outside));
        write_catalog(&[&outside]);
        assert!(repository_activity(&data, store, clock_ms()).unwrap().is_empty());
        assert!(active_inbox(&data, store, clock_ms()).unwrap().is_empty());
        assert!(!checkout_activity(&data, store, &linked).await.unwrap().scope_enabled);
        receive(&data, store, Provider::Claude, &claude_payload("PreToolUse", &outside)).await.unwrap();
        assert_eq!(active_inbox(&data, store, clock_ms()).unwrap().len(), 1);
        write_private(&settings_path, b"not json").unwrap();
        assert!(active_inbox(&data, store, clock_ms()).unwrap().is_empty());
        set_auto_tracking(&data, false).unwrap();
        assert!(repository_activity(&data, store, clock_ms()).unwrap().is_empty());
        let mut manual = preferences(&data).unwrap();
        manual.scopes.push(Scope {
            root: dunce::canonicalize(&outside).unwrap(),
            common: worktree(&outside, true).await.unwrap().common,
        });
        save_preferences(&data, &manual).unwrap();
        let shelf = repository_activity(&data, store, clock_ms()).unwrap();
        assert_eq!(shelf.len(), 1);
        assert_eq!(Path::new(&shelf[0].repo_path), dunce::canonicalize(&outside).unwrap());
        assert!(checkout_activity(&data, store, &outside).await.unwrap().scope_enabled);
        assert!(!checkout_activity(&data, store, &linked).await.unwrap().scope_enabled);
        assert!(recent(&data, clock_ms() + RETENTION_MS + 1).unwrap().is_empty());
        assert!(repository_activity(&data, store, clock_ms() + REPOSITORY_ACTIVITY_MS + 1).unwrap().is_empty());
    }
}
