//! Preview-only native file observation for Pi and OpenCode. Existing native main-window
//! owner and prepared checkout generation, actual file picker and separate
//! native "Observe only" confirmation. No renderer path/account/permission.
use super::{HostContexts,WindowGeneration,live_target::{self,PreparedObservation}};
use super::super::pi_observation::{ObservedExecutable,ObservedIdentity,ObservationProvider,ProviderSlots};
use super::super::local_dev_profile::{ObservedLocalProfile,LocalProfileIdentity};
use serde::Serialize;
use std::{path::PathBuf,sync::{Arc,Mutex},time::{Duration,Instant}};
use tauri::{Manager,WebviewWindow};
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use uuid::Uuid;

const PICK_TTL:Duration=Duration::from_secs(120);
const OBSERVATION_TTL:Duration=Duration::from_secs(600);
type Result<T>=std::result::Result<T,&'static str>;
#[derive(Clone,Copy,PartialEq,Eq)]
struct RequestId{provider:ObservationProvider,window:WindowGeneration,nonce:Uuid,expires:Instant}
struct Pending{request:RequestId,context:Arc<PreparedObservation>}
struct Active{provider:ObservationProvider,context:Arc<PreparedObservation>,selected:Mutex<ObservedExecutable>,expires:Instant}
#[derive(Default)]
struct ObservationSlot{pending:Option<Pending>,active:Option<Arc<Active>>}
#[derive(Default)]
pub(super) struct ObservationSlots{slots:ProviderSlots<ObservationSlot>,profile:LocalProfileSlot}
impl ObservationSlots{
    fn slot(&self,p:ObservationProvider)->&ObservationSlot{self.slots.get(p)}
    fn slot_mut(&mut self,p:ObservationProvider)->&mut ObservationSlot{self.slots.get_mut(p)}
}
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
    fn start_observation(&self,provider:ObservationProvider,w:WindowGeneration,now:Instant)->Result<(RequestId,Arc<PreparedObservation>)>{
        let context=Arc::new(self.observe_live(w,now)?.ok_or("prepare the native local checkout first")?);
        let mut s=self.state.lock().map_err(|_|"native Harness observation unavailable")?;
        if s.window!=Some(w)||!context.is_current(&s.live,w,now){return Err("native Harness context stale")}
        // One native picker at a time; independently retained observations.
        for p in [ObservationProvider::Pi,ObservationProvider::OpenCode]{
            let stale_pending=s.observations.slot(p).pending.as_ref().is_some_and(|x|x.request.expires<=now||!x.context.is_current(&s.live,w,now));
            let stale_active=s.observations.slot(p).active.as_ref().is_some_and(|x|x.expires<=now||!x.context.is_current(&s.live,w,now));
            if stale_pending{s.observations.slot_mut(p).pending=None;}
            if stale_active{s.observations.slot_mut(p).active=None;}
        }
        {let super::State{observations,live,..}=&mut *s;observations.expire_profile(live,w,now);}
        if s.observations.profile.pending.is_some()||s.observations.slot(ObservationProvider::Pi).pending.is_some()||s.observations.slot(ObservationProvider::OpenCode).pending.is_some()||s.observations.slot(provider).active.is_some(){return Err("revoke the current observation or finish the native selection first")}
        let expires=now.checked_add(PICK_TTL).ok_or("native Harness selection deadline unavailable")?.min(context.expiry());
        if expires<=now{return Err("native Harness context stale")}
        let request=RequestId{provider,window:w,nonce:Uuid::new_v4(),expires};
        s.observations.slot_mut(provider).pending=Some(Pending{request,context:Arc::clone(&context)});Ok((request,context))
    }
    fn require_pi_request(&self,r:RequestId,context:&Arc<PreparedObservation>,now:Instant)->Result<()>{
        let s=self.state.lock().map_err(|_|"native Harness observation unavailable")?;
        if s.window!=Some(r.window)||r.expires<=now||!context.is_current(&s.live,r.window,now)||
            s.observations.slot(r.provider).pending.as_ref().is_none_or(|p|p.request!=r||!Arc::ptr_eq(&p.context,context)){
            return Err("native Harness selection stale")
        }
        Ok(())
    }
    fn abandon_pi(&self,r:RequestId){
        if let Ok(mut s)=self.state.lock(){if s.observations.slot(r.provider).pending.as_ref().is_some_and(|p|p.request==r){s.observations.slot_mut(r.provider).pending=None;}}
    }
    fn approve_observation(&self,provider:ObservationProvider,decision:NativeDecision,context:Arc<PreparedObservation>,selected:ObservedExecutable,now:Instant)->Result<PiObservationStatus>{
        if decision.request.provider!=provider||decision.selected!=selected.identity()||!decision.selected.valid(){return Err("native Harness selection changed")}
        let mut s=self.state.lock().map_err(|_|"native Harness observation unavailable")?;
        let r=decision.request;
        if s.window!=Some(r.window)||r.expires<=now||!context.is_current(&s.live,r.window,now)||
            s.observations.slot(r.provider).pending.as_ref().is_none_or(|p|p.request!=r||!Arc::ptr_eq(&p.context,&context))||s.observations.slot(provider).active.is_some(){
            return Err("native Harness selection stale")
        }
        let expires=now.checked_add(OBSERVATION_TTL).ok_or("native Harness observation deadline unavailable")?.min(context.expiry());
        if expires.saturating_duration_since(now).as_secs()==0{return Err("native Harness context stale")}
        let slot=s.observations.slot_mut(provider);slot.pending=None;slot.active=Some(Arc::new(Active{provider,context,selected:Mutex::new(selected),expires}));
        Ok(PiObservationStatus::observed(expires,now))
    }
    fn snapshot_observation(&self,provider:ObservationProvider,w:WindowGeneration,now:Instant)->Result<Option<Arc<Active>>>{
        let mut s=self.state.lock().map_err(|_|"native Harness observation unavailable")?;
        if s.window!=Some(w){return Err("native Harness window stale")}
        let Some(active)=s.observations.slot(provider).active.as_ref()else{return Ok(None)};
        if active.expires<=now||!active.context.is_current(&s.live,w,now){s.observations.slot_mut(provider).active=None;return Ok(None)}
        Ok(Some(Arc::clone(active)))
    }
    fn finish_observation(&self,provider:ObservationProvider,w:WindowGeneration,active:&Arc<Active>,proved:bool,now:Instant)->Result<PiObservationStatus>{
        let mut s=self.state.lock().map_err(|_|"native Harness observation unavailable")?;
        if s.window!=Some(w){return Err("native Harness window stale")}
        if active.provider!=provider||s.observations.slot(provider).active.as_ref().is_none_or(|current|!Arc::ptr_eq(current,active)){
            return Ok(PiObservationStatus::empty(false))
        }
        // Old asynchronous success/failure may not mutate a successor.
        if !proved||!active.context.is_current(&s.live,w,now)||active.expires.saturating_duration_since(now).as_secs()==0{
            s.observations.slot_mut(provider).active=None;return Ok(PiObservationStatus::empty(false))
        }
        Ok(PiObservationStatus::observed(active.expires,now))
    }
    fn revoke_observation(&self,provider:ObservationProvider,w:WindowGeneration)->Result<()>{
        let mut s=self.state.lock().map_err(|_|"native Harness observation unavailable")?;
        if s.window!=Some(w){return Err("native Harness window stale")}
        *s.observations.slot_mut(provider)=ObservationSlot::default();Ok(())
    }
    async fn observation_status(&self,provider:ObservationProvider,w:WindowGeneration)->Result<PiObservationStatus>{
        let Some(active)=self.snapshot_observation(provider,w,Instant::now())?else{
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
        self.finish_observation(provider,w,&active,file_verified&&context_verified,Instant::now())
    }
}

