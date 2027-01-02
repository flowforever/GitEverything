//! Preview-only native local context preparation. Native user folder picker
//! and separate confirmation, no caller paths/accounts or provider authority.
//! Reuse a cached fixed Git read executable; no network or user commands.
//! Nothing persists across app restart or window destruction.
use super::{HostContexts,WindowGeneration};
use crate::extensions::broker::{
    git_identity::{canonical_directory,ExactDirectory},git_read::verify_object,VerifiedContext,
};
use crate::git::runner::{run_git_broker_read,BrokerGitRead};
use serde::Serialize;
use std::{path::{Path,PathBuf},sync::{Arc,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
use tauri::{Manager,WebviewWindow};
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use uuid::Uuid;

const PICK_TTL:Duration=Duration::from_secs(120);
const TARGET_TTL:Duration=Duration::from_secs(600);
const IO_TTL:Duration=Duration::from_secs(8);
const MAX_COMMIT:usize=64*1024;
type Result<T>=std::result::Result<T,&'static str>;
pub(crate) mod status_capture;
pub(crate) mod core_repo_context;
pub(in crate::extensions::broker) mod user_mode_files;
pub(in crate::extensions::broker) mod user_mode_core_reads;

#[derive(Clone,PartialEq,Eq)]
enum LocalAccount{
    #[cfg(unix)] Unix{uid:u32,gid:u32},
    #[cfg(windows)] Windows{user:String,logon:String,session:u32},
}
impl LocalAccount{
    fn current()->Result<Self>{
        #[cfg(unix)]{
            // SAFETY: query actual process credentials; no environment/user lookup.
            let (uid,gid,euid,egid)=unsafe{(libc::getuid(),libc::getgid(),libc::geteuid(),libc::getegid())};
            if uid==0||uid!=euid||gid!=egid{return Err("native local account unavailable")}
            Ok(Self::Unix{uid,gid})
        }
        #[cfg(windows)]{
            let (user,logon,session)=crate::extensions::broker::windows_companion_identity::current_host_principal()?;
            Ok(Self::Windows{user,logon,session})
        }
    }
    fn display(&self)->String{
        match self{
            #[cfg(unix)] Self::Unix{uid,gid}=>format!("Local OS account UID {uid}, GID {gid}"),
            #[cfg(windows)] Self::Windows{user,session,..}=>format!("Local Windows account {user} (session {session})"),
        }
    }
}
fn local_path(raw:Vec<u8>)->Result<PathBuf>{
    let s=std::str::from_utf8(&raw).map_err(|_|"native Git path invalid")?.trim_end_matches(['\r','\n']);
    if s.is_empty()||s.chars().any(char::is_control){return Err("native Git path invalid")}
    canonical_directory(Path::new(s)).map_err(|_|"native Git path changed")
}
fn head_reply(raw:Vec<u8>,len:usize)->Result<String>{
    let s=std::str::from_utf8(&raw).map_err(|_|"native revision invalid")?.trim_end_matches(['\r','\n']);
    if !matches!(len,40|64)||s.len()!=len||!s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)){
        return Err("native revision invalid")
    }
    Ok(s.to_owned())
}
async fn read(dir:&ExactDirectory,op:BrokerGitRead<'_>,limit:usize)->Result<Vec<u8>>{
    dir.verify().map_err(|_|"native checkout replaced")?;
    let raw=run_git_broker_read(dir.path(),op,limit,IO_TTL).await.map_err(|_|"native local Git proof unavailable")?;
    dir.verify().map_err(|_|"native checkout replaced")?;
    Ok(raw)
}
struct LocalTarget{
    account:LocalAccount,checkout:ExactDirectory,common:ExactDirectory,gitdir:ExactDirectory,
    head:String,repository:Uuid,worktree:Uuid,
}
impl LocalTarget{
    async fn capture(path:&Path)->Result<Self>{
        let account=LocalAccount::current()?;
        let checkout=ExactDirectory::capture(path).map_err(|_|"native checkout invalid")?;
        let top=local_path(read(&checkout,BrokerGitRead::TopLevel,4096).await?)?;
        if top!=checkout.path(){return Err("select the exact Git checkout root")}
        let common=ExactDirectory::capture(&local_path(read(&checkout,BrokerGitRead::CommonDir,4096).await?)?)
            .map_err(|_|"native common directory invalid")?;
        let gitdir=ExactDirectory::capture(&local_path(read(&checkout,BrokerGitRead::GitDir,4096).await?)?)
            .map_err(|_|"native worktree Git directory invalid")?;
        let format=read(&checkout,BrokerGitRead::ObjectFormat,64).await?;
        let len=match format.as_slice(){b"sha1\n"|b"sha1\r\n"=>40,b"sha256\n"|b"sha256\r\n"=>64,_=>return Err("native object format unavailable")};
        let head=head_reply(read(&checkout,BrokerGitRead::HeadCommit,128).await?,len)?;
        let t=Self{account,checkout,common,gitdir,head,repository:Uuid::new_v4(),worktree:Uuid::new_v4()};
        t.verify().await?;Ok(t)
    }
    async fn verify(&self)->Result<()>{
        let check=||{
            if LocalAccount::current()?!=self.account{return Err("native local account changed")}
            for dir in [&self.checkout,&self.common,&self.gitdir]{dir.verify().map_err(|_|"native Git directory replaced")?;}
            Ok(())
        };
        check()?;
        let top=local_path(read(&self.checkout,BrokerGitRead::TopLevel,4096).await?)?;
        let common=local_path(read(&self.checkout,BrokerGitRead::CommonDir,4096).await?)?;
        let gitdir=local_path(read(&self.checkout,BrokerGitRead::GitDir,4096).await?)?;
        if top!=self.checkout.path()||common!=self.common.path()||gitdir!=self.gitdir.path(){return Err("native checkout mapping changed")}
        let format=read(&self.checkout,BrokerGitRead::ObjectFormat,64).await?;
        let len=match format.as_slice(){b"sha1\n"|b"sha1\r\n"=>40,b"sha256\n"|b"sha256\r\n"=>64,_=>return Err("native object format unavailable")};
        if head_reply(read(&self.checkout,BrokerGitRead::HeadCommit,128).await?,len)?!=self.head{return Err("native checkout HEAD changed")}
        let raw=read(&self.checkout,BrokerGitRead::Object(&self.head),MAX_COMMIT+130).await?;
        verify_object(raw,&self.head,"commit",MAX_COMMIT).map_err(|_|"native commit proof invalid")?;
        if head_reply(read(&self.checkout,BrokerGitRead::HeadCommit,128).await?,len)?!=self.head{return Err("native checkout HEAD changed")}
        // Repeat the mapping after object proof too. Retained native handles
        // make replacement observable at boundaries; this is not an atomic
        // filesystem snapshot or a process sandbox.
        if local_path(read(&self.checkout,BrokerGitRead::TopLevel,4096).await?)?!=self.checkout.path()||
            local_path(read(&self.checkout,BrokerGitRead::CommonDir,4096).await?)?!=self.common.path()||
            local_path(read(&self.checkout,BrokerGitRead::GitDir,4096).await?)?!=self.gitdir.path(){return Err("native checkout mapping changed")}
        check()
    }
    fn summary(&self)->Result<String>{
        fn display_path(path:&Path)->Result<&str>{
            path.to_str().filter(|s|!s.is_empty()&&s.len()<=1024&&!s.chars().any(char::is_control))
                .ok_or("native checkout display unavailable")
        }
        Ok(format!("Prepare this exact local checkout for a future user-started companion?\n\nAccount: {}\nCheckout: {}\nGit common directory: {}\nWorktree Git directory: {}\nRevision: {}\n\nThis is local context selection only. No provider account is verified, no connection or data access is granted, and no process is launched. The selection expires in 10 minutes or when this window closes.",
            self.account.display(),display_path(self.checkout.path())?,display_path(self.common.path())?,display_path(self.gitdir.path())?,self.head))
    }
}
#[derive(Clone,Copy,PartialEq,Eq)]
struct Request{window:WindowGeneration,nonce:Uuid,expires:Instant}
// Prepared checkout observations are private and affine. Losing the current
// native generation invalidates every outstanding async verification, even
// while a retained checkout descriptor still exists. This latch is local
// context retirement only, never a provider abort or terminal acknowledgement.
struct Active{window:WindowGeneration,generation:u64,session:Uuid,context:VerifiedContext,target:Arc<LocalTarget>,expires:Instant,
    retired:Arc<AtomicBool>}
