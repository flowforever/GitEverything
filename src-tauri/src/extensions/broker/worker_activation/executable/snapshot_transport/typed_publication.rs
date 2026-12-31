//! Exact native Worktree status publication for the ABI2 snapshot route.
//! Only actual native status capture can provide the input. An independent
//! owner publication approval remains uninhabited in production.
use super::*;
use super::super::output_publication::NativeStatusRequest;
use crate::extensions::broker::harness_selection::host_context::live_target::WorkerTargetLease;
use serde::Serialize;

enum PublicationPermit{
    #[allow(dead_code)] Native(std::convert::Infallible),
    #[cfg(test)] Fixture,
}
impl PublicationPermit{
    fn permits(&self)->bool{
        #[cfg(test)] {matches!(self,Self::Fixture)}
        #[cfg(not(test))] {false}
    }
}

/// Affine native-only bound projection. No renderer callback or arbitrary
/// output can be registered, and no guest bytes appear in the DTO.
struct TypedStatusPublication{
    owner:OwnerBinding,pipe:Uuid,signal:Arc<OperationSignal>,request:NativeStatusRequest,
    revision:Uuid,deadline:Instant,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
struct PublishedAbi2WorktreeStatus{
    plugin_id:String,plugin_version:String,package_sha256:String,
    component_sha256:String,repository:String,worktree:String,
    head:String,generation:String,run:String,sequence:u32,
    staged:u32,unstaged:u32,untracked:u32,conflicted:u32,status:&'static str,
}
fn hex(bytes:&[u8])->String{bytes.iter().map(|b|format!("{b:02x}")).collect()}
impl TypedStatusPublication{
    /// Actual existing app-owned Git status tap; only its separate native
    /// permit can consume the retained receipt. No renderer counts or bytes.
    async fn capture_native(window:&tauri::WebviewWindow,target:&WorkerTargetLease,
        permission:crate::extensions::broker::harness_selection::host_context::live_target::status_capture::StatusSnapshotPermit)->Result<NativeStatusRequest>{
        let receipt=target.claim_status(window,permission).await.map_err(|_|Error::Stale)?;
        let request=NativeStatusRequest::from_native(receipt)?;
        if request.context()!=target.context(){return Err(Error::Denied);}
        target.recheck(window).await.map_err(|_|Error::Stale)?;
        Ok(request)
    }
    fn bind(transport:&OwnedSnapshotTransport<'_>,request:NativeStatusRequest,permit:PublicationPermit,now:Instant)->Result<Self>{
        if !permit.permits(){return Err(Error::Denied);}
        let (call,revision,expires)=request.abi2_binding().ok_or(Error::Denied)?;
        if call!=transport.owner.run||revision.is_nil()||expires<=now||
            &transport.owner.context!=request.context()||request.context().worktree().is_none()||
            request.context().mr().is_some()||request.context().generation()==0||
            request.digest()!=transport.owner.identity.snapshot_sha||!request.consistent(){
            return Err(Error::Denied);
        }
        transport.live(now)?;
        transport.registry.with_current(&transport.owner.stamp,|_|{
            transport.live(now)?;
            if !matches!(&transport.phase,Phase::Prepared(_)){return Err(Error::State);}
            Ok(Self{owner:transport.owner.clone(),pipe:transport.pipe,signal:Arc::clone(&transport.signal),
                request,revision,deadline:expires.min(transport.deadline)})
        })
    }
    /// Native target supplies the exact actual window nonce and status
    /// revision after the existing asynchronous current checkout recheck.
    /// The bounded bind transition is linearized under target generation
    /// before the registry, and never executes guest/OS work.
    async fn bind_native(window:&tauri::WebviewWindow,target:&WorkerTargetLease,
        transport:&OwnedSnapshotTransport<'_>,request:NativeStatusRequest,permit:PublicationPermit)->Result<Self>{
        if !permit.permits()||target.context()!=&transport.owner.context||
            target.window_nonce()!=transport.owner.window_generation{return Err(Error::Denied);}
        target.recheck(window).await.map_err(|_|Error::Stale)?;
        let (_,revision,_)=request.abi2_binding().ok_or(Error::Denied)?;
        target.with_current_publication(revision,||Self::bind(transport,request,permit,Instant::now()))
            .map_err(|_|Error::Stale)?
    }
    fn owns(&self,transport:&OwnedSnapshotTransport<'_>)->bool{
        self.owner==transport.owner&&self.pipe==transport.pipe&&Arc::ptr_eq(&self.signal,&transport.signal)
    }
    /// Consume raw terminal response only after exact reaped private
    /// transport receipt; independently validate echoed native typed
    /// snapshot and status. The DTO comes exclusively from actual native
    /// input/identity, never guest-provided strings, labels or counts.
    fn take(self,transport:&mut OwnedSnapshotTransport<'_>,now:Instant)->Result<PublishedAbi2WorktreeStatus>{
        if !self.owns(transport){return Err(Error::Denied);}
        if self.deadline<=now||transport.live(now).is_err(){transport.cancel_phase();return Err(Error::Stale);}
        let raw=transport.take(&self.owner,self.pipe,now)?;
        if raw.owner!=self.owner||raw.status!=wire::SnapshotStatus::Ok||
            self.request.verify_output(&raw.output).is_err(){
            transport.cancel_phase();return Err(Error::Denied);
        }
        let result=transport.registry.with_current(&self.owner.stamp,|_|{
            transport.live(now)?;
            if self.deadline<=now||!matches!(&transport.phase,Phase::Taken){return Err(Error::Stale);}
            let (counts,status)=self.request.summary();let c=&self.owner.context;let id=&self.owner.stamp.identity;
            Ok(PublishedAbi2WorktreeStatus{plugin_id:id.id.clone(),plugin_version:id.version.clone(),
                package_sha256:hex(&id.package_digest),component_sha256:hex(&id.component_digest),
                repository:c.repository().into(),worktree:c.worktree().ok_or(Error::Denied)?.into(),
                head:c.head().into(),generation:c.generation().to_string(),run:self.owner.run.to_string(),sequence:1,
                staged:counts[0],unstaged:counts[1],untracked:counts[2],conflicted:counts[3],status})
        });
        if result.is_err(){transport.cancel_phase();}
        result
    }
    async fn take_native(self,window:&tauri::WebviewWindow,target:&WorkerTargetLease,
        transport:&mut OwnedSnapshotTransport<'_>)->Result<PublishedAbi2WorktreeStatus>{
        if !self.owns(transport)||target.context()!=&self.owner.context||
            target.window_nonce()!=self.owner.window_generation{return Err(Error::Denied);}
        if target.recheck(window).await.is_err(){transport.cancel_phase();return Err(Error::Stale);}
        let revision=self.revision;
        let projected=target.with_current_publication(revision,||self.take(transport,Instant::now()));
        match projected{Ok(value)=>value,Err(_)=>{transport.cancel_phase();Err(Error::Stale)}}
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::component_snapshot::verified_executable_fixture;
    fn fixture<'a>(registry:&'a ExecutableRegistry,stamp:&Stamp,now:Instant)->(OwnerBinding,OwnedSnapshotTransport<'a>,NativeStatusRequest){
        let run=Uuid::new_v4();let window=Uuid::new_v4();let nonce=Uuid::new_v4();let pipe=Uuid::new_v4();
        let context=VerifiedContext::verified("fixture-repo".into(),Some("fixture-worktree".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
        let request=NativeStatusRequest::fixture(context.clone(),run,Uuid::new_v4(),[1,2,3,0],now+Duration::from_secs(4));
        let worker=WorkerPins{worker_digest:sha(b"fixture worker"),deployment_digest:sha(b"fixture deployment")};
        let identity=wire::FrameIdentity::new(*run.as_bytes(),*window.as_bytes(),*nonce.as_bytes(),sha(COMPONENT_MAGIC),request.digest()).unwrap();
        let owner=OwnerBinding{stamp:stamp.clone(),context,window_generation:window,run,worker,identity};
        let approved=SnapshotApproval{owner:owner.clone(),snapshot:request.input().to_vec(),expires:now+Duration::from_secs(5)};
        let launch=SnapshotLaunch{owner:owner.clone(),pipe,authority:PrivateLaunch::SyntheticFixture};
        let route=OwnedSnapshotTransport::prepare(registry,approved,launch,now).unwrap();
        (owner,route,request)
    }
    fn install(registry:&ExecutableRegistry)->Stamp{
        registry.install(ApprovedInstall{snapshot:verified_executable_fixture(1,COMPONENT_MAGIC.to_vec()),authority:InstallAuthority::Fixture}).unwrap()
    }
    fn reply(route:&mut OwnedSnapshotTransport<'_>,data:Vec<u8>,status:wire::SnapshotStatus,now:Instant){
        let owner=route.owner.clone();let pipe=route.pipe;
        route.dispatch(&owner,pipe,now).unwrap();
        let response=wire::SnapshotResponse::new(owner.identity,status,data).unwrap();
        let mut raw=Vec::new();wire::write_response(&mut raw,&response).unwrap();
        route.complete(SnapshotCompletion{owner,pipe,raw,cleanup:TerminalCleanup::SyntheticReapedPrivatePipe},now).unwrap();
    }
    fn typed_response(request:&NativeStatusRequest)->Vec<u8>{
        let mut response=request.input().to_vec();response[..8].copy_from_slice(b"GEWTST1R");response.push(1);response
    }
    #[test]
    fn abi2_publication_exact_typed_native_summary_never_serializes_guest_bytes(){
        let registry=ExecutableRegistry::new();let stamp=install(&registry);let now=Instant::now();
        let(_owner,mut route,request)=fixture(&registry,&stamp,now);
        let response=typed_response(&request);let publication=TypedStatusPublication::bind(&route,request,PublicationPermit::Fixture,now).unwrap();
        reply(&mut route,response,wire::SnapshotStatus::Ok,now);
        let projected=publication.take(&mut route,now).unwrap();
        let dto=serde_json::to_value(projected).unwrap();
        assert_eq!(dto["status"],"dirty");assert_eq!(dto["staged"],1);assert_eq!(dto["unstaged"],2);
        assert_eq!(dto["worktree"],"fixture-worktree");assert_eq!(dto["sequence"],1);
        assert!(dto.get("output").is_none()&&dto.get("snapshot").is_none()&&dto.get("path").is_none());
        let owner=route.owner.clone();let pipe=route.pipe;assert!(route.take(&owner,pipe,now).is_err());
    }
    #[test]
    fn abi2_publication_foreign_owner_input_tamper_and_registry_retirement_fail_closed(){
        let registry=ExecutableRegistry::new();let stamp=install(&registry);let now=Instant::now();
        let(_owner,mut route,request)=fixture(&registry,&stamp,now);
        let (_foreign,mut other,other_request)=fixture(&registry,&stamp,now);
        assert!(TypedStatusPublication::bind(&route,other_request,PublicationPermit::Fixture,now).is_err());
        let response=typed_response(&request);let publication=TypedStatusPublication::bind(&route,request,PublicationPermit::Fixture,now).unwrap();
        let (_fresh,mut route2,request2)=fixture(&registry,&stamp,now);
        let response2=typed_response(&request2);let publication2=TypedStatusPublication::bind(&route2,request2,PublicationPermit::Fixture,now).unwrap();
        assert!(publication.take(&mut other,now).is_err());assert!(matches!(other.phase,Phase::Prepared(_)));
        reply(&mut route,response,wire::SnapshotStatus::Ok,now);
        let mut tampered=response2;tampered[81]=2;
        reply(&mut route2,tampered,wire::SnapshotStatus::Ok,now);
        assert!(publication2.take(&mut route2,now).is_err());assert!(route2.signal.is_cancelled());
        let(_owner,mut route,request)=fixture(&registry,&stamp,now);
        let response=typed_response(&request);let publication=TypedStatusPublication::bind(&route,request,PublicationPermit::Fixture,now).unwrap();
        reply(&mut route,response,wire::SnapshotStatus::Ok,now);
        registry.state.lock().unwrap().invalidate();
        assert!(publication.take(&mut route,now).is_err());
    }
    #[test]
    fn abi2_publication_expired_status_revision_denies_even_when_transport_still_live(){
        let registry=ExecutableRegistry::new();let stamp=install(&registry);let now=Instant::now();
        let(_owner,mut route,request)=fixture(&registry,&stamp,now);
        let response=typed_response(&request);let publication=TypedStatusPublication::bind(&route,request,PublicationPermit::Fixture,now).unwrap();
        reply(&mut route,response,wire::SnapshotStatus::Ok,now);
        assert!(publication.take(&mut route,now+Duration::from_secs(4)).is_err());assert!(route.signal.is_cancelled());
    }
}
