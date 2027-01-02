//! Internal capability broker foundation. Deliberately not registered as Tauri
//! commands or a WASM import table: only a verified host can mint an instance,
//! context, or approval. Runtime/adapters will receive opaque handles, not
//! filesystem paths, credentials, or an ambient service object.
// Native notification transaction contract; real profile/storage/window issuer remains unavailable.
mod notification_inbox;
// Platform capability contracts and native provider/consumer registry.
mod capability_registry;
pub(crate) use capability_registry::CoreCapabilityHost;
// Passive native profile qualification; no durable inbox issuer or IPC.
mod notification_profile;
mod storage;
pub(crate) mod git_read;
mod git_identity;
// Main-window native local background media; no Extension/Agent grants.
pub(crate) mod background_media;
// Core-only project selection lease; native user selection issuer not yet wired.
pub(crate) mod project_context;
mod project_manifest_snapshot;
// Closed task plan/one-use authorization; no runtime spawn or IPC.
mod project_task_plan;
// Passive worker bytes/layout contract only. Signed deployment loader is closed.
pub(crate) mod worker_provenance;
// Separate closed executable v2 byte snapshot; no production constructor.
pub(crate) mod component_snapshot;
// Closed Core activation transaction and exact bounded worker protocol lifecycle.
pub(crate) mod worker_activation;
// Passive native-generation contract only; no IPC or provider wiring.
pub(crate) mod native_run;
// Closed passive host lifecycle; fixture authority never compiled in release.
pub(crate) mod passive_session;
// Bounded external Harness protocol; actual child fixture is test-only.
pub(crate) mod harness_process;
// Read-only selected external Harness executable identity; no launch authority.
pub(crate) mod harness_selection;
pub(crate) use harness_selection::native_approval::external_slot::adapter_transaction::user_local_runtime;
// Private Linux kernel peer adapter; no product authority or provider launch.
#[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
mod linux_companion_identity;
#[cfg(windows)]
mod windows_companion_identity;
#[cfg(target_os="macos")]
mod macos_companion_identity;

use serde::Serialize;
use serde_json::Value;
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use uuid::Uuid;

const MAX_INSTANCES: usize = 32;
const MAX_CONTEXTS: usize = 64;
const MAX_GRANTS: usize = 128;
const MAX_INFLIGHT: usize = 4;
const MAX_REQUEST_IDS: usize = 256;
const MAX_RESULT_BYTES: usize = 256 * 1024;
const MAX_APPROVAL: Duration = Duration::from_secs(3600);
const MAX_CALL: Duration = Duration::from_secs(60);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub(crate) enum ErrorCode {
    PermissionDenied,
    NotFound,
    StaleContext,
    Unsupported,
    RateLimited,
    Cancelled,
    Timeout,
    Conflict,
    InvalidInput,
    Internal,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BrokerError {
    pub code: ErrorCode,
    pub message: &'static str,
    pub retryable: bool,
    pub trace_id: UuidString,
}
// Uuid's serde feature is not required by the app. Serialize the already
// bounded opaque textual ID instead, never an OS handle or path.
type UuidString = String;
pub(crate) type BrokerResult<T> = Result<T, BrokerError>;
fn fail(code: ErrorCode, message: &'static str) -> BrokerError {
    BrokerError {
        code,
        message,
        retryable: matches!(code, ErrorCode::Timeout | ErrorCode::RateLimited | ErrorCode::Conflict),
        trace_id: Uuid::new_v4().to_string(),
    }
}
fn denied() -> BrokerError { fail(ErrorCode::PermissionDenied, "Capability approval is required.") }

/// Known capabilities. Unsupported variants are intentionally named so the
/// broker can explicitly refuse rather than accidentally grant a generic
/// command, HTTP, Git write, model, or process-launch capability.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum Capability {
    SnapshotRead,
    DiffRead,
    StorageOwn,
    UiContribute,
    CommandRegister,
    WorktreeRead,
    RepoCrossRead,
    ForgeRead,
    ChecksRead,
    DraftCreate,
    ForgeComment,
    ForgeApprove,
    ForgeMerge,
    GitStage,
    GitCommit,
    GitDestructive,
    AiRun,
    AiSendContext,
    HttpRequest,
    ProcessLaunch,
    NativeAdapter,
    BackgroundEvents,
    Notification,
}
impl Capability {
    fn supported(self) -> bool {
        // The host-only git_read adapter implements immutable selected-file
        // snapshot/diff inputs, and own storage is private. No external action
        // or arbitrary process write can be reached through a grant.
        matches!(self, Self::SnapshotRead | Self::DiffRead | Self::StorageOwn)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(crate) struct PackageIdentity {
    id: String,
    publisher: String,
    version: String,
    digest: String,
}
impl PackageIdentity {
    /// Host-only constructor. Caller MUST establish identity against the
    /// installed, enabled, verified immutable package registry first; plugin
    /// supplied names/digests are never used to activate an instance.
    pub(crate) fn verified(id: String, publisher: String, version: String, digest: String) -> BrokerResult<Self> {
        if !super::manifest::valid_id(&id)
            || id.split_once('.').map(|(p,_)|p)!=Some(publisher.as_str())
            || version.is_empty() || version.len()>128
            || !version.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'-'|b'+'))
            || !exact_hex(&digest,64) {
            return Err(fail(ErrorCode::InvalidInput,"Invalid verified package identity."));
        }
        Ok(Self{id,publisher,version,digest})
    }
    pub(crate) fn id(&self)->&str{&self.id}
    pub(crate) fn publisher(&self)->&str{&self.publisher}
    pub(crate) fn version(&self)->&str{&self.version}
    pub(crate) fn digest(&self)->&str{&self.digest}
    fn namespace(&self)->String {
        // Version and artifact digest are explicit parts of the namespace.
        // An update with a new version/digest cannot inherit private data
        // until a dedicated reviewed migration is implemented.
        let mut context=ring::digest::Context::new(&ring::digest::SHA256);
        for part in [&self.id,&self.publisher,&self.version,&self.digest] {
            context.update(&(part.len() as u64).to_be_bytes());
            context.update(part.as_bytes());
        }
        context.finish().as_ref().iter().map(|b|format!("{b:02x}")).collect()
    }
}
fn exact_hex(s:&str,len:usize)->bool{
    s.len()==len && s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
}
fn opaque_label(s:&str)->bool{
    !s.is_empty()&&s.len()<=128&&s.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))
}

