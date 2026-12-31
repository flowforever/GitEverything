//! Explicit ordinary user-level WASM runtime. No privileged/protected
//! issuer, generic invocation grant, account credential, network or OS
//! containment claim. The installed App build pins the fixed Worker.
pub(crate) mod actions;
pub(crate) mod review_note;
use super::{request_frame,response_frame,sha,WireIdentity,WorkerStatus,WorkerResult,MAX_LIFETIME};
use crate::extensions::{
    operation,Result,invalid,
    registry::executable_quarantine::{Exact,QuarantineInspection},
    broker::{Broker,harness_selection::host_context::{HostContexts,live_target::{UserModeOwner,WorkerTargetLease}},
        worker_provenance::{UserModeWorker,user_mode_worker_compile_pin},component_snapshot::quarantine::{UserModeMaterial,DisabledPackage,Identity}},
};
use serde::{Deserialize,Serialize};
use super::user_mode_host::{manifest::{UserModeHostManifest,UserModeHostPermission},UserModeHostSession,
    HostFrameKind,read_frame,write_frame,initial_frame,final_frame,ProviderHostSession};
use crate::extensions::broker::harness_selection::host_context::live_target::user_mode_files::SelectedFiles;
use std::collections::BTreeSet;
use crate::extensions::capability_manifest::{CapabilityOperationKind,capability_version_matches,capability_contract_digest};
use crate::extensions::broker::capability_registry::user_mode::{compiled_core_known,compiled_core_operation,compiled_core_declaration_summary};
use std::{path::PathBuf,sync::{Arc,Weak,Mutex,atomic::{AtomicBool,AtomicU64,Ordering}},time::{Duration,Instant}};
use tauri::{Manager,WebviewWindow};
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use uuid::Uuid;

/// Stable app user-mode state is initialized only for the exact canonical
/// fork-stable App compiled with an immutable reviewed Worker manifest pin.
/// This is a build-policy predicate, never actual resource verification.
pub(crate) fn stable_build_available(identifier:&str)->bool{
    !crate::app_identity::REFACTOR_PREVIEW&&option_env!("GITDESKTOP_FORK_STABLE").is_some()&&
        identifier==crate::app_identity::FORK_STABLE_IDENTIFIER&&
        user_mode_worker_compile_pin().is_some()
}
const CONFIRM_LIMIT:Duration=Duration::from_secs(120);
const RUN_LIMIT:Duration=Duration::from_secs(30);
fn unavailable()->String{invalid("User-mode WASM operation unavailable or changed.")}
fn live_epoch(value:&AtomicU64)->Option<u64>{
    let value=value.load(Ordering::Acquire);
    (value!=u64::MAX).then_some(value)
}
struct ActiveRun{identity:Option<Exact>,owner:Uuid,signal:Weak<AtomicBool>,invocation_request:Option<(Uuid,Option<String>)>}
pub(crate) struct UserModeRuntime{
    active:Mutex<Option<ActiveRun>>,
    invocation_requests:Mutex<BTreeSet<Uuid>>,
    pending_review_note:Mutex<Option<review_note::PendingReviewNote>>,
    provider_active:Mutex<Weak<AtomicBool>>,
    bindings:Mutex<Vec<ProviderBinding>>,
    epoch:Arc<AtomicU64>,
    verify:Arc<tokio::sync::Semaphore>,management:Arc<tokio::sync::Semaphore>,
    pub(super) broker:Broker,
}
impl UserModeRuntime{
    pub(crate) fn new(root:PathBuf)->Self{
        Self{active:Mutex::new(None),invocation_requests:Mutex::new(BTreeSet::new()),pending_review_note:Mutex::new(None),provider_active:Mutex::new(Weak::new()),bindings:Mutex::new(Vec::new()),epoch:Arc::new(AtomicU64::new(1)),
            verify:Arc::new(tokio::sync::Semaphore::new(1)),management:Arc::new(tokio::sync::Semaphore::new(1)),broker:Broker::new(root)}
    }
    pub(in crate::extensions::broker) fn capability_broker(&self)->&Broker{&self.broker}
    pub(crate) fn retire(&self){
        // Never wrap into an old approval. Cancels the exact child owner
        // conservatively even when a subsequent registry mutation fails.
        let Ok(active)=self.active.lock()else{self.epoch.store(u64::MAX,Ordering::Release);return;};
        let mut current=self.epoch.load(Ordering::Acquire);
        while let Some(next)=current.checked_add(1){
            match self.epoch.compare_exchange_weak(current,next,Ordering::AcqRel,Ordering::Acquire){
                Ok(_)=>break,
                Err(observed)=>current=observed,
            }
        }
        if let Some(signal)=active.as_ref().and_then(|a|a.signal.upgrade()){signal.store(true,Ordering::Release);}
        if let Ok(mut bindings)=self.bindings.lock(){bindings.clear();}
        if let Ok(mut proposal)=self.pending_review_note.lock(){proposal.take();}
    }
    fn retire_exact(&self,lease:&RunLease)->Result<u64>{
        let _active=self.active.lock().map_err(|_|unavailable())?;
        self.check(lease)?;
        let next=lease.epoch.checked_add(1).filter(|n|*n!=u64::MAX).ok_or_else(unavailable)?;
        self.epoch.compare_exchange(lease.epoch,next,Ordering::AcqRel,Ordering::Acquire).map_err(|_|unavailable())?;
        lease.signal.store(true,Ordering::Release);
        if let Ok(mut bindings)=self.bindings.lock(){bindings.clear();}
        if let Ok(mut proposal)=self.pending_review_note.lock(){proposal.take();}
        Ok(next)
    }
    fn reserve(&self,identity:Option<Exact>,owner:Uuid)->Result<RunLease>{self.reserve_owned(identity,owner,None)}
    fn reserve_action(&self,identity:Exact,owner:Uuid,request:Uuid,action_id:String)->Result<RunLease>{
        self.reserve_owned(Some(identity),owner,Some((request,Some(action_id))))
    }
    fn reserve_run(&self,identity:Exact,owner:Uuid,request:Uuid)->Result<RunLease>{
        self.reserve_owned(Some(identity),owner,Some((request,None)))
    }
    fn reserve_owned(&self,identity:Option<Exact>,owner:Uuid,invocation_request:Option<(Uuid,Option<String>)>)->Result<RunLease>{
        if owner.is_nil(){return Err(unavailable());}
        let mut active=self.active.lock().map_err(|_|unavailable())?;
        if active.as_ref().and_then(|a|a.signal.upgrade()).is_some(){return Err(unavailable());}
        let epoch=live_epoch(&self.epoch).ok_or_else(unavailable)?;
        let signal=Arc::new(AtomicBool::new(false));
        if let Some((request,_))=invocation_request.as_ref(){
            let mut seen=self.invocation_requests.lock().map_err(|_|unavailable())?;
            if request.is_nil()||seen.len()>=4096||!seen.insert(*request){return Err(unavailable());}
        }
        *active=Some(ActiveRun{identity,owner,signal:Arc::downgrade(&signal),invocation_request});
        Ok(RunLease{signal,epoch})
    }
    fn cancel_exact(&self,identity:&Exact,owner:Uuid,request:Uuid)->Result<bool>{
        self.cancel_request(identity,owner,request,None)
    }
    fn cancel_action(&self,identity:&Exact,owner:Uuid,request:Uuid,action_id:&str)->Result<bool>{
        self.cancel_request(identity,owner,request,Some(action_id))
    }
    fn cancel_request(&self,identity:&Exact,owner:Uuid,request:Uuid,action_id:Option<&str>)->Result<bool>{
        if owner.is_nil()||request.is_nil(){return Err(unavailable());}
        let active=self.active.lock().map_err(|_|unavailable())?;
        if let Some(signal)=active.as_ref().filter(|a|a.owner==owner&&a.identity.as_ref()==Some(identity)&&
            a.invocation_request.as_ref().is_some_and(|(id,action)|*id==request&&action.as_deref()==action_id)).and_then(|a|a.signal.upgrade()){
            signal.store(true,Ordering::Release);return Ok(true);
        }
        // Cancel may win before admission. Consume the correlation nonce, not
        // another active lease. UUIDs cannot be recycled within this runtime.
        let mut seen=self.invocation_requests.lock().map_err(|_|unavailable())?;
        if seen.len()<4096{seen.insert(request);}
        Ok(false)
    }
    fn provider_slot(&self)->Result<Arc<AtomicBool>>{
        let mut slot=self.provider_active.lock().map_err(|_|unavailable())?;
        if slot.upgrade().is_some(){return Err(unavailable());}
        let token=Arc::new(AtomicBool::new(false));*slot=Arc::downgrade(&token);Ok(token)
    }
    fn current_bindings(&self,consumer:&Exact)->Result<Vec<ProviderBinding>>{
        Ok(self.bindings.lock().map_err(|_|unavailable())?.iter()
            .filter(|binding|&binding.consumer==consumer).cloned().collect())
    }
    fn binding_current(&self,binding:&ProviderBinding)->Result<bool>{
        Ok(self.bindings.lock().map_err(|_|unavailable())?.contains(binding))
    }
    fn unbind(&self,binding:&ProviderBinding)->Result<bool>{
        // Global sticky selection: serialize removal with active reservation.
        // Cancel only the matching exact consumer, across window generations.
        let active=self.active.lock().map_err(|_|unavailable())?;
        let mut bindings=self.bindings.lock().map_err(|_|unavailable())?;
        let previous=bindings.len();bindings.retain(|row|!row.same_selection(binding));
        let removed=bindings.len()!=previous;
        if removed{
            if let Some(signal)=active.as_ref().filter(|run|run.identity.as_ref()==Some(&binding.consumer)).and_then(|run|run.signal.upgrade()){
                signal.store(true,Ordering::Release);
            }
        }
        Ok(removed)
    }
    fn set_binding(&self,lease:&RunLease,binding:ProviderBinding)->Result<()>{
        self.check(lease)?;let mut bindings=self.bindings.lock().map_err(|_|unavailable())?;
        self.check(lease)?;
        if binding.generation.is_nil(){return Err(unavailable());}
        if bindings.iter().any(|old|old.consumer==binding.consumer&&old.capability==binding.capability&&old.operation!=binding.operation&&
            (old.provider!=binding.provider||old.version!=binding.version||old.schema_digest!=binding.schema_digest)){
            return Err(invalid("Remove the other selected operations for this capability before choosing a different provider."));
        }
        bindings.retain(|old|!old.same_slot(&binding));
        if bindings.len()>=32{return Err(unavailable());}
        bindings.push(binding);Ok(())
    }
    fn check(&self,lease:&RunLease)->Result<()>{
        if lease.signal.load(Ordering::Acquire)||live_epoch(&self.epoch)!=Some(lease.epoch){return Err(unavailable());}
        Ok(())
    }
    async fn worker(&self,app:tauri::AppHandle)->Result<UserModeWorker>{
        let permit=self.verify.clone().try_acquire_owned().map_err(|_|unavailable())?;
        // The permit remains with the real file verification after an IPC
        // deadline/cancel. This cannot spawn a second blocking verifier.
        tauri::async_runtime::spawn_blocking(move||{
            let _permit=permit;UserModeWorker::from_app(&app).map_err(|_|unavailable())
        }).await.map_err(|_|unavailable())?
    }
}
struct RunLease{signal:Arc<AtomicBool>,epoch:u64}
impl Drop for RunLease{fn drop(&mut self){self.signal.store(true,Ordering::Release);}}
pub(in crate::extensions::broker) struct UserModeInvocationContext<'a>{
    runtime:&'a UserModeRuntime,lease:RunLease,identity:Exact,target:WorkerTargetLease,
    deadline:Instant,nonce:Uuid,profile:Option<Box<UserModeHostManifest>>,
    approved_permissions:BTreeSet<UserModeHostPermission>,provider_decisions:Vec<UserModeProviderDecision<'a>>,
    review_note:Mutex<Option<review_note::ReviewNoteProposal>>,
}
impl UserModeInvocationContext<'_>{
    pub(in crate::extensions::broker) fn identity(&self)->&Exact{&self.identity}
    pub(in crate::extensions::broker) fn target(&self)->&WorkerTargetLease{&self.target}
    pub(in crate::extensions::broker) fn deadline(&self)->Instant{self.deadline}
    pub(in crate::extensions::broker) fn nonce(&self)->Uuid{self.nonce}
    pub(in crate::extensions::broker) fn profile(&self)->Option<&UserModeHostManifest>{self.profile.as_deref()}
    pub(in crate::extensions::broker) fn approved_host_permissions(&self)->&BTreeSet<UserModeHostPermission>{&self.approved_permissions}
    pub(in crate::extensions::broker) fn provider_decisions(&self)->&[UserModeProviderDecision<'_>]{&self.provider_decisions}
    pub(in crate::extensions::broker) fn confirm_current(&self)->Result<()>{
        self.runtime.check(&self.lease)?;
        if Instant::now()>=self.deadline{return Err(unavailable());}
        self.target.confirm_current_head_generation().map_err(|_|unavailable())
    }
    /// Linearize one bounded native acceptance/write poll with target
    /// retirement and all exact app-session provider-binding generations.
    /// No await, Store access, UI, or external callback under these locks.
    fn with_current_reply<T>(&self,action:impl FnOnce()->T)->Result<T>{
        self.target.with_current_user_mode(||{
            let active=self.runtime.active.lock().map_err(|_|unavailable())?;
            let rows=self.runtime.bindings.lock().map_err(|_|unavailable())?;
            self.runtime.check(&self.lease)?;
            if Instant::now()>=self.deadline||!active.as_ref().is_some_and(|run|
                run.identity.as_ref()==Some(&self.identity)&&run.owner==self.target.window_nonce()&&
                    run.signal.upgrade().is_some_and(|signal|Arc::ptr_eq(&signal,&self.lease.signal)))||
                self.provider_decisions.iter().any(|decision|!rows.contains(&decision.binding)){
                return Err(unavailable());
            }
            Ok(action())
        }).map_err(|_|unavailable())?
    }
    async fn check_store(&self,window:&WebviewWindow)->Result<()>{
        self.confirm_current()?;
        let identity=self.identity.clone();
        tokio::time::timeout_at(tokio::time::Instant::from_std(self.deadline),
            operation(window.app_handle().clone(),move|store|store.user_mode_with(&identity,|package,enabled,bundle|{
                if !enabled{return Err(unavailable());}
                package.verified_user_mode_current(bundle)
            }))).await.map_err(|_|unavailable())??;
        self.confirm_current()
    }
    pub(in crate::extensions::broker) async fn recheck(&self,window:&WebviewWindow)->Result<()>{
        // Potentially blocking Store verification BEFORE final Git proof.
        // No asynchronous Store re-read after Git, and a local mutation
        // retires the run epoch immediately even while a read is pending.
        self.check_store(window).await?;
        tokio::time::timeout_at(tokio::time::Instant::from_std(self.deadline),
            self.target.recheck_user_mode(window)).await.map_err(|_|unavailable())?.map_err(|_|unavailable())?;
        self.confirm_current()
    }
}


