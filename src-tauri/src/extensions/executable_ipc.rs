//! Preview main-window only, native consent to acquire/install disabled bytes.
//! No renderer path, signer, agent, credential, command or execution authority.
use super::{acquisition::executable,broker::{component_snapshot::quarantine::DisabledPackage,harness_selection::host_context::live_target::QuarantineOwner},registry::executable_quarantine::{Exact,EnableUnavailable,QuarantineInspection},operation,invalid,Result};
use tauri::{Manager,WebviewWindow};
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use std::{sync::{Arc,Mutex,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};

static BUSY:AtomicBool=AtomicBool::new(false);
struct Reservation;
impl Reservation{
    fn acquire()->Result<Arc<Self>>{BUSY.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).map_err(|_|invalid("Another executable package operation is pending."))?;Ok(Arc::new(Self))}
}
impl Drop for Reservation{fn drop(&mut self){BUSY.store(false,Ordering::Release);}}
/// Cancellation and commit are serialized. If the IPC is cancelled while the
/// blocking closure is queued, it cannot mutate; a commit already holding
/// this fence completes before cancellation can be considered effective.
struct Cancellation(Arc<Mutex<bool>>);
impl Cancellation{fn new()->Self{Self(Arc::new(Mutex::new(false)))}}
fn live_commit<T>(cancel:&Mutex<bool>,started:Instant,ttl:Duration,action:impl FnOnce()->Result<T>)->Result<T>{
    let fence=cancel.lock().map_err(|_|invalid("Native cancellation unavailable."))?;
    if *fence||started.elapsed()>ttl{return Err(invalid("Native operation cancelled or expired."));}
    let result=action();drop(fence);result
}
impl Drop for Cancellation{fn drop(&mut self){if let Ok(mut cancelled)=self.0.lock(){*cancelled=true;}}}