/// Host-proven immutable snapshot/target identity. Opaque repository/worktree/
/// MR identifiers must be assigned by the trusted target resolver, never a cwd
/// or a branch name. SHA and generation are frozen with the context handle.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct VerifiedContext {
    repository: String,
    worktree: Option<String>,
    mr: Option<String>,
    base: String,
    head: String,
    generation: u64,
}
impl VerifiedContext {
    pub(crate) fn verified(repository:String,worktree:Option<String>,mr:Option<String>,
        base:String,head:String,generation:u64)->BrokerResult<Self>{
        if !opaque_label(&repository)||worktree.as_deref().is_some_and(|s|!opaque_label(s))
            ||mr.as_deref().is_some_and(|s|!opaque_label(s))||generation==0
            ||!matches!(base.len(),40|64)||!exact_hex(&base,base.len())||!exact_hex(&head,base.len()){
            return Err(fail(ErrorCode::InvalidInput,"Invalid verified context identity."));
        }
        Ok(Self{repository,worktree,mr,base,head,generation})
    }
    pub(crate) fn repository(&self)->&str{&self.repository}
    pub(crate) fn worktree(&self)->Option<&str>{self.worktree.as_deref()}
    pub(crate) fn mr(&self)->Option<&str>{self.mr.as_deref()}
    pub(crate) fn base(&self)->&str{&self.base}
    pub(crate) fn head(&self)->&str{&self.head}
    pub(crate) fn generation(&self)->u64{self.generation}
}