#[derive(Clone,Copy,PartialEq,Eq)]
struct ProfileRequest{window:WindowGeneration,nonce:Uuid,expires:Instant}
struct ProfilePending{request:ProfileRequest,context:Arc<PreparedObservation>}
struct ProfileActive{context:Arc<PreparedObservation>,retained:Mutex<ObservedLocalProfile>,expires:Instant}
#[derive(Default)]
struct LocalProfileSlot{pending:Option<ProfilePending>,active:Option<Arc<ProfileActive>>}
impl ObservationSlots{
    fn expire_profile(&mut self,live:&super::live_target::LiveState,w:WindowGeneration,now:Instant){
        if self.profile.pending.as_ref().is_some_and(|row|row.request.expires<=now||!row.context.is_current(live,w,now)){self.profile.pending=None}
        if self.profile.active.as_ref().is_some_and(|row|row.expires<=now||!row.context.is_current(live,w,now)){self.profile.active=None}
    }
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct LocalProfileStatus{platform_supported:bool,context_prepared:bool,observed:bool,expires_in_seconds:u64,declared_provider_version:Option<&'static str>,execution_authorized:bool,provider_verified:bool,sandbox_verified:bool}
impl LocalProfileStatus{
    fn unavailable()->Self{Self{platform_supported:cfg!(unix),context_prepared:false,observed:false,expires_in_seconds:0,declared_provider_version:None,execution_authorized:false,provider_verified:false,sandbox_verified:false}}
    fn ready()->Self{Self{context_prepared:cfg!(unix),..Self::unavailable()}}
    fn observed(expires:Instant)->Self{
        let seconds=expires.saturating_duration_since(Instant::now()).as_secs();
        if seconds==0{return Self::unavailable()}
        Self{observed:true,expires_in_seconds:seconds,declared_provider_version:Some("1.12.0"),..Self::ready()}
    }
}
struct ProfileDecision{request:ProfileRequest,identity:LocalProfileIdentity}
impl HostContexts{
    fn begin_local_profile(&self,w:WindowGeneration,now:Instant)->Result<(ProfileRequest,Arc<PreparedObservation>)>{
        let context=Arc::new(self.observe_live(w,now)?.ok_or("prepare the native local checkout first")?);
        let mut state=self.state.lock().map_err(|_|"native local profile unavailable")?;
        if state.window!=Some(w)||!context.is_current(&state.live,w,now){return Err("native local profile owner stale")}
        {let super::State{observations,live,..}=&mut *state;observations.expire_profile(live,w,now);}
        for provider in [ObservationProvider::Pi,ObservationProvider::OpenCode]{
            let stale=state.observations.slot(provider).pending.as_ref().is_some_and(|p|p.request.expires<=now||!p.context.is_current(&state.live,w,now));
            if stale{state.observations.slot_mut(provider).pending=None}
        }
        if state.observations.profile.pending.is_some()||state.observations.profile.active.is_some()||
            [ObservationProvider::Pi,ObservationProvider::OpenCode].iter().any(|p|state.observations.slot(*p).pending.is_some()){
            return Err("revoke the existing profile or finish the native picker first")
        }
        let expires=now.checked_add(PICK_TTL).ok_or("native local profile deadline unavailable")?.min(context.expiry());
        if expires<=now{return Err("native local profile owner stale")}
        let request=ProfileRequest{window:w,nonce:Uuid::new_v4(),expires};
        state.observations.profile.pending=Some(ProfilePending{request,context:Arc::clone(&context)});Ok((request,context))
    }
    fn require_profile_request(&self,r:ProfileRequest,context:&Arc<PreparedObservation>,now:Instant)->Result<()>{
        let state=self.state.lock().map_err(|_|"native local profile unavailable")?;
        if state.window!=Some(r.window)||r.expires<=now||!context.is_current(&state.live,r.window,now)||
            state.observations.profile.pending.as_ref().is_none_or(|p|p.request!=r||!Arc::ptr_eq(&p.context,context)){
            return Err("native local profile owner stale")
        }Ok(())
    }
    fn abandon_profile(&self,r:ProfileRequest){
        if let Ok(mut state)=self.state.lock(){if state.observations.profile.pending.as_ref().is_some_and(|p|p.request==r){state.observations.profile.pending=None}}
    }
    fn approve_local_profile(&self,decision:ProfileDecision,context:Arc<PreparedObservation>,observed:ObservedLocalProfile,now:Instant)->Result<LocalProfileStatus>{
        if decision.identity!=observed.identity(){return Err("native local profile identity changed")}
        let mut state=self.state.lock().map_err(|_|"native local profile unavailable")?;let request=decision.request;
        if state.window!=Some(request.window)||request.expires<=now||!context.is_current(&state.live,request.window,now)||
            state.observations.profile.pending.as_ref().is_none_or(|p|p.request!=request||!Arc::ptr_eq(&p.context,&context))||state.observations.profile.active.is_some(){
            return Err("native local profile owner stale")
        }
        let expires=now.checked_add(OBSERVATION_TTL).ok_or("native local profile deadline unavailable")?.min(context.expiry());
        if expires.saturating_duration_since(now).as_secs()==0{return Err("native local profile owner stale")}
        let slot=&mut state.observations.profile;slot.pending=None;slot.active=Some(Arc::new(ProfileActive{context,retained:Mutex::new(observed),expires}));
        Ok(LocalProfileStatus::observed(expires))
    }
    /// Native registry Developer Mode changes revoke existing observation,
    /// including pending native dialog callbacks, before state mutation.
    pub(crate) fn clear_local_profile_observation(&self){
        if let Ok(mut state)=self.state.lock(){state.observations.profile=LocalProfileSlot::default()}
    }
    fn revoke_local_profile(&self,w:WindowGeneration)->Result<()>{
        let mut state=self.state.lock().map_err(|_|"native local profile unavailable")?;
        if state.window!=Some(w){return Err("native local profile owner stale")}
        state.observations.profile=LocalProfileSlot::default();Ok(())
    }
    async fn local_profile_status(&self,window:&WebviewWindow,w:WindowGeneration)->Result<LocalProfileStatus>{
        let active={
            let _transition=self.lock_local_profile_transition().await;
            if require_local_profile_developer_mode(window).await.is_err(){self.clear_local_profile_observation();return Ok(LocalProfileStatus::unavailable())}
            let mut state=self.state.lock().map_err(|_|"native local profile unavailable")?;
            if state.window!=Some(w){return Err("native local profile owner stale")}
            {let super::State{observations,live,..}=&mut *state;observations.expire_profile(live,w,Instant::now());}
            state.observations.profile.active.clone()
        };
        let Some(active)=active else{
            let Some(context)=self.observe_live(w,Instant::now())?else{return Ok(LocalProfileStatus::unavailable())};
            let verified=self.verify_pi_context(w,&context).await?;
            let _transition=self.lock_local_profile_transition().await;
            if require_local_profile_developer_mode(window).await.is_err(){self.clear_local_profile_observation();return Ok(LocalProfileStatus::unavailable())}
            let state=self.state.lock().map_err(|_|"native local profile unavailable")?;
            if !verified||state.window!=Some(w)||!context.is_current(&state.live,w,Instant::now())||state.observations.profile.active.is_some(){
                return Ok(LocalProfileStatus::unavailable())
            }
            return Ok(LocalProfileStatus::ready())
        };
        let retained=Arc::clone(&active);
        let file_ok=if self.verify_pi_context(w,&active.context).await?{
            let permit=self.try_local_profile_io().ok_or("native profile file verification is busy")?;
            let deadline=retained.expires;
            let job=tauri::async_runtime::spawn_blocking(move||{let _permit=permit;retained.retained.lock().map(|mut file|file.recheck(deadline).is_ok()).unwrap_or(false)});
            tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),job).await.ok().and_then(|r|r.ok()).unwrap_or(false)
        }else{false};
        let context_ok=self.verify_pi_context(w,&active.context).await?;
        let _transition=self.lock_local_profile_transition().await;
        if require_local_profile_developer_mode(window).await.is_err(){self.clear_local_profile_observation();return Ok(LocalProfileStatus::unavailable())}
        let mut state=self.state.lock().map_err(|_|"native local profile unavailable")?;
        if state.window!=Some(w)||state.observations.profile.active.as_ref().is_none_or(|current|!Arc::ptr_eq(current,&active)){return Ok(LocalProfileStatus::unavailable())}
        if !file_ok||!context_ok||!active.context.is_current(&state.live,w,Instant::now())||active.expires<=Instant::now(){
            state.observations.profile.active=None;return Ok(LocalProfileStatus::unavailable())
        }
        Ok(LocalProfileStatus::observed(active.expires))
    }
}
struct ProfileReservation{host:HostContexts,request:ProfileRequest}
impl Drop for ProfileReservation{fn drop(&mut self){self.host.abandon_profile(self.request)}}
async fn require_local_profile_developer_mode(window:&WebviewWindow)->Result<()>{
    crate::extensions::operation(window.app_handle().clone(),|store|store.require_developer_mode()).await.map_err(|_|"enable Developer Mode before observing a local profile")
}
fn same_profile_owner(window:&WebviewWindow,host:&HostContexts,r:ProfileRequest,context:&Arc<PreparedObservation>)->Result<()>{
    let (current,w)=live_target::owner(window,false)?;
    if current.owner!=host.owner||w!=r.window{return Err("native local profile owner changed")}
    host.require_profile_request(r,context,Instant::now())
}
async fn recheck_local_profile(host:&HostContexts,mut value:ObservedLocalProfile,deadline:Instant)->Result<ObservedLocalProfile>{
    let permit=host.try_local_profile_io().ok_or("native profile file verification is busy")?;
    let job=tauri::async_runtime::spawn_blocking(move||{let _permit=permit;value.recheck(deadline).map(|()|value)});
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),job).await.map_err(|_|"native local profile verification expired")?.map_err(|_|"native local profile unavailable")?.map_err(|_|"native local profile changed")
}
/// Separate native-owned profile directory selection and metadata-only
/// confirmation. No renderer path, version, hash, credentials, or permission.
#[tauri::command]
pub(crate) async fn preview_observe_pi_local_profile(window:WebviewWindow)->std::result::Result<LocalProfileStatus,String>{
    async fn run(window:&WebviewWindow)->Result<LocalProfileStatus>{
        let (host,w)=live_target::owner(window,true)?;
        if !cfg!(unix){return Err("native private profile ACL verification is unavailable on this platform")}
        let (request,context)={
            let _transition=host.lock_local_profile_transition().await;
            require_local_profile_developer_mode(window).await?;
            host.begin_local_profile(w,Instant::now())?
        };
        let _reservation=ProfileReservation{host:host.clone(),request};
        if !host.verify_pi_context(w,&context).await?{return Err("native local checkout changed")}
        same_profile_owner(window,&host,request,&context)?;
        let (tx,rx)=tokio::sync::oneshot::channel();
        let picker=window.dialog().file().set_title("Select private local Pi developer profile").set_can_create_directories(false);
        #[cfg(any(windows,target_os="macos"))]
        let picker=picker.set_parent(window);
        picker.pick_folder(move|path|{let _=tx.send(path);});
        let selected=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),rx).await.map_err(|_|"native local profile selection expired")?.map_err(|_|"native local profile selection closed")?;
        let Some(folder)=selected else{return host.local_profile_status(window,w).await};
        require_local_profile_developer_mode(window).await?;same_profile_owner(window,&host,request,&context)?;
        let path=folder.into_path().map_err(|_|"native local profile folder unavailable")?;
        let permit=host.try_local_profile_io().ok_or("native profile file verification is busy")?;
        let job=tauri::async_runtime::spawn_blocking(move||{let _permit=permit;ObservedLocalProfile::capture(&path,request.expires)});
        let value=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),job).await.map_err(|_|"native local profile verification expired")?.map_err(|_|"native local profile unavailable")?.map_err(|_|"native local profile identity unavailable")?;
        if !host.verify_pi_context(w,&context).await?{return Err("native local checkout changed")}
        same_profile_owner(window,&host,request,&context)?;
        let identity=value.identity();let text=value.native_confirmation().map_err(|_|"native local profile display unavailable")?;
        let (tx,rx)=tokio::sync::oneshot::channel();
        window.dialog().message(text).title("Observe local profile only").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Observe only".into(),"Cancel".into())).parent(window)
            .show(move|approved|{let _=tx.send(approved);});
        let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),rx).await.map_err(|_|"native local profile confirmation expired")?.map_err(|_|"native local profile confirmation closed")?;
        if !approved{return host.local_profile_status(window,w).await}
        require_local_profile_developer_mode(window).await?;same_profile_owner(window,&host,request,&context)?;
        let value=recheck_local_profile(&host,value,request.expires).await?;
        if !host.verify_pi_context(w,&context).await?{return Err("native local checkout changed")}
        require_local_profile_developer_mode(window).await?;same_profile_owner(window,&host,request,&context)?;
        let value=recheck_local_profile(&host,value,request.expires).await?;
        let _transition=host.lock_local_profile_transition().await;
        require_local_profile_developer_mode(window).await?;
        same_profile_owner(window,&host,request,&context)?;
        host.approve_local_profile(ProfileDecision{request,identity},context,value,Instant::now())
    }
    run(&window).await.map_err(str::to_owned)
}
#[tauri::command]
pub(crate) async fn preview_pi_local_profile_status(window:WebviewWindow)->std::result::Result<LocalProfileStatus,String>{
    let (host,w)=live_target::owner(&window,false).map_err(str::to_owned)?;
    if !cfg!(unix){return Ok(LocalProfileStatus::unavailable())}
    host.local_profile_status(&window,w).await.map_err(str::to_owned)
}
#[tauri::command]
pub(crate) async fn preview_revoke_pi_local_profile(window:WebviewWindow)->std::result::Result<LocalProfileStatus,String>{
    let (host,w)=live_target::owner(&window,true).map_err(str::to_owned)?;
    host.revoke_local_profile(w).map_err(str::to_owned)?;
    if !cfg!(unix){return Ok(LocalProfileStatus::unavailable())}
    host.local_profile_status(&window,w).await.map_err(str::to_owned)
}

