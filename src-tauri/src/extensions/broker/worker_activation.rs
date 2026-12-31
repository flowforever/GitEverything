//! Closed executable-worker activation transaction. This owns Core-side
//! immutable request framing and result lifecycle; no process/UI/IPC callback.
//! Current registry/installed launch authority cannot mint a production lease.
use super::{PackageIdentity,VerifiedContext};
#[cfg(test)]
use super::exact_hex;
use crate::extensions::{
    registry::{PassiveEpochMode,RegistryStamp,Store},
    worker_readiness::{Readiness,REQUEST_MAGIC,RESPONSE_MAGIC,MAX_COMPONENT_BYTES,MAX_CONTEXT_BYTES,
        MAX_OUTPUT_BYTES,MAX_WALL_MILLIS},
};
use ring::digest;
use std::{sync::Mutex,time::{Duration,Instant}};
use uuid::Uuid;

// Executable-only registry and lifecycle shares this module's exact wire
// codec; old declarative diagnostic and fixtures remain unchanged.
pub(crate) mod executable;
mod snapshot_wire;
pub(crate) mod user_mode;
pub(super) mod user_mode_host;

const COMPONENT_MAGIC:&[u8;8]=b"\0asm\x0d\0\x01\0";
const MAX_REQUEST:usize=8+16+16+32+32+4+4+MAX_COMPONENT_BYTES+MAX_CONTEXT_BYTES;
const MAX_RESPONSE:usize=8+16+16+32+32+1+4+MAX_OUTPUT_BYTES;
const MAX_LIFETIME:Duration=Duration::from_millis(MAX_WALL_MILLIS);

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Error{Denied,Stale,InvalidFrame,Bounds,State}
type Result<T>=std::result::Result<T,Error>;

/// Native-only diagnostic. A real Store and exact requested identity are
/// checked; no token, opaque run handle, data or success variant is emitted.
#[derive(Debug,Clone,PartialEq,Eq)]
pub(crate) struct ActivationDenied { readiness:Readiness }
impl ActivationDenied {
    pub(crate) fn readiness(&self)->&Readiness{&self.readiness}
}

pub(crate) struct WorkerActivationHost;
impl WorkerActivationHost {
    /// Actual fail-closed Core entry for an installed worker activation.
    /// This is not exposed as an IPC command and never starts an operation.
    /// V1 enabled/declarative is insufficient; existing readiness reports ALL
    /// currently missing production gates (including immutable launch, OS,
    /// hard limits, consent and publication). No epoch or registry mutation.
    pub(crate) fn request_execution(store:&Store,id:&str,digest:&str,app_version:&str)->ActivationDenied{
        ActivationDenied{readiness:store.inspect_worker_readiness(id,digest,app_version)}
    }
}

// No production constructor for these independent authorities. Future Core
// must mint each ONLY from its real approved installed executable snapshot,
// authenticated installed image/pipe launch and actual process supervision.
// A diagnostic report or kernel capability may never become one of them.
enum MissingProductionAuthority {}
enum Consent {
    #[allow(dead_code)] Production(MissingProductionAuthority),
    #[cfg(test)] SyntheticFixture,
}
enum PrivateLaunch {
    #[allow(dead_code)] Production(MissingProductionAuthority),
    #[cfg(test)] SyntheticFixture,
}
enum TerminalCleanup {
    #[allow(dead_code)] Production(MissingProductionAuthority),
    #[cfg(test)] SyntheticReapedPrivatePipe,
}
impl Consent {
    fn fixture_allowed(&self)->bool{
        #[cfg(test)] {matches!(self,Self::SyntheticFixture)}
        #[cfg(not(test))] {false}
    }
}
impl PrivateLaunch {
    fn fixture_allowed(&self)->bool{
        #[cfg(test)] {matches!(self,Self::SyntheticFixture)}
        #[cfg(not(test))] {false}
    }
}
impl TerminalCleanup {
    fn fixture_allowed(&self)->bool{
        #[cfg(test)] {matches!(self,Self::SyntheticReapedPrivatePipe)}
        #[cfg(not(test))] {false}
    }
}

