//! Native-only owner projection for an authenticated curated adapter run.
//! The host owns the subscription, mailbox, exact renderer window and actual
//! delivery. No renderer credential, raw provider event, IPC registration,
//! plugin-accessible subscription constructor or production issuer.
use super::*;
use super::local_curated_actor::{ActorProjectionLiveness,LocalActorHandle,LocalCuratedHost,OwnedLocalProcess};
use super::session_manager::{Delivery,SessionHandle,TranscriptSnapshot};
use std::collections::BTreeMap;

const MAX_SUBSCRIPTIONS:usize=16;
const MAX_ISSUED:usize=128;

#[derive(Clone,Copy,PartialEq,Eq)]
pub(super) struct ProjectionHandle(Uuid);
#[derive(Clone,PartialEq,Eq)]
struct ProjectionOwner{
    instance:Uuid,window:Uuid,connection:Uuid,account:Uuid,session:Uuid,
    repository:String,worktree:String,base:String,head:String,generation:u64,package:String,provider:Provider,
}
impl ProjectionOwner{
    fn from_current(c:&NativeContext)->Result<Self>{
        let scope=&c.scope;let ctx=&scope.context;
        if [c.instance,c.window_generation,c.connection,c.account,c.session].iter().any(Uuid::is_nil)||ctx.generation()==0||
           !matches!(scope.provider,Provider::Pi|Provider::OpenCode){return Err(AdapterError::Denied)}
        Ok(Self{instance:c.instance,window:c.window_generation,connection:c.connection,account:c.account,session:c.session,
            repository:ctx.repository().into(),worktree:ctx.worktree().ok_or(AdapterError::Denied)?.into(),base:ctx.base().into(),head:ctx.head().into(),
            generation:ctx.generation(),package:scope.package.digest().into(),provider:scope.provider})
    }
    fn matches(&self,c:&NativeContext)->bool{Self::from_current(c).is_ok_and(|owner|owner==*self)}
}
#[derive(Clone,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct ProjectionBinding{
    subscription_id:Uuid,run_id:Uuid,generation:String,provider:&'static str,
}
#[derive(Clone,serde::Serialize)]
#[serde(rename_all="camelCase")]
struct ProjectedTool{key:String,category:&'static str,status:&'static str}
#[derive(Clone,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct ProjectionFrame{
    subscription_id:Uuid,run_id:Uuid,generation:String,provider:&'static str,
    delivery_sequence:u64,native_sequence:u64,assistant_text:String,tools:Vec<ProjectedTool>,
    checkout_changes:Option<Vec<String>>,outcome:Option<&'static str>,
}
impl ProjectionFrame{
    pub(super) fn delivery_sequence(&self)->u64{self.delivery_sequence}
}
fn provider(p:Provider)->Result<&'static str>{match p{Provider::Pi=>Ok("pi"),Provider::OpenCode=>Ok("opencode"),_=>Err(AdapterError::Denied)}}
fn tool(t:&ToolObservation)->ProjectedTool{
    ProjectedTool{key:t.id.iter().map(|b|format!("{b:02x}")).collect::<Vec<_>>().join(""),
        category:match t.category{ToolCategory::Read=>"read",ToolCategory::Write=>"write",ToolCategory::Edit=>"edit",ToolCategory::Search=>"search",ToolCategory::Shell=>"shell",ToolCategory::Other=>"other"},
        status:match t.status{ToolStatus::Declared=>"declared",ToolStatus::Running=>"running",ToolStatus::Progress=>"progress",ToolStatus::Completed=>"completed",ToolStatus::Failed=>"failed"}}
}
fn normalized(d:Delivery)->(TranscriptSnapshot,Option<&'static str>){
    match d{Delivery::Pending(s)=>(s,None),Delivery::Terminal(s)=>(s.snapshot,Some(match s.outcome{Outcome::Completed=>"completed",Outcome::Failed=>"failed",Outcome::Cancelled=>"cancelled"}))}
}
#[derive(Default)]
struct Sequence{
    session:Option<SessionHandle>,native:u64,delivery:u64,terminal:bool,
}
impl Sequence{
    fn accept(&mut self,session:SessionHandle,run:Uuid,expected_run:Uuid,native:u64,terminal:bool)->Result<u64>{
        if self.terminal||run!=expected_run||run.is_nil()||native==0||native>MAX_EVENTS||native<=self.native||
            self.session.is_some_and(|s|s!=session){return Err(AdapterError::Stale)}
        let delivery=self.delivery.checked_add(1).filter(|n|*n<=MAX_EVENTS).ok_or(AdapterError::Limit)?;
        self.session=Some(session);self.native=native;self.delivery=delivery;self.terminal=terminal;Ok(delivery)
    }
}
#[derive(Clone)]
struct InboxLiveness{subscription:Arc<AtomicBool>,actor:ActorProjectionLiveness}
impl InboxLiveness{
    fn new(actor:ActorProjectionLiveness)->Self{Self{subscription:Arc::new(AtomicBool::new(true)),actor}}
    fn live(&self)->bool{self.subscription.load(Ordering::Acquire)&&self.actor.live()}
    fn retire(&self){self.subscription.store(false,Ordering::Release);}
}
#[derive(Clone,Copy,PartialEq,Eq)]
enum DeliveryRoute{Native,Renderer}
/// Separate renderer wire acknowledgment, never a native consent or owner
/// credential. Exact canonical strings must match a pending issued packet.
#[derive(Clone,Debug,PartialEq,Eq,serde::Serialize,serde::Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(super) struct RendererProjectionAcknowledgement{
    subscription_id:String,run_id:String,generation:String,provider:String,
    delivery_sequence:u64,native_sequence:u64,nonce:String,
}
impl RendererProjectionAcknowledgement{
    pub(super) fn is_bounded(&self)->bool{
        let canonical=|value:&str|value.len()==36&&Uuid::parse_str(value).is_ok_and(|id|
            id.get_version_num()==4&&id.get_variant()==uuid::Variant::RFC4122&&id.to_string()==value);
        canonical(&self.subscription_id)&&canonical(&self.run_id)&&canonical(&self.nonce)&&
            !self.generation.is_empty()&&self.generation.len()<=20&&!self.generation.starts_with('0')&&
            self.generation.bytes().all(|b|b.is_ascii_digit())&&self.generation.parse::<u64>().is_ok()&&
            matches!(self.provider.as_str(),"pi"|"opencode")&&
            (1..=MAX_EVENTS).contains(&self.delivery_sequence)&&(1..=MAX_EVENTS).contains(&self.native_sequence)
    }
}
#[derive(Clone,serde::Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct RendererProjectionPacket{frame:ProjectionFrame,acknowledgement:RendererProjectionAcknowledgement}
/// Held native delivery remains affine until the actual native owner/window
/// accepts it just before targeted transport. A queued reply is not a packet
/// for a renderer and is revoked with its actor or subscription.
pub(super) struct NativeRendererDelivery{owner:ProjectionOwner,liveness:InboxLiveness,packet:RendererProjectionPacket}
impl NativeRendererDelivery{
    pub(super) fn accept(self,window:&WebviewWindow,current:&NativeContext)->Result<RendererProjectionPacket>{
        if !self.liveness.live()||!self.owner.matches(current)||!verify_adapter_operation_window(window,self.owner.window,false)||!self.liveness.live(){return Err(AdapterError::Stale)}
        Ok(self.packet)
    }
}
#[derive(Default)]
struct RendererDeliveryLedger{
    pending:Option<RendererProjectionAcknowledgement>,
    last_accepted:Option<RendererProjectionAcknowledgement>,
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
enum RendererAckState{Pending,AlreadyAccepted}
impl RendererDeliveryLedger{
    fn expected(frame:&ProjectionFrame,nonce:String)->RendererProjectionAcknowledgement{
        RendererProjectionAcknowledgement{
            subscription_id:frame.subscription_id.to_string(),run_id:frame.run_id.to_string(),
            generation:frame.generation.clone(),provider:frame.provider.into(),
            delivery_sequence:frame.delivery_sequence,native_sequence:frame.native_sequence,nonce,
        }
    }
    fn stage(&mut self,frame:&ProjectionFrame)->Result<RendererProjectionAcknowledgement>{
        if let Some(held)=&self.pending{
            if *held!=Self::expected(frame,held.nonce.clone()){return Err(AdapterError::Stale)}
            return Ok(held.clone())
        }
        let nonce=new_id().to_string();
        let receipt=Self::expected(frame,nonce);
        if self.last_accepted.as_ref().is_some_and(|old|receipt.delivery_sequence<=old.delivery_sequence){return Err(AdapterError::Stale)}
        self.pending=Some(receipt.clone());Ok(receipt)
    }
    fn classify(&self,receipt:&RendererProjectionAcknowledgement)->Result<RendererAckState>{
        if self.pending.as_ref()==Some(receipt){return Ok(RendererAckState::Pending)}
        if self.last_accepted.as_ref()==Some(receipt){return Ok(RendererAckState::AlreadyAccepted)}
        Err(AdapterError::Stale)
    }
    fn accepted(&mut self,receipt:&RendererProjectionAcknowledgement)->Result<()>{
        if self.pending.as_ref()!=Some(receipt){return Err(AdapterError::Stale)}
        self.last_accepted=self.pending.take();Ok(())
    }
}
struct Subscription{
    owner:ProjectionOwner,actor:LocalActorHandle,run:Uuid,sequence:Sequence,pending:Option<ProjectionFrame>,
    liveness:InboxLiveness,route:Option<DeliveryRoute>,renderer:RendererDeliveryLedger,
}
impl Drop for Subscription{fn drop(&mut self){self.liveness.retire();}}
impl Subscription{
    fn claim_route(&mut self,route:DeliveryRoute)->Result<()>{
        if self.route.is_some_and(|held|held!=route){return Err(AdapterError::Denied)}
        self.route=Some(route);Ok(())
    }
    fn binding(&self,id:ProjectionHandle)->Result<ProjectionBinding>{Ok(ProjectionBinding{subscription_id:id.0,run_id:self.run,generation:self.owner.generation.to_string(),provider:provider(self.owner.provider)?})}
    fn offer(&mut self,id:ProjectionHandle,d:Delivery)->Result<()>{
        if self.pending.is_some(){return Err(AdapterError::State)}
        let (s,outcome)=normalized(d);
        // Exactly normalized, already bounded text and tools; no raw provider
        // account, endpoint, payload, process/command arguments or model keys.
        if s.assistant_text.len()>MAX_STREAM||s.tools.len()>512{return Err(AdapterError::Limit)}
        let delivery=self.sequence.accept(s.session,s.run,self.run,s.sequence,outcome.is_some())?;
        let b=self.binding(id)?;
        self.pending=Some(ProjectionFrame{subscription_id:b.subscription_id,run_id:b.run_id,generation:b.generation,provider:b.provider,
            delivery_sequence:delivery,native_sequence:s.sequence,assistant_text:s.assistant_text,tools:s.tools.iter().map(tool).collect(),
            checkout_changes:s.checkout_changes,outcome});Ok(())
    }
    fn acknowledge(&mut self,sequence:u64)->Result<bool>{
        if self.pending.as_ref().is_none_or(|p|p.delivery_sequence!=sequence){return Err(AdapterError::Stale)}
        let terminal=self.pending.as_ref().is_some_and(|p|p.outcome.is_some());self.pending.take();Ok(terminal)
    }
}

/// A private native inbox delivery, not a renderer event or acknowledgment.
/// The exact owner is retained until native code accepts the frame for the
/// same current window. Dropping it leaves the manager mailbox untouched.
pub(super) struct NativeInboxDelivery{owner:ProjectionOwner,id:ProjectionHandle,frame:ProjectionFrame,liveness:InboxLiveness}
pub(super) struct NativeInboxAck{owner:ProjectionOwner,id:ProjectionHandle,sequence:u64,liveness:InboxLiveness}
impl NativeInboxDelivery{
    pub(super) fn accept(self,window:&WebviewWindow,current:&NativeContext)->Result<(ProjectionFrame,NativeInboxAck)>{
        if !self.liveness.live()||!self.owner.matches(current)||!verify_adapter_operation_window(window,self.owner.window,false)||!self.liveness.live(){return Err(AdapterError::Stale)}
        let ack=NativeInboxAck{owner:self.owner,id:self.id,sequence:self.frame.delivery_sequence,liveness:self.liveness};
        Ok((self.frame,ack))
    }
}

pub(super) struct ProjectionSubscriptions{active:BTreeMap<Uuid,Subscription>,issued:HashSet<Uuid>}
impl ProjectionSubscriptions{
    /// Exactly one native lifetime controller. It is not a renderer API.
    pub(super) fn new_native_once()->Result<Self>{
        static CREATED:AtomicBool=AtomicBool::new(false);
        if CREATED.swap(true,Ordering::AcqRel){return Err(AdapterError::State)}
        Ok(Self{active:BTreeMap::new(),issued:HashSet::new()})
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn subscribe<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,actor:LocalActorHandle,run:Uuid,
        window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<(ProjectionHandle,ProjectionBinding)>{
        if self.active.len()>=MAX_SUBSCRIPTIONS||self.issued.len()>=MAX_ISSUED{return Err(AdapterError::Limit)}
        let owner=ProjectionOwner::from_current(current)?;
        if run.is_nil()||self.active.values().any(|s|s.actor==actor){return Err(AdapterError::Stale)}
        host.verify_projection_target(actor,run,window,current,store,query,artifacts)?;
        let id=ProjectionHandle(new_id());
        if !self.issued.insert(id.0){return Err(AdapterError::Stale)}
        let liveness=InboxLiveness::new(host.projection_liveness(actor,current)?);
        host.bind_projection_subscriber(actor,run,id.0,window,current,store,query,artifacts)?;
        let row=Subscription{owner,actor,run,sequence:Sequence::default(),pending:None,liveness,route:None,renderer:RendererDeliveryLedger::default()};
        let binding=row.binding(id)?;self.active.insert(id.0,row);Ok((id,binding))
    }
    fn exact(&self,id:ProjectionHandle,window:&WebviewWindow,current:&NativeContext)->Result<&Subscription>{
        let row=self.active.get(&id.0).ok_or(AdapterError::Stale)?;
        if !row.liveness.live()||!row.owner.matches(current)||!verify_adapter_operation_window(window,row.owner.window,false){return Err(AdapterError::Stale)}
        Ok(row)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn pull<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,id:ProjectionHandle,
        window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Option<ProjectionFrame>>{
        let (actor,run,has_pending)={let row=self.exact(id,window,current)?;(row.actor,row.run,row.pending.is_some())};
        // Recheck actual native consent even when replaying an unacknowledged
        // frame. A foreign request never removes the rightful owner's slot.
        if has_pending{
            let held=match host.peek_projection_subscriber(actor,run,id.0,window,current,store,query,artifacts){Ok(value)=>value,Err(e)=>{if !host.contains_projection_actor(actor){self.active.remove(&id.0);}return Err(e)}};
            let expected=self.exact(id,window,current)?.pending.as_ref().ok_or(AdapterError::Stale)?.native_sequence;
            let observed=held.map(normalized).map(|(snapshot,_)|snapshot.sequence);
            if observed!=Some(expected){return Err(AdapterError::Stale)}
            return Ok(self.exact(id,window,current)?.pending.clone())
        }
        match host.peek_projection_subscriber(actor,run,id.0,window,current,store,query,artifacts){
            Ok(Some(delivery))=>{
                let row=self.active.get_mut(&id.0).ok_or(AdapterError::Stale)?;
                row.offer(id,delivery)?;
                Ok(self.exact(id,window,current)?.pending.clone())
            },
            Ok(None)=>Ok(None),
            Err(e)=>{if !host.contains_projection_actor(actor){self.active.remove(&id.0);}Err(e)}
        }
    }
    /// Send an affine pending delivery through a trusted native inbox only.
    /// No global Tauri event, callback, raw provider bytes or automatic ack.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn native_inbox<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,id:ProjectionHandle,
        window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Option<NativeInboxDelivery>>{
        self.exact(id,window,current)?;
        self.active.get_mut(&id.0).ok_or(AdapterError::Stale)?.claim_route(DeliveryRoute::Native)?;
        let Some(frame)=self.pull(host,id,window,current,store,query,artifacts)? else{return Ok(None)};
        let row=self.exact(id,window,current)?;
        Ok(Some(NativeInboxDelivery{owner:row.owner.clone(),id,frame,liveness:row.liveness.clone()}))
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn acknowledge_inbox<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,ack:NativeInboxAck,
        window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        if !ack.liveness.live()||!ack.owner.matches(current)||!verify_adapter_operation_window(window,ack.owner.window,false)||!ack.liveness.live(){return Err(AdapterError::Stale)}
        if self.exact(ack.id,window,current)?.route!=Some(DeliveryRoute::Native){return Err(AdapterError::Denied)}
        self.acknowledge_native_delivery(host,ack.id,ack.sequence,window,current,store,query,artifacts)
    }
    /// Packet preparation is observation only. Even a successfully queued
    /// Tauri channel send (or a vanished receiver) must not consume the
    /// native mailbox. The renderer route is exclusive for this subscription.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn renderer_packet<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,id:ProjectionHandle,
        window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Option<NativeRendererDelivery>>{
        self.exact(id,window,current)?;
        self.active.get_mut(&id.0).ok_or(AdapterError::Stale)?.claim_route(DeliveryRoute::Renderer)?;
        let Some(frame)=self.pull(host,id,window,current,store,query,artifacts)? else{return Ok(None)};
        self.exact(id,window,current)?;
        let row=self.active.get_mut(&id.0).ok_or(AdapterError::Stale)?;
        let acknowledgement=row.renderer.stage(&frame)?;
        let row=self.exact(id,window,current)?;
        Ok(Some(NativeRendererDelivery{owner:row.owner.clone(),liveness:row.liveness.clone(),
            packet:RendererProjectionPacket{frame,acknowledgement}}))
    }
    /// Only a separately authenticated native owner command may present the
    /// data-only acknowledgment. A renderer cannot manufacture NativeInputs.
    /// The underlying consent/current descriptor and mailbox are rechecked
    /// independently before consuming a matching delivery. Terminal ack
    /// retires the subscription; old/foreign tokens cannot resurrect it.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn acknowledge_renderer<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,id:ProjectionHandle,
        receipt:RendererProjectionAcknowledgement,window:&WebviewWindow,current:&NativeContext,
        store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        if !receipt.is_bounded(){return Err(AdapterError::Denied)}
        let (actor,run,state)={let row=self.exact(id,window,current)?;
            if row.route!=Some(DeliveryRoute::Renderer){return Err(AdapterError::Denied)}
            (row.actor,row.run,row.renderer.classify(&receipt)?)};
        if state==RendererAckState::AlreadyAccepted{
            // Idempotent retry while same subscription remains live, but
            // cannot silently accept after native scope/actor retirement.
            host.verify_projection_target(actor,run,window,current,store,query,artifacts)?;
            self.exact(id,window,current)?;
            return Ok(())
        }
        let sequence=receipt.delivery_sequence;
        self.acknowledge_native_delivery(host,id,sequence,window,current,store,query,artifacts)?;
        // Successful terminal acknowledgment removed the subscription.
        // No terminal tombstone capable of authenticating a stale window.
        if let Some(row)=self.active.get_mut(&id.0){row.renderer.accepted(&receipt)?;}
        Ok(())
    }
    /// Reconcile observer slots with the actual singleton owner and live
    /// actors. Coalesced close/reopen may never retain old-generation frames.
    pub(super) fn reconcile<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&LocalCuratedHost<T,G>,current:Option<Uuid>){
        self.active.retain(|_,row|Some(row.owner.window)==current&&row.liveness.live()&&host.contains_projection_actor(row.actor));
    }
    /// Called only after the exact selected native inbox accepted the frame.
    /// This is not a renderer receipt/display claim. A failed native delivery
    /// leaves the frame retained, including verified terminal.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn acknowledge_native_delivery<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,id:ProjectionHandle,sequence:u64,
        window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let (actor,run,native)={let row=self.exact(id,window,current)?;let frame=row.pending.as_ref().ok_or(AdapterError::Stale)?;
            if frame.delivery_sequence!=sequence{return Err(AdapterError::Stale)}(row.actor,row.run,frame.native_sequence)};
        if let Err(e)=host.acknowledge_projection_subscriber(actor,run,id.0,native,window,current,store,query,artifacts){if !host.contains_projection_actor(actor){self.active.remove(&id.0);}return Err(e)}
        if self.active.get_mut(&id.0).ok_or(AdapterError::Stale)?.acknowledge(sequence)?{self.active.remove(&id.0);}Ok(())
    }
    /// Local unsubscription drops only observation. No process cancellation,
    /// provider operation, successful terminal synthesis or ownership transfer.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn unsubscribe<T:Read+Write,G:OwnedLocalProcess>(&mut self,host:&mut LocalCuratedHost<T,G>,id:ProjectionHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let (actor,run)={let row=self.exact(id,window,current)?;(row.actor,row.run)};
        if let Err(e)=host.release_projection_subscriber(actor,run,id.0,window,current,store,query,artifacts){if !host.contains_projection_actor(actor){self.active.remove(&id.0);}return Err(e)}
        self.active.remove(&id.0);Ok(())
    }
    /// Native window retirement must be called with the same actual host
    /// generation as LocalCuratedHost::retire_window, which closes the manager inbox.
    pub(super) fn retire_window(&mut self,generation:Uuid){self.active.retain(|_,row|row.owner.window!=generation);}
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn native_inbox_delivery_liveness_rejects_retired_subscription_or_actor(){
        let actor=ActorProjectionLiveness::fixture();let current=InboxLiveness::new(actor.clone());let held=current.clone();
        assert!(held.live());current.retire();assert!(!held.live());
        let successor=InboxLiveness::new(actor.clone());let held2=successor.clone();assert!(held2.live());
        actor.retire_fixture();assert!(!held2.live());assert!(!successor.live());
    }
    #[test]
    fn renderer_projection_ack_ledger_exact_retry_no_send_ack_and_foreign_denied(){
        let mut ledger=RendererDeliveryLedger::default();
        let frame=ProjectionFrame{subscription_id:new_id(),run_id:new_id(),generation:"2".into(),provider:"pi",
            delivery_sequence:1,native_sequence:2,assistant_text:"bounded".into(),tools:Vec::new(),checkout_changes:None,outcome:Some("completed")};
        let a=ledger.stage(&frame).unwrap();assert!(a.is_bounded());
        let mut malformed=a.clone();malformed.nonce="x".repeat(128);assert!(!malformed.is_bounded());
        let mut malformed=a.clone();malformed.generation="00".into();assert!(!malformed.is_bounded());
        assert_eq!(ledger.stage(&frame).unwrap(),a);
        assert_eq!(ledger.classify(&a),Ok(RendererAckState::Pending)); // Send did not ack terminal.
        let mut foreign=a.clone();foreign.nonce=new_id().to_string();assert!(ledger.classify(&foreign).is_err());
        let mut foreign=a.clone();foreign.run_id=new_id().to_string();assert!(ledger.classify(&foreign).is_err());
        let mut foreign=a.clone();foreign.generation="3".into();assert!(ledger.classify(&foreign).is_err());
        let mut foreign=a.clone();foreign.native_sequence+=1;assert!(ledger.classify(&foreign).is_err());
        assert!(ledger.accepted(&foreign).is_err());
        assert_eq!(ledger.classify(&a),Ok(RendererAckState::Pending));
        ledger.accepted(&a).unwrap();assert_eq!(ledger.classify(&a),Ok(RendererAckState::AlreadyAccepted));
        assert!(ledger.stage(&frame).is_err());
        let mut next=frame.clone();next.delivery_sequence+=1;next.native_sequence+=1;next.outcome=None;
        let b=ledger.stage(&next).unwrap();assert_ne!(b,a);
        assert_eq!(ledger.classify(&a),Ok(RendererAckState::AlreadyAccepted));
        assert_eq!(ledger.classify(&b),Ok(RendererAckState::Pending));
        let serialized=serde_json::to_value(&b).unwrap();
        let mut extra=serialized.clone();extra["unknown"]=serde_json::json!(true);
        assert!(serde_json::from_value::<RendererProjectionAcknowledgement>(extra).is_err());
        assert_eq!(serde_json::from_value::<RendererProjectionAcknowledgement>(serialized).unwrap(),b);
    }
    #[test]
    fn exact_generation_run_sequence_and_terminal_are_monotonic(){
        let session=SessionHandle::test_mint();let other=SessionHandle::test_mint();let run=new_id();let mut s=Sequence::default();
        assert!(s.accept(session,new_id(),run,1,false).is_err());
        assert!(s.accept(session,run,run,0,false).is_err());
        assert_eq!(s.accept(session,run,run,2,false),Ok(1));
        assert!(s.accept(other,run,run,3,false).is_err());assert!(s.accept(session,run,run,2,false).is_err());
        assert_eq!(s.accept(session,run,run,4,true),Ok(2));
        assert!(s.accept(session,run,run,5,false).is_err());
    }
}
