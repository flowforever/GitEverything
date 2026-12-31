//! Native broker transaction for exact pinned provider adapter protocols.
//! No renderer entry point, executable launch, API token, key discovery,
//! arbitrary endpoint, reconnect or current production authority issuer.
//! The transport and user-action seals are deliberately uninhabited until
//! the OS-owned peer and actual native operation-consent issuer are installed.
use super::{ExternalConsent,NativeContext,check};
use super::super::super::{Provider,external_trust::{Artifacts,TrustedCatalog}};
use crate::extensions::registry::{DescriptorQuery,Store};
use crate::agent_progress::{ExternalHarnessSnapshot,capture_external_harness_snapshot};
use ring::digest::{digest,Context,SHA256};
use serde::Deserialize;
use std::time::{Duration,Instant,SystemTime};
use uuid::Uuid;
use tauri::WebviewWindow;
use tauri_plugin_dialog::{DialogExt,MessageDialogButtons,MessageDialogKind};
use super::super::super::host_context::{verify_adapter_operation_window,verify_user_local_operation_window,with_adapter_operation_window};
mod provider_ingress;
mod session;
mod session_manager;
mod local_curated_actor;
mod local_curated_projection;
mod local_curated_runtime;
pub(crate) mod local_user_pi;
mod local_user_pi_bridge;
pub(crate) mod user_local_open_code;
pub(crate) mod user_local_runtime;
use session::{OwnerKey,OwnedSessions,Candidate};
use provider_ingress::{ProviderIngress,ReplyKind,BootstrapVerifier,AssistantMetadata};
use crate::extensions::broker::harness_process::{AdapterPacketReceiver,AdapterPacket,AdapterPacketReplyKind,AdapterTransportProof};
use std::{collections::{HashSet,VecDeque},io::{Read,Write},sync::{Arc,Mutex,OnceLock,atomic::{AtomicBool,Ordering}}};