/// User-selected native sticky binding. Exact package epochs invalidate it;
/// the runtime never silently chooses another plugin or version. It is not
/// serialized into a guest API and expires with the app process.
#[derive(Clone,PartialEq,Eq)]
struct ProviderBinding{
    consumer:Exact,provider:Exact,capability:String,version:String,operation:String,schema_digest:String,generation:Uuid,
}
impl ProviderBinding{
    fn same_slot(&self,other:&Self)->bool{
        self.consumer==other.consumer&&self.capability==other.capability&&self.operation==other.operation
    }
    fn same_selection(&self,other:&Self)->bool{
        self.same_slot(other)&&self.provider==other.provider&&self.version==other.version&&self.schema_digest==other.schema_digest
    }
    fn contract(&self)->(&str,&str,&str,&str){(&self.capability,&self.version,&self.operation,&self.schema_digest)}
}
struct PreparedProvider{binding:ProviderBinding,profile:Box<UserModeHostManifest>,component:Vec<u8>}
fn provider_compatible(consumer:&UserModeHostManifest,provider:&UserModeHostManifest,
    capability:&str,version:&str,operation:&str,digest:&str)->bool{
    if compiled_core_known(capability)||consumer.id()==provider.id()||!consumer.permissions().contains(&UserModeHostPermission::PlatformCapability)||
        provider.permissions()!=&BTreeSet::from([UserModeHostPermission::PlatformCapability])||!provider.consumes().is_empty(){return false;}
    if !consumer.consumes().iter().any(|c|c.capability_id==capability&&capability_version_matches(version,&c.version_range)&&
        c.operations.iter().any(|o|o.name==operation&&o.kind==CapabilityOperationKind::Request)){return false;}
    provider.provides().iter().any(|service|service.capability_id==capability&&service.version==version&&service.schema_digest==digest&&
        capability_contract_digest(service).is_ok_and(|actual|actual==digest)&&service.operations.iter().all(|o|o.kind==CapabilityOperationKind::Request)&&
        service.operations.iter().any(|o|o.name==operation&&o.kind==CapabilityOperationKind::Request))
}
/// Resolve all required compiled requests/events or explicitly selected
/// pure providers before the child launches, even if the guest never calls.
/// Optional missing services never select or acquire an implicit grant.
fn verify_required_capabilities(profile:&UserModeHostManifest,providers:&[PreparedProvider])->Result<()>{
    for consume in profile.consumes(){
        if consume.optional{continue;}
        for op in &consume.operations{
            if compiled_core_operation(&consume.capability_id,&consume.version_range,&op.name,op.kind){continue;}
            if compiled_core_known(&consume.capability_id)||op.kind!=CapabilityOperationKind::Request||!providers.iter().any(|provider|provider.binding.capability==consume.capability_id&&
                provider.binding.operation==op.name&&capability_version_matches(&provider.binding.version,&consume.version_range)){
                return Err(invalid("Required typed provider operation is not explicitly selected."));
            }
        }
    }
    Ok(())
}
fn typed_material(store:&crate::extensions::registry::Store,identity:&Exact)->Result<(Box<UserModeHostManifest>,Vec<u8>)>{
    store.user_mode_with(identity,|package,enabled,bundle|{
        if !enabled{return Err(unavailable());}
        match package.user_mode_material(bundle)?{
            UserModeMaterial::Typed{profile,component}=>Ok((profile,component)),
            UserModeMaterial::Abi1(_)=>Err(unavailable()),
        }
    })
}
fn validate_binding(store:&crate::extensions::registry::Store,binding:ProviderBinding)->Result<PreparedProvider>{
    let (consumer,_)=typed_material(store,&binding.consumer)?;
    let (provider,component)=typed_material(store,&binding.provider)?;
    let (capability,version,operation,digest)=binding.contract();
    if !provider_compatible(&consumer,&provider,capability,version,operation,digest){return Err(unavailable());}
    Ok(PreparedProvider{binding,profile:provider,component})
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct ProviderChoice{
    provider:Exact,capability_id:String,version:String,operation:String,schema_digest:String,selected:bool,
}
#[tauri::command]
pub(crate) async fn executable_user_mode_capability_choices(window:WebviewWindow,consumer:Exact)->Result<Vec<ProviderChoice>>{
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let selected=runtime.current_bindings(&consumer)?;
    let rows=operation(window.app_handle().clone(),move|store|{
        let (profile,_)=typed_material(&store,&consumer)?;
        if !profile.provides().is_empty()||!profile.permissions().contains(&UserModeHostPermission::PlatformCapability){return Ok(vec![]);}
        let mut result=Vec::new();
        for provider in store.quarantine_list()?{
            if provider.identity.id==consumer.identity.id{continue;}
            let Ok((candidate,_))=typed_material(&store,&provider)else{continue;};
            for service in candidate.provides(){
                for operation in &service.operations{
                    if !provider_compatible(&profile,&candidate,&service.capability_id,&service.version,&operation.name,&service.schema_digest){continue;}
                    if result.len()>=64{return Err(unavailable());}
                    let binding=ProviderBinding{consumer:consumer.clone(),provider:provider.clone(),capability:service.capability_id.clone(),
                        version:service.version.clone(),operation:operation.name.clone(),schema_digest:service.schema_digest.clone(),generation:Uuid::nil()};
                    let chosen=selected.iter().any(|current|current.same_selection(&binding));
                    result.push(ProviderChoice{provider:provider.clone(),capability_id:binding.capability,version:binding.version,
                        operation:binding.operation,schema_digest:binding.schema_digest,selected:chosen});
                }
            }
        }
        Ok(result)
    }).await?;
    owner.recheck(&window)?;Ok(rows)
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct ProviderSelection{
    provider:Exact,capability_id:String,version:String,operation:String,schema_digest:String,
}
#[tauri::command]
pub(crate) async fn executable_user_mode_bind_capability(window:WebviewWindow,consumer:Exact,selection:ProviderSelection)->Result<()>{
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let lease=runtime.reserve(Some(consumer.clone()),owner.window_nonce())?;
    let expires=Instant::now().checked_add(CONFIRM_LIMIT).ok_or_else(unavailable)?;
    let binding=ProviderBinding{consumer,provider:selection.provider,capability:selection.capability_id,
        version:selection.version,operation:selection.operation,schema_digest:selection.schema_digest,generation:Uuid::new_v4()};
    let check=binding.clone();
    operation(window.app_handle().clone(),move|store|validate_binding(&store,check).map(|_|())).await?;
    owner.recheck(&window)?;runtime.check(&lease)?;
    confirm(&window,lease.signal.clone(),"Select typed capability provider",format!(
        "Consumer: {} @ {}\nConsumer package SHA-256: {}\nProvider: {} @ {}\nProvider package SHA-256: {}\nCapability: {} @ {} / {}\nContract SHA-256: {}\n\nSelect this exact read/pure provider for the app session? Each consumer run separately confirms at most one bounded request to this provider. Provider receives only typed input, no files, storage, network, credentials or other capability. No silent fallback.",
        binding.consumer.identity.id,binding.consumer.identity.version,binding.consumer.identity.package_sha256,
        binding.provider.identity.id,binding.provider.identity.version,binding.provider.identity.package_sha256,
        binding.capability,binding.version,binding.operation,binding.schema_digest),"Select provider").await?;
    owner.recheck(&window)?;runtime.check(&lease)?;
    let check=binding.clone();
    operation(window.app_handle().clone(),move|store|validate_binding(&store,check).map(|_|())).await?;
    owner.recheck(&window)?;
    owner.with_commit(||{if Instant::now()>=expires{return Err(unavailable());}runtime.set_binding(&lease,binding)})
}
#[tauri::command]
pub(crate) async fn executable_user_mode_unbind_capability(window:WebviewWindow,consumer:Exact,selection:ProviderSelection)->Result<bool>{
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let binding=ProviderBinding{consumer,provider:selection.provider,capability:selection.capability_id,
        version:selection.version,operation:selection.operation,schema_digest:selection.schema_digest,generation:Uuid::nil()};
    owner.recheck(&window)?;
    owner.with_commit(||runtime.unbind(&binding))
}

/// Native explicit one-run paired provider decision. The independent
/// provider child has its own slot/nonce and only a context-request lane.
pub(in crate::extensions::broker) struct UserModeProviderDecision<'a>{
    runtime:&'a UserModeRuntime,parent_signal:Arc<AtomicBool>,epoch:u64,target:WorkerTargetLease,
    binding:ProviderBinding,profile:Box<UserModeHostManifest>,component:Vec<u8>,
    deadline:Instant,nonce:Uuid,taken:AtomicBool,
}
impl UserModeProviderDecision<'_>{
    pub(in crate::extensions::broker) fn identity(&self)->&Exact{&self.binding.provider}
    pub(in crate::extensions::broker) fn profile(&self)->&UserModeHostManifest{&self.profile}
    pub(in crate::extensions::broker) fn target(&self)->&WorkerTargetLease{&self.target}
    pub(in crate::extensions::broker) fn deadline(&self)->Instant{self.deadline}
    pub(in crate::extensions::broker) fn nonce(&self)->Uuid{self.nonce}
    pub(in crate::extensions::broker) fn contract(&self)->(&str,&str,&str,&str){self.binding.contract()}
    pub(in crate::extensions::broker) fn confirm_current(&self)->Result<()>{
        if self.parent_signal.load(Ordering::Acquire)||live_epoch(&self.runtime.epoch)!=Some(self.epoch)||Instant::now()>=self.deadline||
            !self.runtime.binding_current(&self.binding)?{return Err(unavailable());}
        self.target.confirm_current_head_generation().map_err(|_|unavailable())
    }
    pub(in crate::extensions::broker) async fn recheck(&self,window:&WebviewWindow)->Result<()>{
        self.confirm_current()?;
        let check=self.binding.clone();
        tokio::time::timeout_at(tokio::time::Instant::from_std(self.deadline),
            operation(window.app_handle().clone(),move|store|validate_binding(&store,check).map(|_|())))
            .await.map_err(|_|unavailable())??;
        tokio::time::timeout_at(tokio::time::Instant::from_std(self.deadline),self.target.recheck_user_mode(window))
            .await.map_err(|_|unavailable())?.map_err(|_|unavailable())?;
        self.confirm_current()
    }
    /// Exact provider acceptance runs under the same native owner/global
    /// binding order as unbind. The callback is bounded synchronous broker
    /// completion/take or a single nonblocking pipe write poll, never I/O wait.
    pub(in crate::extensions::broker) fn with_current_binding<T>(&self,action:impl FnOnce()->T)->Result<T>{
        self.target.with_current_user_mode(||{
            let active=self.runtime.active.lock().map_err(|_|unavailable())?;
            let rows=self.runtime.bindings.lock().map_err(|_|unavailable())?;
            if self.parent_signal.load(Ordering::Acquire)||live_epoch(&self.runtime.epoch)!=Some(self.epoch)||
                Instant::now()>=self.deadline||!rows.contains(&self.binding)||
                !active.as_ref().is_some_and(|run|run.identity.as_ref()==Some(&self.binding.consumer)&&run.owner==self.target.window_nonce()&&
                    run.signal.upgrade().is_some_and(|signal|Arc::ptr_eq(&signal,&self.parent_signal))){
                return Err(unavailable());
            }
            Ok(action())
        }).map_err(|_|unavailable())?
    }
    fn take_child(&self)->Result<(Arc<AtomicBool>,Vec<u8>)>{
        self.confirm_current()?;
        self.taken.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).map_err(|_|unavailable())?;
        Ok((self.runtime.provider_slot()?,self.component.clone()))
    }
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct UserModeStatus{
    kind:&'static str,exact:Exact,enabled:bool,worker_available:bool,role:&'static str,target_prepared:bool,
    language_sandbox:bool,os_containment:bool,protected_mode:bool,reason:&'static str,
}
fn status(exact:Exact,state:(bool,bool,bool,&'static str),worker_available:bool,target_prepared:bool)->UserModeStatus{
    let (enabled,developer_allowed,compatible,role)=state;
    UserModeStatus{kind:"user-mode",exact,enabled,worker_available,role,target_prepared,language_sandbox:true,
        os_containment:false,protected_mode:false,reason:if !worker_available{"worker-unavailable"}else if !compatible{"incompatible-package"}else if !enabled{"disabled"}else if !developer_allowed{"developer-mode-required"}else if role=="unsupported-mixed"{"unsupported-profile"}else{"ready"}}
}
async fn read_status(window:&WebviewWindow,identity:Exact,runtime:&UserModeRuntime)->Result<UserModeStatus>{
    let owner=UserModeOwner::capture(window)?;
    let check=identity.clone();let state=operation(window.app_handle().clone(),move|store|store.user_mode_status(&check)).await?;
    let available=tokio::time::timeout(CONFIRM_LIMIT,runtime.worker(window.app_handle().clone())).await
        .is_ok_and(|worker|worker.is_ok());
    owner.recheck(window)?;
    // Recheck exact row after the worker verification; no stale status.
    let check=identity.clone();
    let now=operation(window.app_handle().clone(),move|store|store.user_mode_status(&check)).await?;
    owner.recheck(window)?;
    if now!=state{return Err(unavailable());}
    Ok(status(identity,state,available,WorkerTargetLease::user_mode_prepared(window)))
}
#[tauri::command]
pub(crate) async fn executable_user_mode_list(window:WebviewWindow)->Result<Vec<Exact>>{
    let owner=UserModeOwner::capture(&window)?;
    let result=operation(window.app_handle().clone(),|store|store.quarantine_list()).await?;
    owner.recheck(&window)?;Ok(result)
}
#[tauri::command]
pub(crate) async fn executable_user_mode_inspect(window:WebviewWindow,identity:Exact)->Result<QuarantineInspection>{
    let owner=UserModeOwner::capture(&window)?;
    let result=operation(window.app_handle().clone(),move|store|store.user_mode_inspect(&identity)).await?;
    owner.recheck(&window)?;Ok(result)
}
#[tauri::command]
pub(crate) async fn executable_user_mode_prepare_context(window:WebviewWindow)->Result<crate::extensions::broker::harness_selection::host_context::live_target::ContextStatus>{
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let lease=runtime.reserve(None,owner.window_nonce())?;
    let _worker=tokio::time::timeout(CONFIRM_LIMIT,runtime.worker(window.app_handle().clone())).await.map_err(|_|unavailable())??;
    owner.recheck(&window)?;
    crate::extensions::broker::harness_selection::host_context::live_target::prepare_user_mode_context(window.clone(),lease.signal.clone()).await
}
#[tauri::command]
pub(crate) async fn executable_user_mode_revoke_context(window:WebviewWindow)->Result<()>{
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    owner.recheck(&window)?;runtime.retire();owner.revoke_context().map_err(|_|unavailable())?;
    if let Some(broker)=window.app_handle().try_state::<super::executable::native_broker::NativeInvocationBroker>(){broker.retire_context();}
    actions::invalidate_window(&window);
    Ok(())
}
#[tauri::command]
pub(crate) async fn executable_user_mode_status(window:WebviewWindow,identity:Exact)->Result<UserModeStatus>{
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    read_status(&window,identity,&runtime).await
}
async fn confirm(window:&WebviewWindow,signal:Arc<AtomicBool>,title:&str,message:String,button:&str)->Result<()>{
    if signal.load(Ordering::Acquire){return Err(unavailable());}
    confirm_held(window,signal,title,message,button).await
}
async fn confirm_held(window:&WebviewWindow,hold:impl Send+'static,title:&str,message:String,button:&str)->Result<()>{
    let(tx,rx)=tokio::sync::oneshot::channel();
    window.dialog().message(message).title(title).kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(button.into(),"Cancel".into())).parent(window)
        .show(move|approved|{let _hold=hold;let _=tx.send(approved);});
    if !tokio::time::timeout(CONFIRM_LIMIT,rx).await.map_err(|_|unavailable())?.map_err(|_|unavailable())?{
        return Err(invalid("Native user-mode approval cancelled."));
    }
    Ok(())
}
/// Cancellation fence for a queued Store mutation, same native semantics as
/// the existing executable quarantine IPC. No action after cancellation.
struct CommitFence(Arc<Mutex<bool>>);
impl CommitFence{fn new()->Self{Self(Arc::new(Mutex::new(false))) }}
impl Drop for CommitFence{fn drop(&mut self){if let Ok(mut value)=self.0.lock(){*value=true;}}}
async fn mutate(window:&WebviewWindow,identity:Exact,enabled:bool,runtime:&UserModeRuntime)->Result<Exact>{
    let owner=UserModeOwner::capture(window)?;
    let end=Instant::now().checked_add(CONFIRM_LIMIT).ok_or_else(unavailable)?;
    let fence=CommitFence::new();let cancel=fence.0.clone();
    let lease=if enabled{Some(runtime.reserve(Some(identity.clone()),owner.window_nonce())?)}else{None};
    if let Some(lease)=lease.as_ref(){
        let check=identity.clone();
        let declared=operation(window.app_handle().clone(),move|store|store.user_mode_with(&check,|p,_,bundle|{
            let material=p.user_mode_material(bundle)?;
            Ok(match material{UserModeMaterial::Abi1(_)=>"None (pure transform)".to_owned(),
                UserModeMaterial::Typed{profile,..}=>profile.permissions().iter().map(|permission|permission.label()).collect::<Vec<_>>().join(", ")})
        })).await?;
        let _worker=tokio::time::timeout_at(tokio::time::Instant::from_std(end),runtime.worker(window.app_handle().clone()))
            .await.map_err(|_|unavailable())??;
        owner.recheck(window)?;runtime.check(lease)?;
        let p=&identity.identity;
        confirm(window,lease.signal.clone(),"Enable user-mode WASM plugin",format!(
            "Plugin: {} @ {}\nPublisher label (unverified): {}\nPackage SHA-256: {}\nSource lock SHA-256: {}\n\nAllow this exact immutable package to request a separately confirmed user-mode run? Declared typed permissions: {declared}. No ambient access, network, provider accounts, or commands. Each allowed scoped operation remains separately mediated. Language sandbox only; OS containment and independent protected approval unavailable.",
            p.id,p.version,p.publisher,p.package_sha256,p.source_lock_sha256),"Enable user mode").await?;
        owner.recheck(window)?;runtime.check(lease)?;
    }
    if Instant::now()>=end{return Err(unavailable());}
    // Every native registry epoch change retires all current operations.
    // A disable can cancel an in-flight run directly, without waiting for it.
    let commit_epoch=if let Some(lease)=lease.as_ref(){Some(runtime.retire_exact(lease)?)}else{runtime.retire();None};
    let host=window.app_handle().try_state::<HostContexts>().ok_or_else(unavailable)?;
    let transition=tokio::time::timeout_at(tokio::time::Instant::from_std(end),host.lock_local_profile_transition())
        .await.map_err(|_|unavailable())?;
    let epoch=runtime.epoch.clone();let native_window=window.clone();
    let current=operation(window.app_handle().clone(),move|store|{
        let _transition=transition;
        let guard=cancel.lock().map_err(|_|unavailable())?;
        if *guard||Instant::now()>=end||commit_epoch.is_some_and(|expected|live_epoch(&epoch)!=Some(expected)){return Err(unavailable());}
        owner.recheck(&native_window)?;
        let result=owner.with_commit(||{
            if commit_epoch.is_some_and(|expected|live_epoch(&epoch)!=Some(expected)){return Err(unavailable());}
            store.user_mode_set(&identity,enabled)
        });drop(guard);drop(_transition);
        if result.is_ok(){actions::invalidate_window(&native_window);}result
    }).await?;
    drop(lease);
    Ok(current)
}
#[tauri::command]
pub(crate) async fn executable_user_mode_enable(window:WebviewWindow,identity:Exact)->Result<UserModeStatus>{
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let updated=mutate(&window,identity,true,&runtime).await?;
    read_status(&window,updated,&runtime).await
}
#[tauri::command]
pub(crate) async fn executable_user_mode_disable(window:WebviewWindow,identity:Exact)->Result<UserModeStatus>{
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let updated=mutate(&window,identity,false,&runtime).await?;
    read_status(&window,updated,&runtime).await
}


