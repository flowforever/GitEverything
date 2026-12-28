//! Preview-only native file observation for Pi. Existing native main-window
//! owner and prepared checkout generation, actual file picker and separate
//! native "Observe only" confirmation. No renderer path/account/permission.
use super::{HostContexts,WindowGeneration,live_target::{self,PreparedObservation}};
use super::super::pi_observation::{ObservedExecutable,ObservedIdentity};
use serde::Serialize;
use std::{path::PathBuf,sync::{Arc,Mutex},time::{Duration,Instant}};
use tauri::{Manager,WebviewWindow};
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use uuid::Uuid;

const PICK_TTL:Duration=Duration::from_secs(120);
const OBSERVATION_TTL:Duration=Duration::from_secs(600);
type Result<T>=std::result::Result<T,&'static str>;
#[derive(Clone,Copy,PartialEq,Eq)]
struct RequestId{window:WindowGeneration,nonce:Uuid,expires:Instant}
struct Pending{request:RequestId,context:Arc<PreparedObservation>}
struct Active{context:Arc<PreparedObservation>,selected:Mutex<ObservedExecutable>,expires:Instant}
#[derive(Default)]
pub(super) struct PiState{pending:Option<Pending>,active:Option<Arc<Active>>}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct PiObservationStatus{
    context_prepared:bool,observed:bool,expires_in_seconds:u64,
    signed_profile_verified:bool,provider_account_verified:bool,
    connection_authorized:bool,execution_authorized:bool,production_authority:bool,
}
impl PiObservationStatus{
    fn empty(context_prepared:bool)->Self{Self{context_prepared,observed:false,expires_in_seconds:0,
        signed_profile_verified:false,provider_account_verified:false,connection_authorized:false,
        execution_authorized:false,production_authority:false}}
    fn observed(expires:Instant,now:Instant)->Self{
        let seconds=expires.saturating_duration_since(now).as_secs();
        if seconds==0{return Self::empty(true)}
        Self{observed:true,expires_in_seconds:seconds,..Self::empty(true)}
    }
}
// Native dialog completion only, approves retaining exact metadata; not
// permission to launch or read provider data. No serde/input constructor.
struct NativeDecision{request:RequestId,selected:ObservedIdentity}