const PI_VERSION:&str="1.12.0";
const OPENCODE_VERSION:&str="2.3.2";
const OPENCODE_SOURCE:&str="c0ad18b402eb2827fc1ee71c171b1177b3fc02d1";
const MAX_PROMPT:usize=32*1024;
const MAX_PI_PROMPT:usize=4096;
const MAX_STREAM:usize=64*1024;
const MAX_DELTA:usize=32*1024;
const MAX_FRAME:usize=8*1024;
const MAX_EVENTS:u64=1024;
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(super) enum AdapterError{Denied,Unsupported,Expired,Stale,Protocol,State,Limit,Closed}
type Result<T>=std::result::Result<T,AdapterError>;
#[derive(Clone,Copy,Debug,PartialEq,Eq,Deserialize)]
#[serde(rename_all="snake_case")]
enum Protocol{Pi1120,OpenCode232V2}
impl Protocol{
    fn pinned(provider:Provider,version:&str,protocol:u32,transport:&str)->Result<Self>{
        if protocol!=1||transport!="local-companion"{return Err(AdapterError::Unsupported)}
        match (provider,version){
            (Provider::Pi,PI_VERSION)=>Ok(Self::Pi1120),
            (Provider::OpenCode,OPENCODE_VERSION)=>Ok(Self::OpenCode232V2),
            _=>Err(AdapterError::Unsupported)
        }
    }
    fn version(&self)->&'static str{match self{Self::Pi1120=>PI_VERSION,Self::OpenCode232V2=>OPENCODE_VERSION}}
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct Capabilities{subscribe:bool,send:bool,cancel:bool}
impl Capabilities{
    fn from_signed_requested(values:&[String])->Result<Self>{
        let mut result=Self{subscribe:false,send:false,cancel:false};
        let mut last=0u8;
        for item in values{
            let (position,target)=match item.as_str(){
                "subscribe_events"=>(1,&mut result.subscribe),
                "send_message"=>(2,&mut result.send),
                "cancel_run"=>(3,&mut result.cancel),
                _=>return Err(AdapterError::Unsupported)
            };
            if position<=last||*target{return Err(AdapterError::Protocol)}
            last=position;*target=true;
        }
        if !result.subscribe||result.cancel&&!result.send{return Err(AdapterError::Denied)}
        Ok(result)
    }
}
fn sha(data:&[u8])->[u8;32]{digest(&SHA256,data).as_ref().try_into().expect("SHA256")}
fn bounded_text(value:&str,max:usize)->bool{!value.is_empty()&&value.len()<=max&&!value.contains('\0')}
fn display_safe_prompt(value:&str)->bool{bounded_text(value,4096)&&value.chars().all(|c|matches!(c,'\n'|'\t')||(
    !c.is_control()&&!c.escape_debug().to_string().starts_with("\\u{")&&!matches!(c,'\u{00ad}'|'\u{061c}'|'\u{180e}'|'\u{200b}'..='\u{200f}'|'\u{202a}'..='\u{202e}'|'\u{2060}'..='\u{206f}'|'\u{feff}'|'\u{fff9}'..='\u{fffb}'|'\u{e0001}'|'\u{e0020}'..='\u{e007f}')))}
fn safe_session(value:&str,protocol:Protocol)->bool{
    match protocol{
        Protocol::Pi1120=>Uuid::parse_str(value).is_ok_and(|id|!id.is_nil()&&id.to_string()==value),
        Protocol::OpenCode232V2=>value.starts_with("ses_")&&value.len()>4&&value.len()<=128&&
            value.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))
    }
}
fn valid_message_id(value:&str)->bool{value.starts_with("msg_")&&value.len()>4&&value.len()<=128&&value.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))}
fn new_id()->Uuid{Uuid::new_v4()}
#[derive(Clone,PartialEq,Eq)]
#[cfg_attr(test,derive(Debug))]
struct Binding{
    consent:[u8;32],transport:Uuid,provider_session:String,protocol:Protocol,
}
impl Binding{
    fn valid(&self)->bool{self.consent!=[0;32]&&!self.transport.is_nil()&&safe_session(&self.provider_session,self.protocol)}
}
/// This value can only eventually be minted by the native authenticated
/// already-started peer controller. It is intentionally not Deserialize,
/// Clone, a caller bool, an endpoint, or a substitute for a selected file.
#[derive(Clone,PartialEq,Eq)]
enum InitialState{PiIdleEmpty{message_count:u64},OpenCodeSubscribedIdleEmpty{directory:String,project:String}}
struct TransportReceipt{
    binding:Binding,initial:InitialState,expires:Instant,proof:AdapterTransportProof,
}
/// A fresh operation-specific native consent. Its digest is the exact bytes
/// of the user-approved content, not a renderer-supplied confirmation flag.
#[derive(Clone,Copy,PartialEq,Eq)]
enum Action{Prompt([u8;32]),Abort(Uuid),Resume([u8;32])}
struct ActionPermit{
    binding:Binding,action:Action,expires:Instant,
    #[cfg(not(test))]
    _native_decision:NativeActionDecision,
}
/// Production permit is minted only through the genuine native dialog
/// callback and exact current generation, never a renderer yes/no flag.
#[cfg(not(test))]
struct NativeActionDecision{_nonce:Uuid}
#[derive(Clone,Copy,PartialEq,Eq)]
struct ActionId{owner:Uuid,nonce:Uuid}
struct PendingAction{id:ActionId,binding:Binding,action:Action,expires:Instant,accepted:bool}
/// A separate physical dialog lease is retained by the actual OS callback.
/// Expiry, logical cancellation, window retirement or dropping the slot
/// cannot release it; an old callback cannot approve or clear a successor.
/// All external session actors share this physical slot.
#[derive(Default)]
struct NativeDialogGate(AtomicBool);
impl NativeDialogGate{
    fn global()->Arc<Self>{
        static GATE:OnceLock<Arc<NativeDialogGate>>=OnceLock::new();
        Arc::clone(GATE.get_or_init(||Arc::new(Self::default())))
    }
    fn acquire(self:&Arc<Self>)->Result<NativeDialogLease>{
        self.0.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).map_err(|_|AdapterError::State)?;
        Ok(NativeDialogLease(Arc::clone(self)))
    }
}
pub(in crate::extensions::broker) struct NativeDialogLease(Arc<NativeDialogGate>);
pub(in crate::extensions::broker) fn acquire_local_dialog_lease()->std::result::Result<NativeDialogLease,&'static str>{
    NativeDialogGate::global().acquire().map_err(|_|"finish the current native Harness dialog first")
}
impl Drop for NativeDialogLease{fn drop(&mut self){self.0.0.store(false,Ordering::Release);}}
struct NativeActionSlot{owner:Uuid,pending:Mutex<Option<PendingAction>>}
impl NativeActionSlot{
    fn new()->Self{Self{owner:new_id(),pending:Mutex::new(None)}}
    fn reserve(&self,binding:&Binding,action:Action,now:Instant)->Result<ActionId>{
        let mut pending=self.pending.lock().map_err(|_|AdapterError::Denied)?;
        if pending.as_ref().is_some_and(|p|p.expires<=now){*pending=None;}
        if pending.is_some(){return Err(AdapterError::State)}
        let id=ActionId{owner:self.owner,nonce:new_id()};
        *pending=Some(PendingAction{id,binding:binding.clone(),action,expires:now+Duration::from_secs(120),accepted:false});Ok(id)
    }
    fn request(self:&Arc<Self>,window:&WebviewWindow,window_generation:Uuid,binding:&Binding,action:Action,text:String)->Result<ActionId>{
        if !verify_adapter_operation_window(window,window_generation,true)||!bounded_text(&text,8192){return Err(AdapterError::Denied)}
        self.request_dialog(window,binding,action,text)
    }
    fn request_local(self:&Arc<Self>,window:&WebviewWindow,window_generation:Uuid,binding:&Binding,action:Action,text:String)->Result<ActionId>{
        if !verify_user_local_operation_window(window,window_generation,true)||!bounded_text(&text,8192){return Err(AdapterError::Denied)}
        self.request_dialog(window,binding,action,text)
    }
    fn request_dialog(self:&Arc<Self>,window:&WebviewWindow,binding:&Binding,action:Action,text:String)->Result<ActionId>{
        let held=NativeDialogGate::global().acquire()?;
        let id=self.reserve(binding,action,Instant::now())?;
        let weak=Arc::downgrade(self);
        window.dialog().message(text).title("Confirm local Harness operation").kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom("Allow once".into(),"Cancel".into())).parent(window)
            .show(move|accepted|{let _held=held;if let Some(slot)=weak.upgrade(){let _=slot.decision(id,accepted,Instant::now());}});
        Ok(id)
    }
    fn decision(&self,id:ActionId,accepted:bool,now:Instant)->Result<()>{
        let mut pending=self.pending.lock().map_err(|_|AdapterError::Denied)?;
        let p=pending.as_mut().filter(|p|p.id==id).ok_or(AdapterError::Stale)?;
        if p.accepted{return Err(AdapterError::Closed)}
        if !accepted||p.expires<=now{*pending=None;return Err(if accepted{AdapterError::Expired}else{AdapterError::Denied})}
        p.accepted=true;Ok(())
    }
    fn consume_state(&self,id:ActionId,binding:&Binding,action:Action,now:Instant)->Result<ActionPermit>{
        let mut pending=self.pending.lock().map_err(|_|AdapterError::Denied)?;
        let p=pending.as_ref().filter(|p|p.id==id).ok_or(AdapterError::Stale)?;
        if &p.binding!=binding||p.action!=action{return Err(AdapterError::Stale)}
        if !p.accepted{return Err(AdapterError::Denied)}
        let p=pending.take().ok_or(AdapterError::Closed)?;
        if p.expires<=now{return Err(AdapterError::Expired)}
        Ok(ActionPermit{binding:p.binding,action:p.action,expires:p.expires,#[cfg(not(test))]_native_decision:NativeActionDecision{_nonce:id.nonce}})
    }
    fn consume(&self,window:&WebviewWindow,window_generation:Uuid,id:ActionId,binding:&Binding,action:Action,now:Instant)->Result<ActionPermit>{
        if !verify_adapter_operation_window(window,window_generation,false){return Err(AdapterError::Stale)}
        self.consume_state(id,binding,action,now)
    }
    fn consume_local(&self,window:&WebviewWindow,window_generation:Uuid,id:ActionId,binding:&Binding,action:Action,now:Instant)->Result<ActionPermit>{
        if !verify_user_local_operation_window(window,window_generation,false){return Err(AdapterError::Stale)}
        self.consume_state(id,binding,action,now)
    }
    fn revoke(&self,id:ActionId){
        if let Ok(mut pending)=self.pending.lock(){if pending.as_ref().is_some_and(|p|p.id==id){*pending=None;}}
    }
    fn close(&self){if let Ok(mut pending)=self.pending.lock(){*pending=None;}}
}

#[derive(Clone,Copy,Debug,PartialEq,Eq,Deserialize)]
#[serde(rename_all="snake_case")]
enum Outcome{Completed,Failed,Cancelled}
/// Typed transport output. No URL, path, shell, provider credential or raw
/// caller message; only an authenticated native driver may send the command.
/// The host adapter maps these into Pi RPC or pinned OpenCode V2 /api routes.
#[derive(PartialEq,Eq)]
#[cfg_attr(test,derive(Debug))]
enum Command{
    PiPrompt{request:Uuid,text:String},
    PiAbort{request:Uuid},
    PiState{request:Uuid},
    OpenCodePrompt{request:Uuid,session:String,message_id:String,text:String},
    OpenCodeInterrupt{request:Uuid,session:String},
    OpenCodeReadback{request:Uuid,session:String,assistant_message_id:Option<String>},
}
#[derive(Debug,Clone,Copy,PartialEq,Eq,Deserialize)]
#[serde(rename_all="snake_case")]
enum PiEnd{Stop,Error,Aborted}
/// Strict *normalized* host-adapter receipt, not the raw Pi/OpenCode protocol
/// or a plugin message API. It is decoded only from the independently
/// authenticated native transport with the exact protocol/version pin.
#[derive(Clone,Copy,Debug,PartialEq,Eq,Deserialize)]
#[serde(rename_all="snake_case")]
enum ToolCategory{Read,Write,Edit,Search,Shell,Other}
impl ToolCategory{
    fn from_name(name:&str)->Self{match name{
        "read"=>Self::Read,"write"=>Self::Write,"edit"|"apply_patch"=>Self::Edit,
        "grep"|"glob"|"find"|"ls"=>Self::Search,"bash"|"shell"=>Self::Shell,_=>Self::Other
    }}
}
#[derive(Clone,Copy,Debug,PartialEq,Eq,Deserialize)]
#[serde(rename_all="snake_case")]
enum ToolStatus{Declared,Running,Progress,Completed,Failed}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct ToolObservation{id:[u8;32],category:ToolCategory,status:ToolStatus}
#[derive(Deserialize)]
#[serde(tag="event",rename_all="snake_case",deny_unknown_fields)]
enum Event{
    PromptAck{request:Uuid},Started{},
    Delta{assistant_message_id:Option<String>,text:String},
    PiAssistantEnd{reason:PiEnd},PiSettled{aborted:bool},
    PiIdle{request:Uuid,is_streaming:bool,is_compacting:bool,pending:u64},
    OpenCodeEnqueued{message_id:String},OpenCodeDelivered{message_id:String},
    OpenCodeTextStart{assistant_message_id:String},
    OpenCodeTextEnd{assistant_message_id:String,assistant_sha256:[u8;32]},
    OpenCodeExecutionEnd{outcome:Outcome},
    OpenCodeReadback{request:Uuid,outcome:Outcome,active:bool,inbox_count:u64,assistant_message_id:Option<String>,assistant_sha256:[u8;32]},
    AbortAck{request:Uuid},QueueUnknownOrNonempty{},
    Tool{id:[u8;32],category:ToolCategory,status:ToolStatus,assistant_message_id:Option<String>},
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope{
    transport:Uuid,provider_session:String,protocol:Protocol,run:Uuid,sequence:u64,
    event:Event,
}
struct Run{
    id:Uuid,prompt:Uuid,prompt_digest:[u8;32],message_id:String,prompt_ack:bool,started:bool,stream:Vec<u8>,
    enqueued:bool,delivered:bool,text_started:bool,text_ended:bool,assistant_message_id:Option<String>,pi_end:Option<PiEnd>,settled:bool,execution:Option<Outcome>,
    readback:Option<Uuid>,verified:Option<Outcome>,abort:Option<(Uuid,bool)>,tools:Vec<ToolObservation>,
}
enum Phase{Ready,Running(Box<Run>),Taken,Retired}
struct Machine{binding:Binding,caps:Capabilities,sequence:u64,phase:Phase}
impl Machine{
    fn bind(binding:Binding,caps:Capabilities)->Result<Self>{
        if !binding.valid()||!caps.subscribe{return Err(AdapterError::Denied)}
        Ok(Self{binding,caps,sequence:0,phase:Phase::Ready})
    }
    fn permit(&self,permit:&ActionPermit,action:Action,now:Instant)->Result<()>{
        if permit.binding!=self.binding||permit.action!=action{return Err(AdapterError::Denied)}
        if permit.expires<=now||permit.expires.saturating_duration_since(now)>Duration::from_secs(120){return Err(AdapterError::Expired)}
        if matches!(&self.phase,Phase::Retired|Phase::Taken){return Err(AdapterError::Closed)}
        Ok(())
    }
    fn begin(&mut self,permit:ActionPermit,text:String,now:Instant)->Result<(Uuid,Command)>{
        let limit=if self.binding.protocol==Protocol::Pi1120{MAX_PI_PROMPT}else{MAX_PROMPT};
        if !self.caps.send||!bounded_text(&text,limit)||(self.binding.protocol==Protocol::Pi1120&&text.trim_start().starts_with('/')){return Err(AdapterError::Denied)}
        self.permit(&permit,Action::Prompt(sha(text.as_bytes())),now)?;
        if !matches!(&self.phase,Phase::Ready){return Err(AdapterError::State)}
        let id=new_id();let prompt=new_id();let message_id=format!("msg_{}",prompt.simple());
        let prompt_digest=sha(text.as_bytes());
        let command=match self.binding.protocol{
            Protocol::Pi1120=>Command::PiPrompt{request:prompt,text},
            Protocol::OpenCode232V2=>Command::OpenCodePrompt{request:prompt,session:self.binding.provider_session.clone(),message_id:message_id.clone(),text}
        };
        // Validate serialized provider request size/shape before mutating phase.
        // E.g. an otherwise permitted short Pi string can exceed the JSONL limit after escaping.
        command.wire_requests()?;
        self.phase=Phase::Running(Box::new(Run{id,prompt,prompt_digest,message_id,prompt_ack:false,started:false,stream:Vec::new(),
            enqueued:false,delivered:false,text_started:false,text_ended:false,assistant_message_id:None,pi_end:None,settled:false,execution:None,readback:None,verified:None,abort:None,tools:Vec::new()}));
        Ok((id,command))
    }
    fn abort(&mut self,permit:ActionPermit,run:Uuid,now:Instant)->Result<Command>{
        if !self.caps.cancel{return Err(AdapterError::Denied)}
        self.permit(&permit,Action::Abort(run),now)?;
        let Phase::Running(r)=&mut self.phase else{return Err(AdapterError::State)};
        if r.id!=run{return Err(AdapterError::Stale)}
        if !r.prompt_ack||!r.started||r.execution.is_some()||r.pi_end.is_some()||r.abort.is_some(){return Err(AdapterError::State)}
        let request=new_id();r.abort=Some((request,false));
        Ok(match self.binding.protocol{
            Protocol::Pi1120=>Command::PiAbort{request},
            Protocol::OpenCode232V2=>Command::OpenCodeInterrupt{request,session:self.binding.provider_session.clone()}
        })
    }
    fn observe(&mut self,frame:Envelope)->Result<()>{
        if matches!(&self.phase,Phase::Retired|Phase::Taken){return Err(AdapterError::Closed)}
        if frame.transport!=self.binding.transport||frame.provider_session!=self.binding.provider_session||
            frame.protocol!=self.binding.protocol{return Err(AdapterError::Stale)}
        let Phase::Running(r)=&mut self.phase else{return Err(AdapterError::State)};
        if frame.run!=r.id{return Err(AdapterError::Stale)}
        // A stale foreign frame does not retire a current successor. A gap,
        // duplicate or invalid event on our authenticated run is terminal
        // uncertainty and irreversibly retires this single-use transaction.
        if frame.sequence>MAX_EVENTS||self.sequence.checked_add(1)!=Some(frame.sequence){self.phase=Phase::Retired;return Err(AdapterError::Protocol)}
        let protocol=self.binding.protocol;
        let valid=match frame.event{
            Event::PromptAck{request} if request==r.prompt&&!r.prompt_ack=>{r.prompt_ack=true;true},
            Event::Started{} if !r.started&&(protocol==Protocol::Pi1120||r.enqueued)=>{r.started=true;true},
            Event::Delta{assistant_message_id,text} if r.started&&r.pi_end.is_none()&&r.execution.is_none()&&!r.text_ended&&
                ((protocol==Protocol::Pi1120&&assistant_message_id.is_none())||
                 (protocol==Protocol::OpenCode232V2&&r.delivered&&r.text_started&&assistant_message_id==r.assistant_message_id))&&
                bounded_text(&text,MAX_DELTA)&&r.stream.len().checked_add(text.len()).is_some_and(|n|n<=MAX_STREAM)=>{
                    r.stream.extend_from_slice(text.as_bytes());true
            },
            Event::AbortAck{request} if r.abort.is_some_and(|(id,ack)|id==request&&!ack)=>{
                r.abort.as_mut().expect("checked").1=true;true
            },
            Event::Tool{id,category,status,assistant_message_id} if r.started&&r.pi_end.is_none()&&r.execution.is_none()&&
                id!=[0;32]&&r.tools.len()<512&&match protocol{
                    Protocol::Pi1120=>assistant_message_id.is_none(),
                    Protocol::OpenCode232V2=>r.delivered&&assistant_message_id.as_ref().is_some_and(|id|valid_message_id(id)&&id!=&r.message_id&&r.assistant_message_id.as_ref().is_none_or(|old|old==id))
                }=>{
                let previous=r.tools.iter().rev().find(|o|o.id==id);
                let valid=match (previous,status){
                    (None,ToolStatus::Declared)=>r.tools.iter().filter(|o|o.status==ToolStatus::Declared).count()<64,
                    (Some(o),ToolStatus::Running)=>o.category==category&&o.status==ToolStatus::Declared,
                    (Some(o),ToolStatus::Progress|ToolStatus::Completed|ToolStatus::Failed)=>
                        o.category==category&&matches!(o.status,ToolStatus::Running|ToolStatus::Progress),
                    _=>false
                };
                if valid{if protocol==Protocol::OpenCode232V2&&r.assistant_message_id.is_none(){r.assistant_message_id=assistant_message_id;}r.tools.push(ToolObservation{id,category,status});}valid
            },
            Event::PiAssistantEnd{reason} if protocol==Protocol::Pi1120&&r.started&&r.pi_end.is_none()=>{r.pi_end=Some(reason);true},
            Event::PiSettled{aborted} if protocol==Protocol::Pi1120&&r.pi_end.is_some()&&!r.settled&&
                aborted==r.abort.is_some()&&aborted==(r.pi_end==Some(PiEnd::Aborted))=>{r.settled=true;true},
            Event::PiIdle{request,is_streaming:false,is_compacting:false,pending:0} if protocol==Protocol::Pi1120&&
                r.readback==Some(request)&&r.verified.is_none()&&r.settled=>{
                r.verified=match (r.pi_end,r.abort){
                    (Some(PiEnd::Stop),None)=>Some(Outcome::Completed),
                    (Some(PiEnd::Error),None)=>Some(Outcome::Failed),
                    (Some(PiEnd::Aborted),Some((_,true)))=>Some(Outcome::Cancelled),
                    _=>None
                };r.verified.is_some()
            },
            Event::OpenCodeEnqueued{message_id} if protocol==Protocol::OpenCode232V2&&message_id==r.message_id&&!r.enqueued=>{
                r.enqueued=true;true
            },
            Event::OpenCodeDelivered{message_id} if protocol==Protocol::OpenCode232V2&&message_id==r.message_id&&r.enqueued&&!r.delivered=>{
                r.delivered=true;true
            },
            Event::OpenCodeTextStart{assistant_message_id} if protocol==Protocol::OpenCode232V2&&r.started&&r.delivered&&!r.text_started&&
                r.execution.is_none()&&valid_message_id(&assistant_message_id)&&assistant_message_id!=r.message_id&&r.assistant_message_id.as_ref().is_none_or(|old|old==&assistant_message_id)=>{
                r.text_started=true;r.assistant_message_id=Some(assistant_message_id);true
            },
            Event::OpenCodeTextEnd{assistant_message_id,assistant_sha256} if protocol==Protocol::OpenCode232V2&&r.started&&r.delivered&&r.text_started&&!r.text_ended&&
                r.execution.is_none()&&!r.stream.is_empty()&&assistant_sha256==sha(&r.stream)&&r.assistant_message_id.as_ref()==Some(&assistant_message_id)=>{
                r.text_ended=true;true
            },
            Event::OpenCodeExecutionEnd{outcome} if protocol==Protocol::OpenCode232V2&&r.started&&r.delivered&&r.execution.is_none()&&
                (outcome==Outcome::Cancelled)==r.abort.is_some()&&(outcome!=Outcome::Completed||r.text_ended)=>{
                r.execution=Some(outcome);true
            },
            Event::OpenCodeReadback{request,outcome,active:false,inbox_count:0,assistant_message_id,assistant_sha256}
                if protocol==Protocol::OpenCode232V2&&r.readback==Some(request)&&r.verified.is_none()&&r.execution==Some(outcome)&&
                    (outcome!=Outcome::Completed||(assistant_message_id==r.assistant_message_id&&assistant_message_id.is_some()&&assistant_sha256==sha(&r.stream)))=>{
                r.verified=Some(outcome);true
            },
            _=>false,
        };
        if !valid{self.phase=Phase::Retired;return Err(AdapterError::Protocol)}
        self.sequence=frame.sequence;Ok(())
    }
    fn readback(&mut self,run:Uuid)->Result<Command>{
        let Phase::Running(r)=&mut self.phase else{return Err(AdapterError::State)};
        if run!=r.id{return Err(AdapterError::Stale)}
        if r.readback.is_some()||!r.started||!r.prompt_ack||r.abort.is_some_and(|(_,ack)|!ack){return Err(AdapterError::State)}
        let ready=match self.binding.protocol{Protocol::Pi1120=>r.settled,Protocol::OpenCode232V2=>r.execution.is_some()};
        if !ready{return Err(AdapterError::State)}
        let request=new_id();r.readback=Some(request);
        Ok(match self.binding.protocol{
            Protocol::Pi1120=>Command::PiState{request},
            Protocol::OpenCode232V2=>Command::OpenCodeReadback{request,session:self.binding.provider_session.clone(),assistant_message_id:if r.execution==Some(Outcome::Completed){r.assistant_message_id.clone()}else{None}}
        })
    }
    fn terminal(&mut self,run:Uuid)->Result<Outcome>{
        let Phase::Running(r)=&self.phase else{return Err(AdapterError::Closed)};
        if run!=r.id{return Err(AdapterError::Stale)}
        if !r.started||!r.prompt_ack||r.abort.is_some_and(|(_,ack)|!ack){return Err(AdapterError::State)}
        let outcome=r.verified.ok_or(AdapterError::State)?;
        self.phase=Phase::Taken;Ok(outcome)
    }
    fn retire(&mut self){self.phase=Phase::Retired;}
}
/// Exact affine external consent and current native state are held together.
/// No external API currently constructs either transport or operation seal.
/// No provider bytes, path or session can be emitted as a capability grant.
struct NativeAdapterTransaction{consent:ExternalConsent,transport:TransportReceipt,machine:Machine,ingress:Option<ProviderIngress>,
    pending_bridge:VecDeque<ApprovedProviderRequest>,dispatched:HashSet<Uuid>,bridge_bound:bool,action_slot:Arc<NativeActionSlot>,file_baseline:Option<(Uuid,ExternalHarnessSnapshot)>}
impl ExternalConsent{
    fn adapter_binding(&self,transport:Uuid,provider_session:String)->Result<(Binding,Capabilities)>{
        let adapter=self.proof.observation.adapter();
        let protocol=Protocol::pinned(self.context.scope.provider,&adapter.provider_version,adapter.protocol_version,&adapter.transport)?;
        let caps=Capabilities::from_signed_requested(&self.context.requested)?;
        let mut h=Context::new(&SHA256);
        h.update(b"GitEverything Native Adapter Transaction V1\0");
        for v in [self.proof.profile_sha,self.proof.binding_sha,self.proof.binary_sha]{h.update(&v);}
        h.update(self.proof.selected.as_bytes());h.update(self.id.slot.as_bytes());h.update(&self.id.sequence.to_be_bytes());h.update(self.id.nonce.as_bytes());
        for v in [self.context.instance,self.context.connection,self.context.account,self.context.session,self.context.window_generation,transport]{h.update(v.as_bytes());}
        let ctx=&self.context.scope.context;
        for s in [ctx.repository(),ctx.worktree().ok_or(AdapterError::Denied)?,ctx.base(),ctx.head(),self.context.scope.package.digest(),
            adapter.id.as_str(),protocol.version(),provider_session.as_str()]{
            h.update(&(s.len() as u64).to_be_bytes());h.update(s.as_bytes());
        }
        h.update(&ctx.generation().to_be_bytes());
        h.update(&self.proof.provider_epoch.to_be_bytes());h.update(&self.proof.package_epoch.to_be_bytes());
        if protocol==Protocol::OpenCode232V2{h.update(OPENCODE_SOURCE.as_bytes());}
        let binding=Binding{consent:h.finish().as_ref().try_into().expect("SHA256"),transport,provider_session,protocol};
        if !binding.valid(){return Err(AdapterError::Denied)} Ok((binding,caps))
    }
    fn revalidate_for_adapter(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,now:Instant,wall:SystemTime)->Result<()>{
        self.with_current_adapter(current,store,query,artifacts,now,wall,||())
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn with_current_adapter<T>(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,now:Instant,wall:SystemTime,action:impl FnOnce()->T)->Result<T>{
        if &self.context!=current{return Err(AdapterError::Stale)}
        let catalog=TrustedCatalog::current_for(self.context.scope.provider,self.proof.observation.app_release()).map_err(|_|AdapterError::Denied)?;
        store.with_current_harness_descriptor(query,|observation|Ok((||{
            check(&mut self._lease,&self.context,&self.proof,now,wall).map_err(|_|AdapterError::Denied)?;
            let fresh=catalog.verify(self._lease.selected.id,&self.context.scope,self._lease.selected.sha,observation,artifacts,wall)
                .map_err(|_|AdapterError::Denied)?;
            if !self.proof.revalidates(&fresh){return Err(AdapterError::Stale)}
            let current_wall=SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|_|AdapterError::Expired)?.as_secs();
            if Instant::now()>=self._lease.expires||current_wall<self.proof.valid_from||current_wall>=self.proof.valid_until{return Err(AdapterError::Expired)}
            Ok(action())
        })())).map_err(|_|AdapterError::Denied)?
    }
    /// Same order as native quarantine mutation: owner/window lock FIRST,
    /// then the existing exact descriptor/epoch Store locks. The callback
    /// only claims a bounded in-memory request/projection; it cannot perform
    /// provider I/O, native dialogs or await. The existing signed/held-file
    /// verification is bounded and performed under the Store fence. Release
    /// all locks before actual transport I/O. This claim is the dispatch
    /// linearization point, not a promise that the provider completes.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn claim_current<T>(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,expires:Instant,action:impl FnOnce()->T)->Result<T>{
        let expected=self.context.window_generation;
        with_adapter_operation_window(window,expected,||{
            let now=Instant::now();if expires<=now{return Err(AdapterError::Expired)}
            self.with_current_adapter(current,store,query,artifacts,now,SystemTime::now(),||{
                if expires<=Instant::now(){return Err(AdapterError::Expired)}
                Ok(action())
            })?
        }).ok_or(AdapterError::Stale)?
    }

}
/// An affine native decision for a previously observed owner-bound session.
struct ResumeIntent{candidate:Candidate,source_transport:Uuid,expires:Instant}
impl NativeAdapterTransaction{
    fn bind(mut consent:ExternalConsent,transport:TransportReceipt,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Self>{
        consent.revalidate_for_adapter(current,store,query,artifacts,Instant::now(),SystemTime::now())?;
        let (binding,caps)=consent.adapter_binding(transport.binding.transport,transport.binding.provider_session.clone())?;
        let initial=match (&transport.initial,binding.protocol){
            (InitialState::PiIdleEmpty{message_count},Protocol::Pi1120)=>*message_count<=1_000_000,
            (InitialState::OpenCodeSubscribedIdleEmpty{directory,project},Protocol::OpenCode232V2)=>{
                consent._lease.selected.checkout.checkout.path().to_str()==Some(directory.as_str())&&bounded_text(directory,4096)&&
                    bounded_text(project,128)&&project.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'-'))
            },
            _=>false
        };
        if binding!=transport.binding||!transport.proof.matches_binding(binding.consent,binding.transport)||!initial||transport.expires<=Instant::now(){return Err(AdapterError::Denied)}
        Ok(Self{consent,transport,machine:Machine::bind(binding,caps)?,ingress:None,pending_bridge:VecDeque::new(),dispatched:HashSet::new(),bridge_bound:false,action_slot:Arc::new(NativeActionSlot::new()),file_baseline:None})
    }
    fn revalidate(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        if self.transport.expires<=Instant::now(){self.action_slot.close();self.machine.retire();return Err(AdapterError::Expired)}
        if let Err(error)=self.consent.revalidate_for_adapter(current,store,query,artifacts,Instant::now(),SystemTime::now()){
            self.action_slot.close();self.machine.retire();return Err(error)
        } Ok(())
    }
    /// Only verified successful native run metadata from pinned persisted
    /// assistant messages; no renderer data, cost estimation or cumulative
    /// streaming counter summation. Absent/invalid metadata remains None.
    fn session_owner(&self)->Result<OwnerKey>{
        let c=&self.consent.context;
        let mut h=Context::new(&SHA256);h.update(b"GE/harness-owner/v1\0");
        for id in [c.instance,c.connection,c.account,c.window_generation]{h.update(id.as_bytes());}
        let ctx=&c.scope.context;
        let root=self.consent._lease.selected.checkout.checkout.path().to_str().ok_or(AdapterError::Denied)?;
        for value in [ctx.repository(),ctx.worktree().ok_or(AdapterError::Denied)?,ctx.base(),ctx.head(),c.scope.package.digest(),self.machine.binding.protocol.version(),root]{
            h.update(&(value.len() as u64).to_be_bytes());h.update(value.as_bytes());
        }
        h.update(&ctx.generation().to_be_bytes());
        let project=match &self.transport.initial{InitialState::PiIdleEmpty{..}=>None,
            InitialState::OpenCodeSubscribedIdleEmpty{directory,project}=>{if directory!=root{return Err(AdapterError::Stale)}Some(project.clone())}};
        OwnerKey::new(h.finish().as_ref().try_into().expect("SHA256"),self.machine.binding.protocol,root.into(),project)
    }
    fn new_owned_session_index(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<OwnedSessions>{
        self.revalidate(current,store,query,artifacts)?;
        Ok(OwnedSessions::new(self.session_owner()?))
    }
    fn register_successful_session(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,run:Uuid,index:&mut OwnedSessions)->Result<()>{
        self.revalidate(current,store,query,artifacts)?;
        let Phase::Running(r)=&self.machine.phase else{return Err(AdapterError::Closed)};
        if r.id!=run||r.verified!=Some(Outcome::Completed)||!self.ingress.as_ref().is_some_and(ProviderIngress::quiescent){return Err(AdapterError::Denied)}
        index.register(&self.session_owner()?,&self.machine.binding,run)
    }
    /// Only an already native-approved previous session is a candidate.
    /// Source transaction must have consumed terminal before a new approval.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn request_resume_confirmation(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,index:&OwnedSessions,session:&str)->Result<ActionId>{
        self.revalidate(current,store,query,artifacts)?;
        if !matches!(&self.machine.phase,Phase::Taken){return Err(AdapterError::Denied)}
        let candidate=index.candidate(&self.session_owner()?,session)?;
        let display=format!("Resume this previously verified local Harness session?\n\nAccount: {}\nCheckout: {}\nSession: {}",self.consent.context.account_display,self.consent.context.checkout_display,candidate.session());
        self.action_slot.request(window,self.consent.context.window_generation,&self.machine.binding,Action::Resume(candidate.approval_digest()),display)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn confirm_resume(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,index:&OwnedSessions,session:&str,id:ActionId)->Result<ResumeIntent>{
        self.revalidate(current,store,query,artifacts)?;
        if !matches!(&self.machine.phase,Phase::Taken){return Err(AdapterError::Denied)}
        let candidate=index.candidate(&self.session_owner()?,session)?;
        let permit=self.action_slot.consume(window,self.consent.context.window_generation,id,&self.machine.binding,Action::Resume(candidate.approval_digest()),Instant::now())?;
        Ok(ResumeIntent{candidate,source_transport:self.machine.binding.transport,expires:permit.expires})
    }
    /// A new separately authorized native transaction must first establish
    /// its own signed account/checkout/exclusive idle transport. This consumes
    /// the old decision but grants no provider command, switch or session path.
    fn accept_resume_target(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,intent:ResumeIntent)->Result<()>{
        self.revalidate(current,store,query,artifacts)?;
        if intent.expires<=Instant::now()||!matches!(&self.machine.phase,Phase::Ready)||self.machine.binding.transport==intent.source_transport||
            !intent.candidate.accepts_fresh_binding(&self.session_owner()?,&self.machine.binding){return Err(AdapterError::Denied)}
        Ok(())
    }
    fn completed_model_usage(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,run:Uuid)->Result<Vec<AssistantMetadata>>{
        self.revalidate(current,store,query,artifacts)?;
        self.ingress.as_ref().ok_or(AdapterError::State)?.completed_metadata(&self.machine,run)
    }
    fn tool_activity(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,run:Uuid)->Result<Vec<ToolObservation>>{
        self.revalidate(current,store,query,artifacts)?;
        let Phase::Running(r)=&self.machine.phase else{return Err(AdapterError::Closed)};
        if r.id!=run{return Err(AdapterError::Stale)}
        Ok(r.tools.clone())
    }
    async fn checkout_changes_during_run(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,run:Uuid)->Result<Option<Vec<String>>>{
        self.revalidate(current,store,query,artifacts)?;
        let Phase::Running(r)=&self.machine.phase else{return Err(AdapterError::Closed)};
        if r.id!=run{return Err(AdapterError::Stale)}
        if !r.tools.iter().any(|o|matches!(o.category,ToolCategory::Write|ToolCategory::Edit|ToolCategory::Shell)&&
            matches!(o.status,ToolStatus::Running|ToolStatus::Progress|ToolStatus::Completed|ToolStatus::Failed)){return Ok(None)}
        let Some((id,_))=self.file_baseline.as_ref()else{return Ok(None)};
        if *id!=run{return Err(AdapterError::Stale)}
        let root=self.consent._lease.selected.checkout.checkout.path().to_path_buf();
        let after=capture_external_harness_snapshot(&root).await;
        self.revalidate(current,store,query,artifacts)?;
        let Some((id,before))=self.file_baseline.as_ref()else{return Ok(None)};
        if *id!=run{return Err(AdapterError::Stale)}
        Ok(after.and_then(|snapshot|snapshot.changed_since(before)))
    }
    fn request_prompt_confirmation(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,text:&str)->Result<ActionId>{
        self.revalidate(current,store,query,artifacts)?;
        // Display the exact entire approved text, never a truncated preview
        // or a hidden long operation. The native prompt cap is conservative.
        if !self.machine.caps.send||!matches!(&self.machine.phase,Phase::Ready)||!display_safe_prompt(text){return Err(AdapterError::Denied)}
        if self.machine.binding.protocol==Protocol::Pi1120{pi_rpc(new_id(),"prompt",Some(text))?;}
        let protocol=self.machine.binding.protocol.version();
        let display=format!("Send this exact prompt once to the selected local Harness?\n\nProvider version: {protocol}\nAccount: {}\nCheckout: {}\n\n{text}",
            self.consent.context.account_display,self.consent.context.checkout_display);
        self.action_slot.request(window,self.consent.context.window_generation,&self.machine.binding,Action::Prompt(sha(text.as_bytes())),display)
    }
    fn request_abort_confirmation(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,run:Uuid)->Result<ActionId>{
        self.revalidate(current,store,query,artifacts)?;
        let Phase::Running(r)=&self.machine.phase else{return Err(AdapterError::State)};
        if !self.machine.caps.cancel||r.id!=run||!r.prompt_ack||!r.started||r.abort.is_some()||r.execution.is_some()||r.pi_end.is_some(){return Err(AdapterError::Denied)}
        let display=format!("Interrupt this exact active Harness run once?\n\nProvider version: {}\nAccount: {}\nCheckout: {}\nRun: {}",
            self.machine.binding.protocol.version(),self.consent.context.account_display,self.consent.context.checkout_display,run);
        self.action_slot.request(window,self.consent.context.window_generation,&self.machine.binding,Action::Abort(run),display)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn begin_confirmed(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,id:ActionId,text:String)->Result<(Uuid,Command)>{
        self.revalidate(current,store,query,artifacts)?;
        let permit=self.action_slot.consume(window,self.consent.context.window_generation,id,&self.machine.binding,Action::Prompt(sha(text.as_bytes())),Instant::now())?;
        self.begin(current,store,query,artifacts,permit,text)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn abort_confirmed(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,id:ActionId,run:Uuid)->Result<Command>{
        self.revalidate(current,store,query,artifacts)?;
        let permit=self.action_slot.consume(window,self.consent.context.window_generation,id,&self.machine.binding,Action::Abort(run),Instant::now())?;
        self.abort(current,store,query,artifacts,permit,run)
    }
    fn begin(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,permit:ActionPermit,text:String)->Result<(Uuid,Command)>{
        self.revalidate(current,store,query,artifacts)?;
        let (run,command)=self.machine.begin(permit,text,Instant::now())?;
        match ProviderIngress::new(self.machine.binding.clone(),&self.transport.initial,run,&command){
            Ok(ingress)=>{self.ingress=Some(ingress);Ok((run,command))},
            Err(error)=>{self.machine.retire();Err(error)}
        }
    }
    fn abort(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,permit:ActionPermit,run:Uuid)->Result<Command>{
        self.revalidate(current,store,query,artifacts)?;
        let command=self.machine.abort(permit,run,Instant::now())?;
        self.register_ingress_command(&command)?;Ok(command)
    }
    fn register_ingress_command(&mut self,command:&Command)->Result<()>{
        let result=self.ingress.as_mut().ok_or(AdapterError::State).and_then(|ingress|ingress.register(command));
        if result.is_err(){self.machine.retire();}result
    }
    /// Actual bounded provider stream receive. There is no normalized
    /// renderer/peer JSON path: the host decodes Pi raw JSONL or OpenCode
    /// SSE bytes inside this exact transport-owned transaction.
    fn accept_provider_stream(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,
        raw:&[u8])->Result<()>{
        if self.transport.binding!=self.machine.binding{return Err(AdapterError::Stale)}
        self.revalidate(current,store,query,artifacts)?;
        let result=self.ingress.as_mut().ok_or(AdapterError::State).and_then(|ingress|ingress.push(&mut self.machine,raw));
        if result.is_err(){self.machine.retire();}result
    }
    /// The native HTTP owner correlates these fixed request kinds to the
    /// exact selected authenticated provider connection, not a caller URL.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn accept_provider_reply(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,
        kind:ReplyKind,request:Uuid,status:u16,raw:&[u8])->Result<()>{
        if self.transport.binding!=self.machine.binding{return Err(AdapterError::Stale)}
        self.revalidate(current,store,query,artifacts)?;
        let result=self.ingress.as_mut().ok_or(AdapterError::State).and_then(|ingress|ingress.reply(&mut self.machine,kind,request,status,raw));
        if result.is_err(){self.machine.retire();}result
    }
    fn readback(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,run:Uuid)->Result<Command>{
        self.revalidate(current,store,query,artifacts)?;
        let command=self.machine.readback(run)?;self.register_ingress_command(&command)?;Ok(command)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn attach_authenticated<T:Read+Write>(window:&WebviewWindow,mut consent:ExternalConsent,bridge:&mut AdapterPacketReceiver<T>,transport:Uuid,provider_session:String,
        expires:Instant,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Self>{
        let now=Instant::now();consent.revalidate_for_adapter(current,store,query,artifacts,now,SystemTime::now())?;
        if expires<=now||expires.saturating_duration_since(now)>Duration::from_secs(600){return Err(AdapterError::Expired)}
        let (binding,_)=consent.adapter_binding(transport,provider_session)?;
        let proof=bridge.issue_receipt().map_err(|_|AdapterError::Denied)?;
        if !proof.matches_binding(binding.consent,binding.transport){return Err(AdapterError::Denied)}
        let initial=Self::bootstrap_authenticated(window,&mut consent,&binding,&proof,bridge,expires,current,store,query,artifacts)?;
        Self::bind(consent,TransportReceipt{binding,initial,expires,proof},current,store,query,artifacts)
    }
    /// The initial state is actual correlated provider readback on this
    /// authenticated native transport, never a caller-supplied idle flag.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn bootstrap_authenticated<T:Read+Write>(window:&WebviewWindow,consent:&mut ExternalConsent,binding:&Binding,proof:&AdapterTransportProof,
        bridge:&mut AdapterPacketReceiver<T>,expires:Instant,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<InitialState>{
        let directory=consent._lease.selected.checkout.checkout.path().to_str().ok_or(AdapterError::Denied)?.to_owned();
        let expected_window=consent.context.window_generation;
        let check=|consent:&mut ExternalConsent|{
            if !verify_adapter_operation_window(window,expected_window,false){return Err(AdapterError::Stale)}
            if expires<=Instant::now(){return Err(AdapterError::Expired)}
            consent.revalidate_for_adapter(current,store,query,artifacts,Instant::now(),SystemTime::now())
        };
        check(consent)?;if !bridge.matches_proof(proof){return Err(AdapterError::Denied)}
        let bootstrap_run=new_id();bridge.bind_bootstrap(bootstrap_run).map_err(|_|AdapterError::Denied)?;
        let mut verifier=BootstrapVerifier::new(binding.protocol,binding.provider_session.clone(),directory)?;
        let send=|consent:&mut ExternalConsent,bridge:&mut AdapterPacketReceiver<T>,request:Uuid,kind:OutboundKind,method:Option<&'static str>,path:Option<String>,body:Vec<u8>|{
            let approved=consent.claim_current(window,current,store,query,artifacts,expires,||ApprovedProviderRequest(OutboundParts{consent:binding.consent,transport:binding.transport,run:bootstrap_run,request,kind,method,path,body}))?;
            bridge.send_approved(approved).map_err(|_|AdapterError::Closed)
        };
        const MAX_BOOTSTRAP_PACKETS:usize=64;
        match binding.protocol{
            Protocol::Pi1120=>{
                let request=new_id();let WireRequest::PiJsonLine(body)=pi_rpc(request,"get_state",None)? else{return Err(AdapterError::Protocol)};
                check(consent)?;send(consent,bridge,request,OutboundKind::PiState,None,None,body)?;
                for _ in 0..MAX_BOOTSTRAP_PACKETS{
                    check(consent)?;match bridge.receive().map_err(|_|AdapterError::Closed)?{
                        Some(AdapterPacket::Stream(raw))=>verifier.stream(&raw,Some(request))?,
                        _=>return Err(AdapterError::Protocol)
                    }
                    if verifier.complete(){break}
                }
            },
            Protocol::OpenCode232V2=>{
                // All text, inbox, execution and tool events are subscribed.
                // Unsupported tool events cannot be hidden from terminal evidence.
                const SSE_PATH:&str="/api/event?types=session.inbox.enqueued&types=session.inbox.delivered&types=session.execution.started&types=session.execution.succeeded&types=session.execution.failed&types=session.execution.interrupted&types=session.text.started&types=session.text.ended&types=session.tool.input.started&types=session.tool.called&types=session.tool.success&types=session.tool.failed&types=session.text.delta";
                check(consent)?;send(consent,bridge,new_id(),OutboundKind::OpenCodeSubscribe,Some("GET"),Some(SSE_PATH.into()),Vec::new())?;
                for _ in 0..MAX_BOOTSTRAP_PACKETS{
                    check(consent)?;match bridge.receive().map_err(|_|AdapterError::Closed)?{
                        Some(AdapterPacket::Stream(raw))=>verifier.stream(&raw,None)?,
                        _=>return Err(AdapterError::Protocol)
                    }
                    if verifier.connected(){break}
                }
                if !verifier.connected(){return Err(AdapterError::Protocol)}
                for (kind,expected,reply,path) in [
                    (OutboundKind::OpenCodeSession,AdapterPacketReplyKind::Session,ReplyKind::Session,oc_path(&binding.provider_session,"")?),
                    (OutboundKind::OpenCodeActive,AdapterPacketReplyKind::Active,ReplyKind::Active,"/api/session/active".into()),
                    (OutboundKind::OpenCodeInbox,AdapterPacketReplyKind::Inbox,ReplyKind::Inbox,oc_path(&binding.provider_session,"/inbox")?),
                ]{
                    let request=new_id();check(consent)?;send(consent,bridge,request,kind,Some("GET"),Some(path),Vec::new())?;
                    let mut received=false;
                    for _ in 0..MAX_BOOTSTRAP_PACKETS{
                        check(consent)?;match bridge.receive().map_err(|_|AdapterError::Closed)?{
                            Some(AdapterPacket::Reply{request:actual,kind,status,bytes})=>{
                                if actual!=request||kind!=expected{return Err(AdapterError::Protocol)}
                                verifier.reply(reply,status,&bytes)?;received=true;break
                            },
                            Some(AdapterPacket::Stream(raw))=>verifier.stream(&raw,None)?,
                            None=>{},
                            Some(AdapterPacket::End)=>return Err(AdapterError::Closed)
                        }
                    }
                    if !received{return Err(AdapterError::Protocol)}
                }
            },
        }
        check(consent)?;let initial=verifier.finish()?;
        bridge.finish_bootstrap(bootstrap_run).map_err(|_|AdapterError::Denied)?;Ok(initial)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    async fn dispatch_authenticated<T:Read+Write>(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,
        bridge:&mut AdapterPacketReceiver<T>,run:Uuid,command:Command)->Result<()>{
        self.revalidate(current,store,query,artifacts)?;
        if !bridge.matches_proof(&self.transport.proof){return Err(AdapterError::Stale)}
        let Phase::Running(r)=&self.machine.phase else{return Err(AdapterError::State)};
        if r.id!=run||!self.pending_bridge.is_empty(){return Err(AdapterError::Stale)}
        let (request,kinds)=match &command{
            Command::PiPrompt{request,text} if self.machine.binding.protocol==Protocol::Pi1120&&*request==r.prompt&&sha(text.as_bytes())==r.prompt_digest=> (*request,vec![OutboundKind::PiPrompt]),
            Command::PiAbort{request} if self.machine.binding.protocol==Protocol::Pi1120&&r.abort.is_some_and(|(id,_)|id==*request)=> (*request,vec![OutboundKind::PiAbort]),
            Command::PiState{request} if self.machine.binding.protocol==Protocol::Pi1120&&r.readback==Some(*request)=> (*request,vec![OutboundKind::PiState]),
            Command::OpenCodePrompt{request,session,message_id,text} if self.machine.binding.protocol==Protocol::OpenCode232V2&&*request==r.prompt&&session==&self.machine.binding.provider_session&&
                message_id==&r.message_id&&sha(text.as_bytes())==r.prompt_digest=> (*request,vec![OutboundKind::OpenCodePrompt]),
            Command::OpenCodeInterrupt{request,session} if self.machine.binding.protocol==Protocol::OpenCode232V2&&r.abort.is_some_and(|(id,_)|id==*request)&&session==&self.machine.binding.provider_session=>
                (*request,vec![OutboundKind::OpenCodeAbort]),
            Command::OpenCodeReadback{request,session,assistant_message_id} if self.machine.binding.protocol==Protocol::OpenCode232V2&&r.readback==Some(*request)&&session==&self.machine.binding.provider_session&&
                (if r.execution==Some(Outcome::Completed){assistant_message_id==&r.assistant_message_id&&assistant_message_id.is_some()}else{assistant_message_id.is_none()})=>{
                let mut kinds=vec![OutboundKind::OpenCodeSession];if assistant_message_id.is_some(){kinds.push(OutboundKind::OpenCodeAssistant)}
                kinds.extend([OutboundKind::OpenCodeActive,OutboundKind::OpenCodeInbox]);(*request,kinds)
            },
            _=>return Err(AdapterError::Denied)
        };
        if self.dispatched.contains(&request)||self.dispatched.len()>=3{return Err(AdapterError::Denied)}
        if !self.bridge_bound{
            if request!=r.prompt{return Err(AdapterError::State)}
            let root=self.consent._lease.selected.checkout.checkout.path().to_path_buf();
            self.file_baseline=capture_external_harness_snapshot(&root).await.map(|snapshot|(run,snapshot));
            self.revalidate(current,store,query,artifacts)?;
            bridge.bind_run(run).map_err(|_|AdapterError::Denied)?;self.bridge_bound=true;
        }
        if !bridge.matches_binding(self.machine.binding.consent,self.machine.binding.transport,run){return Err(AdapterError::Stale)}
        let requests=command.wire_requests()?;
        if requests.len()!=kinds.len(){self.machine.retire();return Err(AdapterError::Protocol)}
        for (wire,kind) in requests.into_iter().zip(kinds){
            let (method,path,body)=match wire{
                WireRequest::PiJsonLine(raw)=>(None,None,raw),
                WireRequest::OpenCodeHttp{method,path,body}=>{
                    let raw=body.as_ref().map(serde_json::to_vec).transpose().map_err(|_|AdapterError::Protocol)?.unwrap_or_default();
                    (Some(method),Some(path),raw)
                }
            };
            self.pending_bridge.push_back(ApprovedProviderRequest(OutboundParts{consent:self.machine.binding.consent,transport:self.machine.binding.transport,
                run,request,kind,method,path,body}));
        }
        self.dispatched.insert(request);self.send_next(window,current,store,query,artifacts,bridge)
    }
    fn send_next<T:Read+Write>(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,bridge:&mut AdapterPacketReceiver<T>)->Result<()>{
        let pending=&mut self.pending_bridge;
        let Some(request)=self.consent.claim_current(window,current,store,query,artifacts,self.transport.expires,||pending.pop_front())? else{return Ok(())};
        if bridge.send_approved(request).is_err(){self.pending_bridge.clear();self.machine.retire();return Err(AdapterError::Closed)} Ok(())
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn receive_authenticated<T:Read+Write>(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,
        bridge:&mut AdapterPacketReceiver<T>,run:Uuid)->Result<()>{
        self.revalidate(current,store,query,artifacts)?;
        if matches!(&self.machine.phase,Phase::Taken|Phase::Retired){return Err(AdapterError::Closed)}
        if !bridge.matches_proof(&self.transport.proof)||!bridge.matches_binding(self.machine.binding.consent,self.machine.binding.transport,run){return Err(AdapterError::Stale)}
        match bridge.receive(){
            Ok(Some(AdapterPacket::Stream(raw)))=>self.accept_provider_stream(current,store,query,artifacts,&raw),
            Ok(Some(AdapterPacket::Reply{request,kind,status,bytes}))=>{
                let kind=match kind{
                    AdapterPacketReplyKind::Prompt=>ReplyKind::Prompt,AdapterPacketReplyKind::Abort=>ReplyKind::Abort,
                    AdapterPacketReplyKind::Session=>ReplyKind::Session,AdapterPacketReplyKind::Assistant=>ReplyKind::Assistant,
                    AdapterPacketReplyKind::Active=>ReplyKind::Active,AdapterPacketReplyKind::Inbox=>ReplyKind::Inbox,
                };
                self.accept_provider_reply(current,store,query,artifacts,kind,request,status,&bytes)?;
                // Readback legs are sent only after the previous actual reply
                // was parsed and the current signed/native authority checked.
                self.revalidate(current,store,query,artifacts)?;self.send_next(window,current,store,query,artifacts,bridge)
            },
            Ok(None)=>Ok(()), // authenticated partial HTTP reply, never terminal
            Ok(Some(AdapterPacket::End))|Err(_)=>{self.disconnect();Err(AdapterError::Closed)}
        }
    }
    fn publish_terminal(&mut self,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,run:Uuid)->Result<Outcome>{
        self.revalidate(current,store,query,artifacts)?;
        if !self.bridge_bound||!self.pending_bridge.is_empty()||!self.ingress.as_ref().is_some_and(ProviderIngress::quiescent){self.machine.retire();return Err(AdapterError::Protocol)}
        self.machine.terminal(run)
    }
    fn disconnect(&mut self){self.file_baseline=None;self.action_slot.close();self.pending_bridge.clear();if let Some(ingress)=self.ingress.as_mut(){let _=ingress.finish();}self.machine.retire();} // never abort, retry, clear or reopen automatically
}



#[derive(Clone,Copy,PartialEq,Eq)]
pub(in crate::extensions::broker) enum OutboundKind{
    PiPrompt,PiAbort,PiState,OpenCodeSubscribe,OpenCodePrompt,OpenCodeAbort,OpenCodeSession,OpenCodeAssistant,OpenCodeActive,OpenCodeInbox
}
pub(in crate::extensions::broker) struct OutboundParts{
    pub consent:[u8;32],pub transport:Uuid,pub run:Uuid,pub request:Uuid,pub kind:OutboundKind,
    pub method:Option<&'static str>,pub path:Option<String>,pub body:Vec<u8>,
}
/// Opaque native-only command. Only the verified transaction constructs it;
/// the HMAC packet transport consumes it without exposing a request mint.
pub(in crate::extensions::broker) struct ApprovedProviderRequest(OutboundParts);
impl ApprovedProviderRequest{
    pub(in crate::extensions::broker) fn into_parts(self)->OutboundParts{self.0}
    #[cfg(test)]
    pub(in crate::extensions::broker) fn synthetic_packet_test(consent:[u8;32],transport:Uuid,run:Uuid,request:Uuid)->Self{
        Self(OutboundParts{consent,transport,run,request,kind:OutboundKind::OpenCodePrompt,method:Some("POST"),
            path:Some("/api/session/ses_fixture/prompt".into()),body:b"synthetic packet body".to_vec()})
    }
}

#[derive(PartialEq)]
#[cfg_attr(test,derive(Debug))]
enum WireRequest{
    PiJsonLine(Vec<u8>),
    OpenCodeHttp{method:&'static str,path:String,body:Option<serde_json::Value>},
}
fn pi_rpc(request:Uuid,kind:&str,message:Option<&str>)->Result<WireRequest>{
    let record=match (kind,message){
        ("prompt",Some(text)) if bounded_text(text,MAX_PI_PROMPT)&&!text.trim_start().starts_with('/')=>
            serde_json::json!({"id":request.to_string(),"type":"prompt","message":text}),
        ("abort",None)|("get_state",None)=>serde_json::json!({"id":request.to_string(),"type":kind}),
        _=>return Err(AdapterError::Unsupported),
    };
    let mut wire=serde_json::to_vec(&record).map_err(|_|AdapterError::Protocol)?;
    if wire.len().checked_add(1).is_none_or(|n|n>MAX_FRAME){return Err(AdapterError::Limit)}
    wire.push(b'\n');Ok(WireRequest::PiJsonLine(wire))
}
fn oc_path(session:&str,suffix:&str)->Result<String>{
    if !safe_session(session,Protocol::OpenCode232V2){return Err(AdapterError::Denied)}
    Ok(format!("/api/session/{session}{suffix}"))
}
impl Command{
    /// Actual provider command projection. No URL/host, credential, shell,
    /// arbitrary query or caller-provided method. Readback is a bounded
    /// fixed sequence; the verified driver must reconcile all replies.
    fn wire_requests(&self)->Result<Vec<WireRequest>>{
        let result=match self{
            Self::PiPrompt{request,text}=>vec![pi_rpc(*request,"prompt",Some(text))?],
            Self::PiAbort{request}=>vec![pi_rpc(*request,"abort",None)?],
            Self::PiState{request}=>vec![pi_rpc(*request,"get_state",None)?],
            Self::OpenCodePrompt{session,message_id,text,..}=>{
                if !valid_message_id(message_id)||!bounded_text(text,MAX_PROMPT){return Err(AdapterError::Denied)}
                vec![WireRequest::OpenCodeHttp{method:"POST",path:oc_path(session,"/prompt")?,
                    body:Some(serde_json::json!({"id":message_id,"text":text,"delivery":"steer","resume":true}))}]
            },
            Self::OpenCodeInterrupt{session,..}=>vec![WireRequest::OpenCodeHttp{method:"POST",path:oc_path(session,"/interrupt?resume=false")?,body:None}],
            Self::OpenCodeReadback{session,assistant_message_id,..}=>{
                let mut rows=vec![WireRequest::OpenCodeHttp{method:"GET",path:oc_path(session,"")?,body:None}];
                if let Some(message)=assistant_message_id{
                    if !valid_message_id(message){return Err(AdapterError::Denied)}
                    rows.push(WireRequest::OpenCodeHttp{method:"GET",path:oc_path(session,&format!("/message/{message}"))?,body:None});
                }
                rows.push(WireRequest::OpenCodeHttp{method:"GET",path:"/api/session/active".into(),body:None});
                rows.push(WireRequest::OpenCodeHttp{method:"GET",path:oc_path(session,"/inbox")?,body:None});rows
            }
        };
        for wire in &result{
            if let WireRequest::OpenCodeHttp{body:Some(body),..}=wire{
                if serde_json::to_vec(body).map_err(|_|AdapterError::Protocol)?.len()>64*1024{return Err(AdapterError::Limit)}
            }
        }
        Ok(result)
    }
}


#[cfg(test)]
impl ExternalConsent{
    /// Integration test seam consumes no production authority, returns only
    /// categorical proof of version/identity binding, and confirms the actual
    /// production catalog gate remains closed on synthetic signatures.
    pub(in crate::extensions::broker::harness_selection) fn test_adapter_metadata_join(&mut self,current:&NativeContext,store:&Store,
        query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,now:Instant,wall:SystemTime)->bool{
        let (protocol,session)=match self.context.scope.provider{
            Provider::Pi=>(Protocol::Pi1120,new_id().to_string()),
            Provider::OpenCode=>(Protocol::OpenCode232V2,"ses_synthetic_exact_profile".into()),
            _=>return false,
        };
        let transport=new_id();
        let Ok((bound,caps))=self.adapter_binding(transport,session.clone()) else{return false};
        let Ok((again,_))=self.adapter_binding(transport,session.clone()) else{return false};
        let Ok((other,_))=self.adapter_binding(new_id(),session) else{return false};
        bound.protocol==protocol&&caps==(Capabilities{subscribe:true,send:true,cancel:true})&&bound==again&&bound!=other&&
            self.revalidate_for_adapter(current,store,query,artifacts,now,wall)==Err(AdapterError::Denied)
    }
}

#[cfg(test)]
mod tests{
    #[test]
    fn native_external_physical_dialog_lease_survives_logical_close_expiry_and_old_callback(){
        let gate=Arc::new(NativeDialogGate::default());
        let first=gate.acquire().unwrap();
        let now=Instant::now();let binding=Binding{consent:[1;32],transport:new_id(),provider_session:new_id().to_string(),protocol:Protocol::Pi1120};
        let slot=NativeActionSlot::new();let action=Action::Prompt(sha(b"exact"));
        let old=slot.reserve(&binding,action,now).unwrap();
        slot.close();assert!(gate.acquire().is_err());
        assert_eq!(slot.decision(old,true,now),Err(AdapterError::Stale));
        drop(first);let next_lease=gate.acquire().unwrap();
        let next=slot.reserve(&binding,action,now).unwrap();
        assert_eq!(slot.decision(next,true,now+Duration::from_secs(121)),Err(AdapterError::Expired));
        assert!(gate.acquire().is_err());
        drop(next_lease);let final_lease=gate.acquire().unwrap();
        let latest=slot.reserve(&binding,action,now).unwrap();
        assert_eq!(slot.decision(next,false,now),Err(AdapterError::Stale));
        assert!(gate.acquire().is_err());
        assert_eq!(slot.decision(latest,false,now),Err(AdapterError::Denied));
        drop(final_lease);assert!(gate.acquire().is_ok());
    }
    #[test]
    fn native_external_prompt_rejects_invisible_format_and_bidi(){
        assert!(display_safe_prompt("ordinary 目录\nline\tend"));
        for bad in ["hidden\u{200b}text","hidden\u{202e}text","hidden\u{0600}text","hidden\u{feff}text","hidden\rtext"]{assert!(!display_safe_prompt(bad));}
    }

    use super::*;
    fn fixture(protocol:Protocol)->(Binding,Machine,Instant){
        let b=Binding{consent:[7;32],transport:new_id(),provider_session:match protocol{
            Protocol::Pi1120=>new_id().to_string(),Protocol::OpenCode232V2=>"ses_private_synthetic".into()},protocol};
        let m=Machine::bind(b.clone(),Capabilities{subscribe:true,send:true,cancel:true}).ok().unwrap();
        (b,m,Instant::now())
    }
    fn permit(binding:&Binding,action:Action,now:Instant)->ActionPermit{
        ActionPermit{binding:binding.clone(),action,expires:now+Duration::from_secs(30)}
    }
    fn event(m:&mut Machine,b:&Binding,run:Uuid,event:Event)->Result<()>{
        m.observe(Envelope{transport:b.transport,provider_session:b.provider_session.clone(),protocol:b.protocol,run,sequence:m.sequence+1,event})
    }
    fn start(m:&mut Machine,b:&Binding,now:Instant)->Uuid{
        let text="synthetic exact prompt".to_string();
        let (run,cmd)=m.begin(permit(b,Action::Prompt(sha(text.as_bytes())),now),text,now).unwrap();
        match cmd{
            Command::PiPrompt{request,..}=>event(m,b,run,Event::PromptAck{request}).unwrap(),
            Command::OpenCodePrompt{request,message_id,..}=>{
                event(m,b,run,Event::PromptAck{request}).unwrap();
                event(m,b,run,Event::OpenCodeEnqueued{message_id:message_id.clone()}).unwrap();
                event(m,b,run,Event::OpenCodeDelivered{message_id}).unwrap();
            },
            _=>panic!("wrong prompt")
        }
        event(m,b,run,Event::Started{}).unwrap();run
    }
    #[test]
    fn verified_adapter_transaction_pins_protocol_and_capability_subset(){
        assert_eq!(Protocol::pinned(Provider::Pi,"1.12.0",1,"local-companion"),Ok(Protocol::Pi1120));
        assert_eq!(Protocol::pinned(Provider::OpenCode,"2.3.2",1,"local-companion"),Ok(Protocol::OpenCode232V2));
        for (provider,version,protocol,transport) in [(Provider::Codex,"2.3.2",1,"local-companion"),
            (Provider::Pi,"1.12.1",1,"local-companion"),(Provider::OpenCode,"2.3.2",2,"local-companion"),
            (Provider::OpenCode,"2.3.2",1,"https")]{
            assert_eq!(Protocol::pinned(provider,version,protocol,transport),Err(AdapterError::Unsupported));
        }
        for bad in [["send_message","subscribe_events"],["subscribe_events","cancel_run"],["subscribe_events","subscribe_events"],["subscribe_events","review"]]{
            let values=bad.map(str::to_owned);
            assert!(Capabilities::from_signed_requested(&values).is_err());
        }
        let result=Capabilities::from_signed_requested(&["subscribe_events".into()]).unwrap();
        assert_eq!(result,Capabilities{subscribe:true,send:false,cancel:false});
        assert!(!safe_session("ses_a/../../evil",Protocol::OpenCode232V2));
        assert!(!safe_session("ses_",Protocol::OpenCode232V2));
    }
    #[test]
    fn verified_adapter_transaction_pi_ack_abort_and_idle_are_distinct(){
        let (b,mut m,now)=fixture(Protocol::Pi1120);let run=start(&mut m,&b,now);
        let cancel=m.abort(permit(&b,Action::Abort(run),now),run,now).unwrap();
        let Command::PiAbort{request}=cancel else{panic!("wrong abort")};
        event(&mut m,&b,run,Event::AbortAck{request}).unwrap();
        assert_eq!(m.terminal(run),Err(AdapterError::State));assert_eq!(m.readback(run),Err(AdapterError::State));
        event(&mut m,&b,run,Event::PiAssistantEnd{reason:PiEnd::Aborted}).unwrap();
        event(&mut m,&b,run,Event::PiSettled{aborted:true}).unwrap();
        let Command::PiState{request}=m.readback(run).unwrap() else{panic!("wrong state request")};
        assert_eq!(m.terminal(run),Err(AdapterError::State));
        event(&mut m,&b,run,Event::PiIdle{request,is_streaming:false,is_compacting:false,pending:0}).unwrap();
        assert_eq!(m.terminal(run),Ok(Outcome::Cancelled));assert_eq!(m.terminal(run),Err(AdapterError::Closed));
    }
    #[test]
    fn verified_adapter_transaction_pi_unknown_queue_and_stale_binding_never_clear(){
        let (b,mut m,now)=fixture(Protocol::Pi1120);let run=start(&mut m,&b,now);
        let mut foreign=b.clone();foreign.transport=new_id();
        assert_eq!(event(&mut m,&foreign,run,Event::QueueUnknownOrNonempty{}),Err(AdapterError::Stale));
        assert_eq!(event(&mut m,&b,run,Event::QueueUnknownOrNonempty{}),Err(AdapterError::Protocol));
        assert_eq!(m.abort(permit(&b,Action::Abort(run),now),run,now),Err(AdapterError::Closed));
        assert_eq!(m.terminal(run),Err(AdapterError::Closed));
    }
    #[test]
    fn verified_adapter_transaction_opencode_inbox_stream_readback_and_terminal(){
        let (b,mut m,now)=fixture(Protocol::OpenCode232V2);let run=start(&mut m,&b,now);
        let data="synthetic answer";
        event(&mut m,&b,run,Event::OpenCodeTextStart{assistant_message_id:"msg_synthetic_answer".into()}).unwrap();
        event(&mut m,&b,run,Event::Delta{assistant_message_id:Some("msg_synthetic_answer".into()),text:data.into()}).unwrap();
        event(&mut m,&b,run,Event::OpenCodeTextEnd{assistant_message_id:"msg_synthetic_answer".into(),assistant_sha256:sha(data.as_bytes())}).unwrap();
        event(&mut m,&b,run,Event::OpenCodeExecutionEnd{outcome:Outcome::Completed}).unwrap();
        let Command::OpenCodeReadback{request,session,..}=m.readback(run).unwrap() else{panic!("wrong readback")};
        assert_eq!(session,b.provider_session);assert_eq!(m.terminal(run),Err(AdapterError::State));
        event(&mut m,&b,run,Event::OpenCodeReadback{request,outcome:Outcome::Completed,active:false,inbox_count:0,assistant_message_id:Some("msg_synthetic_answer".into()),assistant_sha256:sha(data.as_bytes())}).unwrap();
        assert_eq!(m.terminal(run),Ok(Outcome::Completed));assert_eq!(m.terminal(run),Err(AdapterError::Closed));
    }
    #[test]
    fn verified_adapter_transaction_opencode_abort_requires_actual_readback(){
        let (b,mut m,now)=fixture(Protocol::OpenCode232V2);let run=start(&mut m,&b,now);
        let Command::OpenCodeInterrupt{request,..}=m.abort(permit(&b,Action::Abort(run),now),run,now).unwrap() else{panic!("wrong abort")};
        event(&mut m,&b,run,Event::AbortAck{request}).unwrap();assert_eq!(m.terminal(run),Err(AdapterError::State));
        event(&mut m,&b,run,Event::OpenCodeExecutionEnd{outcome:Outcome::Cancelled}).unwrap();
        let Command::OpenCodeReadback{request,..}=m.readback(run).unwrap() else{panic!("wrong readback")};
        assert_eq!(event(&mut m,&b,run,Event::OpenCodeReadback{request,outcome:Outcome::Cancelled,active:false,inbox_count:1,assistant_message_id:None,assistant_sha256:[0;32]}),Err(AdapterError::Protocol));
        assert_eq!(m.terminal(run),Err(AdapterError::Closed));
    }
    #[test]
    fn verified_adapter_transaction_command_projection_fixed_routes(){
        let request=new_id();let cmds=Command::PiPrompt{request,text:"synthetic\nvalue".into()}.wire_requests().unwrap();
        let WireRequest::PiJsonLine(raw)=&cmds[0] else{panic!("wrong Pi wire")};
        assert_eq!(raw.last(),Some(&b'\n'));
        assert_eq!(serde_json::from_slice::<serde_json::Value>(&raw[..raw.len()-1]).unwrap(),
            serde_json::json!({"id":request.to_string(),"type":"prompt","message":"synthetic\nvalue"}));
        assert!(Command::PiPrompt{request,text:" /clear".into()}.wire_requests().is_err());
        let cmds=Command::OpenCodeReadback{request,session:"ses_fixture".into(),assistant_message_id:Some("msg_fixture".into())}.wire_requests().unwrap();
        assert_eq!(cmds.len(),4);
        assert_eq!(cmds[1],WireRequest::OpenCodeHttp{method:"GET",path:"/api/session/ses_fixture/message/msg_fixture".into(),body:None});
        assert!(Command::OpenCodeInterrupt{request,session:"ses_a/../../escape".into()}.wire_requests().is_err());
        assert!(Command::OpenCodeReadback{request,session:"ses_fixture".into(),assistant_message_id:Some("msg_a?foreign".into())}.wire_requests().is_err());
    }

    #[test]
    fn verified_adapter_transaction_opencode_start_before_delivery_and_exact_assistant_identity(){
        let start_early=||{
            let (b,mut m,now)=fixture(Protocol::OpenCode232V2);
            let text="synthetic prompt".to_string();
            let (run,cmd)=m.begin(permit(&b,Action::Prompt(sha(text.as_bytes())),now),text,now).unwrap();
            let Command::OpenCodePrompt{request,message_id,..}=cmd else{panic!("wrong command")};
            event(&mut m,&b,run,Event::PromptAck{request}).unwrap();
            event(&mut m,&b,run,Event::OpenCodeEnqueued{message_id:message_id.clone()}).unwrap();
            event(&mut m,&b,run,Event::Started{}).unwrap();
            (b,m,run,message_id)
        };
        for invalid in 0..3{
            let (b,mut m,run,_)=start_early();
            let e=match invalid{
                0=>Event::OpenCodeTextStart{assistant_message_id:"msg_assistant".into()},
                1=>Event::Delta{assistant_message_id:Some("msg_assistant".into()),text:"delta".into()},
                _=>Event::OpenCodeExecutionEnd{outcome:Outcome::Failed}
            };
            assert_eq!(event(&mut m,&b,run,e),Err(AdapterError::Protocol));assert_eq!(m.terminal(run),Err(AdapterError::Closed));
        }
        let (b,mut m,run,message_id)=start_early();
        event(&mut m,&b,run,Event::OpenCodeDelivered{message_id:message_id.clone()}).unwrap();
        assert_eq!(event(&mut m,&b,run,Event::OpenCodeTextStart{assistant_message_id:message_id}),Err(AdapterError::Protocol));
        for invalid in 0..3{
            let (b,mut m,run,message_id)=start_early();
            event(&mut m,&b,run,Event::OpenCodeDelivered{message_id}).unwrap();
            event(&mut m,&b,run,Event::OpenCodeTextStart{assistant_message_id:"msg_assistant".into()}).unwrap();
            let assistant=if invalid==0{"msg_foreign"}else{"msg_assistant"};
            let got=event(&mut m,&b,run,Event::Delta{assistant_message_id:Some(assistant.into()),text:"delta".into()});
            if invalid==0{assert_eq!(got,Err(AdapterError::Protocol));continue}got.unwrap();
            let assistant=if invalid==1{"msg_foreign"}else{"msg_assistant"};
            let got=event(&mut m,&b,run,Event::OpenCodeTextEnd{assistant_message_id:assistant.into(),assistant_sha256:sha(b"delta")});
            if invalid==1{assert_eq!(got,Err(AdapterError::Protocol));continue}got.unwrap();
            event(&mut m,&b,run,Event::OpenCodeExecutionEnd{outcome:Outcome::Completed}).unwrap();
            let Command::OpenCodeReadback{request,assistant_message_id,..}=m.readback(run).unwrap() else{panic!("wrong command")};
            assert_eq!(assistant_message_id.as_deref(),Some("msg_assistant"));
            assert_eq!(event(&mut m,&b,run,Event::OpenCodeReadback{request,outcome:Outcome::Completed,active:false,inbox_count:0,
                assistant_message_id:Some("msg_foreign".into()),assistant_sha256:sha(b"delta")}),Err(AdapterError::Protocol));
            assert_eq!(m.terminal(run),Err(AdapterError::Closed));
        }
        let (b,mut m,run,message_id)=start_early();
        event(&mut m,&b,run,Event::OpenCodeDelivered{message_id}).unwrap();
        event(&mut m,&b,run,Event::OpenCodeTextStart{assistant_message_id:"msg_assistant".into()}).unwrap();
        event(&mut m,&b,run,Event::Delta{assistant_message_id:Some("msg_assistant".into()),text:"delta".into()}).unwrap();
        event(&mut m,&b,run,Event::OpenCodeTextEnd{assistant_message_id:"msg_assistant".into(),assistant_sha256:sha(b"delta")}).unwrap();
        event(&mut m,&b,run,Event::OpenCodeExecutionEnd{outcome:Outcome::Completed}).unwrap();
        let Command::OpenCodeReadback{request,..}=m.readback(run).unwrap() else{panic!("wrong command")};
        event(&mut m,&b,run,Event::OpenCodeReadback{request,outcome:Outcome::Completed,active:false,inbox_count:0,
            assistant_message_id:Some("msg_assistant".into()),assistant_sha256:sha(b"delta")}).unwrap();
        assert_eq!(m.terminal(run),Ok(Outcome::Completed));
    }
    #[test]
    fn verified_adapter_transaction_pi_serialized_frame_limit_does_not_advance(){
        let (b,mut m,now)=fixture(Protocol::Pi1120);
        // JSON escapes each control character to six bytes, bounded raw string
        // but overlong encoded JSONL. The permit is consumed; state stays Ready.
        let oversized_wire="\u{0001}".repeat(2000);
        assert_eq!(m.begin(permit(&b,Action::Prompt(sha(oversized_wire.as_bytes())),now),oversized_wire,now),Err(AdapterError::Limit));
        assert!(matches!(&m.phase,Phase::Ready));
        assert_eq!(m.sequence,0);let run=start(&mut m,&b,now);assert!(!run.is_nil());
    }


    #[test]
    fn verified_adapter_transaction_native_action_slot_exact_single_use_and_stale_refusal(){
        let (binding,mut machine,now)=fixture(Protocol::Pi1120);
        let slot=NativeActionSlot::new();let text="synthetic exact prompt".to_string();let action=Action::Prompt(sha(text.as_bytes()));
        let id=slot.reserve(&binding,action,now).unwrap();
        assert!(matches!(slot.reserve(&binding,action,now),Err(AdapterError::State)));
        assert!(matches!(slot.consume_state(id,&binding,action,now),Err(AdapterError::Denied)));
        let foreign=ActionId{owner:Uuid::new_v4(),nonce:Uuid::new_v4()};
        assert_eq!(slot.decision(foreign,true,now),Err(AdapterError::Stale));
        slot.decision(id,true,now).unwrap();
        assert_eq!(slot.decision(id,true,now),Err(AdapterError::Closed));
        let mut foreign_binding=binding.clone();foreign_binding.transport=Uuid::new_v4();
        assert!(matches!(slot.consume_state(id,&foreign_binding,action,now),Err(AdapterError::Stale)));
        assert!(matches!(slot.consume_state(id,&binding,Action::Prompt([2;32]),now),Err(AdapterError::Stale)));
        let permit=slot.consume_state(id,&binding,action,now).unwrap();
        assert!(matches!(slot.consume_state(id,&binding,action,now),Err(AdapterError::Stale)));
        assert!(machine.begin(permit,text,now).is_ok());
        let id=slot.reserve(&binding,action,now).unwrap();assert_eq!(slot.decision(id,false,now),Err(AdapterError::Denied));
        assert!(matches!(slot.consume_state(id,&binding,action,now),Err(AdapterError::Stale)));
        let id=slot.reserve(&binding,action,now).unwrap();slot.decision(id,true,now).unwrap();
        assert!(matches!(slot.consume_state(id,&binding,action,now+Duration::from_secs(121)),Err(AdapterError::Expired)));
        assert!(display_safe_prompt("plain\ntext\tindent"));
        assert!(!display_safe_prompt("hidden\u{202e} text"));assert!(!display_safe_prompt("hidden\u{001b} text"));
    }

    #[test]
    fn verified_adapter_transaction_wrong_action_and_sequence_fail_closed(){
        let (b,mut m,now)=fixture(Protocol::Pi1120);
        assert_eq!(m.begin(permit(&b,Action::Prompt(sha(b"old")),now),"new".into(),now),Err(AdapterError::Denied));
        let run=start(&mut m,&b,now);let seq=m.sequence;
        assert_eq!(m.observe(Envelope{transport:b.transport,provider_session:b.provider_session.clone(),protocol:b.protocol,run,sequence:seq+2,event:Event::Delta{assistant_message_id:None,text:"late".into()}}),Err(AdapterError::Protocol));
        assert_eq!(m.terminal(run),Err(AdapterError::Closed));
        let bad=serde_json::json!({"transport":b.transport,"provider_session":b.provider_session,"protocol":"pi1120","run":run,"sequence":1,"event":{"event":"started","unknown":true}});
        assert!(serde_json::from_value::<Envelope>(bad).is_err());
        let good=serde_json::json!({"transport":b.transport,"provider_session":"fixed","protocol":"pi1120","run":run,"sequence":1,"event":{"event":"started"}});
        assert!(serde_json::from_value::<Envelope>(good).is_ok());
    }
}