#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct UserModeCancel{kind:&'static str,requested:bool}
/// Request cancellation for the same exact active native owner/installation.
/// A true response means cancellation requested, not actual reaped proof.
#[tauri::command]
pub(crate) async fn executable_user_mode_cancel(window:WebviewWindow,identity:Exact,request_id:String)->Result<UserModeCancel>{
    let owner=UserModeOwner::capture_observer(&window)?;
    let request=actions::request_nonce(&request_id)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    owner.recheck(&window)?;
    let requested=owner.with_commit(||runtime.cancel_exact(&identity,owner.window_nonce(),request))?;
    Ok(UserModeCancel{kind:"cancel-requested",requested})
}

/// User-mode local directory acquisition remains Developer Mode-only. The
/// renderer never provides a path and installed bytes remain disabled.
#[tauri::command]
pub(crate) async fn executable_user_mode_install_local(window:WebviewWindow,replace:Option<Exact>)->Result<Vec<Exact>>{
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let lease=runtime.reserve(None,owner.window_nonce())?;
    let deadline=Instant::now().checked_add(Duration::from_secs(180)).ok_or_else(unavailable)?;
    let app=window.app_handle().clone();
    operation(app.clone(),|store|store.require_developer_mode()).await?;
    let _worker=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),runtime.worker(app.clone())).await
        .map_err(|_|unavailable())??;
    owner.recheck(&window)?;runtime.check(&lease)?;
    let(tx,rx)=tokio::sync::oneshot::channel();
    let picker=window.dialog().file().set_title("Select local user-mode WASM package directory").set_can_create_directories(false);
    #[cfg(any(windows,target_os="macos"))]
    let picker=picker.set_parent(&window);
    let held=lease.signal.clone();
    picker.pick_folder(move|path|{let _held=held;let _=tx.send(path);});
    let path=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),rx).await.map_err(|_|unavailable())?
        .map_err(|_|unavailable())?.ok_or_else(||invalid("Native selection cancelled."))?;
    let path=path.into_path().map_err(|_|unavailable())?;
    owner.recheck(&window)?;runtime.check(&lease)?;
    let held=lease.signal.clone();
    let material=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
        tauri::async_runtime::spawn_blocking(move||{let _held=held;crate::extensions::acquisition::executable::local(&path)}))
        .await.map_err(|_|unavailable())?.map_err(|_|unavailable())??;
    let package=DisabledPackage::from_material(material,&app.package_info().version.to_string())?;
    if !package.user_mode_requires_developer()?{return Err(unavailable());}
    let identity=package.identity()?;
    let replacing=if let Some(old)=replace.as_ref(){
        let rows=operation(app.clone(),|store|store.quarantine_list()).await?;
        if !rows.contains(old)||old.identity.id!=identity.id||old.identity.publisher!=identity.publisher||old.identity.origin_sha256!=identity.origin_sha256{return Err(unavailable());}
        format!("Replace {} @ {}, previous SHA-256 {}. Replacement remains disabled.\n",old.identity.id,old.identity.version,old.identity.package_sha256)
    }else{"Install a new disabled local package.\n".into()};
    owner.recheck(&window)?;runtime.check(&lease)?;
    confirm(&window,lease.signal.clone(),"Install disabled local user-mode plugin",format!(
        "{replacing}Plugin: {} @ {}\nPublisher label (unverified): {}\nPackage SHA-256: {}\nSource lock SHA-256: {}\n\nCopy exact local material only, no source-directory execution or capability grant. Local Developer Mode remains required.",
        identity.id,identity.version,identity.publisher,identity.package_sha256,identity.source_lock_sha256),"Install disabled").await?;
    owner.recheck(&window)?;runtime.check(&lease)?;
    let expected=runtime.retire_exact(&lease)?;
    let epoch=runtime.epoch.clone();let native_window=window.clone();
    let fence=CommitFence::new();let cancel=fence.0.clone();
    let host=window.app_handle().try_state::<HostContexts>().ok_or_else(unavailable)?;
    let transition=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),host.lock_local_profile_transition())
        .await.map_err(|_|unavailable())?;
    operation(app,move|store|{
        let _transition=transition;
        let guard=cancel.lock().map_err(|_|unavailable())?;
        if *guard||Instant::now()>=deadline||live_epoch(&epoch)!=Some(expected){return Err(unavailable());}
        owner.recheck(&native_window)?;
        let result=owner.with_commit(||store.quarantine_install(package,replace.as_ref()));drop(guard);drop(_transition);
        if result.is_ok(){actions::invalidate_window(&native_window);}result
    }).await
}
#[tauri::command]
pub(crate) async fn executable_user_mode_remove(window:WebviewWindow,identity:Exact)->Result<Vec<Exact>>{
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let app=window.app_handle().clone();
    let rows=operation(app.clone(),|store|store.quarantine_list()).await?;
    if !rows.contains(&identity){return Err(unavailable());}
    let deadline=Instant::now().checked_add(CONFIRM_LIMIT).ok_or_else(unavailable)?;
    // Removal must be possible during a run, which it cancels. This separate
    // native confirmation never authorizes execution.
    let removal=Arc::new(runtime.management.clone().try_acquire_owned().map_err(|_|unavailable())?);
    confirm_held(&window,removal.clone(),"Remove user-mode WASM package",format!(
        "Remove {} @ {}?\nPackage SHA-256: {}\n\nAny active operation is cancelled and only this stored material is removed. Source files/remote package are not changed.",
        identity.identity.id,identity.identity.version,identity.identity.package_sha256),"Remove").await?;
    owner.recheck(&window)?;runtime.retire();
    let fence=CommitFence::new();let cancel=fence.0.clone();let native_window=window.clone();
    operation(app,move|store|{
        let _reservation=removal;
        let guard=cancel.lock().map_err(|_|unavailable())?;
        if *guard||Instant::now()>=deadline{return Err(unavailable());}
        owner.recheck(&native_window)?;
        let result=owner.with_commit(||store.quarantine_revoke(&identity));drop(guard);
        if result.is_ok(){actions::invalidate_window(&native_window);}result
    }).await
}

