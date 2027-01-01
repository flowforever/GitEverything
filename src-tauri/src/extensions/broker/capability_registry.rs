//! Host-mediated platform Capability Registry. Contracts are not plugin RPC.
//! Native registration/selection/consent receipts are affine and deliberately
//! uninhabited in production until authenticated installed-runtime/Agent
//! issuers exist. No general renderer capability IPC, direct import, Host permission delegation,
//! credentials, process launch or arbitrary provider callback.
#![allow(dead_code)]
pub(in crate::extensions::broker) mod user_mode;
mod user_mode_core;
#[cfg(test)]
mod settings_public_contract;
pub(in crate::extensions::broker) mod user_local_agent;
use user_local_agent::LocalAgentRunScope;
use super::*;
use crate::extensions::capability_manifest::{
    CapabilityServiceDeclaration as Service,CapabilityConsumerDeclaration as Requirement,
    CapabilityOperationDeclaration as Operation,CapabilityOperationKind as Kind,
    CapabilityOperationReference as OperationRef,CapabilityManifest,
    parse_capability_manifest,validate_capability_declarations,capability_contract_digest,capability_version_matches,
};
use std::{collections::{BTreeMap,VecDeque},time::SystemTime};
use tokio::sync::mpsc;
const MAX_PARTICIPANTS:usize=32;
const MAX_CONTRACTS:usize=128;
const MAX_BINDINGS:usize=64;
const MAX_HANDLES:usize=128;
const MAX_APPROVALS:usize=128;
const MAX_CALLS:usize=64;
const MAX_CALLS_PER_CONSUMER:usize=4;
const MAX_CALLS_PER_PROVIDER:usize=8;
const MAX_LIFETIME_CALLS:usize=256;
const MAX_LIFETIME_REQUEST_BYTES:usize=8*1024*1024;
const MAX_SUBSCRIPTIONS:usize=32;
const MAX_PROVIDER_QUEUE:usize=16;
const MAX_EVENT_QUEUE:usize=16;
const MAX_AGENT_DELIVERIES:usize=64;
const MAX_AGENT_DELIVERIES_PER_CONSUMER:usize=4;
const MAX_EVENTS:u64=256;
const MAX_EVENT_TOTAL:usize=1024*1024;
const MAX_AUDIT:usize=512;
const MAX_PAYLOAD:usize=64*1024;
const MAX_MANIFEST:usize=256*1024;
const MAX_NATIVE_APPROVAL:Duration=Duration::from_secs(60);
const MAX_SUBSCRIPTION:Duration=Duration::from_secs(30);

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum CrossDenied{Denied,Missing,Inactive,VersionMismatch,Ambiguous,Conflict,Cycle,InvalidPayload,Limit,Expired,Cancelled,ProviderFailed,State}
pub(super) type Checked<T>=std::result::Result<T,CrossDenied>;
#[derive(Debug,Clone,Copy,PartialEq,Eq,PartialOrd,Ord,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) enum OperationRisk{Read,Write,Destructive}
#[derive(Clone,Debug,PartialEq,Eq)]
enum Principal{
    Plugin{instance:InstanceId,package:PackageIdentity,installation_epoch:Uuid,activation_epoch:Uuid,manifest_sha:[u8;32]},
    Core{issuer:Uuid,epoch:Uuid},
    Agent{session:Uuid,account:Uuid,window:Uuid,run:Uuid,session_epoch:Uuid},
    LocalAgent{session:Uuid,run:Uuid,window:Uuid,admission:Uuid,provider:&'static str,executable_sha:String,entrypoint_sha:Option<String>},
}
impl Principal{
    fn same_owner(&self,other:&Self)->bool{match (self,other){
        (Self::Plugin{instance:a,..},Self::Plugin{instance:b,..})=>a==b,
        (Self::Core{issuer:a,..},Self::Core{issuer:b,..})=>a==b,
        (Self::Agent{session:a,account:aa,window:aw,run:ar,..},Self::Agent{session:b,account:ba,window:bw,run:br,..})=>a==b&&aa==ba&&aw==bw&&ar==br,
        (Self::LocalAgent{..},Self::LocalAgent{..})=>self==other,
        _=>false,
    }}
    fn valid(&self)->bool{match self{
        Self::Plugin{installation_epoch,activation_epoch,manifest_sha,..}=>!installation_epoch.is_nil()&&!activation_epoch.is_nil()&&*manifest_sha!=[0;32],
        Self::Core{issuer,epoch}=>!issuer.is_nil()&&!epoch.is_nil(),
        Self::Agent{session,account,window,run,session_epoch}=>[session,account,window,run,session_epoch].iter().all(|id|!id.is_nil()),
        Self::LocalAgent{session,run,window,admission,provider,executable_sha,entrypoint_sha}=>user_local_agent::valid_principal(*session,*run,*window,*admission,provider,executable_sha,entrypoint_sha),
    }}
}
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
pub(super) struct ParticipantId(Uuid);
#[derive(Clone,Debug,PartialEq,Eq)]
struct Identity{id:ParticipantId,principal:Principal,context:ContextId,binding:VerifiedContext}
#[derive(Clone,Debug,PartialEq,Eq,Hash)]
struct ContractKey{capability_id:String,version:String}
impl ContractKey{fn of(service:&Service)->Self{Self{capability_id:service.capability_id.clone(),version:service.version.clone()}}}
#[derive(Clone,Debug,PartialEq,Eq)]
enum Origin{Core,Publisher(String)}
#[derive(Clone)]
struct Contract{descriptor:Service,risks:BTreeMap<String,OperationRisk>,origin:Origin}
/// Registered by an independent native platform contract catalog, never
/// a provider manifest, SDK or caller-supplied schema alone.
pub(super) struct NativeContractRegistration{
    service:Service,risks:BTreeMap<String,OperationRisk>,origin:Origin,
    #[cfg(not(test))] _issuer:std::convert::Infallible,
}
/// Exact native registry/runtime declaration receipt. The installed
/// package digest and manifest digest are distinct, both native verified.
enum RegistrationMaterial{
    Plugin{manifest:Box<str>},
    UserMode{manifest:Box<super::worker_activation::user_mode_host::manifest::UserModeHostManifest>},
    UserModeProvider{manifest:Box<super::worker_activation::user_mode_host::manifest::UserModeHostManifest>,services:Vec<Service>},
    Core{provides:Vec<Service>,consumes:Vec<Requirement>},
    Agent{consumes:Vec<Requirement>},
    LocalAgent{consumes:Vec<Requirement>,owner:LocalAgentRunScope},
}
pub(super) struct NativeParticipantRegistration{
    principal:Principal,context:ContextId,binding:VerifiedContext,material:RegistrationMaterial,
    endorsements:Vec<(ContractKey,String)>,
    #[cfg(not(test))] _issuer:std::convert::Infallible,
}
/// Explicit platform-owned provider selection. No consumer can supply
/// provider IDs to SDK discovery/invoke; this is a trusted host setting.
pub(super) struct NativeProviderSelection{
    context:ContextId,binding:VerifiedContext,capability_id:String,provider:Identity,
    contract:ContractKey,schema_digest:String,
    #[cfg(not(test))] _issuer:std::convert::Infallible,
}
#[derive(Clone,PartialEq,Eq)]
struct Resolved{consumer:Identity,provider:Identity,contract:ContractKey,schema_digest:String}
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
pub(super) struct ServiceHandle(Uuid);
struct HandleRow{resolved:Resolved,operations:Vec<OperationRef>}
#[derive(Clone)]
struct StickyBinding{provider:Identity,contract:ContractKey,schema_digest:String}
#[derive(Clone,PartialEq,Eq,Hash)]
struct BindingKey{context:ContextId,capability_id:String}
/// Native user/policy decision over exact operation, risk, caller/provider,
/// context, schema and the exact request/filter digest. Never imported or
/// inherited from another extension's ordinary Host grants.
pub(super) struct NativeOperationApproval{
    handle:ServiceHandle,resolved:Resolved,operation:String,kind:Kind,risk:OperationRisk,
    payload_digest:[u8;32],expires:Instant,
    #[cfg(not(test))] _issuer:std::convert::Infallible,
}
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
pub(super) struct CrossGrant(Uuid);
struct Approval{handle:ServiceHandle,resolved:Resolved,operation:String,kind:Kind,risk:OperationRisk,payload_digest:[u8;32],expires:Instant}
/// A latch minted by the exact native adapter run registry. Closing the
/// run or losing its owner irreversibly cancels all mediated work.
#[derive(Clone,Copy,PartialEq,Eq)]
pub(super) struct NativeAgentSignedValidity{
    pub(super) expires:Instant,pub(super) valid_from:u64,pub(super) valid_until:u64,
}
struct NativeAgentRunValidity{
    policy:NativeAgentSignedValidity,deadline:Instant,last_wall:Mutex<Duration>,
}
impl NativeAgentRunValidity{
    fn bind(policy:NativeAgentSignedValidity)->Checked<Self>{
        let now=Instant::now();
        let wall=SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|_|CrossDenied::Expired)?;
        if policy.expires<=now||!(policy.valid_from..policy.valid_until).contains(&wall.as_secs()){return Err(CrossDenied::Expired);}
        // Fixed monotonic deadline from the initial signed wall interval;
        // never rebase on a later clock reading or extend after rollback.
        let remaining=Duration::from_secs(policy.valid_until).checked_sub(wall).ok_or(CrossDenied::Expired)?;
        let deadline=now.checked_add(remaining.min(policy.expires.saturating_duration_since(now))).ok_or(CrossDenied::Expired)?;
        Ok(Self{policy,deadline,last_wall:Mutex::new(wall)})
    }
    fn checked_wall(&self,now:Instant,wall:Duration,last:&mut Duration)->bool{
        if now>=self.deadline||wall<*last||!(self.policy.valid_from..self.policy.valid_until).contains(&wall.as_secs()){return false;}
        *last=wall;true
    }
    fn live_with(&self,now:Instant,wall:impl FnOnce()->Option<Duration>)->bool{
        // Sample wall time inside the high-water lock so concurrent checks
        // cannot report an older observation merely from scheduling order.
        let Ok(mut last)=self.last_wall.lock() else{return false};
        let Some(wall)=wall() else{return false};
        self.checked_wall(now.max(Instant::now()),wall,&mut last)
    }
    fn live(&self,now:Instant)->bool{self.live_with(now,||SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok())}
}
pub(super) struct NativeAgentRunLatch{live:AtomicBool,claimed:AtomicBool,validity:Mutex<Option<Arc<NativeAgentRunValidity>>>}
impl NativeAgentRunLatch{
    pub(super) fn new()->Self{Self{live:AtomicBool::new(true),claimed:AtomicBool::new(false),validity:Mutex::new(None)}}
    pub(super) fn retire(&self){self.live.store(false,Ordering::Release);}
    pub(super) fn live(&self)->bool{self.live.load(Ordering::Acquire)}
    fn claim(&self)->bool{self.live()&&self.claimed.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).is_ok()&&self.live()}
    fn bind_validity(&self,policy:NativeAgentSignedValidity)->Checked<Arc<NativeAgentRunValidity>>{
        if !self.live(){return Err(CrossDenied::Inactive);}
        let result=(||{
            let mut slot=self.validity.lock().map_err(|_|CrossDenied::State)?;
            if let Some(existing)=slot.as_ref(){
                if existing.policy!=policy||!existing.live(Instant::now()){return Err(CrossDenied::Expired);}
                return Ok(existing.clone());
            }
            let validity=Arc::new(NativeAgentRunValidity::bind(policy)?);
            *slot=Some(validity.clone());Ok(validity)
        })();
        if result.is_err(){self.retire();}result
    }
}
/// Host-only immutable run identity. Connection generation is the
/// session epoch; never substitute a provider's reusable session ID.
#[derive(PartialEq,Eq)]
pub(super) struct NativeAgentStamp{
    pub(super) session:Uuid,pub(super) account:Uuid,pub(super) window:Uuid,
    pub(super) run:Uuid,pub(super) session_epoch:Uuid,
}
#[derive(Clone)]
pub(super) struct NativeAgentRunOwner{
    stamp:Arc<NativeAgentStamp>,binding:VerifiedContext,latch:Arc<NativeAgentRunLatch>,
    window:tokio::sync::watch::Receiver<Option<Uuid>>,validity:Arc<NativeAgentRunValidity>,
}
impl NativeAgentRunOwner{
    pub(super) fn from_native_run(stamp:NativeAgentStamp,binding:VerifiedContext,latch:Arc<NativeAgentRunLatch>,
        window:tokio::sync::watch::Receiver<Option<Uuid>>,policy:NativeAgentSignedValidity)->Checked<Self>{
        if [stamp.session,stamp.account,stamp.window,stamp.run,stamp.session_epoch].iter().any(Uuid::is_nil){return Err(CrossDenied::Denied);}
        let validity=latch.bind_validity(policy)?;
        let owner=Self{stamp:Arc::new(stamp),binding,latch,window,validity};
        if !owner.live(Instant::now()){return Err(CrossDenied::Inactive);}Ok(owner)
    }
    fn live_with(&self,now:Instant,wall:impl FnOnce()->Option<Duration>)->bool{
        if !self.latch.live(){return false;}
        if !self.validity.live_with(now,wall)||self.window.has_changed().is_err()||*self.window.borrow()!=Some(self.stamp.window){
            self.latch.retire();return false;
        }true
    }
    fn live(&self,now:Instant)->bool{self.live_with(now,||SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok())}
    fn same_live(&self,fresh:&Self)->bool{
        Arc::ptr_eq(&self.latch,&fresh.latch)&&self.stamp==fresh.stamp&&self.binding==fresh.binding&&Arc::ptr_eq(&self.validity,&fresh.validity)&&
            self.live(Instant::now())&&fresh.live(Instant::now())
    }
    fn matches(&self,p:&Principal,binding:&VerifiedContext)->bool{
        binding==&self.binding&&matches!(p,Principal::Agent{session,account,window,run,session_epoch}
            if *session==self.stamp.session&&*account==self.stamp.account&&*window==self.stamp.window&&*run==self.stamp.run&&*session_epoch==self.stamp.session_epoch)
    }
}
struct Participant{
    identity:Identity,provides:Vec<Service>,consumes:Vec<Requirement>,
    endpoint:Option<mpsc::Sender<ProviderCommand>>,live:Arc<AtomicBool>,agent_owner:Option<NativeAgentRunOwner>,local_agent_owner:Option<LocalAgentRunScope>,calls_started:usize,request_bytes:usize,
}
#[derive(Clone)]
struct Signal{cancelled:Arc<AtomicBool>,provider_live:Arc<AtomicBool>,consumer_live:Arc<AtomicBool>,consumer_owner:Option<NativeAgentRunOwner>,local_agent_owner:Option<LocalAgentRunScope>,deadline:Instant}
impl Signal{
    fn new(deadline:Instant,provider_live:Arc<AtomicBool>,consumer_live:Arc<AtomicBool>,consumer_owner:Option<NativeAgentRunOwner>,local_agent_owner:Option<LocalAgentRunScope>)->Self{Self{cancelled:Arc::new(AtomicBool::new(false)),provider_live,consumer_live,consumer_owner,local_agent_owner,deadline}}
    fn cancel(&self){self.cancelled.store(true,Ordering::Release);}
    fn live(&self,now:Instant)->bool{!self.cancelled.load(Ordering::Acquire)&&self.provider_live.load(Ordering::Acquire)&&self.consumer_live.load(Ordering::Acquire)&&now<self.deadline&&self.consumer_owner.as_ref().is_none_or(|owner|owner.live(now))&&self.local_agent_owner.as_ref().is_none_or(|owner|owner.live(now))}
}
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
pub(super) struct CrossCallId(Uuid);
#[derive(Clone,Copy,Debug,PartialEq,Eq,Hash)]
pub(super) struct CrossSubscriptionId(Uuid);
struct CallRow{resolved:Resolved,operation:Operation,risk:OperationRisk,grant:CrossGrant,token:Uuid,signal:Signal,result:Option<Value>}
#[derive(Clone,Debug)]
pub(super) struct AuditRecord{
    consumer:ParticipantId,provider:ParticipantId,caller_kind:&'static str,capability_id:String,version:String,
    operation:String,risk:OperationRisk,context_generation:u64,phase:&'static str,trace:Uuid,observed:Instant,
}
struct AgentDeliveryRow{resolved:Resolved,grant:CrossGrant,deadline:Instant,token:Uuid,subscription:Option<CrossSubscriptionId>}
struct AgentDeliverySeal{id:Uuid,token:Uuid,consumer:Identity}
struct SubscriptionRow{
    resolved:Resolved,operation:Operation,risk:OperationRisk,grant:CrossGrant,token:Uuid,signal:Signal,
    sequence:u64,total_bytes:usize,queue:VecDeque<CrossEvent>,
}
/// Native opaque identities. Consumer receives only its own ticket/result;
/// provider receives a separately sealed request/response token.
pub(super) struct CrossCallTicket{id:CrossCallId,consumer:Identity}
pub(super) struct CrossSubscriptionTicket{id:CrossSubscriptionId,consumer:Identity}
impl CrossSubscriptionTicket{pub(super) fn wire_id(&self)->String{self.id.0.to_string()}}
#[derive(Debug,Clone,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct CrossEvent{subscription_id:String,sequence:u64,value:Value}
#[derive(Debug,Clone,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct CrossResult{value:Value}
#[derive(Clone,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct CatalogOperation{
    operation:Operation,risk:OperationRisk,
}
pub(super) struct Discovered{handle:ServiceHandle,capability_id:String,version:String,operations:Vec<CatalogOperation>}
#[derive(Debug,Clone,Copy,serde::Serialize)]
#[serde(rename_all="kebab-case")]
pub(super) enum DiscoveryReason{Missing,VersionMismatch,Inactive,Denied,Ambiguous}
#[derive(serde::Serialize)]
#[serde(tag="status",rename_all="camelCase")]
pub(super) enum DiscoveryProjection{
    Available{handle:String,#[serde(rename="capabilityId")] capability_id:String,version:String,operations:Vec<CatalogOperation>},
    Unavailable{reason:DiscoveryReason},
}
impl DiscoveryProjection{
    fn from_result(result:Checked<Discovered>)->Self{match result{
        Ok(d)=>Self::Available{handle:d.wire_handle(),capability_id:d.capability_id,version:d.version,operations:d.operations},
        Err(e)=>Self::Unavailable{reason:match e{CrossDenied::Missing=>DiscoveryReason::Missing,CrossDenied::VersionMismatch=>DiscoveryReason::VersionMismatch,
            CrossDenied::Inactive=>DiscoveryReason::Inactive,CrossDenied::Ambiguous=>DiscoveryReason::Ambiguous,_=>DiscoveryReason::Denied}},
    }}
}
impl Discovered{
    pub(super) fn wire_handle(&self)->String{self.handle.0.to_string()}
    pub(super) fn capability_id(&self)->&str{&self.capability_id}
    pub(super) fn version(&self)->&str{&self.version}
    pub(super) fn operations(&self)->&[CatalogOperation]{&self.operations}
}
/// Filtered platform tool projection. Agent and plugin use the same actual
/// discovery/approval/invocation path; no provider identity or authority
/// appears in this data-only schema.
#[derive(Clone,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct CatalogTool{
    capability_id:String,version:String,operation:Operation,risk:OperationRisk,
}

