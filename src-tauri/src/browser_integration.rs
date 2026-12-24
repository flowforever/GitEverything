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
    automatic: bool,
    background: bool,
}
impl Default for BrowserConfig {
    fn default() -> Self {
        Self {
            chrome: false,
            edge: false,
            hosts: Vec::new(),
            automatic: true,
            background: true,
        }
    }
}
impl BrowserConfig {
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

fn supported() -> bool {
    cfg!(any(target_os = "macos", windows))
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
fn status() -> BrowserStatus {
    let config = read_config();
    let is_registered = |browser| {
        config.enabled(browser)
            && manifest_path(browser).is_ok_and(|path| registered(browser, &path))
    };
    let chrome_registered = is_registered(Browser::Chrome);
    let edge_registered = is_registered(Browser::Edge);
    let update_available = root().ok().is_some_and(|dir| {
        INSTALL_FILES.iter().any(|(name, text)| {
            fs::read(dir.join("extension").join(name)).ok().as_deref() != Some(text.as_bytes())
        })
    });
    BrowserStatus {
        supported: supported(),
        config,
        chrome_registered,
        edge_registered,
        chrome_last_seen: chrome_registered.then(|| seen(Browser::Chrome)).flatten(),
        edge_last_seen: edge_registered.then(|| seen(Browser::Edge)).flatten(),
        update_available,
    }
}
fn main_only(window: &tauri::WebviewWindow) -> Result<(), String> {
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
    main_only(&window)?;
    blocking(|| Ok(status())).await
}
#[tauri::command]
pub async fn browser_integration_settings(
    window: tauri::WebviewWindow,
    hosts: Vec<String>,
    automatic: bool,
    background: bool,
) -> Result<BrowserStatus, String> {
    main_only(&window)?;
    let allowed = crate::forge::gitlab_work::gitlab_work_hosts().await;
    if hosts.len() > 32
        || hosts
            .iter()
            .any(|host| !allowed.iter().any(|known| known.eq_ignore_ascii_case(host)))
    {
        return Err("Select configured GitLab hosts only.".into());
    }
    blocking(move || {
        let mut config = read_config();
        config.hosts = hosts
            .into_iter()
            .map(|host| host.to_ascii_lowercase())
            .collect();
        config.hosts.sort();
        config.hosts.dedup();
        config.automatic = automatic;
        config.background = background;
        save_config(&config)?;
        Ok(status())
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
    blocking(move || install_inner(browser)).await
}
fn install_inner(browser: Browser) -> Result<InstallResult, String> {
    if !supported() {
        return Err("Browser integration is supported on macOS and Windows.".into());
    }
    let dir = root()?.join("extension");
    for (name, text) in INSTALL_FILES {
        atomic_write(&dir.join(name), text.as_bytes())?;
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
    blocking(move || remove_inner(browser)).await
}
fn remove_inner(browser: Browser) -> Result<BrowserStatus, String> {
    let mut config = read_config();
    config.set_enabled(browser, false);
    // Revoke acceptance first even if the registry could not be cleaned up.
    save_config(&config)?;
    let _ = fs::remove_file(seen_path(browser)?);
    unregister(browser, &manifest_path(browser)?)?;
    Ok(status())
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
    if args.len() != 5 {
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
    main_only(&window)?;
    blocking(take_inner).await
}
fn take_inner() -> Result<Vec<BrowserMr>, String> {
    let mut queue = QUEUE
        .lock()
        .map_err(|_| "Browser handoff queue unavailable.")?;
    // Re-check authorization at delivery: a Settings change can revoke a host
    // while an MR is waiting for the frontend.
    let config = read_config();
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
    fn exact_host_opt_in_and_canonical_identity() {
        let mut c = BrowserConfig {
            chrome: true,
            hosts: vec!["gitlab.example.com".into()],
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