/// Affine remote acquisition commit from exact native consent and the actual
/// compiled App resource pin; not a general source/guest/strict trust permit.
pub(in crate::extensions) struct UserModeRemoteInstallPermit{
    _worker:UserModeWorker,identity:Identity,expires:Instant,
}
impl UserModeRemoteInstallPermit{
    pub(in crate::extensions) fn recheck(&self,package:&DisabledPackage,bundle:&str)->Result<()>{
        if Instant::now()>=self.expires||package.identity()?!=self.identity||
            package.user_mode_requires_developer()?{return Err(unavailable());}
        package.verified_user_mode_current(bundle)
    }
}
/// User-approved public immutable GitHub/npm only, independent of local
/// Developer Mode. Installs disabled material, never starts Worker or grants
/// operations. Existing local directory acquisition stays Developer Mode.
#[tauri::command]
pub(crate) async fn executable_user_mode_install_remote(window:WebviewWindow,source:String,replace:Option<Exact>)->Result<Vec<Exact>>{
    if source.is_empty()||source.len()>1024||source.chars().any(char::is_control){return Err(unavailable());}
    let owner=UserModeOwner::capture(&window)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let lease=runtime.reserve(None,owner.window_nonce())?;
    let started=Instant::now();let expires=started.checked_add(Duration::from_secs(180)).ok_or_else(unavailable)?;
    let app=window.app_handle().clone();
    let worker=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),runtime.worker(app.clone()))
        .await.map_err(|_|unavailable())??;
    confirm(&window,lease.signal.clone(),"Acquire public user-mode plugin package",format!(
        "Fetch public immutable package metadata and inert bytes from this source?\n\n{source}\n\nNo credentials, package scripts or execution."),"Acquire only").await?;
    owner.recheck(&window)?;runtime.check(&lease)?;
    let material=tokio::time::timeout_at(tokio::time::Instant::from_std(expires),
        crate::extensions::acquisition::executable::acquire(&source,true)).await.map_err(|_|unavailable())??;
    let package=DisabledPackage::from_material(material,&app.package_info().version.to_string())?;
    if package.user_mode_requires_developer()?{return Err(unavailable());}
    let identity=package.identity()?;
    let replacing=if let Some(old)=replace.as_ref(){
        let rows=operation(app.clone(),|store|store.quarantine_list()).await?;
        if !rows.contains(old)||old.identity.id!=identity.id||old.identity.publisher!=identity.publisher||old.identity.origin_sha256!=identity.origin_sha256{
            return Err(unavailable());
        }
        format!("Replace {} @ {}, previous SHA-256 {}. Any replacement is disabled.\n",old.identity.id,old.identity.version,old.identity.package_sha256)
    }else{"Install a new disabled package.\n".into()};
    owner.recheck(&window)?;runtime.check(&lease)?;
    confirm(&window,lease.signal.clone(),"Install disabled user-mode plugin",format!(
        "{replacing}Plugin: {} @ {}\nPublisher label (unverified): {}\nPackage SHA-256: {}\nSource lock SHA-256: {}\n\nStore inert exact bytes only. No enable, publisher trust or execution.",
        identity.id,identity.version,identity.publisher,identity.package_sha256,identity.source_lock_sha256),"Install disabled").await?;
    owner.recheck(&window)?;runtime.check(&lease)?;
    if Instant::now()>=expires{return Err(unavailable());}
    let approved_epoch=runtime.retire_exact(&lease)?;
    let native_window=window.clone();let epoch=runtime.epoch.clone();
    let fence=CommitFence::new();let cancel=fence.0.clone();
    let result=operation(app,move|store|{
        // Real held resource verification outside native owner/commit locks.
        let mut worker=worker;worker.recheck().map_err(|_|unavailable())?;
        let permit=UserModeRemoteInstallPermit{_worker:worker,identity,expires};
        let guard=cancel.lock().map_err(|_|unavailable())?;
        if *guard||Instant::now()>=expires||live_epoch(&epoch)!=Some(approved_epoch){return Err(unavailable());}
        owner.recheck(&native_window)?;
        let result=owner.with_commit(||store.user_mode_install_remote(package,replace.as_ref(),permit));drop(guard);
        if result.is_ok(){actions::invalidate_window(&native_window);}result
    }).await;
    drop(lease);result
}

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct Input<'a>{schema_version:u32,revision:&'a str,staged:u32,unstaged:u32,untracked:u32,conflicted:u32}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Output{schema_version:u32,revision:String,summary:String}
fn parse_output(bytes:&[u8],head:&str)->Result<String>{
    if bytes.len()>2048{return Err(unavailable());}
    let value:Output=serde_json::from_slice(bytes).map_err(|_|unavailable())?;
    if value.schema_version!=1||value.revision!=head||value.summary.trim().is_empty()||
        value.summary.chars().count()>256||value.summary.chars().any(|c|c.is_control()||matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')){
        return Err(unavailable());
    }
    Ok(value.summary)
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct UserModeResult{
    kind:&'static str,capability:&'static str,request_id:String,revision:String,generation:String,
    summary:String,language_sandbox:bool,os_containment:bool,protected_mode:bool,
    #[serde(skip_serializing_if="Option::is_none")]
    review_note_proposal:Option<review_note::ReviewNoteOffer>,
}

#[tauri::command]
pub(crate) async fn executable_user_mode_run(window:WebviewWindow,identity:Exact,request_id:String)->Result<UserModeResult>{
    let owner=UserModeOwner::capture(&window)?;
    let request=actions::request_nonce(&request_id)?;
    let runtime=window.app_handle().try_state::<UserModeRuntime>().ok_or_else(unavailable)?;
    let lease=runtime.reserve_run(identity.clone(),owner.window_nonce(),request)?;
    let check=identity.clone();
    let material=operation(window.app_handle().clone(),move|store|store.user_mode_with(&check,|package,enabled,bundle|{
        if !enabled{return Err(unavailable());}
        package.user_mode_material(bundle)
    })).await?;
    let (profile,component)=match material{UserModeMaterial::Abi1(component)=>(None,component),
        UserModeMaterial::Typed{profile,component}=>(Some(profile),component)};
    let target=tokio::time::timeout(CONFIRM_LIMIT,WorkerTargetLease::capture_user_mode(&window)).await
        .map_err(|_|unavailable())?.map_err(|_|unavailable())?;
    let bindings=runtime.current_bindings(&identity)?;
    if bindings.len()>4{return Err(invalid("At most four explicit provider operations per user-mode run."));}
    let prepared_providers=if profile.is_some(){
        operation(window.app_handle().clone(),move|store|bindings.into_iter().map(|binding|validate_binding(&store,binding)).collect::<Result<Vec<_>>>()).await?
    }else{Vec::new()};
    if let Some(profile)=profile.as_ref(){
        if profile.permissions().is_empty(){return Err(invalid("Use a declared user-mode action instead."));}
        if !profile.provides().is_empty(){return Err(invalid("This pure provider is invoked only through a selected typed capability binding."));}
        verify_required_capabilities(profile,&prepared_providers)?;
    }
    let permissions=profile.as_ref().map(|profile|profile.permissions().clone()).unwrap_or_default();
    let needs_snapshot=permissions.contains(&UserModeHostPermission::SnapshotRead);
    let needs_diff=permissions.contains(&UserModeHostPermission::DiffRead);
    let select_deadline=target.deadline().min(Instant::now().checked_add(CONFIRM_LIMIT).ok_or_else(unavailable)?);
    let selection=if needs_snapshot||needs_diff{
        owner.recheck(&window)?;runtime.check(&lease)?;
        Some(target.pick_user_mode_file(&window,needs_diff,select_deadline,lease.signal.clone()).await.map_err(|_|unavailable())?
            .ok_or_else(||invalid("Native file selection cancelled."))?)
    }else{None};
    let p=&identity.identity;
    let checkout=target.display_checkout().map_err(|_|unavailable())?;
    let head=target.context().head();
    let details=if profile.is_some(){
        let labels=permissions.iter().map(|permission|permission.label()).collect::<Vec<_>>().join(", ");
        let selection_text=if let Some(selection)=selection.as_ref(){
            target.user_mode_selection_summary(selection,&permissions).map_err(|_|unavailable())?
        }else{"No selected files.".into()};
        let platform=if permissions.contains(&UserModeHostPermission::PlatformCapability){
            let declared=profile.as_ref().map(|p|compiled_core_declaration_summary(p)).unwrap_or_default();
            if declared.is_empty(){"\nNo compatible compiled Core contract available for these declarations.".into()}
            else{format!("\nExplicit compiled Core contracts for this run:\n{declared}")}
        }else{String::new()};
        let providers=prepared_providers.iter().map(|provider|{
            let binding=&provider.binding;format!("\nSelected provider: {} @ {} / {}, {} @ {} (package SHA-256 {}, contract SHA-256 {}). At most one typed request; provider receives no ambient Host permissions.",
                binding.capability,binding.version,binding.operation,binding.provider.identity.id,binding.provider.identity.version,
                binding.provider.identity.package_sha256,binding.schema_digest)
        }).collect::<String>();
        format!("User-mode typed Host permissions: {labels}.\n{selection_text}{platform}{providers}\nOnly individually scoped operations are mediated. No ambient filesystem, commands, network, credentials or provider accounts.")
    }else{"Pass only that revision and four bounded status counts (submodule internals excluded). No file contents, paths, accounts, network, commands or background grant.".into()};
    owner.recheck(&window)?;runtime.check(&lease)?;
    confirm(&window,lease.signal.clone(),"Run user-mode WASM plugin",format!(
        "Plugin: {} @ {}\nPublisher label (unverified): {}\nPackage SHA-256: {}\nCheckout: {}\nRevision: {}\n\n{details}\nOutput is an untrusted plugin summary. Language sandbox; no OS containment or independent protected approval.",
        p.id,p.version,p.publisher,p.package_sha256,checkout,head),"Run once").await?;
    owner.recheck(&window)?;runtime.check(&lease)?;
    let deadline=target.deadline().min(Instant::now().checked_add(RUN_LIMIT).ok_or_else(unavailable)?);
    let provider_decisions=prepared_providers.into_iter().map(|provider|UserModeProviderDecision{
        runtime:&runtime,parent_signal:lease.signal.clone(),epoch:lease.epoch,target:target.duplicate_for_user_mode(),
        binding:provider.binding,profile:provider.profile,component:provider.component,deadline,nonce:Uuid::new_v4(),taken:AtomicBool::new(false)
    }).collect();
    let context=UserModeInvocationContext{runtime:&runtime,lease,identity,target,deadline,nonce:Uuid::new_v4(),
        profile,approved_permissions:permissions,provider_decisions,review_note:Mutex::new(None)};
    context.recheck(&window).await?;
    let worker=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),runtime.worker(window.app_handle().clone())).await
        .map_err(|_|unavailable())??;
    let head=context.target.context().head();
    let input=if context.profile().is_some(){Vec::new()}else{
        let counts=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),context.target.capture_user_mode_status(&window,&context)).await
            .map_err(|_|unavailable())?.map_err(|_|unavailable())?;
        serde_json::to_vec(&Input{schema_version:1,revision:head,staged:counts[0],unstaged:counts[1],untracked:counts[2],conflicted:counts[3]})
            .map_err(|_|unavailable())?
    };
    let wire=WireIdentity{run:*context.nonce.as_bytes(),generation:*Uuid::new_v4().as_bytes(),component:sha(&component),input:sha(&input)};
    context.recheck(&window).await?;
    let until=deadline.min(Instant::now().checked_add(MAX_LIFETIME).ok_or_else(unavailable)?);
    let output=if context.profile().is_some(){
        run_typed(worker,&context,&window,selection.as_ref(),wire,component,until).await?
    }else{
        let frame=request_frame(wire,&component,&input).map_err(|_|unavailable())?;
        let signal=context.lease.signal.clone();
        // Retain exact signal in the blocking process owner; even an abandoned
        // IPC keeps the unique active slot until the real child is reaped.
        let mut owned=tauri::async_runtime::spawn_blocking(move||worker.execute(frame,&signal,until).map_err(|_|unavailable()));
        let raw=loop{
            tokio::select!{
                result=&mut owned=>break result.map_err(|_|unavailable())??,
                _=tokio::time::sleep(Duration::from_millis(200))=>{
                    context.confirm_current()?;
                    // Durable replacement/revoke is independently checked; a
                    // slow Store read cannot extend the child's wall deadline.
                    context.check_store(&window).await?;
                }
            }
        };
        response_frame(wire,&raw).map_err(|_|unavailable())?
    };
    if output.status!=WorkerStatus::Ok{return Err(unavailable());}
    let summary=parse_output(&output.output,head)?;
    context.recheck(&window).await?;
    owner.recheck(&window)?;context.confirm_current()?;
    let generation=context.target.context().generation().to_string();
    context.with_current_reply(||{
        let review_note_proposal=context.publish_review_note()?;
        Ok(UserModeResult{kind:"user-mode",capability:"giteverything.worktree-status",request_id,
            revision:head.to_owned(),generation,summary,language_sandbox:true,os_containment:false,protected_mode:false,review_note_proposal})
    })?
}