impl Drop for Active{
    fn drop(&mut self){self.retired.store(true,Ordering::Release);}
}
pub(super) struct PreparedObservation{
    window:WindowGeneration,generation:u64,session:Uuid,context:VerifiedContext,target:Arc<LocalTarget>,
    expires:Instant,retired:Arc<AtomicBool>,
}
impl PreparedObservation{
    fn live(&self,now:Instant)->bool{!self.retired.load(Ordering::Acquire)&&now<self.expires}
    fn matches(&self,active:&Active)->bool{
        self.window==active.window&&self.generation==active.generation&&self.session==active.session&&
            self.context==active.context&&self.expires==active.expires&&
            Arc::ptr_eq(&self.target,&active.target)&&Arc::ptr_eq(&self.retired,&active.retired)
    }
    // Metadata-only Pi selection; no path, provider account or session
    // handle is serialized to the renderer.
    pub(super) fn expiry(&self)->Instant{self.expires}
    /// Native local-user lane only; never serialized into a renderer claim.
    pub(super) fn local_checkout(&self)->&Path{self.target.checkout.path()}
    pub(super) fn local_verified_context(&self)->&VerifiedContext{&self.context}
    pub(super) fn local_identity_current(&self)->bool{
        self.live(Instant::now())&&LocalAccount::current().is_ok_and(|a|a==self.target.account)&&
            [&self.target.checkout,&self.target.common,&self.target.gitdir].iter().all(|dir|dir.verify().is_ok())
    }
    pub(super) fn is_current(&self,state:&LiveState,window:WindowGeneration,now:Instant)->bool{
        self.window==window&&self.live(now)&&state.active.as_ref().is_some_and(|a|self.matches(a))
    }
    async fn verify_for_pi(&self)->bool{
        self.live(Instant::now())&&self.target.verify().await.is_ok()&&self.live(Instant::now())
    }
    async fn verify(self)->CheckedObservation{
        let proved=self.live(Instant::now())&&self.target.verify().await.is_ok()&&self.live(Instant::now());
        if proved{CheckedObservation::Verified(self)}else{CheckedObservation::Invalid(self)}
    }
}
// Only the fixed local verification above produces this one-shot result.
// A renderer/adapter approval flag cannot substitute for the actual proof.
enum CheckedObservation{Verified(PreparedObservation),Invalid(PreparedObservation)}
#[cfg(test)]
impl CheckedObservation{
    fn observation(&self)->&PreparedObservation{
        match self{Self::Verified(v)|Self::Invalid(v)=>v}
    }
}
#[derive(Default)]
pub(super) struct LiveState{pending:Option<Request>,active:Option<Active>,status:status_capture::StatusSlot}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ContextStatus{
    prepared:bool,expires_in_seconds:u64,provider_account_verified:bool,connection_authorized:bool,production_authority:bool,
}
impl ContextStatus{
    fn none()->Self{Self{prepared:false,expires_in_seconds:0,provider_account_verified:false,connection_authorized:false,production_authority:false}}
    fn prepared(expiry:Instant,now:Instant)->Self{Self{prepared:true,expires_in_seconds:expiry.saturating_duration_since(now).as_secs(),
        provider_account_verified:false,connection_authorized:false,production_authority:false}}
}
impl HostContexts{
    fn start_live(&self,window:WindowGeneration,now:Instant)->Result<Request>{
        let mut s=self.state.lock().map_err(|_|"native context unavailable")?;
        if s.window!=Some(window){return Err("native window stale")}
        if s.live.pending.is_some_and(|p|p.expires<=now){s.live.pending=None;}
        if s.live.active.as_ref().is_some_and(|p|p.expires<=now){s.live.active=None;s.observations=super::pi_selection::ObservationSlots::default();}
        if s.live.pending.is_some()||s.live.active.is_some(){return Err("revoke the current native context first")}
        let request=Request{window,nonce:Uuid::new_v4(),expires:now.checked_add(PICK_TTL).ok_or("native context deadline unavailable")?};
        s.live.pending=Some(request);Ok(request)
    }
    fn require_live_request(&self,r:Request,now:Instant)->Result<()>{
        let s=self.state.lock().map_err(|_|"native context unavailable")?;
        if s.window!=Some(r.window)||s.live.pending!=Some(r)||r.expires<=now{return Err("native context request stale")}
        Ok(())
    }
    fn abandon_live(&self,r:Request){
        if let Ok(mut s)=self.state.lock(){if s.live.pending==Some(r){s.live.pending=None;}}
    }
    fn approve_live(&self,r:Request,target:LocalTarget,now:Instant)->Result<ContextStatus>{
        let mut s=self.state.lock().map_err(|_|"native context unavailable")?;
        if s.window!=Some(r.window)||s.live.pending!=Some(r)||r.expires<=now||s.live.active.is_some(){return Err("native context request stale")}
        let generation=Self::next(&mut s).map_err(|_|"native context generation exhausted")?;
        let expiry=now.checked_add(TARGET_TTL).ok_or("native context deadline unavailable")?;
        // Native opaque repo/worktree IDs only; the selected immutable HEAD
        // is both sides of this local snapshot, not an inferred MR/base.
        let context=VerifiedContext::verified(target.repository.to_string(),Some(target.worktree.to_string()),None,
            target.head.clone(),target.head.clone(),generation).map_err(|_|"native immutable context unavailable")?;
        s.live.pending=None;
        s.observations=super::pi_selection::ObservationSlots::default();
        s.live.active=Some(Active{window:r.window,generation,session:Uuid::new_v4(),context,target:Arc::new(target),expires:expiry,
            retired:Arc::new(AtomicBool::new(false))});
        Ok(ContextStatus::prepared(expiry,now))
    }
    pub(super) fn revoke_live(&self,window:WindowGeneration)->Result<()>{
        let mut s=self.state.lock().map_err(|_|"native context unavailable")?;
        if s.window!=Some(window){return Err("native window stale")}
        s.live=LiveState::default();s.observations=super::pi_selection::ObservationSlots::default();Ok(())
    }
    // The native window owns this one-generation observation, not an IPC
    // argument, a provider account or a path from renderer. The actual
    // account/checkout/head are independently rechecked outside the lock.
    pub(super) fn observe_live(&self,window:WindowGeneration,now:Instant)->Result<Option<PreparedObservation>>{
        let mut s=self.state.lock().map_err(|_|"native context unavailable")?;
        if s.window!=Some(window){return Err("native window stale")}
        let Some(a)=s.live.active.as_ref()else{return Ok(None)};
        if a.expires<=now{s.live.active=None;s.observations=super::pi_selection::ObservationSlots::default();return Ok(None)}
        if a.window!=window{return Err("native window stale")}
        Ok(Some(PreparedObservation{window,generation:a.generation,session:a.session,context:a.context.clone(),
            target:Arc::clone(&a.target),expires:a.expires,retired:Arc::clone(&a.retired)}))
    }
    // Reconcile the exact observation under the native owner lock. An old
    // verification can neither publish the successor nor retire it after an
    // error. No account/checkout/session IDs or permission leave this boundary.
    fn finish_live_observation(&self,check:CheckedObservation,now:Instant)->Result<ContextStatus>{
        let (observation,proved)=match check{CheckedObservation::Verified(v)=>(v,true),CheckedObservation::Invalid(v)=>(v,false)};
        let mut s=self.state.lock().map_err(|_|"native context unavailable")?;
        if s.window!=Some(observation.window){return Err("native window stale")}
        let Some(a)=s.live.active.as_ref().filter(|a|observation.matches(a))else{return Ok(ContextStatus::none())};
        if !proved||!observation.live(now)||a.expires.saturating_duration_since(now).as_secs()==0{
            s.live.active=None;s.observations=super::pi_selection::ObservationSlots::default();return Ok(ContextStatus::none())
        }
        Ok(ContextStatus::prepared(a.expires,now))
    }
    // An exact failed async proof retires only that old context generation,
    // never a replacement; revoke and app/window loss invalidate Pi too.
    pub(super) async fn verify_pi_context(&self,w:WindowGeneration,observed:&PreparedObservation)->Result<bool>{
        let proved=observed.verify_for_pi().await;
        let now=Instant::now();
        let mut s=self.state.lock().map_err(|_|"native context unavailable")?;
        if s.window!=Some(w){return Err("native window stale")}
        let Some(a)=s.live.active.as_ref().filter(|a|observed.matches(a))else{return Ok(false)};
        if !proved||!observed.live(now)||a.expires.saturating_duration_since(now).as_secs()==0{
            s.live.active=None;s.observations=super::pi_selection::ObservationSlots::default();return Ok(false)
        }
        Ok(true)
    }
    async fn live_status(&self,window:WindowGeneration)->Result<ContextStatus>{
        let Some(observation)=self.observe_live(window,Instant::now())?else{return Ok(ContextStatus::none())};
        let check=observation.verify().await;
        self.finish_live_observation(check,Instant::now())
    }
}
struct Reservation{host:HostContexts,request:Request}
impl Drop for Reservation{fn drop(&mut self){self.host.abandon_live(self.request)}}
fn packaged_origin(url:&tauri::Url,http_form:bool,https:bool)->bool{
    if !url.username().is_empty()||url.password().is_some(){return false}
    if http_form{
        url.scheme()==(if https{"https"}else{"http"})&&url.host_str()==Some("tauri.localhost")&&
            url.port_or_known_default()==Some(if https{443}else{80})
    }else{
        url.scheme()=="tauri"&&url.host_str()==Some("localhost")&&url.port().is_none()
    }
}
pub(super) fn owner(window:&WebviewWindow,focus:bool)->Result<(HostContexts,WindowGeneration)>{
    if !crate::app_identity::REFACTOR_PREVIEW{return Err("native companion context is preview main-window only");}
    native_window_owner(window,focus,"native companion context is preview main-window only")
}
/// Separate ordinary user-mode installed App path; never widens owner()
/// for strict/Preview commands. Stable requires the compile-time fixed
/// bundle policy. Actual activation still rehashes held worker resources.
fn user_mode_owner(window:&WebviewWindow,focus:bool)->Result<(HostContexts,WindowGeneration)>{
    if !crate::app_identity::REFACTOR_PREVIEW&&
        !crate::extensions::broker::worker_activation::user_mode::stable_build_available(&window.app_handle().config().identifier){
        return Err("user-mode installed app build unavailable");
    }
    native_window_owner(window,focus,"native user-mode context requires main window")
}
pub(super) fn settings_owner(window:&WebviewWindow,focus:bool)->Result<(HostContexts,WindowGeneration)>{
    if !super::settings_surface::settings_surface_build_available(&window.app_handle().config().identifier){return Err("Settings assistant application identity unavailable")}
    native_window_owner(window,focus,"Settings assistant requires the packaged main window")
}
fn native_window_owner(window:&WebviewWindow,focus:bool,window_error:&'static str)->Result<(HostContexts,WindowGeneration)>{
    if window.label()!="main"||!window.is_visible().unwrap_or(false)||(focus&&!window.is_focused().unwrap_or(false)){
        return Err(window_error)
    }
    let config=window.app_handle().config();
    let https=config.app.windows.iter().find(|w|w.label=="main").is_some_and(|w|w.use_https_scheme);
    let url=window.url().map_err(|_|"native window origin unavailable")?;
    if !packaged_origin(&url,cfg!(any(windows,target_os="android")),https){return Err("native context requires packaged local app origin")}
    let state=window.app_handle().try_state::<HostContexts>().ok_or("native context unavailable")?;
    let host=(*state).clone();
    let generation=host.current_window().ok_or("native window unavailable")?;
    Ok((host,generation))
}
/// Separate local-user build policy, not the strict signed/Preview owner.
/// Stable requires canonical compiled application identity and an explicit
/// verified build-time opt-in; runtime environment cannot enable it.
fn local_user_build_policy(preview:bool,identifier:&str,stable_flag:Option<&str>)->bool{
    if preview{identifier==crate::app_identity::REFACTOR_PREVIEW_IDENTIFIER}
    else{identifier==crate::app_identity::FORK_STABLE_IDENTIFIER&&stable_flag==Some("1")}
}
pub(crate) fn local_user_build_enabled()->bool{
    local_user_build_policy(crate::app_identity::REFACTOR_PREVIEW,crate::app_identity::APP_IDENTIFIER,option_env!("GITDESKTOP_USER_LOCAL_HARNESS"))
}
pub(super) fn owner_local(window:&WebviewWindow,focus:bool)->Result<(HostContexts,WindowGeneration)>{
    if !local_user_build_enabled()||window.label()!="main"||
        !window.is_visible().unwrap_or(false)||(focus&&!window.is_focused().unwrap_or(false)){
        return Err("native local Harness main-window build unavailable")
    }
    let config=window.app_handle().config();
    if config.identifier!=crate::app_identity::APP_IDENTIFIER{return Err("native local Harness application identity mismatch")}
    let https=config.app.windows.iter().find(|w|w.label=="main").is_some_and(|w|w.use_https_scheme);
    let url=window.url().map_err(|_|"native window origin unavailable")?;
    if !packaged_origin(&url,cfg!(any(windows,target_os="android")),https){return Err("native context requires packaged local app origin")}
    let state=window.app_handle().try_state::<HostContexts>().ok_or("native context unavailable")?;
    let host=(*state).clone();
    let generation=host.current_window().ok_or("native window unavailable")?;
    Ok((host,generation))
}
#[derive(Clone,Copy,PartialEq,Eq)]
enum ContextLane{Strict,UserMode,LocalUser}
fn context_owner(window:&WebviewWindow,focus:bool,lane:ContextLane)->Result<(HostContexts,WindowGeneration)>{
    match lane{ContextLane::Strict=>owner(window,focus),ContextLane::UserMode=>user_mode_owner(window,focus),ContextLane::LocalUser=>owner_local(window,focus)}
}
fn same_owner(window:&WebviewWindow,host:&HostContexts,request:Request,lane:ContextLane)->Result<()>{
    let (current,w)=context_owner(window,false,lane)?;
    if current.owner!=host.owner||w!=request.window{return Err("native window changed")}
    host.require_live_request(request,Instant::now())
}
#[tauri::command]
pub(crate) async fn preview_prepare_companion_context(window:WebviewWindow)->std::result::Result<ContextStatus,String>{
    prepare_context(window,ContextLane::Strict,None).await
}
#[tauri::command]
pub(crate) async fn user_local_prepare_context(window:WebviewWindow)->std::result::Result<ContextStatus,String>{
    prepare_context(window,ContextLane::LocalUser,None).await
}
pub(in crate::extensions::broker) async fn prepare_user_mode_context(window:WebviewWindow,hold:Arc<AtomicBool>)->std::result::Result<ContextStatus,String>{
    prepare_context(window,ContextLane::UserMode,Some(hold)).await
}
async fn prepare_context(window:WebviewWindow,lane:ContextLane,hold:Option<Arc<AtomicBool>>)->std::result::Result<ContextStatus,String>{
    let live=||!hold.as_ref().is_some_and(|signal|signal.load(Ordering::Acquire));
    if !live(){return Err("native context request cancelled".into());}
    let physical=if lane==ContextLane::LocalUser{Some(super::user_local::PickerGuard::take()?)}else{None};
    let (host,w)=context_owner(&window,true,lane)?;
    let request=host.start_live(w,Instant::now())?;
    let _reservation=Reservation{host:host.clone(),request};
    let (tx,rx)=tokio::sync::oneshot::channel();
    let picker=window.dialog().file().set_title("Select exact local companion checkout").set_can_create_directories(false);
    #[cfg(any(windows,target_os="macos"))]
    let picker=picker.set_parent(&window);
    let picker_hold=hold.clone();let physical_hold=physical.clone();
    picker.pick_folder(move|path|{let _held=(picker_hold,physical_hold);let _=tx.send(path);});
    let picked=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),rx).await
        .map_err(|_|"native checkout selection expired")?.map_err(|_|"native checkout selection closed")?;
    let Some(file)=picked else{return Ok(ContextStatus::none())};
    if !live(){return Err("native context request cancelled".into());}
    same_owner(&window,&host,request,lane)?;
    let path=file.into_path().map_err(|_|"native checkout path unavailable")?;
    let target=LocalTarget::capture(&path).await?;
    if !live(){return Err("native context request cancelled".into());}
    same_owner(&window,&host,request,lane)?;
    let text=target.summary()?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    let confirm_hold=hold.clone();let physical_hold=physical.clone();
    window.dialog().message(text).title("Prepare local companion context").kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Prepare only".into(),"Cancel".into())).parent(&window)
        .show(move|approved|{let _held=(confirm_hold,physical_hold);let _=tx.send(approved);});
    let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),rx).await
        .map_err(|_|"native context confirmation expired")?.map_err(|_|"native context confirmation closed")?;
    if !approved{return Ok(ContextStatus::none())}
    if !live(){return Err("native context request cancelled".into());}
    same_owner(&window,&host,request,lane)?;
    target.verify().await?;
    if !live(){return Err("native context request cancelled".into());}
    same_owner(&window,&host,request,lane)?;
    let status=host.approve_live(request,target,Instant::now()).map_err(str::to_owned)?;
    crate::extensions::broker::worker_activation::user_mode::actions::invalidate_window(&window);
    Ok(status)
}
#[tauri::command]
pub(crate) async fn preview_companion_context_status(window:WebviewWindow)->std::result::Result<ContextStatus,String>{
    let (host,w)=owner(&window,false)?;
    let status=host.live_status(w).await?;
    let (current,generation)=owner(&window,false)?;
    if current.owner!=host.owner||generation!=w{return Err("native window changed".into())}
    Ok(status)
}
#[tauri::command]
pub(crate) async fn preview_revoke_companion_context(window:WebviewWindow)->std::result::Result<ContextStatus,String>{
    let (host,w)=owner(&window,false)?;
    host.revoke_live(w)?;
    if let Some(broker)=window.app_handle().try_state::<crate::extensions::broker::worker_activation::executable::native_broker::NativeInvocationBroker>(){
        broker.retire_context();
    }
    crate::extensions::broker::worker_activation::user_mode::actions::invalidate_window(&window);
    Ok(ContextStatus::none())
}