async fn confirm(window:&WebviewWindow,reservation:&Arc<Reservation>,title:&str,text:String,button:&str)->Result<()>{
    let(tx,rx)=tokio::sync::oneshot::channel();
    let held=Arc::clone(reservation);
    window.dialog().message(text).title(title).kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(button.into(),"Cancel".into())).parent(window)
        .show(move|yes|{let _held=held;let _=tx.send(yes);});
    if !rx.await.map_err(|_|invalid("Native confirmation closed."))?{return Err(invalid("Native confirmation cancelled."));}Ok(())
}
#[tauri::command]
pub(crate) async fn executable_quarantine_list(window:WebviewWindow)->Result<Vec<Exact>>{
    let owner=QuarantineOwner::capture(&window)?;
    let rows=operation(window.app_handle().clone(),|store|store.quarantine_list()).await?;
    owner.recheck(&window)?;Ok(rows)
}
/// Read only exact immutable package metadata in the existing native owner
/// and registry generation. No consent request, signer or process is invoked.
#[tauri::command]
pub(crate) async fn executable_quarantine_inspect(window:WebviewWindow,identity:Exact)->Result<QuarantineInspection>{
    let owner=QuarantineOwner::capture(&window)?;
    let app=window.app_handle().clone();
    operation(app,move|store|{
        owner.recheck(&window)?;
        let inspection=owner.with_commit(||store.quarantine_inspect(&identity))?;
        owner.recheck(&window)?;
        Ok(inspection)
    }).await
}
#[tauri::command]
pub(crate) async fn executable_quarantine_install(window:WebviewWindow,source:Option<String>,replace:Option<Exact>)->Result<Vec<Exact>>{
    let owner=QuarantineOwner::capture(&window)?;
    let reservation=Reservation::acquire()?;
    let cancellation=Cancellation::new();
    let started=Instant::now();
    let app=window.app_handle().clone();
    operation(app.clone(),|store|store.require_developer_mode()).await?;
    owner.recheck(&window)?;
    let material=match source{
        Some(source)=>{
            if source.len()>1024||source.bytes().any(|b|b<32||b==127){return Err(invalid("Invalid executable package source."));}
            confirm(&window,&reservation,"Acquire public plugin package",format!("Fetch public metadata and inert bytes from this source?\n\n{source}\n\nNo credentials, scripts, package manager, or execution."),"Acquire only").await?;
            owner.recheck(&window)?;
            operation(app.clone(),|store|store.require_developer_mode()).await?;
            owner.recheck(&window)?;
            executable::acquire(&source,true).await?
        }
        None=>{
            let(tx,rx)=tokio::sync::oneshot::channel();
            let picker=window.dialog().file().set_title("Select executable plugin package directory").set_can_create_directories(false);
            #[cfg(any(windows,target_os="macos"))]
            let picker=picker.set_parent(&window);
            let held=Arc::clone(&reservation);
            picker.pick_folder(move|path|{let _held=held;let _=tx.send(path);});
            let selected=rx.await.map_err(|_|invalid("Native folder picker closed."))?.ok_or_else(||invalid("Selection cancelled."))?;
            owner.recheck(&window)?;
            let path=selected.into_path().map_err(|_|invalid("Local package path unavailable."))?;
            tauri::async_runtime::spawn_blocking(move||executable::local(&path)).await.map_err(|_|invalid("Package acquisition unavailable."))??
        }
    };
    owner.recheck(&window)?;
    let candidate=DisabledPackage::from_material(material,&app.package_info().version.to_string())?;
    let i=candidate.identity()?;
    if started.elapsed()>Duration::from_secs(180){return Err(invalid("Acquisition expired."));}
    let replacement=if let Some(old)=replace.as_ref(){
        let rows=operation(app.clone(),|store|store.quarantine_list()).await?;
        if !rows.contains(old)||old.identity.id!=i.id||old.identity.publisher!=i.publisher||old.identity.origin_sha256!=i.origin_sha256{return Err(invalid("Replacement changed or uses a different source."));}
        format!("Replace {} @ {}\nPrevious package SHA-256: {}\n",old.identity.id,old.identity.version,old.identity.package_sha256)
    }else{"Install a new package.\n".into()};
    owner.recheck(&window)?;
    confirm(&window,&reservation,"Install disabled executable plugin",format!("{replacement}Plugin: {} @ {}\nPublisher: {}\nPackage SHA-256: {}\nSource lock SHA-256: {}\nSource origin SHA-256: {}\n\nInstall immutable bytes in quarantine only. No publisher trust, capability grant or execution. Any upgrade remains disabled.",i.id,i.version,i.publisher,i.package_sha256,i.source_lock_sha256,i.origin_sha256),"Install disabled").await?;
    if started.elapsed()>Duration::from_secs(180){return Err(invalid("Acquisition expired."));}
    owner.recheck(&window)?;
    let cancel=Arc::clone(&cancellation.0);
    // Any immutable quarantine replacement/removal invalidates current
    // user-mode operations before attempting the durable mutation.
    if let Some(runtime)=app.try_state::<super::broker::worker_activation::user_mode::UserModeRuntime>(){runtime.retire();}
    operation(app,move|store|{
        let _reservation=reservation;
        owner.recheck(&window)?;
        let result=live_commit(&cancel,started,Duration::from_secs(180),||owner.with_commit(||store.quarantine_install(candidate,replace.as_ref())));
        if result.is_ok(){super::broker::worker_activation::user_mode::actions::invalidate_window(&window);}result
    }).await
}
#[tauri::command]
pub(crate) async fn executable_quarantine_revoke(window:WebviewWindow,identity:Exact)->Result<Vec<Exact>>{
    let owner=QuarantineOwner::capture(&window)?;
    let reservation=Reservation::acquire()?;
    let cancellation=Cancellation::new();
    let started=Instant::now();
    let app=window.app_handle().clone();
    let rows=operation(app.clone(),|store|store.quarantine_list()).await?;
    if !rows.contains(&identity){return Err(invalid("Plugin changed; refresh."));}
    owner.recheck(&window)?;
    confirm(&window,&reservation,"Remove disabled plugin",format!("Remove {} @ {} from quarantine?\nPackage SHA-256: {}\nThe source directory or remote package will not be changed.",identity.identity.id,identity.identity.version,identity.identity.package_sha256),"Remove").await?;
    if started.elapsed()>Duration::from_secs(120){return Err(invalid("Removal expired."));}
    owner.recheck(&window)?;
    let cancel=Arc::clone(&cancellation.0);
    // Any immutable quarantine replacement/removal invalidates current
    // user-mode operations before attempting the durable mutation.
    if let Some(runtime)=app.try_state::<super::broker::worker_activation::user_mode::UserModeRuntime>(){runtime.retire();}
    operation(app,move|store|{
        let _reservation=reservation;
        owner.recheck(&window)?;
        let result=live_commit(&cancel,started,Duration::from_secs(120),||owner.with_commit(||store.quarantine_revoke(&identity)));
        if result.is_ok(){super::broker::worker_activation::user_mode::actions::invalidate_window(&window);}result
    }).await
}


/// Exact request to check activation eligibility, never stored as future consent.
#[tauri::command]
pub(crate) async fn executable_quarantine_request_enable(window:WebviewWindow,identity:Exact)->Result<EnableUnavailable>{
    let owner=QuarantineOwner::capture(&window)?;
    let status=operation(window.app_handle().clone(),move|store|store.quarantine_enable(&identity)).await?;
    owner.recheck(&window)?;
    Ok(status)
}


#[cfg(test)]
#[test]
fn executable_quarantine_cancelled_or_expired_queued_operation_cannot_commit(){
    let c=Cancellation::new();let token=Arc::clone(&c.0);drop(c);
    assert!(live_commit::<()>(&token,Instant::now(),Duration::from_secs(60),||panic!("cancelled operation must not commit")).is_err());
    let c=Cancellation::new();
    assert!(live_commit::<()>(&c.0,Instant::now()-Duration::from_secs(2),Duration::from_secs(1),||panic!("expired operation must not commit")).is_err());
    assert!(live_commit(&c.0,Instant::now(),Duration::from_secs(60),||Ok(())).is_ok());
}