enum ProviderCommand{Request(ProviderRequest),Subscribe(ProviderSubscription)}
/// Affine provider-owned native queue endpoint. No renderer supplied
/// provider handle, generic Host service object or guest callback.
pub(super) struct ProviderPort{identity:Identity,live:Arc<AtomicBool>,receiver:mpsc::Receiver<ProviderCommand>}
pub(super) enum ProviderDelivery{Request(ProviderRequest),Subscribe(ProviderSubscription)}
impl ProviderPort{
    pub(super) fn try_next(&mut self,now:Instant)->Checked<Option<ProviderDelivery>>{
        if !self.live.load(Ordering::Acquire){return Err(CrossDenied::Inactive);}
        for _ in 0..MAX_PROVIDER_QUEUE{
            match self.receiver.try_recv(){
                Ok(ProviderCommand::Request(request)) if request.signal.live(now)&&request.provider==self.identity=>return Ok(Some(ProviderDelivery::Request(request))),
                Ok(ProviderCommand::Subscribe(sub)) if sub.signal.live(now)&&sub.provider==self.identity=>return Ok(Some(ProviderDelivery::Subscribe(sub))),
                Ok(_)=>continue,
                Err(mpsc::error::TryRecvError::Empty)=>return Ok(None),
                Err(mpsc::error::TryRecvError::Disconnected)=>return Err(CrossDenied::Inactive),
            }
        }Ok(None)
    }
}
impl Drop for ProviderPort{fn drop(&mut self){self.live.store(false,Ordering::Release);}}
pub(super) struct ProviderRequest{
    id:CrossCallId,provider:Identity,token:Uuid,operation:String,payload:Value,signal:Signal,
}
impl ProviderRequest{
    pub(super) fn operation(&self)->&str{&self.operation}
    pub(super) fn payload(&self)->&Value{&self.payload}
    pub(super) fn cancelled(&self,now:Instant)->bool{!self.signal.live(now)}
    pub(super) fn respond(self,value:Value)->ProviderReply{ProviderReply{id:self.id,provider:self.provider,token:self.token,value:Some(value)}}
    pub(super) fn fail(self)->ProviderReply{ProviderReply{id:self.id,provider:self.provider,token:self.token,value:None}}
}
pub(super) struct ProviderReply{id:CrossCallId,provider:Identity,token:Uuid,value:Option<Value>}
pub(super) struct ProviderSubscription{
    id:CrossSubscriptionId,provider:Identity,token:Uuid,operation:String,filter:Value,signal:Signal,sequence:u64,
}
impl ProviderSubscription{
    pub(super) fn operation(&self)->&str{&self.operation}
    pub(super) fn filter(&self)->&Value{&self.filter}
    pub(super) fn cancelled(&self,now:Instant)->bool{!self.signal.live(now)}
    pub(super) fn publish(&mut self,value:Value,now:Instant)->Checked<ProviderEvent>{
        if !self.signal.live(now){return Err(CrossDenied::Cancelled);}
        let sequence=self.sequence.checked_add(1).filter(|n|*n<=MAX_EVENTS).ok_or(CrossDenied::Limit)?;
        self.sequence=sequence;Ok(ProviderEvent{id:self.id,provider:self.provider.clone(),token:self.token,sequence,value})
    }
}
pub(super) struct ProviderEvent{id:CrossSubscriptionId,provider:Identity,token:Uuid,sequence:u64,value:Value}