#[tauri::command]
pub(crate) async fn user_local_context_status(window:WebviewWindow)->std::result::Result<ContextStatus,String>{
    let (host,w)=owner_local(&window,false)?;
    let status=host.live_status(w).await?;
    let (current,generation)=owner_local(&window,false)?;
    if current.owner!=host.owner||generation!=w{return Err("native window changed".into())}
    Ok(status)
}
#[tauri::command]
pub(crate) async fn user_local_revoke_context(window:WebviewWindow)->std::result::Result<ContextStatus,String>{
    let (host,w)=owner_local(&window,false)?;
    host.revoke_live(w)?;
    crate::extensions::broker::worker_activation::user_mode::actions::invalidate_window(&window);
    Ok(ContextStatus::none())
}

#[cfg(test)]
pub(super) mod tests{
    use super::*;
    use crate::git::runner::{run_git,TEST_GIT_HANG_GUARD};
    #[test]
    fn local_user_build_policy_never_uses_foreign_or_unpinned_stable_identity(){
        use crate::app_identity::{FORK_STABLE_IDENTIFIER,REFACTOR_PREVIEW_IDENTIFIER};
        assert!(local_user_build_policy(true,REFACTOR_PREVIEW_IDENTIFIER,None));
        assert!(local_user_build_policy(false,FORK_STABLE_IDENTIFIER,Some("1")));
        for flag in [None,Some("0"),Some("true")]{assert!(!local_user_build_policy(false,FORK_STABLE_IDENTIFIER,flag));}
        assert!(!local_user_build_policy(false,"com.thebguy.gitdesktop",Some("1")));
        assert!(!local_user_build_policy(true,FORK_STABLE_IDENTIFIER,Some("1")));
    }
    use std::fs;
    async fn git(path:&Path,args:&[&str])->String{
        run_git(Some(path.to_str().unwrap()),args,TEST_GIT_HANG_GUARD).await.unwrap()
            .stdout_lossy().trim_end().into()
    }
    pub(in crate::extensions::broker::harness_selection::host_context) async fn fixture()->(tempfile::TempDir,PathBuf,PathBuf,String){
        let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();
        let repo=root.join("repo");fs::create_dir(&repo).unwrap();
        git(&repo,&["init","-q","-b","main"]).await;
        git(&repo,&["config","user.name","Synthetic fixture"]).await;
        git(&repo,&["config","user.email","fixture@example.test"]).await;
        git(&repo,&["config","commit.gpgSign","false"]).await;
        git(&repo,&["commit","--allow-empty","-qm","initial"]).await;
        let head=git(&repo,&["rev-parse","HEAD"]).await;
        git(&repo,&["worktree","add","--detach","../linked",&head]).await;
        let linked=root.join("linked");
        (tmp,repo,linked,head)
    }
    pub(in crate::extensions::broker::harness_selection::host_context) async fn prepare_fixture(host:&HostContexts,w:WindowGeneration,path:&Path){
        let r=host.start_live(w,Instant::now()).unwrap();
        host.approve_live(r,LocalTarget::capture(path).await.unwrap(),Instant::now()).unwrap();
    }