struct Reservation{host:HostContexts,request:RequestId}
impl Drop for Reservation{fn drop(&mut self){self.host.abandon_pi(self.request)}}
fn same_owner(window:&WebviewWindow,host:&HostContexts,r:RequestId,context:&Arc<PreparedObservation>)->Result<()>{
    let (current,w)=live_target::owner(window,false)?;
    if current.owner!=host.owner||w!=r.window{return Err("native Harness window changed")}
    host.require_pi_request(r,context,Instant::now())
}
async fn capture_file(path:PathBuf)->Result<ObservedExecutable>{
    tauri::async_runtime::spawn_blocking(move||ObservedExecutable::capture(&path))
        .await.map_err(|_|"native Harness file observation unavailable")?
        .map_err(|_|"native Harness file identity unavailable")
}
async fn recheck_file(mut file:ObservedExecutable)->Result<ObservedExecutable>{
    tauri::async_runtime::spawn_blocking(move||file.recheck().map(|()|file))
        .await.map_err(|_|"native Harness file observation unavailable")?
        .map_err(|_|"native Harness file identity changed")
}
async fn observe_only(window:&WebviewWindow,provider:ObservationProvider)->Result<PiObservationStatus>{
    let (host,w)=live_target::owner(window,true)?;
    let (request,context)=host.start_observation(provider,w,Instant::now())?;
    let _reservation=Reservation{host:host.clone(),request};
    if !host.verify_pi_context(w,&context).await?{return Err("native Harness checkout changed")}
    same_owner(window,&host,request,&context)?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    let picker=window.dialog().file().set_title(provider.picker_title()).set_can_create_directories(false);
    #[cfg(any(windows,target_os="macos"))]
    let picker=picker.set_parent(window);
    picker.pick_file(move|path|{let _=tx.send(path);});
    let picked=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),rx).await
        .map_err(|_|"native Harness selection expired")?.map_err(|_|"native Harness selection closed")?;
    let Some(file)=picked else{return host.observation_status(provider,w).await};
    same_owner(window,&host,request,&context)?;
    let path=file.into_path().map_err(|_|"native Harness file path unavailable")?;
    let selected=capture_file(path).await?;
    if !host.verify_pi_context(w,&context).await?{return Err("native Harness checkout changed")}
    same_owner(window,&host,request,&context)?;
    let identity=selected.identity();
    let text=selected.native_confirmation(provider).map_err(|_|"native Harness display unavailable")?;
    let (tx,rx)=tokio::sync::oneshot::channel();
    window.dialog().message(text).title("Observe candidate only").kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom("Observe only".into(),"Cancel".into())).parent(window)
        .show(move|approved|{let _=tx.send(approved);});
    let approved=tokio::time::timeout_at(tokio::time::Instant::from_std(request.expires),rx).await
        .map_err(|_|"native Harness confirmation expired")?.map_err(|_|"native Harness confirmation closed")?;
    if !approved{return host.observation_status(provider,w).await}
    same_owner(window,&host,request,&context)?;
    let selected=recheck_file(selected).await?;
    if !host.verify_pi_context(w,&context).await?{return Err("native Harness checkout changed")}
    same_owner(window,&host,request,&context)?;
    let selected=recheck_file(selected).await?;
    same_owner(window,&host,request,&context)?;
    host.approve_observation(provider,NativeDecision{request,selected:identity},context,selected,Instant::now())
}