// Guard each actual async-write poll, not the whole awaiting future. Native
// owner/active/binding locks are released before Pending. Unbind/revoke can
// therefore stop a partially written frame; the owned child is then reaped.
trait NativePipeGate{
    fn accept<T>(&self,action:impl FnOnce()->T)->Result<T>;
}
impl NativePipeGate for UserModeInvocationContext<'_>{
    fn accept<T>(&self,action:impl FnOnce()->T)->Result<T>{self.with_current_reply(action)}
}
impl NativePipeGate for UserModeProviderDecision<'_>{
    fn accept<T>(&self,action:impl FnOnce()->T)->Result<T>{self.with_current_binding(action)}
}
struct CheckedPipe<'a,W,G>{writer:&'a mut W,gate:&'a G}
impl<W:tokio::io::AsyncWrite+Unpin,G:NativePipeGate> tokio::io::AsyncWrite for CheckedPipe<'_,W,G>{
    fn poll_write(self:std::pin::Pin<&mut Self>,cx:&mut std::task::Context<'_>,buf:&[u8])->std::task::Poll<std::io::Result<usize>>{
        let this=self.get_mut();
        this.gate.accept(||std::pin::Pin::new(&mut *this.writer).poll_write(cx,buf))
            .unwrap_or_else(|_|std::task::Poll::Ready(Err(std::io::Error::other("native Worker write retired"))))
    }
    fn poll_flush(self:std::pin::Pin<&mut Self>,cx:&mut std::task::Context<'_>)->std::task::Poll<std::io::Result<()>>{
        let this=self.get_mut();
        this.gate.accept(||std::pin::Pin::new(&mut *this.writer).poll_flush(cx))
            .unwrap_or_else(|_|std::task::Poll::Ready(Err(std::io::Error::other("native Worker write retired"))))
    }
    fn poll_shutdown(self:std::pin::Pin<&mut Self>,cx:&mut std::task::Context<'_>)->std::task::Poll<std::io::Result<()>>{
        std::pin::Pin::new(&mut *self.get_mut().writer).poll_shutdown(cx)
    }
}

