//! Opt-in browser handoff. The native host serves one bounded frame and has no
//! repository, shell, credential, or general command API.
use serde::{Deserialize, Serialize};
use std::{
    collections::VecDeque,
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
};

const EXTENSION_ID: &str = "ehafmphjmifdaihbdjbahajaaffebdja";
const HOST: &str = "io.github.flowforever.giteverything_browser";
const MAX_FRAME: usize = 8192;
const MAX_QUEUE: usize = 32;
const MAX_HOSTS: usize = 32;
static CONFIG_LOCK: Mutex<()> = Mutex::new(());
const INSTALL_FILES: &[(&str, &str)] = &[
    (
        "manifest.json",
        include_str!("../../browser-extension/manifest.json"),
    ),
    (
        "protocol.js",
        include_str!("../../browser-extension/protocol.js"),
    ),
    (
        "background.js",
        include_str!("../../browser-extension/background.js"),
    ),
    (
        "popup.html",
        include_str!("../../browser-extension/popup.html"),
    ),
    (
        "popup.css",
        include_str!("../../browser-extension/popup.css"),
    ),
    ("popup.js", include_str!("../../browser-extension/popup.js")),
];

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Browser {
    Chrome,
    Edge,
}
impl Browser {
    fn name(self) -> &'static str {
        match self {
            Self::Chrome => "chrome",
            Self::Edge => "edge",
        }
    }
    fn page(self) -> &'static str {
        match self {
            Self::Chrome => "chrome://extensions/",
            Self::Edge => "edge://extensions/",
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct BrowserConfig {
    chrome: bool,
    edge: bool,
    hosts: Vec<String>,
    // Missing in the original opt-in schema. Only explicit installation/update
    // migrates an existing empty legacy selection to the new default.
    #[serde(default)]
    disabled_hosts: Option<Vec<String>>,
    automatic: bool,
    background: bool,
}
impl Default for BrowserConfig {
    fn default() -> Self {
        Self {
            chrome: false,
            edge: false,
            hosts: Vec::new(),
            disabled_hosts: Some(Vec::new()),
            automatic: true,
            background: false,
        }
    }
}
impl BrowserConfig {
    fn reconcile_hosts(&mut self, known: &[String], install: bool) {
        if self.disabled_hosts.is_none() && install {
            // A legacy empty list may be the initial installation. Updating the
            // extension is explicit; nonempty legacy choices remain intact.
            // Adopt foreground opening on update from the old default.
            self.background = false;
            self.disabled_hosts = Some(if self.hosts.is_empty() {
                Vec::new()
            } else {
                known
                    .iter()
                    .filter(|host| !self.hosts.contains(host))
                    .cloned()
                    .collect()
            });
        }
        if let Some(disabled) = &self.disabled_hosts {
            self.hosts = known
                .iter()
                .filter(|host| !disabled.contains(host))
                .cloned()
                .collect();
        } else {
            self.hosts.retain(|host| known.contains(host));
        }
    }
    fn select_hosts(&mut self, known: &[String], selected: &[String]) {
        let mut disabled = self.disabled_hosts.take().unwrap_or_default();
        disabled.retain(|host| !known.contains(host));
        disabled.extend(
            known.iter().filter(|host| !selected.contains(host)).cloned(),
        );
        disabled.sort();
        disabled.dedup();
        self.disabled_hosts = Some(disabled);
        self.reconcile_hosts(known, false);
    }
    fn enabled(&self, browser: Browser) -> bool {
        match browser {
            Browser::Chrome => self.chrome,
            Browser::Edge => self.edge,
        }
    }
    fn set_enabled(&mut self, browser: Browser, enabled: bool) {
        match browser {
            Browser::Chrome => self.chrome = enabled,
            Browser::Edge => self.edge = enabled,
        }
    }
}

fn root() -> Result<PathBuf, String> {
    dirs::data_dir()
        .map(|dir| {
            dir.join(crate::app_identity::APP_IDENTIFIER)
                .join("browser-integration")
        })
        .ok_or_else(|| "Browser integration storage is unavailable.".into())
}
fn read_config() -> BrowserConfig {
    root()
        .ok()
        .and_then(|root| fs::read(root.join("settings.json")).ok())
        .filter(|data| data.len() <= MAX_FRAME)
        .and_then(|data| serde_json::from_slice(&data).ok())
        .unwrap_or_default()
}
fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let fail = |_| "Could not write browser integration files.".to_owned();
    let dir = path.parent().ok_or("Invalid integration directory.")?;
    fs::create_dir_all(dir).map_err(fail)?;
    let mut temp = tempfile::NamedTempFile::new_in(dir).map_err(fail)?;
    temp.write_all(bytes).map_err(fail)?;
    temp.persist(path)
        .map_err(|_| "Could not replace browser integration files.".to_owned())?;
    Ok(())
}
fn save_config(config: &BrowserConfig) -> Result<(), String> {
    let data = serde_json::to_vec(config).map_err(|_| "Could not encode browser settings.")?;
    if data.len() > MAX_FRAME {
        return Err("Too many browser integration settings.".into());
    }
    atomic_write(&root()?.join("settings.json"), &data)
}

