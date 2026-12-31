//! Actual private ABI2 registered route. Inactive signed owner admission
//! is separate from the one-shot invocation grant and authenticated launch.
//! No legacy ABI1 registry/fixture conversion, renderer IPC or worker spawn.
#![allow(dead_code)]
use super::*;
use super::super::snapshot_wire as wire;
use super::output_publication::NativeStatusRequest;
use crate::extensions::broker::{
    component_snapshot::abi2_catalog::inactive_admission::{AdmittedAbi2Inactive,SnapshotInvocationGrant,SnapshotRunMetadata,SnapshotRunLease},
    harness_selection::host_context::live_target::WorkerTargetLease,
    worker_provenance::AuthenticatedDeploymentCandidate,
};
use serde::Serialize;

pub(super) struct RegisteredLaunch{metadata:SnapshotRunMetadata,pipe:Uuid,authority:PrivateLaunch}
pub(super) enum RegisteredPublicationPermit{Native(std::convert::Infallible),#[cfg(test)] Fixture}
impl RegisteredPublicationPermit{fn permits(&self)->bool{
    #[cfg(test)] {matches!(self,Self::Fixture)}
    #[cfg(not(test))] {false}
}}
struct RegisteredCompletion{metadata:SnapshotRunMetadata,pipe:Uuid,raw:Vec<u8>,cleanup:TerminalCleanup}
enum Phase{Prepared(Vec<u8>),Awaiting,Ready(wire::SnapshotStatus,Vec<u8>),Taken,RetiredNeedsCleanup,RetiredClean}
pub(super) struct RegisteredSnapshotTransport<'a>{
    lease:SnapshotRunLease<'a>,pipe:Uuid,identity:wire::FrameIdentity,request:NativeStatusRequest,revision:Uuid,deadline:Instant,phase:Phase,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub(super) struct RegisteredWorktreeStatus{
    plugin_id:String,plugin_version:String,package_sha256:String,component_sha256:String,
    repository:String,worktree:String,head:String,generation:String,run:String,sequence:u32,
    staged:u32,unstaged:u32,untracked:u32,conflicted:u32,status:&'static str,
}
fn hex(bytes:&[u8])->String{bytes.iter().map(|b|format!("{b:02x}")).collect()}