    #[tokio::test]
    async fn mr_toolbar_match_is_exact_checkout_and_head_only(){
        let (_temp,repo,linked,head)=fixture().await;
        let host=HostContexts::default();let window=host.open_window().unwrap();
        prepare_fixture(&host,window,&linked).await;
        let observation=host.observe_live(window,Instant::now()).unwrap().unwrap();
        let target=WorkerTargetLease{host,window,observation};
        assert!(target.matches_checkout(linked.to_str().unwrap(),&head));
        #[cfg(windows)]
        assert!(target.matches_checkout(dunce::simplified(&linked).to_str().unwrap(),&head));
        assert!(!target.matches_checkout(repo.to_str().unwrap(),&head));
        assert!(!target.matches_checkout(linked.to_str().unwrap(),&"0".repeat(head.len())));
        target.fixture_retire_user_mode_owner();
        assert!(target.confirm_current_head_generation().is_err());
    }
    #[tokio::test]
    async fn live_target_native_exact_linked_checkout_commit_and_generation_revocation(){
        let (_tmp,repo,linked,head)=fixture().await;
        let main=LocalTarget::capture(&repo).await.unwrap();
        let target=LocalTarget::capture(&linked).await.unwrap();
        assert_eq!(target.head,head);
        assert_eq!(main.common.path(),target.common.path());
        assert_ne!(main.gitdir.path(),target.gitdir.path());
        assert_ne!(main.checkout.path(),target.checkout.path());
        let host=HostContexts::default();let w=host.open_window().unwrap();
        let r=host.start_live(w,Instant::now()).unwrap();
        let status=host.approve_live(r,target,Instant::now()).unwrap();
        assert!(status.prepared&&!status.provider_account_verified&&!status.connection_authorized&&!status.production_authority);
        assert!(host.live_status(w).await.unwrap().prepared);
        let raw=serde_json::to_value(status).unwrap();
        assert_eq!(raw.as_object().unwrap().len(),5);assert_eq!(raw["connectionAuthorized"],false);
        assert!(!raw.to_string().contains(linked.to_str().unwrap()));
        assert!(host.start_live(w,Instant::now()).is_err());
        // A different immutable HEAD in the exact same linked checkout
        // invalidates context, not just a path change.
        git(&linked,&["commit","--allow-empty","-qm","changed"]).await;
        assert!(!host.live_status(w).await.unwrap().prepared);
        let r2=host.start_live(w,Instant::now()).unwrap();
        host.revoke_live(w).unwrap();
        assert!(host.approve_live(r2,LocalTarget::capture(&linked).await.unwrap(),Instant::now()).is_err());
        let r3=host.start_live(w,Instant::now()).unwrap();
        host.approve_live(r3,LocalTarget::capture(&linked).await.unwrap(),Instant::now()).unwrap();
        host.retire_window(w).unwrap();let w2=host.open_window().unwrap();
        assert!(host.live_status(w).await.is_err());
        assert!(!host.live_status(w2).await.unwrap().prepared);
    }
    #[tokio::test]
    async fn live_target_head_stage_generation_never_rebinds_after_revoke(){
        let(_tmp,repo,linked,_)=fixture().await;let host=HostContexts::default();let window=host.open_window().unwrap();
        prepare_fixture(&host,window,&linked).await;
        let lease=WorkerTargetLease{host:host.clone(),window,observation:host.observe_live(window,Instant::now()).unwrap().unwrap()};
        assert!(lease.confirm_current_head_generation().is_ok());host.revoke_live(window).unwrap();
        assert!(lease.confirm_current_head_generation().is_err());prepare_fixture(&host,window,&repo).await;
        let next=WorkerTargetLease{host:host.clone(),window,observation:host.observe_live(window,Instant::now()).unwrap().unwrap()};
        assert!(next.confirm_current_head_generation().is_ok());assert!(lease.confirm_current_head_generation().is_err());
        host.retire_window(window).unwrap();assert!(next.confirm_current_head_generation().is_err());
    }
    #[tokio::test]
    async fn live_target_observation_retired_before_replacement_never_updates_successor(){
        let (_tmp,repo,linked,_)=fixture().await;
        let host=HostContexts::default();let w=host.open_window().unwrap();
        let r=host.start_live(w,Instant::now()).unwrap();
        host.approve_live(r,LocalTarget::capture(&repo).await.unwrap(),Instant::now()).unwrap();
        let old_ok=host.observe_live(w,Instant::now()).unwrap().unwrap();
        let old_failed=host.observe_live(w,Instant::now()).unwrap().unwrap();
        let old_ok=old_ok.verify().await;
        assert!(matches!(&old_ok,CheckedObservation::Verified(_)));
        host.revoke_live(w).unwrap();
        assert!(!old_ok.observation().live(Instant::now()));
        let old_failed=old_failed.verify().await;
        assert!(matches!(&old_failed,CheckedObservation::Invalid(_)));
        let next=host.start_live(w,Instant::now()).unwrap();
        host.approve_live(next,LocalTarget::capture(&linked).await.unwrap(),Instant::now()).unwrap();
        assert!(!host.finish_live_observation(old_ok,Instant::now()).unwrap().prepared);
        assert!(!host.finish_live_observation(old_failed,Instant::now()).unwrap().prepared);
        let status=host.live_status(w).await.unwrap();
        assert!(status.prepared&&!status.provider_account_verified&&!status.connection_authorized&&!status.production_authority);
        let final_observation=host.observe_live(w,Instant::now()).unwrap().unwrap().verify().await;
        assert!(matches!(&final_observation,CheckedObservation::Verified(_)));
        host.retire_window(w).unwrap();
        assert!(!final_observation.observation().live(Instant::now()));
        assert!(host.finish_live_observation(final_observation,Instant::now()).is_err());
    }
    #[tokio::test]
    async fn live_target_observation_expiry_invalidates_generation_without_provider_terminal(){
        let (_tmp,repo,_,_)=fixture().await;
        let host=HostContexts::default();let w=host.open_window().unwrap();
        let now=Instant::now();let r=host.start_live(w,now).unwrap();
        host.approve_live(r,LocalTarget::capture(&repo).await.unwrap(),now).unwrap();
        let observation=host.observe_live(w,now).unwrap().unwrap().verify().await;
        assert!(matches!(&observation,CheckedObservation::Verified(_)));
        let other=host.observe_live(w,now).unwrap().unwrap().verify().await;
        assert!(matches!(&other,CheckedObservation::Verified(_)));
        assert!(!host.finish_live_observation(observation,now+TARGET_TTL).unwrap().prepared);
        assert!(!other.observation().live(now));
        assert!(!host.finish_live_observation(other,now).unwrap().prepared);
    }