#[derive(Default)]
pub(super) struct CrossState{
    contracts:HashMap<ContractKey,Contract>,participants:HashMap<ParticipantId,Participant>,
    bindings:HashMap<BindingKey,StickyBinding>,handles:HashMap<ServiceHandle,HandleRow>,
    approvals:HashMap<CrossGrant,Approval>,calls:HashMap<CrossCallId,CallRow>,
    subs:HashMap<CrossSubscriptionId,SubscriptionRow>,deliveries:HashMap<Uuid,AgentDeliveryRow>,audit:VecDeque<AuditRecord>,
}
impl Drop for CrossState{
    fn drop(&mut self){
        // Broker/State teardown is a revocation too. Opaque native ports
        // and already dequeued requests may outlive the registry object.
        for p in self.participants.values(){p.live.store(false,Ordering::Release);}
        for call in self.calls.values(){call.signal.cancel();}
        for sub in self.subs.values(){sub.signal.cancel();}
    }
}
fn hex_digest(raw:&[u8])->[u8;32]{ring::digest::digest(&ring::digest::SHA256,raw).as_ref().try_into().expect("SHA-256 width")}
fn payload_bytes(value:&Value,max:usize)->Checked<Vec<u8>>{
    // Reject unbounded/unsafe JSON before allocating an encoded payload.
    // The shared schema gate additionally checks exact shapes and bounds.
    fn shallow(value:&Value,depth:usize,nodes:&mut usize,bytes:&mut usize)->bool{
        if depth>6||*nodes==0||*bytes==0{return false;}*nodes-=1;*bytes-=1;
        fn spend(bytes:&mut usize,n:usize)->bool{if n>*bytes{return false;}*bytes-=n;true}
        match value{
            Value::Null|Value::Bool(_)|Value::Number(_)=>spend(bytes,1),
            Value::String(s)=>spend(bytes,s.len()),
            Value::Array(a)=>a.len()<=64&&a.iter().all(|v|shallow(v,depth+1,nodes,bytes)),
            Value::Object(m)=>m.len()<=16&&m.iter().all(|(k,v)|{if k.len()>64||k.len()>*bytes{return false;}*bytes-=k.len();shallow(v,depth+1,nodes,bytes)}),
        }
    }
    let mut nodes=4096;let mut bytes=max.min(MAX_PAYLOAD);if !shallow(value,0,&mut nodes,&mut bytes){return Err(CrossDenied::InvalidPayload);}
    let raw=serde_json::to_vec(value).map_err(|_|CrossDenied::InvalidPayload)?;
    if raw.len()>max.min(MAX_PAYLOAD){return Err(CrossDenied::Limit);}Ok(raw)
}
fn checked_payload(operation:&Operation,value:&Value,response:bool)->Checked<Vec<u8>>{
    let(schema,max)=if response{(&operation.response,operation.max_response_bytes as usize)}else{(&operation.request,operation.max_request_bytes as usize)};
    let raw=payload_bytes(value,max)?;
    if !schema.validate_value(value){return Err(CrossDenied::InvalidPayload);}Ok(raw)
}
fn same_contract(a:&Service,b:&Service)->bool{
    a.capability_id==b.capability_id&&a.version==b.version&&a.schema_digest==b.schema_digest&&
        capability_contract_digest(a).is_ok_and(|d|d==a.schema_digest)&&
        capability_contract_digest(b).is_ok_and(|d|d==b.schema_digest)
}
fn requested(operation:&Operation,refs:&[OperationRef])->bool{
    refs.iter().any(|r|r.name==operation.name&&r.kind==operation.kind)
}
fn origin_ok(origin:&Origin,id:&str)->bool{
    let Some((namespace,_))=id.split_once('.') else{return false};
    match origin{Origin::Core=>namespace=="giteverything",Origin::Publisher(p)=>namespace==p&&namespace!="giteverything"}
}
impl CrossState{
    fn record(&mut self,resolved:&Resolved,operation:&str,risk:OperationRisk,phase:&'static str,trace:Uuid){
        if self.audit.len()>=MAX_AUDIT{self.audit.pop_front();}
        let caller_kind=match &resolved.consumer.principal{Principal::Plugin{..}=>"plugin",Principal::Core{..}=>"core",Principal::Agent{..}=>"agent",Principal::LocalAgent{..}=>"local-user-agent"};
        self.audit.push_back(AuditRecord{consumer:resolved.consumer.id,provider:resolved.provider.id,caller_kind,
            capability_id:resolved.contract.capability_id.clone(),version:resolved.contract.version.clone(),operation:operation.into(),risk,
            context_generation:resolved.consumer.binding.generation(),phase,trace,observed:Instant::now()});
    }
    fn register_contract(&mut self,receipt:NativeContractRegistration)->Checked<()>{
        let NativeContractRegistration{service,risks,origin,..}=receipt;
        self.register_contract_exact(service,risks,origin)
    }
    /// Private fixed Core contract registration also uses the same duplicate,
    /// digest and reserved-origin validator. No external declaration bypass.
    fn register_contract_exact(&mut self,service:Service,risks:BTreeMap<String,OperationRisk>,origin:Origin)->Checked<()>{
        validate_capability_declarations(std::slice::from_ref(&service),&[]).map_err(|_|CrossDenied::InvalidPayload)?;
        if !origin_ok(&origin,&service.capability_id)||capability_contract_digest(&service).ok().as_deref()!=Some(service.schema_digest.as_str())||
            risks.len()!=service.operations.len()||service.operations.iter().any(|op|!risks.contains_key(&op.name)){
            return Err(CrossDenied::Denied);
        }
        let key=ContractKey::of(&service);
        if let Some(old)=self.contracts.get(&key){
            return if old.origin==origin&&old.risks==risks&&same_contract(&old.descriptor,&service){Ok(())}else{Err(CrossDenied::Conflict)};
        }
        if self.contracts.len()>=MAX_CONTRACTS{return Err(CrossDenied::Limit);}
        self.contracts.insert(key,Contract{descriptor:service,risks,origin});Ok(())
    }
    fn current(&self,id:ParticipantId)->Checked<&Participant>{
        self.participants.get(&id).filter(|p|p.live.load(Ordering::Acquire)&&p.agent_owner.as_ref().is_none_or(|owner|owner.live(Instant::now()))&&p.local_agent_owner.as_ref().is_none_or(|owner|owner.live(Instant::now()))&&(!matches!(&p.identity.principal,Principal::LocalAgent{..})||p.local_agent_owner.is_some())).ok_or(CrossDenied::Inactive)
    }
    fn exact(&self,identity:&Identity)->Checked<&Participant>{
        self.current(identity.id).and_then(|p|if &p.identity==identity{Ok(p)}else{Err(CrossDenied::Inactive)})
    }
    fn viable<'a>(&'a self,context:ContextId,requirement:&Requirement)->Vec<(&'a Participant,&'a Service)>{
        self.participants.values().filter(|p|p.identity.context==context&&p.live.load(Ordering::Acquire)&&p.endpoint.is_some())
            .flat_map(|p|p.provides.iter().filter(move|service|service.capability_id==requirement.capability_id&&
                capability_version_matches(&service.version,&requirement.version_range)&&
                requirement.operations.iter().all(|r|service.operations.iter().any(|op|op.name==r.name&&op.kind==r.kind))).map(move|service|(p,service)))
            .collect()
    }
    fn resolve<'a>(&'a self,consumer:&Identity,requirement:&Requirement)->Checked<(&'a Participant,&'a Service)>{
        let key=BindingKey{context:consumer.context,capability_id:requirement.capability_id.clone()};
        if let Some(binding)=self.bindings.get(&key){
            let provider=self.exact(&binding.provider)?;
            if provider.identity.id==consumer.id{return Err(CrossDenied::Cycle);}
            let service=provider.provides.iter().find(|s|ContractKey::of(s)==binding.contract&&s.schema_digest==binding.schema_digest)
                .ok_or(CrossDenied::Inactive)?;
            if !capability_version_matches(&service.version,&requirement.version_range)||
                requirement.operations.iter().any(|r|!service.operations.iter().any(|o|o.name==r.name&&o.kind==r.kind)){
                return Err(CrossDenied::VersionMismatch);
            }return Ok((provider,service));
        }
        let viable=self.viable(consumer.context,requirement);
        if viable.len()==1&&viable[0].0.identity.id==consumer.id{return Err(CrossDenied::Cycle);}
        let mut candidates=viable.into_iter().filter(|(p,_)|p.identity.id!=consumer.id);
        let first=candidates.next().ok_or_else(||if self.participants.values().any(|p|p.identity.context==consumer.context&&
            p.provides.iter().any(|s|s.capability_id==requirement.capability_id)){CrossDenied::VersionMismatch}else{CrossDenied::Missing})?;
        if candidates.next().is_some(){return Err(CrossDenied::Ambiguous);}Ok(first)
    }
    fn graph_cyclic(&self)->bool{
        fn visit(state:&CrossState,id:ParticipantId,visiting:&mut HashSet<ParticipantId>,done:&mut HashSet<ParticipantId>)->bool{
            if done.contains(&id){return false;}
            if !visiting.insert(id){return true;}
            if let Ok(p)=state.current(id){
                for r in &p.consumes{
                    if let Ok((provider,_))=state.resolve(&p.identity,r){
                        if visit(state,provider.identity.id,visiting,done){return true;}
                    }else if matches!(state.resolve(&p.identity,r),Err(CrossDenied::Cycle)){return true;}
                }
            }
            visiting.remove(&id);done.insert(id);false
        }
        let mut visiting=HashSet::new();let mut done=HashSet::new();
        self.participants.keys().copied().any(|id|visit(self,id,&mut visiting,&mut done))
    }
    fn register(&mut self,receipt:NativeParticipantRegistration)->Checked<(ParticipantId,Option<ProviderPort>)>{
        let NativeParticipantRegistration{principal,context,binding,material,endorsements,..}=receipt;
        self.register_exact(principal,context,binding,material,endorsements)
    }
    /// Fixed Core implementation path; plugin/Agent callers still require
    /// their distinct uninhabited native registration receipt.
    fn register_exact(&mut self,principal:Principal,context:ContextId,binding:VerifiedContext,
        material:RegistrationMaterial,endorsements:Vec<(ContractKey,String)>)->Checked<(ParticipantId,Option<ProviderPort>)>{
        if !principal.valid()||self.participants.len()>=MAX_PARTICIPANTS{return Err(CrossDenied::Denied);}
        let local_agent_owner=match (&principal,&material){
            (Principal::LocalAgent{..},RegistrationMaterial::LocalAgent{owner,..}) if owner.matches_principal(&principal,&binding)=>Some(owner.clone()),
            (Principal::LocalAgent{..},_)|(_,RegistrationMaterial::LocalAgent{..})=>return Err(CrossDenied::Denied),
            _=>None,
        };
        let (provides,consumes)=match (&principal,material){
            (Principal::Plugin{package,manifest_sha,..},RegistrationMaterial::Plugin{manifest})=>{
                if manifest.len()>MAX_MANIFEST||hex_digest(manifest.as_bytes())!=*manifest_sha{return Err(CrossDenied::Denied);}
                let m:CapabilityManifest=parse_capability_manifest(&manifest).map_err(|_|CrossDenied::InvalidPayload)?;
                if m.id!=package.id()||m.publisher!=package.publisher()||m.version!=package.version(){return Err(CrossDenied::Denied);}
                (m.provides.unwrap_or_default(),m.consumes.unwrap_or_default())
            },
            (Principal::Plugin{package,manifest_sha,..},RegistrationMaterial::UserMode{manifest})=>
                user_mode::verified_consumer(&manifest,package,manifest_sha)?,
            (Principal::Plugin{package,manifest_sha,..},RegistrationMaterial::UserModeProvider{manifest,services})=>
                user_mode::verified_provider(&manifest,package,manifest_sha,services)?,
            (Principal::Core{..},RegistrationMaterial::Core{provides,consumes})=>(provides,consumes),
            (Principal::Agent{..},RegistrationMaterial::Agent{consumes})=>(Vec::new(),consumes),
            (Principal::LocalAgent{..},RegistrationMaterial::LocalAgent{consumes,..})=>(Vec::new(),consumes),
            _=>return Err(CrossDenied::Denied),
        };
        validate_capability_declarations(&provides,&consumes).map_err(|_|CrossDenied::InvalidPayload)?;
        if provides.is_empty()&&consumes.is_empty(){return Err(CrossDenied::Denied);}
        if endorsements.len()!=provides.len(){return Err(CrossDenied::Denied);}
        for service in &provides{
            let key=ContractKey::of(service);
            let catalog=self.contracts.get(&key).ok_or(CrossDenied::Missing)?;
            if !same_contract(service,&catalog.descriptor)||!endorsements.iter().any(|(p,d)|p==&key&&d==&service.schema_digest){
                return Err(CrossDenied::Denied);
            }
        }
        if self.participants.values().any(|p|p.identity.principal.same_owner(&principal)&&p.identity.context==context){return Err(CrossDenied::Conflict);}
        let id=ParticipantId(Uuid::new_v4());let identity=Identity{id,principal,context,binding};
        let live=Arc::new(AtomicBool::new(true));
        let (endpoint,port)=if provides.is_empty(){(None,None)}else{
            let(tx,receiver)=mpsc::channel(MAX_PROVIDER_QUEUE);
            (Some(tx),Some(ProviderPort{identity:identity.clone(),live:live.clone(),receiver}))
        };
        self.participants.insert(id,Participant{identity:identity.clone(),provides,consumes,endpoint,live,agent_owner:None,local_agent_owner,calls_started:0,request_bytes:0});
        let check=(||{
            let p=self.current(id)?;
            for r in &p.consumes{if !r.optional{self.resolve(&p.identity,r)?;}}
            if self.graph_cyclic(){return Err(CrossDenied::Cycle);}Ok(())
        })();
        if let Err(e)=check{self.participants.remove(&id);return Err(e);}
        Ok((id,port))
    }
    fn select(&mut self,selection:NativeProviderSelection)->Checked<()>{
        self.select_exact(selection.context,selection.binding,selection.capability_id,selection.provider,selection.contract,selection.schema_digest)
    }
    fn select_exact(&mut self,context:ContextId,binding:VerifiedContext,capability_id:String,provider:Identity,contract:ContractKey,schema_digest:String)->Checked<()>{
        let p=self.exact(&provider)?;
        if p.identity.context!=context||p.identity.binding!=binding||
            capability_id!=contract.capability_id||
            !p.provides.iter().any(|s|ContractKey::of(s)==contract&&s.schema_digest==schema_digest){return Err(CrossDenied::Denied);}
        let key=BindingKey{context,capability_id};
        if !self.bindings.contains_key(&key)&&self.bindings.len()>=MAX_BINDINGS{return Err(CrossDenied::Limit);}
        let next=StickyBinding{provider,contract,schema_digest};
        let prior=self.bindings.insert(key.clone(),next);
        if self.graph_cyclic(){if let Some(old)=prior{self.bindings.insert(key,old);}else{self.bindings.remove(&key);}return Err(CrossDenied::Cycle);}
        self.revoke_where(|r|r.consumer.context==key.context&&r.contract.capability_id==key.capability_id);
        Ok(())
    }
    fn discover(&mut self,consumer:ParticipantId,capability_id:&str,range:&str)->Checked<Discovered>{
        let p=self.current(consumer)?;
        let req=p.consumes.iter().find(|r|r.capability_id==capability_id&&r.version_range==range).ok_or(CrossDenied::Denied)?;
        let(provider,service)=self.resolve(&p.identity,req)?;
        let resolved=Resolved{consumer:p.identity.clone(),provider:provider.identity.clone(),contract:ContractKey::of(service),schema_digest:service.schema_digest.clone()};
        let refs=req.operations.clone();
        let catalog=self.contracts.get(&resolved.contract).ok_or(CrossDenied::Missing)?;
        let operations=catalog.descriptor.operations.iter().filter(|op|requested(op,&refs)).map(|op|CatalogOperation{
            operation:op.clone(),risk:*catalog.risks.get(&op.name).expect("validated catalog risk")}).collect();
        let binding_key=BindingKey{context:resolved.consumer.context,capability_id:capability_id.into()};
        if !self.bindings.contains_key(&binding_key){
            if self.bindings.len()>=MAX_BINDINGS{return Err(CrossDenied::Limit);}
            self.bindings.insert(binding_key.clone(),StickyBinding{provider:resolved.provider.clone(),contract:resolved.contract.clone(),schema_digest:resolved.schema_digest.clone()});
            if self.graph_cyclic(){self.bindings.remove(&binding_key);return Err(CrossDenied::Cycle);}
        }
        if let Some((handle,_))=self.handles.iter().find(|(_,row)|row.resolved==resolved&&row.operations==refs){
            return Ok(Discovered{handle:*handle,capability_id:capability_id.into(),version:resolved.contract.version,operations});
        }
        if self.handles.len()>=MAX_HANDLES{return Err(CrossDenied::Limit);}
        let handle=ServiceHandle(Uuid::new_v4());let version=resolved.contract.version.clone();
        self.handles.insert(handle,HandleRow{resolved,operations:refs});
        Ok(Discovered{handle,capability_id:capability_id.into(),version,operations})
    }
    fn filtered_catalog(&self,consumer:ParticipantId)->Checked<Vec<CatalogTool>>{
        let p=self.current(consumer)?;let mut tools=Vec::new();
        for req in &p.consumes{
            let Ok((_,service))=self.resolve(&p.identity,req) else{continue};
            let catalog=self.contracts.get(&ContractKey::of(service)).ok_or(CrossDenied::Missing)?;
            for op in catalog.descriptor.operations.iter().filter(|op|requested(op,&req.operations)){
                tools.push(CatalogTool{capability_id:service.capability_id.clone(),version:service.version.clone(),
                    operation:op.clone(),risk:*catalog.risks.get(&op.name).expect("validated catalog risk")});
            }
        }
        tools.sort_by(|a,b|(&a.capability_id,&a.operation.name).cmp(&(&b.capability_id,&b.operation.name)));Ok(tools)
    }
    fn resolve_live(&self,resolved:&Resolved)->Checked<()>{
        self.exact(&resolved.consumer)?;self.exact(&resolved.provider)?;
        let binding=self.bindings.get(&BindingKey{context:resolved.consumer.context,capability_id:resolved.contract.capability_id.clone()}).ok_or(CrossDenied::Inactive)?;
        if resolved.consumer.context!=resolved.provider.context||resolved.consumer.binding!=resolved.provider.binding||
            binding.provider!=resolved.provider||binding.contract!=resolved.contract||binding.schema_digest!=resolved.schema_digest{return Err(CrossDenied::Inactive);}
        Ok(())
    }
    fn operation(&self,handle:ServiceHandle,consumer:ParticipantId,name:&str,kind:Kind)->Checked<(Resolved,Operation,OperationRisk)>{
        let row=self.handles.get(&handle).ok_or(CrossDenied::Denied)?;
        if row.resolved.consumer.id!=consumer{return Err(CrossDenied::Denied);}
        self.resolve_live(&row.resolved)?;
        if !row.operations.iter().any(|r|r.name==name&&r.kind==kind){return Err(CrossDenied::Denied);}
        let catalog=self.contracts.get(&row.resolved.contract).ok_or(CrossDenied::Missing)?;
        let op=catalog.descriptor.operations.iter().find(|op|op.name==name&&op.kind==kind).ok_or(CrossDenied::Denied)?;
        let risk=*catalog.risks.get(name).ok_or(CrossDenied::Denied)?;
        Ok((row.resolved.clone(),op.clone(),risk))
    }
    fn approve(&mut self,receipt:NativeOperationApproval,now:Instant)->Checked<CrossGrant>{
        self.approve_record(Approval{handle:receipt.handle,resolved:receipt.resolved,operation:receipt.operation,
            kind:receipt.kind,risk:receipt.risk,payload_digest:receipt.payload_digest,expires:receipt.expires},now)
    }
    // Private shared validation. The external native receipt remains uninhabited;
    // only the fixed Core metadata operation below may issue a separate Core record.
    fn approve_record(&mut self,receipt:Approval,now:Instant)->Checked<CrossGrant>{
        let(resolved,op,risk)=self.operation(receipt.handle,receipt.resolved.consumer.id,&receipt.operation,receipt.kind)?;
        if resolved!=receipt.resolved||risk!=receipt.risk||op.kind!=receipt.kind||
            receipt.payload_digest==[0;32]||receipt.expires<=now||receipt.expires.saturating_duration_since(now)>MAX_NATIVE_APPROVAL{
            return Err(CrossDenied::Denied);
        }
        if self.approvals.len()>=MAX_APPROVALS{return Err(CrossDenied::Limit);}
        let grant=CrossGrant(Uuid::new_v4());
        self.record(&resolved,&receipt.operation,risk,"approved",grant.0);
        self.approvals.insert(grant,Approval{handle:receipt.handle,resolved,operation:receipt.operation,kind:receipt.kind,
            risk,payload_digest:receipt.payload_digest,expires:receipt.expires});Ok(grant)
    }
    // Keep the discrete affine grant, handle, participant and payload checks explicit at the consumption boundary.
    #[allow(clippy::too_many_arguments)]
    fn consume_approval(&mut self,consumer:ParticipantId,handle:ServiceHandle,grant:CrossGrant,name:&str,kind:Kind,
        value:&Value,now:Instant)->Checked<(Resolved,Operation,OperationRisk,Instant)>{
        let(resolved,op,risk)=self.operation(handle,consumer,name,kind)?;
        let raw=checked_payload(&op,value,false)?;
        let a=self.approvals.get(&grant).ok_or(CrossDenied::Denied)?;
        if a.handle!=handle||a.resolved!=resolved||a.operation!=name||a.kind!=kind||a.risk!=risk||
            a.payload_digest!=hex_digest(&raw)||a.expires<=now{return Err(CrossDenied::Denied);}
        let expires=a.expires;self.approvals.remove(&grant);Ok((resolved,op,risk,expires))
    }
    fn charge(&mut self,resolved:&Resolved,size:usize)->Checked<()>{
        if resolved.consumer.id==resolved.provider.id{return Err(CrossDenied::Cycle);}
        for id in [resolved.consumer.id,resolved.provider.id]{
            let p=self.current(id)?;
            if p.calls_started>=MAX_LIFETIME_CALLS||p.request_bytes.checked_add(size).is_none_or(|n|n>MAX_LIFETIME_REQUEST_BYTES){
                return Err(CrossDenied::Limit);
            }
        }
        for id in [resolved.consumer.id,resolved.provider.id]{
            let p=self.participants.get_mut(&id).ok_or(CrossDenied::Inactive)?;
            p.calls_started+=1;p.request_bytes+=size;
        }Ok(())
    }
    fn prepare_invoke(&mut self,consumer:ParticipantId,handle:ServiceHandle,grant:CrossGrant,name:&str,value:Value,now:Instant)
        ->Checked<(CrossCallTicket,mpsc::Sender<ProviderCommand>,ProviderCommand)>{
        let(resolved,operation,risk,expires)=self.consume_approval(consumer,handle,grant,name,Kind::Request,&value,now)?;
        if self.calls.len()>=MAX_CALLS||self.calls.values().filter(|c|c.resolved.consumer.id==consumer).count()>=MAX_CALLS_PER_CONSUMER||
            self.calls.values().filter(|c|c.resolved.provider.id==resolved.provider.id).count()>=MAX_CALLS_PER_PROVIDER{
            return Err(CrossDenied::Limit);
        }
        self.charge(&resolved,checked_payload(&operation,&value,false)?.len())?;
        let sender=self.exact(&resolved.provider)?.endpoint.clone().ok_or(CrossDenied::Inactive)?;
        let id=CrossCallId(Uuid::new_v4());let token=Uuid::new_v4();
        let deadline=(now+Duration::from_millis(operation.timeout_ms as u64)).min(expires);
        let signal=Signal::new(deadline,self.exact(&resolved.provider)?.live.clone(),self.exact(&resolved.consumer)?.live.clone(),self.exact(&resolved.consumer)?.agent_owner.clone(),self.exact(&resolved.consumer)?.local_agent_owner.clone());
        let command=ProviderCommand::Request(ProviderRequest{id,provider:resolved.provider.clone(),token,operation:operation.name.clone(),payload:value,signal:signal.clone()});
        let ticket=CrossCallTicket{id,consumer:resolved.consumer.clone()};
        self.record(&resolved,&operation.name,risk,"dispatch",id.0);
        self.calls.insert(id,CallRow{resolved,operation,risk,grant,token,signal,result:None});
        Ok((ticket,sender,command))
    }
    fn complete(&mut self,reply:ProviderReply,now:Instant)->Checked<()>{
        let row=self.calls.get(&reply.id).ok_or(CrossDenied::Cancelled)?;
        if row.resolved.provider!=reply.provider||row.token!=reply.token{return Err(CrossDenied::Denied);}
        if !row.signal.live(now){self.cancel_call(reply.id);return Err(CrossDenied::Expired);}
        self.resolve_live(&row.resolved)?;
        if row.result.is_some(){return Err(CrossDenied::Conflict);}
        let Some(value)=reply.value else{let provider=reply.provider.id;self.retire_participant(provider);return Err(CrossDenied::ProviderFailed)};
        if let Err(e)=checked_payload(&row.operation,&value,true){self.retire_participant(reply.provider.id);return Err(e);}
        let resolved=row.resolved.clone();let name=row.operation.name.clone();let risk=row.risk;
        self.calls.get_mut(&reply.id).ok_or(CrossDenied::Cancelled)?.result=Some(value);
        self.record(&resolved,&name,risk,"provider-completed",reply.id.0);Ok(())
    }
    fn take_call(&mut self,consumer:ParticipantId,ticket:&CrossCallTicket,now:Instant)->Checked<CrossResult>{
        let row=self.calls.get(&ticket.id).ok_or(CrossDenied::Cancelled)?;
        if row.resolved.consumer!=ticket.consumer||consumer!=ticket.consumer.id{return Err(CrossDenied::Denied);}
        if !row.signal.live(now){self.cancel_call(ticket.id);return Err(CrossDenied::Expired);}
        self.resolve_live(&row.resolved)?;
        if row.result.is_none(){return Err(CrossDenied::State);}
        let mut row=self.calls.remove(&ticket.id).ok_or(CrossDenied::Cancelled)?;row.signal.cancel();
        self.record(&row.resolved,&row.operation.name,row.risk,"consumer-took",ticket.id.0);
        Ok(CrossResult{value:row.result.take().ok_or(CrossDenied::State)?})
    }
    // Reserve a short-lived affine delivery before removing a raw value
    // from the queue. The registry retains metadata only, not payload bytes.
    fn reserve_agent_delivery(&mut self,resolved:Resolved,grant:CrossGrant,deadline:Instant,subscription:Option<CrossSubscriptionId>,now:Instant)->Checked<AgentDeliverySeal>{
        self.resolve_live(&resolved)?;
        if !matches!(&resolved.consumer.principal,Principal::Agent{..})||deadline<=now{return Err(CrossDenied::Denied);}
        if self.deliveries.len()>=MAX_AGENT_DELIVERIES||self.deliveries.values().filter(|d|d.resolved.consumer==resolved.consumer).count()>=MAX_AGENT_DELIVERIES_PER_CONSUMER{return Err(CrossDenied::Limit);}
        if subscription.is_some_and(|id|self.deliveries.values().any(|d|d.subscription==Some(id))){return Err(CrossDenied::State);}
        let id=Uuid::new_v4();let token=Uuid::new_v4();
        if self.deliveries.contains_key(&id){return Err(CrossDenied::State);}
        let seal=AgentDeliverySeal{id,token,consumer:resolved.consumer.clone()};
        self.deliveries.insert(id,AgentDeliveryRow{resolved,grant,deadline,token,subscription});Ok(seal)
    }
    fn discard_agent_delivery(&mut self,seal:&AgentDeliverySeal){
        if self.deliveries.get(&seal.id).is_some_and(|d|d.token==seal.token&&d.resolved.consumer==seal.consumer){
            // An abandoned event cannot silently create a sequence gap.
            // Retire only this exact subscription; unrelated streams remain.
            if let Some(id)=self.deliveries.remove(&seal.id).and_then(|d|d.subscription){self.cancel_sub(id);}
        }
    }
    fn accept_agent_delivery(&mut self,seal:&AgentDeliverySeal,now:Instant)->Checked<()>{
        let row=self.deliveries.get(&seal.id).ok_or(CrossDenied::Cancelled)?;
        if row.token!=seal.token||row.resolved.consumer!=seal.consumer{return Err(CrossDenied::Denied);}
        if row.deadline<=now{return Err(CrossDenied::Expired);}
        self.resolve_live(&row.resolved)?;
        if row.subscription.is_some_and(|id|!self.subs.get(&id).is_some_and(|sub|sub.grant==row.grant&&sub.resolved==row.resolved&&sub.signal.live(now))){
            return Err(CrossDenied::Cancelled);
        }
        self.deliveries.remove(&seal.id);Ok(())
    }
    fn take_agent_call(&mut self,consumer:ParticipantId,ticket:&CrossCallTicket,now:Instant)->Checked<(CrossResult,AgentDeliverySeal)>{
        let row=self.calls.get(&ticket.id).ok_or(CrossDenied::Cancelled)?;
        if row.resolved.consumer!=ticket.consumer||consumer!=ticket.consumer.id{return Err(CrossDenied::Denied);}
        if !row.signal.live(now){return Err(CrossDenied::Expired);}
        if row.result.is_none(){return Err(CrossDenied::State);}
        let(resolved,grant,deadline)=(row.resolved.clone(),row.grant,row.signal.deadline);
        let seal=self.reserve_agent_delivery(resolved,grant,deadline,None,now)?;
        match self.take_call(consumer,ticket,now){Ok(result)=>Ok((result,seal)),Err(e)=>{self.discard_agent_delivery(&seal);Err(e)}}
    }
    fn take_agent_event(&mut self,consumer:ParticipantId,ticket:&CrossSubscriptionTicket,now:Instant)->Checked<Option<(CrossEvent,AgentDeliverySeal)>>{
        let row=self.subs.get(&ticket.id).ok_or(CrossDenied::Cancelled)?;
        if row.resolved.consumer!=ticket.consumer||consumer!=ticket.consumer.id{return Err(CrossDenied::Denied);}
        if !row.signal.live(now){return Err(CrossDenied::Expired);}
        self.resolve_live(&row.resolved)?;
        // Backpressure: no later sequence is removed while its predecessor
        // is held unaccepted. An empty result does not retire this stream.
        if row.queue.is_empty()||self.deliveries.values().any(|d|d.subscription==Some(ticket.id)){return Ok(None);}
        let(resolved,grant,deadline)=(row.resolved.clone(),row.grant,row.signal.deadline);
        let seal=self.reserve_agent_delivery(resolved,grant,deadline,Some(ticket.id),now)?;
        match self.poll_event(consumer,ticket,now){
            Ok(Some(event))=>Ok(Some((event,seal))),
            Ok(None)=>{self.discard_agent_delivery(&seal);Err(CrossDenied::State)},
            Err(e)=>{self.discard_agent_delivery(&seal);Err(e)}
        }
    }
    fn cancel_call(&mut self,id:CrossCallId){if let Some(row)=self.calls.remove(&id){row.signal.cancel();self.record(&row.resolved,&row.operation.name,row.risk,"cancelled-or-revoked",id.0);}}
    fn cancel_owned_call(&mut self,consumer:ParticipantId,ticket:&CrossCallTicket)->Checked<()>{
        if !self.calls.get(&ticket.id).is_some_and(|r|r.resolved.consumer==ticket.consumer&&consumer==ticket.consumer.id){return Err(CrossDenied::Denied);}
        self.cancel_call(ticket.id);Ok(())
    }
    fn prepare_subscribe(&mut self,consumer:ParticipantId,handle:ServiceHandle,grant:CrossGrant,name:&str,filter:Value,now:Instant)
        ->Checked<(CrossSubscriptionTicket,mpsc::Sender<ProviderCommand>,ProviderCommand)>{
        let(resolved,operation,risk,expires)=self.consume_approval(consumer,handle,grant,name,Kind::Event,&filter,now)?;
        if self.subs.len()>=MAX_SUBSCRIPTIONS{return Err(CrossDenied::Limit);}
        self.charge(&resolved,checked_payload(&operation,&filter,false)?.len())?;
        let sender=self.exact(&resolved.provider)?.endpoint.clone().ok_or(CrossDenied::Inactive)?;
        let id=CrossSubscriptionId(Uuid::new_v4());let token=Uuid::new_v4();
        let deadline=(now+MAX_SUBSCRIPTION.min(Duration::from_millis(operation.timeout_ms as u64))).min(expires);
        let signal=Signal::new(deadline,self.exact(&resolved.provider)?.live.clone(),self.exact(&resolved.consumer)?.live.clone(),self.exact(&resolved.consumer)?.agent_owner.clone(),self.exact(&resolved.consumer)?.local_agent_owner.clone());
        let command=ProviderCommand::Subscribe(ProviderSubscription{id,provider:resolved.provider.clone(),token,operation:operation.name.clone(),filter,
            signal:signal.clone(),sequence:0});
        let ticket=CrossSubscriptionTicket{id,consumer:resolved.consumer.clone()};
        self.record(&resolved,&operation.name,risk,"subscribed",id.0);
        self.subs.insert(id,SubscriptionRow{resolved,operation,risk,grant,token,signal,sequence:0,total_bytes:0,queue:VecDeque::new()});Ok((ticket,sender,command))
    }
    fn event(&mut self,event:ProviderEvent,now:Instant)->Checked<()>{
        let row=self.subs.get(&event.id).ok_or(CrossDenied::Cancelled)?;
        if row.resolved.provider!=event.provider||row.token!=event.token{return Err(CrossDenied::Denied);}
        if !row.signal.live(now){self.cancel_sub(event.id);return Err(CrossDenied::Expired);}
        self.resolve_live(&row.resolved)?;
        let size=match checked_payload(&row.operation,&event.value,true){Ok(raw)=>raw.len(),Err(e)=>{self.retire_participant(event.provider.id);return Err(e);}};
        if event.sequence!=row.sequence+1||event.sequence>MAX_EVENTS||row.queue.len()>=MAX_EVENT_QUEUE||
            row.total_bytes.checked_add(size).is_none_or(|n|n>MAX_EVENT_TOTAL){self.cancel_sub(event.id);return Err(CrossDenied::Limit);}
        let row=self.subs.get_mut(&event.id).ok_or(CrossDenied::Cancelled)?;
        row.sequence=event.sequence;row.total_bytes+=size;
        row.queue.push_back(CrossEvent{subscription_id:event.id.0.to_string(),sequence:event.sequence,value:event.value});Ok(())
    }
    fn poll_event(&mut self,consumer:ParticipantId,ticket:&CrossSubscriptionTicket,now:Instant)->Checked<Option<CrossEvent>>{
        let row=self.subs.get(&ticket.id).ok_or(CrossDenied::Cancelled)?;
        if row.resolved.consumer!=ticket.consumer||consumer!=ticket.consumer.id{return Err(CrossDenied::Denied);}
        if !row.signal.live(now){self.cancel_sub(ticket.id);return Err(CrossDenied::Expired);}
        self.resolve_live(&row.resolved)?;
        Ok(self.subs.get_mut(&ticket.id).ok_or(CrossDenied::Cancelled)?.queue.pop_front())
    }
    fn cancel_sub(&mut self,id:CrossSubscriptionId){
        self.deliveries.retain(|_,d|d.subscription!=Some(id));
        if let Some(row)=self.subs.remove(&id){row.signal.cancel();self.record(&row.resolved,&row.operation.name,row.risk,"unsubscribed-or-revoked",id.0);}
    }
    fn unsubscribe(&mut self,consumer:ParticipantId,ticket:&CrossSubscriptionTicket)->Checked<()>{
        if !self.subs.get(&ticket.id).is_some_and(|r|r.resolved.consumer==ticket.consumer&&consumer==ticket.consumer.id){return Err(CrossDenied::Denied);}
        self.cancel_sub(ticket.id);Ok(())
    }
    fn revoke_grant(&mut self,consumer:ParticipantId,grant:CrossGrant)->Checked<()>{
        let valid=self.approvals.get(&grant).is_some_and(|r|r.resolved.consumer.id==consumer)||
            self.calls.values().any(|r|r.grant==grant&&r.resolved.consumer.id==consumer)||
            self.subs.values().any(|r|r.grant==grant&&r.resolved.consumer.id==consumer)||
            self.deliveries.values().any(|r|r.grant==grant&&r.resolved.consumer.id==consumer);
        if !valid{return Err(CrossDenied::Denied);}
        self.approvals.remove(&grant);
        self.deliveries.retain(|_,r|r.grant!=grant);
        let calls=self.calls.iter().filter(|(_,r)|r.grant==grant).map(|(id,_)|*id).collect::<Vec<_>>();
        let subs=self.subs.iter().filter(|(_,r)|r.grant==grant).map(|(id,_)|*id).collect::<Vec<_>>();
        for id in calls{self.cancel_call(id);}for id in subs{self.cancel_sub(id);}
        Ok(())
    }
    fn revoke_where(&mut self,mut predicate:impl FnMut(&Resolved)->bool){
        self.handles.retain(|_,r|!predicate(&r.resolved));
        self.approvals.retain(|_,r|!predicate(&r.resolved));
        self.deliveries.retain(|_,r|!predicate(&r.resolved));
        let calls=self.calls.iter().filter(|(_,r)|predicate(&r.resolved)).map(|(id,_)|*id).collect::<Vec<_>>();
        let subs=self.subs.iter().filter(|(_,r)|predicate(&r.resolved)).map(|(id,_)|*id).collect::<Vec<_>>();
        for id in calls{self.cancel_call(id);}for id in subs{self.cancel_sub(id);}
    }
    fn retire_participant(&mut self,id:ParticipantId){
        if let Some(p)=self.participants.remove(&id){p.live.store(false,Ordering::Release);}
        self.revoke_where(|r|r.consumer.id==id||r.provider.id==id);
        // Sticky binding remains as a tombstone until an explicit trusted
        // selection; never silently fall back after disable/update/failure.
    }
    pub(super) fn revoke_instance(&mut self,id:InstanceId){
        let rows=self.participants.values().filter(|p|matches!(&p.identity.principal,Principal::Plugin{instance,..} if *instance==id)).map(|p|p.identity.id).collect::<Vec<_>>();
        for row in rows{self.retire_participant(row);}
    }
    pub(super) fn revoke_context(&mut self,id:ContextId){
        let rows=self.participants.values().filter(|p|p.identity.context==id).map(|p|p.identity.id).collect::<Vec<_>>();
        for row in rows{self.retire_participant(row);}
        self.bindings.retain(|k,_|k.context!=id);
    }
    fn prune(&mut self,instances:&HashMap<InstanceId,Instance>,contexts:&HashMap<ContextId,VerifiedContext>,now:Instant){
        let stale=self.participants.values().filter(|p|!p.live.load(Ordering::Acquire)||p.agent_owner.as_ref().is_some_and(|owner|!owner.live(now))||p.local_agent_owner.as_ref().is_some_and(|owner|!owner.live(now))||
            contexts.get(&p.identity.context)!=Some(&p.identity.binding)||
            matches!(&p.identity.principal,Principal::Plugin{instance,package,..} if instances.get(instance).is_none_or(|i|&i.package!=package)))
            .map(|p|p.identity.id).collect::<Vec<_>>();
        for id in stale{self.retire_participant(id);}
        self.approvals.retain(|_,a|a.expires>now);
        let stale_deliveries=self.deliveries.iter().filter(|(_,d)|d.deadline<=now||self.resolve_live(&d.resolved).is_err()).map(|(id,_)|*id).collect::<Vec<_>>();
        for id in stale_deliveries{if let Some(sub)=self.deliveries.remove(&id).and_then(|d|d.subscription){self.cancel_sub(sub);}}
        let calls=self.calls.iter().filter(|(_,r)|!r.signal.live(now)).map(|(id,_)|*id).collect::<Vec<_>>();
        let subs=self.subs.iter().filter(|(_,r)|!r.signal.live(now)).map(|(id,_)|*id).collect::<Vec<_>>();
        for id in calls{self.cancel_call(id);}for id in subs{self.cancel_sub(id);}
    }
}

