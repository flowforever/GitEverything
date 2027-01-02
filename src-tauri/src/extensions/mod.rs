//! Isolated preview extension entry points. Existing app features do not
//! become plugins implicitly; this registry never starts a runtime or grants
//! ambient permissions, and the preview cannot execute arbitrary code.
// Host-only broker foundation. The one native-confirmed Core metadata read
// is separate from unavailable external Plugin/Agent runtime activation.
#[allow(dead_code)]
pub(crate) mod broker;
// Native acquisition remains host-only. The source IPC wrapper binds trusted
// main Settings actions to a one-time immutable candidate.
#[allow(dead_code)]
pub(crate) mod acquisition;
mod manifest;
// Separate schema-4 metadata; never a legacy registry or runtime grant.
#[allow(dead_code)]
pub(crate) mod capability_manifest;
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
pub(crate) mod executable_ipc;

use std::path::Path;
use tauri::{AppHandle, Emitter, Manager};
use registry::{DeclarativeSnapshotIdentity,ExtensionSummary,RegistryState,Store};

pub(crate) type Result<T> = std::result::Result<T,String>;
fn invalid(message:&str)->String {message.to_owned()}

/// Registry contribution reads remain available to trusted detached
/// Repo/MR views; only the actual main native window can manage packages.
/// The window is injected by Tauri, never a renderer-supplied label.
pub(super) fn management_window(label:&str)->Result<()>{
    if label!="main"{return Err(invalid("Extension management is only available in main Settings."));}
    Ok(())
}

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
    broker::worker_activation::user_mode::actions::invalidate_app(&app);
    Ok(state)
}

#[tauri::command]
pub async fn extension_list(app:AppHandle)->Result<RegistryState>{
    operation(app,|store|store.list()).await
}
#[tauri::command]
pub async fn extension_set_dev_mode(app:AppHandle,window:tauri::WebviewWindow,enabled:bool)->Result<RegistryState>{
    management_window(window.label())?;
    app.state::<source_ipc::SourcePreviews>().clear();
    let host=app.try_state::<broker::harness_selection::host_context::HostContexts>().map(|state|state.inner().clone());
    let _transition=match host.as_ref(){Some(host)=>Some(host.lock_local_profile_transition().await),None=>None};
    if let Some(host)=host.as_ref(){host.clear_local_profile_observation();host.retire_core_reads();}
    let runtime=app.try_state::<broker::worker_activation::user_mode::UserModeRuntime>();
    if let Some(runtime)=runtime.as_ref(){runtime.retire();}
    let result=mutation(app.clone(),move |store|store.set_dev_mode(enabled)).await;
    if let Some(runtime)=runtime.as_ref(){runtime.retire();}
    if let Some(host)=host.as_ref(){host.clear_local_profile_observation();host.retire_core_reads();}
    result
}
#[tauri::command]
pub async fn extension_preview_directory(app:AppHandle,window:tauri::WebviewWindow,path:String)->Result<ExtensionSummary>{
    management_window(window.label())?;
    operation(app,move |store|store.preview(Path::new(&path))).await
}
#[tauri::command]
pub async fn extension_install_directory(app:AppHandle,window:tauri::WebviewWindow,path:String,expected_digest:Option<String>,replace_identity:Option<DeclarativeSnapshotIdentity>)->Result<RegistryState>{
    management_window(window.label())?;
    mutation(app,move |store|match replace_identity{
        Some(previous)=>store.update_directory(Path::new(&path),expected_digest.as_deref(),&previous),
        None=>store.install(Path::new(&path),expected_digest.as_deref()),
    }).await
}
#[tauri::command]
pub async fn extension_set_builtin_enabled(app:AppHandle,window:tauri::WebviewWindow,identity:registry::BuiltinToggle,enabled:bool)->Result<RegistryState>{
    management_window(window.label())?;
    let _terminal_disable=if identity.is_terminal()&&!enabled{
        Some(broker::project_context::native_issuer::terminal::confirm_disable(&window).await?)
    }else{None};
    let result=operation(app.clone(),move |store|store.set_builtin_enabled(identity,enabled)).await;
    broker::project_context::native_issuer::invalidate_app(&app);
    // Re-read native state even if the OS reports a post-commit error.
    let _=app.emit("extensions-registry-changed",());
    result
}

#[tauri::command]
pub async fn extension_set_enabled(app:AppHandle,window:tauri::WebviewWindow,identity:DeclarativeSnapshotIdentity,enabled:bool)->Result<RegistryState>{
    management_window(window.label())?;
    mutation(app,move |store|store.set_enabled_exact(&identity,enabled)).await
}
#[tauri::command]
pub async fn extension_uninstall(app:AppHandle,window:tauri::WebviewWindow,identity:DeclarativeSnapshotIdentity)->Result<RegistryState>{
    management_window(window.label())?;
    mutation(app,move |store|store.uninstall_exact(&identity)).await
}

#[tauri::command]
pub async fn extension_uninstall_harness_descriptor(app:AppHandle,window:tauri::WebviewWindow,id:String,version:String,expected_digest:String)->Result<RegistryState>{
    management_window(window.label())?;
    mutation(app,move |store|store.uninstall_descriptor(&id,&version,&expected_digest)).await
}

#[cfg(test)]
mod management_tests{
    use super::*;
    #[test]
    fn extension_management_requires_exact_main_native_window(){
        assert_eq!(management_window("main"),Ok(()));
        for label in ["","Main","main ","main-copy","detached-repo","detached-mr","tray","other"]{
            assert_eq!(management_window(label),Err("Extension management is only available in main Settings.".to_owned()));
        }
    }
}