    #[tokio::test]
    async fn live_target_nonroot_path_and_same_path_replacement_denied(){
        let (_tmp,repo,linked,_)=fixture().await;
        let nested=repo.join("nested");fs::create_dir(&nested).unwrap();
        assert!(LocalTarget::capture(&nested).await.is_err());
        let target=LocalTarget::capture(&linked).await.unwrap();
        let renamed=linked.with_file_name("renamed");
        fs::rename(&linked,&renamed).unwrap();fs::create_dir(&linked).unwrap();
        assert!(target.verify().await.is_err());
        #[cfg(unix)]{
            let alias=linked.with_file_name("alias");
            std::os::unix::fs::symlink(&repo,&alias).unwrap();
            assert!(LocalTarget::capture(&alias).await.is_err());
        }
    }
    #[test]
    fn live_target_native_window_expiry_replay_and_packaged_origin_guards(){
        let host=HostContexts::default();let w=host.open_window().unwrap();
        let now=Instant::now();let r=host.start_live(w,now).unwrap();
        assert!(host.require_live_request(r,now).is_ok());
        assert!(host.require_live_request(r,now+PICK_TTL).is_err());
        let next=host.start_live(w,now+PICK_TTL).unwrap();
        assert!(host.require_live_request(r,now+PICK_TTL).is_err());
        host.abandon_live(r);
        assert!(host.require_live_request(next,now+PICK_TTL).is_ok());
        let foreign=HostContexts::default().open_window().unwrap();
        assert!(host.revoke_live(foreign).is_err());
        host.retire_window(w).unwrap();
        assert!(host.require_live_request(next,now+PICK_TTL).is_err());
        let origin=|url:&str,http,https|packaged_origin(&tauri::Url::parse(url).unwrap(),http,https);
        assert!(origin("tauri://localhost/index.html",false,false));
        assert!(origin("https://tauri.localhost/index.html",true,true));
        assert!(origin("http://tauri.localhost/index.html",true,false));
        for url in ["http://localhost:1420/","http://tauri.localhost.evil/","http://tauri.localhost:8080/","http://user@tauri.localhost/","https://tauri.localhost/"]{
            assert!(!origin(url,true,false),"{url}");
        }
        assert!(!origin("tauri://evil/",false,false));
        for invalid in [b"deadbeef".as_slice(),b"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\nother".as_slice()]{
            assert!(head_reply(invalid.to_vec(),40).is_err());
        }
    }
}