/// One genuinely implemented built-in read-only capability. It projects
/// the existing native Git broker's verified immutable Repo/Worktree target,
/// NOT filesystem paths, selected-file contents, ambient Git, or a new
/// permission. The consumer still needs exact cross-operation approval.
const CORE_REPO_CONTEXT:&str="giteverything.repo-context";
const CORE_REPO_CONTEXT_DIGEST:&str="fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6";
fn core_context_service()->Checked<Service>{
    let mut service:Service=serde_json::from_value(serde_json::json!({
        "capabilityId":CORE_REPO_CONTEXT,"version":"1.0.0","schemaDigest":"0".repeat(64),
        "operations":[{"name":"read-context","kind":"request","request":{"type":"null"},
            "response":{"type":"object","properties":{
                "repository":{"type":"string","maxBytes":128},"worktree":{"type":"string","maxBytes":128},
                "base":{"type":"string","maxBytes":64},"head":{"type":"string","maxBytes":64},
                "generation":{"type":"string","maxBytes":20}},
                "required":["repository","worktree","base","head","generation"]},
            "maxRequestBytes":16,"maxResponseBytes":1024,"timeoutMs":5000}]
    })).map_err(|_|CrossDenied::State)?;
    service.schema_digest=capability_contract_digest(&service).map_err(|_|CrossDenied::State)?;
    if service.schema_digest!=CORE_REPO_CONTEXT_DIGEST{return Err(CrossDenied::State);}Ok(service)
}
fn core_context_value(binding:&VerifiedContext)->Checked<Value>{
    let worktree=binding.worktree().ok_or(CrossDenied::Denied)?;
    Ok(serde_json::json!({"repository":binding.repository(),"worktree":worktree,
        "base":binding.base(),"head":binding.head(),"generation":binding.generation().to_string()}))
}
fn core_context_requirement()->Checked<Requirement>{
    serde_json::from_value(serde_json::json!({"capabilityId":CORE_REPO_CONTEXT,"versionRange":"1.0.0","optional":false,
        "operations":[{"name":"read-context","kind":"request"}]})).map_err(|_|CrossDenied::State)
}
/// Native provider endpoint tied to a real HostGitReadContext lifetime.
/// The worker/cross plugin issuer remains closed; this compiled Core service
/// can safely answer only the approved immutable target summary.
pub(super) struct CoreRepoContextProvider<'a,'b>{broker:&'b Broker,scope:&'a super::git_read::HostGitReadContext<'b>,binding:VerifiedContext,port:ProviderPort}
impl CoreRepoContextProvider<'_, '_>{
    pub(super) async fn serve_one(&mut self)->Checked<bool>{
        let Some(delivery)=self.port.try_next(Instant::now())? else{return Ok(false)};
        let ProviderDelivery::Request(request)=delivery else{return Err(CrossDenied::Denied)};
        if request.operation()!="read-context"||!request.payload().is_null()||request.cancelled(Instant::now()){
            self.broker.cross_complete(request.fail())?;return Err(CrossDenied::Denied);
        }
        // Reuse existing native Git cancellation/deadline guard, not an
        // ordinary Host capability approval or arbitrary command authority.
        let cancellation=Cancellation{flag:request.signal.cancelled.clone(),deadline:request.signal.deadline};
        if self.scope.platform_context_recheck(&cancellation).await.is_err()||request.cancelled(Instant::now()){
            self.broker.cross_complete(request.fail())?;return Err(CrossDenied::Inactive);
        }
        self.broker.cross_complete(request.respond(core_context_value(&self.binding)?))?;Ok(true)
    }
}
impl Broker{
    /// Only called from the existing native HostGitReadContext that actually
    /// captured the selected checkout, verified Git object identity and
    /// opened its exact authorized Broker context. Never an IPC or arbitrary
    /// plugin-provided context constructor.
    pub(super) fn cross_repo_context_provider<'a,'b>(&'b self,scope:&'a super::git_read::HostGitReadContext<'b>)->Checked<CoreRepoContextProvider<'a,'b>>{
        let (broker,context,binding)=scope.platform_context_identity();
        if !std::ptr::eq(broker,self)||binding.worktree().is_none()||binding.mr().is_some(){return Err(CrossDenied::Denied);}
        let service=core_context_service()?;
        let port=self.with_cross(|cross,_,contexts,_|{
            if contexts.get(&context)!=Some(binding){return Err(CrossDenied::Inactive);}
            if cross.participants.values().any(|p|p.identity.context==context&&matches!(&p.identity.principal,Principal::Core{..})&&
                p.provides.iter().any(|s|s.capability_id==CORE_REPO_CONTEXT)){return Err(CrossDenied::Conflict);}
            cross.register_contract_exact(service.clone(),BTreeMap::from([("read-context".into(),OperationRisk::Read)]),Origin::Core)?;
            let endorsement=(ContractKey::of(&service),service.schema_digest.clone());
            let(_,port)=cross.register_exact(Principal::Core{issuer:Uuid::new_v4(),epoch:Uuid::new_v4()},context,binding.clone(),
                RegistrationMaterial::Core{provides:vec![service],consumes:Vec::new()},vec![endorsement])?;
            port.ok_or(CrossDenied::State)
        })?;
        Ok(CoreRepoContextProvider{broker:self,scope,binding:binding.clone(),port})
    }
}

/// App-managed, compiled Core-only broker. No public instance, renderer
/// identity, arbitrary provider selection or generic user grant is exposed.
pub(crate) struct CoreCapabilityHost{
    broker:Broker,provider_issuer:Uuid,consumer_issuer:Uuid,operation:tokio::sync::Semaphore,
}
pub(in crate::extensions::broker) struct CoreReadPermit<'a>{host:&'a CoreCapabilityHost,_permit:tokio::sync::SemaphorePermit<'a>}
impl CoreReadPermit<'_>{pub(in crate::extensions::broker) fn is_for(&self,host:&CoreCapabilityHost)->bool{std::ptr::eq(self.host,host)}}
struct CoreContextGuard<'a>{broker:&'a Broker,id:ContextId}
impl Drop for CoreContextGuard<'_>{fn drop(&mut self){let _=self.broker.close_context(self.id);}}
impl CoreCapabilityHost{
    pub(crate) fn new(app_data_root:std::path::PathBuf)->Self{
        Self{broker:Broker::new(app_data_root),provider_issuer:Uuid::new_v4(),consumer_issuer:Uuid::new_v4(),
            operation:tokio::sync::Semaphore::new(1)}
    }
    pub(in crate::extensions::broker) fn try_operation(&self)->Option<CoreReadPermit<'_>>{
        Some(CoreReadPermit{host:self,_permit:self.operation.try_acquire().ok()?})
    }
    fn begin_core_call(&self,id:ContextId,binding:&VerifiedContext,deadline:Instant)->Checked<(ProviderPort,ParticipantId,CrossCallTicket)>{
        if binding.worktree().is_none()||binding.mr().is_some()||binding.base()!=binding.head(){return Err(CrossDenied::Denied);}
        let binding=binding.clone();
        let service=core_context_service()?;
        let requirement=core_context_requirement()?;
        let (port,consumer,discovered,grant)=self.broker.with_cross(|cross,_,contexts,now|{
            if contexts.get(&id)!=Some(&binding){return Err(CrossDenied::Inactive);}
            cross.register_contract_exact(service.clone(),BTreeMap::from([("read-context".into(),OperationRisk::Read)]),Origin::Core)?;
            let endorsement=(ContractKey::of(&service),service.schema_digest.clone());
            let(provider,port)=cross.register_exact(Principal::Core{issuer:self.provider_issuer,epoch:Uuid::new_v4()},id,binding.clone(),
                RegistrationMaterial::Core{provides:vec![service],consumes:Vec::new()},vec![endorsement])?;
            let(consumer,no_port)=cross.register_exact(Principal::Core{issuer:self.consumer_issuer,epoch:Uuid::new_v4()},id,binding.clone(),
                RegistrationMaterial::Core{provides:Vec::new(),consumes:vec![requirement]},Vec::new())?;
            if no_port.is_some(){return Err(CrossDenied::State);}
            let discovered=cross.discover(consumer,CORE_REPO_CONTEXT,"1.0.0")?;
            let(resolved,op,risk)=cross.operation(discovered.handle,consumer,"read-context",Kind::Request)?;
            if resolved.provider.id!=provider||resolved.consumer.id!=consumer||resolved.consumer.binding!=binding||
                resolved.provider.binding!=binding||risk!=OperationRisk::Read||resolved.schema_digest!=CORE_REPO_CONTEXT_DIGEST||
                !matches!(&resolved.provider.principal,Principal::Core{issuer,..} if *issuer==self.provider_issuer)||
                !matches!(&resolved.consumer.principal,Principal::Core{issuer,..} if *issuer==self.consumer_issuer){
                return Err(CrossDenied::Denied);
            }
            let raw=checked_payload(&op,&Value::Null,false)?;
            let expires=deadline.min(now.checked_add(Duration::from_secs(5)).ok_or(CrossDenied::Expired)?);
            let grant=cross.approve_record(Approval{handle:discovered.handle,resolved,operation:"read-context".into(),kind:Kind::Request,
                risk:OperationRisk::Read,payload_digest:hex_digest(&raw),expires},now)?;
            Ok((port.ok_or(CrossDenied::State)?,consumer,discovered,grant))
        })?;
        let ticket=self.broker.cross_invoke(consumer,discovered.handle,grant,"read-context",Value::Null)?;
        Ok((port,consumer,ticket))
    }
    // A single native-confirmed, already held prepared checkout. No ordinary
    // Host file-read grant is minted, and the exact context closes on all paths.
    pub(in crate::extensions::broker) async fn read_prepared(
        &self,lease:super::harness_selection::host_context::live_target::core_repo_context::PreparedCoreRead<'_>,
        window:&tauri::WebviewWindow)->Checked<super::harness_selection::host_context::live_target::core_repo_context::CoreRepoMetadata>{
        if !lease.is_for(self){return Err(CrossDenied::Denied);}
        lease.confirm_current(window).map_err(|_|CrossDenied::Inactive)?;
        let binding=lease.binding().clone();
        if binding.worktree().is_none()||binding.mr().is_some()||binding.base()!=binding.head(){return Err(CrossDenied::Denied);}
        let id=self.broker.open_context(binding.clone()).map_err(|_|CrossDenied::State)?;
        let _scope=CoreContextGuard{broker:&self.broker,id};
        let(mut port,consumer,ticket)=self.begin_core_call(id,&binding,lease.deadline())?;
        let Some(ProviderDelivery::Request(request))=port.try_next(Instant::now())? else{return Err(CrossDenied::State)};
        let deadline=request.signal.deadline;
        if request.operation()!="read-context"||!request.payload().is_null()||request.cancelled(Instant::now())||
            lease.recheck(window,deadline).await.is_err()||request.cancelled(Instant::now()){
            self.broker.cross_complete(request.fail())?;return Err(CrossDenied::Inactive);
        }
        let expected=core_context_value(&binding)?;
        self.broker.cross_complete(request.respond(expected.clone()))?;
        // The selected owner/window, persisted Developer Mode and actual Git
        // revision are freshly checked at delivery. No receipt leaves the scope
        // as a reusable capability handle.
        lease.accept(window,deadline,||{
            let result=self.broker.cross_take(consumer,&ticket)?;
            if result.value!=expected{return Err(CrossDenied::State);}
            Ok(super::harness_selection::host_context::live_target::core_repo_context::CoreRepoMetadata::from_binding(&binding))
        }).await.map_err(|_|CrossDenied::Inactive)?
    }
}