macro_rules! opaque_handle {
    ($name:ident)=> {
        #[derive(Debug,Clone,Copy,PartialEq,Eq,Hash)]
        pub(crate) struct $name(Uuid);
        impl $name {
            fn mint()->Self{Self(Uuid::new_v4())}
            pub(crate) fn wire_id(self)->String{self.0.to_string()}
        }
    }
}
opaque_handle!(InstanceId);
opaque_handle!(ContextId);
opaque_handle!(GrantId);
opaque_handle!(CallId);

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(crate) enum Scope {
    OwnStorage,
    Context(ContextId),
}
// Registry adapter maps the manifest's textual permission declarations to
// these audited scope classes. A consent cannot widen the declared class;
// concrete Context IDs are minted by the host and granted individually.
#[derive(Debug,Clone,Copy,PartialEq,Eq,Hash)]
enum DeclaredScope{OwnStorage,ExactContext}
#[derive(Debug,Clone,Copy,PartialEq,Eq,Hash)]
pub(crate) struct Declaration{capability:Capability,scope:DeclaredScope}
impl Declaration{
    pub(crate) fn own_storage()->Self{Self{capability:Capability::StorageOwn,scope:DeclaredScope::OwnStorage}}
    pub(crate) fn exact_context(capability:Capability)->Self{Self{capability,scope:DeclaredScope::ExactContext}}
    fn for_scope(capability:Capability,scope:Scope)->Self{
        Self{capability,scope:match scope {Scope::OwnStorage=>DeclaredScope::OwnStorage,Scope::Context(_)=>DeclaredScope::ExactContext}}
    }
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(crate) enum Lifetime {
    Once,
    Session,
}
#[derive(Debug,Clone)]
pub(crate) struct Cancellation {
    flag: Arc<AtomicBool>,
    deadline: Instant,
}
impl Cancellation {
    pub(crate) fn is_cancelled(&self)->bool{
        self.flag.load(Ordering::Acquire)||Instant::now()>=self.deadline
    }
    fn cancel(&self){self.flag.store(true,Ordering::Release);}
    fn check(&self)->BrokerResult<()>{
        if self.flag.load(Ordering::Acquire){return Err(fail(ErrorCode::Cancelled,"Call was cancelled."));}
        if Instant::now()>=self.deadline{return Err(fail(ErrorCode::Timeout,"Capability call deadline exceeded."));}
        Ok(())
    }
}
#[derive(Debug,Clone)]
pub(crate) struct Ticket {
    id:CallId,
    cancellation:Cancellation,
}
impl Ticket {
    pub(crate) fn id(&self)->CallId{self.id}
    pub(crate) fn cancellation(&self)->Cancellation{self.cancellation.clone()}
}
/// A host-delivered result carries the same exact instance, request and
/// context as the authorized call. There is no result channel for cancelled,
/// revoked, timed out, stale or mismatched work.
#[derive(Debug)]
pub(crate) struct Published<T>{
    pub instance:InstanceId,
    pub package:PackageIdentity,
    pub context:Option<ContextId>,
    pub context_binding:Option<VerifiedContext>,
    pub request_id:String,
    pub value:T,
}
struct Instance{
    package:PackageIdentity,
    declared:HashSet<Declaration>,
    seen:HashSet<String>,
}
struct Grant{
    instance:InstanceId,
    package:PackageIdentity,
    capability:Capability,
    scope:Scope,
    expires:Instant,
    lifetime:Lifetime,
    used:bool,
}
struct Pending{
    instance:InstanceId,
    context:Option<ContextId>,
    context_binding:Option<VerifiedContext>,
    capability:Capability,
    grant:GrantId,
    request_id:String,
    cancellation:Cancellation,
}
#[derive(Default)]
struct State{
    instances:HashMap<InstanceId,Instance>,
    contexts:HashMap<ContextId,VerifiedContext>,
    grants:HashMap<GrantId,Grant>,
    pending:HashMap<CallId,Pending>,
    cross:capability_registry::CrossState,
}
impl State {
    fn cancel_where(&mut self,predicate:impl Fn(&Pending)->bool){
        self.pending.retain(|_,pending|{
            if predicate(pending){pending.cancellation.cancel();false}else{true}
        });
    }
    fn revoke(&mut self,grant:GrantId){
        self.grants.remove(&grant);
        self.cancel_where(|pending|pending.grant==grant);
    }
    fn close_context(&mut self,context:ContextId){
        self.cross.revoke_context(context);
        self.contexts.remove(&context);
        self.grants.retain(|_,grant|grant.scope!=Scope::Context(context));
        self.cancel_where(|pending|pending.context==Some(context));
    }
    fn prune(&mut self,now:Instant){
        // Never leave canceled expired work occupying the concurrency limit.
        // Deadlines and grant lifetime are checked again when results return.
        let expired:Vec<_>=self.grants.iter().filter(|(_,g)|g.expires<=now).map(|(id,_)|*id).collect();
        for id in expired{self.revoke(id);}
        self.cancel_where(|p|p.cancellation.deadline<=now);
    }
}
/// Internal process-wide owner of extension authorization and capability calls.
/// Storage mutations and publication are serialized with revocation: once a
/// revocation/deactivation returns, no later result or storage write from
/// that grant can slip through. No call executes Git, network, AI or shell.
pub(crate) struct Broker{
    state:Mutex<State>,
    storage:storage::Storage,
}
impl Broker{
    pub(crate) fn new(app_data_root:PathBuf)->Self{
        Self{state:Mutex::new(State::default()),storage:storage::Storage::new(app_data_root)}
    }
    fn lock(&self)->BrokerResult<MutexGuard<'_,State>>{
        self.state.lock().map_err(|_|fail(ErrorCode::Internal,"Capability broker is unavailable."))
    }
    /// Only the trusted registry activation adapter calls this after checking
    /// installed digest, enabled state and declared manifest capabilities.
    /// No grant is inherited, even for the identical package on restart.
    pub(crate) fn activate(&self,package:PackageIdentity,declared:HashSet<Declaration>)->BrokerResult<InstanceId>{
        if declared.iter().any(|d|d.capability==Capability::StorageOwn && d.scope!=DeclaredScope::OwnStorage){
            return Err(fail(ErrorCode::InvalidInput,"Own-storage declaration must use the private storage scope."));
        }
        let mut state=self.lock()?;
        if state.instances.len()>=MAX_INSTANCES{return Err(fail(ErrorCode::RateLimited,"Too many active extensions."));}
        if state.instances.values().any(|i|i.package.id==package.id){
            return Err(fail(ErrorCode::Conflict,"An instance of this extension is already active."));
        }
        let id=InstanceId::mint();
        state.instances.insert(id,Instance{package,declared,seen:HashSet::new()});
        Ok(id)
    }
    pub(crate) fn deactivate(&self,instance:InstanceId)->BrokerResult<()>{
        let mut state=self.lock()?;
        if state.instances.remove(&instance).is_none(){return Err(fail(ErrorCode::NotFound,"Extension instance is not active."));}
        state.cross.revoke_instance(instance);
        state.grants.retain(|_,g|g.instance!=instance);
        state.cancel_where(|p|p.instance==instance);
        Ok(())
    }
    /// Host issues a context only after verifying complete revision and target.
    pub(crate) fn open_context(&self,binding:VerifiedContext)->BrokerResult<ContextId>{
        let mut state=self.lock()?;
        if state.contexts.len()>=MAX_CONTEXTS{return Err(fail(ErrorCode::RateLimited,"Too many extension contexts."));}
        let id=ContextId::mint();state.contexts.insert(id,binding);
        Ok(id)
    }
    /// A changed revision/generation invalidates old grants and every pending
    /// call. Re-approval for the fresh exact revision is explicit.
    pub(crate) fn replace_context(&self,old:ContextId,fresh:VerifiedContext)->BrokerResult<ContextId>{
        let mut state=self.lock()?;
        let prior=state.contexts.get(&old).ok_or_else(||fail(ErrorCode::StaleContext,"Context is no longer active."))?;
        if fresh.repository!=prior.repository || fresh.mr!=prior.mr || fresh.worktree!=prior.worktree
            ||fresh.generation<=prior.generation {
            return Err(fail(ErrorCode::InvalidInput,"Replacement context must match the target and advance generation."));
        }
        state.close_context(old);
        let id=ContextId::mint();state.contexts.insert(id,fresh);
        Ok(id)
    }
    pub(crate) fn close_context(&self,id:ContextId)->BrokerResult<()>{
        let mut state=self.lock()?;
        if !state.contexts.contains_key(&id){return Err(fail(ErrorCode::StaleContext,"Context is no longer active."));}
        state.close_context(id);Ok(())
    }
    /// Privileged host decision seam, never an extension-facing IPC/import.
    /// Must be called only after explicit user consent with exact scope and
    /// package identity displayed. Grants are session-memory only for now.
    pub(crate) fn approve(&self,instance:InstanceId,capability:Capability,scope:Scope,
        lifetime:Lifetime,ttl:Duration)->BrokerResult<GrantId>{
        if !capability.supported(){return Err(fail(ErrorCode::Unsupported,"This capability has no supported broker service."));}
        if ttl.is_zero()||ttl>MAX_APPROVAL{return Err(fail(ErrorCode::InvalidInput,"Invalid approval lifetime."));}
        let mut state=self.lock()?;
        let now=Instant::now();state.prune(now);
        let owner=state.instances.get(&instance).ok_or_else(||fail(ErrorCode::NotFound,"Extension instance is not active."))?;
        if !owner.declared.contains(&Declaration::for_scope(capability,scope)){return Err(denied());}
        match (capability,scope){
            (Capability::StorageOwn,Scope::OwnStorage)=>{},
            (Capability::SnapshotRead|Capability::DiffRead,Scope::Context(c)) if state.contexts.contains_key(&c)=>{},
            _=>return Err(fail(ErrorCode::InvalidInput,"Capability scope does not match the approved target.")),
        }
        if state.grants.len()>=MAX_GRANTS{return Err(fail(ErrorCode::RateLimited,"Too many capability grants."));}
        let package=owner.package.clone();
        let id=GrantId::mint();
        state.grants.insert(id,Grant{instance,package,capability,scope,expires:now+ttl,lifetime,used:false});
        Ok(id)
    }
    pub(crate) fn revoke(&self,instance:InstanceId,grant:GrantId)->BrokerResult<()>{
        let mut state=self.lock()?;
        if state.grants.get(&grant).is_none_or(|g|g.instance!=instance){return Err(denied());}
        state.revoke(grant);Ok(())
    }
    pub(crate) fn begin(&self,instance:InstanceId,context:Option<ContextId>,grant:GrantId,
        capability:Capability,request_id:String,timeout:Duration)->BrokerResult<Ticket>{
        if !capability.supported(){return Err(fail(ErrorCode::Unsupported,"Unsupported capability."));}
        if !opaque_label(&request_id)||timeout.is_zero()||timeout>MAX_CALL{
            return Err(fail(ErrorCode::InvalidInput,"Invalid request identity or timeout."));
        }
        let mut state=self.lock()?;
        let now=Instant::now();state.prune(now);
        let owner=state.instances.get(&instance).ok_or_else(||fail(ErrorCode::NotFound,"Extension instance is not active."))?;
        let package=owner.package.clone();
        let binding=if let Some(c)=context{
            Some(state.contexts.get(&c).ok_or_else(||fail(ErrorCode::StaleContext,"Context is no longer active."))?.clone())
        }else{None};
        let scope=match (capability,context){
            (Capability::StorageOwn,None)=>Scope::OwnStorage,
            (Capability::SnapshotRead|Capability::DiffRead,Some(c))=>Scope::Context(c),
            _=>return Err(fail(ErrorCode::InvalidInput,"Missing or unexpected capability context.")),
        };
        if !owner.declared.contains(&Declaration::for_scope(capability,scope)){return Err(denied());}
        let approved=state.grants.get(&grant).ok_or_else(denied)?;
        if approved.instance!=instance||approved.package!=package||approved.capability!=capability
            ||approved.scope!=scope||approved.expires<=now||(approved.lifetime==Lifetime::Once&&approved.used){
            return Err(denied());
        }
        if owner.seen.contains(&request_id){return Err(fail(ErrorCode::Conflict,"Request identity was already used."));}
        if owner.seen.len()>=MAX_REQUEST_IDS||state.pending.len()>=MAX_INFLIGHT
            ||state.pending.values().any(|p|p.instance==instance){
            return Err(fail(ErrorCode::RateLimited,"Extension request budget reached."));
        }
        let deadline=(now+timeout).min(approved.expires);
        state.instances.get_mut(&instance).ok_or_else(denied)?.seen.insert(request_id.clone());
        let approved=state.grants.get_mut(&grant).ok_or_else(denied)?;
        if approved.lifetime==Lifetime::Once{approved.used=true;}
        let id=CallId::mint();
        let cancellation=Cancellation{flag:Arc::new(AtomicBool::new(false)),deadline};
        state.pending.insert(id,Pending{instance,context,context_binding:binding,capability,grant,
            request_id,cancellation:cancellation.clone()});
        Ok(Ticket{id,cancellation})
    }
    /// Explicit cancel never removes a sibling instance's concurrent call.
    pub(crate) fn cancel(&self,instance:InstanceId,ticket:&Ticket)->BrokerResult<()>{
        let mut state=self.lock()?;
        if state.pending.get(&ticket.id).is_none_or(|p|p.instance!=instance){
            return Err(fail(ErrorCode::Cancelled,"Call is not active for this instance."));
        }
        if let Some(p)=state.pending.remove(&ticket.id){p.cancellation.cancel();}
        Ok(())
    }
    fn take_checked(state:&mut State,instance:InstanceId,ticket:&Ticket,expected:Capability)->BrokerResult<Pending>{
        let p=state.pending.get(&ticket.id).ok_or_else(||fail(ErrorCode::Cancelled,"Call is no longer active."))?;
        if p.instance!=instance||p.capability!=expected||!Arc::ptr_eq(&p.cancellation.flag,&ticket.cancellation.flag){
            return Err(denied());
        }
        // Own ticket only. Consume before publication or mutation, including
        // errors: the same result cannot be accepted twice.
        let p=state.pending.remove(&ticket.id).ok_or_else(||fail(ErrorCode::Cancelled,"Call is no longer active."))?;
        if p.cancellation.flag.load(Ordering::Acquire){return Err(fail(ErrorCode::Cancelled,"Call was cancelled."));}
        let now=Instant::now();
        if now>=p.cancellation.deadline{p.cancellation.cancel();return Err(fail(ErrorCode::Timeout,"Capability call deadline exceeded."));}
        let owner=state.instances.get(&instance).ok_or_else(denied)?;
        let grant=state.grants.get(&p.grant).ok_or_else(denied)?;
        if grant.instance!=instance||grant.package!=owner.package||grant.capability!=p.capability||grant.expires<=now{
            p.cancellation.cancel();return Err(denied());
        }
        let required_scope=match p.context{
            Some(id)=>{
                if state.contexts.get(&id)!=p.context_binding.as_ref(){
                    p.cancellation.cancel();return Err(fail(ErrorCode::StaleContext,"Context changed before completion."));
                }
                Scope::Context(id)
            },
            None=>Scope::OwnStorage,
        };
        if grant.scope!=required_scope{return Err(denied());}
        // Once approvals are consumed even if the operation fails later.
        if grant.lifetime==Lifetime::Once{state.grants.remove(&p.grant);}
        Ok(p)
    }
    /// Exact host-owned context ID, distinct from two contexts with the same
    /// binding labels. Only the ticket owner can ask; no external IPC uses it.
    pub(crate) fn ticket_context(&self,instance:InstanceId,ticket:&Ticket)->BrokerResult<Option<ContextId>>{
        let state=self.lock()?;
        let p=state.pending.get(&ticket.id).ok_or_else(||fail(ErrorCode::Cancelled,"Call is no longer active."))?;
        if p.instance!=instance||!Arc::ptr_eq(&p.cancellation.flag,&ticket.cancellation.flag){return Err(denied());}
        p.cancellation.check()?;Ok(p.context)
    }
    /// Trusted read adapter obtains the exact immutable binding before
    /// performing its own read-only service operation. It gets no provider
    /// token, path or filesystem handle from this broker. The separate
    /// finish_read check revalidates the same context/approval after work.
    pub(crate) fn prepare_read(&self,instance:InstanceId,ticket:&Ticket,capability:Capability)->BrokerResult<VerifiedContext>{
        if !matches!(capability,Capability::SnapshotRead|Capability::DiffRead){
            return Err(fail(ErrorCode::Unsupported,"Capability is not a broker read service."));
        }
        let state=self.lock()?;
        let p=state.pending.get(&ticket.id).ok_or_else(||fail(ErrorCode::Cancelled,"Call is no longer active."))?;
        if p.instance!=instance||p.capability!=capability||!Arc::ptr_eq(&p.cancellation.flag,&ticket.cancellation.flag){
            return Err(denied());
        }
        p.cancellation.check()?;
        let owner=state.instances.get(&instance).ok_or_else(denied)?;
        let grant=state.grants.get(&p.grant).ok_or_else(denied)?;
        let context=p.context.ok_or_else(denied)?;
        if grant.instance!=instance||grant.package!=owner.package||grant.capability!=capability
            ||grant.scope!=Scope::Context(context)||grant.expires<=Instant::now(){return Err(denied());}
        let binding=state.contexts.get(&context).ok_or_else(||fail(ErrorCode::StaleContext,"Context is no longer active."))?;
        if Some(binding)!=p.context_binding.as_ref(){return Err(fail(ErrorCode::StaleContext,"Context changed before read."));}
        Ok(binding.clone())
    }
    /// Only a trusted read service adapter may deliver bounded response bytes.
    /// The trusted git_read service is the bounded immutable local read caller.
    /// Storage calls cannot publish arbitrary runtime-supplied read responses.
    /// The synchronous host sink is invoked under the authorization mutex,
    /// never returning a raw result for asynchronous later publication. The
    /// sink must be bounded and must not reenter the broker. Any future queued
    /// UI consumer also retains the exact revision metadata for stale display.
    pub(crate) fn finish_read(&self,instance:InstanceId,ticket:&Ticket,capability:Capability,
        bytes:Vec<u8>,emit:impl FnOnce(Published<Vec<u8>>)->BrokerResult<()>)->BrokerResult<()>{
        if !matches!(capability,Capability::SnapshotRead|Capability::DiffRead){
            return Err(fail(ErrorCode::Unsupported,"Capability is not a broker read service."));
        }
        let mut state=self.lock()?;
        let pending=Self::take_checked(&mut state,instance,ticket,capability)?;
        if bytes.len()>MAX_RESULT_BYTES{return Err(fail(ErrorCode::RateLimited,"Capability result exceeds byte limit."));}
        let package=state.instances.get(&instance).ok_or_else(denied)?.package.clone();
        emit(Published{instance,package,context:pending.context,context_binding:pending.context_binding,request_id:pending.request_id,value:bytes})
    }
    /// Own-storage remains a private capability with its own checked writer.
    /// No caller-selected namespace/path; data version is a checked schema
    /// value. The state mutex stays held through atomic data operations so
    /// revocation cannot be acknowledged while an old write is pending.
    pub(crate) fn storage_get(&self,instance:InstanceId,ticket:&Ticket,schema:u32,key:&str,emit:impl FnOnce(Published<Option<Value>>)->BrokerResult<()>)->BrokerResult<()>{
        let mut state=self.lock()?;
        let p=Self::take_checked(&mut state,instance,ticket,Capability::StorageOwn)?;
        let package=state.instances.get(&instance).ok_or_else(denied)?.package.clone();
        let value=self.storage.get(&package.namespace(),schema,key)?;
        p.cancellation.check()?;
        emit(Published{instance,package,context:None,context_binding:None,request_id:p.request_id,value})
    }
    pub(crate) fn storage_set(&self,instance:InstanceId,ticket:&Ticket,schema:u32,key:&str,value:Value,emit:impl FnOnce(Published<()>)->BrokerResult<()>)->BrokerResult<()>{
        let mut state=self.lock()?;
        let p=Self::take_checked(&mut state,instance,ticket,Capability::StorageOwn)?;
        let package=state.instances.get(&instance).ok_or_else(denied)?.package.clone();
        self.storage.set(&package.namespace(),schema,key,value,||p.cancellation.check())?;
        // If an OS atomic rename has already committed, it is not undone.
        // A result that overshoots its deadline is still never published;
        // callers can verify the idempotent key through a fresh approval.
        p.cancellation.check()?;
        emit(Published{instance,package,context:None,context_binding:None,request_id:p.request_id,value:()})
    }
    pub(crate) fn storage_delete(&self,instance:InstanceId,ticket:&Ticket,schema:u32,key:&str,emit:impl FnOnce(Published<()>)->BrokerResult<()>)->BrokerResult<()>{
        let mut state=self.lock()?;
        let p=Self::take_checked(&mut state,instance,ticket,Capability::StorageOwn)?;
        let package=state.instances.get(&instance).ok_or_else(denied)?.package.clone();
        self.storage.delete(&package.namespace(),schema,key,||p.cancellation.check())?;
        p.cancellation.check()?;
        emit(Published{instance,package,context:None,context_binding:None,request_id:p.request_id,value:()})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn identity(id:&str,digest:char)->PackageIdentity{
        PackageIdentity::verified(id.into(),"example".into(),"1.0.0".into(),digest.to_string().repeat(64)).unwrap()
    }
    fn context(generation:u64)->VerifiedContext{
        VerifiedContext::verified("opaqueRepo".into(),None,Some("opaqueMR".into()),"a".repeat(40),"b".repeat(40),generation).unwrap()
    }
    fn budget()->Duration{Duration::from_secs(10)}
    fn code<T>(result:BrokerResult<T>)->ErrorCode{
        match result{Ok(_)=>panic!("operation unexpectedly allowed"),Err(e)=>e.code}
    }
    fn own_ticket(b:&Broker,i:InstanceId,g:GrantId,id:&str)->Ticket{
        b.begin(i,None,g,Capability::StorageOwn,id.into(),budget()).unwrap()
    }
    fn read(b:&Broker,i:InstanceId,t:&Ticket,c:Capability,bytes:Vec<u8>)->BrokerResult<Published<Vec<u8>>>{
        let mut result=None;
        b.finish_read(i,t,c,bytes,|published|{result=Some(published);Ok(())})?;
        result.ok_or_else(||fail(ErrorCode::Internal,"No broker delivery."))
    }
    fn stored(b:&Broker,i:InstanceId,t:&Ticket,schema:u32,key:&str)->BrokerResult<Published<Option<Value>>>{
        let mut result=None;
        b.storage_get(i,t,schema,key,|published|{result=Some(published);Ok(())})?;
        result.ok_or_else(||fail(ErrorCode::Internal,"No broker delivery."))
    }
    #[test]
    fn denied_undeclared_wrong_scope_grant_and_instance(){
        let tmp=tempfile::tempdir().unwrap();let b=Broker::new(tmp.path().to_path_buf());
        let i=b.activate(identity("example.one",'a'),HashSet::from([Declaration::exact_context(Capability::SnapshotRead)])).unwrap();
        let j=b.activate(identity("example.two",'b'),HashSet::from([Declaration::exact_context(Capability::SnapshotRead)])).unwrap();
        let c=b.open_context(context(1)).unwrap();let other=b.open_context(context(2)).unwrap();
        assert_eq!(code(b.approve(i,Capability::StorageOwn,Scope::OwnStorage,Lifetime::Session,budget())),ErrorCode::PermissionDenied);
        assert_eq!(code(b.approve(i,Capability::ForgeMerge,Scope::Context(c),Lifetime::Session,budget())),ErrorCode::Unsupported);
        let g=b.approve(i,Capability::SnapshotRead,Scope::Context(c),Lifetime::Once,budget()).unwrap();
        assert_eq!(code(b.begin(j,Some(c),g,Capability::SnapshotRead,"x".into(),budget())),ErrorCode::PermissionDenied);
        assert_eq!(code(b.begin(i,Some(other),g,Capability::SnapshotRead,"x".into(),budget())),ErrorCode::PermissionDenied);
        let t=b.begin(i,Some(c),g,Capability::SnapshotRead,"x".into(),budget()).unwrap();
        assert_eq!(code(b.prepare_read(j,&t,Capability::SnapshotRead)),ErrorCode::PermissionDenied);
        assert_eq!(b.prepare_read(i,&t,Capability::SnapshotRead).unwrap(),context(1));
        assert_eq!(code(read(&b,j,&t,Capability::SnapshotRead,vec![1])),ErrorCode::PermissionDenied);
        let delivered=read(&b,i,&t,Capability::SnapshotRead,vec![1]).unwrap();
        assert_eq!(delivered.context,Some(c));assert_eq!(delivered.request_id,"x");assert_eq!(delivered.value,vec![1]);assert_eq!(delivered.instance,i);
        assert_eq!(delivered.package,identity("example.one",'a'));assert_eq!(delivered.context_binding,Some(context(1)));
        assert_eq!(code(read(&b,i,&t,Capability::SnapshotRead,vec![1])),ErrorCode::Cancelled);
        assert_eq!(code(b.begin(i,Some(c),g,Capability::SnapshotRead,"again".into(),budget())),ErrorCode::PermissionDenied);
    }
    #[test]
    fn cancellation_revocation_context_change_and_deactivate_reject_late_results(){
        let tmp=tempfile::tempdir().unwrap();let b=Broker::new(tmp.path().to_path_buf());
        let i=b.activate(identity("example.one",'a'),HashSet::from([Declaration::exact_context(Capability::SnapshotRead)])).unwrap();
        let c=b.open_context(context(1)).unwrap();
        let g=b.approve(i,Capability::SnapshotRead,Scope::Context(c),Lifetime::Session,Duration::from_secs(20)).unwrap();
        let begin=|id:&str|b.begin(i,Some(c),g,Capability::SnapshotRead,id.into(),budget()).unwrap();
        let t=begin("cancel");assert!(!t.cancellation().is_cancelled());b.cancel(i,&t).unwrap();
        assert!(t.cancellation().is_cancelled());assert_eq!(code(read(&b,i,&t,Capability::SnapshotRead,vec![1])),ErrorCode::Cancelled);
        assert_eq!(code(b.begin(i,Some(c),g,Capability::SnapshotRead,"cancel".into(),budget())),ErrorCode::Conflict);
        let t=begin("revoke");b.revoke(i,g).unwrap();assert!(t.cancellation().is_cancelled());
        let emitted=std::cell::Cell::new(0);
        assert_eq!(code(b.finish_read(i,&t,Capability::SnapshotRead,vec![1],|_|{emitted.set(emitted.get()+1);Ok(())})),ErrorCode::Cancelled);
        assert_eq!(emitted.get(),0);
        let g=b.approve(i,Capability::SnapshotRead,Scope::Context(c),Lifetime::Session,budget()).unwrap();
        let t=b.begin(i,Some(c),g,Capability::SnapshotRead,"stale".into(),budget()).unwrap();
        let next=b.replace_context(c,context(2)).unwrap();assert_ne!(next,c);assert!(t.cancellation().is_cancelled());
        assert_eq!(code(read(&b,i,&t,Capability::SnapshotRead,vec![1])),ErrorCode::Cancelled);
        assert_eq!(code(b.begin(i,Some(c),g,Capability::SnapshotRead,"old".into(),budget())),ErrorCode::StaleContext);
        let g=b.approve(i,Capability::SnapshotRead,Scope::Context(next),Lifetime::Session,budget()).unwrap();
        let t=b.begin(i,Some(next),g,Capability::SnapshotRead,"close".into(),budget()).unwrap();b.deactivate(i).unwrap();
        assert!(t.cancellation().is_cancelled());
        let replacement=b.activate(identity("example.one",'b'),HashSet::from([Declaration::exact_context(Capability::SnapshotRead)])).unwrap();
        assert_eq!(code(read(&b,replacement,&t,Capability::SnapshotRead,vec![9])),ErrorCode::Cancelled);
    }
    #[test]
    fn timeout_result_budget_and_one_inflight_per_instance(){
        let tmp=tempfile::tempdir().unwrap();let b=Broker::new(tmp.path().to_path_buf());
        assert_eq!(code(b.activate(identity("example.one",'a'),HashSet::from([Declaration::exact_context(Capability::StorageOwn)]))),ErrorCode::InvalidInput);
        let i=b.activate(identity("example.one",'a'),HashSet::from([Declaration::exact_context(Capability::DiffRead)])).unwrap();
        let c=b.open_context(context(1)).unwrap();
        let g=b.approve(i,Capability::DiffRead,Scope::Context(c),Lifetime::Session,budget()).unwrap();
        let pending=b.begin(i,Some(c),g,Capability::DiffRead,"pending".into(),budget()).unwrap();
        assert_eq!(code(b.begin(i,Some(c),g,Capability::DiffRead,"second".into(),budget())),ErrorCode::RateLimited);
        b.cancel(i,&pending).unwrap();
        let expired=b.begin(i,Some(c),g,Capability::DiffRead,"expired".into(),Duration::from_millis(1)).unwrap();
        std::thread::sleep(Duration::from_millis(20));
        assert!(expired.cancellation().is_cancelled());
        assert_eq!(code(read(&b,i,&expired,Capability::DiffRead,vec![0])),ErrorCode::Timeout);
        let oversized=b.begin(i,Some(c),g,Capability::DiffRead,"oversized".into(),budget()).unwrap();
        assert_eq!(code(read(&b,i,&oversized,Capability::DiffRead,vec![0;MAX_RESULT_BYTES+1])),ErrorCode::RateLimited);
        assert_eq!(code(read(&b,i,&oversized,Capability::DiffRead,vec![1])),ErrorCode::Cancelled);
    }
    #[test]
    fn own_storage_is_exact_package_scoped_persistent_and_revocation_safe(){
        let tmp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(tmp.path()).unwrap();
        let b=Broker::new(root.clone());let i=b.activate(identity("example.one",'a'),HashSet::from([Declaration::own_storage()])).unwrap();
        let j=b.activate(identity("example.two",'b'),HashSet::from([Declaration::own_storage()])).unwrap();
        let own=|id|b.approve(id,Capability::StorageOwn,Scope::OwnStorage,Lifetime::Session,Duration::from_secs(20)).unwrap();
        let g=own(i);let other=own(j);
        b.storage_set(i,&own_ticket(&b,i,g,"write"),1,"key",json!({"owned":"one"}),|_|Ok(())).unwrap();
        assert_eq!(stored(&b,i,&own_ticket(&b,i,g,"read"),1,"key").unwrap().value,Some(json!({"owned":"one"})));
        assert_eq!(stored(&b,j,&own_ticket(&b,j,other,"foreign"),1,"key").unwrap().value,None);
        assert_eq!(code(stored(&b,i,&own_ticket(&b,i,g,"schema"),2,"key")),ErrorCode::Conflict);
        assert_eq!(code(b.storage_set(i,&own_ticket(&b,i,g,"escape"),1,"../../outside",json!(0),|_|Ok(()))),ErrorCode::InvalidInput);
        let late=own_ticket(&b,i,g,"late");b.revoke(i,g).unwrap();
        assert!(late.cancellation().is_cancelled());assert_eq!(code(b.storage_set(i,&late,1,"key",json!("bad"),|_|Ok(()))),ErrorCode::Cancelled);
        drop(b);
        let b=Broker::new(root);let i=b.activate(identity("example.one",'a'),HashSet::from([Declaration::own_storage()])).unwrap();
        let g=b.approve(i,Capability::StorageOwn,Scope::OwnStorage,Lifetime::Session,budget()).unwrap();
        assert_eq!(stored(&b,i,&own_ticket(&b,i,g,"restart"),1,"key").unwrap().value,Some(json!({"owned":"one"})));
        b.deactivate(i).unwrap();
        let updated=b.activate(identity("example.one",'b'),HashSet::from([Declaration::own_storage()])).unwrap();
        let g=b.approve(updated,Capability::StorageOwn,Scope::OwnStorage,Lifetime::Session,budget()).unwrap();
        assert_eq!(stored(&b,updated,&own_ticket(&b,updated,g,"new"),1,"key").unwrap().value,None);
    }
}
