//! Optional local developer curated lifecycle. No production issuer or IPC.
//! Launch and attach consent are deliberately separate affine authorities.
//! A future native launcher must prove held executable/profile identity,
//! process containment, no credential/network inheritance, and authenticated
//! concrete OS receiver deadline. Never obtain it from DeveloperMetadata.
use super::*;
use super::session_manager::{Delivery,SessionHandle,SessionManager};
use super::super::super::super::host_context::HostContexts;
use tokio::sync::watch;
use crate::extensions::broker::{Broker,capability_registry::{AgentCapabilitySession,NativeAgentRunOwner,NativeParticipantRegistration},harness_process::NativePeerDeadline};
use std::{collections::BTreeMap,ffi::OsString,path::PathBuf};

#[derive(Clone,PartialEq,Eq)]
struct LocalOwner{
    instance:Uuid,window:Uuid,connection:Uuid,account:Uuid,session:Uuid,
    repository:String,worktree:String,base:String,head:String,generation:u64,package:String,provider:Provider,
}
impl LocalOwner{
    fn current(c:&NativeContext)->Result<Self>{
        let ctx=&c.scope.context;
        if [c.instance,c.window_generation,c.connection,c.account,c.session].iter().any(Uuid::is_nil)||ctx.generation()==0{return Err(AdapterError::Denied)}
        Ok(Self{instance:c.instance,window:c.window_generation,connection:c.connection,account:c.account,
            session:c.session,repository:ctx.repository().into(),worktree:ctx.worktree().ok_or(AdapterError::Denied)?.into(),
            base:ctx.base().into(),head:ctx.head().into(),generation:ctx.generation(),package:c.scope.package.digest().into(),provider:c.scope.provider})
    }
    fn matches(&self,c:&NativeContext)->bool{Self::current(c).is_ok_and(|other|other==*self)}
}
/// Uninhabited by default. Only a distinct native exact-version local-dev
/// launcher decision may mint this after independent executable/profile and
/// sandbox verification. Existing ExternalConsent is attach-only, not this.
pub(super) struct LocalLaunchPermit{
    owner:LocalOwner,binary_sha:[u8;32],profile_sha:[u8;32],entrypoint_sha:[u8;32],isolated_profile:PathBuf,expires:Instant,
    #[cfg(not(test))]
    _unavailable:std::convert::Infallible,
}
impl LocalLaunchPermit{
    fn plan(&self,current:&NativeContext,now:Instant)->Result<PiLaunchPlan>{
        if !self.owner.matches(current)||self.owner.provider!=Provider::Pi||self.expires<=now||self.binary_sha==[0;32]||self.profile_sha==[0;32]||self.entrypoint_sha==[0;32]||
            !self.isolated_profile.is_absolute(){return Err(AdapterError::Denied)}
        // The future native issuer must hold and verify the private exact
        // profile, not resolve a caller path. No path/argv from guest or UI.
        Ok(PiLaunchPlan{binary_sha:self.binary_sha,profile_sha:self.profile_sha,entrypoint_sha:self.entrypoint_sha,agent_dir:self.isolated_profile.join("agent"),session_dir:self.isolated_profile.join("sessions")})
    }
}
/// Fixed Pi 1.12.0 local RPC no-tool/no-session isolated profile, matching
/// the previously verified isolated official local process invocation. The
/// launcher selects the exact held trusted executable, not PATH or argv[0]
/// provided by a renderer. No provider key, arbitrary arguments or host tools.
pub(super) struct PiLaunchPlan{binary_sha:[u8;32],profile_sha:[u8;32],entrypoint_sha:[u8;32],agent_dir:PathBuf,session_dir:PathBuf}
impl PiLaunchPlan{
    pub(super) fn expected_binary_sha(&self)->[u8;32]{self.binary_sha}
    pub(super) fn expected_profile_sha(&self)->[u8;32]{self.profile_sha}
    pub(super) fn expected_entrypoint_sha(&self)->[u8;32]{self.entrypoint_sha}
    pub(super) fn exact_version(&self)->&'static str{PI_VERSION}
    pub(super) fn args(&self)->Vec<OsString>{
        let mut args:Vec<OsString>=["--mode","rpc","--agent-dir"].into_iter().map(Into::into).collect();
        args.push(self.agent_dir.as_os_str().to_owned());args.push("--session-dir".into());args.push(self.session_dir.as_os_str().to_owned());
        args.extend(["--no-session","--no-tools","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--no-context-files"].into_iter().map(OsString::from));
        args
    }
}
/// Exact locally launched process only. Implemented by the future native
/// OS actor holding an actual process handle; never kill a caller PID or
/// existing externally attached provider, and never label retirement as
/// a verified cancelled/completed model outcome.
pub(super) trait OwnedLocalProcess{fn retire_owned(&mut self);}
pub(super) struct LaunchedLocal<T,G:OwnedLocalProcess>{
    pub(super) peer:AdapterPacketReceiver<T>,pub(super) deadline:NativePeerDeadline,pub(super) transport:Uuid,
    pub(super) provider_session:String,pub(super) expires:Instant,pub(super) guard:G,
}
/// Trusted native capability, no generic public Command API. A real
/// implementation must consume the separate launch permit and its exact
/// held binary SHA / private profile / fixed args, construct a cleared env,
/// and use the independently verified OS peer/deadline. No implementation
/// is installed in production. OpenCode V2 attach-only: legacy CLI run
/// bypasses permissions and is NOT a verified isolated server startup.
pub(super) trait TrustedLocalLauncher<T:Read+Write,G:OwnedLocalProcess>{
    fn launch_pi(&mut self,permit:LocalLaunchPermit,plan:PiLaunchPlan)->Result<LaunchedLocal<T,G>>;
}
/// One process-wide host owns all pending and attached local curated
/// actors, and the single existing SessionManager registry. Never create a
/// manager per owner or reset a consumed-transport history while running.
/// Production issuer is absent; singleton minting is native host-only.
const MAX_LOCAL_ACTORS:usize=16;
const MAX_LOCAL_TRANSPORTS:usize=128;
static LOCAL_HOST_MINTED:AtomicBool=AtomicBool::new(false);
fn claim_host_once(minted:&AtomicBool)->Result<()>{
    minted.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).map(|_|()).map_err(|_|AdapterError::State)
}
#[derive(Clone,Copy,PartialEq,Eq)]
pub(super) struct LocalActorHandle(Uuid);
#[derive(Default)]
struct LocalLedger{slots:HashSet<Uuid>,used_transports:HashSet<Uuid>}
impl LocalLedger{
    fn reserve_slot(&mut self,handle:LocalActorHandle)->Result<()>{
        if self.slots.len()>=MAX_LOCAL_ACTORS{return Err(AdapterError::Limit)}
        if handle.0.is_nil()||!self.slots.insert(handle.0){return Err(AdapterError::Stale)}Ok(())
    }
    fn reserve_transport(&mut self,transport:Uuid)->Result<()>{
        if self.used_transports.len()>=MAX_LOCAL_TRANSPORTS{return Err(AdapterError::Limit)}
        if transport.is_nil()||!self.used_transports.insert(transport){return Err(AdapterError::Stale)}Ok(())
    }
    fn retire(&mut self,handle:LocalActorHandle){self.slots.remove(&handle.0);}
    fn expired_pending(now:Instant,rows:impl Iterator<Item=(LocalActorHandle,Instant)>)->Vec<LocalActorHandle>{rows.filter_map(|(h,expires)|(expires<=now).then_some(h)).collect()}
}
enum LocalState<T,G:OwnedLocalProcess>{
    Pending(Box<LaunchedLocal<T,G>>),
    Attached{session:SessionHandle,owned:Option<G>},
}
#[derive(Clone)]
pub(super) struct ActorProjectionLiveness(Arc<AtomicBool>);
impl ActorProjectionLiveness{
    fn new()->Self{Self(Arc::new(AtomicBool::new(true)))}
    pub(super) fn live(&self)->bool{self.0.load(Ordering::Acquire)}
    fn retire(&self){self.0.store(false,Ordering::Release);}
    #[cfg(test)] pub(super) fn fixture()->Self{Self::new()}
    #[cfg(test)] pub(super) fn retire_fixture(&self){self.retire()}
}
struct LocalActor<T,G:OwnedLocalProcess>{owner:LocalOwner,state:LocalState<T,G>,projection_liveness:ActorProjectionLiveness}
/// Owner maintenance is scheduled by the native actor event loop, never
/// by a renderer IPC or an extension. The watcher originates in HostContexts.
/// Call refresh before accepting commands, then select wait() against the
/// bounded native command receiver; apply() is synchronous, never provider I/O.
pub(super) struct LocalOwnerMaintenance{owner:watch::Receiver<Option<Uuid>>}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(super) enum MaintenanceWake{WindowChanged,Deadline,OwnerSourceClosed}
impl LocalOwnerMaintenance{
    pub(super) fn from_native_host(host:&HostContexts)->Self{Self{owner:host.watch_window_generation()}}
    pub(super) fn current_generation(&self)->Option<Uuid>{if self.owner.has_changed().is_err(){None}else{*self.owner.borrow()}}
    #[cfg(test)]
    pub(super) fn fixture_receiver(owner:watch::Receiver<Option<Uuid>>)->Self{Self{owner}}
    pub(super) fn refresh<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>)->bool{
        if self.owner.has_changed().is_err(){host.reconcile_current_window(None);return false}
        let current=*self.owner.borrow_and_update();
        host.reconcile_current_window(current);host.sweep_pending_expired();true
    }
    pub(super) async fn wait(&mut self,deadline:Option<Instant>)->MaintenanceWake{
        if let Some(deadline)=deadline{
            tokio::select!{
                result=self.owner.changed()=>if result.is_ok(){MaintenanceWake::WindowChanged}else{MaintenanceWake::OwnerSourceClosed},
                _=tokio::time::sleep_until(tokio::time::Instant::from_std(deadline))=>MaintenanceWake::Deadline,
            }
        }else if self.owner.changed().await.is_ok(){MaintenanceWake::WindowChanged}else{MaintenanceWake::OwnerSourceClosed}
    }
    /// A stale wake is only a signal; reread the actual current native
    /// generation. If the sole source disappears, retire everything and
    /// report false so the enclosing event loop must stop accepting commands.
    pub(super) fn apply<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,wake:MaintenanceWake)->bool{
        if wake==MaintenanceWake::OwnerSourceClosed{host.reconcile_current_window(None);return false}
        self.refresh(host)
    }
}
pub(super) struct LocalCuratedHost<T:Read+Write,G:OwnedLocalProcess>{
    manager:SessionManager<T>,ledger:LocalLedger,actors:BTreeMap<Uuid,LocalActor<T,G>>,
}
impl<T:Read+Write,G:OwnedLocalProcess> LocalCuratedHost<T,G>{
    pub(super) fn new_native_host_once()->Result<Self>{
        claim_host_once(&LOCAL_HOST_MINTED)?;
        Ok(Self{manager:SessionManager::new(),ledger:LocalLedger::default(),actors:BTreeMap::new()})
    }
    /// Pending companion: separate launch permit first, separate actual
    /// authenticated peer attach consent afterward. No provider traffic is
    /// accepted before attach; refusal tears down only our own process.
    pub(super) fn launch_pi(&mut self,window:&WebviewWindow,current:&NativeContext,permit:LocalLaunchPermit,launcher:&mut (impl TrustedLocalLauncher<T,G> + ?Sized))->Result<LocalActorHandle>{
        self.sweep_pending_expired();
        let owner=LocalOwner::current(current)?;
        if !verify_adapter_operation_window(window,owner.window,true){return Err(AdapterError::Denied)}
        let plan=permit.plan(current,Instant::now())?;let permit_expires=permit.expires;
        let handle=LocalActorHandle(new_id());self.ledger.reserve_slot(handle)?;
        let mut launched=match launcher.launch_pi(permit,plan){Ok(v)=>v,Err(e)=>{self.ledger.retire(handle);return Err(e)}};
        let reserve=self.ledger.reserve_transport(launched.transport);
        if let Err(e)=reserve{launched.guard.retire_owned();self.ledger.retire(handle);return Err(e)}
        if launched.expires>permit_expires||launched.expires<=Instant::now()||
            !verify_adapter_operation_window(window,owner.window,false){
            launched.guard.retire_owned();self.ledger.retire(handle);return Err(AdapterError::Stale)
        }
        self.actors.insert(handle.0,LocalActor{owner,state:LocalState::Pending(Box::new(launched)),projection_liveness:ActorProjectionLiveness::new()});Ok(handle)
    }
    fn actor(&self,handle:LocalActorHandle,current:&NativeContext)->Result<&LocalActor<T,G>>{
        let row=self.actors.get(&handle.0).ok_or(AdapterError::Stale)?;
        if !row.owner.matches(current){return Err(AdapterError::Stale)}Ok(row)
    }
    fn attached(&self,handle:LocalActorHandle,current:&NativeContext)->Result<SessionHandle>{
        match &self.actor(handle,current)?.state{LocalState::Attached{session,..}=>Ok(*session),LocalState::Pending(_)=>Err(AdapterError::State)}
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn attach_launched(&mut self,handle:LocalActorHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,consent:ExternalConsent)->Result<()>{
        self.sweep_pending_expired();
        if &consent.context!=current||!matches!(&self.actor(handle,current)?.state,LocalState::Pending(_)){return Err(AdapterError::Stale)}
        let row=self.actors.remove(&handle.0).ok_or(AdapterError::Stale)?;
        let LocalState::Pending(launched)=row.state else{return Err(AdapterError::State)};
        let LaunchedLocal{peer,deadline,transport,provider_session,expires,mut guard}=*launched;
        match self.manager.attach(window,current,store,query,artifacts,consent,peer,transport,provider_session,expires,deadline){
            Ok(session)=>{self.actors.insert(handle.0,LocalActor{owner:row.owner,state:LocalState::Attached{session,owned:Some(guard)},projection_liveness:row.projection_liveness});Ok(())},
            Err(e)=>{row.projection_liveness.retire();guard.retire_owned();self.ledger.retire(handle);Err(e)}
        }
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn attach_existing(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,
        consent:ExternalConsent,peer:AdapterPacketReceiver<T>,transport:Uuid,provider_session:String,expires:Instant,deadline:NativePeerDeadline)->Result<LocalActorHandle>{
        self.sweep_pending_expired();
        let owner=LocalOwner::current(current)?;
        if &consent.context!=current||!verify_adapter_operation_window(window,owner.window,true){return Err(AdapterError::Denied)}
        let handle=LocalActorHandle(new_id());self.ledger.reserve_slot(handle)?;
        if let Err(e)=self.ledger.reserve_transport(transport){self.ledger.retire(handle);return Err(e)}
        match self.manager.attach(window,current,store,query,artifacts,consent,peer,transport,provider_session,expires,deadline){
            Ok(session)=>{self.actors.insert(handle.0,LocalActor{owner,state:LocalState::Attached{session,owned:None},projection_liveness:ActorProjectionLiveness::new()});Ok(handle)},
            Err(e)=>{self.ledger.retire(handle);Err(e)}
        }
    }
    /// If the manager retired the exact session inside a failed operation,
    /// immediately retire that actor and its owned process. A foreign/stale
    /// call which leaves the manager connection intact cannot remove it.
    fn after_operation<R>(&mut self,handle:LocalActorHandle,session:SessionHandle,result:Result<R>)->Result<R>{
        if !self.manager.contains_exact_session(session){self.retire_actor(handle)}
        result
    }
    /// The native event loop must arm its timer at the earliest exact
    /// pending deadline, including when no UI input or consent arrives.
    pub(super) fn next_pending_deadline(&self)->Option<Instant>{
        self.actors.values().filter_map(|r|match &r.state{LocalState::Pending(p)=>Some(p.expires),LocalState::Attached{..}=>None}).min()
    }
    /// Native host timer/poll only; also run before new launch/attach.
    /// A refused or abandoned launch cannot indefinitely retain a child.
    pub(super) fn sweep_pending_expired(&mut self){
        let now=Instant::now();
        let expired=LocalLedger::expired_pending(now,self.actors.iter().filter_map(|(id,r)|match &r.state{LocalState::Pending(p)=>Some((LocalActorHandle(*id),p.expires)),LocalState::Attached{..}=>None}));
        for handle in expired{self.retire_actor(handle)}
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn request_send(&mut self,handle:LocalActorHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,message:&str)->Result<ActionId>{
        let session=self.attached(handle,current)?;let result=self.manager.request_send(session,window,current,store,query,artifacts,message);self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn send_confirmed(&mut self,handle:LocalActorHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,action:ActionId,message:String)->Result<Uuid>{
        let session=self.attached(handle,current)?;let result=self.manager.send_confirmed(session,window,current,store,query,artifacts,action,message).await;self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn request_cancel(&mut self,handle:LocalActorHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<ActionId>{
        let session=self.attached(handle,current)?;let result=self.manager.request_cancel(session,run,window,current,store,query,artifacts);self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn cancel_confirmed(&mut self,handle:LocalActorHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,action:ActionId)->Result<()>{
        let session=self.attached(handle,current)?;let result=self.manager.cancel_confirmed(session,run,window,current,store,query,artifacts,action).await;self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn receive(&mut self,handle:LocalActorHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let session=self.attached(handle,current)?;let result=self.manager.receive_into_projection(session,run,window,current,store,query,artifacts).await;self.after_operation(handle,session,result)
    }
    /// Refresh the exact owner/consent before every native capability step.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn fresh_capability_owner(&mut self,handle:LocalActorHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,
        store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,native_host:&HostContexts)->Result<NativeAgentRunOwner>{
        let session=self.attached(handle,current)?;
        let result=self.manager.prepare_capability_owner(session,run,window,current,store,query,artifacts,native_host);
        self.after_operation(handle,session,result)
    }
    /// The actual native actor route, not an SDK/renderer registration API.
    /// An independently issued registration receipt remains mandatory.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn open_agent_capabilities<'a>(&mut self,handle:LocalActorHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,
        store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,native_host:&HostContexts,
        broker:&'a Broker,receipt:NativeParticipantRegistration)->Result<AgentCapabilitySession<'a>>{
        let owner=self.fresh_capability_owner(handle,run,window,current,store,query,artifacts,native_host)?;
        broker.open_agent_capabilities(owner,receipt).map_err(|_|AdapterError::Denied)
    }
    /// Recheck exact native owner/run and consent before projecting or
    /// retrying a retained normalized frame; never consume the manager inbox.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn verify_projection_target(&mut self,handle:LocalActorHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let session=self.attached(handle,current)?;
        let result=self.manager.verify_projection_target(session,run,window,current,store,query,artifacts);
        self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn bind_projection_subscriber(&mut self,handle:LocalActorHandle,run:Uuid,id:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let session=self.attached(handle,current)?;
        let result=self.manager.bind_projection_subscriber(session,run,id,window,current,store,query,artifacts);
        self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn peek_projection_subscriber(&mut self,handle:LocalActorHandle,run:Uuid,id:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Option<Delivery>>{
        let session=self.attached(handle,current)?;
        let result=self.manager.peek_projection_subscriber(session,run,id,window,current,store,query,artifacts);
        self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn acknowledge_projection_subscriber(&mut self,handle:LocalActorHandle,run:Uuid,id:Uuid,sequence:u64,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let session=self.attached(handle,current)?;
        let result=self.manager.acknowledge_projection_subscriber(session,run,id,sequence,window,current,store,query,artifacts);
        self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn release_projection_subscriber(&mut self,handle:LocalActorHandle,run:Uuid,id:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let session=self.attached(handle,current)?;
        let result=self.manager.release_projection_subscriber(session,run,id,window,current,store,query,artifacts);
        self.after_operation(handle,session,result)
    }
    pub(super) fn contains_projection_actor(&self,handle:LocalActorHandle)->bool{self.actors.contains_key(&handle.0)}
    pub(super) fn projection_liveness(&self,handle:LocalActorHandle,current:&NativeContext)->Result<ActorProjectionLiveness>{
        let row=self.actor(handle,current)?;if !row.projection_liveness.live(){return Err(AdapterError::Stale)}Ok(row.projection_liveness.clone())
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn pull(&mut self,handle:LocalActorHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Option<Delivery>>{
        let session=self.attached(handle,current)?;let result=self.manager.take_projection(session,run,window,current,store,query,artifacts);self.after_operation(handle,session,result)
    }
    // Only externally attached prior successful session, fresh independent
    // consent and peer; no implicit local Pi no-session restart.
    pub(super) fn request_resume(&mut self,handle:LocalActorHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<ActionId>{
        let session=self.attached(handle,current)?;
        if !matches!(&self.actor(handle,current)?.state,LocalState::Attached{owned:None,..}){return Err(AdapterError::Denied)}
        let result=self.manager.request_resume(session,window,current,store,query,artifacts);self.after_operation(handle,session,result)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn resume_confirmed(&mut self,handle:LocalActorHandle,window:&WebviewWindow,current:&NativeContext,fresh:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,fresh_query:&DescriptorQuery<'_>,fresh_artifacts:&Artifacts<'_>,action:ActionId,consent:ExternalConsent,peer:AdapterPacketReceiver<T>,transport:Uuid,expires:Instant,deadline:NativePeerDeadline)->Result<()>{
        let session=self.attached(handle,current)?;
        let row=self.actor(handle,current)?;
        if !matches!(&row.state,LocalState::Attached{owned:None,..})||!row.owner.matches(fresh){return Err(AdapterError::Denied)}
        self.ledger.reserve_transport(transport)?;
        let next=match self.manager.resume_confirmed(session,window,current,fresh,store,query,artifacts,fresh_query,fresh_artifacts,action,consent,peer,transport,expires,deadline){
            Ok(next)=>next,Err(e)=>return self.after_operation(handle,session,Err(e))
        };
        self.actors.get_mut(&handle.0).ok_or(AdapterError::Stale)?.state=LocalState::Attached{session:next,owned:None};Ok(())
    }
    pub(super) fn close(&mut self,handle:LocalActorHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        if !verify_adapter_operation_window(window,current.window_generation,false){return Err(AdapterError::Stale)}
        let session=match &self.actor(handle,current)?.state{LocalState::Attached{session,..}=>Some(*session),LocalState::Pending(_)=>None};
        if let Some(session)=session{
            if self.manager.contains_exact_session(session){
                let result=self.manager.close_owned(session,window,current,store,query,artifacts);
                self.after_operation(handle,session,result)?;
            }
        }
        self.retire_actor(handle);Ok(())
    }
    /// A failed native reply can orphan a newly attached/started actor.
    /// Retire only the exact actor whose owned context was verified when the
    /// command ran, no foreign session or process can be selected.
    pub(super) fn retire_abandoned_reply(&mut self,handle:LocalActorHandle,current:&NativeContext){
        let session=match self.actor(handle,current){Ok(row)=>match &row.state{LocalState::Attached{session,..}=>Some(*session),LocalState::Pending(_)=>None},Err(_)=>return};
        if let Some(session)=session{self.manager.retire_abandoned_session(session);}
        self.retire_actor(handle);
    }
    fn retire_actor(&mut self,handle:LocalActorHandle){
        if let Some(row)=self.actors.remove(&handle.0){
            row.projection_liveness.retire();
            match row.state{LocalState::Pending(mut p)=>p.guard.retire_owned(),LocalState::Attached{owned:Some(mut g),..}=>g.retire_owned(),LocalState::Attached{owned:None,..}=>{}}
            self.ledger.retire(handle);
        }
    }
    /// Native current generation is an identity, not a caller window label.
    /// Coalesced close/reopen events retire only old owners and cannot retire
    /// a successor whose exact native generation is still current.
    fn reconcile_current_window(&mut self,current:Option<Uuid>){
        let stale:HashSet<_>=self.actors.values().filter_map(|row|if Some(row.owner.window)!=current{Some(row.owner.window)}else{None}).collect();
        for generation in stale{self.retire_window(generation)}
    }
    pub(super) fn retire_window(&mut self,generation:Uuid){
        let exact:Vec<_>=self.actors.iter().filter(|(_,r)|r.owner.window==generation).map(|(id,_)|LocalActorHandle(*id)).collect();
        self.manager.retire_window(generation);for handle in exact{self.retire_actor(handle)}
    }
}
impl<T:Read+Write,G:OwnedLocalProcess> Drop for LocalCuratedHost<T,G>{
    fn drop(&mut self){
        let windows:HashSet<_>=self.actors.values().map(|r|r.owner.window).collect();for generation in windows{self.retire_window(generation)}
        // Do not reset LOCAL_HOST_MINTED or transport history during this
        // process lifetime. A new app process needs a new native authority.
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn one_host_ledger_caps_all_actors_and_never_reuses_consumed_transport(){
        let minted=AtomicBool::new(false);assert!(claim_host_once(&minted).is_ok());assert!(claim_host_once(&minted).is_err());
        let mut l=LocalLedger::default();let transport=new_id();let first=LocalActorHandle(new_id());
        l.reserve_slot(first).unwrap();l.reserve_transport(transport).unwrap();
        for _ in 1..MAX_LOCAL_ACTORS{l.reserve_slot(LocalActorHandle(new_id())).unwrap()}
        assert!(l.reserve_slot(LocalActorHandle(new_id())).is_err());assert!(l.reserve_transport(transport).is_err());
        l.retire(first);l.reserve_slot(LocalActorHandle(new_id())).unwrap();assert!(l.reserve_transport(transport).is_err());
        for _ in 1..MAX_LOCAL_TRANSPORTS{l.reserve_transport(new_id()).unwrap()}
        assert!(l.reserve_transport(new_id()).is_err());
    }
    #[test]
    fn pending_expiry_reaps_only_exact_expired_slots_without_reusing_transport(){
        let now=Instant::now();let a=LocalActorHandle(new_id());let b=LocalActorHandle(new_id());
        let mut l=LocalLedger::default();l.reserve_slot(a).unwrap();l.reserve_slot(b).unwrap();let transport=new_id();l.reserve_transport(transport).unwrap();
        let expired=LocalLedger::expired_pending(now,[(a,now),(b,now+Duration::from_secs(1))].into_iter());
        assert!(expired==vec![a]);for h in expired{l.retire(h)}
        assert!(!l.slots.contains(&a.0));assert!(l.slots.contains(&b.0));assert!(l.reserve_transport(transport).is_err());
    }
    #[tokio::test]
    async fn local_owner_maintenance_timer_and_coalesced_window_wakes(){
        let first=new_id();let successor=new_id();let(sender,owner)=watch::channel(Some(first));
        let mut maintenance=LocalOwnerMaintenance{owner};
        let _=sender.send_replace(None);let _=sender.send_replace(Some(successor));
        assert_eq!(maintenance.wait(None).await,MaintenanceWake::WindowChanged);
        assert_eq!(*maintenance.owner.borrow_and_update(),Some(successor));
        assert_eq!(maintenance.wait(Some(Instant::now())).await,MaintenanceWake::Deadline);
        let _=sender.send_replace(None);
        assert_eq!(maintenance.wait(None).await,MaintenanceWake::WindowChanged);
        assert_eq!(*maintenance.owner.borrow_and_update(),None);
        drop(sender);
        assert_eq!(maintenance.wait(None).await,MaintenanceWake::OwnerSourceClosed);
    }
    #[test]
    fn local_pi_recipe_is_fixed_no_provider_or_host_tool_authority(){
        let p=PiLaunchPlan{binary_sha:[7;32],profile_sha:[8;32],entrypoint_sha:[9;32],agent_dir:PathBuf::from("/private/fixture/agent"),session_dir:PathBuf::from("/private/fixture/sessions")};
        assert_eq!(p.expected_binary_sha(),[7;32]);assert_eq!(p.expected_profile_sha(),[8;32]);assert_eq!(p.expected_entrypoint_sha(),[9;32]);assert_eq!(p.exact_version(),"1.12.0");
        assert_eq!(p.args(),["--mode","rpc","--agent-dir","/private/fixture/agent","--session-dir","/private/fixture/sessions","--no-session","--no-tools","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--no-context-files"].into_iter().map(OsString::from).collect::<Vec<_>>());
    }
}