// All existing fixed Host capabilities still execute through their original
// Broker methods. Cross operations share its exact instance/context state
// and lifecycle lock; native dispatch uses a bounded queue OUTSIDE the lock.
impl Broker{
    fn with_cross<T>(&self,apply:impl FnOnce(&mut CrossState,&HashMap<InstanceId,Instance>,&HashMap<ContextId,VerifiedContext>,Instant)->Checked<T>)->Checked<T>{
        let mut state=self.lock().map_err(|_|CrossDenied::State)?;
        let State{instances,contexts,cross,..}=&mut *state;
        let now=Instant::now();cross.prune(instances,contexts,now);apply(cross,instances,contexts,now)
    }
    pub(super) fn cross_register_contract(&self,receipt:NativeContractRegistration)->Checked<()>{
        self.with_cross(|cross,_,_,_|cross.register_contract(receipt))
    }
    pub(super) fn cross_register_participant(&self,receipt:NativeParticipantRegistration)->Checked<(ParticipantId,Option<ProviderPort>)>{
        // The live native Agent route must bind the actual adapter run latch.
        // Historic pure fixtures may still exercise the generic registry.
        #[cfg(not(test))]
        if matches!(&receipt.principal,Principal::Agent{..}|Principal::LocalAgent{..}){return Err(CrossDenied::Denied);}
        self.with_cross(|cross,instances,contexts,_|{
            if contexts.get(&receipt.context)!=Some(&receipt.binding)||
                matches!(&receipt.principal,Principal::Plugin{instance,package,..} if instances.get(instance).is_none_or(|i|&i.package!=package)){
                return Err(CrossDenied::Inactive);
            }
            cross.register(receipt)
        })
    }
    pub(super) fn cross_select_provider(&self,selection:NativeProviderSelection)->Checked<()>{
        self.with_cross(|cross,_,contexts,_|{
            if contexts.get(&selection.context)!=Some(&selection.binding){return Err(CrossDenied::Inactive);}
            cross.select(selection)
        })
    }
    pub(super) fn cross_discover(&self,consumer:ParticipantId,capability_id:&str,version_range:&str)->Checked<Discovered>{
        self.with_cross(|cross,_,_,_|cross.discover(consumer,capability_id,version_range))
    }
    pub(super) fn cross_discover_projection(&self,consumer:ParticipantId,capability_id:&str,version_range:&str)->DiscoveryProjection{
        DiscoveryProjection::from_result(self.cross_discover(consumer,capability_id,version_range))
    }
    pub(super) fn cross_filtered_catalog(&self,consumer:ParticipantId)->Checked<Vec<CatalogTool>>{
        self.with_cross(|cross,_,_,_|cross.filtered_catalog(consumer))
    }
    pub(super) fn cross_approve(&self,receipt:NativeOperationApproval)->Checked<CrossGrant>{
        self.with_cross(|cross,_,_,now|cross.approve(receipt,now))
    }
    pub(super) fn cross_invoke(&self,consumer:ParticipantId,handle:ServiceHandle,grant:CrossGrant,operation:&str,payload:Value)->Checked<CrossCallTicket>{
        let(ticket,sender,command)=self.with_cross(|cross,_,_,now|cross.prepare_invoke(consumer,handle,grant,operation,payload,now))?;
        // No code from an extension is invoked under the broker mutex.
        // Revocation can race enqueue; port/receipt also inspect exact signal.
        if let Err(error)=sender.try_send(command){
            let closed=matches!(&error,mpsc::error::TrySendError::Closed(_));
            let provider=match error.into_inner(){ProviderCommand::Request(r)=>r.provider.id,ProviderCommand::Subscribe(s)=>s.provider.id};
            self.with_cross(|cross,_,_,_|{cross.cancel_call(ticket.id);if closed{cross.retire_participant(provider);}Ok(())})?;
            return Err(if closed{CrossDenied::ProviderFailed}else{CrossDenied::Limit});
        }Ok(ticket)
    }
    pub(super) fn cross_complete(&self,reply:ProviderReply)->Checked<()>{
        self.with_cross(|cross,_,_,now|cross.complete(reply,now))
    }
    pub(super) fn cross_take(&self,consumer:ParticipantId,ticket:&CrossCallTicket)->Checked<CrossResult>{
        self.with_cross(|cross,_,_,now|cross.take_call(consumer,ticket,now))
    }
    pub(super) fn cross_cancel(&self,consumer:ParticipantId,ticket:&CrossCallTicket)->Checked<()>{
        self.with_cross(|cross,_,_,_|cross.cancel_owned_call(consumer,ticket))
    }
    pub(super) fn cross_subscribe(&self,consumer:ParticipantId,handle:ServiceHandle,grant:CrossGrant,operation:&str,filter:Value)->Checked<CrossSubscriptionTicket>{
        let(ticket,sender,command)=self.with_cross(|cross,_,_,now|cross.prepare_subscribe(consumer,handle,grant,operation,filter,now))?;
        if let Err(error)=sender.try_send(command){
            let closed=matches!(&error,mpsc::error::TrySendError::Closed(_));
            let provider=match error.into_inner(){ProviderCommand::Request(r)=>r.provider.id,ProviderCommand::Subscribe(s)=>s.provider.id};
            self.with_cross(|cross,_,_,_|{cross.cancel_sub(ticket.id);if closed{cross.retire_participant(provider);}Ok(())})?;
            return Err(if closed{CrossDenied::ProviderFailed}else{CrossDenied::Limit});
        }Ok(ticket)
    }
    pub(super) fn cross_publish_event(&self,event:ProviderEvent)->Checked<()>{
        self.with_cross(|cross,_,_,now|cross.event(event,now))
    }
    pub(super) fn cross_poll_event(&self,consumer:ParticipantId,ticket:&CrossSubscriptionTicket)->Checked<Option<CrossEvent>>{
        self.with_cross(|cross,_,_,now|cross.poll_event(consumer,ticket,now))
    }
    pub(super) fn cross_unsubscribe(&self,consumer:ParticipantId,ticket:&CrossSubscriptionTicket)->Checked<()>{
        self.with_cross(|cross,_,_,_|cross.unsubscribe(consumer,ticket))
    }
    pub(super) fn cross_revoke_grant(&self,consumer:ParticipantId,grant:CrossGrant)->Checked<()>{
        self.with_cross(|cross,_,_,_|cross.revoke_grant(consumer,grant))
    }
    /// Native audit metadata only, never payload contents, account identity,
    /// source path or provider credential. Host may project separately.
    pub(super) fn cross_audit(&self)->Checked<Vec<AuditRecord>>{
        self.with_cross(|cross,_,_,_|Ok(cross.audit.iter().cloned().collect()))
    }
    /// Exact native Agent session/installed runtime retirement; identifiers
    /// only exist in the host registry and are never accepted from renderer.
    pub(super) fn cross_retire(&self,id:ParticipantId)->Checked<()>{
        self.with_cross(|cross,_,_,_|{cross.retire_participant(id);Ok(())})
    }
}