fn known_browser_hosts(hosts: Vec<String>) -> Result<Vec<String>, String> {
    let mut known: Vec<String> = hosts
        .into_iter()
        .map(|host| host.to_ascii_lowercase())
        .filter(|host| {
            !host.is_empty()
                && !host.contains('*')
                && tauri::Url::parse(&format!("https://{host}/")).is_ok_and(|url| {
                    url.host_str() == Some(host.as_str())
                        && url.port().is_none()
                        && url.username().is_empty()
                        && url.password().is_none()
                        && url.path() == "/"
                        && url.query().is_none()
                        && url.fragment().is_none()
                })
        })
        .collect();
    known.sort();
    known.dedup();
    if known.len() > MAX_HOSTS {
        return Err("Too many configured GitLab hosts.".into());
    }
    Ok(known)
}
fn extension_manifest(known: &[String]) -> Result<Vec<u8>, String> {
    let mut manifest: serde_json::Value = serde_json::from_str(INSTALL_FILES[0].1)
        .map_err(|_| "Could not decode extension manifest.")?;
    let patterns: Vec<String> = known_browser_hosts(known.to_vec())?
        .iter()
        .flat_map(|host| [format!("https://{host}/*"), format!("http://{host}/*")])
        .collect();
    manifest["host_permissions"] = serde_json::json!(patterns);
    serde_json::to_vec_pretty(&manifest).map_err(|_| "Could not encode extension manifest.".into())
}
fn config_lock() -> Result<std::sync::MutexGuard<'static, ()>, String> {
    CONFIG_LOCK.lock().map_err(|_| "Browser integration settings are unavailable.".into())
}

fn supported() -> bool {
    !crate::app_identity::REFACTOR_PREVIEW && cfg!(any(target_os = "macos", windows))
}

fn manifest_path(browser: Browser) -> Result<PathBuf, String> {
    #[cfg(target_os = "macos")]
    {
        let vendor = match browser {
            Browser::Chrome => "Google/Chrome",
            Browser::Edge => "Microsoft Edge",
        };
        Ok(dirs::home_dir()
            .ok_or("Home directory unavailable.")?
            .join("Library/Application Support")
            .join(vendor)
            .join("NativeMessagingHosts")
            .join(format!("{HOST}.json")))
    }
    #[cfg(windows)]
    {
        Ok(root()?.join(format!("{}-host.json", browser.name())))
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        let _ = browser;
        Err("Browser integration is supported on macOS and Windows.".into())
    }
}

