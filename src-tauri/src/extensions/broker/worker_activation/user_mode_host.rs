//! Actual Core mediator for the separate user-mode typed Host pipe.
//! Every call is bound to the private native invocation, independent installed
//! profile/permission consent, opaque picker selection and exact live target.
//! No generic invoke, path argument, executable, network or credential route.
pub(crate) mod manifest;
use super::{WireIdentity,WorkerResult,request_frame,response_frame,MAX_REQUEST,MAX_RESPONSE,user_mode::UserModeInvocationContext};
use crate::extensions::broker::{self,Broker,Capability,Declaration,InstanceId,ContextId,Lifetime,Scope,PackageIdentity,
    BrokerResult,ErrorCode,git_read::{HostGitReadContext,Side},
    harness_selection::host_context::live_target::user_mode_files::SelectedFiles,
    capability_registry::user_mode::UserModeCorePlatform};
use manifest::{UserModeHostManifest,UserModeHostPermission as Permission};
use serde::{Deserialize,Serialize};
use serde_json::{json,Value};
use std::{collections::{BTreeSet,HashSet},time::{Duration,Instant}};
use tokio::io::{AsyncRead,AsyncReadExt,AsyncWrite,AsyncWriteExt};
use tauri::WebviewWindow;
use uuid::Uuid;

const MAGIC:&[u8;8]=b"GEUMRPC1";
const MAX_CALLS:u32=16;
const MAX_CALL_BYTES:usize=64*1024;
const MAX_REPLY_BYTES:usize=256*1024+1;
const BUDGET:usize=256*1024;
type Result<T>=std::result::Result<T,&'static str>;
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
#[repr(u8)]
pub(in crate::extensions::broker) enum HostFrameKind{Initial=1,Call=2,Reply=3,Final=4}
impl HostFrameKind{
    fn decode(v:u8)->Result<Self>{match v{1=>Ok(Self::Initial),2=>Ok(Self::Call),3=>Ok(Self::Reply),4=>Ok(Self::Final),_=>Err("invalid user-mode frame")}}
    fn max(self)->usize{match self{Self::Initial=>MAX_REQUEST,Self::Call=>MAX_CALL_BYTES,Self::Reply=>MAX_REPLY_BYTES,Self::Final=>MAX_RESPONSE}}
    fn valid_sequence(self,seq:u32)->bool{match self{Self::Initial=>seq==0,Self::Call|Self::Reply=>(1..=MAX_CALLS).contains(&seq),Self::Final=>seq<=MAX_CALLS}}
}
#[derive(Debug,PartialEq,Eq)]
pub(in crate::extensions::broker) struct HostFrame{
    pub(in crate::extensions::broker) kind:HostFrameKind,pub(in crate::extensions::broker) run:[u8;16],pub(in crate::extensions::broker) sequence:u32,pub(in crate::extensions::broker) payload:Vec<u8>,
}
fn validate_frame(kind:HostFrameKind,run:[u8;16],sequence:u32,len:usize)->Result<()>{
    if run==[0;16]||!kind.valid_sequence(sequence)||len==0||len>kind.max(){return Err("invalid bounded user-mode frame")}Ok(())
}
pub(super) fn initial_frame(id:WireIdentity,component:&[u8])->Result<HostFrame>{
    let payload=request_frame(id,component,&[]).map_err(|_|"invalid user-mode initial identity")?;
    Ok(HostFrame{kind:HostFrameKind::Initial,run:id.run,sequence:0,payload})
}
pub(super) fn final_frame(id:WireIdentity,sequence:u32,frame:HostFrame)->Result<WorkerResult>{
    if frame.kind!=HostFrameKind::Final||frame.run!=id.run||frame.sequence!=sequence{return Err("foreign user-mode final frame")}
    response_frame(id,&frame.payload).map_err(|_|"invalid user-mode result")
}
pub(super) async fn read_frame(reader:&mut(impl AsyncRead+Unpin),deadline:Instant)->Result<HostFrame>{
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),async{
        let mut header=[0;33];reader.read_exact(&mut header).await.map_err(|_|"user-mode frame read failed")?;
        if &header[..8]!=MAGIC{return Err("invalid user-mode frame magic")}
        let kind=HostFrameKind::decode(header[8])?;
        let run=header[9..25].try_into().map_err(|_|"invalid user-mode run")?;
        let sequence=u32::from_be_bytes(header[25..29].try_into().map_err(|_|"invalid user-mode sequence")?);
        let len=u32::from_be_bytes(header[29..33].try_into().map_err(|_|"invalid user-mode length")?)as usize;
        validate_frame(kind,run,sequence,len)?;
        let mut payload=vec![0;len];reader.read_exact(&mut payload).await.map_err(|_|"user-mode frame truncated")?;
        Ok(HostFrame{kind,run,sequence,payload})
    }).await.map_err(|_|"user-mode pipe deadline expired")?
}
pub(super) async fn write_frame(writer:&mut(impl AsyncWrite+Unpin),frame:&HostFrame,deadline:Instant)->Result<()>{
    validate_frame(frame.kind,frame.run,frame.sequence,frame.payload.len())?;
    tokio::time::timeout_at(tokio::time::Instant::from_std(deadline),async{
        let mut header=Vec::with_capacity(33);header.extend(MAGIC);header.push(frame.kind as u8);header.extend(frame.run);
        header.extend(frame.sequence.to_be_bytes());header.extend((frame.payload.len()as u32).to_be_bytes());
        writer.write_all(&header).await.map_err(|_|"user-mode frame write failed")?;
        writer.write_all(&frame.payload).await.map_err(|_|"user-mode frame write failed")?;
        writer.flush().await.map_err(|_|"user-mode frame flush failed")
    }).await.map_err(|_|"user-mode pipe deadline expired")?
}

