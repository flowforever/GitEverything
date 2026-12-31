//! Broker-owned lifetime of an authenticated external adapter connection.
//!
//! This is a native controller, not an IPC endpoint. Its only admission
//! inputs are an affine external native consent and an independently
//! authenticated, single-use peer. There is no provider process launch,
//! renderer-created account, endpoint, identity, approval or key. The real
//! OS peer/current-context issuer and bounded transport controller remain
//! unavailable; an implementation must not substitute a fixture.
use super::*;
use crate::extensions::broker::capability_registry::{NativeAgentRunLatch,NativeAgentRunOwner,NativeAgentSignedValidity,NativeAgentStamp};
use super::super::super::super::host_context::HostContexts;
use std::collections::BTreeMap;
const MAX_CONNECTIONS:usize=16;
const MAX_TRANSPORTS:usize=128;

/// Only the native broker can mint a session handle, after actual attach.
/// Not serde-deserializable; never use a provider's reusable session ID as
/// an operation handle.
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub(super) struct SessionHandle(Uuid);
#[cfg(test)]
impl SessionHandle{pub(super) fn test_mint()->Self{Self(new_id())}}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
enum Life{Ready,Running(Uuid),Taken(Uuid)}
#[derive(Clone,PartialEq,Eq)]
struct Stamp{handle:SessionHandle,owner:Uuid,window:Uuid,connection:Uuid,account:Uuid,session:Uuid,transport:Uuid,scope:ExactScopeKey}
#[derive(Clone,PartialEq,Eq)]
struct ExactScopeKey{repo:String,worktree:String,base:String,head:String,generation:u64,package:String,provider:Provider}
impl Stamp{
    fn from_current(c:&NativeContext,transport:Uuid)->Result<Self>{
        let scope=&c.scope;let ctx=&scope.context;
        if [c.instance,c.window_generation,c.connection,c.account,c.session,transport].iter().any(Uuid::is_nil)||ctx.generation()==0{return Err(AdapterError::Denied)}
        Ok(Self{handle:SessionHandle(new_id()),owner:c.instance,window:c.window_generation,connection:c.connection,account:c.account,session:c.session,transport,
            scope:ExactScopeKey{repo:ctx.repository().into(),worktree:ctx.worktree().ok_or(AdapterError::Denied)?.into(),base:ctx.base().into(),
                head:ctx.head().into(),generation:ctx.generation(),package:scope.package.digest().into(),provider:scope.provider}})
    }
    fn same_owner_session(&self,other:&Self)->bool{
        self.owner==other.owner&&self.window==other.window&&self.connection==other.connection&&self.account==other.account&&self.session==other.session&&self.scope==other.scope
    }
    fn same_current(&self,current:&NativeContext)->bool{
        Self::from_current(current,self.transport).is_ok_and(|s|self.same_owner_session(&s))
    }
}
#[derive(Default)]
struct Registry{live:BTreeMap<Uuid,(Stamp,Life)>,used:HashSet<Uuid>,capability_runs:BTreeMap<Uuid,Arc<NativeAgentRunLatch>>}
impl Drop for Registry{
    fn drop(&mut self){for latch in self.capability_runs.values(){latch.retire();}}
}
impl Registry{
    /// Reserve transport before any provider bootstrap. An unsuccessful
    /// attach still consumes its transport identity; no automatic retry.
    fn reserve(&mut self,s:Stamp,replace:Option<SessionHandle>)->Result<()>{
        if self.live.len()>=MAX_CONNECTIONS||self.used.len()>=MAX_TRANSPORTS{return Err(AdapterError::Limit)}
        if self.used.contains(&s.transport)||self.live.contains_key(&s.handle.0){return Err(AdapterError::Stale)}
        // A resume reservation is not a fresh attach. Verify the exact old
        // owner/session/scope and consumed terminal before reserving a new
        // transport. The subsequent signed resume intent is independently
        // checked; neither a stale nor an unrelated handle may be replaced.
        if let Some(handle)=replace{
            let (old,life)=self.live.get(&handle.0).ok_or(AdapterError::Stale)?;
            if old.handle!=handle||!old.same_owner_session(&s)||!matches!(life,Life::Taken(_)){
                return Err(AdapterError::Stale)
            }
        }
        if self.live.values().any(|(old,life)|((old.owner==s.owner&&old.window==s.window&&old.connection==s.connection&&old.account==s.account)||old.same_owner_session(&s))&&
            !(replace==Some(old.handle)&&matches!(life,Life::Taken(_)))){return Err(AdapterError::State)}
        self.used.insert(s.transport);self.live.insert(s.handle.0,(s,Life::Ready));Ok(())
    }
    fn exact(&self,handle:SessionHandle,stamp:&Stamp)->Result<Life>{
        let (stored,life)=self.live.get(&handle.0).ok_or(AdapterError::Stale)?;
        if stored!=stamp||stored.handle!=handle{return Err(AdapterError::Stale)}
        Ok(*life)
    }
    fn start(&mut self,handle:SessionHandle,stamp:&Stamp,run:Uuid)->Result<()>{
        if run.is_nil()||self.exact(handle,stamp)?!=Life::Ready||self.capability_runs.contains_key(&handle.0){return Err(AdapterError::State)}
        self.live.get_mut(&handle.0).ok_or(AdapterError::Stale)?.1=Life::Running(run);
        self.capability_runs.insert(handle.0,Arc::new(NativeAgentRunLatch::new()));Ok(())
    }
    fn running(&self,handle:SessionHandle,stamp:&Stamp,run:Uuid)->Result<()>{
        if self.exact(handle,stamp)?!=Life::Running(run){return Err(AdapterError::Stale)} Ok(())
    }
    fn capability_latch(&self,handle:SessionHandle,stamp:&Stamp,run:Uuid)->Result<Arc<NativeAgentRunLatch>>{
        self.running(handle,stamp,run)?;
        self.capability_runs.get(&handle.0).cloned().ok_or(AdapterError::Stale)
    }
    fn revoke_capabilities(&mut self,handle:SessionHandle){
        if let Some(latch)=self.capability_runs.remove(&handle.0){latch.retire();}
    }
    fn finish(&mut self,handle:SessionHandle,stamp:&Stamp,run:Uuid)->Result<()>{
        self.running(handle,stamp,run)?;self.revoke_capabilities(handle);
        self.live.get_mut(&handle.0).ok_or(AdapterError::Stale)?.1=Life::Taken(run);Ok(())
    }
    fn retire(&mut self,handle:SessionHandle,stamp:&Stamp)->Result<()>{
        self.exact(handle,stamp)?;self.revoke_capabilities(handle);self.live.remove(&handle.0);Ok(())
    }
}

