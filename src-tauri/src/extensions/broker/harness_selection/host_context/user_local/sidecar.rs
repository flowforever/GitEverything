//! Separate fixed native Sidecar command lane. Unsupported systems deny
//! before any native picker, process launch, or data capture.
use serde::Serialize;
use tauri::WebviewWindow;
#[cfg(all(target_os="linux",target_arch="x86_64"))]
pub(in crate::extensions::broker::harness_selection::host_context) mod linux;
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct SidecarResult{revision:String,generation:String,summary:&'static str,os_containment:bool,protected_mode:bool}
#[tauri::command]
pub(crate) async fn user_local_sidecar_available(window:WebviewWindow)->bool{
    #[cfg(all(target_os="linux",target_arch="x86_64"))]{linux::available(window).await}
    #[cfg(not(all(target_os="linux",target_arch="x86_64")))]{let _=window;false}
}
#[tauri::command]
pub(crate) async fn user_local_sidecar_run(window:WebviewWindow)->Result<SidecarResult,String>{
    #[cfg(all(target_os="linux",target_arch="x86_64"))]{linux::run(window).await}
    #[cfg(not(all(target_os="linux",target_arch="x86_64")))]{
        let _=window;Err("fixed native Sidecar confinement unavailable; use Rust WASM instead".into())
    }
}
