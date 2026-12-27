//! Isolated preview extension entry points. Existing app features do not
//! become plugins implicitly; this registry never starts a runtime or grants
//! ambient permissions, and the preview cannot execute arbitrary code.
mod manifest;
mod package;
mod registry;

use std::path::Path;
use tauri::{AppHandle,Manager};
use registry::{ExtensionSummary,RegistryState,Store};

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

#[tauri::command]
pub async fn extension_list(app:AppHandle)->Result<RegistryState>{
    operation(app,|store|store.list()).await
}
#[tauri::command]
pub async fn extension_set_dev_mode(app:AppHandle,enabled:bool)->Result<RegistryState>{
    operation(app,move |store|store.set_dev_mode(enabled)).await
}
#[tauri::command]
pub async fn extension_preview_directory(app:AppHandle,path:String)->Result<ExtensionSummary>{
    operation(app,move |store|store.preview(Path::new(&path))).await
}
#[tauri::command]
pub async fn extension_install_directory(app:AppHandle,path:String,expected_digest:Option<String>)->Result<RegistryState>{
    operation(app,move |store|store.install(Path::new(&path),expected_digest.as_deref())).await
}
#[tauri::command]
pub async fn extension_set_enabled(app:AppHandle,id:String,enabled:bool)->Result<RegistryState>{
    operation(app,move |store|store.set_enabled(&id,enabled)).await
}
#[tauri::command]
pub async fn extension_uninstall(app:AppHandle,id:String)->Result<RegistryState>{
    operation(app,move |store|store.uninstall(&id)).await
}