#[cfg(windows)]
fn registry_path(browser: Browser) -> String {
    let vendor = match browser {
        Browser::Chrome => "Google\\Chrome",
        Browser::Edge => "Microsoft\\Edge",
    };
    format!("Software\\{vendor}\\NativeMessagingHosts\\{HOST}")
}
fn register(browser: Browser, path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let key_path = registry_path(browser);
        if let Ok(existing) = hkcu.open_subkey(&key_path) {
            if existing.get_value::<String, _>("").ok().as_deref() != path.to_str() {
                return Err("Existing native host registration has an unexpected owner.".into());
            }
        }
        let (entry, _) = hkcu
            .create_subkey(&key_path)
            .map_err(|_| "Could not register native host.")?;
        entry
            .set_value("", &path.to_string_lossy().to_string())
            .map_err(|_| "Could not register native host.")?;
    }
    #[cfg(not(windows))]
    let _ = (browser, path);
    Ok(())
}
fn registered(browser: Browser, path: &Path) -> bool {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        if RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(registry_path(browser))
            .and_then(|key| key.get_value::<String, _>(""))
            .ok()
            .as_deref()
            != path.to_str()
        {
            return false;
        }
    }
    #[cfg(not(windows))]
    let _ = browser;
    let expect = std::env::current_exe()
        .ok()
        .and_then(|p| p.to_str().map(str::to_owned));
    fs::read(path)
        .ok()
        .filter(|data| data.len() <= MAX_FRAME)
        .and_then(|data| serde_json::from_slice::<serde_json::Value>(&data).ok())
        .is_some_and(|value| {
            value.get("name").and_then(|v| v.as_str()) == Some(HOST)
                && value.get("path").and_then(|v| v.as_str()) == expect.as_deref()
                && value["allowed_origins"]
                    == serde_json::json!([format!("chrome-extension://{EXTENSION_ID}/")])
        })
}
fn unregister(browser: Browser, path: &Path) -> Result<(), String> {
    #[cfg(windows)]
    {
        use winreg::{enums::HKEY_CURRENT_USER, RegKey};
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let key_path = registry_path(browser);
        if let Ok(key) = hkcu.open_subkey(&key_path) {
            if key.get_value::<String, _>("").ok().as_deref() == path.to_str() {
                hkcu.delete_subkey(&key_path)
                    .map_err(|_| "Could not unregister native host.")?;
            }
        }
    }
    #[cfg(not(windows))]
    let _ = browser;
    if path.exists() {
        // Delete only the manifest owned by this integration.
        let owned = fs::read(path)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<serde_json::Value>(&bytes).ok())
            .is_some_and(|v| {
                v["name"] == HOST
                    && v["allowed_origins"]
                        == serde_json::json!([format!("chrome-extension://{EXTENSION_ID}/")])
            });
        if !owned {
            return Err("Native host registration does not belong to GitEverything.".into());
        }
        fs::remove_file(path).map_err(|_| "Could not remove native host registration.")?;
    }
    Ok(())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserStatus {
    supported: bool,
    config: BrowserConfig,
    known_hosts: Vec<String>,
    chrome_registered: bool,
    edge_registered: bool,
    chrome_last_seen: Option<u64>,
    edge_last_seen: Option<u64>,
    update_available: bool,
}