/// Actual native Agent owner session. This owns one registered participant,
/// not a provider handle. An inactive/retired run cannot be re-opened.
pub(super) struct AgentCapabilitySession<'a>{
    broker:&'a Broker,identity:Identity,live:Arc<AtomicBool>,owner:NativeAgentRunOwner,
}
/// A prepared native operation is not consent. Its opaque provider resolution
/// and exact payload remain held here; only metadata is exposed for review.
pub(super) struct AgentCapabilityOffer{
    handle:ServiceHandle,resolved:Resolved,operation:String,kind:Kind,risk:OperationRisk,
    payload_digest:[u8;32],payload:Value,
}
#[derive(serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct AgentCapabilityReview<'a>{
    capability_id:&'a str,version:&'a str,operation:&'a str,kind:Kind,risk:OperationRisk,payload_sha256:String,
}
impl AgentCapabilityOffer{
    pub(super) fn review(&self)->AgentCapabilityReview<'_>{
        AgentCapabilityReview{capability_id:&self.resolved.contract.capability_id,version:&self.resolved.contract.version,
            operation:&self.operation,kind:self.kind,risk:self.risk,payload_sha256:self.payload_digest.iter().map(|b|format!("{b:02x}")).collect()}
    }
    // Native approval issuer must review the exact validated value, not
    // merely a digest or an externally furnished provider ID.
    pub(super) fn native_value(&self)->&Value{&self.payload}
    fn matches_approval(&self,a:&NativeOperationApproval)->bool{
        self.handle==a.handle&&self.resolved==a.resolved&&self.operation==a.operation&&self.kind==a.kind&&self.risk==a.risk&&self.payload_digest==a.payload_digest
    }
}
pub(super) enum AgentCapabilityInvocation<'a>{Request(AgentCapabilityCall<'a>),Event(AgentCapabilitySubscription<'a>)}
/// Native typed delivery only; no provider callback or renderer route.
pub(super) enum AgentCapabilityOutput<'a>{Pending,EmptyEvent,Delivery(Box<AgentCapabilityDelivery<'a>>)}
/// Raw value becomes available ONLY after a native recipient's separate
/// fresh acceptance. No serialization or extraction API on the held packet.
pub(super) enum AgentCapabilityValue{Result(CrossResult),Event(CrossEvent)}
pub(super) struct AgentCapabilityDelivery<'a>{
    broker:&'a Broker,owner:NativeAgentRunOwner,seal:AgentDeliverySeal,value:Option<AgentCapabilityValue>,
}
pub(super) struct AgentCapabilityDeliveryIntent{id:Uuid,token:Uuid,owner:NativeAgentRunOwner}
pub(super) struct AgentCapabilityAcceptance{id:Uuid,token:Uuid,owner:NativeAgentRunOwner}
impl AgentCapabilityDeliveryIntent{
    pub(super) fn authorize(self,fresh:NativeAgentRunOwner)->Checked<AgentCapabilityAcceptance>{
        if !self.owner.same_live(&fresh){return Err(CrossDenied::Inactive);}
        Ok(AgentCapabilityAcceptance{id:self.id,token:self.token,owner:fresh})
    }
}
impl AgentCapabilityDelivery<'_>{
    pub(super) fn acceptance_intent(&self)->AgentCapabilityDeliveryIntent{
        AgentCapabilityDeliveryIntent{id:self.seal.id,token:self.seal.token,owner:self.owner.clone()}
    }
    /// The native recipient consumes its one-use acceptance after the
    /// actual owner recheck. Never return raw value through an actor queue.
    pub(super) fn accept(mut self,acceptance:AgentCapabilityAcceptance)->Checked<AgentCapabilityValue>{
        if acceptance.id!=self.seal.id||acceptance.token!=self.seal.token||!self.owner.same_live(&acceptance.owner){return Err(CrossDenied::Denied);}
        self.broker.with_cross(|cross,_,_,now|cross.accept_agent_delivery(&self.seal,now))?;
        if !self.owner.same_live(&acceptance.owner){return Err(CrossDenied::Inactive);}
        self.value.take().ok_or(CrossDenied::Cancelled)
    }
}
impl Drop for AgentCapabilityDelivery<'_>{
    fn drop(&mut self){
        if self.value.is_some(){let _=self.broker.with_cross(|cross,_,_,_|{cross.discard_agent_delivery(&self.seal);Ok(())});}
    }
}
pub(super) struct AgentCapabilityCall<'a>{broker:&'a Broker,consumer:ParticipantId,ticket:Option<CrossCallTicket>,owner:NativeAgentRunOwner}
impl<'a> AgentCapabilityCall<'a>{
    fn take(&mut self,fresh:&NativeAgentRunOwner)->Checked<AgentCapabilityDelivery<'a>>{
        if !self.owner.same_live(fresh){return Err(CrossDenied::Inactive);}
        let ticket=self.ticket.as_ref().ok_or(CrossDenied::Cancelled)?;
        let(value,seal)=self.broker.with_cross(|cross,_,_,now|cross.take_agent_call(self.consumer,ticket,now))?;
        let _=self.ticket.take();Ok(AgentCapabilityDelivery{broker:self.broker,owner:self.owner.clone(),seal,value:Some(AgentCapabilityValue::Result(value))})
    }
}
impl Drop for AgentCapabilityCall<'_>{
    fn drop(&mut self){if let Some(ticket)=self.ticket.take(){let _=self.broker.cross_cancel(self.consumer,&ticket);}}
}
pub(super) struct AgentCapabilitySubscription<'a>{broker:&'a Broker,consumer:ParticipantId,ticket:Option<CrossSubscriptionTicket>,owner:NativeAgentRunOwner}
impl<'a> AgentCapabilitySubscription<'a>{
    fn poll(&self,fresh:&NativeAgentRunOwner)->Checked<Option<AgentCapabilityDelivery<'a>>>{
        if !self.owner.same_live(fresh){return Err(CrossDenied::Inactive);}
        let ticket=self.ticket.as_ref().ok_or(CrossDenied::Cancelled)?;
        self.broker.with_cross(|cross,_,_,now|cross.take_agent_event(self.consumer,ticket,now))
            .map(|output|output.map(|(event,seal)|AgentCapabilityDelivery{broker:self.broker,owner:self.owner.clone(),seal,value:Some(AgentCapabilityValue::Event(event))}))
    }
}
impl Drop for AgentCapabilitySubscription<'_>{
    fn drop(&mut self){if let Some(ticket)=self.ticket.take(){let _=self.broker.cross_unsubscribe(self.consumer,&ticket);}}
}
impl<'a> AgentCapabilityInvocation<'a>{
    /// A fresh native run recheck is required even when only taking a
    /// delivery. Its exact private value stays sealed until acceptance.
    pub(super) fn poll(mut self,fresh:NativeAgentRunOwner)->Checked<(Option<Self>,AgentCapabilityOutput<'a>)>{
        let output=match &mut self{
            Self::Request(call)=>match call.take(&fresh){
                Ok(value)=>return Ok((None,AgentCapabilityOutput::Delivery(Box::new(value)))),
                Err(CrossDenied::State)=>AgentCapabilityOutput::Pending,Err(e)=>return Err(e),
            },
            Self::Event(sub)=>match sub.poll(&fresh)?{
                Some(value)=>AgentCapabilityOutput::Delivery(Box::new(value)),None=>AgentCapabilityOutput::EmptyEvent,
            },
        };Ok((Some(self),output))
    }
}
/// Bounded native queue request; broker validates the exact operation schema
/// again after discovery. No provider/handle/session/authority fields.
pub(super) struct AgentCapabilityRequest{capability_id:String,version_range:String,operation:String,kind:Kind,payload:Value}
impl AgentCapabilityRequest{
    pub(super) fn new(capability_id:String,version_range:String,operation:String,kind:Kind,payload:Value)->Checked<Self>{
        if capability_id.len()>128||version_range.len()>64||operation.len()>64||capability_id.is_empty()||version_range.is_empty()||operation.is_empty(){return Err(CrossDenied::InvalidPayload);}
        payload_bytes(&payload,MAX_PAYLOAD)?;
        Ok(Self{capability_id,version_range,operation,kind,payload})
    }
}
impl Broker{
    /// Called only from the native curated actor with its current run owner
    /// and independent Agent registration receipt. No issuer exists in
    /// production; this must never mint an approval from an SDK request.
    pub(super) fn open_agent_capabilities(&self,owner:NativeAgentRunOwner,receipt:NativeParticipantRegistration)->Checked<AgentCapabilitySession<'_>>{
        let(identity,live)=self.with_cross(|cross,_,contexts,now|{
            if !owner.live(now)||!owner.matches(&receipt.principal,&receipt.binding)||
                !matches!(&receipt.material,RegistrationMaterial::Agent{..})||!receipt.endorsements.is_empty()||
                contexts.get(&receipt.context)!=Some(&receipt.binding){return Err(CrossDenied::Denied);}
            // This latch is shared with the exact native run; even failed
            // registration after claim cannot be replayed on the same run.
            if !owner.latch.claim(){return Err(CrossDenied::Inactive);}
            let(id,port)=cross.register(receipt)?;
            if port.is_some(){cross.retire_participant(id);return Err(CrossDenied::Denied);}
            let row=cross.participants.get_mut(&id).ok_or(CrossDenied::State)?;
            row.agent_owner=Some(owner.clone());
            Ok((row.identity.clone(),row.live.clone()))
        })?;
        Ok(AgentCapabilitySession{broker:self,identity,live,owner})
    }
}
impl<'a> AgentCapabilitySession<'a>{
    pub(super) fn catalog(&self,fresh:NativeAgentRunOwner)->Checked<Vec<CatalogTool>>{
        if !self.owner.same_live(&fresh){return Err(CrossDenied::Inactive);}
        self.broker.with_cross(|cross,_,_,_|{cross.exact(&self.identity)?;cross.filtered_catalog(self.identity.id)})
    }
    pub(super) fn prepare(&self,fresh:NativeAgentRunOwner,request:AgentCapabilityRequest)->Checked<AgentCapabilityOffer>{
        if !self.owner.same_live(&fresh){return Err(CrossDenied::Inactive);}
        let AgentCapabilityRequest{capability_id,version_range,operation,kind,payload}=request;
        self.broker.with_cross(|cross,_,_,_|{
            cross.exact(&self.identity)?;
            let discovered=cross.discover(self.identity.id,&capability_id,&version_range)?;
            let(resolved,op,risk)=cross.operation(discovered.handle,self.identity.id,&operation,kind)?;
            let raw=checked_payload(&op,&payload,false)?;
            Ok(AgentCapabilityOffer{handle:discovered.handle,resolved,operation,kind,risk,payload_digest:hex_digest(&raw),payload})
        })
    }
    pub(super) fn begin(&self,fresh:NativeAgentRunOwner,offer:AgentCapabilityOffer,approval:NativeOperationApproval)->Checked<AgentCapabilityInvocation<'a>>{
        if !self.owner.same_live(&fresh){return Err(CrossDenied::Inactive);}
        if offer.resolved.consumer!=self.identity||!offer.matches_approval(&approval){return Err(CrossDenied::Denied);}
        // The original broker independently revalidates exact scope/risk and
        // consumes consent against exact payload. Revocation racing enqueue
        // is checked again in the provider signal and result path.
        let grant=self.broker.cross_approve(approval)?;
        let result=match offer.kind{
            Kind::Request=>self.broker.cross_invoke(self.identity.id,offer.handle,grant,&offer.operation,offer.payload)
                .map(|ticket|AgentCapabilityInvocation::Request(AgentCapabilityCall{broker:self.broker,consumer:self.identity.id,ticket:Some(ticket),owner:self.owner.clone()})),
            Kind::Event=>self.broker.cross_subscribe(self.identity.id,offer.handle,grant,&offer.operation,offer.payload)
                .map(|ticket|AgentCapabilityInvocation::Event(AgentCapabilitySubscription{broker:self.broker,consumer:self.identity.id,ticket:Some(ticket),owner:self.owner.clone()})),
        };
        if result.is_err(){let _=self.broker.cross_revoke_grant(self.identity.id,grant);}
        result
    }
}
impl Drop for AgentCapabilitySession<'_>{
    fn drop(&mut self){
        // Immediate signal invalidation even if registry lock is poisoned.
        self.live.store(false,Ordering::Release);
        let _=self.broker.cross_retire(self.identity.id);
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use serde_json::json;
    fn context(generation:u64)->VerifiedContext{
        VerifiedContext::verified("fixture-repo".into(),Some("fixture-worktree".into()),None,
            "a".repeat(40),"b".repeat(40),generation).unwrap()
    }
    fn broker()->(tempfile::TempDir,Broker,ContextId,VerifiedContext){
        let temp=tempfile::tempdir().unwrap();let broker=Broker::new(temp.path().to_path_buf());let binding=context(1);
        let id=broker.open_context(binding.clone()).unwrap();(temp,broker,id,binding)
    }
    fn service(capability:&str,version:&str)->Service{
        let operation=json!({"name":"read-summary","kind":"request","request":{"type":"object","properties":{"text":{"type":"string","maxBytes":128}},"required":["text"]},
            "response":{"type":"object","properties":{"text":{"type":"string","maxBytes":128}},"required":["text"]},
            "maxRequestBytes":1024,"maxResponseBytes":1024,"timeoutMs":10000});
        let event=json!({"name":"updates","kind":"event","request":{"type":"null"},"response":{"type":"string","maxBytes":128},
            "maxRequestBytes":32,"maxResponseBytes":1024,"timeoutMs":10000});
        let mut service:Service=serde_json::from_value(json!({"capabilityId":capability,"version":version,
            "schemaDigest":"0".repeat(64),"operations":[operation,event]})).unwrap();
        service.schema_digest=capability_contract_digest(&service).unwrap();service
    }
    fn requirement(capability:&str,range:&str,optional:bool)->Requirement{
        serde_json::from_value(json!({"capabilityId":capability,"versionRange":range,"optional":optional,
            "operations":[{"name":"read-summary","kind":"request"},{"name":"updates","kind":"event"}]})).unwrap()
    }
    fn catalog(b:&Broker,service:&Service,risk:OperationRisk,origin:Origin)->Checked<()>{
        b.cross_register_contract(NativeContractRegistration{service:service.clone(),
            risks:BTreeMap::from([("read-summary".into(),risk),("updates".into(),OperationRisk::Read)]),origin})
    }
    fn plugin(b:&Broker,id:&str,context:ContextId,binding:&VerifiedContext,provides:Vec<Service>,consumes:Vec<Requirement>)
        ->(InstanceId,Checked<(ParticipantId,Option<ProviderPort>)>){plugin_version(b,id,"1.0.0","c",context,binding,provides,consumes)}
    // Fixture dimensions remain explicit to preserve independent identity and capability test cases.
    #[allow(clippy::too_many_arguments)]
    fn plugin_version(b:&Broker,id:&str,version:&str,digest_char:&str,context:ContextId,binding:&VerifiedContext,provides:Vec<Service>,consumes:Vec<Requirement>)
        ->(InstanceId,Checked<(ParticipantId,Option<ProviderPort>)>){
        let publisher=id.split_once('.').unwrap().0;
        // Fixture-only exact synthetic immutable package; ordinary Broker
        // activation alone never grants cross-plugin registration.
        let package=PackageIdentity::verified(id.into(),publisher.into(),version.into(),digest_char.repeat(64)).unwrap();
        let instance=b.activate(package.clone(),HashSet::new()).unwrap();
        let endorsements=provides.iter().map(|s|(ContractKey::of(s),s.schema_digest.clone())).collect();
        let manifest=serde_json::to_string(&json!({"schemaVersion":4,"id":id,"displayName":"Offline fixture","publisher":publisher,"version":version,
            "engines":{"gitEverything":"^3.44.0","pluginApi":"1.0.0"},"runtime":{"kind":"capability-descriptor"},
            "activationEvents":[],"permissions":[],"contributes":{},"provides":provides,"consumes":consumes})).unwrap();
        let result=b.cross_register_participant(NativeParticipantRegistration{
            principal:Principal::Plugin{instance,package,installation_epoch:Uuid::new_v4(),activation_epoch:Uuid::new_v4(),
                manifest_sha:hex_digest(manifest.as_bytes())},context,binding:binding.clone(),
            material:RegistrationMaterial::Plugin{manifest:manifest.into_boxed_str()},endorsements});
        (instance,result)
    }
    fn agent(b:&Broker,context:ContextId,binding:&VerifiedContext,consumes:Vec<Requirement>)->ParticipantId{
        let(id,port)=b.cross_register_participant(NativeParticipantRegistration{
            principal:Principal::Agent{session:Uuid::new_v4(),account:Uuid::new_v4(),window:Uuid::new_v4(),run:Uuid::new_v4(),session_epoch:Uuid::new_v4()},
            context,binding:binding.clone(),material:RegistrationMaterial::Agent{consumes},endorsements:Vec::new()}).unwrap();
        assert!(port.is_none());id
    }
    fn grant(b:&Broker,consumer:ParticipantId,discovered:&Discovered,name:&str,kind:Kind,payload:&Value,risk:OperationRisk)->Checked<CrossGrant>{
        let(resolved,op,_)=b.with_cross(|cross,_,_,_|cross.operation(discovered.handle,consumer,name,kind))?;
        let raw=checked_payload(&op,payload,false)?;
        b.cross_approve(NativeOperationApproval{handle:discovered.handle,resolved,operation:name.into(),kind,risk,
            payload_digest:hex_digest(&raw),expires:Instant::now()+Duration::from_secs(20)})
    }
    fn selected(b:&Broker,context:ContextId,binding:&VerifiedContext,provider:ParticipantId,service:&Service)->Checked<()>{
        let identity=b.with_cross(|cross,_,_,_|Ok(cross.current(provider)?.identity.clone()))?;
        b.cross_select_provider(NativeProviderSelection{context,binding:binding.clone(),capability_id:service.capability_id.clone(),
            provider:identity,contract:ContractKey::of(service),schema_digest:service.schema_digest.clone()})
    }
    fn request(port:&mut ProviderPort)->ProviderRequest{
        match port.try_next(Instant::now()).unwrap().unwrap(){ProviderDelivery::Request(r)=>r,_=>panic!("exact request required")}
    }
    fn subscription(port:&mut ProviderPort)->ProviderSubscription{
        match port.try_next(Instant::now()).unwrap().unwrap(){ProviderDelivery::Subscribe(r)=>r,_=>panic!("exact subscription required")}
    }
    #[tokio::test]
    async fn cross_platform_actual_native_git_context_builtin_agent_read_only_no_paths(){
        use crate::extensions::broker::git_read::HostGitReadContext;
        use crate::git::runner::{run_git,TEST_GIT_HANG_GUARD};
        async fn git(repo:&std::path::Path,args:&[&str])->String{
            run_git(Some(repo.to_str().unwrap()),args,TEST_GIT_HANG_GUARD).await.unwrap().stdout_lossy().trim_end().to_owned()
        }
        let temp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(temp.path()).unwrap();
        let repo=root.join("repo");std::fs::create_dir(&repo).unwrap();
        git(&repo,&["init","-q","-b","main"]).await;
        git(&repo,&["config","user.name","Fixture"]).await;git(&repo,&["config","user.email","fixture@example.test"]).await;
        git(&repo,&["config","commit.gpgSign","false"]).await;
        std::fs::write(repo.join("approved.txt"),b"exact synthetic context\n").unwrap();
        git(&repo,&["add","approved.txt"]).await;git(&repo,&["commit","-qm","base"]).await;
        let head=git(&repo,&["rev-parse","HEAD"]).await;
        let broker=Broker::new(root.join("data"));let paths=vec!["approved.txt".into()];
        let scope=HostGitReadContext::open(&broker,&repo,&repo.join(".git"),&head,&head,1,&paths,true).await.unwrap();
        let(_,context,binding)=scope.platform_context_identity();
        let mut provider=scope.platform_context_provider().unwrap();
        assert!(scope.platform_context_provider().is_err());
        let r:Requirement=serde_json::from_value(json!({"capabilityId":CORE_REPO_CONTEXT,"versionRange":"1.0.0","optional":false,
            "operations":[{"name":"read-context","kind":"request"}]})).unwrap();
        let agent=agent(&broker,context,binding,vec![r]);
        let discovered=broker.cross_discover(agent,CORE_REPO_CONTEXT,"1.0.0").unwrap();
        let grant=grant(&broker,agent,&discovered,"read-context",Kind::Request,&Value::Null,OperationRisk::Read).unwrap();
        let call=broker.cross_invoke(agent,discovered.handle,grant,"read-context",Value::Null).unwrap();
        assert!(provider.serve_one().await.unwrap());
        let value=broker.cross_take(agent,&call).unwrap().value;
        assert_eq!(value["head"],head);assert_eq!(value["repository"],binding.repository());
        assert_eq!(value["worktree"],binding.worktree().unwrap());assert_eq!(value["generation"],"1");
        assert!(value.get("path").is_none()&&value.get("content").is_none());
        assert!(!value.to_string().contains(repo.to_str().unwrap()));
        assert!(!provider.serve_one().await.unwrap());
        broker.close_context(context).unwrap();
        assert!(provider.serve_one().await.is_err());
    }
    #[tokio::test]
    async fn cross_platform_real_core_metadata_roundtrip_is_read_only_affine_and_retires(){
        use crate::extensions::broker::git_read::HostGitReadContext;
        use crate::git::runner::{run_git,TEST_GIT_HANG_GUARD};
        async fn git(repo:&std::path::Path,args:&[&str])->String{
            run_git(Some(repo.to_str().unwrap()),args,TEST_GIT_HANG_GUARD).await.unwrap().stdout_lossy().trim_end().to_owned()
        }
        let temp=tempfile::tempdir().unwrap();let root=std::fs::canonicalize(temp.path()).unwrap();
        let repo=root.join("repo");std::fs::create_dir(&repo).unwrap();
        git(&repo,&["init","-q","-b","main"]).await;
        git(&repo,&["config","user.name","Fixture"]).await;git(&repo,&["config","user.email","fixture@example.test"]).await;
        git(&repo,&["config","commit.gpgSign","false"]).await;
        std::fs::write(repo.join("approved.txt"),b"real Core metadata fixture\n").unwrap();
        git(&repo,&["add","approved.txt"]).await;git(&repo,&["commit","-qm","base"]).await;
        let head=git(&repo,&["rev-parse","HEAD"]).await;
        let host=CoreCapabilityHost::new(root.join("data"));
        let another=CoreCapabilityHost::new(root.join("other"));
        let permit=host.try_operation().unwrap();assert!(permit.is_for(&host)&&!permit.is_for(&another));
        assert!(host.try_operation().is_none());drop(permit);assert!(host.try_operation().is_some());
        let scope=HostGitReadContext::open(&host.broker,&repo,&repo.join(".git"),&head,&head,1,&["approved.txt".into()],true).await.unwrap();
        let(_,id,binding)=scope.platform_context_identity();
        assert!(another.begin_core_call(id,binding,Instant::now()+Duration::from_secs(5)).is_err());
        let(mut port,consumer,ticket)=host.begin_core_call(id,binding,Instant::now()+Duration::from_secs(5)).unwrap();
        let Some(ProviderDelivery::Request(request))=port.try_next(Instant::now()).unwrap()else{panic!("expected exact native Core request")};
        assert_eq!(request.operation(),"read-context");assert!(request.payload().is_null());
        let cancel=Cancellation{flag:request.signal.cancelled.clone(),deadline:request.signal.deadline};
        scope.platform_context_recheck(&cancel).await.unwrap();
        let expected=core_context_value(binding).unwrap();
        host.broker.cross_complete(request.respond(expected.clone())).unwrap();
        let value=host.broker.cross_take(consumer,&ticket).unwrap().value;
        assert_eq!(value,expected);assert_eq!(value["head"],head);assert_eq!(value["generation"],"1");
        assert!(value.get("path").is_none()&&value.get("content").is_none()&&!value.to_string().contains(repo.to_str().unwrap()));
        assert!(host.broker.cross_take(consumer,&ticket).is_err());
        assert!(port.try_next(Instant::now()).unwrap().is_none());
        host.broker.close_context(id).unwrap();
        assert!(host.begin_core_call(id,binding,Instant::now()+Duration::from_secs(5)).is_err());
        assert!(port.try_next(Instant::now()).is_err());
        let fresh=HostGitReadContext::open(&host.broker,&repo,&repo.join(".git"),&head,&head,2,&["approved.txt".into()],true).await.unwrap();
        let(_,next,binding)=fresh.platform_context_identity();
        let(mut queued,c,t)=host.begin_core_call(next,binding,Instant::now()+Duration::from_secs(5)).unwrap();
        host.broker.close_context(next).unwrap();
        assert!(queued.try_next(Instant::now()).is_err()&&host.broker.cross_take(c,&t).is_err());
    }
    #[test]
    fn cross_platform_two_authorized_plugins_typed_request_and_events_exact_consumer_only(){
        let(_dir,b,ctx,binding)=broker();let svc=service("example.repo-summary","1.0.0");
        catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let(_p,res)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);
        let(provider,port)=res.unwrap();let mut port=port.unwrap();
        let(_c,res)=plugin(&b,"example.consumer",ctx,&binding,vec![],vec![requirement(&svc.capability_id,"^1.0.0",false)]);
        let(consumer,_)=res.unwrap();
        let discovered=b.cross_discover(consumer,&svc.capability_id,"^1.0.0").unwrap();
        assert_eq!(discovered.version(),"1.0.0");
        assert_eq!(discovered.operations().len(),2);
        let projected=serde_json::to_value(b.cross_discover_projection(consumer,&svc.capability_id,"^1.0.0")).unwrap();
        assert_eq!(projected["status"],"available");assert_eq!(projected["capabilityId"],svc.capability_id);
        assert!(projected.get("providerId").is_none()&&projected.get("consumerId").is_none());
        let payload=json!({"text":"consumer exact input"});
        let approval=grant(&b,consumer,&discovered,"read-summary",Kind::Request,&payload,OperationRisk::Read).unwrap();
        assert_eq!(b.cross_invoke(provider,discovered.handle,approval,"read-summary",payload.clone()).err(),Some(CrossDenied::Denied));
        assert_eq!(b.cross_invoke(consumer,discovered.handle,approval,"read-summary",json!({"text":"substituted"})).err(),Some(CrossDenied::Denied));
        let ticket=b.cross_invoke(consumer,discovered.handle,approval,"read-summary",payload.clone()).unwrap();
        assert_eq!(b.cross_invoke(consumer,discovered.handle,approval,"read-summary",payload.clone()).err(),Some(CrossDenied::Denied));
        let incoming=request(&mut port);assert_eq!(incoming.operation(),"read-summary");assert_eq!(incoming.payload(),&payload);
        b.cross_complete(incoming.respond(json!({"text":"provider output"}))).unwrap();
        assert_eq!(b.cross_take(provider,&ticket).err(),Some(CrossDenied::Denied));
        assert_eq!(b.cross_take(consumer,&ticket).unwrap().value,json!({"text":"provider output"}));
        assert!(b.cross_take(consumer,&ticket).is_err());
        let approval=grant(&b,consumer,&discovered,"updates",Kind::Event,&Value::Null,OperationRisk::Read).unwrap();
        let ticket=b.cross_subscribe(consumer,discovered.handle,approval,"updates",Value::Null).unwrap();
        let mut emitter=subscription(&mut port);assert_eq!(emitter.filter(),&Value::Null);
        b.cross_publish_event(emitter.publish(json!("first"),Instant::now()).unwrap()).unwrap();
        b.cross_publish_event(emitter.publish(json!("second"),Instant::now()).unwrap()).unwrap();
        assert!(b.cross_poll_event(provider,&ticket).is_err());
        let first=b.cross_poll_event(consumer,&ticket).unwrap().unwrap();assert_eq!(first.sequence,1);assert_eq!(first.value,json!("first"));
        let second=b.cross_poll_event(consumer,&ticket).unwrap().unwrap();assert_eq!(second.sequence,2);
        b.cross_unsubscribe(consumer,&ticket).unwrap();assert!(emitter.cancelled(Instant::now()));
        assert!(emitter.publish(json!("late"),Instant::now()).is_err());
    }
    #[test]
    fn cross_platform_plugin_and_agent_same_read_contract_provider_update_revokes_both_until_explicit_rebind(){
        let(_dir,b,ctx_a,binding_a)=broker();
        let svc=service("example.repo-summary","1.0.0");
        catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let(provider_instance,res)=plugin(&b,"example.primary",ctx_a,&binding_a,vec![svc.clone()],vec![]);
        let(_provider,port)=res.unwrap();let mut port=port.unwrap();
        let(_,res)=plugin(&b,"example.consumer",ctx_a,&binding_a,vec![],vec![requirement(&svc.capability_id,"^1.0.0",false)]);
        let(plugin_consumer,_)=res.unwrap();
        let agent_consumer=agent(&b,ctx_a,&binding_a,vec![requirement(&svc.capability_id,"^1.0.0",false)]);
        // Both independently discover the same platform contract and exact
        // implicit single provider binding, not each other's grant or handle.
        let plugin_discovery=b.cross_discover(plugin_consumer,&svc.capability_id,"^1.0.0").unwrap();
        let agent_discovery=b.cross_discover(agent_consumer,&svc.capability_id,"^1.0.0").unwrap();
        assert_ne!(plugin_discovery.wire_handle(),agent_discovery.wire_handle());
        assert_eq!(plugin_discovery.version(),agent_discovery.version());
        let (_,alternate)=plugin(&b,"other.alternate",ctx_a,&binding_a,vec![svc.clone()],vec![]);
        let(_alternate_id,_alternate_port)=alternate.unwrap();
        // An actual second native context cannot discover context A's
        // provider; neither a plugin nor an Agent can borrow its handles.
        let binding_b=context(2);let ctx_b=b.open_context(binding_b.clone()).unwrap();
        let(_,res)=plugin(&b,"example.foreign",ctx_b,&binding_b,vec![],vec![requirement(&svc.capability_id,"^1.0.0",true)]);
        let(foreign_plugin,_)=res.unwrap();
        let foreign_agent=agent(&b,ctx_b,&binding_b,vec![requirement(&svc.capability_id,"^1.0.0",true)]);
        assert_eq!(b.cross_discover(foreign_plugin,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Missing));
        assert_eq!(b.cross_discover(foreign_agent,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Missing));
        let plugin_payload=json!({"text":"plugin-owned"});
        let agent_payload=json!({"text":"agent-owned"});
        let plugin_grant=grant(&b,plugin_consumer,&plugin_discovery,"read-summary",Kind::Request,&plugin_payload,OperationRisk::Read).unwrap();
        let agent_grant=grant(&b,agent_consumer,&agent_discovery,"read-summary",Kind::Request,&agent_payload,OperationRisk::Read).unwrap();
        assert!(b.cross_invoke(foreign_plugin,plugin_discovery.handle,plugin_grant,"read-summary",plugin_payload.clone()).is_err());
        assert!(b.cross_invoke(foreign_agent,agent_discovery.handle,agent_grant,"read-summary",agent_payload.clone()).is_err());
        assert!(b.cross_invoke(agent_consumer,plugin_discovery.handle,plugin_grant,"read-summary",plugin_payload.clone()).is_err());
        assert!(b.cross_invoke(plugin_consumer,agent_discovery.handle,agent_grant,"read-summary",agent_payload.clone()).is_err());
        let old_plugin_call=b.cross_invoke(plugin_consumer,plugin_discovery.handle,plugin_grant,"read-summary",plugin_payload.clone()).unwrap();
        let old_agent_call=b.cross_invoke(agent_consumer,agent_discovery.handle,agent_grant,"read-summary",agent_payload.clone()).unwrap();
        let plugin_request=request(&mut port);assert_eq!(plugin_request.payload(),&plugin_payload);
        let agent_request=request(&mut port);assert_eq!(agent_request.payload(),&agent_payload);
        let plugin_event_grant=grant(&b,plugin_consumer,&plugin_discovery,"updates",Kind::Event,&Value::Null,OperationRisk::Read).unwrap();
        let agent_event_grant=grant(&b,agent_consumer,&agent_discovery,"updates",Kind::Event,&Value::Null,OperationRisk::Read).unwrap();
        let old_plugin_sub=b.cross_subscribe(plugin_consumer,plugin_discovery.handle,plugin_event_grant,"updates",Value::Null).unwrap();
        let old_agent_sub=b.cross_subscribe(agent_consumer,agent_discovery.handle,agent_event_grant,"updates",Value::Null).unwrap();
        let mut plugin_emitter=subscription(&mut port);let mut agent_emitter=subscription(&mut port);
        // An event already accepted into each exact consumer queue must
        // also disappear on provider retirement, not just later emissions.
        b.cross_publish_event(plugin_emitter.publish(json!("old plugin event"),Instant::now()).unwrap()).unwrap();
        b.cross_publish_event(agent_emitter.publish(json!("old agent event"),Instant::now()).unwrap()).unwrap();
        let stale_plugin_event=plugin_emitter.publish(json!("late plugin event"),Instant::now()).unwrap();
        let stale_agent_event=agent_emitter.publish(json!("late agent event"),Instant::now()).unwrap();
        let unused_plugin_grant=grant(&b,plugin_consumer,&plugin_discovery,"read-summary",Kind::Request,&plugin_payload,OperationRisk::Read).unwrap();
        let unused_agent_grant=grant(&b,agent_consumer,&agent_discovery,"read-summary",Kind::Request,&agent_payload,OperationRisk::Read).unwrap();

        // Disable the exact provider while BOTH calls/subscriptions are live.
        // Another compatible provider is active, but there is no silent failover.
        b.deactivate(provider_instance).unwrap();
        assert!(plugin_request.cancelled(Instant::now())&&agent_request.cancelled(Instant::now()));
        assert!(plugin_emitter.cancelled(Instant::now())&&agent_emitter.cancelled(Instant::now()));
        assert_eq!(port.try_next(Instant::now()).err(),Some(CrossDenied::Inactive));
        assert!(b.cross_complete(plugin_request.respond(json!({"text":"stale plugin result"}))).is_err());
        assert!(b.cross_complete(agent_request.respond(json!({"text":"stale agent result"}))).is_err());
        assert!(b.cross_publish_event(stale_plugin_event).is_err()&&b.cross_publish_event(stale_agent_event).is_err());
        assert!(plugin_emitter.publish(json!("after disable"),Instant::now()).is_err());
        assert!(agent_emitter.publish(json!("after disable"),Instant::now()).is_err());
        assert!(b.cross_take(plugin_consumer,&old_plugin_call).is_err()&&b.cross_take(agent_consumer,&old_agent_call).is_err());
        assert!(b.cross_poll_event(plugin_consumer,&old_plugin_sub).is_err()&&b.cross_poll_event(agent_consumer,&old_agent_sub).is_err());
        assert_eq!(b.cross_discover(plugin_consumer,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Inactive));
        assert_eq!(b.cross_discover(agent_consumer,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Inactive));
        // Same provider plugin ID with new installed version/digest and
        // activation epoch still cannot inherit the tombstoned binding.
        let(_,res)=plugin_version(&b,"example.primary","2.0.0","d",ctx_a,&binding_a,vec![svc.clone()],vec![]);
        let(replacement,replacement_port)=res.unwrap();let mut replacement_port=replacement_port.unwrap();
        assert_eq!(b.cross_discover(plugin_consumer,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Inactive));
        assert_eq!(b.cross_discover(agent_consumer,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Inactive));
        selected(&b,ctx_a,&binding_a,replacement,&svc).unwrap();
        let plugin_fresh=b.cross_discover(plugin_consumer,&svc.capability_id,"^1.0.0").unwrap();
        let agent_fresh=b.cross_discover(agent_consumer,&svc.capability_id,"^1.0.0").unwrap();
        assert_ne!(plugin_discovery.wire_handle(),plugin_fresh.wire_handle());
        assert_ne!(agent_discovery.wire_handle(),agent_fresh.wire_handle());
        assert!(b.cross_invoke(plugin_consumer,plugin_fresh.handle,unused_plugin_grant,"read-summary",plugin_payload.clone()).is_err());
        assert!(b.cross_invoke(agent_consumer,agent_fresh.handle,unused_agent_grant,"read-summary",agent_payload.clone()).is_err());
        // Each consumer needs its own new operation approval and exact new
        // handle. Fresh request and subscription deliveries are independent.
        let pg=grant(&b,plugin_consumer,&plugin_fresh,"read-summary",Kind::Request,&plugin_payload,OperationRisk::Read).unwrap();
        let ag=grant(&b,agent_consumer,&agent_fresh,"read-summary",Kind::Request,&agent_payload,OperationRisk::Read).unwrap();
        let pc=b.cross_invoke(plugin_consumer,plugin_fresh.handle,pg,"read-summary",plugin_payload).unwrap();
        let ac=b.cross_invoke(agent_consumer,agent_fresh.handle,ag,"read-summary",agent_payload).unwrap();
        b.cross_complete(request(&mut replacement_port).respond(json!({"text":"fresh plugin result"}))).unwrap();
        b.cross_complete(request(&mut replacement_port).respond(json!({"text":"fresh agent result"}))).unwrap();
        assert!(b.cross_take(agent_consumer,&pc).is_err()&&b.cross_take(plugin_consumer,&ac).is_err());
        assert_eq!(b.cross_take(plugin_consumer,&pc).unwrap().value,json!({"text":"fresh plugin result"}));
        assert_eq!(b.cross_take(agent_consumer,&ac).unwrap().value,json!({"text":"fresh agent result"}));
        let pg=grant(&b,plugin_consumer,&plugin_fresh,"updates",Kind::Event,&Value::Null,OperationRisk::Read).unwrap();
        let ag=grant(&b,agent_consumer,&agent_fresh,"updates",Kind::Event,&Value::Null,OperationRisk::Read).unwrap();
        let ps=b.cross_subscribe(plugin_consumer,plugin_fresh.handle,pg,"updates",Value::Null).unwrap();
        let as_=b.cross_subscribe(agent_consumer,agent_fresh.handle,ag,"updates",Value::Null).unwrap();
        let mut pe=subscription(&mut replacement_port);let mut ae=subscription(&mut replacement_port);
        b.cross_publish_event(pe.publish(json!("fresh plugin event"),Instant::now()).unwrap()).unwrap();
        b.cross_publish_event(ae.publish(json!("fresh agent event"),Instant::now()).unwrap()).unwrap();
        assert!(b.cross_poll_event(agent_consumer,&ps).is_err()&&b.cross_poll_event(plugin_consumer,&as_).is_err());
        assert_eq!(b.cross_poll_event(plugin_consumer,&ps).unwrap().unwrap().value,json!("fresh plugin event"));
        assert_eq!(b.cross_poll_event(agent_consumer,&as_).unwrap().unwrap().value,json!("fresh agent event"));
        b.cross_unsubscribe(plugin_consumer,&ps).unwrap();b.cross_unsubscribe(agent_consumer,&as_).unwrap();
        assert!(pe.cancelled(Instant::now())&&ae.cancelled(Instant::now()));
    }
    #[test]
    fn cross_platform_explicit_binding_ambiguity_and_sticky_provider_retirement_no_fallback(){
        let(_dir,b,ctx,binding)=broker();let svc=service("example.repo-summary","1.0.0");
        catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let(_p1,res)=plugin(&b,"example.provider-one",ctx,&binding,vec![svc.clone()],vec![]);
        let(_provider1,_port1)=res.unwrap();
        let(p2,res)=plugin(&b,"other.provider-two",ctx,&binding,vec![svc.clone()],vec![]);
        let(provider2,port2)=res.unwrap();let mut port2=port2.unwrap();
        let(_c,res)=plugin(&b,"example.consumer",ctx,&binding,vec![],vec![requirement(&svc.capability_id,"^1.0.0",true)]);
        let(consumer,_)=res.unwrap();
        assert_eq!(b.cross_discover(consumer,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Ambiguous));
        selected(&b,ctx,&binding,provider2,&svc).unwrap();
        let d=b.cross_discover(consumer,&svc.capability_id,"^1.0.0").unwrap();
        let payload=json!({"text":"data"});let a=grant(&b,consumer,&d,"read-summary",Kind::Request,&payload,OperationRisk::Read).unwrap();
        let ticket=b.cross_invoke(consumer,d.handle,a,"read-summary",payload).unwrap();
        let incoming=request(&mut port2);b.deactivate(p2).unwrap();
        assert!(incoming.cancelled(Instant::now()));assert!(b.cross_complete(incoming.respond(json!({"text":"late"}))).is_err());
        assert!(b.cross_take(consumer,&ticket).is_err());
        assert_eq!(b.cross_discover(consumer,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Inactive));
        // Same provider ID, different installed package version/digest and
        // activation epoch must never inherit the old sticky binding/handle.
        let(_,updated)=plugin_version(&b,"other.provider-two","2.0.0","d",ctx,&binding,vec![svc.clone()],vec![]);
        let(updated_provider,_updated_port)=updated.unwrap();
        assert_eq!(b.cross_discover(consumer,&svc.capability_id,"^1.0.0").err(),Some(CrossDenied::Inactive));
        selected(&b,ctx,&binding,updated_provider,&svc).unwrap();
        let fresh=b.cross_discover(consumer,&svc.capability_id,"^1.0.0").unwrap();assert_ne!(fresh.wire_handle(),d.wire_handle());
        let(_,wrong_range)=plugin(&b,"example.wrong-range",ctx,&binding,vec![],vec![requirement(&svc.capability_id,"^2.0.0",true)]);
        let(wrong_range,_)=wrong_range.unwrap();
        let status=serde_json::to_value(b.cross_discover_projection(wrong_range,&svc.capability_id,"^2.0.0")).unwrap();
        assert_eq!(status["reason"],"version-mismatch");
    }
    #[test]
    fn cross_platform_contract_origin_digest_conflict_cycle_and_required_dependency_fail_closed(){
        let(_dir,b,ctx,binding)=broker();let a=service("example.first","1.0.0");let bsvc=service("example.second","1.0.0");
        assert_eq!(catalog(&b,&a,OperationRisk::Read,Origin::Publisher("foreign".into())).err(),Some(CrossDenied::Denied));
        let core=service("giteverything.fixture","1.0.0");
        assert_eq!(catalog(&b,&core,OperationRisk::Read,Origin::Publisher("giteverything".into())).err(),Some(CrossDenied::Denied));
        catalog(&b,&a,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        catalog(&b,&bsvc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let mut conflicting=a.clone();conflicting.operations[0].max_response_bytes=512;
        conflicting.schema_digest=capability_contract_digest(&conflicting).unwrap();
        assert_eq!(catalog(&b,&conflicting,OperationRisk::Read,Origin::Publisher("example".into())).err(),Some(CrossDenied::Conflict));
        let(_,missing)=plugin(&b,"example.missing",ctx,&binding,vec![],vec![requirement("example.absent","1.0.0",false)]);
        assert_eq!(missing.err(),Some(CrossDenied::Missing));
        let(_,optional)=plugin(&b,"example.optional",ctx,&binding,vec![],vec![requirement("example.absent","1.0.0",true)]);
        let(optional,_)=optional.unwrap();assert_eq!(b.cross_discover(optional,"example.absent","1.0.0").err(),Some(CrossDenied::Missing));
        let(_,pa)=plugin(&b,"example.first-provider",ctx,&binding,vec![a],vec![requirement(&bsvc.capability_id,"1.0.0",true)]);
        let(_id,_port)=pa.unwrap();
        let(_,pb)=plugin(&b,"example.second-provider",ctx,&binding,vec![bsvc],vec![requirement("example.first","1.0.0",false)]);
        assert_eq!(pb.err(),Some(CrossDenied::Cycle));
    }
    #[test]
    fn cross_platform_agent_same_registry_exact_risk_foreign_context_and_retirement(){
        let(_dir,b,ctx,binding)=broker();let svc=service("giteverything.fixture","1.0.0");
        catalog(&b,&svc,OperationRisk::Destructive,Origin::Core).unwrap();
        let(_,res)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);
        let(provider,port)=res.unwrap();let mut port=port.unwrap();
        let (core,port_none)=b.cross_register_participant(NativeParticipantRegistration{
            principal:Principal::Core{issuer:Uuid::new_v4(),epoch:Uuid::new_v4()},context:ctx,binding:binding.clone(),
            material:RegistrationMaterial::Core{provides:vec![],consumes:vec![requirement(&svc.capability_id,"1.0.0",false)]},endorsements:vec![]}).unwrap();
        assert!(port_none.is_none());assert_eq!(b.cross_filtered_catalog(core).unwrap().len(),2);
        let principal=agent(&b,ctx,&binding,vec![requirement(&svc.capability_id,"1.0.0",false)]);
        let catalog=b.cross_filtered_catalog(principal).unwrap();
        assert!(catalog.iter().any(|op|op.operation.name=="read-summary"&&op.risk==OperationRisk::Destructive));
        let d=b.cross_discover(principal,&svc.capability_id,"1.0.0").unwrap();let payload=json!({"text":"agent exact input"});
        assert_eq!(grant(&b,principal,&d,"read-summary",Kind::Request,&payload,OperationRisk::Read).err(),Some(CrossDenied::Denied));
        let approval=grant(&b,principal,&d,"read-summary",Kind::Request,&payload,OperationRisk::Destructive).unwrap();
        assert!(b.cross_invoke(provider,d.handle,approval,"read-summary",payload.clone()).is_err());
        let ticket=b.cross_invoke(principal,d.handle,approval,"read-summary",payload).unwrap();
        let req=request(&mut port);b.cross_complete(req.respond(json!({"text":"agent output"}))).unwrap();
        assert!(b.cross_take(provider,&ticket).is_err());assert_eq!(b.cross_take(principal,&ticket).unwrap().value,json!({"text":"agent output"}));
        let audit=b.cross_audit().unwrap();assert!(audit.iter().any(|r|r.caller_kind=="agent"&&r.risk==OperationRisk::Destructive&&r.phase=="consumer-took"));
        let other=b.open_context(context(2)).unwrap();
        let foreign=agent(&b,other,&context(2),vec![requirement(&svc.capability_id,"1.0.0",true)]);
        assert!(b.cross_discover(foreign,&svc.capability_id,"1.0.0").is_err());
        let p=json!({"text":"pending"});let g=grant(&b,principal,&d,"read-summary",Kind::Request,&p,OperationRisk::Destructive).unwrap();
        let pending=b.cross_invoke(principal,d.handle,g,"read-summary",p).unwrap();let req=request(&mut port);
        b.close_context(ctx).unwrap();assert!(req.cancelled(Instant::now()));assert!(b.cross_complete(req.respond(json!({"text":"late"}))).is_err());
        assert!(b.cross_take(principal,&pending).is_err());
    }
    #[test]
    fn cross_platform_broker_drop_revokes_buffered_and_dequeued_native_work(){
        let(_dir,b,ctx,binding)=broker();let svc=service("example.repo-summary","1.0.0");
        catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let(_,res)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);let(_,port)=res.unwrap();let mut port=port.unwrap();
        let(_,res)=plugin(&b,"example.consumer",ctx,&binding,vec![],vec![requirement(&svc.capability_id,"1.0.0",false)]);let(consumer,_)=res.unwrap();
        let d=b.cross_discover(consumer,&svc.capability_id,"1.0.0").unwrap();let payload=json!({"text":"held"});
        let a=grant(&b,consumer,&d,"updates",Kind::Event,&Value::Null,OperationRisk::Read).unwrap();
        let _sub=b.cross_subscribe(consumer,d.handle,a,"updates",Value::Null).unwrap();let mut emitter=subscription(&mut port);
        let a=grant(&b,consumer,&d,"read-summary",Kind::Request,&payload,OperationRisk::Read).unwrap();
        let _first=b.cross_invoke(consumer,d.handle,a,"read-summary",payload.clone()).unwrap();let held=request(&mut port);
        let a=grant(&b,consumer,&d,"read-summary",Kind::Request,&payload,OperationRisk::Read).unwrap();
        let _queued=b.cross_invoke(consumer,d.handle,a,"read-summary",payload).unwrap();
        drop(b);
        assert!(held.cancelled(Instant::now()));
        assert!(emitter.cancelled(Instant::now()));assert!(emitter.publish(json!("late"),Instant::now()).is_err());
        assert_eq!(port.try_next(Instant::now()).err(),Some(CrossDenied::Inactive));
    }
    #[test]
    fn cross_platform_bounds_explicit_revoke_provider_failure_and_no_raw_output(){
        let(_dir,b,ctx,binding)=broker();let svc=service("example.repo-summary","1.0.0");
        catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let(_,res)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);let(_,port)=res.unwrap();let mut port=port.unwrap();
        let(_,res)=plugin(&b,"example.consumer",ctx,&binding,vec![],vec![requirement(&svc.capability_id,"1.0.0",false)]);let(consumer,_)=res.unwrap();
        let d=b.cross_discover(consumer,&svc.capability_id,"1.0.0").unwrap();
        assert!(grant(&b,consumer,&d,"read-summary",Kind::Request,&json!({"text":"x".repeat(129)}),OperationRisk::Read).is_err());
        let payload=json!({"text":"ok"});
        let expired=grant(&b,consumer,&d,"read-summary",Kind::Request,&payload,OperationRisk::Read).unwrap();
        b.with_cross(|cross,_,_,now|{cross.approvals.get_mut(&expired).unwrap().expires=now;Ok(())}).unwrap();
        assert!(b.cross_invoke(consumer,d.handle,expired,"read-summary",payload.clone()).is_err());
        let mut grants=Vec::new();let mut tickets=Vec::new();
        for _ in 0..MAX_CALLS_PER_CONSUMER{
            let a=grant(&b,consumer,&d,"read-summary",Kind::Request,&payload,OperationRisk::Read).unwrap();
            tickets.push(b.cross_invoke(consumer,d.handle,a,"read-summary",payload.clone()).unwrap());grants.push(a);
        }
        let a=grant(&b,consumer,&d,"read-summary",Kind::Request,&payload,OperationRisk::Read).unwrap();
        assert_eq!(b.cross_invoke(consumer,d.handle,a,"read-summary",payload.clone()).err(),Some(CrossDenied::Limit));
        let req=request(&mut port);b.cross_revoke_grant(consumer,grants[0]).unwrap();assert!(req.cancelled(Instant::now()));
        assert!(b.cross_complete(req.respond(json!({"text":"late"}))).is_err());
        let active=request(&mut port);assert!(b.cross_complete(active.respond(json!({"secret":"not in schema"}))).is_err());
        assert!(b.cross_take(consumer,&tickets[1]).is_err());
        assert_eq!(b.cross_discover(consumer,&svc.capability_id,"1.0.0").err(),Some(CrossDenied::Inactive));
    }

    fn mediation_validity()->NativeAgentSignedValidity{
        let wall=SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs();
        NativeAgentSignedValidity{expires:Instant::now()+Duration::from_secs(60),valid_from:wall.saturating_sub(60),valid_until:wall+120}
    }
    fn mediation_request(id:&str,operation:&str,kind:Kind,payload:Value)->AgentCapabilityRequest{
        AgentCapabilityRequest::new(id.into(),"1.0.0".into(),operation.into(),kind,payload).unwrap()
    }
    fn mediation_stamp()->NativeAgentStamp{
        NativeAgentStamp{session:Uuid::new_v4(),account:Uuid::new_v4(),window:Uuid::new_v4(),run:Uuid::new_v4(),session_epoch:Uuid::new_v4()}
    }
    fn mediation_receipt(stamp:&NativeAgentStamp,context:ContextId,binding:&VerifiedContext,requirement:Requirement)->NativeParticipantRegistration{
        NativeParticipantRegistration{principal:Principal::Agent{session:stamp.session,account:stamp.account,window:stamp.window,
            run:stamp.run,session_epoch:stamp.session_epoch},context,binding:binding.clone(),
            material:RegistrationMaterial::Agent{consumes:vec![requirement]},endorsements:Vec::new()}
    }
    fn mediation_approval(offer:&AgentCapabilityOffer)->NativeOperationApproval{
        NativeOperationApproval{handle:offer.handle,resolved:offer.resolved.clone(),operation:offer.operation.clone(),kind:offer.kind,risk:offer.risk,
            payload_digest:offer.payload_digest,expires:Instant::now()+Duration::from_secs(20)}
    }
    #[test]
    fn native_agent_mediation_requires_exact_run_receipt_payload_and_affine_delivery(){
        let(_dir,b,ctx,binding)=broker();let svc=service("example.agent-summary","1.0.0");
        catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let(_,p)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);
        let(_,port)=p.unwrap();let mut port=port.unwrap();
        let stamp=mediation_stamp();let req=requirement(&svc.capability_id,"1.0.0",false);
        let(window_tx,window_rx)=tokio::sync::watch::channel(Some(stamp.window));
        let latch=Arc::new(NativeAgentRunLatch::new());
        let receipt=mediation_receipt(&stamp,ctx,&binding,req.clone());
        let reopen=mediation_receipt(&stamp,ctx,&binding,req.clone());
        let mut foreign=mediation_receipt(&stamp,ctx,&binding,req);
        if let Principal::Agent{account,..}=&mut foreign.principal{*account=Uuid::new_v4();}
        let owner=NativeAgentRunOwner::from_native_run(stamp,binding.clone(),latch.clone(),window_rx,mediation_validity()).unwrap();
        assert_eq!(b.open_agent_capabilities(owner.clone(),foreign).err(),Some(CrossDenied::Denied));assert!(latch.live());
        let agent=b.open_agent_capabilities(owner.clone(),receipt).unwrap();
        assert_eq!(b.open_agent_capabilities(owner.clone(),reopen).err(),Some(CrossDenied::Inactive));
        // A current native check from a different run latch must never
        // list the rightful owner's tools, even with identical scalar IDs.
        let foreign_owner=NativeAgentRunOwner::from_native_run(NativeAgentStamp{session:owner.stamp.session,account:owner.stamp.account,
            window:owner.stamp.window,run:owner.stamp.run,session_epoch:owner.stamp.session_epoch},binding.clone(),Arc::new(NativeAgentRunLatch::new()),owner.window.clone(),owner.validity.policy).unwrap();
        assert_eq!(agent.catalog(foreign_owner).err(),Some(CrossDenied::Inactive));
        assert!(AgentCapabilityRequest::new("x".repeat(129),"1.0.0".into(),"read-summary".into(),Kind::Request,Value::Null).is_err());
        let tools=serde_json::to_value(agent.catalog(owner.clone()).unwrap()).unwrap();
        assert_eq!(tools.as_array().unwrap().len(),2);assert!(!tools.to_string().contains("providerId"));assert!(!tools.to_string().contains("handle"));
        assert!(agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"read-summary",Kind::Request,json!({"foreign":"x"}))).is_err());
        let payload=json!({"text":"approved"});
        let offer=agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"read-summary",Kind::Request,payload.clone())).unwrap();
        let review=serde_json::to_value(offer.review()).unwrap();
        assert_eq!(review["capabilityId"],svc.capability_id);assert_eq!(review["operation"],"read-summary");
        assert!(review.get("handle").is_none()&&review.get("providerId").is_none());assert_eq!(offer.native_value(),&payload);
        let mut wrong=mediation_approval(&offer);wrong.payload_digest=[9;32];
        assert_eq!(agent.begin(owner.clone(),offer,wrong).err(),Some(CrossDenied::Denied));assert!(port.try_next(Instant::now()).unwrap().is_none());
        let offer=agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"read-summary",Kind::Request,payload.clone())).unwrap();
        let mut wrong=mediation_approval(&offer);wrong.risk=OperationRisk::Destructive;
        assert_eq!(agent.begin(owner.clone(),offer,wrong).err(),Some(CrossDenied::Denied));assert!(port.try_next(Instant::now()).unwrap().is_none());
        let offer=agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"read-summary",Kind::Request,payload.clone())).unwrap();
        let approval=mediation_approval(&offer);
        let invocation=agent.begin(owner.clone(),offer,approval).unwrap();
        let(next,output)=invocation.poll(owner.clone()).unwrap();assert!(matches!(output,AgentCapabilityOutput::Pending));
        let delivered=request(&mut port);assert_eq!(delivered.payload(),&payload);
        b.cross_complete(delivered.respond(json!({"text":"result"}))).unwrap();
        let(next,output)=next.unwrap().poll(owner.clone()).unwrap();assert!(next.is_none());
        let AgentCapabilityOutput::Delivery(delivery)=output else{panic!("exact sealed result required")};
        let acceptance=delivery.acceptance_intent().authorize(owner.clone()).unwrap();
        let AgentCapabilityValue::Result(result)=(*delivery).accept(acceptance).unwrap() else{panic!("exact result required")};assert_eq!(result.value,json!({"text":"result"}));
        drop(agent);assert!(latch.live()); // closing capability scope does not cancel the actual harness run
        drop(window_tx);
    }
    #[test]
    fn native_agent_mediation_owner_change_and_run_retirement_cancel_held_provider_work(){
        let(_dir,b,ctx,binding)=broker();let svc=service("example.agent-owner","1.0.0");
        catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let(_,p)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);
        let(_,port)=p.unwrap();let mut port=port.unwrap();
        let stamp=mediation_stamp();let req=requirement(&svc.capability_id,"1.0.0",false);
        let(window_tx,window_rx)=tokio::sync::watch::channel(Some(stamp.window));
        let latch=Arc::new(NativeAgentRunLatch::new());let receipt=mediation_receipt(&stamp,ctx,&binding,req);
        let owner=NativeAgentRunOwner::from_native_run(stamp,binding.clone(),latch.clone(),window_rx,mediation_validity()).unwrap();
        let agent=b.open_agent_capabilities(owner.clone(),receipt).unwrap();
        let request_one=||{
            let offer=agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"read-summary",Kind::Request,json!({"text":"run 1"}))).unwrap();
            let approval=mediation_approval(&offer);agent.begin(owner.clone(),offer,approval).unwrap()
        };
        let dropped=request_one();drop(dropped);assert!(port.try_next(Instant::now()).unwrap().is_none());
        let inflight=request_one();let pending=request(&mut port);
        let queued=request_one();
        let offer=agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"updates",Kind::Event,Value::Null)).unwrap();
        let approval=mediation_approval(&offer);let sub=agent.begin(owner.clone(),offer,approval).unwrap();
        let delivered=request(&mut port);
        let mut publisher=subscription(&mut port);
        // Exiting the owned window immediately cancels already dequeued
        // provider work, even before another broker/native actor poll.
        let _=window_tx.send_replace(Some(Uuid::new_v4()));
        assert!(pending.cancelled(Instant::now()));assert!(delivered.cancelled(Instant::now()));assert!(publisher.cancelled(Instant::now()));
        assert!(publisher.publish(json!("late"),Instant::now()).is_err());
        assert!(b.cross_complete(pending.respond(json!({"text":"late"}))).is_err());
        assert!(b.cross_complete(delivered.respond(json!({"text":"late"}))).is_err());
        assert!(agent.catalog(owner.clone()).is_err());assert!(!latch.live());
        drop((inflight,queued,sub,agent));
        // A separate native run with a new exact receipt, not a rebind.
        let stamp=mediation_stamp();let(window_tx,window_rx)=tokio::sync::watch::channel(Some(stamp.window));
        let latch=Arc::new(NativeAgentRunLatch::new());
        let receipt=mediation_receipt(&stamp,ctx,&binding,requirement(&svc.capability_id,"1.0.0",false));
        let owner=NativeAgentRunOwner::from_native_run(stamp,binding.clone(),latch.clone(),window_rx,mediation_validity()).unwrap();
        let agent=b.open_agent_capabilities(owner.clone(),receipt).unwrap();
        let offer=agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"updates",Kind::Event,Value::Null)).unwrap();
        let approval=mediation_approval(&offer);let AgentCapabilityInvocation::Event(sub)=agent.begin(owner.clone(),offer,approval).unwrap() else{panic!("event required")};
        let mut publisher=subscription(&mut port);
        b.cross_publish_event(publisher.publish(json!("authorized"),Instant::now()).unwrap()).unwrap();
        let delivery=sub.poll(&owner).unwrap().unwrap();let acceptance=delivery.acceptance_intent().authorize(owner.clone()).unwrap();
        let AgentCapabilityValue::Event(event)=delivery.accept(acceptance).unwrap() else{panic!("exact event required")};assert_eq!(event.value,json!("authorized"));
        latch.retire();assert!(publisher.cancelled(Instant::now()));assert!(sub.poll(&owner).is_err());assert!(agent.catalog(owner.clone()).is_err());
        drop(window_tx);
    }

    #[test]
    fn native_agent_held_result_acceptance_refuses_window_session_run_provider_and_grant_retirement(){
        for cause in ["window","session","run","provider","grant"]{
            let(_dir,b,ctx,binding)=broker();let svc=service("example.held-result","1.0.0");
            catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
            let(_,p)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);
            let(provider,port)=p.unwrap();let mut port=port.unwrap();
            let stamp=mediation_stamp();let(window_tx,window_rx)=tokio::sync::watch::channel(Some(stamp.window));
            let latch=Arc::new(NativeAgentRunLatch::new());
            let receipt=mediation_receipt(&stamp,ctx,&binding,requirement(&svc.capability_id,"1.0.0",false));
            let owner=NativeAgentRunOwner::from_native_run(stamp,binding.clone(),latch.clone(),window_rx,mediation_validity()).unwrap();
            let mut agent=Some(b.open_agent_capabilities(owner.clone(),receipt).unwrap());
            let session=agent.as_ref().unwrap();
            let consumer=session.identity.id;
            let offer=session.prepare(owner.clone(),mediation_request(&svc.capability_id,"read-summary",Kind::Request,json!({"text":"held"}))).unwrap();
            let approval=mediation_approval(&offer);let invocation=session.begin(owner.clone(),offer,approval).unwrap();
            b.cross_complete(request(&mut port).respond(json!({"text":"secret until accepted"}))).unwrap();
            let(next,output)=invocation.poll(owner.clone()).unwrap();assert!(next.is_none());
            let AgentCapabilityOutput::Delivery(delivery)=output else{panic!("held result required")};
            let acceptance=delivery.acceptance_intent().authorize(owner.clone()).unwrap();
            let grant=b.with_cross(|cross,_,_,_|Ok(cross.deliveries.get(&delivery.seal.id).unwrap().grant)).unwrap();
            match cause{
                "window"=>{let _=window_tx.send_replace(Some(Uuid::new_v4()));}
                "session"=>{drop(agent.take());}
                "run"=>latch.retire(),
                "provider"=>b.cross_retire(provider).unwrap(),
                "grant"=>b.cross_revoke_grant(consumer,grant).unwrap(),
                _=>panic!("unknown fixture")
            }
            assert!((*delivery).accept(acceptance).is_err(),"{cause} must prevent held result delivery");
            assert!(b.with_cross(|cross,_,_,_|Ok(cross.deliveries.is_empty())).unwrap());
        }
    }
    #[test]
    fn native_agent_held_event_requires_its_exact_affine_receipt_and_live_subscription(){
        let(_dir,b,ctx,binding)=broker();let svc=service("example.held-events","1.0.0");
        catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
        let(_,p)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);
        let(_,port)=p.unwrap();let mut port=port.unwrap();
        let stamp=mediation_stamp();let(_window_tx,window_rx)=tokio::sync::watch::channel(Some(stamp.window));
        let receipt=mediation_receipt(&stamp,ctx,&binding,requirement(&svc.capability_id,"1.0.0",false));
        let owner=NativeAgentRunOwner::from_native_run(stamp,binding.clone(),Arc::new(NativeAgentRunLatch::new()),window_rx,mediation_validity()).unwrap();
        let agent=b.open_agent_capabilities(owner.clone(),receipt).unwrap();
        let subscribe=||{
            let offer=agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"updates",Kind::Event,Value::Null)).unwrap();
            let approval=mediation_approval(&offer);
            let AgentCapabilityInvocation::Event(sub)=agent.begin(owner.clone(),offer,approval).unwrap() else{panic!("event required")};sub
        };
        let first_sub=subscribe();let mut first_publisher=subscription(&mut port);
        let second_sub=subscribe();let mut second_publisher=subscription(&mut port);
        for value in ["first","first-later"]{b.cross_publish_event(first_publisher.publish(json!(value),Instant::now()).unwrap()).unwrap();}
        for value in ["second","third"]{b.cross_publish_event(second_publisher.publish(json!(value),Instant::now()).unwrap()).unwrap();}
        let first=first_sub.poll(&owner).unwrap().unwrap();
        assert!(first_sub.poll(&owner).unwrap().is_none()); // one held event, no gap or retire
        let second=second_sub.poll(&owner).unwrap().unwrap();
        assert!(second_sub.poll(&owner).unwrap().is_none());
        let foreign=second.acceptance_intent().authorize(owner.clone()).unwrap();
        assert!(first.accept(foreign).is_err()); // abandoning first retires exactly its stream
        assert!(first_publisher.cancelled(Instant::now()));assert!(first_sub.poll(&owner).is_err());
        assert!(!second_publisher.cancelled(Instant::now()));
        let own=second.acceptance_intent().authorize(owner.clone()).unwrap();
        let AgentCapabilityValue::Event(event)=second.accept(own).unwrap() else{panic!("event required")};
        assert_eq!(event.value,json!("second"));assert_eq!(event.sequence,1);
        let third=second_sub.poll(&owner).unwrap().unwrap();let acceptance=third.acceptance_intent().authorize(owner.clone()).unwrap();
        drop(second_sub);assert!(second_publisher.cancelled(Instant::now()));assert!(third.accept(acceptance).is_err());
        assert!(b.with_cross(|cross,_,_,_|Ok(cross.deliveries.is_empty())).unwrap());
    }

    #[test]
    fn native_agent_shorter_lease_expiry_and_signed_wall_guard_terminate_queued_or_held_values(){
        for cause in ["short-lease","wall-expiry","wall-rollback"]{
            let(_dir,b,ctx,binding)=broker();let svc=service("example.expiring-agent","1.0.0");
            catalog(&b,&svc,OperationRisk::Read,Origin::Publisher("example".into())).unwrap();
            let(_,p)=plugin(&b,"example.provider",ctx,&binding,vec![svc.clone()],vec![]);
            let(_,port)=p.unwrap();let mut port=port.unwrap();
            let stamp=mediation_stamp();let(_window_tx,window_rx)=tokio::sync::watch::channel(Some(stamp.window));
            let latch=Arc::new(NativeAgentRunLatch::new());
            let receipt=mediation_receipt(&stamp,ctx,&binding,requirement(&svc.capability_id,"1.0.0",false));
            let now=Instant::now();let lease=now+Duration::from_secs(5);let transport=now+Duration::from_secs(60);
            let mut policy=mediation_validity();if cause=="short-lease"{policy.expires=lease.min(transport);}
            let owner=NativeAgentRunOwner::from_native_run(stamp,binding.clone(),latch.clone(),window_rx,policy).unwrap();
            // Repeated fresh native checks retain the original monotonic
            // deadline and exact signed interval, never recompute from wall.
            let fresh=NativeAgentRunOwner::from_native_run(NativeAgentStamp{session:owner.stamp.session,account:owner.stamp.account,
                window:owner.stamp.window,run:owner.stamp.run,session_epoch:owner.stamp.session_epoch},binding.clone(),
                latch.clone(),owner.window.clone(),policy).unwrap();
            assert!(owner.same_live(&fresh));assert!(Arc::ptr_eq(&owner.validity,&fresh.validity));
            let agent=b.open_agent_capabilities(owner.clone(),receipt).unwrap();
            let offer=agent.prepare(owner.clone(),mediation_request(&svc.capability_id,"read-summary",Kind::Request,json!({"text":"bounded"}))).unwrap();
            let approval=mediation_approval(&offer);let invocation=agent.begin(owner.clone(),offer,approval).unwrap();
            if cause=="short-lease"{
                // Operation deadline is 10s, approval deadline 20s; the
                // native lease is 5s. Simulate the later queue observation.
                assert!(port.try_next(lease+Duration::from_millis(1)).unwrap().is_none());
                assert!(!latch.live());drop(invocation);continue;
            }
            b.cross_complete(request(&mut port).respond(json!({"text":"held"}))).unwrap();
            let(_,output)=invocation.poll(owner.clone()).unwrap();
            let AgentCapabilityOutput::Delivery(delivery)=output else{panic!("held delivery required")};
            let acceptance=delivery.acceptance_intent().authorize(owner.clone()).unwrap();
            let observed=if cause=="wall-expiry"{Duration::from_secs(policy.valid_until)}else{
                owner.validity.last_wall.lock().unwrap().checked_sub(Duration::from_nanos(1)).unwrap()
            };
            // Deterministic wall sample uses the exact production checker;
            // a rollback cannot rebase or extend the fixed deadline.
            assert!(!owner.live_with(Instant::now(),||Some(observed)));
            assert!(!latch.live());assert!((*delivery).accept(acceptance).is_err());
        }
    }
}