impl HostContexts{
    fn start_pi(&self,w:WindowGeneration,now:Instant)->Result<(RequestId,Arc<PreparedObservation>)>{
        let context=Arc::new(self.observe_live(w,now)?.ok_or("prepare the native local checkout first")?);
        let mut s=self.state.lock().map_err(|_|"native Pi observation unavailable")?;
        if s.window!=Some(w)||!context.is_current(&s.live,w,now){return Err("native Pi context stale")}
        if s.pi.pending.as_ref().is_some_and(|p|p.request.expires<=now||!p.context.is_current(&s.live,w,now)){s.pi.pending=None;}
        if s.pi.active.as_ref().is_some_and(|a|a.expires<=now||!a.context.is_current(&s.live,w,now)){s.pi.active=None;}
        if s.pi.pending.is_some()||s.pi.active.is_some(){return Err("revoke the current Pi observation first")}
        let expires=now.checked_add(PICK_TTL).ok_or("native Pi selection deadline unavailable")?.min(context.expiry());
        if expires<=now{return Err("native Pi context stale")}
        let request=RequestId{window:w,nonce:Uuid::new_v4(),expires};
        s.pi.pending=Some(Pending{request,context:Arc::clone(&context)});Ok((request,context))
    }
    fn require_pi_request(&self,r:RequestId,context:&Arc<PreparedObservation>,now:Instant)->Result<()>{
        let s=self.state.lock().map_err(|_|"native Pi observation unavailable")?;
        if s.window!=Some(r.window)||r.expires<=now||!context.is_current(&s.live,r.window,now)||
            s.pi.pending.as_ref().is_none_or(|p|p.request!=r||!Arc::ptr_eq(&p.context,context)){
            return Err("native Pi selection stale")
        }
        Ok(())
    }
    fn abandon_pi(&self,r:RequestId){
        if let Ok(mut s)=self.state.lock(){if s.pi.pending.as_ref().is_some_and(|p|p.request==r){s.pi.pending=None;}}
    }
    fn approve_pi(&self,decision:NativeDecision,context:Arc<PreparedObservation>,selected:ObservedExecutable,now:Instant)->Result<PiObservationStatus>{
        if decision.selected!=selected.identity()||!decision.selected.valid(){return Err("native Pi selection changed")}
        let mut s=self.state.lock().map_err(|_|"native Pi observation unavailable")?;
        let r=decision.request;
        if s.window!=Some(r.window)||r.expires<=now||!context.is_current(&s.live,r.window,now)||
            s.pi.pending.as_ref().is_none_or(|p|p.request!=r||!Arc::ptr_eq(&p.context,&context))||s.pi.active.is_some(){
            return Err("native Pi selection stale")
        }
        let expires=now.checked_add(OBSERVATION_TTL).ok_or("native Pi observation deadline unavailable")?.min(context.expiry());
        if expires.saturating_duration_since(now).as_secs()==0{return Err("native Pi context stale")}
        s.pi.pending=None;s.pi.active=Some(Arc::new(Active{context,selected:Mutex::new(selected),expires}));
        Ok(PiObservationStatus::observed(expires,now))
    }
    fn snapshot_pi(&self,w:WindowGeneration,now:Instant)->Result<Option<Arc<Active>>>{
        let mut s=self.state.lock().map_err(|_|"native Pi observation unavailable")?;
        if s.window!=Some(w){return Err("native Pi window stale")}
        let Some(active)=s.pi.active.as_ref()else{return Ok(None)};
        if active.expires<=now||!active.context.is_current(&s.live,w,now){s.pi.active=None;return Ok(None)}
        Ok(Some(Arc::clone(active)))
    }
    fn finish_pi(&self,w:WindowGeneration,active:&Arc<Active>,proved:bool,now:Instant)->Result<PiObservationStatus>{
        let mut s=self.state.lock().map_err(|_|"native Pi observation unavailable")?;
        if s.window!=Some(w){return Err("native Pi window stale")}
        if s.pi.active.as_ref().is_none_or(|current|!Arc::ptr_eq(current,active)){
            return Ok(PiObservationStatus::empty(false))
        }
        // Old asynchronous success/failure may not mutate a successor.
        if !proved||!active.context.is_current(&s.live,w,now)||active.expires.saturating_duration_since(now).as_secs()==0{
            s.pi.active=None;return Ok(PiObservationStatus::empty(false))
        }
        Ok(PiObservationStatus::observed(active.expires,now))
    }
    fn revoke_pi(&self,w:WindowGeneration)->Result<()>{
        let mut s=self.state.lock().map_err(|_|"native Pi observation unavailable")?;
        if s.window!=Some(w){return Err("native Pi window stale")}
        s.pi=PiState::default();Ok(())
    }
    async fn pi_status(&self,w:WindowGeneration)->Result<PiObservationStatus>{
        let Some(active)=self.snapshot_pi(w,Instant::now())?else{
            let Some(context)=self.observe_live(w,Instant::now())?else{return Ok(PiObservationStatus::empty(false))};
            return Ok(PiObservationStatus::empty(self.verify_pi_context(w,&context).await?))
        };
        let retained=Arc::clone(&active);
        // No native owner lock held during Git or file verification.
        let file_verified=if self.verify_pi_context(w,&active.context).await?{
            tauri::async_runtime::spawn_blocking(move||retained.selected.lock().map(|mut file|file.recheck().is_ok()).unwrap_or(false))
                .await.unwrap_or(false)
        }else{false};
        let context_verified=self.verify_pi_context(w,&active.context).await?;
        self.finish_pi(w,&active,file_verified&&context_verified,Instant::now())
    }
}