fn seen_path(browser: Browser) -> Result<PathBuf, String> {
    Ok(root()?.join(format!("{}-seen", browser.name())))
}
fn now_seconds() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn seen(browser: Browser) -> Option<u64> {
    let text = fs::read_to_string(seen_path(browser).ok()?).ok()?;
    if text.len() > 20 {
        return None;
    }
    text.parse::<u64>()
        .ok()
        .filter(|time| *time <= now_seconds())
}
fn status(known: &[String], config: BrowserConfig) -> BrowserStatus {
    let is_registered = |browser| {
        config.enabled(browser)
            && manifest_path(browser).is_ok_and(|path| registered(browser, &path))
    };
    let chrome_registered = is_registered(Browser::Chrome);
    let edge_registered = is_registered(Browser::Edge);
    let update_available = root().ok().is_some_and(|dir| {
        INSTALL_FILES.iter().any(|(name, text)| {
            let actual = fs::read(dir.join("extension").join(name)).ok();
            if *name == "manifest.json" {
                actual.as_deref() != extension_manifest(known).ok().as_deref()
            } else {
                actual.as_deref() != Some(text.as_bytes())
            }
        })
    });
    BrowserStatus {
        supported: supported(),
        config,
        known_hosts: known.to_vec(),
        chrome_registered,
        edge_registered,
        chrome_last_seen: chrome_registered.then(|| seen(Browser::Chrome)).flatten(),
        edge_last_seen: edge_registered.then(|| seen(Browser::Edge)).flatten(),
        update_available,
    }
}
fn main_only(window: &tauri::WebviewWindow) -> Result<(), String> {
    if crate::app_identity::REFACTOR_PREVIEW { return Err("Browser integration is disabled in GitEverything Refactor Preview.".into()); }
    if window.label() != "main" {
        return Err("Use Browser Integration in the main window.".into());
    }
    Ok(())
}
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| "Browser integration operation failed.".to_owned())?
}
#[tauri::command]
pub async fn browser_integration_status(
    window: tauri::WebviewWindow,
) -> Result<BrowserStatus, String> {
    if crate::app_identity::REFACTOR_PREVIEW && window.label() == "main" {
        return Ok(BrowserStatus { supported: false, config: BrowserConfig::default(), known_hosts: Vec::new(), chrome_registered: false, edge_registered: false, chrome_last_seen: None, edge_last_seen: None, update_available: false });
    }
    main_only(&window)?;
    let known = known_browser_hosts(crate::forge::gitlab_work::gitlab_work_hosts().await)?;
    blocking(move || {
        let _lock = config_lock()?;
        let mut config = read_config();
        let old_hosts = config.hosts.clone();
        config.reconcile_hosts(&known, false);
        if supported() && old_hosts != config.hosts && (config.chrome || config.edge) {
            save_config(&config)?;
        }
        Ok(status(&known, config))
    })
    .await
}
#[tauri::command]
pub async fn browser_integration_settings(
    window: tauri::WebviewWindow,
    hosts: Vec<String>,
    automatic: bool,
    background: bool,
) -> Result<BrowserStatus, String> {
    main_only(&window)?;
    let allowed = known_browser_hosts(crate::forge::gitlab_work::gitlab_work_hosts().await)?;
    if hosts.len() > MAX_HOSTS
        || hosts
            .iter()
            .any(|host| !allowed.iter().any(|known| known.eq_ignore_ascii_case(host)))
    {
        return Err("Select configured GitLab hosts only.".into());
    }
    blocking(move || {
        let _lock = config_lock()?;
        let mut config = read_config();
        let selected: Vec<String> = hosts
            .into_iter()
            .map(|host| host.to_ascii_lowercase())
            .collect();
        config.select_hosts(&allowed, &selected);
        config.automatic = automatic;
        config.background = background;
        save_config(&config)?;
        Ok(status(&allowed, config))
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    directory: String,
    settings_page: &'static str,
    browser_opened: bool,
}

#[cfg(target_os = "macos")]
fn open_browser(browser: Browser) -> bool {
    let name = match browser {
        Browser::Chrome => "Google Chrome",
        Browser::Edge => "Microsoft Edge",
    };
    Command::new("/usr/bin/open")
        .args(["-a", name, browser.page()])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .is_ok_and(|s| s.success())
}
#[cfg(windows)]
fn open_browser(browser: Browser) -> bool {
    use winreg::{
        enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE},
        RegKey,
    };
    let (name, vendor) = match browser {
        Browser::Chrome => ("chrome.exe", "Google/Chrome"),
        Browser::Edge => ("msedge.exe", "Microsoft/Edge"),
    };
    let key = format!("Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\{name}");
    let registered = [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE]
        .into_iter()
        .find_map(|hive| {
            RegKey::predef(hive)
                .open_subkey(&key)
                .ok()?
                .get_value::<String, _>("")
                .ok()
                .map(PathBuf::from)
        });
    let install_paths = ["ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"]
        .into_iter()
        .filter_map(|var| {
            Some(
                PathBuf::from(std::env::var_os(var)?)
                    .join(vendor)
                    .join("Application")
                    .join(name),
            )
        });
    registered
        .into_iter()
        .chain(install_paths)
        .find(|p| p.is_absolute() && p.is_file())
        .is_some_and(|exe| {
            Command::new(exe)
                .arg(browser.page())
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .is_ok()
        })
}
#[cfg(not(any(target_os = "macos", windows)))]
fn open_browser(_: Browser) -> bool {
    false
}

#[tauri::command]
pub async fn browser_integration_install(
    window: tauri::WebviewWindow,
    browser: Browser,
) -> Result<InstallResult, String> {
    main_only(&window)?;
    let known = known_browser_hosts(crate::forge::gitlab_work::gitlab_work_hosts().await)?;
    blocking(move || install_inner(browser, &known)).await
}
fn install_inner(browser: Browser, known: &[String]) -> Result<InstallResult, String> {
    if !supported() {
        return Err("Browser integration is supported on macOS and Windows.".into());
    }
    let _lock = config_lock()?;
    let dir = root()?.join("extension");
    let extension = extension_manifest(known)?;
    for (name, text) in INSTALL_FILES {
        let bytes = if *name == "manifest.json" {
            extension.as_slice()
        } else {
            text.as_bytes()
        };
        atomic_write(&dir.join(name), bytes)?;
    }
    let current = std::env::current_exe().map_err(|_| "Could not locate GitEverything.")?;
    let path = current
        .to_str()
        .ok_or("GitEverything executable path is invalid.")?;
    let manifest = serde_json::json!({
        "name": HOST, "description": "GitEverything MR handoff",
        "path": path, "type": "stdio", "allowed_origins": [format!("chrome-extension://{EXTENSION_ID}/")]
    });
    let host_path = manifest_path(browser)?;
    if host_path.exists() {
        let owned = fs::read(&host_path)
            .ok()
            .and_then(|data| serde_json::from_slice::<serde_json::Value>(&data).ok())
            .is_some_and(|v| {
                v["name"] == HOST
                    && v["allowed_origins"]
                        == serde_json::json!([format!("chrome-extension://{EXTENSION_ID}/")])
            });
        if !owned {
            return Err("Existing native host registration has an unexpected owner.".into());
        }
    }
    atomic_write(
        &host_path,
        &serde_json::to_vec(&manifest).map_err(|_| "Could not encode host manifest.")?,
    )?;
    register(browser, &host_path)?;
    let mut config = read_config();
    config.reconcile_hosts(known, true);
    config.set_enabled(browser, true);
    save_config(&config)?;
    let _ = fs::remove_file(seen_path(browser)?);
    Ok(InstallResult {
        directory: dir.to_string_lossy().into_owned(),
        settings_page: browser.page(),
        browser_opened: open_browser(browser),
    })
}
#[tauri::command]
pub async fn browser_integration_remove(
    window: tauri::WebviewWindow,
    browser: Browser,
) -> Result<BrowserStatus, String> {
    main_only(&window)?;
    let known = known_browser_hosts(crate::forge::gitlab_work::gitlab_work_hosts().await).ok();
    blocking(move || remove_inner(browser, known.as_deref())).await
}
fn remove_inner(browser: Browser, known: Option<&[String]>) -> Result<BrowserStatus, String> {
    let _lock = config_lock()?;
    let mut config = read_config();
    if let Some(known) = known {
        config.reconcile_hosts(known, false);
    }
    config.set_enabled(browser, false);
    // Revoke acceptance first even if the registry could not be cleaned up.
    save_config(&config)?;
    let _ = fs::remove_file(seen_path(browser)?);
    unregister(browser, &manifest_path(browser)?)?;
    let fallback = config.hosts.clone();
    Ok(status(known.unwrap_or(&fallback), config))
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
enum Request {
    Ping {
        browser: Browser,
    },
    Open {
        browser: Browser,
        url: String,
        automatic: bool,
    },
}
#[derive(Serialize)]
struct Reply {
    ok: bool,
}
fn read_frame(input: &mut impl Read) -> Option<Request> {
    let mut header = [0u8; 4];
    input.read_exact(&mut header).ok()?;
    let len = u32::from_ne_bytes(header) as usize;
    if len == 0 || len > MAX_FRAME {
        return None;
    }
    let mut bytes = vec![0; len];
    input.read_exact(&mut bytes).ok()?;
    serde_json::from_slice(&bytes).ok()
}
fn reply(output: &mut impl Write, ok: bool) {
    if let Ok(bytes) = serde_json::to_vec(&Reply { ok }) {
        let _ = output
            .write_all(&(bytes.len() as u32).to_ne_bytes())
            .and_then(|_| output.write_all(&bytes))
            .and_then(|_| output.flush());
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserMr {
    url: String,
    foreground: bool,
    #[serde(skip)]
    browser: Browser,
    #[serde(skip)]
    automatic: bool,
}
static QUEUE: Mutex<VecDeque<BrowserMr>> = Mutex::new(VecDeque::new());

fn configured_mr(
    config: &BrowserConfig,
    browser: Browser,
    url: &str,
    automatic: bool,
) -> Option<BrowserMr> {
    if !config.enabled(browser) || (automatic && !config.automatic) {
        return None;
    }
    let canonical = crate::forge::gitlab_work::clipboard_mr_url(url, &config.hosts)?;
    Some(BrowserMr {
        url: canonical,
        foreground: !automatic || !config.background,
        browser,
        automatic,
    })
}

fn process_request(request: Request) -> bool {
    let config = read_config();
    match request {
        Request::Ping { browser } => {
            config.enabled(browser)
                && seen_path(browser).is_ok_and(|path| {
                    atomic_write(&path, now_seconds().to_string().as_bytes()).is_ok()
                })
        }
        Request::Open {
            browser,
            url,
            automatic,
        } => {
            let Some(mr) = configured_mr(&config, browser, &url, automatic) else {
                return false;
            };
            let _ = seen_path(browser)
                .and_then(|path| atomic_write(&path, now_seconds().to_string().as_bytes()));
            // The GUI re-validates settings and URL before accepting forwarded
            // requests. Never interpolate any request field into a shell.
            std::env::current_exe().is_ok_and(|exe| {
                Command::new(exe)
                    .args([
                        "--browser-open-mr",
                        browser.name(),
                        if automatic { "auto" } else { "manual" },
                        &mr.url,
                    ])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null())
                    .spawn()
                    .is_ok()
            })
        }
    }
}

pub fn run_native_host(origin: &str) {
    if crate::app_identity::REFACTOR_PREVIEW {
        return;
    }
    if origin != format!("chrome-extension://{EXTENSION_ID}/")
        && origin != format!("chrome-extension://{EXTENSION_ID}")
    {
        return;
    }
    let result = read_frame(&mut std::io::stdin().lock()).is_some_and(process_request);
    reply(&mut std::io::stdout().lock(), result);
}

/// Single-instance callback and cold startup share the exact same input path.
/// Returns Some(foreground) even for rejected handoffs so they never focus the app.
pub(crate) fn enqueue_args(args: &[String]) -> Option<bool> {
    if args.get(1).map(String::as_str) != Some("--browser-open-mr") {
        return None;
    }
    if crate::app_identity::REFACTOR_PREVIEW || args.len() != 5 {
        return Some(false);
    }
    let browser = match args[2].as_str() {
        "chrome" => Browser::Chrome,
        "edge" => Browser::Edge,
        _ => return Some(false),
    };
    let automatic = match args[3].as_str() {
        "auto" => true,
        "manual" => false,
        _ => return Some(false),
    };
    let Some(mr) = configured_mr(&read_config(), browser, &args[4], automatic) else {
        return Some(false);
    };
    let foreground = mr.foreground;
    if let Ok(mut queue) = QUEUE.lock() {
        if let Some(existing) = queue.iter_mut().find(|entry| {
            entry.url == mr.url && entry.browser == mr.browser && entry.automatic == mr.automatic
        }) {
            existing.foreground |= mr.foreground;
        } else if queue.len() < MAX_QUEUE {
            queue.push_back(mr);
        }
    }
    Some(foreground)
}
#[tauri::command]
pub async fn browser_integration_take(
    window: tauri::WebviewWindow,
) -> Result<Vec<BrowserMr>, String> {
    if crate::app_identity::REFACTOR_PREVIEW && window.label() == "main" { return Ok(Vec::new()); }
    main_only(&window)?;
    let pending = QUEUE
        .lock()
        .map_err(|_| "Browser handoff queue unavailable.")?
        .len();
    if pending == 0 {
        return Ok(Vec::new());
    }
    let known = known_browser_hosts(crate::forge::gitlab_work::gitlab_work_hosts().await)?;
    blocking(move || take_inner(&known)).await
}
fn take_inner(known: &[String]) -> Result<Vec<BrowserMr>, String> {
    let mut queue = QUEUE
        .lock()
        .map_err(|_| "Browser handoff queue unavailable.")?;
    // Re-check authorization at delivery: a Settings change can revoke a host
    // while an MR is waiting for the frontend.
    let mut config = read_config();
    config.reconcile_hosts(known, false);
    Ok(queue
        .drain(..)
        .filter_map(|mr| configured_mr(&config, mr.browser, &mr.url, mr.automatic))
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn manifest_public_key_matches_allowlisted_origin() {
        use base64::Engine;
        let manifest: serde_json::Value = serde_json::from_str(INSTALL_FILES[0].1).unwrap();
        let key = base64::engine::general_purpose::STANDARD
            .decode(manifest["key"].as_str().unwrap())
            .unwrap();
        let digest = ring::digest::digest(&ring::digest::SHA256, &key);
        let id: String = digest.as_ref()[..16]
            .iter()
            .flat_map(|byte| {
                [
                    char::from(b'a' + (byte >> 4)),
                    char::from(b'a' + (byte & 15)),
                ]
            })
            .collect();
        assert_eq!(id, EXTENSION_ID);
    }
    #[test]
    fn frame_bounds_and_strict_schema() {
        let bytes = br#"{"action":"ping","browser":"chrome"}"#;
        let data = [u32::to_ne_bytes(bytes.len() as u32).as_slice(), bytes].concat();
        assert!(matches!(
            read_frame(&mut data.as_slice()),
            Some(Request::Ping {
                browser: Browser::Chrome
            })
        ));
        assert!(read_frame(&mut u32::to_ne_bytes((MAX_FRAME + 1) as u32).as_slice()).is_none());
        let bytes = br#"{"action":"exec","browser":"chrome"}"#;
        let data = [u32::to_ne_bytes(bytes.len() as u32).as_slice(), bytes].concat();
        assert!(read_frame(&mut data.as_slice()).is_none());
    }
    #[test]
    fn defaults_enable_configured_hosts_only_and_preserve_disable_choices() {
        let hosts = vec!["git.example.test".to_owned(), "other.example.test".to_owned()];
        let mut config = BrowserConfig { chrome: true, ..Default::default() };
        config.reconcile_hosts(&hosts, false);
        assert_eq!(config.hosts, hosts);
        assert!(configured_mr(&config, Browser::Chrome, "https://git.example.test/team/project/-/merge_requests/1", true).unwrap().foreground);
        config.select_hosts(&hosts, &[hosts[1].clone()]);
        assert_eq!(config.hosts, vec![hosts[1].clone()]);
        let later = vec![hosts[1].clone(), "new.example.test".into()];
        config.reconcile_hosts(&later, false);
        assert_eq!(config.hosts, later);
        config.reconcile_hosts(&hosts, false);
        assert_eq!(config.hosts, vec![hosts[1].clone()]);
        config.select_hosts(&hosts, &hosts);
        assert_eq!(config.hosts, hosts);
        config.reconcile_hosts(&[], false);
        assert!(config.hosts.is_empty());
    }

    #[test]
    fn legacy_empty_defaults_only_on_explicit_install_and_nonempty_selection_survives() {
        let hosts = vec!["git.example.test".to_owned(), "other.example.test".to_owned()];
        let mut config: BrowserConfig = serde_json::from_str(r#"{"chrome":true,"hosts":[],"automatic":false,"background":false}"#).unwrap();
        assert!(config.disabled_hosts.is_none());
        config.reconcile_hosts(&hosts, false);
        assert!(config.hosts.is_empty());
        config.reconcile_hosts(&hosts, true);
        assert_eq!(config.hosts, hosts);
        assert!(!config.automatic);
        assert!(!config.background);
        let mut config: BrowserConfig = serde_json::from_str(r#"{"chrome":true,"hosts":["git.example.test"],"background":true}"#).unwrap();
        config.reconcile_hosts(&hosts, true);
        assert_eq!(config.hosts, vec![hosts[0].clone()]);
        assert!(!config.background);
        config.background = true;
        config.reconcile_hosts(&hosts, true);
        assert!(config.background);
    }

    #[test]
    fn extension_manifest_scopes_required_permissions_to_exact_configured_hosts() {
        let known = known_browser_hosts(vec!["Git.Example.test".into(), "git.example.test".into(), "*.example.test".into(), "evil.example/path".into(), "git.example.test:8443".into()]).unwrap();
        assert_eq!(known, vec!["git.example.test".to_owned()]);
        let manifest: serde_json::Value = serde_json::from_slice(&extension_manifest(&known).unwrap()).unwrap();
        assert_eq!(manifest["host_permissions"], serde_json::json!(["https://git.example.test/*", "http://git.example.test/*"]));
        assert!(manifest.get("optional_host_permissions").is_none());
        assert!(!manifest["permissions"].as_array().unwrap().iter().any(|p| p == "tabs" || p == "cookies"));
        let empty: serde_json::Value = serde_json::from_slice(&extension_manifest(&[]).unwrap()).unwrap();
        assert_eq!(empty["host_permissions"], serde_json::json!([]));
    }

    #[test]
    fn exact_host_opt_in_and_canonical_identity() {
        let mut c = BrowserConfig {
            chrome: true,
            hosts: vec!["gitlab.example.com".into()],
            background: true,
            ..Default::default()
        };
        let url =
            "https://gitlab.example.com/team/sub/project/-/merge_requests/23/diffs?secret=x#note_1";
        let mr = configured_mr(&c, Browser::Chrome, url, true).unwrap();
        assert_eq!(
            mr.url,
            "https://gitlab.example.com/team/sub/project/-/merge_requests/23"
        );
        assert!(!mr.foreground);
        assert!(
            configured_mr(&c, Browser::Chrome, url, false)
                .unwrap()
                .foreground
        );
        assert!(configured_mr(&c, Browser::Edge, url, true).is_none());
        assert!(configured_mr(
            &c,
            Browser::Chrome,
            "https://evil.example/team/project/-/merge_requests/23",
            true
        )
        .is_none());
        c.automatic = false;
        assert!(configured_mr(&c, Browser::Chrome, url, true).is_none());
    }
}