// Native Worker target bridge; exact current prepared checkout ONLY. This does
// not mint execution consent or grant an arbitrary renderer-selected context.
pub(in crate::extensions::broker) struct WorkerTargetLease {
    host:HostContexts,
    window:WindowGeneration,
    observation:PreparedObservation,
}
impl WorkerTargetLease {
    pub(in crate::extensions::broker) fn user_mode_prepared(window:&WebviewWindow)->bool{
        let Ok((host,generation))=user_mode_owner(window,false)else{return false;};
        host.observe_live(generation,Instant::now()).ok().flatten().is_some()
    }
    // A renderer's MR path/revision is only a filter on the already
    // consented native checkout. Never open or prepare a renderer path.
    pub(in crate::extensions::broker) fn matches_checkout(&self,path:&str,head:&str)->bool{
        self.display_checkout().is_ok_and(|current|{
            // Windows native directory capture returns a verbatim disk path,
            // while the renderer may use the ordinary DOS spelling. Strip
            // only that prefix; no filesystem open, case folding or alias lookup.
            #[cfg(windows)]
            {dunce::simplified(Path::new(current))==dunce::simplified(Path::new(path))}
            #[cfg(not(windows))]
            {current==path}
        })&&self.context().head()==head
    }
    pub(in crate::extensions::broker) async fn capture_user_mode_matching(window:&WebviewWindow,path:&str,head:&str)->Result<Self>{
        let (host,generation)=user_mode_owner(window,true)?;
        let observation=host.observe_live(generation,Instant::now())?
            .ok_or("prepare the exact native checkout first")?;
        let target=Self{host,window:generation,observation};
        if !target.matches_checkout(path,head){return Err("native checkout does not match the displayed MR revision");}
        target.recheck_policy(window,true).await?;
        Ok(target)
    }
    pub(in crate::extensions::broker) async fn capture(window:&WebviewWindow)->Result<Self>{
        Self::capture_policy(window,false).await
    }
    pub(in crate::extensions::broker) async fn capture_user_mode(window:&WebviewWindow)->Result<Self>{
        Self::capture_policy(window,true).await
    }
    async fn capture_policy(window:&WebviewWindow,user_mode:bool)->Result<Self>{
        let (host,generation)=if user_mode{user_mode_owner(window,true)?}else{owner(window,true)?};
        let observation=host.observe_live(generation,Instant::now())?
            .ok_or("prepare the exact native checkout first")?;
        let target=Self{host,window:generation,observation};
        target.recheck_policy(window,user_mode).await?;
        Ok(target)
    }
    #[cfg(test)]
    pub(in crate::extensions::broker) async fn fixture_user_mode_lease()->(tempfile::TempDir,Self){
        let (temp,_repo,linked,_head)=tests::fixture().await;
        let host=HostContexts::default();let window=host.open_window().unwrap();
        tests::prepare_fixture(&host,window,&linked).await;
        let observation=host.observe_live(window,Instant::now()).unwrap().unwrap();
        (temp,Self{host,window,observation})
    }
    #[cfg(test)]
    pub(in crate::extensions::broker) fn fixture_retire_user_mode_owner(&self){
        self.host.retire_window(self.window).unwrap();
    }
    /// Internal user-mode provider uses the same held owner/generation and
    /// retirement signal. Copying this observation is not a new approval.
    pub(in crate::extensions::broker) fn duplicate_for_user_mode(&self)->Self{
        let observed=&self.observation;
        Self{host:self.host.clone(),window:self.window,observation:PreparedObservation{
            window:observed.window,generation:observed.generation,session:observed.session,
            context:observed.context.clone(),target:observed.target.clone(),
            expires:observed.expires,retired:observed.retired.clone()}}
    }
    pub(in crate::extensions::broker) fn context(&self)->&VerifiedContext {
        &self.observation.context
    }
    pub(in crate::extensions::broker) fn deadline(&self)->Instant {self.observation.expires}
    pub(in crate::extensions::broker) fn display_checkout(&self)->Result<&str>{
        self.observation.target.checkout.path().to_str()
            .filter(|s|!s.is_empty()&&s.len()<=1024&&!s.chars().any(char::is_control))
            .ok_or("native Worker checkout display unavailable")
    }
    /// Exact native generation, not a renderer-supplied owner identifier or grant.
    pub(in crate::extensions::broker) fn window_nonce(&self)->Uuid {self.window.nonce}
    pub(in crate::extensions::broker) async fn recheck(&self,window:&WebviewWindow)->Result<()> {
        self.recheck_policy(window,false).await
    }
    pub(in crate::extensions::broker) async fn recheck_user_mode(&self,window:&WebviewWindow)->Result<()> {
        self.recheck_policy(window,true).await
    }
    async fn recheck_policy(&self,window:&WebviewWindow,user_mode:bool)->Result<()> {
        let (host,generation)=if user_mode{user_mode_owner(window,false)?}else{owner(window,false)?};
        if host.owner!=self.host.owner||generation!=self.window||
            !self.host.verify_pi_context(self.window,&self.observation).await?{
            return Err("native Worker checkout changed");
        }
        // Native origin/window might have changed while the checkout proof ran.
        let (host,generation)=if user_mode{user_mode_owner(window,false)?}else{owner(window,false)?};
        if host.owner!=self.host.owner||generation!=self.window||
            !self.observation.live(Instant::now()){
            return Err("native Worker checkout changed");
        }
        Ok(())
    }
    /// Final in-memory generation observation after the asynchronous native
    /// checkout and protected trust rechecks. No status receipt or action,
    /// and no claim that a subsequent OS launch is atomically authorized.
    pub(in crate::extensions::broker) fn confirm_current_head_generation(&self)->Result<()>{
        let state=self.host.state.lock().map_err(|_|"native Worker checkout changed")?;
        if state.window!=Some(self.window)||!self.observation.is_current(&state.live,self.window,Instant::now()){
            return Err("native Worker checkout changed");
        }Ok(())
    }
    /// Serialize a bounded native projection transition with exact prepared
    /// target/window retirement. The caller first awaits recheck; this
    /// second gate holds the current generation only, never Git/OS/UI work.
    pub(in crate::extensions::broker) fn with_current_publication<T>(&self,status_revision:Uuid,action:impl FnOnce()->T)->Result<T>{
        let state=self.host.state.lock().map_err(|_|"native Worker checkout changed")?;
        if state.window!=Some(self.window)||!self.observation.is_current(&state.live,self.window,Instant::now())||!state.live.status.current_revision(status_revision){
            return Err("native Worker checkout changed");
        }
        let result=action();drop(state);Ok(result)
    }
    pub(in crate::extensions::broker) fn with_current_user_mode<T>(&self,action:impl FnOnce()->T)->Result<T>{
        let state=self.host.state.lock().map_err(|_|"native Worker checkout changed")?;
        if state.window!=Some(self.window)||!self.observation.is_current(&state.live,self.window,Instant::now()){
            return Err("native Worker checkout changed");
        }
        let result=action();drop(state);Ok(result)
    }
    // Fixed native zero-import transform input: exact immutable commit identity
    // only. No caller text, local file bytes, account or credential.
    pub(in crate::extensions::broker) fn input(&self)->Vec<u8>{
        format!("ge-worker-head-v1\n{}\n",self.observation.context.head()).into_bytes()
    }
}