fn sha(bytes:&[u8])->[u8;32]{
    digest::digest(&digest::SHA256,bytes).as_ref().try_into().expect("SHA256 width")
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct WireIdentity{
    run:[u8;16],generation:[u8;16],component:[u8;32],input:[u8;32],
}
impl WireIdentity {
    fn valid(&self)->bool{self.run!=[0;16]&&self.generation!=[0;16]}
    fn write(&self,out:&mut Vec<u8>){
        out.extend(self.run);out.extend(self.generation);out.extend(self.component);out.extend(self.input);
    }
}
fn request_frame(id:WireIdentity,component:&[u8],input:&[u8])->Result<Vec<u8>>{
    if component.len()>MAX_COMPONENT_BYTES||input.len()>MAX_CONTEXT_BYTES{return Err(Error::Bounds);}
    if !id.valid()||!component.starts_with(COMPONENT_MAGIC)||sha(component)!=id.component||sha(input)!=id.input{
        return Err(Error::InvalidFrame);
    }
    // Wire matches independent plugin-host/src/protocol.rs, not serde or
    // plugin-selected identity. Size limits checked before allocation.
    let mut out=Vec::with_capacity(112+component.len()+input.len());
    out.extend(REQUEST_MAGIC);id.write(&mut out);
    out.extend((component.len() as u32).to_be_bytes());out.extend((input.len() as u32).to_be_bytes());
    out.extend(component);out.extend(input);
    if out.len()>MAX_REQUEST{return Err(Error::Bounds);}
    Ok(out)
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum WorkerStatus{Ok,InvalidRequest,IncompatibleAbi,ImportDenied,GuestTrap,GuestTimeout,ResponseTooLarge,FuelExhausted}
impl WorkerStatus{
    fn parse(byte:u8)->Result<Self>{
        match byte{
            0=>Ok(Self::Ok),1=>Ok(Self::InvalidRequest),2=>Ok(Self::IncompatibleAbi),3=>Ok(Self::ImportDenied),
            4=>Ok(Self::GuestTrap),5=>Ok(Self::GuestTimeout),6=>Ok(Self::ResponseTooLarge),11=>Ok(Self::FuelExhausted),
            // Supervisor-only terminal codes and unknown statuses cannot
            // be asserted by a worker, even on its own private pipe.
            _=>Err(Error::InvalidFrame),
        }
    }
}
#[derive(Debug,PartialEq,Eq)]
struct WorkerResult{status:WorkerStatus,output:Vec<u8>}
fn response_frame(expected:WireIdentity,raw:&[u8])->Result<WorkerResult>{
    if raw.len()>MAX_RESPONSE{return Err(Error::Bounds);}
    const HEADER:usize=8+16+16+32+32+1+4;
    if raw.len()<HEADER||!expected.valid()||raw[..8]!=RESPONSE_MAGIC{return Err(Error::InvalidFrame);}
    if raw[8..24]!=expected.run||raw[24..40]!=expected.generation||
        raw[40..72]!=expected.component||raw[72..104]!=expected.input{
        return Err(Error::InvalidFrame);
    }
    let status=WorkerStatus::parse(raw[104])?;
    let len=u32::from_be_bytes(raw[105..109].try_into().map_err(|_|Error::InvalidFrame)?) as usize;
    if len>MAX_OUTPUT_BYTES{return Err(Error::Bounds);}
    if raw.len()!=HEADER+len||status!=WorkerStatus::Ok&&len!=0{return Err(Error::InvalidFrame);}
    // Bytes stay untrusted, private, bounded; this is NOT a UI publication or
    // proof of worker/guest correctness. Future host-specific output schema
    // validation must happen before any real contribution is published.
    Ok(WorkerResult{status,output:raw[HEADER..].to_vec()})
}

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct OperationKey{nonce:Uuid,wire:WireIdentity}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct WorkerPins{worker_digest:[u8;32],deployment_digest:[u8;32]}
impl WorkerPins{
    fn valid(&self)->bool{self.worker_digest!=[0;32]&&self.deployment_digest!=[0;32]}
}
/// Affine installed snapshot/consent; no Deserialize or public constructor.
/// Bytes retained are bounded, exact immutable copies of the approved input.
struct Approval {
    package:PackageIdentity,stamp:RegistryStamp,app_version:String,scope:VerifiedContext,
    key:OperationKey,worker:WorkerPins,expires:Instant,component:Box<[u8]>,input:Box<[u8]>,consent:Consent,
}
/// Separate host-owned private pipe identity, not a PID/path/legacy token or
/// caller-supplied yes/no. Production acquisition requires all launch gates.
struct LaunchBinding {
    key:OperationKey,package:PackageIdentity,scope:VerifiedContext,
    pipe:Uuid,worker:WorkerPins,authority:PrivateLaunch,
}
/// Only the launcher owning exact private pipes, child exit and cleanup can
/// ever construct the production analogue of this receipt. No booleans here
/// for 'sandboxed' or 'reaped'; synthetic authority exists exclusively in
/// native tests. Terminal error receipt never means cancel acknowledged.
struct Completion {
    key:OperationKey,pipe:Uuid,worker:WorkerPins,
    raw:Vec<u8>,cleanup:TerminalCleanup,
}
enum Phase{Prepared(Vec<u8>),Awaiting,Terminal(WorkerResult),Taken,Revoked}
struct Activation<'a>{
    store:&'a Store,package:PackageIdentity,stamp:RegistryStamp,app_version:String,
    scope:VerifiedContext,key:OperationKey,pipe:Uuid,worker:WorkerPins,
    deadline:Instant,state:Mutex<Phase>,
}
impl Activation<'_>{
    /// Same registry lock order as passive lifecycle: registry epoch first,
    /// session state second. Bounded synchronous mutation only; no UI/provider/
    /// execution callbacks under lock. A current target resolver must supply
    /// observed context at every operation. For now even synthetic authority
    /// is test-only. Foreign identity cannot invalidate the legitimate owner.
    fn checked<T>(&self,key:OperationKey,current:&VerifiedContext,
        apply:impl FnOnce(&mut Phase)->Result<T>)->Result<T>{
        if key!=self.key{return Err(Error::Denied);}
        if current!=&self.scope||Instant::now()>=self.deadline{
            self.revoke()?;return Err(Error::Stale);
        }
        let r=self.store.with_enabled_passive_snapshot(self.package.id(),self.package.digest(),&self.app_version,
            PassiveEpochMode::RequireExisting,|package,stamp,permissions|{
                if package!=self.package||!self.stamp.matches(&stamp)||!permissions.is_empty(){
                    return Err("Worker activation stale.".into());
                }
                let mut state=self.state.lock().map_err(|_|"Worker activation stale.".to_owned())?;
                if Instant::now()>=self.deadline {*state=Phase::Revoked;return Ok(Err(Error::Stale));}
                if matches!(*state,Phase::Revoked){return Ok(Err(Error::Stale));}
                Ok(apply(&mut state))
            });
        match r {
            Ok(value)=>value,
            Err(_)=>{self.revoke()?;Err(Error::Stale)}
        }
    }
    // Consuming this *synthetic* frame marks Awaiting; before any actual
    // transport write future Core must atomically bind the active launch,
    // registry generation and consent to its dispatch state. Bytes already
    // returned here cannot be revoked retroactively. No production caller.
    fn take_request(&self,key:OperationKey,current:&VerifiedContext)->Result<Vec<u8>>{
        self.checked(key,current,|state|{
            if !matches!(state,Phase::Prepared(_)){return Err(Error::State);}
            match std::mem::replace(state,Phase::Awaiting){
                Phase::Prepared(frame)=>Ok(frame),_=>Err(Error::State),
            }
        })
    }
    fn receive(&self,key:OperationKey,current:&VerifiedContext,completion:Completion)->Result<()>{
        // An old/foreign pipe or cleanup receipt cannot terminate this run.
        if key!=self.key||completion.key!=self.key||completion.pipe!=self.pipe||
            completion.worker!=self.worker||!completion.cleanup.fixture_allowed(){
            return Err(Error::Denied);
        }
        self.checked(key,current,|state|{
            if !matches!(state,Phase::Awaiting){
                if matches!(state,Phase::Prepared(_)){*state=Phase::Revoked;}
                return Err(Error::State);
            }
            match response_frame(key.wire,&completion.raw){
                Ok(output)=>{*state=Phase::Terminal(output);Ok(())},
                Err(error)=>{*state=Phase::Revoked;Err(error)}
            }
        })
    }
    /// Native-only terminal consumption after rechecking epoch/current scope
    /// and cleanup receipt. No async UI callback or publication API exists.
    /// A future Core publisher must still perform its own atomic lifecycle
    /// check with its actual delivery state before a visible result.
    fn take_terminal(&self,key:OperationKey,current:&VerifiedContext)->Result<WorkerResult>{
        self.checked(key,current,|state|{
            if !matches!(state,Phase::Terminal(_)){return Err(Error::State);}
            match std::mem::replace(state,Phase::Taken){
                Phase::Terminal(result)=>Ok(result),_=>Err(Error::State),
            }
        })
    }
    /// Local invalidation/clear only. No process exit or terminal cancel
    /// acknowledgement asserted; future actual launcher must separately
    /// terminate and reap the exact OS child, never a reusable legacy ID.
    fn revoke(&self)->Result<()>{
        let mut state=self.state.lock().map_err(|_|Error::State)?;
        *state=Phase::Revoked;Ok(())
    }
}
impl WorkerActivationHost {
    // This staging operation consumes both independent private authorities;
    // no release build can construct either. Its mechanics and frame codec
    // are concrete reusable Core transaction logic, not a runnable adapter.
    fn prepare<'a>(store:&'a Store,approval:Approval,launch:LaunchBinding)->Result<Activation<'a>>{
        if !approval.consent.fixture_allowed()||!launch.authority.fixture_allowed()||
            launch.key!=approval.key||launch.package!=approval.package||launch.scope!=approval.scope||
            launch.pipe.is_nil()||!approval.worker.valid()||launch.worker!=approval.worker||approval.expires<=Instant::now(){
            return Err(Error::Denied);
        }
        let frame=request_frame(approval.key.wire,&approval.component,&approval.input)?;
        store.with_enabled_passive_snapshot(approval.package.id(),approval.package.digest(),&approval.app_version,
            PassiveEpochMode::RequireExisting,|package,stamp,permissions|{
                if package!=approval.package||!approval.stamp.matches(&stamp)||!permissions.is_empty()||
                    Instant::now()>=approval.expires{
                    return Err("Worker activation unavailable.".into());
                }
                Ok(())
            }).map_err(|_|Error::Stale)?;
        Ok(Activation{store,package:approval.package,stamp:approval.stamp,app_version:approval.app_version,
            scope:approval.scope,key:approval.key,pipe:launch.pipe,worker:launch.worker,
            deadline:approval.expires,state:Mutex::new(Phase::Prepared(frame))})
    }
    #[cfg(test)]
    // Fixture controls independently exercise identity, scope, bytes, lifetime and consent.
    #[allow(clippy::too_many_arguments)]
    fn fixture_approval(store:&Store,id:&str,digest:&str,version:&str,scope:VerifiedContext,
        component:Vec<u8>,expected_component:[u8;32],input:Vec<u8>,lifetime:Duration,consent:bool)->Result<Approval>{
        if !consent||scope.worktree().is_none()||lifetime.is_zero()||lifetime>MAX_LIFETIME||
            !exact_hex(digest,64){return Err(Error::Denied);}
        let expires=Instant::now().checked_add(lifetime).ok_or(Error::Bounds)?;
        let key=OperationKey{nonce:Uuid::new_v4(),wire:WireIdentity{
            run:*Uuid::new_v4().as_bytes(),generation:*Uuid::new_v4().as_bytes(),
            component:expected_component,input:sha(&input)}};
        // Validate immutable synthetic bytes before creating even a fixture
        // epoch. No active real v2 package or code can be obtained this way.
        request_frame(key.wire,&component,&input)?;
        store.with_enabled_passive_snapshot(id,digest,version,PassiveEpochMode::CreateIfAbsent,
            |package,stamp,permissions|{
                if !permissions.is_empty()||Instant::now()>=expires{return Err("Worker fixture unavailable.".into());}
                Ok(Approval{package,stamp,app_version:version.into(),scope,key,
                    worker:WorkerPins{worker_digest:sha(b"synthetic worker pin, not executable"),
                        deployment_digest:sha(b"synthetic deployment pin, not authenticated installer")},expires,
                    component:component.into_boxed_slice(),input:input.into_boxed_slice(),consent:Consent::SyntheticFixture})
            }).map_err(|_|Error::Denied)
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::worker_readiness::Blocker;
    use std::{fs,path::PathBuf,sync::Barrier,thread};
    const ID:&str="example.activation";
    const APP:&str="1.0.0-preview.1";
    const COMPONENT:&[u8]=COMPONENT_MAGIC;
    const INPUT:&[u8]=b"fixture-context";

    fn fixture()->(tempfile::TempDir,PathBuf,Store,String){
        #[cfg(unix)] let mut builder=tempfile::Builder::new();
        #[cfg(not(unix))] let builder=tempfile::Builder::new();
        #[cfg(unix)] {
            use std::os::unix::fs::PermissionsExt;
            builder.permissions(fs::Permissions::from_mode(0o700));
        }
        let temp=builder.tempdir().unwrap();
        let root=fs::canonicalize(temp.path()).unwrap();
        let source=root.join("package");fs::create_dir(&source).unwrap();
        fs::write(source.join("manifest.json"),serde_json::json!({
            "schemaVersion":1,"id":ID,"displayName":"Synthetic activation","publisher":"example","version":"1.0.0",
            "engines":{"gitEverything":">=0.14.0 <1.0.0","pluginApi":"^1.0.0"},
            "runtime":{"kind":"declarative"},"activationEvents":[],"permissions":[],
            "contributes":{"reviewProfiles":[{"id":"review","title":"Review","prompt":"Read only."}]}
        }).to_string()).unwrap();
        let app=root.join("app-data");
        let store=Store::new(app.clone(),"0.14.0".into(),APP.into());
        store.set_dev_mode(true).unwrap();
        let preview=serde_json::to_value(store.preview(&source).unwrap()).unwrap();
        let digest=preview["digest"].as_str().unwrap().to_owned();
        store.install(&source,Some(&digest)).unwrap();store.set_enabled(ID,true).unwrap();
        (temp,app,store,digest)
    }
    fn scope(generation:u64)->VerifiedContext{
        VerifiedContext::verified("repo-fixture".into(),Some("checkout-fixture".into()),None,
            "a".repeat(40),"b".repeat(40),generation).unwrap()
    }
    fn approve(store:&Store,digest:&str)->Approval{
        WorkerActivationHost::fixture_approval(store,ID,digest,APP,scope(1),
            COMPONENT.to_vec(),sha(COMPONENT),INPUT.to_vec(),MAX_LIFETIME,true).unwrap()
    }
    fn launch(approval:&Approval)->LaunchBinding{
        LaunchBinding{key:approval.key,package:approval.package.clone(),scope:approval.scope.clone(),
            pipe:Uuid::new_v4(),worker:approval.worker,authority:PrivateLaunch::SyntheticFixture}
    }
    fn begin<'a>(store:&'a Store,digest:&str)->Activation<'a>{
        let a=approve(store,digest);let l=launch(&a);
        WorkerActivationHost::prepare(store,a,l).unwrap()
    }
    fn response(id:WireIdentity,status:u8,bytes:&[u8])->Vec<u8>{
        let mut out=Vec::new();out.extend(RESPONSE_MAGIC);id.write(&mut out);
        out.push(status);out.extend((bytes.len() as u32).to_be_bytes());out.extend(bytes);out
    }
    fn completion(a:&Activation<'_>,code:u8,bytes:&[u8])->Completion{
        Completion{key:a.key,pipe:a.pipe,worker:a.worker,raw:response(a.key.wire,code,bytes),
            cleanup:TerminalCleanup::SyntheticReapedPrivatePipe}
    }

    #[test]
    fn production_activation_requests_real_store_and_never_create_epoch_or_permit(){
        let (_temp,app,store,digest)=fixture();
        let dir=app.join("extensions-v1");
        let file=dir.join("registry.json");let before=fs::read(&file).unwrap();
        assert!(!dir.join("passive-epoch-v1").exists());
        let d=WorkerActivationHost::request_execution(&store,ID,&digest,APP);
        assert_eq!(d.readiness().blockers()[0],Blocker::ExecutableSnapshotUnavailable);
        for b in [Blocker::InstalledWorkerProvenanceUnavailable,Blocker::LaunchIdentityUnavailable,
            Blocker::OsConfinementUnavailable,Blocker::HardResourceLimitsUnavailable,
            Blocker::ExecutionConsentUnavailable,Blocker::LifecyclePublicationUnavailable]{
            assert!(d.readiness().blockers().contains(&b));
        }
        assert_eq!(WorkerActivationHost::request_execution(&store,ID,&"0".repeat(64),APP).readiness().blockers()[0],Blocker::IdentityMismatch);
        assert_eq!(WorkerActivationHost::request_execution(&store,ID,&digest,"old-app").readiness().blockers()[0],Blocker::IdentityMismatch);
        assert_eq!(WorkerActivationHost::request_execution(&store,"example.foreign",&digest,APP).readiness().blockers()[0],Blocker::NotInstalled);
        assert_eq!(fs::read(&file).unwrap(),before);
        assert!(!dir.join("passive-epoch-v1").exists());
        store.set_enabled(ID,false).unwrap();
        assert_eq!(WorkerActivationHost::request_execution(&store,ID,&digest,APP).readiness().blockers()[0],Blocker::Disabled);
        assert!(!dir.join("passive-epoch-v1").exists());
    }

    #[test]
    fn host_worker_wire_exact_independent_vector_and_bounds(){
        let id=WireIdentity{run:[1;16],generation:[2;16],component:sha(COMPONENT),input:sha(INPUT)};
        let encoded=request_frame(id,COMPONENT,INPUT).unwrap();
        let hex=sha(&encoded).iter().map(|x|format!("{x:02x}")).collect::<String>();
        assert_eq!(encoded.len(),135);
        assert_eq!(hex,"3a0a84a34709047fcb6b7a3cc0bd6a70e5a470e63ef9f9b3fcbc348aa4612c16");
        assert_eq!(request_frame(id,b"not-component",INPUT),Err(Error::InvalidFrame));
        assert_eq!(request_frame(id,COMPONENT,b"changed"),Err(Error::InvalidFrame));
        assert_eq!(request_frame(WireIdentity{run:[0;16],..id},COMPONENT,INPUT),Err(Error::InvalidFrame));
        assert_eq!(request_frame(id,&vec![0;MAX_COMPONENT_BYTES+1],INPUT),Err(Error::Bounds));
        assert_eq!(request_frame(id,COMPONENT,&vec![0;MAX_CONTEXT_BYTES+1]),Err(Error::Bounds));
        assert_eq!(response_frame(id,&response(id,0,b"fixture-output")).unwrap(),
            WorkerResult{status:WorkerStatus::Ok,output:b"fixture-output".to_vec()});
        for code in [1,2,3,4,5,6,11]{
            assert!(response_frame(id,&response(id,code,b"")).is_ok());
            assert_eq!(response_frame(id,&response(id,code,b"forbidden")),Err(Error::InvalidFrame));
        }
        for code in [7,8,9,10,12,255]{
            assert_eq!(response_frame(id,&response(id,code,b"")),Err(Error::InvalidFrame));
        }
        for ix in [0,8,24,40,72,108] {
            let mut raw=response(id,0,b"fixture-output");raw[ix]^=1;
            assert!(response_frame(id,&raw).is_err());
        }
        for len in [0,8,104,108,109]{
            assert!(response_frame(id,&response(id,0,b"fixture-output")[..len]).is_err());
        }
        let mut trailing=response(id,0,b"fixture-output");trailing.push(0);
        assert_eq!(response_frame(id,&trailing),Err(Error::InvalidFrame));
        assert_eq!(response_frame(id,&response(id,0,&vec![0;MAX_OUTPUT_BYTES+1])),Err(Error::Bounds));
    }

    #[test]
    fn fixture_activation_requires_affine_exact_approval_and_independent_launch_binding(){
        let (_temp,_app,store,digest)=fixture();
        let args=|consent,lifetime,expected|WorkerActivationHost::fixture_approval(&store,ID,&digest,APP,scope(1),
            COMPONENT.to_vec(),expected,INPUT.to_vec(),lifetime,consent);
        assert!(args(false,MAX_LIFETIME,sha(COMPONENT)).is_err());
        assert!(args(true,Duration::ZERO,sha(COMPONENT)).is_err());
        assert!(args(true,MAX_LIFETIME+Duration::from_millis(1),sha(COMPONENT)).is_err());
        assert!(args(true,MAX_LIFETIME,[0;32]).is_err());
        let a=approve(&store,&digest);let mut l=launch(&a);
        l.key.nonce=Uuid::new_v4();
        assert!(matches!(WorkerActivationHost::prepare(&store,a,l),Err(Error::Denied)));
        let a=approve(&store,&digest);let mut l=launch(&a);l.scope=scope(2);
        assert!(matches!(WorkerActivationHost::prepare(&store,a,l),Err(Error::Denied)));
        let a=approve(&store,&digest);let mut l=launch(&a);l.worker.worker_digest=[0;32];
        assert!(matches!(WorkerActivationHost::prepare(&store,a,l),Err(Error::Denied)));
        let a=approve(&store,&digest);let mut l=launch(&a);l.worker.deployment_digest=[1;32];
        assert!(matches!(WorkerActivationHost::prepare(&store,a,l),Err(Error::Denied)));
        let a=approve(&store,&digest);let l=launch(&a);
        store.set_enabled(ID,false).unwrap();store.set_enabled(ID,true).unwrap();
        assert!(matches!(WorkerActivationHost::prepare(&store,a,l),Err(Error::Stale)));
    }

    #[test]
    fn one_shot_request_private_pipe_and_terminal_consumption(){
        let (_temp,_app,store,digest)=fixture();let a=begin(&store,&digest);let current=scope(1);
        let foreign=OperationKey{nonce:Uuid::new_v4(),..a.key};
        assert_eq!(a.take_request(foreign,&current),Err(Error::Denied));
        let frame=a.take_request(a.key,&current).unwrap();
        assert_eq!(frame,request_frame(a.key.wire,COMPONENT,INPUT).unwrap());
        assert_eq!(a.take_request(a.key,&current),Err(Error::State));
        let mut wrong=completion(&a,0,b"bad");wrong.pipe=Uuid::new_v4();
        assert_eq!(a.receive(a.key,&current,wrong),Err(Error::Denied));
        let mut wrong=completion(&a,0,b"bad");wrong.worker.worker_digest=[1;32];
        assert_eq!(a.receive(a.key,&current,wrong),Err(Error::Denied));
        let mut wrong=completion(&a,0,b"bad");wrong.worker.deployment_digest=[1;32];
        assert_eq!(a.receive(a.key,&current,wrong),Err(Error::Denied));
        assert_eq!(a.receive(foreign,&current,completion(&a,0,b"bad")),Err(Error::Denied));
        assert_eq!(a.receive(a.key,&current,completion(&a,0,b"fixture-output")),Ok(()));
        assert_eq!(a.receive(a.key,&current,completion(&a,0,b"replay")),Err(Error::State));
        assert_eq!(a.take_terminal(a.key,&current).unwrap(),WorkerResult{status:WorkerStatus::Ok,output:b"fixture-output".to_vec()});
        assert_eq!(a.take_terminal(a.key,&current),Err(Error::State));
        let next=begin(&store,&digest);
        assert_ne!(next.key,a.key);assert_ne!(next.pipe,a.pipe);
        next.take_request(next.key,&current).unwrap();
        assert_eq!(next.receive(next.key,&current,completion(&a,0,b"old-generation")),Err(Error::Denied));
        assert_eq!(next.receive(next.key,&current,completion(&next,5,b"")),Ok(()));
        assert_eq!(next.take_terminal(next.key,&current).unwrap(),WorkerResult{status:WorkerStatus::GuestTimeout,output:vec![]});
    }

    #[test]
    fn invalid_frame_or_pre_dispatch_response_latches_revoked(){
        let (_temp,_app,store,digest)=fixture();let a=begin(&store,&digest);let current=scope(1);
        assert_eq!(a.receive(a.key,&current,completion(&a,0,b"early")),Err(Error::State));
        assert_eq!(a.take_request(a.key,&current),Err(Error::Stale));
        let a=begin(&store,&digest);a.take_request(a.key,&current).unwrap();
        let mut bad=completion(&a,0,b"tampered");bad.raw[24]^=1;
        assert_eq!(a.receive(a.key,&current,bad),Err(Error::InvalidFrame));
        assert_eq!(a.receive(a.key,&current,completion(&a,0,b"late")),Err(Error::Stale));
        assert_eq!(a.take_terminal(a.key,&current),Err(Error::Stale));
    }

    #[test]
    fn registry_revocation_and_current_context_or_deadline_clear_unpublished_result(){
        let (_temp,_app,store,digest)=fixture();let current=scope(1);
        let a=begin(&store,&digest);a.take_request(a.key,&current).unwrap();
        a.receive(a.key,&current,completion(&a,0,b"not visible")).unwrap();
        store.set_enabled(ID,false).unwrap();store.set_enabled(ID,true).unwrap();
        assert_eq!(a.take_terminal(a.key,&current),Err(Error::Stale));
        assert_eq!(a.receive(a.key,&current,completion(&a,0,b"late")),Err(Error::Stale));
        let a=begin(&store,&digest);a.take_request(a.key,&current).unwrap();
        assert_eq!(a.receive(a.key,&scope(2),completion(&a,0,b"wrong generation")),Err(Error::Stale));
        assert_eq!(a.take_terminal(a.key,&current),Err(Error::Stale));
        let mut a=begin(&store,&digest);a.deadline=Instant::now();
        assert_eq!(a.take_request(a.key,&current),Err(Error::Stale));
        let a=begin(&store,&digest);a.take_request(a.key,&current).unwrap();
        a.revoke().unwrap();
        assert_eq!(a.receive(a.key,&current,completion(&a,0,b"cancelled late")),Err(Error::Stale));
    }

    #[test]
    fn terminal_race_cannot_deliver_twice_and_revocation_clears(){
        let (_temp,_app,store,digest)=fixture();let a=begin(&store,&digest);let current=scope(1);
        a.take_request(a.key,&current).unwrap();a.receive(a.key,&current,completion(&a,0,b"one")).unwrap();
        let barrier=Barrier::new(2);
        let outcomes=thread::scope(|s|{
            let first=s.spawn(||{barrier.wait();a.take_terminal(a.key,&current)});
            let second=s.spawn(||{barrier.wait();a.take_terminal(a.key,&current)});
            [first.join().unwrap(),second.join().unwrap()]
        });
        // A concurrent failed cross-process store lock may conservatively
        // revoke the session; regardless there can never be two consumers.
        assert!(outcomes.iter().filter(|r|r.is_ok()).count()<=1);
        for out in outcomes.into_iter().flatten(){assert_eq!(out.output.as_slice(),b"one");}
        assert!(a.take_terminal(a.key,&current).is_err());
        let a=begin(&store,&digest);a.take_request(a.key,&current).unwrap();a.receive(a.key,&current,completion(&a,0,b"revoked")).unwrap();
        a.revoke().unwrap();
        assert_eq!(a.take_terminal(a.key,&current),Err(Error::Stale));
    }
}