struct Reservation{host:HostContexts,request:RequestId}
impl Drop for Reservation{fn drop(&mut self){self.host.abandon_pi(self.request)}}
fn same_owner(window:&WebviewWindow,host:&HostContexts,r:RequestId,context:&Arc<PreparedObservation>)->Result<()>{
    let (current,w)=live_target::owner(window,false)?;
    if current.owner!=host.owner||w!=r.window{return Err("native Pi window changed")}
    host.require_pi_request(r,context,Instant::now())
}
async fn capture_file(path:PathBuf)->Result<ObservedExecutable>{
    tauri::async_runtime::spawn_blocking(move||ObservedExecutable::capture(&path))
        .await.map_err(|_|"native Pi file observation unavailable")?
        .map_err(|_|"native Pi file identity unavailable")
}
async fn recheck_file(mut file:ObservedExecutable)->Result<ObservedExecutable>{
    tauri::async_runtime::spawn_blocking(move||file.recheck().map(|()|file))
        .await.map_err(|_|"native Pi file observation unavailable")?
        .map_err(|_|"native Pi file identity changed")
}
async fn observe_only(window:&WebviewWindow)->Result<PiObservationStatus>{
    let (host,w)=live_target::owner(window,true)?;
    let (request,context)=host.start_pi(w,Instant::now())?;
    let _reservation=Reservation{host:host.clone(),request};
    if !host.verify_pi_context(w,&context).await?{return Err("native Pi checkout changed")}
    same_owner(window,&host,request,&context)?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    let picker=window.dialog().file().set_title("Select candidate Pi executable").set_can_create_directories(false);
    #[cfg(any(windows,target_os="macos"))]
    let picker=picker.set_parent(window);
    picker.pick_file(move|path|{let _=tx.send(path);});
    let picked=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),rx).await
        .map_err(|_|"native Pi selection expired")?.map_err(|_|"native Pi selection closed")?;
    let Some(file)=picked else{return host.pi_status(w).await};
    same_owner(window,&host,request,&context)?;
    let path=file.into_path().map_err(|_|"native Pi file path unavailable")?;
    let selected=capture_file(path).await?;
    if !host.verify_pi_context(w,&context).await?{return Err("native Pi checkout changed")}
    same_owner(window,&host,request,&context)?;
    let identity=selected.identity();
    let text=selected.native_confirmation().map_err(|_|"native Pi display unavailable")?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    window.dialog().message(text).title("Observe candidate only").kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Observe only".into(),"Cancel".into())).parent(window)
        .show(move|approved|{let _=tx.send(approved);});
    let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),rx).await
        .map_err(|_|"native Pi confirmation expired")?.map_err(|_|"native Pi confirmation closed")?;
    if !approved{return host.pi_status(w).await}
    same_owner(window,&host,request,&context)?;
    let selected=recheck_file(selected).await?;
    if !host.verify_pi_context(w,&context).await?{return Err("native Pi checkout changed")}
    same_owner(window,&host,request,&context)?;
    let selected=recheck_file(selected).await?;
    same_owner(window,&host,request,&context)?;
    host.approve_pi(NativeDecision{request,selected:identity},context,selected,Instant::now())
}