// No path/account/identity/permissions input. The genuine focused packaged
// preview window owns the picker and separate explicit native decision.
#[tauri::command]
pub(crate) async fn preview_observe_pi_executable(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{observe_route(window,ObservationProvider::Pi).await}
#[tauri::command]
pub(crate) async fn preview_observe_opencode_executable(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{observe_route(window,ObservationProvider::OpenCode).await}
async fn observe_route(window:WebviewWindow,provider:ObservationProvider)->std::result::Result<PiObservationStatus,String>{
    let result=observe_only(&window,provider).await;
    // An unrelated window cannot emit this diagnostic by invoking the command.
    if live_target::owner(&window,false).is_ok(){
        use crate::diagnostics::DiagnosticEvent as D;
        let event=match (provider,&result){
            (ObservationProvider::Pi,Ok(status)) if status.observed=>D::PiObservationSucceeded,
            (ObservationProvider::Pi,Ok(_))=>D::PiObservationCancelled,
            (ObservationProvider::Pi,Err(_))=>D::PiObservationFailed,
            (ObservationProvider::OpenCode,Ok(status)) if status.observed=>D::OpenCodeObservationSucceeded,
            (ObservationProvider::OpenCode,Ok(_))=>D::OpenCodeObservationCancelled,
            (ObservationProvider::OpenCode,Err(_))=>D::OpenCodeObservationFailed,
        };
        let app=window.app_handle().clone();
        tauri::async_runtime::spawn(async move{let _=crate::diagnostics::record_diagnostic_event(app,event).await;});
    }
    result.map_err(str::to_owned)
}
#[tauri::command]
pub(crate) async fn preview_pi_executable_status(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{status_route(window,ObservationProvider::Pi).await}
#[tauri::command]
pub(crate) async fn preview_opencode_executable_status(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{status_route(window,ObservationProvider::OpenCode).await}
async fn status_route(window:WebviewWindow,provider:ObservationProvider)->std::result::Result<PiObservationStatus,String>{
    let (host,w)=live_target::owner(&window,false)?;
    let status=host.observation_status(provider,w).await?;
    let (current,generation)=live_target::owner(&window,false)?;
    if current.owner!=host.owner||generation!=w{return Err("native Harness window changed".into())}
    Ok(status)
}
#[tauri::command]
pub(crate) async fn preview_revoke_pi_executable(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{revoke_route(window,ObservationProvider::Pi).await}
#[tauri::command]
pub(crate) async fn preview_revoke_opencode_executable(window:WebviewWindow)->std::result::Result<PiObservationStatus,String>{revoke_route(window,ObservationProvider::OpenCode).await}
async fn revoke_route(window:WebviewWindow,provider:ObservationProvider)->std::result::Result<PiObservationStatus,String>{
    let (host,w)=live_target::owner(&window,false)?;
    host.revoke_observation(provider,w)?;
    let app=window.app_handle().clone();
    tauri::async_runtime::spawn(async move{let _=crate::diagnostics::record_diagnostic_event(app,
        match provider{ObservationProvider::Pi=>crate::diagnostics::DiagnosticEvent::PiObservationRevoked,ObservationProvider::OpenCode=>crate::diagnostics::DiagnosticEvent::OpenCodeObservationRevoked}).await;});
    // A concurrent new observation cannot be returned by the old revoke.
    let status=PiObservationStatus::empty(false);
    let (current,generation)=live_target::owner(&window,false)?;
    if current.owner!=host.owner||generation!=w{return Err("native Harness window changed".into())}
    Ok(status)
}

#[cfg(test)]
mod tests{
    use super::*;
    use super::super::live_target::tests::{fixture,prepare_fixture};
    use crate::extensions::broker::harness_selection::tests::write_fixture;
    #[tokio::test]
    async fn native_local_profile_pending_is_generation_bound_and_revoked_before_dev_mode_change(){
        let (_tmp,repo,linked,_)=fixture().await;
        let host=HostContexts::default();let window=host.open_window().unwrap();
        assert!(host.begin_local_profile(window,Instant::now()).is_err());
        prepare_fixture(&host,window,&repo).await;
        let (first,context)=host.begin_local_profile(window,Instant::now()).unwrap();
        assert!(host.start_observation(ObservationProvider::Pi,window,Instant::now()).is_err());
        assert!(host.require_profile_request(first,&context,Instant::now()).is_ok());
        let transition=host.lock_local_profile_transition().await;
        let waiting=host.clone();let (started,scheduled)=tokio::sync::oneshot::channel();
        let next_task=tokio::spawn(async move{
            let _=started.send(());
            let _gate=waiting.lock_local_profile_transition().await;
            waiting.begin_local_profile(window,Instant::now()).unwrap()
        });
        scheduled.await.unwrap();assert!(!next_task.is_finished());
        host.clear_local_profile_observation();
        assert!(host.require_profile_request(first,&context,Instant::now()).is_err());
        drop(transition);
        let (second,next)=next_task.await.unwrap();
        let permit=host.try_local_profile_io().unwrap();
        assert!(host.try_local_profile_io().is_none());drop(permit);
        assert!(host.try_local_profile_io().is_some());
        host.abandon_profile(first);assert!(host.require_profile_request(second,&next,Instant::now()).is_ok());
        host.revoke_live(window).unwrap();prepare_fixture(&host,window,&linked).await;
        assert!(host.require_profile_request(second,&next,Instant::now()).is_err());
        let (third,last)=host.begin_local_profile(window,Instant::now()).unwrap();
        host.retire_window(window).unwrap();assert!(host.require_profile_request(third,&last,Instant::now()).is_err());
    }
    #[tokio::test]
    async fn pi_selection_real_local_checkout_file_observation_revocation_and_stale_receipt(){
        let (_tmp,repo,linked,_)=fixture().await;
        let file=repo.parent().unwrap().join("selected-pi");write_fixture(&file,b"opaque candidate only");
        let host=HostContexts::default();let w=host.open_window().unwrap();
        assert!(host.start_observation(ObservationProvider::Pi,w,Instant::now()).is_err());prepare_fixture(&host,w,&repo).await;
        let (r,context)=host.start_observation(ObservationProvider::Pi,w,Instant::now()).unwrap();
        let selected=ObservedExecutable::capture(&file).unwrap();let identity=selected.identity();
        assert!(host.verify_pi_context(w,&context).await.unwrap());
        let status=host.approve_observation(ObservationProvider::Pi,NativeDecision{request:r,selected:identity},context,selected,Instant::now()).unwrap();
        assert!(status.observed&&!status.connection_authorized&&!status.execution_authorized&&!status.provider_account_verified&&!status.signed_profile_verified);
        let raw=serde_json::to_string(&status).unwrap();assert!(!raw.contains(file.to_str().unwrap()));
        assert!(host.observation_status(ObservationProvider::Pi,w).await.unwrap().observed);
        let old=host.snapshot_observation(ObservationProvider::Pi,w,Instant::now()).unwrap().unwrap();
        host.revoke_live(w).unwrap();prepare_fixture(&host,w,&linked).await;
        let (r,context)=host.start_observation(ObservationProvider::Pi,w,Instant::now()).unwrap();
        let selected=ObservedExecutable::capture(&file).unwrap();let identity=selected.identity();
        host.approve_observation(ObservationProvider::Pi,NativeDecision{request:r,selected:identity},context,selected,Instant::now()).unwrap();
        assert!(!host.finish_observation(ObservationProvider::Pi,w,&old,true,Instant::now()).unwrap().observed);
        assert!(host.observation_status(ObservationProvider::Pi,w).await.unwrap().observed);
        host.revoke_observation(ObservationProvider::Pi,w).unwrap();assert!(!host.observation_status(ObservationProvider::Pi,w).await.unwrap().observed);
        host.retire_window(w).unwrap();assert!(host.observation_status(ObservationProvider::Pi,w).await.is_err());
    }
    #[tokio::test]
    async fn pi_selection_native_decision_cannot_rebind_or_survive_file_mutation(){
        let (_tmp,repo,_,_)=fixture().await;
        let root=repo.parent().unwrap();let file=root.join("selected-pi");let sibling=root.join("other-pi");
        write_fixture(&file,b"opaque");write_fixture(&sibling,b"opaque");
        let host=HostContexts::default();let w=host.open_window().unwrap();prepare_fixture(&host,w,&repo).await;
        let (r,context)=host.start_observation(ObservationProvider::Pi,w,Instant::now()).unwrap();
        let selected=ObservedExecutable::capture(&file).unwrap();let other=ObservedExecutable::capture(&sibling).unwrap();
        assert!(host.approve_observation(ObservationProvider::Pi,NativeDecision{request:r,selected:other.identity()},Arc::clone(&context),selected,Instant::now()).is_err());
        let selected=ObservedExecutable::capture(&file).unwrap();let identity=selected.identity();
        host.approve_observation(ObservationProvider::Pi,NativeDecision{request:r,selected:identity},context,selected,Instant::now()).unwrap();
        write_fixture(&file,b"changed");assert!(!host.observation_status(ObservationProvider::Pi,w).await.unwrap().observed);
        write_fixture(&file,b"opaque");assert!(!host.observation_status(ObservationProvider::Pi,w).await.unwrap().observed);
        let (next,next_context)=host.start_observation(ObservationProvider::Pi,w,Instant::now()).unwrap();
        host.abandon_pi(r);assert!(host.require_pi_request(next,&next_context,Instant::now()).is_ok());
        host.retire_window(w).unwrap();assert!(host.require_pi_request(next,&next_context,Instant::now()).is_err());
    }
    #[tokio::test]
    async fn opencode_observation_is_separate_from_pi_and_denies_cross_provider_receipts(){
        let (_tmp,repo,linked,_)=fixture().await;
        let root=repo.parent().unwrap();let pi=root.join("pi-fixture");let open=root.join("opencode-fixture");
        write_fixture(&pi,b"opaque");write_fixture(&open,b"opaque");
        let host=HostContexts::default();let w=host.open_window().unwrap();prepare_fixture(&host,w,&repo).await;
        let p=ObservationProvider::Pi;let o=ObservationProvider::OpenCode;
        let (r,c)=host.start_observation(p,w,Instant::now()).unwrap();
        assert!(host.start_observation(o,w,Instant::now()).is_err()); // one native picker
        let selected=ObservedExecutable::capture(&pi).unwrap();let identity=selected.identity();
        assert!(host.approve_observation(o,NativeDecision{request:r,selected:identity},Arc::clone(&c),selected,Instant::now()).is_err());
        let selected=ObservedExecutable::capture(&pi).unwrap();let identity=selected.identity();
        host.approve_observation(p,NativeDecision{request:r,selected:identity},c,selected,Instant::now()).unwrap();
        let (r,c)=host.start_observation(o,w,Instant::now()).unwrap();
        let selected=ObservedExecutable::capture(&open).unwrap();let identity=selected.identity();
        let status=host.approve_observation(o,NativeDecision{request:r,selected:identity},c,selected,Instant::now()).unwrap();
        assert!(status.observed&&!status.execution_authorized&&!status.connection_authorized&&!status.provider_account_verified&&!status.production_authority);
        let old=host.snapshot_observation(o,w,Instant::now()).unwrap().unwrap();
        assert!(!host.finish_observation(p,w,&old,false,Instant::now()).unwrap().observed);
        assert!(host.observation_status(p,w).await.unwrap().observed);assert!(host.observation_status(o,w).await.unwrap().observed);
        host.revoke_observation(o,w).unwrap();assert!(host.observation_status(p,w).await.unwrap().observed);
        let (r,c)=host.start_observation(o,w,Instant::now()).unwrap();let selected=ObservedExecutable::capture(&open).unwrap();let identity=selected.identity();
        host.approve_observation(o,NativeDecision{request:r,selected:identity},c,selected,Instant::now()).unwrap();
        assert!(!host.finish_observation(o,w,&old,true,Instant::now()).unwrap().observed);
        assert!(host.observation_status(o,w).await.unwrap().observed);
        host.revoke_live(w).unwrap();prepare_fixture(&host,w,&linked).await;
        assert!(!host.observation_status(p,w).await.unwrap().observed);assert!(!host.observation_status(o,w).await.unwrap().observed);
    }
    #[tokio::test]
    async fn opencode_observation_file_substitution_expiry_and_old_window_are_closed(){
        let (_tmp,repo,_,_)=fixture().await;let root=repo.parent().unwrap();let file=root.join("open-executable");let sibling=root.join("replacement");
        write_fixture(&file,b"same bytes");write_fixture(&sibling,b"same bytes");
        let host=HostContexts::default();let w=host.open_window().unwrap();prepare_fixture(&host,w,&repo).await;let o=ObservationProvider::OpenCode;
        let (r,c)=host.start_observation(o,w,Instant::now()).unwrap();let selected=ObservedExecutable::capture(&file).unwrap();let other=ObservedExecutable::capture(&sibling).unwrap();
        assert!(host.approve_observation(o,NativeDecision{request:r,selected:other.identity()},Arc::clone(&c),selected,Instant::now()).is_err());
        assert!(host.require_pi_request(r,&c,r.expires).is_err());
        let selected=ObservedExecutable::capture(&file).unwrap();let identity=selected.identity();
        host.approve_observation(o,NativeDecision{request:r,selected:identity},c,selected,Instant::now()).unwrap();
        let moved=root.join("moved");std::fs::rename(&file,&moved).unwrap();write_fixture(&file,b"same bytes");
        assert!(!host.observation_status(o,w).await.unwrap().observed);
        let (next,c)=host.start_observation(o,w,Instant::now()).unwrap();host.abandon_pi(r);assert!(host.require_pi_request(next,&c,Instant::now()).is_ok());
        host.retire_window(w).unwrap();assert!(host.require_pi_request(next,&c,Instant::now()).is_err());
    }
}
