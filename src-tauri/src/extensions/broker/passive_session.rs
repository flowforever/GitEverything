//! Closed passive observer lifecycle, no plugin execution or IPC.
//! The host owns admission, native generation, exact session identity and
//! bounded publication; no callbacks or provider authority are exposed.
//! Current executable/manifest capability gates remain closed in production.
use super::{opaque_label,ContextId,InstanceId,PackageIdentity,VerifiedContext};
use super::native_run::{Provider,Registration,RunBinding,RunHandle,RunRegistry};
use crate::extensions::registry::{PassiveEpochMode,RegistryStamp,Store};
use std::{sync::Mutex,time::{Duration,Instant}};
use uuid::Uuid;

type Result<T>=std::result::Result<T,String>;
fn deny()->String{"Passive Harness authority unavailable.".into()}
/// Fixed diagnostic reasons in native tests only. Production continues to
/// expose the same non-sensitive generic denial, with no identity or data.
fn deny_at(reason:&'static str)->String{
    #[cfg(test)]
    {reason.into()}
    #[cfg(not(test))]
    {let _=reason;deny()}
}

const MAX_EVENTS:usize=128;
const MAX_BYTES:usize=64*1024;
const MAX_DELTA:usize=4*1024;
const MAX_LIFETIME:Duration=Duration::from_secs(3600);

/// Private affine approval. There is deliberately no production mint method
/// yet: a later trusted host grant must bind real declared capability,
/// explicit user consent, installed descriptor and exact checkout/generation.
enum Admission {
    #[allow(dead_code)]
    InstalledCapability,
    #[cfg(test)]
    SyntheticFixture,
}
struct Approval {
    package:PackageIdentity,
    stamp:RegistryStamp,
    app_version:String,
    scope:VerifiedContext,
    provider:Provider,
    expires:Instant,
    admission:Admission,
}
impl Approval{
    fn permitted(&self)->bool{
        // Future real host grant must be implemented deliberately. Neither
        // enabled declarative package nor manifest field authorizes events.
        match self.admission{
            Admission::InstalledCapability=>false,
            #[cfg(test)]
            Admission::SyntheticFixture=>true,
        }
    }
}

