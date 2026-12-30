//! Core-only ABI2 transport prerequisites. Separate from ABI1 approval and
//! operation state. Native authenticated launch/cleanup and future ABI2 owner
//! issuer remain uninhabited; a wire frame never authorizes execution.
#![allow(dead_code)]
use super::*;
use super::super::snapshot_wire as wire;

mod typed_publication;

#[derive(Clone,PartialEq,Eq)]
struct OwnerBinding{stamp:Stamp,context:VerifiedContext,window_generation:Uuid,run:Uuid,worker:WorkerPins,identity:wire::FrameIdentity}
/// A distinct native authorization, not derivable from an ABI1 approval,
/// developer metadata or validated wire material. Production issuance closed.
struct SnapshotApproval{
    owner:OwnerBinding,snapshot:Vec<u8>,expires:Instant,
    #[cfg(not(test))]
    _missing_abi2_native_issuer:std::convert::Infallible,
}
struct SnapshotLaunch{owner:OwnerBinding,pipe:Uuid,authority:PrivateLaunch}
struct SnapshotCompletion{owner:OwnerBinding,pipe:Uuid,raw:Vec<u8>,cleanup:TerminalCleanup}
enum Phase{Prepared(Vec<u8>),Awaiting,Ready(wire::SnapshotStatus,Vec<u8>),Taken,RetiredNeedsCleanup,RetiredClean}
/// Native-only raw terminal output, cannot serialize or become a renderer
/// event. The existing typed publication gate must independently recheck it.
struct NativeSnapshotRawOutput{owner:OwnerBinding,status:wire::SnapshotStatus,output:Vec<u8>}
struct OwnedSnapshotTransport<'a>{
    registry:&'a ExecutableRegistry,owner:OwnerBinding,pipe:Uuid,deadline:Instant,signal:Arc<OperationSignal>,phase:Phase,
}
impl<'a> OwnedSnapshotTransport<'a>{
    fn prepare(registry:&'a ExecutableRegistry,approved:SnapshotApproval,launch:SnapshotLaunch,now:Instant)->Result<Self>{
        let owner=approved.owner;
        if !launch.authority.fixture_allowed()||launch.owner!=owner||launch.pipe.is_nil()||owner.run.is_nil()||
            owner.window_generation.is_nil()||!owner.worker.valid()||
            owner.identity.run!=*owner.run.as_bytes()||owner.identity.generation!=*owner.window_generation.as_bytes()||
            approved.expires<=now||approved.expires.saturating_duration_since(now)>MAX_LIFETIME||
            owner.stamp.enrollment.as_ref().is_some_and(|binding|!binding.matches_worker(owner.worker))||
            wire::sha(&approved.snapshot)!=owner.identity.snapshot_sha{return Err(Error::Denied)}
        // Use the registry's held immutable bytes, never bytes supplied by
        // a renderer or a candidate request. Participate in existing global
        // active-operation capacity and atomic invalidation without I/O.
        let (frame,signal)={
            let mut state=registry.state.lock().map_err(|_|Error::State)?;
            let row=registry.same(&state,&owner.stamp)?;
            let req=wire::SnapshotRequest::new(owner.identity,row.snapshot.component().to_vec(),approved.snapshot).map_err(|_|Error::InvalidFrame)?;
            let mut frame=Vec::new();wire::write_request(&mut frame,&req).map_err(|_|Error::InvalidFrame)?;
            state.active.retain(|_,weak|weak.strong_count()>0);
            if state.active.len()>=MAX_ACTIVE||state.active.contains_key(&owner.run){return Err(Error::State)}
            let signal=Arc::new(OperationSignal{revoked:AtomicBool::new(false)});
            state.active.insert(owner.run,Arc::downgrade(&signal));(frame,signal)
        };
        Ok(Self{registry,owner,pipe:launch.pipe,deadline:approved.expires,signal,phase:Phase::Prepared(frame)})
    }
    fn exact(&self,current:&OwnerBinding,pipe:Uuid)->Result<()>{
        if current!=&self.owner||pipe!=self.pipe{return Err(Error::Denied)}
        Ok(())
    }
    fn live(&self,now:Instant)->Result<()>{
        if self.signal.is_cancelled()||self.deadline<=now{return Err(Error::Stale)}
        Ok(())
    }
    fn cancel_phase(&mut self){
        self.signal.cancel();
        self.phase=match &self.phase{Phase::Prepared(_)|Phase::Awaiting|Phase::RetiredNeedsCleanup=>Phase::RetiredNeedsCleanup,_=>Phase::RetiredClean};
    }
    /// Private native launcher sends exactly once under this immutable grant.
    /// Actual external process launch does not exist in this helper.
    fn dispatch(&mut self,current:&OwnerBinding,pipe:Uuid,now:Instant)->Result<Vec<u8>>{
        self.exact(current,pipe)?;
        if let Err(e)=self.live(now){self.cancel_phase();return Err(e)}
        let registry=self.registry;let stamp=self.owner.stamp.clone();
        let result=registry.with_current(&stamp,|_|{
            self.live(now)?;
            if !matches!(&self.phase,Phase::Prepared(_)){return Err(Error::State)}
            match std::mem::replace(&mut self.phase,Phase::Awaiting){Phase::Prepared(frame)=>Ok(frame),_=>Err(Error::State)}
        });
        if matches!(&result,Err(Error::Stale)){self.cancel_phase();}result
    }
    fn cancel(&mut self,current:&OwnerBinding,pipe:Uuid)->Result<()>{
        self.exact(current,pipe)?;self.cancel_phase();Ok(())
    }
    /// A genuine exact private child/pipe cleanup receipt is mandatory before
    /// any terminal bytes are accepted. Foreign/missing receipts have no effect.
    fn complete(&mut self,receipt:SnapshotCompletion,now:Instant)->Result<()>{
        self.exact(&receipt.owner,receipt.pipe)?;
        if !receipt.cleanup.fixture_allowed(){return Err(Error::Denied)}
        if !matches!(&self.phase,Phase::Awaiting|Phase::RetiredNeedsCleanup){return Err(Error::State)}
        if matches!(&self.phase,Phase::RetiredNeedsCleanup)||self.live(now).is_err(){
            self.signal.cancel();self.phase=Phase::RetiredClean;return Err(Error::Stale)
        }
        let registry=self.registry;let stamp=self.owner.stamp.clone();
        let result=registry.with_current(&stamp,|_|{
            self.live(now)?;
            if receipt.raw.len()>wire::MAX_RESPONSE_FRAME{return Err(Error::Bounds)}
            let response=wire::read_response(receipt.raw.as_slice(),self.owner.identity).map_err(|_|Error::InvalidFrame)?;
            let (_,status,output)=response.into_parts();self.phase=Phase::Ready(status,output);Ok(())
        });
        // The exact reaped receipt was established, so a denied/stale result
        // may be retired cleanly, never published or treated as success.
        if result.is_err(){self.signal.cancel();self.phase=Phase::RetiredClean;}result
    }
    fn take(&mut self,current:&OwnerBinding,pipe:Uuid,now:Instant)->Result<NativeSnapshotRawOutput>{
        self.exact(current,pipe)?;
        if let Err(e)=self.live(now){self.cancel_phase();return Err(e)}
        let registry=self.registry;let stamp=self.owner.stamp.clone();
        let result=registry.with_current(&stamp,|_|{
            self.live(now)?;
            if !matches!(&self.phase,Phase::Ready(_, _)){return Err(Error::State)}
            match std::mem::replace(&mut self.phase,Phase::Taken){
                Phase::Ready(status,output)=>Ok(NativeSnapshotRawOutput{owner:self.owner.clone(),status,output}),
                _=>Err(Error::State),
            }
        });
        if matches!(&result,Err(Error::Stale)){self.cancel_phase();}result
    }
}
impl Drop for OwnedSnapshotTransport<'_>{fn drop(&mut self){self.signal.cancel();}}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::component_snapshot::verified_executable_fixture;
    fn installed(registry:&ExecutableRegistry)->Stamp{
        registry.install(ApprovedInstall{snapshot:verified_executable_fixture(1,COMPONENT_MAGIC.to_vec()),authority:InstallAuthority::Fixture}).unwrap()
    }
    fn fixture(stamp:&Stamp,now:Instant)->(OwnerBinding,SnapshotApproval,SnapshotLaunch,Uuid){
        let run=Uuid::new_v4();let window=Uuid::new_v4();let nonce=Uuid::new_v4();let pipe=Uuid::new_v4();
        let context=VerifiedContext::verified("fixture-repo".into(),Some("fixture-worktree".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
        let snapshot=b"synthetic native snapshot".to_vec();
        let worker=WorkerPins{worker_digest:sha(b"fixture worker"),deployment_digest:sha(b"fixture deployment")};
        let identity=wire::FrameIdentity::new(*run.as_bytes(),*window.as_bytes(),*nonce.as_bytes(),sha(COMPONENT_MAGIC),sha(&snapshot)).unwrap();
        let owner=OwnerBinding{stamp:stamp.clone(),context,window_generation:window,run,worker,identity};
        let approved=SnapshotApproval{owner:owner.clone(),snapshot,expires:now+Duration::from_secs(5)};
        let launch=SnapshotLaunch{owner:owner.clone(),pipe,authority:PrivateLaunch::SyntheticFixture};(owner,approved,launch,pipe)
    }
    fn response(owner:&OwnerBinding)->Vec<u8>{
        let frame=wire::SnapshotResponse::new(owner.identity,wire::SnapshotStatus::Ok,b"untrusted fixture output".to_vec()).unwrap();
        let mut bytes=Vec::new();wire::write_response(&mut bytes,&frame).unwrap();bytes
    }
    fn receipt(owner:&OwnerBinding,pipe:Uuid)->SnapshotCompletion{
        SnapshotCompletion{owner:owner.clone(),pipe,raw:response(owner),cleanup:TerminalCleanup::SyntheticReapedPrivatePipe}
    }
    #[test]
    fn snapshot_transport_exact_owner_one_dispatch_reaped_terminal_and_one_raw_take(){
        let registry=ExecutableRegistry::new();let stamp=installed(&registry);let now=Instant::now();
        let(owner,approval,launch,pipe)=fixture(&stamp,now);let mut route=OwnedSnapshotTransport::prepare(&registry,approval,launch,now).unwrap();
        let mut foreign=owner.clone();foreign.window_generation=Uuid::new_v4();
        assert!(route.dispatch(&foreign,pipe,now).is_err());assert!(route.dispatch(&owner,Uuid::new_v4(),now).is_err());
        let raw=route.dispatch(&owner,pipe,now).unwrap();let request=wire::read_request(raw.as_slice()).unwrap();assert_eq!(request.identity(),owner.identity);
        assert!(route.dispatch(&owner,pipe,now).is_err());assert!(route.take(&owner,pipe,now).is_err());
        assert!(route.complete(receipt(&foreign,pipe),now).is_err());assert!(route.complete(receipt(&owner,Uuid::new_v4()),now).is_err());
        route.complete(receipt(&owner,pipe),now).unwrap();
        assert!(route.take(&foreign,pipe,now).is_err());let result=route.take(&owner,pipe,now).unwrap();
        assert_eq!(result.owner.identity,owner.identity);assert_eq!(result.status,wire::SnapshotStatus::Ok);assert_eq!(result.output,b"untrusted fixture output");
        assert!(route.take(&owner,pipe,now).is_err());
    }
    #[test]
    fn snapshot_transport_cancel_expiry_and_registry_change_never_publish(){
        let registry=ExecutableRegistry::new();let stamp=installed(&registry);let now=Instant::now();
        let(owner,approval,launch,pipe)=fixture(&stamp,now);let mut route=OwnedSnapshotTransport::prepare(&registry,approval,launch,now).unwrap();
        route.dispatch(&owner,pipe,now).unwrap();route.cancel(&owner,pipe).unwrap();
        assert!(route.complete(receipt(&owner,pipe),now).is_err());assert!(matches!(route.phase,Phase::RetiredClean));assert!(route.take(&owner,pipe,now).is_err());
        let(owner,approval,launch,pipe)=fixture(&stamp,now);let mut route=OwnedSnapshotTransport::prepare(&registry,approval,launch,now).unwrap();
        route.dispatch(&owner,pipe,now).unwrap();assert!(route.complete(receipt(&owner,pipe),now+Duration::from_secs(5)).is_err());assert!(route.take(&owner,pipe,now).is_err());
        let(owner,approval,launch,pipe)=fixture(&stamp,now);let mut route=OwnedSnapshotTransport::prepare(&registry,approval,launch,now).unwrap();
        route.dispatch(&owner,pipe,now).unwrap();registry.state.lock().unwrap().invalidate();
        assert!(route.complete(receipt(&owner,pipe),now).is_err());assert!(route.take(&owner,pipe,now).is_err());
    }
}
