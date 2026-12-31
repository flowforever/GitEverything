//! A single folder request from Finder Services or Explorer. Buffer it until the
//! main webview has installed its listener and is ready to open a checkout.
#[cfg(any(target_os = "macos", windows, test))]
use std::path::Path;
use std::sync::Mutex;
use tauri::Manager;
#[cfg(any(target_os = "macos", windows))]
use tauri::{AppHandle, Emitter};

#[derive(Default)]
pub struct ShellOpen(Mutex<Option<String>>);

impl ShellOpen {
    #[cfg(any(target_os = "macos", windows, test))]
    fn offer(&self, path: String) -> bool {
        if !Path::new(&path).is_absolute() || path.contains('\0') || path.len() > 32_768 {
            return false;
        }
        *self.0.lock().unwrap_or_else(|err| err.into_inner()) = Some(path);
        true
    }

    fn take(&self) -> Option<String> {
        self.0.lock().unwrap_or_else(|err| err.into_inner()).take()
    }
}

#[cfg(any(target_os = "macos", windows))]
fn open_folder(app: &AppHandle, path: String) {
    let accepted = app.state::<ShellOpen>().offer(path);
    let diagnostic = if accepted {
        crate::diagnostics::DiagnosticEvent::ShellFolderReceived
    } else {
        crate::diagnostics::DiagnosticEvent::ShellFolderRejected
    };
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        let _ = crate::diagnostics::record_diagnostic_event(handle, diagnostic).await;
    });
    if accepted {
        crate::tray::show_main_window(app);
        let _ = app.emit_to("main", "shell-open-folder", ());
    }
}

#[tauri::command]
pub async fn take_shell_open_folder(window: tauri::WebviewWindow) -> Option<String> {
    if window.label() != "main" {
        return None;
    }
    window.state::<ShellOpen>().take()
}

#[cfg(any(windows, test))]
fn folder_arg(mut args: impl Iterator<Item = String>) -> Option<String> {
    args.next()?;
    if args.next()?.as_str() != "--open-folder" {
        return None;
    }
    let path = args.next()?;
    args.next().is_none().then_some(path)
}

#[cfg(windows)]
pub fn open_from_args(app: &AppHandle, args: impl Iterator<Item = String>) {
    if crate::app_identity::REFACTOR_PREVIEW {
        return;
    }
    if let Some(path) = folder_arg(args) {
        open_folder(app, path);
    }
}

#[cfg(target_os = "macos")]
pub fn register_finder_service(app: &AppHandle) {
    if crate::app_identity::REFACTOR_PREVIEW {
        return;
    }
    use std::ffi::{c_char, CStr};
    use std::sync::OnceLock;

    static APP: OnceLock<AppHandle> = OnceLock::new();
    extern "C" fn on_selected_folder(path: *const c_char) {
        if let Some(app) = APP.get() {
            // Finder's shim supplies a live, NUL-terminated UTF-8 path for
            // this call only. Copy it before handing it to the Rust queue.
            if !path.is_null() {
                if let Ok(path) = unsafe { CStr::from_ptr(path) }.to_str() {
                    open_folder(app, path.to_owned());
                }
            }
        }
    }

    extern "C" {
        fn ge_register_finder_service(handler: extern "C" fn(*const c_char));
    }

    if APP.set(app.clone()).is_ok() {
        // Called by the Tauri setup callback on the AppKit main thread.
        unsafe { ge_register_finder_service(on_selected_folder) };
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explorer_only_accepts_the_explicit_one_folder_command() {
        for (args, expected) in [
            (
                vec!["app", "--open-folder", "C:\\repo name\\中文\\."],
                Some("C:\\repo name\\中文\\."),
            ),
            (vec!["app", "mcp", "--repo"], None),
            (vec!["app", "--open-folder"], None),
            (vec!["app", "--open-folder", "folder", "extra"], None),
        ] {
            assert_eq!(
                folder_arg(args.into_iter().map(str::to_owned)).as_deref(),
                expected,
            );
        }
    }

    #[test]
    fn startup_request_is_buffered_until_taken_and_newest_folder_wins() {
        let buffer = ShellOpen::default();
        let root = if cfg!(windows) { "C:/repo" } else { "/repo" };
        assert!(buffer.offer(root.to_owned()));
        assert!(!buffer.offer("../outside".to_owned()));
        let nested = format!("{root}/folder with spaces");
        assert!(buffer.offer(nested.clone()));
        assert_eq!(buffer.take(), Some(nested));
        assert_eq!(buffer.take(), None);
    }
}