// No path/account/identity/permissions input. The genuine focused packaged
// preview window owns the picker and separate explicit native decision.
#[tauri::command]
pub(crate) async fn preview_observe_pi_executable(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{
    let result=observe_only(&window).await;
    // An unrelated window cannot emit this diagnostic by invoking the command.
    if live_target::owner(&window,false).is_ok(){
        let event=match &result{
            Ok(status) if status.observed=>crate::diagnostics::DiagnosticEvent::PiObservationSucceeded,
            Ok(_)=>crate::diagnostics::DiagnosticEvent::PiObservationCancelled,
            Err(_)=>crate::diagnostics::DiagnosticEvent::PiObservationFailed,
        };
        let app=window.app_handle().clone();
        tauri::async_runtime::spawn(async move{let _=crate::diagnostics::record_diagnostic_event(app,event).await;});
    }
    result.map_err(str::to_owned)
}
#[tauri::command]
pub(crate) async fn preview_pi_executable_status(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{
    let (host,w)=live_target::owner(&window,false)?;
    let status=host.pi_status(w).await?;
    let (current,generation)=live_target::owner(&window,false)?;
    if current.owner!=host.owner||generation!=w{return Err("native Pi window changed".into())}
    Ok(status)
}
#[tauri::command]
pub(crate) async fn preview_revoke_pi_executable(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{
    let (host,w)=live_target::owner(&window,false)?;
    host.revoke_pi(w)?;
    let app=window.app_handle().clone();
    tauri::async_runtime::spawn(async move{let _=crate::diagnostics::record_diagnostic_event(app,
        crate::diagnostics::DiagnosticEvent::PiObservationRevoked).await;});
    // A concurrent new observation cannot be returned by the old revoke.
    let status=PiObservationStatus::empty(false);
    let (current,generation)=live_target::owner(&window,false)?;
    if current.owner!=host.owner||generation!=w{return Err("native Pi window changed".into())}
    Ok(status)
}

#[cfg(test)]
mod tests{
    use super::*;
    use super::super::live_target::tests::{fixture,prepare_fixture};
    use crate::extensions::broker::harness_selection::tests::write_fixture;
    #[tokio::test]
    async fn pi_selection_real_local_checkout_file_observation_revocation_and_stale_receipt(){
        let (_tmp,repo,linked,_)=fixture().await;
        let file=repo.parent().unwrap().join("selected-pi");write_fixture(&file,b"opaque candidate only");
        let host=HostContexts::default();let w=host.open_window().unwrap();
        assert!(host.start_pi(w,Instant::now()).is_err());prepare_fixture(&host,w,&repo).await;
        let (r,context)=host.start_pi(w,Instant::now()).unwrap();
        let selected=ObservedExecutable::capture(&file).unwrap();let identity=selected.identity();
        assert!(host.verify_pi_context(w,&context).await.unwrap());
        let status=host.approve_pi(NativeDecision{request:r,selected:identity},context,selected,Instant::now()).unwrap();
        assert!(status.observed&&!status.connection_authorized&&!status.execution_authorized&&!status.provider_account_verified&&!status.signed_profile_verified);
        let raw=serde_json::to_string(&status).unwrap();assert!(!raw.contains(file.to_str().unwrap()));
        assert!(host.pi_status(w).await.unwrap().observed);
        let old=host.snapshot_pi(w,Instant::now()).unwrap().unwrap();
        host.revoke_live(w).unwrap();prepare_fixture(&host,w,&linked).await;
        let (r,context)=host.start_pi(w,Instant::now()).unwrap();
        let selected=ObservedExecutable::capture(&file).unwrap();let identity=selected.identity();
        host.approve_pi(NativeDecision{request:r,selected:identity},context,selected,Instant::now()).unwrap();
        assert!(!host.finish_pi(w,&old,true,Instant::now()).unwrap().observed);
        assert!(host.pi_status(w).await.unwrap().observed);
        host.revoke_pi(w).unwrap();assert!(!host.pi_status(w).await.unwrap().observed);
        host.retire_window(w).unwrap();assert!(host.pi_status(w).await.is_err());
    }
    #[tokio::test]
    async fn pi_selection_native_decision_cannot_rebind_or_survive_file_mutation(){
        let (_tmp,repo,_,_)=fixture().await;
        let root=repo.parent().unwrap();let file=root.join("selected-pi");let sibling=root.join("other-pi");
        write_fixture(&file,b"opaque");write_fixture(&sibling,b"opaque");
        let host=HostContexts::default();let w=host.open_window().unwrap();prepare_fixture(&host,w,&repo).await;
        let (r,context)=host.start_pi(w,Instant::now()).unwrap();
        let selected=ObservedExecutable::capture(&file).unwrap();let other=ObservedExecutable::capture(&sibling).unwrap();
        assert!(host.approve_pi(NativeDecision{request:r,selected:other.identity()},Arc::clone(&context),selected,Instant::now()).is_err());
        let selected=ObservedExecutable::capture(&file).unwrap();let identity=selected.identity();
        host.approve_pi(NativeDecision{request:r,selected:identity},context,selected,Instant::now()).unwrap();
        write_fixture(&file,b"changed");assert!(!host.pi_status(w).await.unwrap().observed);
        write_fixture(&file,b"opaque");assert!(!host.pi_status(w).await.unwrap().observed);
        let (next,next_context)=host.start_pi(w,Instant::now()).unwrap();
        host.abandon_pi(r);assert!(host.require_pi_request(next,&next_context,Instant::now()).is_ok());
        host.retire_window(w).unwrap();assert!(host.require_pi_request(next,&next_context,Instant::now()).is_err());
    }
}
