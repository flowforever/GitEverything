//! Deny-only IPC for unqualified builds. The real LSP implementation is not
//! compiled or linked into either a production or ordinary debug application.
use tauri::WebviewWindow;

const HELD: &str = "Go language navigation is pending native qualification";
pub(super) const fn qualification_enabled() -> bool { false }

#[tauri::command]
pub(crate) async fn polyglot_tools_navigate(
    window: WebviewWindow, lease_id: String, scope_id: String, request: serde_json::Value,
) -> std::result::Result<(), String> {
    let _ = (window, lease_id, scope_id, request);
    Err(HELD.into())
}

#[tauri::command]
pub(crate) async fn polyglot_tools_cancel_navigation(
    window: WebviewWindow, lease_id: String, scope_id: String, request_id: String,
) -> std::result::Result<(), String> {
    let _ = (window, lease_id, scope_id, request_id);
    Err(HELD.into())
}

#[tauri::command]
pub(crate) async fn polyglot_tools_read_navigation_target(
    window: WebviewWindow, lease_id: String, scope_id: String, request_id: String, target_index: usize,
) -> std::result::Result<(), String> {
    let _ = (window, lease_id, scope_id, request_id, target_index);
    Err(HELD.into())
}