/// Read-only Preview-native runtime report. No renderer inputs, package path,
/// context identifier, approval, output bytes, token or activation endpoint.
#[tauri::command]
pub(crate) async fn preview_worker_invocation_availability(window:WebviewWindow)
    ->std::result::Result<crate::extensions::broker::worker_activation::executable::native_broker::InvocationAvailability,String>{
    let _=owner(&window,false)?;
    let _broker=window.app_handle().try_state::<crate::extensions::broker::worker_activation::executable::native_broker::NativeInvocationBroker>()
        .ok_or("native Worker broker unavailable")?;
    Ok(crate::extensions::broker::worker_activation::executable::native_broker::InvocationAvailability::read())
}

/// Native user-mode owner only. Strict QuarantineOwner stays Preview-only.
pub(in crate::extensions::broker) struct UserModeOwner(HostContexts,WindowGeneration);
impl UserModeOwner{
    pub(in crate::extensions::broker) fn capture_observer(window:&WebviewWindow)->std::result::Result<Self,String>{
        let(h,w)=user_mode_owner(window,false).map_err(str::to_owned)?;Ok(Self(h,w))
    }
    pub(in crate::extensions::broker) fn capture(window:&WebviewWindow)->std::result::Result<Self,String>{
        let(h,w)=user_mode_owner(window,true).map_err(str::to_owned)?;Ok(Self(h,w))
    }
    pub(in crate::extensions::broker) fn recheck(&self,window:&WebviewWindow)->std::result::Result<(),String>{
        let(h,w)=user_mode_owner(window,false).map_err(str::to_owned)?;
        if h.owner!=self.0.owner||w!=self.1{return Err("Native user-mode window changed.".into());}Ok(())
    }
    pub(in crate::extensions::broker) fn window_nonce(&self)->Uuid{self.1.nonce}
    pub(in crate::extensions::broker) fn with_commit<T>(&self,action:impl FnOnce()->std::result::Result<T,String>)->std::result::Result<T,String>{
        let state=self.0.state.lock().map_err(|_|"Native user-mode window unavailable.".to_owned())?;
        if state.window!=Some(self.1){return Err("Native user-mode window changed.".into());}
        let result=action();drop(state);result
    }
    pub(in crate::extensions::broker) fn revoke_context(&self)->Result<()>{
        self.0.revoke_live(self.1)
    }
}