/// A dropped IPC cannot abandon its actual typed worker. The reaper keeps
/// the exact active signal/slot alive until this Child has exited.
struct HostChild{
    child:Option<tokio::process::Child>,
    signal:Arc<AtomicBool>,
    provider_hold:Option<Arc<AtomicBool>>,
}
impl Drop for HostChild{
    fn drop(&mut self){
        if let Some(mut child)=self.child.take(){
            self.signal.store(true,Ordering::Release);let _=child.start_kill();
            let held=self.signal.clone();let provider=self.provider_hold.take();
            drop(tauri::async_runtime::spawn(async move{let _=child.wait().await;drop(held);drop(provider);}));
        }
    }
}
async fn run_typed(mut worker:UserModeWorker,context:&UserModeInvocationContext<'_>,window:&WebviewWindow,
    selection:Option<&SelectedFiles>,wire:WireIdentity,component:Vec<u8>,deadline:Instant)->Result<WorkerResult>{
    use tokio::io::AsyncReadExt;
    use std::process::Stdio;
    let prepared=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
        tauri::async_runtime::spawn_blocking(move||{
            let (path,cwd)=worker.checked_host_path().map_err(|_|unavailable())?;
            Ok::<_,String>((worker,path,cwd))
        })).await.map_err(|_|unavailable())?.map_err(|_|unavailable())??;
    let (worker,path,cwd)=prepared;
    let mut session=UserModeHostSession::open(&context.runtime.broker,context,window,selection).await.map_err(|_|unavailable())?;
    context.recheck(window).await?;
    if Instant::now()>=deadline{return Err(unavailable());}
    let mut command=tokio::process::Command::new(path);
    command.arg("--worker-user-mode-host-v1").current_dir(cwd).env_clear()
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
    #[cfg(windows)]{command.creation_flags(0x0800_0000);}
    let mut owned=HostChild{child:Some(command.spawn().map_err(|_|unavailable())?),signal:context.lease.signal.clone(),provider_hold:None};
    let child=owned.child.as_mut().ok_or_else(unavailable)?;
    let mut input=child.stdin.take().ok_or_else(unavailable)?;
    let mut output=child.stdout.take().ok_or_else(unavailable)?;
    let frame=initial_frame(wire,&component).map_err(|_|unavailable())?;
    let exchange=async{
        write_frame(&mut CheckedPipe{writer:&mut input,gate:context},&frame,deadline).await.map_err(|_|unavailable())?;
        let mut previous=0u32;
        loop{
            let frame=read_frame(&mut output,deadline).await.map_err(|_|unavailable())?;
            if frame.run!=wire.run{return Err(unavailable());}
            match frame.kind{
                HostFrameKind::Call=>{
                    let next=previous.checked_add(1).filter(|n|*n<=16).ok_or_else(unavailable)?;
                    if frame.sequence!=next{return Err(unavailable());}
                    context.confirm_current()?;
                    let reply=session.dispatch(context,window,frame).await.map_err(|_|unavailable())?;
                    if reply.kind!=HostFrameKind::Reply||reply.run!=wire.run||reply.sequence!=next{return Err(unavailable());}
                    context.confirm_current()?;
                    write_frame(&mut CheckedPipe{writer:&mut input,gate:context},&reply,deadline).await.map_err(|_|unavailable())?;
                    previous=next;
                }
                HostFrameKind::Final=>{
                    if frame.sequence!=previous||session.sequence()!=previous{return Err(unavailable());}
                    let terminal=final_frame(wire,session.sequence(),frame).map_err(|_|unavailable())?;
                    drop(input);
                    // Exact terminal EOF before successful reaping; no extra
                    // frames and no raw result if the child remains alive.
                    let mut extra=[0u8;1];
                    if output.read(&mut extra).await.map_err(|_|unavailable())?!=0{return Err(unavailable());}
                    let status=child.wait().await.map_err(|_|unavailable())?;
                    if !status.success(){return Err(unavailable());}
                    return Ok(terminal);
                }
                _=>return Err(unavailable()),
            }
        }
    };
    let monitoring=async{
        loop{
            tokio::time::sleep(Duration::from_millis(100)).await;
            context.confirm_current()?;
        }
    };
    let result=tokio::select!{
        result=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),exchange)=>result.map_err(|_|unavailable())??,
        observed=monitoring=>{let _:std::result::Result<(),String>=observed;return Err(unavailable())},
    };
    // Reaped successfully; do not kill a recycled PID in Drop.
    drop(owned.child.take());
    let signal=context.lease.signal.clone();
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
        tauri::async_runtime::spawn_blocking(move||{
            let mut worker=worker;let _held=signal;worker.recheck().map_err(|_|unavailable())
        })).await.map_err(|_|unavailable())?.map_err(|_|unavailable())??;
    context.confirm_current()?;
    Ok(result)
}