#[derive(Debug,Clone,PartialEq,Eq)]
struct Identity{
    instance:InstanceId,
    context:ContextId,
    session:Uuid,
    run:RunHandle,
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Outcome{Completed,Cancelled,Failed}
#[derive(Debug,Clone,PartialEq,Eq)]
enum Signal{Started,Delta(String),Ended(Outcome)}
#[derive(Debug,Clone,PartialEq,Eq)]
struct Frame{
    identity:Identity,
    seq:u64,
    event_id:String,
    signal:Signal,
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Ingest{Accepted,Duplicate}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Phase{Waiting,Working,Terminal(Outcome)}
#[derive(Debug,Clone,PartialEq,Eq)]
struct Snapshot{phase:Phase,events:Vec<Frame>}
struct State{snapshot:Snapshot,bytes:usize,revoked:bool}

struct PassiveHost{runs:RunRegistry}
impl PassiveHost{
    fn new()->Self{Self{runs:RunRegistry::new()}}
    /// This API consumes exact trusted native consent; no wire parser or IPC.
    /// Current release cannot construct an approval usable here.
    fn attach<'a>(&'a self,store:&'a Store,approval:Approval)->Result<PassiveSession<'a>>{
        if !approval.permitted()||approval.expires<=Instant::now(){return Err(deny());}
        let instance=InstanceId::mint();
        let context=ContextId::mint();
        let session=Uuid::new_v4();
        let binding=RunBinding::verified(instance,context,approval.scope.clone(),approval.provider,
            Uuid::new_v4().to_string(),session.to_string(),Uuid::new_v4().to_string()).map_err(|_|deny())?;
        let registration=store.with_enabled_passive_snapshot(approval.package.id(),approval.package.digest(),&approval.app_version,PassiveEpochMode::RequireExisting,
            |package,stamp,_|{
                if package!=approval.package||!approval.stamp.matches(&stamp)||approval.expires<=Instant::now(){return Err(deny());}
                self.runs.register_passive(binding,approval.expires.saturating_duration_since(Instant::now()),true).map_err(|_|deny())
            })?;
        let identity=Identity{instance,context,session,run:registration.handle()};
        Ok(PassiveSession{host:self,store,approval,registration,identity,
            state:Mutex::new(State{snapshot:Snapshot{phase:Phase::Waiting,events:Vec::new()},bytes:0,revoked:false})})
    }
    #[cfg(test)]
    // Test fixture enumerates all exact approval scope and lifetime inputs.
    #[allow(clippy::too_many_arguments)]
    fn approve_fixture(store:&Store,id:&str,digest:&str,app_version:&str,scope:VerifiedContext,
        provider:Provider,lifetime:Duration,explicit:bool)->Result<Approval>{
        if !explicit||lifetime.is_zero()||lifetime>MAX_LIFETIME||scope.worktree().is_none(){return Err(deny());}
        store.with_enabled_passive_snapshot(id,digest,app_version,PassiveEpochMode::CreateIfAbsent,|package,stamp,permissions|{
            // Real installed declarative fixture, but no actual background
            // event grant. This controlled synthetic seam is test-build only.
            if !permissions.is_empty(){return Err(deny());}
            Ok(Approval{package,stamp,app_version:app_version.into(),scope,provider,
                expires:Instant::now().checked_add(lifetime).ok_or_else(deny)?,admission:Admission::SyntheticFixture})
        })
    }
}
struct PassiveSession<'a>{
    host:&'a PassiveHost,
    store:&'a Store,
    approval:Approval,
    registration:Registration<'a>,
    identity:Identity,
    state:Mutex<State>,
}
impl PassiveSession<'_>{
    fn identity(&self)->Identity{self.identity.clone()}
    /// Linearize the bounded Rust-only state mutation with registry mutation
    /// and this session's revocation. No application/UI callback, serialized
    /// result queue or provider sender may execute under either lock.
    fn checked<T>(&self,presented:&Identity,apply:impl FnOnce(&mut State)->Result<T>)->Result<T>{
        if presented!=&self.identity{return Err(deny_at("passive-foreign-identity"));}
        if !self.approval.permitted()||self.approval.expires<=Instant::now(){
            self.revoke()?;return Err(deny_at("passive-approval-expired-or-denied"));
        }
        // Layer authority errors outside ordinary invalid-frame errors.
        // A bad/different event must not revoke a legitimate observer, but
        // a failed installed lease can never be restored by re-enabling.
        let result=self.store.with_enabled_passive_snapshot(self.approval.package.id(),self.approval.package.digest(),&self.approval.app_version,PassiveEpochMode::RequireExisting,
            |package,stamp,_|{
                if package!=self.approval.package||!self.approval.stamp.matches(&stamp){return Err(deny_at("passive-registry-package-or-stamp-mismatch"));}
                let mut state=self.state.lock().map_err(|_|deny_at("passive-state-lock"))?;
                if state.revoked||self.approval.expires<=Instant::now(){return Err(deny_at("passive-revoked-or-expired"));}
                Ok(apply(&mut state))
            });
        match result{
            Ok(value)=>value,
            // Registry lock was released before local retire/clear. Fail
            // closed on a busy/unavailable registry rather than retaining
            // old data for later implicit reauthorization.
            Err(error)=>{
                self.revoke()?;
                #[cfg(test)] {Err(error)}
                #[cfg(not(test))] {let _=error;Err(deny())}
            }
        }
    }
    fn ingest(&self,frame:Frame)->Result<Ingest>{
        self.checked(&frame.identity.clone(),|state|{
            if frame.seq==0||!opaque_label(&frame.event_id){return Err(deny_at("passive-invalid-event-id"));}
            if let Some(existing)=state.snapshot.events.iter().find(|e|e.seq==frame.seq||e.event_id==frame.event_id){
                return if existing==&frame{Ok(Ingest::Duplicate)}else{Err(deny_at("passive-conflicting-duplicate"))};
            }
            let next=state.snapshot.events.len()+1;
            if next>MAX_EVENTS||frame.seq!=next as u64{return Err(deny_at("passive-count-bound-or-gap"));}
            let (phase,delta_bytes)=match (&state.snapshot.phase,&frame.signal){
                (Phase::Waiting,Signal::Started)=>(Phase::Working,0),
                (Phase::Working,Signal::Delta(text)) if !text.is_empty()&&text.len()<=MAX_DELTA&&!text.contains('\0')=>(Phase::Working,text.len()),
                (Phase::Working,Signal::Ended(outcome))=>(Phase::Terminal(*outcome),0),
                _=>return Err(deny_at("passive-phase-or-delta-bound")),
            };
            let charge=frame.event_id.len()+delta_bytes;
            let bytes=state.bytes.checked_add(charge).filter(|n|*n<=MAX_BYTES).ok_or_else(||deny_at("passive-aggregate-byte-bound"))?;
            self.host.runs.accept_event(&self.registration,None).map_err(|_|deny_at("passive-native-generation-not-active"))?;
            if matches!(phase,Phase::Terminal(_)){
                self.host.runs.complete(&self.registration).map_err(|_|deny_at("passive-native-generation-completion"))?;
            }
            // All fallible checks completed before mutation.
            state.snapshot.phase=phase;state.bytes=bytes;state.snapshot.events.push(frame);
            Ok(Ingest::Accepted)
        })
    }
    fn read(&self,identity:&Identity)->Result<Snapshot>{
        self.checked(identity,|state|Ok(state.snapshot.clone()))
    }
    /// Local observer revocation is not provider cancellation. Drop retained
    /// data immediately; no controls or legacy identifier are ever invoked.
    fn revoke(&self)->Result<()>{
        let mut state=self.state.lock().map_err(|_|deny())?;
        if state.revoked{return Ok(());}
        if !matches!(state.snapshot.phase,Phase::Terminal(_)){
            // Fail closed even if registry lease expired or was removed.
            let _=self.host.runs.complete(&self.registration);
        }
        state.revoked=true;state.bytes=0;state.snapshot.events.clear();
        Ok(())
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use std::{fs,path::PathBuf,sync::{Arc,Barrier},thread};
    const ID:&str="example.passive";
    const APP:&str="1.0.0-preview.1";
    fn fixture()->(tempfile::TempDir,PathBuf,Store,String){
        let temp=tempfile::tempdir().unwrap();let root=fs::canonicalize(temp.path()).unwrap();
        let source=root.join("package");fs::create_dir(&source).unwrap();
        fs::write(source.join("manifest.json"),serde_json::json!({
            "schemaVersion":1,"id":ID,"displayName":"Synthetic passive","publisher":"example","version":"1.0.0",
            "engines":{"gitEverything":">=0.14.0 <1.0.0","pluginApi":"^1.0.0"},
            "runtime":{"kind":"declarative"},"activationEvents":[],"permissions":[],"contributes":{"reviewProfiles":[{"id":"review","title":"Review","prompt":"Read only."}]}
        }).to_string()).unwrap();
        let store=Store::new(root.join("app-data"),"0.14.0".into(),APP.into());
        store.set_dev_mode(true).unwrap();
        let preview=serde_json::to_value(store.preview(&source).unwrap()).unwrap();
        let digest=preview["digest"].as_str().unwrap().to_owned();
        store.install(&source,Some(&digest)).unwrap();store.set_enabled(ID,true).unwrap();
        (temp,source,store,digest)
    }
    fn scope()->VerifiedContext{
        VerifiedContext::verified("repo-fixture".into(),Some("checkout-fixture".into()),None,
            "a".repeat(40),"b".repeat(40),1).unwrap()
    }
    fn approved(store:&Store,digest:&str,provider:Provider)->Approval{
        PassiveHost::approve_fixture(store,ID,digest,APP,scope(),provider,Duration::from_secs(60),true).unwrap()
    }
    fn frame(session:&PassiveSession<'_>,seq:u64,signal:Signal)->Frame{
        Frame{identity:session.identity(),seq,event_id:format!("event-{seq}"),signal}
    }
    #[test]
    fn passive_fixture_exact_install_consent_scope_sequence_and_terminal(){
        let (_temp,_source,store,digest)=fixture();let host=PassiveHost::new();
        assert!(PassiveHost::approve_fixture(&store,ID,&digest,APP,scope(),Provider::Pi,Duration::from_secs(60),false).is_err());
        assert!(PassiveHost::approve_fixture(&store,ID,&"0".repeat(64),APP,scope(),Provider::Pi,Duration::from_secs(60),true).is_err());
        let mut closed=approved(&store,&digest,Provider::Pi);closed.admission=Admission::InstalledCapability;
        assert!(host.attach(&store,closed).is_err());
        let session=host.attach(&store,approved(&store,&digest,Provider::Pi)).unwrap();
        let start=frame(&session,1,Signal::Started);
        assert_eq!(session.ingest(start.clone()).unwrap(),Ingest::Accepted);
        assert_eq!(session.ingest(start).unwrap(),Ingest::Duplicate);
        assert!(session.ingest(frame(&session,3,Signal::Ended(Outcome::Completed))).is_err());
        let delta=frame(&session,2,Signal::Delta("synthetic text".into()));
        assert_eq!(session.ingest(delta.clone()).unwrap(),Ingest::Accepted);
        let mut changed=delta;changed.signal=Signal::Delta("changed duplicate".into());
        assert!(session.ingest(changed).is_err());
        let terminal=frame(&session,3,Signal::Ended(Outcome::Completed));
        assert_eq!(session.ingest(terminal.clone()).unwrap(),Ingest::Accepted);
        assert_eq!(session.ingest(terminal).unwrap(),Ingest::Duplicate);
        assert!(session.ingest(frame(&session,4,Signal::Delta("late".into()))).is_err());
        let snapshot=session.read(&session.identity()).unwrap();
        assert_eq!(snapshot.phase,Phase::Terminal(Outcome::Completed));assert_eq!(snapshot.events.len(),3);
        session.revoke().unwrap();assert!(session.read(&session.identity()).is_err());
    }
    #[test]
    fn passive_registry_replacement_revokes_even_identical_digest_and_reenable(){
        let (_temp,source,store,digest)=fixture();let host=PassiveHost::new();
        let not_yet_attached=approved(&store,&digest,Provider::Pi);
        let before=host.attach(&store,approved(&store,&digest,Provider::Pi)).unwrap();
        before.ingest(frame(&before,1,Signal::Started)).unwrap();
        before.ingest(frame(&before,2,Signal::Delta("old retained fixture".into()))).unwrap();
        store.set_enabled(ID,false).unwrap();store.set_enabled(ID,true).unwrap();
        assert!(host.attach(&store,not_yet_attached).is_err());
        assert!(before.ingest(frame(&before,3,Signal::Ended(Outcome::Completed))).is_err());
        {
            let state=before.state.lock().unwrap();
            assert!(state.revoked);assert!(state.snapshot.events.is_empty());assert_eq!(state.bytes,0);
        }
        let after=host.attach(&store,approved(&store,&digest,Provider::OpenCode)).unwrap();
        store.uninstall(ID).unwrap();store.install(&source,Some(&digest)).unwrap();store.set_enabled(ID,true).unwrap();
        assert!(after.read(&after.identity()).is_err());
        let updated=host.attach(&store,approved(&store,&digest,Provider::OpenCode)).unwrap();
        store.uninstall(ID).unwrap();
        fs::write(source.join("README.md"),"new immutable digest").unwrap();
        let next=serde_json::to_value(store.preview(&source).unwrap()).unwrap();
        let next_digest=next["digest"].as_str().unwrap();
        assert_ne!(next_digest,&digest);
        store.install(&source,Some(next_digest)).unwrap();store.set_enabled(ID,true).unwrap();
        assert!(updated.ingest(frame(&updated,1,Signal::Started)).is_err());
        let current=host.attach(&store,approved(&store,next_digest,Provider::Pi)).unwrap();
        assert_eq!(current.ingest(frame(&current,1,Signal::Started)).unwrap(),Ingest::Accepted);
    }
    #[test]
    fn passive_fixture_expiry_aggregate_budget_and_app_update_are_closed(){
        let (temp,_source,store,digest)=fixture();let host=PassiveHost::new();
        let mut expired=approved(&store,&digest,Provider::Pi);expired.expires=Instant::now();
        assert!(host.attach(&store,expired).is_err());
        let session=host.attach(&store,approved(&store,&digest,Provider::Pi)).unwrap();
        session.ingest(frame(&session,1,Signal::Started)).unwrap();
        for seq in 2..=16{
            session.ingest(frame(&session,seq,Signal::Delta("x".repeat(MAX_DELTA)))).unwrap();
        }
        assert!(session.ingest(frame(&session,17,Signal::Delta("x".repeat(MAX_DELTA)))).is_err());
        assert_eq!(session.read(&session.identity()).unwrap().events.len(),16);
        // Rejected oversized aggregate does not consume the sequence or
        // silently fabricate completion. A valid terminal can still settle.
        session.ingest(frame(&session,17,Signal::Ended(Outcome::Completed))).unwrap();
        let limited=host.attach(&store,approved(&store,&digest,Provider::Pi)).unwrap();
        limited.ingest(frame(&limited,1,Signal::Started)).unwrap();
        for seq in 2..=MAX_EVENTS as u64{
            limited.ingest(frame(&limited,seq,Signal::Delta("x".into())))
                .unwrap_or_else(|e|panic!("bounded passive fixture event {seq} rejected: {e}"));
        }
        assert!(limited.ingest(frame(&limited,MAX_EVENTS as u64+1,Signal::Delta("extra".into()))).is_err());
        assert_eq!(limited.read(&limited.identity()).unwrap().events.len(),MAX_EVENTS);
        let other=Store::new(fs::canonicalize(temp.path()).unwrap().join("app-data"),"0.14.0".into(),"1.0.0-preview.2".into());
        other.set_enabled(ID,true).unwrap();
        assert!(session.read(&session.identity()).is_err());assert!(limited.read(&limited.identity()).is_err());
    }
    #[test]
    fn passive_foreign_identity_bounds_and_concurrent_terminal_isolation(){
        let (_temp,_source,store,digest)=fixture();let host=PassiveHost::new();
        let a=host.attach(&store,approved(&store,&digest,Provider::OpenCode)).unwrap();
        let b=host.attach(&store,approved(&store,&digest,Provider::OpenCode)).unwrap();
        assert_ne!(a.identity(),b.identity());
        assert!(b.ingest(frame(&a,1,Signal::Started)).is_err());
        assert!(!b.state.lock().unwrap().revoked);
        a.ingest(frame(&a,1,Signal::Started)).unwrap();b.ingest(frame(&b,1,Signal::Started)).unwrap();
        assert!(a.ingest(frame(&a,2,Signal::Delta("x".repeat(MAX_DELTA+1)))).is_err());
        let barrier=Arc::new(Barrier::new(2));
        thread::scope(|s|{
            let gate=Arc::clone(&barrier);let a_ref=&a;
            let left=s.spawn(move||{gate.wait();a_ref.ingest(frame(a_ref,2,Signal::Ended(Outcome::Completed)))});
            let gate=Arc::clone(&barrier);let a_ref=&a;
            let right=s.spawn(move||{gate.wait();a_ref.ingest(frame(a_ref,2,Signal::Ended(Outcome::Failed)))});
            let results=[left.join().unwrap(),right.join().unwrap()];
            assert_eq!(results.iter().filter(|r|r.is_ok()).count(),1);
        });
        assert!(matches!(a.read(&a.identity()).unwrap().phase,Phase::Terminal(_)));
        assert_eq!(b.read(&b.identity()).unwrap().phase,Phase::Working);
        assert!(b.ingest(frame(&a,3,Signal::Ended(Outcome::Cancelled))).is_err());
        b.revoke().unwrap();assert!(b.ingest(frame(&b,2,Signal::Ended(Outcome::Cancelled))).is_err());
    }
}
