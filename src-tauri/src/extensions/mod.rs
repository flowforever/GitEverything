//! Isolated preview extension entry points. Existing app features do not
//! become plugins implicitly; this registry never starts a runtime or grants
//! ambient permissions, and the preview cannot execute arbitrary code.
// Next-generation host-only broker foundation. No preview IPC/runtime adapter
// is wired to it yet; keep the opt-in boundary explicit until integration.
#[allow(dead_code)]
pub(crate) mod broker;
// Native acquisition remains host-only. The source IPC wrapper binds trusted
// main Settings actions to a one-time immutable candidate.
#[allow(dead_code)]
pub(crate) mod acquisition;
mod manifest;
mod theme_tokens;
mod curated_harness;
mod package;
mod registry;
// Host-only readiness diagnostics; no executable activation or IPC is exposed.
#[allow(dead_code)]
pub(crate) mod worker_readiness;
// Read-only OS capability probe; no confinement or launch authority.
#[allow(dead_code)]
pub(crate) mod confinement_probe;
// Trusted synthetic confinement fixture; no production code or launch route.
#[cfg(all(test,target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
mod confinement_fixture;
pub(crate) mod source_ipc;

use std::path::Path;
use tauri::{AppHandle, Emitter, Manager};
use registry::{DeclarativeSnapshotIdentity,ExtensionSummary,RegistryState,Store};

pub(crate) type Result<T> = std::result::Result<T,String>;
fn invalid(message:&str)->String {message.to_owned()}

async fn operation<T:Send+'static>(
    app:AppHandle,
    action:impl FnOnce(Store)->Result<T>+Send+'static,
)->Result<T>{
    let root=app.path().app_data_dir().map_err(|_|invalid("Extension storage is unavailable."))?;
    let version=app.package_info().version.to_string();
    // The app-specific Tauri data root follows the isolated preview bundle
    // identifier/override, never the source folder or a caller-supplied store.
    // The preview installer may use a monotonic independent bundle version;
    // manifest engine compatibility uses this source's Cargo version instead.
    tauri::async_runtime::spawn_blocking(move ||action(Store::new(root,env!("CARGO_PKG_VERSION").into(),version))).await
        .map_err(|_|invalid("Extension operation did not complete."))?
}

// Only actual persisted host mutations notify other app windows. A failed
// notification cannot undo the already-committed state; focus revalidation
// and the authoritative list remain the recovery path.
async fn mutation(
    app: AppHandle,
    action: impl FnOnce(Store) -> Result<RegistryState> + Send + 'static,
) -> Result<RegistryState> {
    let state = operation(app.clone(), action).await?;
    let _ = app.emit("extensions-registry-changed", ());
    Ok(state)
}

#[tauri::command]
pub async fn extension_list(app:AppHandle)->Result<RegistryState>{
    operation(app,|store|store.list()).await
}
#[tauri::command]
pub async fn extension_set_dev_mode(app:AppHandle,enabled:bool)->Result<RegistryState>{
    app.state::<source_ipc::SourcePreviews>().clear();
    mutation(app,move |store|store.set_dev_mode(enabled)).await
}
#[tauri::command]
pub async fn extension_preview_directory(app:AppHandle,path:String)->Result<ExtensionSummary>{
    operation(app,move |store|store.preview(Path::new(&path))).await
}
#[tauri::command]
pub async fn extension_install_directory(app:AppHandle,window:tauri::WebviewWindow,path:String,expected_digest:Option<String>,replace_identity:Option<DeclarativeSnapshotIdentity>)->Result<RegistryState>{
    if replace_identity.is_some()&&window.label()!="main"{return Err(invalid("Extension updates are only available in main Settings."));}
    mutation(app,move |store|match replace_identity{
        Some(previous)=>store.update_directory(Path::new(&path),expected_digest.as_deref(),&previous),
        None=>store.install(Path::new(&path),expected_digest.as_deref()),
    }).await
}
#[tauri::command]
pub async fn extension_set_enabled(app:AppHandle,identity:DeclarativeSnapshotIdentity,enabled:bool)->Result<RegistryState>{
    mutation(app,move |store|store.set_enabled_exact(&identity,enabled)).await
}
#[tauri::command]
pub async fn extension_uninstall(app:AppHandle,identity:DeclarativeSnapshotIdentity)->Result<RegistryState>{
    mutation(app,move |store|store.uninstall_exact(&identity)).await
}

#[tauri::command]
pub async fn extension_uninstall_harness_descriptor(app:AppHandle,window:tauri::WebviewWindow,id:String,version:String,expected_digest:String)->Result<RegistryState>{
    if window.label()!="main" {return Err(invalid("Harness descriptor management is only available in main Settings."));}
    mutation(app,move |store|store.uninstall_descriptor(&id,&version,&expected_digest)).await
}