impl<'a> RegisteredSnapshotTransport<'a>{
    pub(super) async fn capture_native(window:&tauri::WebviewWindow,target:&WorkerTargetLease,
        permission:crate::extensions::broker::harness_selection::host_context::live_target::status_capture::StatusSnapshotPermit)->Result<NativeStatusRequest>{
        let receipt=target.claim_status(window,permission).await.map_err(|_|Error::Stale)?;
        let request=NativeStatusRequest::from_native(receipt)?;
        if request.context()!=target.context(){return Err(Error::Denied);}
        target.recheck(window).await.map_err(|_|Error::Stale)?;
        Ok(request)
    }
    fn prepare(lease:SnapshotRunLease<'a>,request:NativeStatusRequest,launch:RegisteredLaunch,publication:RegisteredPublicationPermit,now:Instant)->Result<Self>{
        let metadata=lease.metadata();
        let(call,revision,expires)=request.abi2_binding().ok_or(Error::Denied)?;
        if !publication.permits()||!launch.authority.fixture_allowed()||launch.metadata!=*metadata||launch.pipe.is_nil()||
            call!=metadata.run||revision.is_nil()||expires<=now||lease.cancelled(now)||
            request.context()!=&metadata.context||request.digest()!=metadata.snapshot_sha||!request.consistent(){
            return Err(Error::Denied);
        }
        let identity=wire::FrameIdentity::new(*metadata.run.as_bytes(),*metadata.owner_generation.as_bytes(),
            *metadata.nonce.as_bytes(),metadata.component_sha,metadata.snapshot_sha).map_err(|_|Error::InvalidFrame)?;
        // Only actual separately admitted ABI2 immutable bytes enter this
        // frame. No raw renderer component/snapshot or legacy installed row.
        let frame=lease.with_component(now,|component|{
            let wire_request=wire::SnapshotRequest::new(identity,component.to_vec(),request.input().to_vec())
                .map_err(|_|Error::InvalidFrame)?;
            let mut frame=Vec::new();wire::write_request(&mut frame,&wire_request).map_err(|_|Error::InvalidFrame)?;Ok(frame)
        }).map_err(|_|Error::Stale)??;
        let deadline=expires.min(lease.deadline());
        Ok(Self{lease,pipe:launch.pipe,identity,request,revision,deadline,phase:Phase::Prepared(frame)})
    }
    /// Actual native target and status receipt; one-shot invocation grant
    /// and private launch permit must already be independently authenticated.
    /// No OS/worker/provider work inside target generation/registry locks.
    // Separate native target, request and one-shot invocation/launch/publication permits remain explicit.
    #[allow(clippy::too_many_arguments)]
    pub(super) async fn prepare_native(admitted:&'a AdmittedAbi2Inactive<'_>,worker:&mut AuthenticatedDeploymentCandidate,
        window:&tauri::WebviewWindow,target:&WorkerTargetLease,request:NativeStatusRequest,
        grant:SnapshotInvocationGrant,launch:RegisteredLaunch,publication:RegisteredPublicationPermit)->Result<Self>{
        if request.context()!=target.context(){return Err(Error::Denied);}
        target.recheck(window).await.map_err(|_|Error::Stale)?;
        let(_,revision,_)=request.abi2_binding().ok_or(Error::Denied)?;
        let lease=admitted.register_run(worker,grant,target.window_nonce(),target.context(),request.digest(),Instant::now())
            .map_err(|_|Error::Denied)?;
        target.recheck(window).await.map_err(|_|Error::Stale)?;
        target.with_current_publication(revision,||Self::prepare(lease,request,launch,publication,Instant::now()))
            .map_err(|_|Error::Stale)?
    }
    fn metadata(&self)->&SnapshotRunMetadata{self.lease.metadata()}
    fn exact(&self,metadata:&SnapshotRunMetadata,pipe:Uuid)->Result<()>{
        if metadata!=self.metadata()||pipe!=self.pipe{return Err(Error::Denied);}Ok(())
    }
    fn cancel_requested(&self,now:Instant)->bool{!self.live(now)}
    fn live(&self,now:Instant)->bool{now<self.deadline&&!self.lease.cancelled(now)}
    fn cancel_phase(&mut self){
        self.lease.cancel();
        self.phase=match &self.phase{Phase::Prepared(_)|Phase::Awaiting|Phase::RetiredNeedsCleanup=>Phase::RetiredNeedsCleanup,_=>Phase::RetiredClean};
    }
    fn cancel(&mut self,metadata:&SnapshotRunMetadata,pipe:Uuid)->Result<()>{
        self.exact(metadata,pipe)?;self.cancel_phase();Ok(())
    }
    fn dispatch(&mut self,metadata:&SnapshotRunMetadata,pipe:Uuid,now:Instant)->Result<Vec<u8>>{
        self.exact(metadata,pipe)?;
        if !self.live(now){self.cancel_phase();return Err(Error::Stale);}
        let phase=&mut self.phase;
        let result=self.lease.with_component(now,|_|{
            if !matches!(phase,Phase::Prepared(_)){return Err(Error::State);}
            match std::mem::replace(phase,Phase::Awaiting){Phase::Prepared(data)=>Ok(data),_=>Err(Error::State)}
        }).map_err(|_|Error::Stale).and_then(|value|value);
        if matches!(&result,Err(Error::Stale)){self.cancel_phase();}result
    }
    fn complete(&mut self,receipt:RegisteredCompletion,now:Instant)->Result<()>{
        self.exact(&receipt.metadata,receipt.pipe)?;
        if !receipt.cleanup.fixture_allowed(){return Err(Error::Denied);}
        if !matches!(&self.phase,Phase::Awaiting|Phase::RetiredNeedsCleanup){return Err(Error::State);}
        if matches!(&self.phase,Phase::RetiredNeedsCleanup)||!self.live(now){
            self.lease.cancel();self.phase=Phase::RetiredClean;return Err(Error::Stale);
        }
        let phase=&mut self.phase;let identity=self.identity;
        let result=self.lease.with_component(now,|_|{
            if receipt.raw.len()>wire::MAX_RESPONSE_FRAME{return Err(Error::Bounds);}
            let response=wire::read_response(receipt.raw.as_slice(),identity).map_err(|_|Error::InvalidFrame)?;
            let(_,status,output)=response.into_parts();*phase=Phase::Ready(status,output);Ok(())
        }).map_err(|_|Error::Stale).and_then(|value|value);
        // Actual exact reaped private receipt was required; invalid response
        // is terminal cleanup, never a publication or launch authorization.
        if result.is_err(){self.lease.cancel();self.phase=Phase::RetiredClean;}result
    }
    fn take_typed(&mut self,metadata:&SnapshotRunMetadata,pipe:Uuid,now:Instant)->Result<RegisteredWorktreeStatus>{
        self.exact(metadata,pipe)?;
        if !self.live(now){self.cancel_phase();return Err(Error::Stale);}
        let phase=&mut self.phase;let request=&self.request;let m=self.lease.metadata();
        let result=self.lease.with_component(now,|_|{
            if !matches!(phase,Phase::Ready(_, _)){return Err(Error::State);}
            match std::mem::replace(phase,Phase::Taken){
                Phase::Ready(wire::SnapshotStatus::Ok,output) if request.verify_output(&output).is_ok()=>{
                    let(counts,status)=request.summary();
                    Ok(RegisteredWorktreeStatus{plugin_id:m.plugin_id.clone(),plugin_version:m.plugin_version.clone(),
                        package_sha256:hex(&m.package_sha),component_sha256:hex(&m.component_sha),
                        repository:m.context.repository().into(),worktree:m.context.worktree().ok_or(Error::Denied)?.into(),
                        head:m.context.head().into(),generation:m.context.generation().to_string(),run:m.run.to_string(),sequence:1,
                        staged:counts[0],unstaged:counts[1],untracked:counts[2],conflicted:counts[3],status})
                }
                Phase::Ready(_,_)=>Err(Error::Denied),_=>Err(Error::State),
            }
        }).map_err(|_|Error::Stale).and_then(|value|value);
        if matches!(&result,Err(Error::Stale|Error::Denied)){self.cancel_phase();}result
    }
    pub(super) async fn take_native(&mut self,window:&tauri::WebviewWindow,target:&WorkerTargetLease)->Result<RegisteredWorktreeStatus>{
        if target.context()!=&self.metadata().context||target.window_nonce()!=self.metadata().owner_generation{return Err(Error::Denied);}
        if target.recheck(window).await.is_err(){self.cancel_phase();return Err(Error::Stale);}
        let metadata=self.metadata().clone();let pipe=self.pipe;let revision=self.revision;
        let projected=target.with_current_publication(revision,||self.take_typed(&metadata,pipe,Instant::now()));
        match projected{Ok(value)=>value,Err(_)=>{self.cancel_phase();Err(Error::Stale)}}
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::component_snapshot::abi2_catalog::inactive_admission::Abi2InactiveRegistry;
    fn context()->VerifiedContext{VerifiedContext::verified("fixture-repo".into(),Some("fixture-worktree".into()),None,
        "a".repeat(40),"b".repeat(40),1).unwrap()}
    fn request(context:VerifiedContext,run:Uuid,now:Instant)->NativeStatusRequest{
        NativeStatusRequest::fixture(context,run,Uuid::new_v4(),[1,2,3,0],now+Duration::from_secs(4))
    }
    fn registered<'a>(admitted:&'a AdmittedAbi2Inactive<'a>,worker:&mut AuthenticatedDeploymentCandidate,
        owner:Uuid,run:Uuid,nonce:Uuid,now:Instant)->RegisteredSnapshotTransport<'a>{
        let ctx=context();let request=request(ctx.clone(),run,now);
        let grant=admitted.grant_fixture(ctx.clone(),run,nonce,request.digest(),now+Duration::from_secs(5));
        let lease=admitted.register_run_fixture(worker,grant,owner,&ctx,request.digest(),now).unwrap();
        let launch=RegisteredLaunch{metadata:lease.metadata().clone(),pipe:Uuid::new_v4(),authority:PrivateLaunch::SyntheticFixture};
        RegisteredSnapshotTransport::prepare(lease,request,launch,RegisteredPublicationPermit::Fixture,now).unwrap()
    }
    fn result_bytes(route:&RegisteredSnapshotTransport<'_>)->Vec<u8>{
        let mut raw=route.request.input().to_vec();raw[..8].copy_from_slice(b"GEWTST1R");raw.push(1);raw
    }
    fn receipt(route:&RegisteredSnapshotTransport<'_>,output:Vec<u8>)->RegisteredCompletion{
        let response=wire::SnapshotResponse::new(route.identity,wire::SnapshotStatus::Ok,output).unwrap();
        let mut raw=Vec::new();wire::write_response(&mut raw,&response).unwrap();
        RegisteredCompletion{metadata:route.metadata().clone(),pipe:route.pipe,raw,cleanup:TerminalCleanup::SyntheticReapedPrivatePipe}
    }
    #[test]
    fn abi2_registered_route_uses_actual_signed_inactive_registry_exact_frame_and_typed_output(){
        let(_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let registry=Abi2InactiveRegistry::new();let owner=Uuid::new_v4();let now=Instant::now();
        let admitted=AdmittedAbi2Inactive::fixture(&registry,&mut worker,owner,now);
        let mut route=registered(&admitted,&mut worker,owner,Uuid::new_v4(),Uuid::new_v4(),now);
        let metadata=route.metadata().clone();let pipe=route.pipe;
        let raw=route.dispatch(&metadata,pipe,now).unwrap();let decoded=wire::read_request(raw.as_slice()).unwrap();
        assert_eq!(decoded.identity(),route.identity);let(_,component,_)=decoded.into_parts();assert_eq!(wire::sha(&component),metadata.component_sha);
        assert!(route.dispatch(&metadata,pipe,now).is_err());assert!(route.take_typed(&metadata,pipe,now).is_err());
        let receipt=receipt(&route,result_bytes(&route));route.complete(receipt,now).unwrap();
        let typed=serde_json::to_value(route.take_typed(&metadata,pipe,now).unwrap()).unwrap();
        assert_eq!(typed["status"],"dirty");assert_eq!(typed["staged"],1);assert_eq!(typed["worktree"],"fixture-worktree");
        assert!(typed.get("output").is_none()&&typed.get("raw").is_none());assert!(route.take_typed(&metadata,pipe,now).is_err());
    }
    #[test]
    fn abi2_registered_route_rejects_replayed_run_nonce_foreign_owner_pipe_and_abi1_bridge(){
        let(_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let registry=Abi2InactiveRegistry::new();let owner=Uuid::new_v4();let now=Instant::now();
        let admitted=AdmittedAbi2Inactive::fixture(&registry,&mut worker,owner,now);
        let run=Uuid::new_v4();let nonce=Uuid::new_v4();let mut route=registered(&admitted,&mut worker,owner,run,nonce,now);
        let metadata=route.metadata().clone();let mut foreign=metadata.clone();foreign.owner_generation=Uuid::new_v4();let pipe=route.pipe;
        assert!(route.dispatch(&foreign,pipe,now).is_err());assert!(route.dispatch(&metadata,Uuid::new_v4(),now).is_err());
        let ctx=context();let req=request(ctx.clone(),run,now);let grant=admitted.grant_fixture(ctx.clone(),run,nonce,req.digest(),now+Duration::from_secs(5));
        assert!(admitted.register_run_fixture(&mut worker,grant,owner,&ctx,req.digest(),now).is_err());
        route.dispatch(&metadata,pipe,now).unwrap();drop(route);
        let run2=Uuid::new_v4();let req=request(ctx.clone(),run2,now);let grant=admitted.grant_fixture(ctx.clone(),run2,nonce,req.digest(),now+Duration::from_secs(5));
        assert!(admitted.register_run_fixture(&mut worker,grant,owner,&ctx,req.digest(),now).is_err());
        let grant=admitted.grant_fixture(ctx.clone(),run2,Uuid::new_v4(),req.digest(),now+Duration::from_secs(5));
        assert!(admitted.register_run(&mut worker,grant,owner,&ctx,req.digest(),now).is_err());
    }
    #[test]
    fn abi2_registered_route_revoke_tamper_and_exact_terminal_cleanup_are_fail_closed(){
        let(_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let registry=Abi2InactiveRegistry::new();let owner=Uuid::new_v4();let now=Instant::now();
        let admitted=AdmittedAbi2Inactive::fixture(&registry,&mut worker,owner,now);
        let mut route=registered(&admitted,&mut worker,owner,Uuid::new_v4(),Uuid::new_v4(),now);
        let metadata=route.metadata().clone();let pipe=route.pipe;route.dispatch(&metadata,pipe,now).unwrap();
        let mut foreign=receipt(&route,result_bytes(&route));foreign.pipe=Uuid::new_v4();assert!(route.complete(foreign,now).is_err());
        let mut output=result_bytes(&route);output[81]=2;let bad=receipt(&route,output);route.complete(bad,now).unwrap();
        assert!(route.take_typed(&metadata,pipe,now).is_err());assert!(route.lease.cancelled(now));
        let mut route=registered(&admitted,&mut worker,owner,Uuid::new_v4(),Uuid::new_v4(),now);
        let metadata=route.metadata().clone();let pipe=route.pipe;route.dispatch(&metadata,pipe,now).unwrap();
        route.cancel(&metadata,pipe).unwrap();let done=receipt(&route,result_bytes(&route));
        assert!(route.complete(done,now).is_err());assert!(matches!(route.phase,Phase::RetiredClean));
        let mut route=registered(&admitted,&mut worker,owner,Uuid::new_v4(),Uuid::new_v4(),now);
        let metadata=route.metadata().clone();let pipe=route.pipe;route.dispatch(&metadata,pipe,now).unwrap();
        registry.retire_context();let done=receipt(&route,result_bytes(&route));
        assert!(route.complete(done,now).is_err());assert!(route.take_typed(&metadata,pipe,now).is_err());
    }
}
