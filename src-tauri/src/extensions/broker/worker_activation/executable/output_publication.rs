//! Native one-shot typed output publication for the exact executable
//! operation/slot. Never a guest ViewModel, callback, IPC or capability.
//! The production contribution snapshot/owner/permission issuer is still
//! deliberately uninhabited. Fixtures exercise the same validation/state
//! machine without making synthetic bytes available to product consumers.
use super::*;
use serde::Serialize;
const REQUEST_SIZE:usize=81;
const RESPONSE_SIZE:usize=82;
const MAX_TOTAL:u32=4096;
const REQUEST:&[u8;8]=b"GEWTST1Q";
const RESPONSE:&[u8;8]=b"GEWTST1R";

fn hex(bytes:&[u8])->String{bytes.iter().map(|b|format!("{b:02x}")).collect()}
fn head_bytes(head:&str)->Result<(u8,[u8;32])>{
    if !matches!(head.len(),40|64)||!head.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f')){return Err(Error::Denied);}
    let mut out=[0;32];
    for(i,pair)in head.as_bytes().as_chunks::<2>().0.iter().enumerate(){out[i]=u8::from_str_radix(std::str::from_utf8(pair).map_err(|_|Error::Denied)?,16).map_err(|_|Error::Denied)?;}
    if out==[0;32]{return Err(Error::Denied);}Ok(((head.len()/2)as u8,out))
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct Snapshot{call:[u8;16],head_len:u8,head:[u8;32],generation:u64,counts:[u32;4],expires:Option<Instant>,revision:Option<Uuid>}
impl Snapshot{
    /// Only the exact native receipt consumed by the independently approved
    /// target may mint a new typed request. HEAD-only operations cannot be
    /// repurposed; caller must create a new wire run using this exact call.
    fn from_native(receipt:crate::extensions::broker::harness_selection::host_context::live_target::status_capture::NativeStatusSnapshot)->Result<NativeStatusRequest>{
        let(call,revision,context,counts,expires)=receipt.into_parts();
        let(len,head)=head_bytes(context.head())?;
        let snapshot=Self{call,head_len:len,head,generation:context.generation(),counts,expires:Some(expires),revision:Some(revision)};
        if revision.is_nil()||Instant::now()>=expires||snapshot.call==[0;16]||snapshot.counts.iter().try_fold(0u32,|sum,c|sum.checked_add(*c)).ok_or(Error::Bounds)?>MAX_TOTAL{return Err(Error::Bounds);}
        if context.worktree().is_none()||context.mr().is_some(){return Err(Error::Denied);}
        let input=snapshot.request();let digest=sha(&input);
        Ok(NativeStatusRequest{snapshot,context,input,digest})
    }
    fn valid(&self,scope:&VerifiedContext,run:WireIdentity)->Result<()>{
        let(len,head)=head_bytes(scope.head())?;
        if scope.worktree().is_none()||scope.mr().is_some()||self.call!=run.run||self.call==[0;16]||
            self.head_len!=len||self.head!=head||self.generation!=scope.generation()||self.generation==0||self.expires.is_some_and(|t|Instant::now()>=t){return Err(Error::Denied);}
        if self.counts.into_iter().try_fold(0u32,|sum,c|sum.checked_add(c)).ok_or(Error::Bounds)?>MAX_TOTAL{return Err(Error::Bounds);}
        Ok(())
    }
    fn request(&self)->[u8;REQUEST_SIZE]{
        let mut out=[0;REQUEST_SIZE];out[..8].copy_from_slice(REQUEST);out[8..24].copy_from_slice(&self.call);out[24]=self.head_len;
        out[25..57].copy_from_slice(&self.head);out[57..65].copy_from_slice(&self.generation.to_be_bytes());
        for(i,count)in self.counts.iter().enumerate(){let at=65+i*4;out[at..at+4].copy_from_slice(&count.to_be_bytes());}out
    }
    fn status(&self)->(&'static str,u8){
        if self.counts[3]>0{("conflicted",2)}else if self.counts[..3].iter().any(|c|*c>0){("dirty",1)}else{("clean",0)}
    }
    // Exact reference contract: result must echo all original snapshot bytes
    // and match independently derived status; never deserialize guest JSON.
    fn verify_output(&self,raw:&[u8])->Result<()>{
        if raw.len()!=RESPONSE_SIZE{return Err(Error::Bounds);}
        let request=self.request();
        if &raw[..8]!=RESPONSE||raw[8..REQUEST_SIZE]!=request[8..]||raw[REQUEST_SIZE]!=self.status().1{return Err(Error::InvalidFrame);}
        Ok(())
    }
}

/// New operation input, not an authorization or renderer-supplied payload.
pub(super) struct NativeStatusRequest{snapshot:Snapshot,context:VerifiedContext,input:[u8;REQUEST_SIZE],digest:[u8;32]}
impl NativeStatusRequest{
    pub(super) fn from_native(receipt:crate::extensions::broker::harness_selection::host_context::live_target::status_capture::NativeStatusSnapshot)->Result<Self>{Snapshot::from_native(receipt)}
    pub(super) fn abi2_binding(&self)->Option<(Uuid,Uuid,Instant)>{
        Some((Uuid::from_bytes(self.snapshot.call),self.snapshot.revision?,self.snapshot.expires?))
    }
    pub(super) fn context(&self)->&VerifiedContext{&self.context}
    pub(super) fn digest(&self)->[u8;32]{self.digest}
    pub(super) fn input(&self)->&[u8]{&self.input}
    pub(super) fn consistent(&self)->bool{sha(&self.input)==self.digest&&self.input==self.snapshot.request()}
    pub(super) fn verify_output(&self,raw:&[u8])->Result<()>{self.snapshot.verify_output(raw)}
    pub(super) fn summary(&self)->([u32;4], &'static str){(self.snapshot.counts,self.snapshot.status().0)}
    #[cfg(test)]
    pub(super) fn fixture(context:VerifiedContext,call:Uuid,revision:Uuid,counts:[u32;4],expires:Instant)->Self{
        let(head_len,head)=head_bytes(context.head()).unwrap();
        let snapshot=Snapshot{call:*call.as_bytes(),head_len,head,generation:context.generation(),counts,expires:Some(expires),revision:Some(revision)};
        let input=snapshot.request();let digest=sha(&input);Self{snapshot,context,input,digest}
    }
}

// Only the future authenticated owner/permission/contribution resolver can
// supply a production slot approval. There is no public or release fixture.
enum SlotApproval{
    #[allow(dead_code)] Production(MissingProductionAuthority),
    #[cfg(test)] Fixture,
}
impl SlotApproval{
    fn permits(&self)->bool{
        #[cfg(test)]{matches!(self,Self::Fixture)}
        #[cfg(not(test))]{false}
    }
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct SlotKey{gate:Uuid,slot:Uuid,revision:Option<Uuid>}
struct Bound{
    key:SlotKey,stamp:Stamp,operation:SessionKey,context:VerifiedContext,snapshot:Snapshot,
    signal:Arc<OperationSignal>,deadline:Instant,phase:Phase,
}
// The ready state owns the exact publication proof directly; retain its affine ownership.
#[allow(clippy::large_enum_variant)]
enum Phase{Awaiting,Ready(PublishedWorktreeStatus)}
impl Bound{
    fn owns(&self,key:SlotKey,op:&ExecutableOperation<'_>)->bool{
        self.key==key&&self.stamp==op.stamp&&self.operation==op.key&&self.context==op.scope&&
            Arc::ptr_eq(&self.signal,&op.signal)&&!self.signal.is_cancelled()&&Instant::now()<self.deadline
    }
}
/// Native-owned single slot. Lock order is registry → operation → slot;
/// retirement only sets the existing atomic signal, never invokes a callback.
pub(super) struct PublicationGate{identity:Uuid,slot:Mutex<Option<Bound>>}
impl Default for PublicationGate{
    fn default()->Self{Self{identity:Uuid::new_v4(),slot:Mutex::new(None)}}
}
impl PublicationGate{
    fn bind(&self,op:&ExecutableOperation<'_>,snapshot:Snapshot,approval:SlotApproval)->Result<SlotKey>{
        if !approval.permits(){return Err(Error::Denied);}
        snapshot.valid(&op.scope,op.key.run.wire)?;
        if sha(&snapshot.request())!=op.key.run.wire.input{return Err(Error::Denied);}
        op.current(op.key,&op.scope,|state|{
            if !matches!(state,Lifecycle::Prepared(_)){return Err(Error::State);}
            let mut slot=self.slot.lock().map_err(|_|Error::State)?;
            if slot.as_ref().is_some_and(|b|!b.signal.is_cancelled()&&Instant::now()<b.deadline){return Err(Error::State);}
            if let Some(old)=slot.take(){old.signal.cancel();}
            let key=SlotKey{gate:self.identity,slot:Uuid::new_v4(),revision:snapshot.revision};
            *slot=Some(Bound{key,stamp:op.stamp.clone(),operation:op.key,context:op.scope.clone(),snapshot,
                signal:Arc::clone(&op.signal),deadline:snapshot.expires.map_or(op.deadline,|t|t.min(op.deadline)),phase:Phase::Awaiting});
            Ok(key)
        })
    }
    fn publish(&self,op:&ExecutableOperation<'_>,key:SlotKey,raw:HostTransformResult)->Result<()>{
        op.current(op.key,&op.scope,|state|{
            if !matches!(state,Lifecycle::Taken){return Err(Error::State);}
            let mut slot=self.slot.lock().map_err(|_|Error::State)?;
            let bound=slot.as_mut().filter(|b|b.owns(key,op)).ok_or(Error::Stale)?;
            if !matches!(&bound.phase,Phase::Awaiting){return Err(Error::State);}
            let verified=raw.session==bound.operation.session&&raw.run==bound.operation.run.nonce&&
                raw.context==bound.context&&raw.registry_epoch==bound.stamp.epoch&&raw.installed==bound.stamp.identity&&
                raw.sequence==1&&raw.result.status==WorkerStatus::Ok;
            if !verified{bound.signal.cancel();*slot=None;return Err(Error::Denied);}
            if let Err(e)=bound.snapshot.verify_output(&raw.result.output){bound.signal.cancel();*slot=None;return Err(e);}
            bound.phase=Phase::Ready(PublishedWorktreeStatus::new(bound)?);Ok(())
        })
    }
    /// One-shot host take rechecks the exact still-current operation and
    /// registry *after* normalized publication. No user/guest callback is
    /// executed here. A production renderer bridge is not activated.
    fn take(&self,op:&ExecutableOperation<'_>,key:SlotKey)->Result<PublishedWorktreeStatus>{
        op.current(op.key,&op.scope,|state|{
            if !matches!(state,Lifecycle::Taken){return Err(Error::State);}
            let mut slot=self.slot.lock().map_err(|_|Error::State)?;
            if !slot.as_ref().is_some_and(|b|b.owns(key,op)&&matches!(&b.phase,Phase::Ready(_))){return Err(Error::Stale);}
            match slot.take().ok_or(Error::Stale)?.phase{Phase::Ready(result)=>Ok(result),Phase::Awaiting=>Err(Error::State)}
        })
    }
    /// Actual prepared-target recheck before native binding/projection. No
    /// production SlotApproval can be constructed yet, so this remains
    /// closed even if target selection or a standalone Worker succeeds.
    async fn bind_native(&self,window:&tauri::WebviewWindow,target:&crate::extensions::broker::harness_selection::host_context::live_target::WorkerTargetLease,
        op:&ExecutableOperation<'_>,snapshot:Snapshot,approval:SlotApproval)->Result<SlotKey>{
        if !approval.permits()||target.context()!=&op.scope{return Err(Error::Denied);}
        target.recheck(window).await.map_err(|_|Error::Stale)?;
        target.with_current_publication(snapshot.revision.ok_or(Error::Denied)?,||self.bind(op,snapshot,approval)).map_err(|_|Error::Stale)?
    }
    async fn publish_native(&self,window:&tauri::WebviewWindow,target:&crate::extensions::broker::harness_selection::host_context::live_target::WorkerTargetLease,
        op:&ExecutableOperation<'_>,key:SlotKey,raw:HostTransformResult)->Result<()>{
        if target.context()!=&op.scope{return Err(Error::Denied);}
        target.recheck(window).await.map_err(|_|Error::Stale)?;
        target.with_current_publication(key.revision.ok_or(Error::Denied)?,||self.publish(op,key,raw)).map_err(|_|Error::Stale)?
    }
    async fn take_native(&self,window:&tauri::WebviewWindow,target:&crate::extensions::broker::harness_selection::host_context::live_target::WorkerTargetLease,
        op:&ExecutableOperation<'_>,key:SlotKey)->Result<PublishedWorktreeStatus>{
        if target.context()!=&op.scope{return Err(Error::Denied);}
        target.recheck(window).await.map_err(|_|Error::Stale)?;
        target.with_current_publication(key.revision.ok_or(Error::Denied)?,||self.take(op,key)).map_err(|_|Error::Stale)?
    }
    fn revoke(&self,key:SlotKey)->Result<()>{
        let mut slot=self.slot.lock().map_err(|_|Error::State)?;
        if !slot.as_ref().is_some_and(|b|b.key==key){return Err(Error::Stale);}
        if let Some(b)=slot.take(){b.signal.cancel();}Ok(())
    }
    pub(super) fn retire_context(&self){
        if let Ok(mut slot)=self.slot.lock(){if let Some(b)=slot.take(){b.signal.cancel();}}
    }
}
/// Exact native projection matching CoreWorktreeStatusResult. All labels,
/// table types, navigation and actions remain host-owned; no raw guest bytes
/// or arbitrary callback is serializable.
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
struct PublishedWorktreeStatus{
    installed:IdentityProjection,context:ContextProjection,registry_epoch:String,
    session:String,run:String,sequence:u32,summary:SummaryProjection,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
struct IdentityProjection{
    id:String,publisher:String,version:String,package_digest:String,component_digest:String,
    source_lock_digest:String,source_locator_digest:String,resolved_material_digest:String,
    app_source_version:String,app_bundle_version:String,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
struct ContextProjection{
    repository:String,worktree:String,mr:Option<()>,base:String,head:String,generation:String,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
struct SummaryProjection{snapshot:SnapshotProjection,status:&'static str}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
struct SnapshotProjection{call:String,head:String,generation:String,staged:u32,unstaged:u32,untracked:u32,conflicted:u32}
impl PublishedWorktreeStatus{
    fn new(bound:&Bound)->Result<Self>{
        let i=&bound.stamp.identity;let c=&bound.context;let s=bound.snapshot;
        Ok(Self{installed:IdentityProjection{id:i.id.clone(),publisher:i.publisher.clone(),version:i.version.clone(),
            package_digest:hex(&i.package_digest),component_digest:hex(&i.component_digest),source_lock_digest:hex(&i.source_lock_digest),
            source_locator_digest:hex(&i.source_locator_digest),resolved_material_digest:hex(&i.resolved_material_digest),
            app_source_version:i.app_source_version.clone(),app_bundle_version:i.app_bundle_version.clone()},
            context:ContextProjection{repository:c.repository().into(),worktree:c.worktree().ok_or(Error::Denied)?.into(),mr:None,
                base:c.base().into(),head:c.head().into(),generation:c.generation().to_string()},
            registry_epoch:bound.stamp.epoch.to_string(),session:bound.operation.session.to_string(),run:bound.operation.run.nonce.to_string(),sequence:1,
            summary:SummaryProjection{snapshot:SnapshotProjection{call:hex(&s.call),head:c.head().into(),generation:s.generation.to_string(),
                staged:s.counts[0],unstaged:s.counts[1],untracked:s.counts[2],conflicted:s.counts[3]},status:s.status().0}})
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::component_snapshot::verified_executable_fixture;
    fn setup()->(ExecutableRegistry,Stamp,VerifiedContext){
        let registry=ExecutableRegistry::new();
        let stamp=registry.install(ApprovedInstall{snapshot:verified_executable_fixture(1,COMPONENT_MAGIC.to_vec()),authority:InstallAuthority::Fixture}).unwrap();
        let ctx=VerifiedContext::verified("repo-fixture".into(),Some("wt-fixture".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
        (registry,stamp,ctx)
    }
    fn fixture_operation<'a>(registry:&'a ExecutableRegistry,stamp:&Stamp,ctx:&VerifiedContext,counts:[u32;4])->(ExecutableOperation<'a>,Snapshot){
        let run=*Uuid::new_v4().as_bytes();let (head_len,head)=head_bytes(ctx.head()).unwrap();
        let snapshot=Snapshot{call:run,head_len,head,generation:ctx.generation(),counts,expires:None,revision:None};
        let input=snapshot.request().to_vec();
        let component=registry.with_current(stamp,|row|Ok(sha(row.snapshot.component()))).unwrap();
        let key=SessionKey{session:Uuid::new_v4(),run:OperationKey{nonce:Uuid::new_v4(),wire:WireIdentity{
            run,generation:*Uuid::new_v4().as_bytes(),component,input:sha(&input)}}};
        let worker=WorkerPins{worker_digest:sha(b"synthetic worker"),deployment_digest:sha(b"synthetic deployment")};
        let approval=ApprovedOperation{stamp:stamp.clone(),scope:ctx.clone(),key,input:input.into_boxed_slice(),expires:Instant::now()+Duration::from_secs(5),worker,consent:Consent::SyntheticFixture};
        let launch=ExecutableLaunch{key,stamp:stamp.clone(),scope:ctx.clone(),pipe:Uuid::new_v4(),worker,authority:PrivateLaunch::SyntheticFixture};
        (prepare(registry,approval,launch).unwrap(),snapshot)
    }
    fn data(snapshot:&Snapshot)->Vec<u8>{
        let mut result=snapshot.request().to_vec();result[..8].copy_from_slice(RESPONSE);result.push(snapshot.status().1);result
    }
    fn result(op:&ExecutableOperation<'_>,bytes:&[u8])->HostTransformResult{
        op.dispatch(op.key,&op.scope).unwrap();
        let mut raw=Vec::from(RESPONSE_MAGIC.as_slice());op.key.run.wire.write(&mut raw);raw.push(0);raw.extend((bytes.len()as u32).to_be_bytes());raw.extend(bytes);
        op.complete(op.key,&op.scope,ExecutableCompletion{key:op.key,pipe:op.pipe,worker:op.worker,raw,cleanup:TerminalCleanup::SyntheticReapedPrivatePipe}).unwrap();
        op.take_result(op.key,&op.scope).unwrap()
    }
    // Non-production synthetic full coordinator. It joins the actual
    // durable stamp, immutable Core operation, existing frame codec and
    // typed publication gate without an OS launch, guest or production
    // authority. Fixed fixture receipts are deliberately local test values.
    #[derive(Clone,Copy,PartialEq,Eq)]
    struct FixtureLaunchIdentity{key:SessionKey,pipe:Uuid,worker:WorkerPins,nonce:Uuid}
    #[derive(Clone,Copy,Debug,PartialEq,Eq)]
    enum FixturePhase{Prepared,Held,Ready,Awaiting,TerminalReaped,Published,Taken,RevokedNeedsCleanup,RevokedClean}
    struct FixtureCoordinator<'a,'r>{
        store:&'a crate::extensions::registry::Store,
        durable:crate::extensions::registry::executable_quarantine::QuarantineStamp,
        op:&'a ExecutableOperation<'r>,gate:PublicationGate,slot:SlotKey,launch:FixtureLaunchIdentity,phase:FixturePhase,
    }
    impl<'a,'r> FixtureCoordinator<'a,'r>{
        fn new(store:&'a crate::extensions::registry::Store,exact:&crate::extensions::registry::executable_quarantine::Exact,
            op:&'a ExecutableOperation<'r>,snapshot:Snapshot)->Result<Self>{
            let durable=store.with_current_quarantine(exact,|p,stamp,bundle|{
                let id=p.verified_current(bundle)?.revalidate().map_err(|_|crate::extensions::invalid("Fixture immutable bytes unavailable."))?;
                if id!=op.stamp.identity{return Err(crate::extensions::invalid("Fixture identity changed."));}
                Ok(stamp)
            }).map_err(|_|Error::Stale)?;
            let gate=PublicationGate::default();let slot=gate.bind(op,snapshot,SlotApproval::Fixture)?;
            let launch=FixtureLaunchIdentity{key:op.key,pipe:op.pipe,worker:op.worker,nonce:Uuid::new_v4()};
            Ok(Self{store,durable,op,gate,slot,launch,phase:FixturePhase::Prepared})
        }
        fn current<T>(&self,context:&VerifiedContext,action:impl FnOnce()->Result<T>)->Result<T>{
            // Bounded native transitions only while the exact durable row
            // is held: legacy Store -> quarantine epoch -> registry -> op
            // -> publication slot. Never an actual pipe/OS send under lock.
            self.store.with_current_quarantine(self.durable.exact(),|p,stamp,bundle|{
                let id=p.verified_current(bundle)?.revalidate().map_err(|_|crate::extensions::invalid("Fixture immutable bytes unavailable."))?;
                if stamp!=self.durable||id!=self.op.stamp.identity||context!=&self.op.scope||self.op.cancel_requested(){
                    return Err(crate::extensions::invalid("Fixture operation stale."));
                }
                Ok(action())
            }).map_err(|_|Error::Stale)?
        }
        fn hold(&mut self,pin:FixtureLaunchIdentity,context:&VerifiedContext)->Result<()>{
            if pin!=self.launch{return Err(Error::Denied);}
            if self.phase!=FixturePhase::Prepared{return Err(Error::State);}
            if let Err(e)=self.current(context,||self.op.current(self.op.key,context,|_|Ok(()))){self.cancel()?;return Err(e);}
            self.phase=FixturePhase::Held;Ok(())
        }
        fn ready(&mut self,pin:FixtureLaunchIdentity,marker:&[u8],context:&VerifiedContext)->Result<()>{
            if pin!=self.launch{return Err(Error::Denied);}
            if self.phase!=FixturePhase::Held{return Err(Error::State);}
            if marker!=b"fixed-inert-ready"{self.cancel()?;return Err(Error::Denied);}
            if let Err(e)=self.current(context,||self.op.current(self.op.key,context,|_|Ok(()))){self.cancel()?;return Err(e);}
            self.phase=FixturePhase::Ready;Ok(())
        }
        fn arm(&mut self,context:&VerifiedContext)->Result<Vec<u8>>{
            if self.phase!=FixturePhase::Ready{return Err(Error::State);}
            match self.current(context,||self.op.dispatch(self.op.key,context)){
                Ok(frame)=>{self.phase=FixturePhase::Awaiting;Ok(frame)},
                Err(e)=>{self.cancel()?;Err(e)}
            }
        }
        fn cancel(&mut self)->Result<()>{
            if matches!(self.phase,FixturePhase::Taken|FixturePhase::RevokedClean|FixturePhase::RevokedNeedsCleanup){return Ok(());}
            let completed=matches!(self.phase,FixturePhase::TerminalReaped|FixturePhase::Published);
            self.op.cancel(self.op.key)?;
            self.gate.retire_context();
            self.phase=if completed{FixturePhase::RevokedClean}else{FixturePhase::RevokedNeedsCleanup};Ok(())
        }
        fn complete(&mut self,pin:FixtureLaunchIdentity,context:&VerifiedContext,receipt:ExecutableCompletion)->Result<()>{
            if pin!=self.launch||receipt.key!=self.op.key||receipt.pipe!=self.op.pipe||receipt.worker!=self.op.worker||!receipt.cleanup.fixture_allowed(){return Err(Error::Denied);}
            if !matches!(self.phase,FixturePhase::Awaiting|FixturePhase::RevokedNeedsCleanup){return Err(Error::State);}
            if self.phase==FixturePhase::Awaiting&&self.current(context,||Ok(())).is_err(){self.cancel()?;}
            if self.phase==FixturePhase::RevokedNeedsCleanup{
                // Exact reaped fixture receipt is required even after cancel.
                let result=self.op.complete(self.op.key,context,receipt);
                if matches!(*self.op.state.lock().map_err(|_|Error::State)?,Lifecycle::RevokedClean){self.phase=FixturePhase::RevokedClean;}
                return result;
            }
            match self.op.complete(self.op.key,context,receipt){
                Ok(())=>{self.phase=FixturePhase::TerminalReaped;Ok(())},
                Err(e)=>{self.gate.retire_context();self.phase=FixturePhase::RevokedClean;Err(e)}
            }
        }
        fn publish(&mut self,context:&VerifiedContext)->Result<()>{
            if self.phase!=FixturePhase::TerminalReaped{return Err(Error::State);}
            match self.current(context,||{let result=self.op.take_result(self.op.key,context)?;self.gate.publish(self.op,self.slot,result)}){
                Ok(())=>{self.phase=FixturePhase::Published;Ok(())},
                Err(e)=>{self.cancel()?;Err(e)}
            }
        }
        fn take(&mut self,context:&VerifiedContext)->Result<PublishedWorktreeStatus>{
            if self.phase!=FixturePhase::Published{return Err(Error::State);}
            match self.current(context,||self.gate.take(self.op,self.slot)){
                Ok(result)=>{self.phase=FixturePhase::Taken;Ok(result)},
                Err(e)=>{self.cancel()?;Err(e)}
            }
        }
    }
    fn fixture_terminal(op:&ExecutableOperation<'_>,bytes:&[u8])->ExecutableCompletion{
        let mut raw=Vec::from(RESPONSE_MAGIC.as_slice());op.key.run.wire.write(&mut raw);raw.push(0);raw.extend((bytes.len()as u32).to_be_bytes());raw.extend(bytes);
        ExecutableCompletion{key:op.key,pipe:op.pipe,worker:op.worker,raw,cleanup:TerminalCleanup::SyntheticReapedPrivatePipe}
    }
    #[test]
    fn executable_fixture_coordinator_exact_durable_to_typed_one_shot_no_process(){
        let registry=ExecutableRegistry::new();
        let(_dir,store,exact,stamp)=enrollment::durable_fixture_inactive_install(&registry);
        let ctx=VerifiedContext::verified("fixture-repo".into(),Some("fixture-wt".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
        let(op,snapshot)=fixture_operation(&registry,&stamp,&ctx,[2,0,0,0]);
        let mut c=FixtureCoordinator::new(&store,&exact,&op,snapshot).unwrap();let pin=c.launch;
        assert!(c.arm(&ctx).is_err());assert!(c.ready(pin,b"fixed-inert-ready",&ctx).is_err());
        let foreign=FixtureLaunchIdentity{nonce:Uuid::new_v4(),..pin};assert!(c.hold(foreign,&ctx).is_err());
        c.hold(pin,&ctx).unwrap();assert!(c.arm(&ctx).is_err());c.ready(pin,b"fixed-inert-ready",&ctx).unwrap();
        assert!(c.ready(pin,b"fixed-inert-ready",&ctx).is_err());let frame=c.arm(&ctx).unwrap();
        assert!(frame.starts_with(&REQUEST_MAGIC));assert!(c.arm(&ctx).is_err());assert!(c.publish(&ctx).is_err());
        let mut wrong=fixture_terminal(&op,&data(&snapshot));wrong.pipe=Uuid::new_v4();assert!(c.complete(pin,&ctx,wrong).is_err());
        assert_eq!(c.phase,FixturePhase::Awaiting);
        c.complete(pin,&ctx,fixture_terminal(&op,&data(&snapshot))).unwrap();assert!(c.take(&ctx).is_err());
        c.publish(&ctx).unwrap();let value=serde_json::to_value(c.take(&ctx).unwrap()).unwrap();
        assert_eq!(value["summary"]["status"],"dirty");assert_eq!(value["summary"]["snapshot"]["staged"],2);
        assert_eq!(value["installed"]["packageDigest"],hex(&stamp.identity.package_digest));
        assert!(c.take(&ctx).is_err());assert!(!store.quarantine_list().unwrap()[0].identity.enabled);
    }
    #[test]
    fn executable_fixture_coordinator_cancel_requires_exact_cleanup_and_never_publishes(){
        for after_arm in [false,true]{
            let registry=ExecutableRegistry::new();let(_dir,store,exact,stamp)=enrollment::durable_fixture_inactive_install(&registry);
            let ctx=VerifiedContext::verified("fixture-repo".into(),Some("fixture-wt".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
            let(op,snapshot)=fixture_operation(&registry,&stamp,&ctx,[0,0,0,0]);let mut c=FixtureCoordinator::new(&store,&exact,&op,snapshot).unwrap();let pin=c.launch;
            c.hold(pin,&ctx).unwrap();c.ready(pin,b"fixed-inert-ready",&ctx).unwrap();
            if after_arm{c.arm(&ctx).unwrap();}
            c.cancel().unwrap();assert_eq!(c.phase,FixturePhase::RevokedNeedsCleanup);
            assert!(c.arm(&ctx).is_err());assert!(c.publish(&ctx).is_err());
            let mut wrong=fixture_terminal(&op,&data(&snapshot));wrong.worker.deployment_digest=[9;32];
            assert!(c.complete(pin,&ctx,wrong).is_err());assert_eq!(c.phase,FixturePhase::RevokedNeedsCleanup);
            assert!(c.complete(pin,&ctx,fixture_terminal(&op,&data(&snapshot))).is_err());
            assert_eq!(c.phase,FixturePhase::RevokedClean);assert!(c.take(&ctx).is_err());
        }
    }
    #[test]
    fn executable_fixture_coordinator_durable_revocation_wrong_context_or_bad_output_closed(){
        for mode in 0..4{
            let registry=ExecutableRegistry::new();let(_dir,store,exact,stamp)=enrollment::durable_fixture_inactive_install(&registry);
            let ctx=VerifiedContext::verified("fixture-repo".into(),Some("fixture-wt".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
            let(op,snapshot)=fixture_operation(&registry,&stamp,&ctx,[0,0,0,1]);let mut c=FixtureCoordinator::new(&store,&exact,&op,snapshot).unwrap();let pin=c.launch;
            c.hold(pin,&ctx).unwrap();c.ready(pin,b"fixed-inert-ready",&ctx).unwrap();
            if mode==0{store.quarantine_revoke(&exact).unwrap();assert!(c.arm(&ctx).is_err());}
            if mode==1{let other=VerifiedContext::verified("fixture-repo".into(),Some("fixture-wt".into()),None,"a".repeat(40),"b".repeat(40),2).unwrap();assert!(c.arm(&other).is_err());}
            if mode>=2{
                c.arm(&ctx).unwrap();let mut bytes=data(&snapshot);if mode==2{bytes[81]=0;}
                c.complete(pin,&ctx,fixture_terminal(&op,&bytes)).unwrap();
                if mode==3{store.quarantine_revoke(&exact).unwrap();}
                assert!(c.publish(&ctx).is_err());
            }
            assert!(c.take(&ctx).is_err());assert!(op.cancel_requested());
        }
    }
    #[test]
    fn executable_output_exact_typed_projection_and_one_shot_take(){
        let(registry,stamp,ctx)=setup();let (op,snapshot) =fixture_operation(&registry,&stamp,&ctx,[2,1,3,0]);
        let gate=PublicationGate::default();let key=gate.bind(&op,snapshot,SlotApproval::Fixture).unwrap();
        assert!(gate.bind(&op,snapshot,SlotApproval::Fixture).is_err());
        let raw=result(&op,&data(&snapshot));
        gate.publish(&op,key,raw).unwrap();
        let publication=gate.take(&op,key).unwrap();
        let value=serde_json::to_value(publication).unwrap();
        assert_eq!(value.as_object().unwrap().len(),7);
        assert_eq!(value["installed"]["packageDigest"],hex(&stamp.identity.package_digest));
        assert_eq!(value["context"]["head"],ctx.head());assert_eq!(value["context"]["generation"],"1");
        assert_eq!(value["context"]["mr"],serde_json::Value::Null);
        assert_eq!(value["run"],op.key.run.nonce.to_string());assert_eq!(value["sequence"],1);
        assert_eq!(value["summary"]["status"],"dirty");assert_eq!(value["summary"]["snapshot"]["staged"],2);
        assert_eq!(value["summary"]["snapshot"]["call"],hex(&snapshot.call));assert!(gate.take(&op,key).is_err());
    }
    #[test]
    fn executable_output_wrong_slot_and_registry_revocation_deny_late_publication(){
        let(registry,stamp,ctx)=setup();let (op,snapshot) =fixture_operation(&registry,&stamp,&ctx,[0,0,0,1]);
        let gate=PublicationGate::default();let key=gate.bind(&op,snapshot,SlotApproval::Fixture).unwrap();
        let foreign=SlotKey{gate:Uuid::new_v4(),slot:key.slot,revision:key.revision};
        assert!(gate.revoke(foreign).is_err());
        gate.publish(&op,key,result(&op,&data(&snapshot))).unwrap();assert!(gate.take(&op,foreign).is_err());
        registry.remove(&stamp).unwrap();assert!(gate.take(&op,key).is_err());
        let(registry,stamp,ctx)=setup();let(second,x) =fixture_operation(&registry,&stamp,&ctx,[0,0,0,0]);
        let gate=PublicationGate::default();let key=gate.bind(&second,x,SlotApproval::Fixture).unwrap();
        let raw=result(&second,&data(&x));gate.retire_context();assert!(gate.publish(&second,key,raw).is_err());
    }
    #[test]
    fn executable_output_wrong_sequence_payload_status_and_oversize_retire(){
        for mode in 0..4{
            let(registry,stamp,ctx)=setup();let (op,snapshot) =fixture_operation(&registry,&stamp,&ctx,[0,0,0,1]);
            let gate=PublicationGate::default();let key=gate.bind(&op,snapshot,SlotApproval::Fixture).unwrap();
            let mut bytes=data(&snapshot);
            match mode{0=>{},1=>bytes[81]=0,2=>bytes[12]^=1,_=>bytes.push(0)}
            let mut raw=result(&op,&bytes);if mode==0{raw.sequence=2;}
            assert!(gate.publish(&op,key,raw).is_err());
            assert!(gate.take(&op,key).is_err());assert!(op.cancel_requested());
        }
    }
    #[test]
    fn executable_output_snapshot_head_generation_input_and_counts_bound(){
        let(registry,stamp,ctx)=setup();let (op,snapshot) =fixture_operation(&registry,&stamp,&ctx,[0,0,0,0]);let gate=PublicationGate::default();
        let bad=Snapshot{generation:2,..snapshot};assert!(gate.bind(&op,bad,SlotApproval::Fixture).is_err());
        let bad=Snapshot{counts:[4097,0,0,0],..snapshot};assert!(gate.bind(&op,bad,SlotApproval::Fixture).is_err());
        let bad=Snapshot{counts:[1,0,0,0],..snapshot};assert!(gate.bind(&op,bad,SlotApproval::Fixture).is_err());
        let bad=Snapshot{call:[0;16],..snapshot};assert!(gate.bind(&op,bad,SlotApproval::Fixture).is_err());
        let expired=Snapshot{expires:Some(Instant::now()),..snapshot};assert!(gate.bind(&op,expired,SlotApproval::Fixture).is_err());
        let key=gate.bind(&op,snapshot,SlotApproval::Fixture).unwrap();gate.revoke(key).unwrap();
        assert!(op.cancel_requested());assert!(gate.take(&op,key).is_err());
    }
    #[test]
    fn executable_output_expired_slot_replacement_retires_old_signal(){
        let(registry,stamp,ctx)=setup();let(first,x)=fixture_operation(&registry,&stamp,&ctx,[0,0,0,0]);
        let gate=PublicationGate::default();let old=gate.bind(&first,x,SlotApproval::Fixture).unwrap();
        gate.slot.lock().unwrap().as_mut().unwrap().deadline=Instant::now();
        let(second,y)=fixture_operation(&registry,&stamp,&ctx,[1,0,0,0]);
        let new=gate.bind(&second,y,SlotApproval::Fixture).unwrap();
        assert!(first.cancel_requested());assert!(gate.revoke(old).is_err());
        assert!(gate.revoke(new).is_ok());
    }

}