/// Opaque exact main-window generation, shared only with native disabled-package
/// management. This is never a launch receipt or a renderer-supplied identity.
pub(crate) struct QuarantineOwner(HostContexts,WindowGeneration);
impl QuarantineOwner{
    pub(crate) fn capture(window:&WebviewWindow)->std::result::Result<Self,String>{
        let(h,w)=owner(window,true).map_err(str::to_owned)?;Ok(Self(h,w))
    }
    pub(crate) fn recheck(&self,window:&WebviewWindow)->std::result::Result<(),String>{
        let(h,w)=owner(window,false).map_err(str::to_owned)?;
        if h.owner!=self.0.owner||w!=self.1{return Err("Native window changed.".into());}Ok(())
    }
    /// Exact native owner window nonce; no renderer input or authority.
    pub(in crate::extensions::broker) fn window_nonce(&self)->Uuid{self.1.nonce}
    /// Linearize the actual native mutation against window retirement. No
    /// renderer, provider, network or native UI call is allowed inside action.
    pub(crate) fn with_commit<T>(&self,action:impl FnOnce()->std::result::Result<T,String>)->std::result::Result<T,String>{
        let state=self.0.state.lock().map_err(|_|"Native window unavailable.".to_owned())?;
        if state.window!=Some(self.1){return Err("Native window changed.".into());}
        let result=action();drop(state);result
    }
}


#[cfg(test)]
#[test]
fn executable_quarantine_retired_native_generation_cannot_commit(){
    let host=HostContexts::default();let w=host.fixture_open_window();
    let owner=QuarantineOwner(host.clone(),w);
    assert!(owner.with_commit(||Ok(())).is_ok());
    host.retire_window(w).unwrap();
    let _next=host.fixture_open_window();
    assert!(owner.with_commit::<()>(||panic!("retired owner must not commit")).is_err());
}

/// Actual existing native Agent run scope. Unlike a Review snapshot, a
/// write-enabled run may legitimately move HEAD; exact checkout/common/Git
/// directory and OS account identity remain fixed. Not external provider
/// account authority and not a plugin grant.
pub(crate) struct LegacyAgentScope{
    host:HostContexts,window:WindowGeneration,account:LocalAccount,
    checkout:ExactDirectory,common:ExactDirectory,gitdir:ExactDirectory,
}
impl LegacyAgentScope{
    pub(crate) async fn capture(window:&WebviewWindow,path:&Path)->Result<Self>{
        let(host,generation)=owner(window,true)?;
        let account=LocalAccount::current()?;
        let checkout=ExactDirectory::capture(path).map_err(|_|"native checkout invalid")?;
        if local_path(read(&checkout,BrokerGitRead::TopLevel,4096).await?)?!=checkout.path(){return Err("exact native checkout required")}
        let common=ExactDirectory::capture(&local_path(read(&checkout,BrokerGitRead::CommonDir,4096).await?)?).map_err(|_|"native common directory invalid")?;
        let gitdir=ExactDirectory::capture(&local_path(read(&checkout,BrokerGitRead::GitDir,4096).await?)?).map_err(|_|"native worktree Git directory invalid")?;
        let result=Self{host,window:generation,account,checkout,common,gitdir};
        result.recheck(window).await?;Ok(result)
    }
    fn directories(&self)->Result<()>{
        if LocalAccount::current()?!=self.account{return Err("native local account changed")}
        for dir in [&self.checkout,&self.common,&self.gitdir]{dir.verify().map_err(|_|"native Git directory replaced")?;}
        Ok(())
    }
    pub(crate) async fn recheck(&self,window:&WebviewWindow)->Result<()>{
        self.with_owner(window,||())?;
        if local_path(read(&self.checkout,BrokerGitRead::TopLevel,4096).await?)?!=self.checkout.path()||
            local_path(read(&self.checkout,BrokerGitRead::CommonDir,4096).await?)?!=self.common.path()||
            local_path(read(&self.checkout,BrokerGitRead::GitDir,4096).await?)?!=self.gitdir.path(){return Err("native checkout mapping changed")}
        self.with_owner(window,||())
    }
    /// Serialize an actual prompt/cancel enqueue with native window generation
    /// retirement. Callback must be synchronous, bounded, and not call owner().
    pub(crate) fn with_owner<T>(&self,window:&WebviewWindow,action:impl FnOnce()->T)->Result<T>{
        let(host,generation)=owner(window,false)?;
        if host.owner!=self.host.owner||generation!=self.window{return Err("native window changed")}
        let state=self.host.state.lock().map_err(|_|"native window unavailable")?;
        if state.window!=Some(self.window){return Err("native window changed")}
        self.directories()?;
        let value=action();drop(state);Ok(value)
    }
    pub(crate) fn display_checkout(&self)->Result<&str>{
        self.checkout.path().to_str().filter(|s|!s.is_empty()&&s.len()<=1024&&!s.chars().any(char::is_control)).ok_or("native checkout display unavailable")
    }
}