#[derive(Debug,Clone,Copy,Serialize,Deserialize)]
#[serde(rename_all="lowercase")]
enum ReadSide{Base,Head}
#[derive(Debug,Serialize,Deserialize)]
#[serde(tag="op",rename_all="kebab-case",deny_unknown_fields)]
enum Operation{
    Context,
    Snapshot{selection:String,side:ReadSide},
    Diff{selection:String},
    StorageGet{schema:u32,key:String},
    StorageSet{schema:u32,key:String,value:Value},
    StorageDelete{schema:u32,key:String},
    CapabilityInvoke{#[serde(rename="capabilityId")]capability_id:String,version:String,operation:String,payload:Value},
    CapabilitySubscribe{#[serde(rename="capabilityId")]capability_id:String,version:String,operation:String,filter:Value},
    CapabilityNext{subscription:String},
    CapabilityUnsubscribe{subscription:String},
}
impl Operation{
    fn permission(&self)->Option<Permission>{match self{
        Self::Context=>None,Self::Snapshot{..}=>Some(Permission::SnapshotRead),Self::Diff{..}=>Some(Permission::DiffRead),
        Self::StorageGet{..}|Self::StorageSet{..}|Self::StorageDelete{..}=>Some(Permission::StorageOwn),
        Self::CapabilityInvoke{..}|Self::CapabilitySubscribe{..}|Self::CapabilityNext{..}|Self::CapabilityUnsubscribe{..}=>Some(Permission::PlatformCapability),
    }}
    fn reserve(&self)->Result<usize>{match self{
        Self::Context=>Ok(4096),Self::Snapshot{..}=>Ok(64*1024),Self::Diff{..}=>Ok(128*1024),Self::StorageGet{..}=>Ok(16*1024),
        Self::StorageSet{value,..}=>{let size=serde_json::to_vec(value).map_err(|_|"invalid own storage value")?.len();if size>16*1024{return Err("own storage value too large")}Ok(size)},
        Self::StorageDelete{..}=>Ok(0),Self::CapabilityInvoke{capability_id,payload,..}=>{
            let bytes=serde_json::to_vec(payload).map_err(|_|"invalid platform payload")?.len();if bytes>64*1024{return Err("platform payload too large")}
            // Compiled Core contracts have independently fixed response
            // ceilings; custom provider budget and total bound unchanged.
            let reserve=match capability_id.as_str(){"giteverything.repo-context"|"giteverything.worktree-status"=>2048,
                "giteverything.commit-history"=>32768+512,"giteverything.review-note"=>8192+512,_=>64*1024};Ok(reserve+bytes)
        },
        Self::CapabilitySubscribe{filter,..}=>{if !filter.is_null(){return Err("compiled status filter must be null")}Ok(2048)},
        Self::CapabilityNext{..}=>Ok(2048),Self::CapabilityUnsubscribe{..}=>Ok(128),
    }}
}
fn subscription_id(value:&str)->Result<Uuid>{
    let id=Uuid::parse_str(value).map_err(|_|"invalid scoped subscription")?;
    if id.is_nil()||id.get_version_num()!=4||id.to_string()!=value{return Err("invalid scoped subscription")}Ok(id)
}
fn decode_operation(bytes:&[u8])->Result<Operation>{
    if bytes.is_empty()||bytes.len()>MAX_CALL_BYTES{return Err("user-mode request exceeds bound")}
    let op:Operation=serde_json::from_slice(bytes).map_err(|_|"invalid user-mode operation")?;
    // Canonical typed JSON; duplicate keys in nested values cannot silently
    // replace another authorized representation, and unknown fields deny.
    if serde_json::to_vec(&op).map_err(|_|"invalid user-mode operation")?!=bytes{return Err("noncanonical user-mode operation")}
    Ok(op)
}
/// A separately native-owned on-demand provider child can receive exactly
/// one correlated typed service request via context. No other Host operation
/// is available, including ordinary permissions, storage or nested services.
pub(in crate::extensions::broker) struct ProviderHostSession{
    run:Uuid,deadline:Instant,context:Vec<u8>,sequence:u32,retired:bool,
}
impl ProviderHostSession{
    pub(in crate::extensions::broker) fn new(run:Uuid,deadline:Instant,capability:&str,version:&str,operation:&str,request:Value)->Result<Self>{
        if run.is_nil()||deadline<=Instant::now(){return Err("provider lease expired")}
        let context=serde_json::to_vec(&json!({"capabilityId":capability,"version":version,"operation":operation,"request":request})).map_err(|_|"provider context invalid")?;
        if context.len()>MAX_REPLY_BYTES-1{return Err("provider context too large")}
        Ok(Self{run,deadline,context,sequence:0,retired:false})
    }
    pub(in crate::extensions::broker) fn run(&self)->Uuid{self.run}
    pub(in crate::extensions::broker) fn deadline(&self)->Instant{self.deadline}
    pub(in crate::extensions::broker) fn sequence(&self)->u32{self.sequence}
    pub(in crate::extensions::broker) fn dispatch(&mut self,frame:HostFrame)->Result<HostFrame>{
        if self.retired||Instant::now()>=self.deadline||self.sequence!=0||frame.kind!=HostFrameKind::Call||
            frame.run!=*self.run.as_bytes()||frame.sequence!=1||frame.payload.as_slice()!=br#"{"op":"context"}"#{
            self.retired=true;return Err("provider Host context denied")
        }
        self.sequence=1;let mut payload=vec![0];payload.extend(std::mem::take(&mut self.context));
        Ok(HostFrame{kind:HostFrameKind::Reply,run:*self.run.as_bytes(),sequence:1,payload})
    }
    pub(in crate::extensions::broker) fn finish(&mut self,raw:&[u8])->Result<Value>{
        if self.retired||self.sequence!=1||Instant::now()>=self.deadline||raw.is_empty()||raw.len()>MAX_CALL_BYTES{
            self.retired=true;return Err("provider result denied")
        }
        self.retired=true;
        let v:Value=serde_json::from_slice(raw).map_err(|_|"invalid provider result")?;
        if serde_json::to_vec(&v).map_err(|_|"invalid provider result")?!=raw{return Err("noncanonical provider result")}
        Ok(v)
    }
}
fn storage_namespace(identity:&crate::extensions::registry::executable_quarantine::Exact)->String{
    let p=&identity.identity;
    let mut d=ring::digest::Context::new(&ring::digest::SHA256);d.update(b"GitEverything user-mode own storage v1\0");
    for field in [&p.id,&p.publisher,&p.version,&p.package_sha256,&p.source_lock_sha256,&p.origin_sha256,&p.app_source_version,&p.app_bundle_version]{
        d.update(&(field.len()as u64).to_be_bytes());d.update(field.as_bytes());
    }
    d.finish().as_ref().iter().map(|b|format!("{b:02x}")).collect()
}
fn denied()->broker::BrokerError{broker::fail(ErrorCode::PermissionDenied,"User-mode Host call is not authorized.")}
struct LiveInstance<'a>{broker:&'a Broker,id:InstanceId}
impl Drop for LiveInstance<'_>{fn drop(&mut self){let _=self.broker.deactivate(self.id);}}
struct OwnedContext<'a>{broker:&'a Broker,id:ContextId}
impl Drop for OwnedContext<'_>{fn drop(&mut self){let _=self.broker.close_context(self.id);}}
pub(super) struct UserModeHostSession<'a>{
    broker:&'a Broker,identity:crate::extensions::registry::executable_quarantine::Exact,profile:UserModeHostManifest,
    permissions:BTreeSet<Permission>,selection:Option<&'a SelectedFiles>,git:Option<HostGitReadContext<'a>>,
    platform:Option<UserModeCorePlatform<'a>>,_context:Option<OwnedContext<'a>>,instance:LiveInstance<'a>,
    run:Uuid,deadline:Instant,sequence:u32,reserved:usize,poisoned:bool,
}
impl<'a> UserModeHostSession<'a>{
    pub(super) async fn open(broker:&'a Broker,invocation:&UserModeInvocationContext<'_>,window:&WebviewWindow,
        selection:Option<&'a SelectedFiles>)->Result<Self>{
        invocation.recheck(window).await.map_err(|_|"user-mode invocation changed")?;
        let profile=invocation.profile().ok_or("typed host manifest required")?.clone();
        let permissions=invocation.approved_host_permissions().clone();
        let exact=invocation.identity().clone();let p=&exact.identity;
        let digest:String=profile.package_digest().iter().map(|b|format!("{b:02x}")).collect();
        if profile.id()!=p.id||profile.publisher()!=p.publisher||profile.version()!=p.version||digest!=p.package_sha256||
            permissions.is_empty()||!permissions.is_subset(profile.permissions())||invocation.deadline()<=Instant::now()||
            invocation.nonce().is_nil(){return Err("invalid native user-mode invocation scope")}
        let needs_file=permissions.contains(&Permission::SnapshotRead)||permissions.contains(&Permission::DiffRead);
        if selection.is_some()!=needs_file||selection.is_some_and(|s|!s.matches(invocation.target())||
            (permissions.contains(&Permission::DiffRead)&&s.binding().base()==s.binding().head())){return Err("selected immutable Git scope required")}
        let package=PackageIdentity::verified(p.id.clone(),p.publisher.clone(),p.version.clone(),digest).map_err(|_|"invalid user-mode package identity")?;
        let mut declarations=HashSet::new();
        for permission in &permissions{match permission{
            Permission::SnapshotRead=>{declarations.insert(Declaration::exact_context(Capability::SnapshotRead));},
            Permission::DiffRead=>{declarations.insert(Declaration::exact_context(Capability::DiffRead));},
            Permission::StorageOwn=>{declarations.insert(Declaration::own_storage());},
            Permission::PlatformCapability=>{},
        }}
        let id=broker.activate(package,declarations).map_err(|_|"user-mode instance unavailable")?;
        let instance=LiveInstance{broker,id};
        let git=if let Some(selected)=selection{
            Some(tokio::time::timeout_at(tokio::time::Instant::from_std(invocation.deadline()),HostGitReadContext::open_user_mode(broker,selected)).await
                .map_err(|_|"user-mode immutable read preparation expired")?.map_err(|_|"user-mode immutable read preparation unavailable")?)
        }else{None};
        let mut owned_context=None;
        let platform=if permissions.contains(&Permission::PlatformCapability){
            // The compiled repo-context service sees the exact live native
            // prepared HEAD context, never a guest-specified checkout or SHA.
            let binding=invocation.target().context();
            let context=broker.open_context(binding.clone()).map_err(|_|"user-mode platform context unavailable")?;
            owned_context=Some(OwnedContext{broker,id:context});
            Some(UserModeCorePlatform::open(broker,invocation,id,context,binding).map_err(|_|"declared platform service unavailable")?)
        }else{None};
        invocation.recheck(window).await.map_err(|_|"user-mode invocation changed")?;
        Ok(Self{broker,identity:exact,profile,permissions,selection,git,platform,_context:owned_context,instance,
            run:invocation.nonce(),deadline:invocation.deadline(),sequence:0,reserved:0,poisoned:false})
    }
    pub(super) fn sequence(&self)->u32{self.sequence}
    fn exact(&self,invocation:&UserModeInvocationContext<'_>)->Result<()>{
        if self.poisoned||Instant::now()>=self.deadline||invocation.nonce()!=self.run||invocation.identity()!=&self.identity||
            invocation.profile()!=Some(&self.profile)||invocation.approved_host_permissions()!=&self.permissions||
            invocation.deadline()!=self.deadline||self.selection.is_some_and(|s|!s.matches(invocation.target())){
            return Err("user-mode Host invocation retired")
        }invocation.confirm_current().map_err(|_|"user-mode Host invocation retired")
    }
    fn approve_call(&self,capability:Capability,context:Option<ContextId>)->Result<(broker::GrantId,broker::Ticket)>{
        let remaining=self.deadline.saturating_duration_since(Instant::now()).min(Duration::from_secs(5));
        if remaining.is_zero(){return Err("user-mode Host call expired")}
        let scope=context.map_or(Scope::OwnStorage,Scope::Context);
        let grant=self.broker.approve(self.instance.id,capability,scope,Lifetime::Once,remaining).map_err(|_|"user-mode Host call denied")?;
        let ticket=self.broker.begin(self.instance.id,context,grant,capability,format!("um-{}-{}",self.run.simple(),self.sequence),remaining)
            .map_err(|_|"user-mode Host call denied");
        match ticket{Ok(ticket)=>Ok((grant,ticket)),Err(e)=>{let _=self.broker.revoke(self.instance.id,grant);Err(e)}}
    }
    async fn read_git(&self,selection:String,side:Option<ReadSide>)->Result<Value>{
        let id=Uuid::parse_str(&selection).map_err(|_|"foreign immutable file selector")?;
        if id.to_string()!=selection{return Err("foreign immutable file selector")}
        let selected=self.selection.filter(|s|s.selector()==id).ok_or("foreign immutable file selector")?;
        let git=self.git.as_ref().ok_or("immutable file read unavailable")?;
        if matches!(side,Some(ReadSide::Base))&&!self.permissions.contains(&Permission::DiffRead)&&selected.binding().base()!=selected.binding().head(){
            return Err("immutable comparison side not approved")
        }
        let capability=if side.is_some(){Capability::SnapshotRead}else{Capability::DiffRead};
        let(grant,ticket)=self.approve_call(capability,Some(git.id()))?;
        let mut value=None;
        let emit=|published:broker::Published<Vec<u8>>|->BrokerResult<()>{
            if published.instance!=self.instance.id||published.context!=Some(git.id())||published.context_binding.as_ref()!=Some(selected.binding()){
                return Err(denied())
            }
            let mut parsed:Value=serde_json::from_slice(&published.value).map_err(|_|denied())?;
            // No selected filesystem path leaves Core. The opaque picker id
            // is the only worker-visible lookup key; bytes are the approved
            // immutable blob or the exact pair of comparison sides.
            let map=parsed.as_object_mut().ok_or_else(denied)?;
            if map.remove("path").as_ref().and_then(Value::as_str)!=Some(selected.relative()){return Err(denied())}
            map.insert("selection".into(),json!(selection));value=Some(parsed);Ok(())
        };
        let result=match side{
            Some(side)=>git.snapshot(self.instance.id,&ticket,selected.relative(),match side{ReadSide::Base=>Side::Base,ReadSide::Head=>Side::Head},emit).await,
            None=>git.diff(self.instance.id,&ticket,selected.relative(),emit).await,
        };
        let _=self.broker.revoke(self.instance.id,grant);
        result.map_err(|_|"approved immutable file unavailable")?;
        value.ok_or("immutable file result unavailable")
    }
    fn storage(&self,invocation:&UserModeInvocationContext<'_>,op:Operation)->Result<Value>{
        let(grant,ticket)=self.approve_call(Capability::StorageOwn,None)?;
        let result=(||->BrokerResult<Value>{
            let mut state=self.broker.lock()?;
            let pending=Broker::take_checked(&mut state,self.instance.id,&ticket,Capability::StorageOwn)?;
            let check=||{pending.cancellation.check()?;invocation.confirm_current().map_err(|_|denied())};
            check()?;let ns=storage_namespace(&self.identity);
            let value=match op{
                Operation::StorageGet{schema,key}=>json!({"value":self.broker.storage.get(&ns,schema,&key)?}),
                Operation::StorageSet{schema,key,value}=>{self.broker.storage.set(&ns,schema,&key,value,&check)?;json!({"written":true})},
                Operation::StorageDelete{schema,key}=>{self.broker.storage.delete(&ns,schema,&key,&check)?;json!({"deleted":true})},
                _=>return Err(denied()),
            };check()?;Ok(value)
        })();
        let _=self.broker.revoke(self.instance.id,grant);
        result.map_err(|_|"own storage call denied or unavailable")
    }
    async fn handle(&mut self,invocation:&UserModeInvocationContext<'_>,window:&WebviewWindow,frame:HostFrame)->Result<HostFrame>{
        self.exact(invocation)?;
        if frame.kind!=HostFrameKind::Call||frame.run!=*self.run.as_bytes()||frame.sequence!=self.sequence+1||frame.sequence>MAX_CALLS{return Err("foreign or replayed user-mode call")}
        let op=decode_operation(&frame.payload)?;
        self.sequence=frame.sequence;
        // Non-refund reservation before service work; denial poisons run.
        self.reserved=self.reserved.checked_add(op.reserve()?).filter(|n|*n<=BUDGET).ok_or("user-mode Host byte budget exhausted")?;
        if op.permission().is_some_and(|p|!self.permissions.contains(&p)){return Err("undeclared or unapproved Host capability")}
        invocation.recheck(window).await.map_err(|_|"user-mode Host scope changed")?;
        let value=match op{
            Operation::Context=>json!({"revision":invocation.target().context().head(),"generation":invocation.target().context().generation().to_string(),
                "selection":self.selection.map(|s|s.selector().to_string()),"base":self.selection.map(|s|s.binding().base())}),
            Operation::Snapshot{selection,side}=>self.read_git(selection,Some(side)).await?,
            Operation::Diff{selection}=>self.read_git(selection,None).await?,
            operation@ (Operation::StorageGet{..}|Operation::StorageSet{..}|Operation::StorageDelete{..})=>self.storage(invocation,operation)?,
            Operation::CapabilityInvoke{capability_id,version,operation,payload}=>self.platform.as_mut().ok_or("platform capability unavailable")?
                .invoke(invocation,window,&capability_id,&version,&operation,payload).await.map_err(|_|"platform capability denied")?,
            Operation::CapabilitySubscribe{capability_id,version,operation,filter}=>self.platform.as_mut().ok_or("platform capability unavailable")?
                .subscribe_status(invocation,window,&capability_id,&version,&operation,filter).await.map_err(|_|"platform subscription denied")?,
            Operation::CapabilityNext{subscription}=>self.platform.as_mut().ok_or("platform capability unavailable")?
                .next_status(invocation,window,subscription_id(&subscription)?).await.map_err(|_|"platform event unavailable")?,
            Operation::CapabilityUnsubscribe{subscription}=>self.platform.as_mut().ok_or("platform capability unavailable")?
                .unsubscribe_status(invocation,subscription_id(&subscription)?).map_err(|_|"platform unsubscribe denied")?,
        };
        invocation.recheck(window).await.map_err(|_|"user-mode Host result retired")?;self.exact(invocation)?;
        let mut payload=vec![0];payload.extend(serde_json::to_vec(&value).map_err(|_|"user-mode Host response invalid")?);
        validate_frame(HostFrameKind::Reply,*self.run.as_bytes(),self.sequence,payload.len())?;
        Ok(HostFrame{kind:HostFrameKind::Reply,run:*self.run.as_bytes(),sequence:self.sequence,payload})
    }
    /// A failure returns no Host data and poisons the invocation. The native
    /// supervisor must kill/reap that exact Worker, not retry a request.
    pub(super) async fn dispatch(&mut self,invocation:&UserModeInvocationContext<'_>,window:&WebviewWindow,frame:HostFrame)->Result<HostFrame>{
        let result=tokio::time::timeout_at(tokio::time::Instant::from_std(self.deadline),self.handle(invocation,window,frame)).await
            .map_err(|_|"user-mode Host call deadline expired").and_then(|r|r);
        if result.is_err(){self.poisoned=true}result
    }
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn typed_host_operation_strict_canonical_and_reserved_budget(){
        let selection=Uuid::new_v4().to_string();
        let op=Operation::Snapshot{selection:selection.clone(),side:ReadSide::Head};let raw=serde_json::to_vec(&op).unwrap();
        assert_eq!(decode_operation(&raw).unwrap().reserve().unwrap(),64*1024);
        for bad in [br#"{"op":"snapshot","path":"../../secret","side":"head"}"#.as_slice(),br#"{"op":"context","op":"context"}"#,br#"{"op":"context","runNonce":"foreign"}"#,
            br#"{"op":"storage-set","schema":1,"key":"x","value":{"a":1,"a":2}}"#]{
            assert!(decode_operation(bad).is_err());
        }
        let op=Operation::StorageSet{schema:1,key:"x".into(),value:json!("a".repeat(16*1024))};assert!(op.reserve().is_err());
        assert_eq!(Operation::Diff{selection}.reserve().unwrap(),128*1024);
    }
    #[test]fn compiled_status_event_wire_exact_scope_and_budget(){
        let id=Uuid::new_v4().to_string();
        let op=Operation::CapabilityNext{subscription:id.clone()};
        assert_eq!(decode_operation(&serde_json::to_vec(&op).unwrap()).unwrap().reserve().unwrap(),2048);
        assert!(subscription_id(&id).is_ok());assert!(subscription_id("00000000-0000-0000-0000-000000000000").is_err());
        assert!(decode_operation(br#"{"op":"capability-next","subscription":"foreign","providerId":"other"}"#).is_err());
        let bad=Operation::CapabilitySubscribe{capability_id:"giteverything.worktree-status".into(),version:"1.0.0".into(),operation:"status-changed".into(),filter:json!({"path":"foreign"})};
        assert!(bad.reserve().is_err());
    }
    #[test]fn provider_context_only_one_use_and_no_nested_host(){
        let run=Uuid::new_v4();let deadline=Instant::now()+Duration::from_secs(2);
        let mut p=ProviderHostSession::new(run,deadline,"example.repo-summary","1.0.0","read-summary",Value::Null).unwrap();
        let frame=|payload:&[u8]|HostFrame{kind:HostFrameKind::Call,run:*run.as_bytes(),sequence:1,payload:payload.to_vec()};
        assert!(p.dispatch(frame(br#"{"op":"storage-get","schema":1,"key":"x"}"#)).is_err());
        assert!(p.finish(b"null").is_err());
        let mut p=ProviderHostSession::new(run,deadline,"example.repo-summary","1.0.0","read-summary",Value::Null).unwrap();
        let reply=p.dispatch(frame(br#"{"op":"context"}"#)).unwrap();
        assert_eq!(reply.payload[0],0);assert_eq!(serde_json::from_slice::<Value>(&reply.payload[1..]).unwrap()["operation"],"read-summary");
        assert_eq!(p.finish(b"null").unwrap(),Value::Null);assert!(p.finish(b"null").is_err());
        let mut p=ProviderHostSession::new(run,deadline,"example.repo-summary","1.0.0","read-summary",Value::Null).unwrap();
        assert!(p.finish(b"null").is_err());
    }
    #[tokio::test]async fn core_user_mode_frame_roundtrip_and_foreign_sequences(){
        let (mut a,mut b)=tokio::io::duplex(4096);let end=Instant::now()+Duration::from_secs(2);
        let f=HostFrame{kind:HostFrameKind::Call,run:[1;16],sequence:1,payload:br#"{"op":"context"}"#.to_vec()};
        write_frame(&mut a,&f,end).await.unwrap();assert_eq!(read_frame(&mut b,end).await.unwrap(),f);
        assert!(write_frame(&mut a,&HostFrame{sequence:17,..f},end).await.is_err());
    }
}