/// Separate on-demand child for the exact paired native provider decision.
/// This never enters UserModeHostSession or a second capability dispatcher.
impl UserModeInvocationContext<'_>{
    pub(in crate::extensions::broker) async fn run_provider(&self,window:&WebviewWindow,decision:&UserModeProviderDecision<'_>,
        host:&mut ProviderHostSession)->Result<Vec<u8>>{
        if !self.provider_decisions.iter().any(|owned|std::ptr::eq(owned,decision))||host.run()!=decision.nonce(){return Err(unavailable());}
        self.confirm_current()?;decision.recheck(window).await?;
        let deadline=host.deadline().min(decision.deadline()).min(self.deadline);
        if Instant::now()>=deadline{return Err(unavailable());}
        let (provider_hold,component)=decision.take_child()?;
        let worker=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),self.runtime.worker(window.app_handle().clone())).await
            .map_err(|_|unavailable())??;
        let (worker,path,cwd)=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
            tauri::async_runtime::spawn_blocking(move||{
                let mut worker=worker;let(path,cwd)=worker.checked_host_path().map_err(|_|unavailable())?;
                Ok::<_,String>((worker,path,cwd))
            })).await.map_err(|_|unavailable())?.map_err(|_|unavailable())??;
        decision.recheck(window).await?;
        self.confirm_current()?;if Instant::now()>=deadline{return Err(unavailable());}
        let wire=WireIdentity{run:*decision.nonce().as_bytes(),generation:*Uuid::new_v4().as_bytes(),
            component:sha(&component),input:sha(&[])};
        let initial=initial_frame(wire,&component).map_err(|_|unavailable())?;
        let mut command=tokio::process::Command::new(path);
        command.arg("--worker-user-mode-host-v1").current_dir(cwd).env_clear()
            .stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::null()).kill_on_drop(true);
        #[cfg(windows)]{command.creation_flags(0x08000000);}
        let mut owned=HostChild{child:Some(command.spawn().map_err(|_|unavailable())?),
            signal:self.lease.signal.clone(),provider_hold:Some(provider_hold)};
        let child=owned.child.as_mut().ok_or_else(unavailable)?;
        let mut input=child.stdin.take().ok_or_else(unavailable)?;
        let mut output=child.stdout.take().ok_or_else(unavailable)?;
        let exchange=async{
            use tokio::io::AsyncReadExt;
            write_frame(&mut CheckedPipe{writer:&mut input,gate:decision},&initial,deadline).await.map_err(|_|unavailable())?;
            let frame=read_frame(&mut output,deadline).await.map_err(|_|unavailable())?;
            if frame.kind!=HostFrameKind::Call||frame.run!=wire.run||frame.sequence!=1{return Err(unavailable());}
            decision.confirm_current()?;
            let reply=host.dispatch(frame).map_err(|_|unavailable())?;
            if reply.kind!=HostFrameKind::Reply||reply.run!=wire.run||reply.sequence!=1||host.sequence()!=1{return Err(unavailable());}
            decision.confirm_current()?;
            write_frame(&mut CheckedPipe{writer:&mut input,gate:decision},&reply,deadline).await.map_err(|_|unavailable())?;
            let frame=read_frame(&mut output,deadline).await.map_err(|_|unavailable())?;
            let terminal=final_frame(wire,host.sequence(),frame).map_err(|_|unavailable())?;
            if terminal.status!=WorkerStatus::Ok{return Err(unavailable());}
            drop(input);
            let mut extra=[0u8;1];
            if output.read(&mut extra).await.map_err(|_|unavailable())?!=0{return Err(unavailable());}
            let status=child.wait().await.map_err(|_|unavailable())?;
            if !status.success(){return Err(unavailable());}
            Ok(terminal.output)
        };
        let monitoring=async{
            loop{tokio::time::sleep(Duration::from_millis(100)).await;
                decision.confirm_current()?;}
        };
        let result=tokio::select!{
            result=tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),exchange)=>result.map_err(|_|unavailable())??,
            observed=monitoring=>{let _:std::result::Result<(),String>=observed;return Err(unavailable())},
        };
        drop(owned.child.take());
        let signal=self.lease.signal.clone();
        tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),
            tauri::async_runtime::spawn_blocking(move||{
                let mut worker=worker;let _held=signal;worker.recheck().map_err(|_|unavailable())
            })).await.map_err(|_|unavailable())?.map_err(|_|unavailable())??;
        decision.recheck(window).await?;self.confirm_current()?;
        if Instant::now()>=deadline{return Err(unavailable());}
        Ok(result)
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn user_mode_summary_exact_revision_no_extra_or_control(){
        let head="a".repeat(40);
        let valid=serde_json::json!({"schemaVersion":1,"revision":head,"summary":"Three changed files"});
        assert_eq!(parse_output(&serde_json::to_vec(&valid).unwrap(),&head).unwrap(),"Three changed files");
        for bad in [serde_json::json!({"schemaVersion":1,"revision":"b".repeat(40),"summary":"bad"}),
            serde_json::json!({"schemaVersion":1,"revision":head,"summary":"bad","path":"secret"}),
            serde_json::json!({"schemaVersion":1,"revision":head,"summary":"\n"}),
            serde_json::json!({"schemaVersion":1,"revision":head,"summary":"x".repeat(257)})]{
            assert!(parse_output(&serde_json::to_vec(&bad).unwrap(),&head).is_err());
        }
    }
    fn test_exact(id:&str)->Exact{
        Exact{identity:Identity{id:id.into(),publisher:id.split('.').next().unwrap().into(),version:"1.0.0".into(),
            package_sha256:"a".repeat(64),source_lock_sha256:"b".repeat(64),origin_sha256:"c".repeat(64),
            app_source_version:"1.0.0".into(),app_bundle_version:"1.0.0".into(),enabled:false},
            incarnation:Uuid::new_v4().to_string(),epoch:Uuid::new_v4().to_string()}
    }
    #[test]
    fn action_cancel_is_exact_and_late_admission_tombstoned(){
        let runtime=UserModeRuntime::new(PathBuf::from("unused"));
        let identity=test_exact("example.actions");let owner=Uuid::new_v4();
        let early=Uuid::new_v4();
        assert!(!runtime.cancel_action(&identity,owner,early,"inspect").unwrap());
        assert!(runtime.reserve_action(identity.clone(),owner,early,"inspect".into()).is_err());
        let first=Uuid::new_v4();let old=runtime.reserve_action(identity.clone(),owner,first,"inspect".into()).unwrap();
        assert!(!runtime.cancel_exact(&identity,owner,first).unwrap());
        assert!(!runtime.cancel_action(&identity,Uuid::new_v4(),first,"inspect").unwrap());
        assert!(!runtime.cancel_action(&identity,owner,first,"other").unwrap());
        assert!(runtime.check(&old).is_ok());drop(old);
        let second=Uuid::new_v4();let next=runtime.reserve_action(identity.clone(),owner,second,"other".into()).unwrap();
        assert!(!runtime.cancel_action(&identity,owner,first,"inspect").unwrap());
        assert!(runtime.check(&next).is_ok());
        assert!(runtime.cancel_action(&identity,owner,second,"other").unwrap());
        assert!(runtime.check(&next).is_err());drop(next);
        assert!(runtime.reserve_action(identity,owner,second,"other".into()).is_err());
    }
    #[test]
    fn user_mode_provider_sticky_exact_owner_selection_has_no_fallback(){
        let runtime=UserModeRuntime::new(PathBuf::from("unused"));
        let consumer=test_exact("example.consumer");let first=test_exact("example.provider");
        let second=test_exact("example.alternate");let owner=Uuid::new_v4();
        let lease=runtime.reserve(Some(consumer.clone()),owner).unwrap();
        let binding=ProviderBinding{consumer:consumer.clone(),provider:first,capability:"example.status".into(),
            version:"1.0.0".into(),operation:"read".into(),schema_digest:"f".repeat(64),generation:Uuid::new_v4()};
        runtime.set_binding(&lease,binding.clone()).unwrap();
        let mut updated=consumer.clone();updated.epoch=Uuid::new_v4().to_string();
        assert!(runtime.current_bindings(&updated).unwrap().is_empty());
        assert_eq!(runtime.current_bindings(&consumer).unwrap()[0].provider,binding.provider);
        let mut replacement=binding.clone();replacement.provider=second;
        runtime.set_binding(&lease,replacement.clone()).unwrap();
        let actual=runtime.current_bindings(&consumer).unwrap();
        assert_eq!(actual.len(),1);assert_eq!(actual[0].provider,replacement.provider);
        runtime.retire();assert!(runtime.current_bindings(&consumer).unwrap().is_empty());
        assert!(runtime.set_binding(&lease,binding).is_err());
    }
    #[tokio::test]
    async fn user_mode_provider_native_owner_retirement_invalidates_one_use_and_final_acceptance(){
        let (_temp,target)=WorkerTargetLease::fixture_user_mode_lease().await;
        let runtime=UserModeRuntime::new(PathBuf::from("unused"));
        let consumer=test_exact("example.consumer");let provider=test_exact("other.provider");
        let lease=runtime.reserve(Some(consumer.clone()),target.window_nonce()).unwrap();
        let component=b"\0asm\x0d\0\x01\0".to_vec();
        let mut service:crate::extensions::capability_manifest::CapabilityServiceDeclaration=serde_json::from_value(serde_json::json!({
            "capabilityId":"other.status","version":"1.0.0","schemaDigest":"0".repeat(64),
            "operations":[{"name":"read","kind":"request","request":{"type":"null"},"response":{"type":"boolean"},
                "maxRequestBytes":32,"maxResponseBytes":32,"timeoutMs":1000}]
        })).unwrap();
        service.schema_digest=capability_contract_digest(&service).unwrap();
        let digest=service.schema_digest.clone();
        let manifest=serde_json::json!({
            "schemaVersion":5,"id":"other.provider","publisher":"other","displayName":"Pure provider","version":"1.0.0","pluginApiVersion":"1.0.0",
            "runtime":{"kind":"user-mode-wasm","abi":"user-mode-host-v1","world":"giteverything:extension/user-mode-host@1.0.0",
                "entry":"component.wasm","componentBytes":component.len(),"componentSha256":sha(&component).iter().map(|byte|format!("{byte:02x}")).collect::<String>(),
                "imports":["giteverything:extension/host-operations@1.0.0"],"exports":["abi-version","run"]},
            "permissions":[{"capability":"platform.capability","scope":"approved-platform-contracts"}],"activationEvents":[],"provides":[service]
        });
        let profile=UserModeHostManifest::parse(manifest.to_string().as_bytes(),&component).unwrap();
        let binding=ProviderBinding{consumer,provider,capability:"other.status".into(),version:"1.0.0".into(),
            operation:"read".into(),schema_digest:digest,generation:Uuid::new_v4()};
        runtime.set_binding(&lease,binding.clone()).unwrap();
        let decision=UserModeProviderDecision{runtime:&runtime,parent_signal:lease.signal.clone(),epoch:lease.epoch,
            target:target.duplicate_for_user_mode(),binding,profile:Box::new(profile),component,
            deadline:Instant::now()+Duration::from_secs(5),nonce:Uuid::new_v4(),taken:AtomicBool::new(false)};
        assert_eq!(decision.with_current_binding(||7).unwrap(),7);
        let held=decision.take_child().unwrap();assert!(decision.take_child().is_err());
        use tokio::io::{AsyncReadExt,AsyncWriteExt};
        let (mut pipe,mut reader)=tokio::io::duplex(1);
        let mut checked=CheckedPipe{writer:&mut pipe,gate:&decision};
        checked.write_all(b"x").await.unwrap();
        target.fixture_retire_user_mode_owner();
        assert!(decision.confirm_current().is_err());
        assert!(decision.with_current_binding(||panic!("retired owner cannot publish")).is_err());
        // A pending reply cannot write another byte after actual owner
        // retirement, even though the native pipe was previously writable.
        assert!(checked.write_all(b"y").await.is_err());
        let mut observed=[0;1];reader.read_exact(&mut observed).await.unwrap();
        assert_eq!(&observed,b"x");
        drop(held);
    }
    #[test]
    fn user_mode_global_unbind_cancels_only_matching_active_consumer_and_rebind_is_fresh(){
        let runtime=UserModeRuntime::new(PathBuf::from("unused"));
        let consumer=test_exact("example.consumer");let provider=test_exact("other.provider");
        let old_owner=Uuid::new_v4();
        let lease=runtime.reserve(Some(consumer.clone()),old_owner).unwrap();
        let binding=ProviderBinding{consumer:consumer.clone(),provider,capability:"other.status".into(),version:"1.0.0".into(),
            operation:"read".into(),schema_digest:"f".repeat(64),generation:Uuid::new_v4()};
        runtime.set_binding(&lease,binding.clone()).unwrap();
        let mut foreign=binding.clone();foreign.consumer=test_exact("example.foreign");
        assert!(!runtime.unbind(&foreign).unwrap());assert!(runtime.check(&lease).is_ok());
        // The global host binding removal is not limited to the old window.
        assert!(runtime.unbind(&binding).unwrap());assert!(runtime.check(&lease).is_err());
        assert!(!runtime.binding_current(&binding).unwrap());drop(lease);
        let next=runtime.reserve(Some(consumer),Uuid::new_v4()).unwrap();
        let mut replacement=binding.clone();replacement.generation=Uuid::new_v4();
        runtime.set_binding(&next,replacement.clone()).unwrap();
        assert!(runtime.binding_current(&replacement).unwrap());
        assert!(!runtime.binding_current(&binding).unwrap());
    }
    #[test]
    fn user_mode_required_core_contract_incompatible_version_denied_before_any_guest_call(){
        let component=b"\0asm\x0d\0\x01\0";
        let profile=|capability:&str,name:&str,kind:&str,range:&str,optional:bool|{
            let manifest=serde_json::json!({
                "schemaVersion":5,"id":"other.consumer","publisher":"other","displayName":"Typed consumer","version":"1.0.0","pluginApiVersion":"1.0.0",
                "runtime":{"kind":"user-mode-wasm","abi":"user-mode-host-v1","world":"giteverything:extension/user-mode-host@1.0.0",
                    "entry":"component.wasm","componentBytes":component.len(),"componentSha256":sha(component).iter().map(|byte|format!("{byte:02x}")).collect::<String>(),
                    "imports":["giteverything:extension/host-operations@1.0.0"],"exports":["abi-version","run"]},
                "permissions":[{"capability":"platform.capability","scope":"approved-platform-contracts"}],"activationEvents":[],
                "consumes":[{"capabilityId":capability,"versionRange":range,"optional":optional,
                    "operations":[{"name":name,"kind":kind}]}]
            });
            UserModeHostManifest::parse(manifest.to_string().as_bytes(),component).unwrap()
        };
        assert!(verify_required_capabilities(&profile("giteverything.repo-context","read-context","request","^1.0.0",false),&[]).is_ok());
        assert!(verify_required_capabilities(&profile("giteverything.repo-context","read-context","request","^2.0.0",false),&[]).is_err());
        // Optional declaration does not select or grant an incompatible service.
        assert!(verify_required_capabilities(&profile("giteverything.repo-context","read-context","request","^2.0.0",true),&[]).is_ok());
        assert!(verify_required_capabilities(&profile("giteverything.worktree-status","status-changed","event","1.0.0",false),&[]).is_ok());
        assert!(verify_required_capabilities(&profile("giteverything.commit-history","read-first-parent-history","request","1.0.0",false),&[]).is_ok());
        assert!(verify_required_capabilities(&profile("giteverything.review-note","read-note","request","1.0.0",false),&[]).is_ok());
        assert!(verify_required_capabilities(&profile("giteverything.review-note","propose-create","request","1.0.0",false),&[]).is_ok());
        assert!(verify_required_capabilities(&profile("example.status","status-changed","event","1.0.0",false),&[]).is_err());
        assert!(verify_required_capabilities(&profile("example.status","status-changed","event","1.0.0",true),&[]).is_ok());
    }
    #[test]
    fn user_mode_provider_contract_matches_exact_request_not_event_or_ambient_profile(){
        use crate::extensions::capability_manifest::{CapabilityServiceDeclaration,CapabilityOperationDeclaration,CapabilityPayloadSchema};
        let component=b"\0asm\x0d\0\x01\0";
        let mut contract=CapabilityServiceDeclaration{capability_id:"example.status".into(),version:"1.0.0".into(),
            schema_digest:String::new(),operations:vec![CapabilityOperationDeclaration{name:"read".into(),kind:CapabilityOperationKind::Request,
                request:CapabilityPayloadSchema::Null{},response:CapabilityPayloadSchema::Null{},max_request_bytes:16,max_response_bytes:16,timeout_ms:1000}]};
        contract.schema_digest=capability_contract_digest(&contract).unwrap();
        let make=|id:&str,publisher:&str|serde_json::json!({
            "schemaVersion":5,"id":id,"publisher":publisher,"displayName":"Test","version":"1.0.0","pluginApiVersion":"1.0.0",
            "runtime":{"kind":"user-mode-wasm","abi":"user-mode-host-v1","world":"giteverything:extension/user-mode-host@1.0.0",
                "entry":"component.wasm","componentBytes":component.len(),"componentSha256":sha(component).iter().map(|byte|format!("{byte:02x}")).collect::<String>(),
                "imports":["giteverything:extension/host-operations@1.0.0"],"exports":["abi-version","run"]},
            "permissions":[{"capability":"platform.capability","scope":"approved-platform-contracts"}],"activationEvents":[]
        });
        let mut consumer=make("other.consumer","other");
        consumer["consumes"]=serde_json::json!([{"capabilityId":"example.status","versionRange":"^1.0.0","optional":false,"operations":[{"name":"read","kind":"request"}]}]);
        let consumer=UserModeHostManifest::parse(consumer.to_string().as_bytes(),component).unwrap();
        let mut provider=make("example.provider","example");provider["provides"]=serde_json::json!([contract]);
        let original=UserModeHostManifest::parse(provider.to_string().as_bytes(),component).unwrap();
        let digest=&original.provides()[0].schema_digest;
        assert!(provider_compatible(&consumer,&original,"example.status","1.0.0","read",digest));
        assert!(!provider_compatible(&consumer,&original,"example.status","2.0.0","read",digest));
        assert!(!provider_compatible(&consumer,&original,"example.status","1.0.0","event",digest));
        assert!(!provider_compatible(&consumer,&original,"example.status","1.0.0","read",&"0".repeat(64)));
        provider["permissions"]=serde_json::json!([{"capability":"platform.capability","scope":"approved-platform-contracts"},
            {"capability":"storage.own","scope":"own-install-provenance"}]);
        let ambient=UserModeHostManifest::parse(provider.to_string().as_bytes(),component).unwrap();
        assert!(!provider_compatible(&consumer,&ambient,"example.status","1.0.0","read",digest));
    }
    #[test]
    fn user_mode_cancel_is_exact_installation_and_native_owner_only(){
        let runtime=UserModeRuntime::new(PathBuf::from("unused"));
        let identity=Exact{identity:Identity{id:"example.status".into(),publisher:"example".into(),version:"1.0.0".into(),
            package_sha256:"a".repeat(64),source_lock_sha256:"b".repeat(64),origin_sha256:"c".repeat(64),
            app_source_version:"1.0.0".into(),app_bundle_version:"1.0.0".into(),enabled:false},
            incarnation:Uuid::new_v4().to_string(),epoch:Uuid::new_v4().to_string()};
        let owner=Uuid::new_v4();let early=Uuid::new_v4();
        assert!(!runtime.cancel_exact(&identity,owner,early).unwrap());
        assert!(runtime.reserve_run(identity.clone(),owner,early).is_err());
        let first=Uuid::new_v4();let lease=runtime.reserve_run(identity.clone(),owner,first).unwrap();
        let mut foreign=identity.clone();foreign.incarnation=Uuid::new_v4().to_string();
        assert!(!runtime.cancel_exact(&foreign,owner,first).unwrap());
        assert!(!runtime.cancel_exact(&identity,Uuid::new_v4(),first).unwrap());
        assert!(!runtime.cancel_action(&identity,owner,first,"inspect").unwrap());
        assert!(runtime.check(&lease).is_ok());drop(lease);
        let second=Uuid::new_v4();let lease=runtime.reserve_run(identity.clone(),owner,second).unwrap();
        assert!(!runtime.cancel_exact(&identity,owner,first).unwrap());
        assert!(runtime.check(&lease).is_ok());
        assert!(runtime.cancel_exact(&identity,owner,second).unwrap());
        assert!(runtime.check(&lease).is_err());drop(lease);
        assert!(runtime.reserve_run(identity,owner,second).is_err());
    }
    #[test]
    fn user_mode_runtime_retire_revokes_and_held_child_prevents_reentry(){
        let runtime=UserModeRuntime::new(PathBuf::from("unused"));
        let lease=runtime.reserve(None,Uuid::new_v4()).unwrap();let child=lease.signal.clone();
        assert!(runtime.check(&lease).is_ok());assert!(runtime.reserve(None,Uuid::new_v4()).is_err());
        runtime.retire();assert!(runtime.check(&lease).is_err());
        drop(lease);assert!(runtime.reserve(None,Uuid::new_v4()).is_err());drop(child);
        assert!(runtime.reserve(None,Uuid::new_v4()).is_ok());
    }
}