use crate::extensions::broker::harness_process::NativePeerDeadline;
struct Connection<T>{stamp:Stamp,transaction:NativeAdapterTransaction,peer:Option<AdapterPacketReceiver<T>>,
    index:OwnedSessions,file_observation:Option<(usize,Instant,Option<Vec<String>>)>,projection:ProjectionInbox,_deadline:NativePeerDeadline}
impl<T> Connection<T>{
    fn current(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()> where T:Read+Write{
        // Foreign handle/context/window must not retire the current owner.
        if !self.stamp.same_current(current)||&self.transaction.consent.context!=current||
            !verify_adapter_operation_window(window,self.stamp.window,false){return Err(AdapterError::Stale)}
        if let Some(peer)=self.peer.as_ref(){
            if !peer.matches_native_deadline(&self._deadline,self.stamp.window,self.transaction.transport.expires){return Err(AdapterError::Expired)}
        }
        self.transaction.revalidate(current,store,query,artifacts)
    }
    fn close(&mut self){self.transaction.disconnect();self.peer.take();}
}
impl<T> Drop for Connection<T>{fn drop(&mut self){self.close();}}

/// Host-only normalized events. No raw provider identifiers, account,
/// checkout path, transport endpoint, credential, command arguments or
/// absolute file path is returned. Text is exact user-authorized assistant
/// content from the verified native connection, not a plugin event source.
/// File progress is scoped Git difference, not tool causation.
#[derive(Clone)]
pub(super) struct TranscriptSnapshot{
    pub(super) session:SessionHandle,pub(super) run:Uuid,pub(super) sequence:u64,
    pub(super) assistant_text:String,pub(super) tools:Vec<ToolObservation>,
    pub(super) checkout_changes:Option<Vec<String>>,
}
#[derive(Clone)]
pub(super) struct CompletedSnapshot{
    pub(super) snapshot:TranscriptSnapshot,pub(super) outcome:Outcome,
    pub(super) model_usage:Option<Vec<AssistantMetadata>>,
}
#[derive(Clone)]
pub(super) enum Delivery{Pending(TranscriptSnapshot),Terminal(CompletedSnapshot)}
impl Delivery{
    fn sequence(&self)->u64{match self{Self::Pending(s)=>s.sequence,Self::Terminal(s)=>s.snapshot.sequence}}
    fn target(&self)->(SessionHandle,Uuid){
        let s=match self{Self::Pending(s)=>s,Self::Terminal(s)=>&s.snapshot};(s.session,s.run)
    }
}
/// One bounded host-owned slot: no raw provider frames, global event,
/// plugin callback or renderer-selected recipient. A foreign pull does not
/// consume the rightful owner's projection. Dropping Connection retires it.
#[derive(Default)]
struct ProjectionInbox{pending:Option<Delivery>,subscriber:Option<Uuid>}
impl ProjectionInbox{
    fn empty(&self)->bool{self.pending.is_none()}
    fn can_resume(&self,life:Life)->bool{self.empty()&&self.subscriber.is_none()&&matches!(life,Life::Taken(_))}
    fn check_binding(&self,id:Uuid)->Result<()>{if id.is_nil()||self.subscriber.is_some(){return Err(AdapterError::State)}Ok(())}
    fn check_subscriber(&self,id:Uuid)->Result<()>{if self.subscriber!=Some(id)||id.is_nil(){return Err(AdapterError::Stale)}Ok(())}
    fn check_pending(&self,handle:SessionHandle,run:Uuid,sequence:u64)->Result<()>{if self.pending.as_ref().is_none_or(|d|d.target()!=(handle,run)||d.sequence()!=sequence){return Err(AdapterError::Stale)}Ok(())}
    fn bind(&mut self,id:Uuid)->Result<()>{self.check_binding(id)?;self.subscriber=Some(id);Ok(())}
    fn peek(&self,handle:SessionHandle,run:Uuid,id:Uuid)->Result<Option<Delivery>>{
        self.check_subscriber(id)?;if self.pending.as_ref().is_some_and(|d|d.target()!=(handle,run)){return Err(AdapterError::Stale)}
        Ok(self.pending.clone())
    }
    fn acknowledge(&mut self,handle:SessionHandle,run:Uuid,id:Uuid,sequence:u64)->Result<()>{
        self.check_subscriber(id)?;self.check_pending(handle,run,sequence)?;
        let terminal=self.pending.as_ref().is_some_and(|d|matches!(d,Delivery::Terminal(_)));
        self.pending.take();if terminal{self.subscriber=None;}Ok(())
    }
    fn release(&mut self,id:Uuid)->Result<()>{self.check_subscriber(id)?;self.subscriber=None;Ok(())}
    fn put(&mut self,handle:SessionHandle,run:Uuid,delivery:Delivery)->Result<()>{
        if delivery.target()!=(handle,run)||run.is_nil(){return Err(AdapterError::Stale)}
        if self.pending.is_some(){return Err(AdapterError::State)}
        self.pending=Some(delivery);Ok(())
    }
    fn take(&mut self,handle:SessionHandle,run:Uuid)->Result<Option<Delivery>>{
        if self.subscriber.is_some(){return Err(AdapterError::State)}
        if self.pending.as_ref().is_some_and(|d|d.target()!=(handle,run)){return Err(AdapterError::Stale)}
        Ok(self.pending.take())
    }
}
fn normalized_snapshot<T>(connection:&Connection<T>,run:Uuid,changes:Option<Vec<String>>)->Result<TranscriptSnapshot>{
    let Phase::Running(r)=&connection.transaction.machine.phase else{return Err(AdapterError::Closed)};
    if r.id!=run||r.stream.len()>MAX_STREAM||r.tools.len()>512{return Err(AdapterError::Stale)}
    let text=std::str::from_utf8(&r.stream).map_err(|_|AdapterError::Protocol)?.to_owned();
    Ok(TranscriptSnapshot{session:connection.stamp.handle,run,sequence:connection.transaction.machine.sequence,
        assistant_text:text,tools:r.tools.clone(),checkout_changes:changes})
}
/// A single native actor owns the entire registry and connections. Exclusive
/// &mut operations serialize native approval, dispatch and receipt handling;
/// no mutex is held across await and no renderer can send a raw packet.
pub(super) struct SessionManager<T>{registry:Registry,connections:BTreeMap<Uuid,Connection<T>>}
impl<T:Read+Write> SessionManager<T>{
    pub(super) fn new()->Self{Self{registry:Registry::default(),connections:BTreeMap::new()}}
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn attach(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,
        consent:ExternalConsent,peer:AdapterPacketReceiver<T>,transport:Uuid,provider_session:String,expires:Instant,deadline:NativePeerDeadline)->Result<SessionHandle>{
        self.attach_inner(window,current,store,query,artifacts,consent,peer,transport,provider_session,expires,deadline,None,None)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    fn attach_inner(&mut self,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,
        consent:ExternalConsent,mut peer:AdapterPacketReceiver<T>,transport:Uuid,provider_session:String,expires:Instant,
        deadline:NativePeerDeadline,replace:Option<SessionHandle>,intent:Option<ResumeIntent>)->Result<SessionHandle>{
        if &consent.context!=current||!verify_adapter_operation_window(window,current.window_generation,true)||!peer.matches_native_deadline(&deadline,current.window_generation,expires){return Err(AdapterError::Denied)}
        let stamp=Stamp::from_current(current,transport)?;let handle=stamp.handle;
        self.registry.reserve(stamp.clone(),replace)?;
        let admitted=(||{
            let mut transaction=NativeAdapterTransaction::attach_authenticated(window,consent,&mut peer,transport,provider_session,expires,current,store,query,artifacts)?;
            if !verify_adapter_operation_window(window,stamp.window,false){transaction.disconnect();return Err(AdapterError::Stale)}
            if let Some(intent)=intent{transaction.accept_resume_target(current,store,query,artifacts,intent)?;}
            let index=transaction.new_owned_session_index(current,store,query,artifacts)?;
            Ok(Connection{stamp:stamp.clone(),transaction,peer:Some(peer),index,file_observation:None,projection:ProjectionInbox::default(),_deadline:deadline})
        })();
        match admitted{
            Ok(connection)=>{self.connections.insert(handle.0,connection);Ok(handle)},
            Err(e)=>{let _=self.registry.retire(handle,&stamp);Err(e)}
        }
    }
    fn lookup(&mut self,handle:SessionHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<&mut Connection<T>>{
        let stamp={
            let c=self.connections.get(&handle.0).ok_or(AdapterError::Stale)?;
            self.registry.exact(handle,&c.stamp)?;
            if !c.stamp.same_current(current)||&c.transaction.consent.context!=current||
                !verify_adapter_operation_window(window,c.stamp.window,false){return Err(AdapterError::Stale)}
            c.stamp.clone()
        };
        let check=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?.current(window,current,store,query,artifacts);
        if let Err(e)=check{self.retire_exact(handle,&stamp);return Err(e)}
        self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn request_send(&mut self,handle:SessionHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,text:&str)->Result<ActionId>{
        self.lookup(handle,window,current,store,query,artifacts)?.transaction.request_prompt_confirmation(window,current,store,query,artifacts,text)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn send_confirmed(&mut self,handle:SessionHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,action:ActionId,text:String)->Result<Uuid>{
        let (stamp,run,command)={
            let c=self.lookup(handle,window,current,store,query,artifacts)?;
            let (run,command)=c.transaction.begin_confirmed(window,current,store,query,artifacts,action,text)?;
            (c.stamp.clone(),run,command)
        };
        self.registry.start(handle,&stamp,run)?;
        let result={
            let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
            let peer=c.peer.as_mut().ok_or(AdapterError::Closed)?;
            c.transaction.dispatch_authenticated(window,current,store,query,artifacts,peer,run,command).await
        };
        if let Err(e)=result{self.retire_exact(handle,&stamp);return Err(e)}
        Ok(run)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn request_cancel(&mut self,handle:SessionHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<ActionId>{
        let c=self.lookup(handle,window,current,store,query,artifacts)?;
        c.transaction.request_abort_confirmation(window,current,store,query,artifacts,run)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn cancel_confirmed(&mut self,handle:SessionHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,action:ActionId)->Result<()>{
        let (stamp,command)={
            let c=self.lookup(handle,window,current,store,query,artifacts)?;
            let command=c.transaction.abort_confirmed(window,current,store,query,artifacts,action,run)?;
            (c.stamp.clone(),command)
        };
        self.registry.running(handle,&stamp,run)?;
        // Exact confirmed native cancel revokes capability work immediately;
        // it does not synthesize a provider terminal result.
        self.registry.revoke_capabilities(handle);
        let result={
            let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
            let peer=c.peer.as_mut().ok_or(AdapterError::Closed)?;
            c.transaction.dispatch_authenticated(window,current,store,query,artifacts,peer,run,command).await
        };
        if let Err(e)=result{self.retire_exact(handle,&stamp);return Err(e)}
        Ok(()) // dispatch only, never terminal cancellation
    }
    /// Receive at most one authenticated packet, then derive bounded native
    /// projection and, when actual terminal evidence exists, exact readback.
    /// Invoked by the native actor; I/O deadline authority is mandatory.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn receive_once(&mut self,handle:SessionHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Delivery>{
        let stamp=self.lookup(handle,window,current,store,query,artifacts)?.stamp.clone();
        self.registry.running(handle,&stamp,run)?;
        let result=self.receive_inner(handle,run,window,current,store,query,artifacts).await;
        match result{
            Ok(delivery)=>{
                if matches!(&delivery,Delivery::Terminal(_)){self.registry.finish(handle,&stamp,run)?;}
                Ok(delivery)
            },
            Err(e)=>{self.retire_exact(handle,&stamp);Err(e)}
        }
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    async fn receive_inner(&mut self,handle:SessionHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Delivery>{
        let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
        let peer=c.peer.as_mut().ok_or(AdapterError::Closed)?;
        c.transaction.receive_authenticated(window,current,store,query,artifacts,peer,run)?;
        let Phase::Running(r)=&c.transaction.machine.phase else{return Err(AdapterError::Closed)};
        let ready=r.readback.is_none()&&r.started&&r.prompt_ack&&!r.abort.is_some_and(|(_,ack)|!ack)&&
            match c.transaction.machine.binding.protocol{Protocol::Pi1120=>r.settled,Protocol::OpenCode232V2=>r.execution.is_some()};
        if ready{
            let command=c.transaction.readback(current,store,query,artifacts,run)?;
            c.transaction.dispatch_authenticated(window,current,store,query,artifacts,peer,run,command).await?;
        }
        // Avoid re-running Git status for each text delta. A relevant new tool
        // transition or verified terminal may refresh only the exact checkout.
        let Phase::Running(r)=&c.transaction.machine.phase else{return Err(AdapterError::Closed)};
        let tool_count=r.tools.len();let terminal=r.verified.is_some();
        let refresh=terminal||c.file_observation.as_ref().is_none_or(|(n,when,_)|*n!=tool_count&&when.elapsed()>=Duration::from_millis(500));
        if refresh{
            let changes=c.transaction.checkout_changes_during_run(current,store,query,artifacts,run).await?;
            c.file_observation=Some((tool_count,Instant::now(),changes));
        }
        let changes=c.file_observation.as_ref().and_then(|(_,_,paths)|paths.clone());
        // No publication after owner generation drift during the native I/O.

        c.current(window,current,store,query,artifacts)?;
        let snapshot=normalized_snapshot(c,run,changes)?;
        let Phase::Running(r)=&c.transaction.machine.phase else{return Err(AdapterError::Closed)};
        if let Some(outcome)=r.verified{
            let model_usage=if outcome==Outcome::Completed{Some(c.transaction.completed_model_usage(current,store,query,artifacts,run)?)}else{None};
            if outcome==Outcome::Completed{c.transaction.register_successful_session(current,store,query,artifacts,run,&mut c.index)?;}
            if c.transaction.publish_terminal(current,store,query,artifacts,run)?!=outcome{return Err(AdapterError::Protocol)}
            c.peer.take(); // consumed exact transport, no implicit reconnect
            c.current(window,current,store,query,artifacts)?;
            return c.transaction.consent.claim_current(window,current,store,query,artifacts,c.transaction.transport.expires,||Delivery::Terminal(CompletedSnapshot{snapshot,outcome,model_usage}))
        }
        c.transaction.consent.claim_current(window,current,store,query,artifacts,c.transaction.transport.expires,||Delivery::Pending(snapshot))
    }
    /// Native actor receives one already-authenticated packet into its
    /// single owner-bound mailbox. Backpressure stops further reads until the
    /// owning UI route pulls it. Neither packet acceptance nor a pending
    /// snapshot is a terminal result.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn receive_into_projection(&mut self,handle:SessionHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let stamp={
            let c=self.lookup(handle,window,current,store,query,artifacts)?;
            if !c.projection.empty(){return Err(AdapterError::State)}
            c.stamp.clone()
        };
        let delivery=self.receive_once(handle,run,window,current,store,query,artifacts).await?;
        let expected=if matches!(&delivery,Delivery::Terminal(_)){Life::Taken(run)}else{Life::Running(run)};
        if self.registry.exact(handle,&stamp)?!=expected{return Err(AdapterError::Stale)}
        self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?.projection.put(handle,run,delivery)
    }
    /// Native owner pulls normalized data only after a fresh exact
    /// generation/descriptor consent claim. No provider I/O or UI delivery
    /// under the owner/store locks; the return belongs to this exact caller.
    /// No raw account, provider session, transport or recipient identifier is
    /// accepted from renderer or guest code.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn take_projection(&mut self,handle:SessionHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Option<Delivery>>{
        let stamp=self.lookup(handle,window,current,store,query,artifacts)?.stamp.clone();
        let life=self.registry.exact(handle,&stamp)?;
        if life!=Life::Running(run)&&life!=Life::Taken(run){return Err(AdapterError::Stale)}
        let claimed={
            let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
            let expires=c.transaction.transport.expires;
            let inbox=&mut c.projection;
            if inbox.subscriber.is_some(){return Err(AdapterError::State)}
            c.transaction.consent.claim_current(window,current,store,query,artifacts,expires,||inbox.take(handle,run))
        };
        match claimed{Ok(value)=>value,Err(e)=>{self.retire_exact(handle,&stamp);Err(e)}}
    }
    /// Only the live native adapter run may supply the Agent capability
    /// owner proof. The exact original consent/window/transport is rechecked
    /// before minting an inert structural token; no issuer is created.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn prepare_capability_owner(&mut self,handle:SessionHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,
        store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,native_host:&HostContexts)->Result<NativeAgentRunOwner>{
        let stamp=self.lookup(handle,window,current,store,query,artifacts)?.stamp.clone();
        let latch=self.registry.capability_latch(handle,&stamp,run)?;
        let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
        let consent=&c.transaction.consent;
        let expires=c.transaction.transport.expires.min(consent._lease.expires);
        let policy=NativeAgentSignedValidity{expires,valid_from:consent.proof.valid_from,valid_until:consent.proof.valid_until};
        let native_stamp=NativeAgentStamp{session:stamp.session,account:stamp.account,window:stamp.window,run,session_epoch:stamp.connection};
        let binding=current.scope.context.clone();let watch=native_host.watch_window_generation();
        let claimed=c.transaction.consent.claim_current(window,current,store,query,artifacts,expires,||
            NativeAgentRunOwner::from_native_run(native_stamp,binding,latch,watch,policy));
        match claimed{Ok(value)=>value.map_err(|_|AdapterError::Denied),Err(e)=>{self.retire_exact(handle,&stamp);Err(e)}}
    }
    /// Revalidate an already attached native owner/run without consuming its
    /// one-slot normalized mailbox. Only the native projection actor uses this.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn verify_projection_target(&mut self,handle:SessionHandle,run:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let stamp=self.lookup(handle,window,current,store,query,artifacts)?.stamp.clone();
        let life=self.registry.exact(handle,&stamp)?;
        if life!=Life::Running(run)&&life!=Life::Taken(run){return Err(AdapterError::Stale)}
        Ok(())
    }
    /// Reserve the original inbox for one exact native subscription. Nothing
    /// is consumed until native delivery is explicitly acknowledged.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn bind_projection_subscriber(&mut self,handle:SessionHandle,run:Uuid,id:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        self.verify_projection_target(handle,run,window,current,store,query,artifacts)?;
        let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
        c.projection.check_binding(id)?;
        let stamp=c.stamp.clone();let expires=c.transaction.transport.expires;let inbox=&mut c.projection;
        let claimed=c.transaction.consent.claim_current(window,current,store,query,artifacts,expires,||inbox.bind(id));
        match claimed{Ok(value)=>value,Err(e)=>{self.retire_exact(handle,&stamp);Err(e)}}
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn peek_projection_subscriber(&mut self,handle:SessionHandle,run:Uuid,id:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<Option<Delivery>>{
        self.verify_projection_target(handle,run,window,current,store,query,artifacts)?;
        let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
        c.projection.check_subscriber(id)?;
        let stamp=c.stamp.clone();let expires=c.transaction.transport.expires;let inbox=&mut c.projection;
        let claimed=c.transaction.consent.claim_current(window,current,store,query,artifacts,expires,||inbox.peek(handle,run,id));
        match claimed{Ok(value)=>value,Err(e)=>{self.retire_exact(handle,&stamp);Err(e)}}
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn acknowledge_projection_subscriber(&mut self,handle:SessionHandle,run:Uuid,id:Uuid,sequence:u64,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        self.verify_projection_target(handle,run,window,current,store,query,artifacts)?;
        let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
        c.projection.check_subscriber(id)?;c.projection.check_pending(handle,run,sequence)?;
        let stamp=c.stamp.clone();let expires=c.transaction.transport.expires;let inbox=&mut c.projection;
        let claimed=c.transaction.consent.claim_current(window,current,store,query,artifacts,expires,||inbox.acknowledge(handle,run,id,sequence));
        match claimed{Ok(value)=>value,Err(e)=>{self.retire_exact(handle,&stamp);Err(e)}}
    }
    /// Releasing observation retains even an unacknowledged terminal frame in
    /// the original mailbox. A fresh, exact owner can subscribe again.
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn release_projection_subscriber(&mut self,handle:SessionHandle,run:Uuid,id:Uuid,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        self.verify_projection_target(handle,run,window,current,store,query,artifacts)?;
        let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
        c.projection.check_subscriber(id)?;
        let stamp=c.stamp.clone();let expires=c.transaction.transport.expires;let inbox=&mut c.projection;
        let claimed=c.transaction.consent.claim_current(window,current,store,query,artifacts,expires,||inbox.release(id));
        match claimed{Ok(value)=>value,Err(e)=>{self.retire_exact(handle,&stamp);Err(e)}}
    }
    /// Exact native owner retirement; never process cancellation or normal
    /// terminal proof. A foreign handle/window cannot retire another session.
    pub(super) fn close_owned(&mut self,handle:SessionHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<()>{
        let stamp=self.lookup(handle,window,current,store,query,artifacts)?.stamp.clone();
        self.retire_exact(handle,&stamp);Ok(())
    }
    /// Only the exact previous successful observed session can be resumed.
    /// The caller must already possess separately verified fresh native
    /// consent and peer for that session; this does not switch or start it.
    pub(super) fn request_resume(&mut self,handle:SessionHandle,window:&WebviewWindow,current:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>)->Result<ActionId>{
        let stamp=self.lookup(handle,window,current,store,query,artifacts)?.stamp.clone();
        let life=self.registry.exact(handle,&stamp)?;
        let c=self.connections.get_mut(&handle.0).ok_or(AdapterError::Stale)?;
        if !c.projection.can_resume(life){return Err(AdapterError::State)}
        let session=c.transaction.machine.binding.provider_session.clone();
        c.transaction.request_resume_confirmation(window,current,store,query,artifacts,&c.index,&session)
    }
    // Keep native owner, exact session/action and fresh registry/artifact proofs explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn resume_confirmed(&mut self,old:SessionHandle,window:&WebviewWindow,current:&NativeContext,fresh:&NativeContext,store:&Store,query:&DescriptorQuery<'_>,artifacts:&Artifacts<'_>,
        fresh_query:&DescriptorQuery<'_>,fresh_artifacts:&Artifacts<'_>,action:ActionId,consent:ExternalConsent,peer:AdapterPacketReceiver<T>,transport:Uuid,expires:Instant,deadline:NativePeerDeadline)->Result<SessionHandle>{
        let old_stamp=self.lookup(old,window,current,store,query,artifacts)?.stamp.clone();
        let life=self.registry.exact(old,&old_stamp)?;
        let (stamp,session,intent)={
            let c=self.connections.get_mut(&old.0).ok_or(AdapterError::Stale)?;
            if !c.projection.can_resume(life){return Err(AdapterError::State)}
            let session=c.transaction.machine.binding.provider_session.clone();
            let intent=c.transaction.confirm_resume(window,current,store,query,artifacts,&c.index,&session,action)?;
            (c.stamp.clone(),session,intent)
        };
        let next=self.attach_inner(window,fresh,store,fresh_query,fresh_artifacts,consent,peer,transport,session,expires,deadline,Some(old),Some(intent))?;
        self.retire_exact(old,&stamp);Ok(next)
    }
    fn retire_exact(&mut self,handle:SessionHandle,stamp:&Stamp){
        if self.registry.retire(handle,stamp).is_ok(){self.connections.remove(&handle.0);}
    }
    /// Exact native inbox orphan only. The sole host actor owns this opaque
    /// handle; no caller transport/session identifier or renderer authority.
    pub(super) fn retire_abandoned_session(&mut self,handle:SessionHandle){
        if let Some(stamp)=self.connections.get(&handle.0).map(|c|c.stamp.clone()){self.retire_exact(handle,&stamp);}
    }
    /// Host actor-only exact opaque-handle presence after a forwarded operation.
    /// No native context, renderer identifier or grant can be reconstructed here.
    pub(super) fn contains_exact_session(&self,handle:SessionHandle)->bool{
        self.connections.get(&handle.0).is_some_and(|c|self.registry.exact(handle,&c.stamp).is_ok())
    }
    /// Actual host window retirement only, not a user/renderer UUID input.
    pub(super) fn retire_window(&mut self,window_generation:Uuid){
        let rows:Vec<_>=self.connections.values().filter(|c|c.stamp.window==window_generation).map(|c|c.stamp.clone()).collect();
        for s in rows{self.retire_exact(s.handle,&s);}
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    fn stamp()->Stamp{Stamp{handle:SessionHandle(new_id()),owner:new_id(),window:new_id(),connection:new_id(),account:new_id(),session:new_id(),transport:new_id(),
        scope:ExactScopeKey{repo:"synthetic-repo".into(),worktree:"synthetic-linked".into(),base:"a".repeat(40),head:"b".repeat(40),generation:1,package:"c".repeat(64),provider:Provider::Pi}}}
    #[test]
    fn native_curated_projection_inbox_is_one_slot_and_exact_owner_run(){
        let a=stamp();let other=stamp();let run=new_id();let wrong=new_id();
        let pending=|handle,run,sequence|Delivery::Pending(TranscriptSnapshot{session:handle,run,sequence,assistant_text:"fixture".into(),tools:Vec::new(),checkout_changes:None});
        let mut m=ProjectionInbox::default();
        assert!(m.put(a.handle,run,pending(other.handle,run,1)).is_err());assert!(m.empty());
        m.put(a.handle,run,pending(a.handle,run,1)).unwrap();
        assert!(m.put(a.handle,run,pending(a.handle,run,2)).is_err());
        assert!(m.take(other.handle,run).is_err());assert!(m.take(a.handle,wrong).is_err());assert!(!m.empty());
        assert!(matches!(m.take(a.handle,run).unwrap(),Some(Delivery::Pending(_))));
        assert!(m.empty());assert!(m.take(a.handle,run).unwrap().is_none());
        let terminal=Delivery::Terminal(CompletedSnapshot{snapshot:TranscriptSnapshot{session:a.handle,run,sequence:2,assistant_text:"done".into(),tools:Vec::new(),checkout_changes:None},outcome:Outcome::Completed,model_usage:None});
        m.put(a.handle,run,terminal).unwrap();assert!(!m.can_resume(Life::Taken(run)));
        assert!(matches!(m.take(a.handle,run).unwrap(),Some(Delivery::Terminal(_))));assert!(m.take(a.handle,run).unwrap().is_none());
        assert!(m.can_resume(Life::Taken(run)));assert!(!m.can_resume(Life::Running(run)));assert!(!m.can_resume(Life::Ready));
    }
    #[test]
    fn native_curated_subscriber_terminal_is_not_drained_by_peek_or_unsubscribe(){
        let a=stamp();let run=new_id();let sub=new_id();let other=new_id();let mut inbox=ProjectionInbox::default();
        let terminal=Delivery::Terminal(CompletedSnapshot{snapshot:TranscriptSnapshot{session:a.handle,run,sequence:4,assistant_text:"done".into(),tools:Vec::new(),checkout_changes:None},outcome:Outcome::Completed,model_usage:None});
        inbox.bind(sub).unwrap();inbox.put(a.handle,run,terminal).unwrap();
        assert!(inbox.bind(other).is_err());assert!(inbox.peek(a.handle,run,other).is_err());
        assert!(inbox.take(a.handle,run).is_err());assert!(!inbox.can_resume(Life::Taken(run)));
        for _ in 0..2{assert!(matches!(inbox.peek(a.handle,run,sub).unwrap(),Some(Delivery::Terminal(_))));}
        assert!(inbox.acknowledge(a.handle,run,sub,3).is_err());assert!(inbox.release(other).is_err());
        inbox.release(sub).unwrap();assert!(!inbox.empty());assert!(!inbox.can_resume(Life::Taken(run)));
        inbox.bind(other).unwrap();inbox.acknowledge(a.handle,run,other,4).unwrap();
        assert!(inbox.can_resume(Life::Taken(run)));assert!(inbox.acknowledge(a.handle,run,other,4).is_err());
    }
    #[test]
    fn native_adapter_manager_registry_rejects_duplicate_send_foreign_run_and_transport_reuse(){
        let mut r=Registry::default();let s=stamp();let handle=s.handle;let run=new_id();
        r.reserve(s.clone(),None).unwrap();assert_eq!(r.exact(handle,&s),Ok(Life::Ready));
        let duplicate=Stamp{handle:SessionHandle(new_id()),transport:new_id(),..s.clone()};
        assert!(r.reserve(duplicate,None).is_err());
        r.start(handle,&s,run).unwrap();assert!(r.start(handle,&s,new_id()).is_err());
        assert!(r.running(handle,&s,new_id()).is_err());
        let foreign=Stamp{scope:ExactScopeKey{repo:"foreign".into(),..s.scope.clone()},..s.clone()};
        assert!(r.retire(handle,&foreign).is_err());r.running(handle,&s,run).unwrap();
        r.finish(handle,&s,run).unwrap();assert!(r.running(handle,&s,run).is_err());
        let next=Stamp{handle:SessionHandle(new_id()),transport:new_id(),..s.clone()};
        r.reserve(next.clone(),Some(handle)).unwrap();r.retire(handle,&s).unwrap();
        assert!(r.finish(handle,&s,run).is_err());assert_eq!(r.exact(next.handle,&next),Ok(Life::Ready));
        assert!(r.reserve(Stamp{handle:SessionHandle(new_id()),..s},None).is_err());
    }
    #[test]
    fn native_adapter_manager_resume_reservation_requires_exact_taken_owner_before_consuming_transport(){
        let mut r=Registry::default();let s=stamp();let handle=s.handle;let run=new_id();
        r.reserve(s.clone(),None).unwrap();
        let next=Stamp{handle:SessionHandle(new_id()),transport:new_id(),..s.clone()};
        assert!(r.reserve(next.clone(),Some(handle)).is_err());
        r.start(handle,&s,run).unwrap();
        assert!(r.reserve(next.clone(),Some(handle)).is_err());
        r.finish(handle,&s,run).unwrap();
        let variants=[
            Stamp{owner:new_id(),..next.clone()},Stamp{window:new_id(),..next.clone()},
            Stamp{connection:new_id(),..next.clone()},Stamp{account:new_id(),..next.clone()},
            Stamp{session:new_id(),..next.clone()},
            Stamp{scope:ExactScopeKey{worktree:"foreign".into(),..next.scope.clone()},..next.clone()},
            Stamp{scope:ExactScopeKey{generation:2,..next.scope.clone()},..next.clone()},
        ];
        for foreign in variants{
            assert!(r.reserve(foreign,Some(handle)).is_err());
            assert!(!r.used.contains(&next.transport));
            assert_eq!(r.exact(handle,&s),Ok(Life::Taken(run)));
        }
        assert!(r.reserve(next.clone(),Some(SessionHandle(new_id()))).is_err());
        assert!(!r.used.contains(&next.transport));
        r.reserve(next.clone(),Some(handle)).unwrap();
        assert_eq!(r.exact(next.handle,&next),Ok(Life::Ready));
        assert_eq!(r.exact(handle,&s),Ok(Life::Taken(run)));
        r.retire(handle,&s).unwrap();
        assert!(r.reserve(Stamp{handle:SessionHandle(new_id()),transport:new_id(),..next.clone()},Some(handle)).is_err());
    }
    #[test]
    fn native_adapter_manager_ledger_rejects_foreign_window_owner_checkout_and_session(){
        let mut r=Registry::default();let s=stamp();r.reserve(s.clone(),None).unwrap();
        let variations=[
            Stamp{owner:new_id(),..s.clone()},Stamp{window:new_id(),..s.clone()},Stamp{connection:new_id(),..s.clone()},
            Stamp{account:new_id(),..s.clone()},Stamp{session:new_id(),..s.clone()},Stamp{transport:new_id(),..s.clone()},
            Stamp{scope:ExactScopeKey{worktree:"foreign".into(),..s.scope.clone()},..s.clone()},
            Stamp{scope:ExactScopeKey{generation:2,..s.scope.clone()},..s.clone()},
        ];
        for v in variations{assert!(r.exact(s.handle,&v).is_err());assert!(r.retire(s.handle,&v).is_err());}
        assert_eq!(r.exact(s.handle,&s),Ok(Life::Ready));r.retire(s.handle,&s).unwrap();assert!(r.exact(s.handle,&s).is_err());
    }

    #[test]
    fn native_adapter_capability_latch_retires_on_cancel_terminal_close_and_registry_drop(){
        let mut registry=Registry::default();let row=stamp();let run=new_id();let handle=row.handle;
        registry.reserve(row.clone(),None).unwrap();registry.start(handle,&row,run).unwrap();
        let latch=registry.capability_latch(handle,&row,run).unwrap();assert!(latch.live());
        assert!(registry.capability_latch(handle,&row,new_id()).is_err());
        registry.revoke_capabilities(handle);assert!(!latch.live());assert!(registry.capability_latch(handle,&row,run).is_err());
        registry.finish(handle,&row,run).unwrap();registry.retire(handle,&row).unwrap();
        let row=stamp();let handle=row.handle;let run=new_id();
        registry.reserve(row.clone(),None).unwrap();registry.start(handle,&row,run).unwrap();
        let terminal=registry.capability_latch(handle,&row,run).unwrap();registry.finish(handle,&row,run).unwrap();assert!(!terminal.live());
        registry.retire(handle,&row).unwrap();
        let row=stamp();let handle=row.handle;let run=new_id();
        registry.reserve(row.clone(),None).unwrap();registry.start(handle,&row,run).unwrap();
        let closed=registry.capability_latch(handle,&row,run).unwrap();registry.retire(handle,&row).unwrap();assert!(!closed.live());
        let row=stamp();let handle=row.handle;let run=new_id();
        registry.reserve(row.clone(),None).unwrap();registry.start(handle,&row,run).unwrap();
        let dropped=registry.capability_latch(handle,&row,run).unwrap();drop(registry);assert!(!dropped.live());
    }
}
