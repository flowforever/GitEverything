//! Concrete native-only executable registry and activation transaction.
//! Separate from declarative v1/harness v2. Inactive enrollment is gated by
//! independently trusted catalog/owner issuers; launch/cleanup stay closed.
//! No IPC, disk install, external execution or
//! renderer authority. The registry mechanics are actual, in-memory only.
use super::*;
use crate::extensions::broker::component_snapshot::{InstalledComponentIdentity,VerifiedExecutable};
use std::{collections::BTreeMap,sync::{Arc,Weak,atomic::{AtomicBool,Ordering}}};

pub(crate) mod invocation;
pub(crate) mod native_broker;
mod output_publication;
// The ABI1-backed synthetic transport remains test-only; the actual native
// ABI2 registered path must never convert a legacy installed registry row.
#[cfg(test)]
mod snapshot_transport;
mod registered_snapshot_transport;
pub(in crate::extensions::broker) mod permission_ledger;
pub(in crate::extensions::broker) mod enrollment;

const MAX_INSTALLED:usize=32;
const MAX_ACTIVE:usize=64;
// Per-operation ceiling for future independently authorized typed Host calls.
// Reserve the worst-case data exposure before binding a one-use approval;
// never refund a reservation on a later failure, cancellation, or short result.
// This is a bounded native counter, not permission or production authority.
const MAX_TYPED_HOST_CALLS:u32=16;
const MAX_TYPED_HOST_BYTES:u32=256*1024;
const MAX_TYPED_HOST_CALL_BYTES:u32=128*1024;
#[derive(Debug,Default,Clone,Copy,PartialEq,Eq)]
struct HostCallBudget{calls:u32,reserved_bytes:u32}
impl HostCallBudget{
    fn reserve(&mut self,bytes:u32)->Result<()>{
        if bytes>MAX_TYPED_HOST_CALL_BYTES{return Err(Error::Denied);}
        let calls=self.calls.checked_add(1).ok_or(Error::Denied)?;
        let reserved_bytes=self.reserved_bytes.checked_add(bytes).ok_or(Error::Denied)?;
        if calls>MAX_TYPED_HOST_CALLS||reserved_bytes>MAX_TYPED_HOST_BYTES{return Err(Error::Denied);}
        *self=Self{calls,reserved_bytes};Ok(())
    }
}
#[derive(Debug,Clone,PartialEq,Eq)]
struct Stamp{registry:Uuid,epoch:Uuid,incarnation:Uuid,identity:InstalledComponentIdentity,enrollment:Option<enrollment::EnrollmentBinding>}
struct Installed{incarnation:Uuid,snapshot:VerifiedExecutable,enrollment:Option<enrollment::EnrollmentBinding>}
struct RegistryState{epoch:Uuid,installed:BTreeMap<String,Installed>,active:BTreeMap<Uuid,Weak<OperationSignal>>,permissions:permission_ledger::Ledger}
struct OperationSignal{revoked:AtomicBool}
impl OperationSignal{
    fn cancel(&self){self.revoked.store(true,Ordering::Release);}
    fn is_cancelled(&self)->bool{self.revoked.load(Ordering::Acquire)}
}
impl RegistryState{
    fn invalidate(&mut self){
        // A native supervisor may poll this per-operation signal immediately.
        // No callback, process kill, or arbitrary guest code under registry lock.
        for signal in self.active.values(){if let Some(s)=signal.upgrade(){s.cancel();}}
        self.active.clear();self.permissions.invalidate();self.epoch=Uuid::new_v4();
    }
}

// Retain ownership of the actual enrollment authority; the small alternate is test-only.
#[cfg_attr(test, allow(clippy::large_enum_variant))]
enum InstallAuthority{
    Enrollment(enrollment::EnrollmentAuthority),
    #[cfg(test)] Fixture,
}
struct ApprovedInstall{snapshot:VerifiedExecutable,authority:InstallAuthority}
impl InstallAuthority{
    fn permits(&self,registry:Uuid,epoch:Uuid,id:&InstalledComponentIdentity)->bool{
        match self {
            Self::Enrollment(authority)=>authority.permits(registry,epoch,id),
            #[cfg(test)] Self::Fixture=>true,
        }
    }
    fn enrollment(&self)->Option<enrollment::EnrollmentBinding>{
        match self{
            Self::Enrollment(authority)=>Some(authority.binding().clone()),
            #[cfg(test)] Self::Fixture=>None,
        }
    }
}
/// Once Core has an actual verified acquisition/native consent path, this
/// registry can own its immutable inactive snapshots. It has no persisted
/// representation, filesystem path, plugin callback or enabled flag.
pub(crate) struct ExecutableRegistry{instance:Uuid,state:Mutex<RegistryState>}
impl ExecutableRegistry{
    pub(crate) fn new()->Self{Self{instance:Uuid::new_v4(),state:Mutex::new(RegistryState{epoch:Uuid::new_v4(),installed:BTreeMap::new(),active:BTreeMap::new(),permissions:permission_ledger::Ledger::default()})}}
    fn install(&self,approved:ApprovedInstall)->Result<Stamp>{
        self.install_at_epoch(approved,None)
    }
    fn install_at_epoch(&self,approved:ApprovedInstall,expected_epoch:Option<(Uuid,Instant)>)->Result<Stamp>{
        let id=approved.snapshot.revalidate().map_err(|_|Error::Denied)?;
        let mut state=self.state.lock().map_err(|_|Error::State)?;
        if expected_epoch.is_some_and(|(expected,expiry)|expected!=state.epoch||Instant::now()>=expiry){return Err(Error::Stale);}
        if !approved.authority.permits(self.instance,state.epoch,&id){return Err(Error::Denied);}
        if state.installed.len()>=MAX_INSTALLED || state.installed.contains_key(&id.id){return Err(Error::State);}
        let incarnation=Uuid::new_v4();state.invalidate();
        let enrollment=approved.authority.enrollment();
        state.installed.insert(id.id.clone(),Installed{incarnation,snapshot:approved.snapshot,enrollment:enrollment.clone()});
        Ok(Stamp{registry:self.instance,epoch:state.epoch,incarnation,identity:id,enrollment})
    }
    fn same<'a>(&self,state:&'a RegistryState,stamp:&Stamp)->Result<&'a Installed>{
        if stamp.registry!=self.instance||stamp.epoch!=state.epoch{return Err(Error::Stale);}
        let row=state.installed.get(&stamp.identity.id).ok_or(Error::Stale)?;
        if row.incarnation!=stamp.incarnation||row.enrollment!=stamp.enrollment||row.snapshot.revalidate().map_err(|_|Error::Stale)?!=stamp.identity{return Err(Error::Stale);}
        Ok(row)
    }
    /// Explicit exact removal. A stale handle never removes its replacement;
    /// even a byte-identical reinstall obtains a new epoch/incarnation.
    fn remove(&self,stamp:&Stamp)->Result<()>{
        let mut state=self.state.lock().map_err(|_|Error::State)?;
        self.same(&state,stamp)?;state.installed.remove(&stamp.identity.id);state.invalidate();Ok(())
    }
    /// Current native observation of an already installed immutable identity.
    /// Signed inactive enrollment does not grant activation.
    fn observe(&self,id:&InstalledComponentIdentity)->Result<Stamp>{
        let state=self.state.lock().map_err(|_|Error::State)?;
        let row=state.installed.get(&id.id).ok_or(Error::Denied)?;
        if row.snapshot.revalidate().map_err(|_|Error::Denied)?!=*id{return Err(Error::Denied);}
        Ok(Stamp{registry:self.instance,epoch:state.epoch,incarnation:row.incarnation,identity:id.clone(),enrollment:row.enrollment.clone()})
    }
    /// Never invoke a plugin, worker or UI callback with the registry held.
    /// The only closure callers perform bounded internal transaction work.
    fn with_current<T>(&self,stamp:&Stamp,apply:impl FnOnce(&Installed)->Result<T>)->Result<T>{
        let state=self.state.lock().map_err(|_|Error::State)?;
        apply(self.same(&state,stamp)?)
    }
    fn bind_operation(&self,stamp:&Stamp,key:SessionKey,input:&[u8])->Result<(Vec<u8>,Arc<OperationSignal>)>{
        let mut state=self.state.lock().map_err(|_|Error::State)?;
        let frame=request_frame(key.run.wire,self.same(&state,stamp)?.snapshot.component(),input)?;
        state.active.retain(|_,weak|weak.strong_count()>0);
        if state.active.len()>=MAX_ACTIVE || state.active.contains_key(&key.run.nonce){return Err(Error::State);}
        let signal=Arc::new(OperationSignal{revoked:AtomicBool::new(false)});
        state.active.insert(key.run.nonce,Arc::downgrade(&signal));Ok((frame,signal))
    }
}

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct SessionKey{session:Uuid,run:OperationKey}
struct ApprovedOperation{
    stamp:Stamp,scope:VerifiedContext,key:SessionKey,input:Box<[u8]>,expires:Instant,worker:WorkerPins,consent:Consent,
}
/// The future actual private pipe launcher must own this affine receipt. A
/// fixture-only authority cannot prove installed sandbox/worker authentication.
struct ExecutableLaunch{key:SessionKey,stamp:Stamp,scope:VerifiedContext,pipe:Uuid,worker:WorkerPins,authority:PrivateLaunch}
struct ExecutableCompletion{key:SessionKey,pipe:Uuid,worker:WorkerPins,raw:Vec<u8>,cleanup:TerminalCleanup}
enum Lifecycle{
    Prepared(Vec<u8>),Awaiting,Terminal(WorkerResult),Taken,
    RevokedNeedsCleanup,RevokedClean,
}
/// These fields are native-stamped, not decoded from guest bytes. Raw
/// worker output remains untrusted and cannot be a ViewModel/IPC callback;
/// future typed output schema + host target publisher is a separate gate.
struct HostTransformResult{
    session:Uuid,run:Uuid,context:VerifiedContext,registry_epoch:Uuid,
    installed:InstalledComponentIdentity,sequence:u32,result:WorkerResult,
}
struct ExecutableOperation<'a>{
    registry:&'a ExecutableRegistry,stamp:Stamp,scope:VerifiedContext,key:SessionKey,
    pipe:Uuid,worker:WorkerPins,deadline:Instant,state:Mutex<Lifecycle>,signal:Arc<OperationSignal>,
    // Always created with the exact operation; a new permission or result
    // cannot reset this counter. Only the native typed Host contract may reserve.
    host_budget:Mutex<HostCallBudget>,
}
impl ExecutableOperation<'_>{
    fn retire(state:&mut Lifecycle){
        *state=match state{
            Lifecycle::Prepared(_)|Lifecycle::Awaiting|Lifecycle::RevokedNeedsCleanup=>Lifecycle::RevokedNeedsCleanup,
            Lifecycle::Terminal(_)|Lifecycle::Taken|Lifecycle::RevokedClean=>Lifecycle::RevokedClean,
        };
    }
    fn check_owner(&self,key:SessionKey)->Result<()>{if key==self.key{Ok(())}else{Err(Error::Denied)}}
    fn retire_owned(&self,key:SessionKey)->Result<()>{
        self.check_owner(key)?;
        let mut state=self.state.lock().map_err(|_|Error::State)?;
        self.signal.cancel();
        Self::retire(&mut state);
        Ok(())
    }
    /// Registry before operation lock. Revalidation + state transition are
    /// one bounded transaction. Registry change/expiry/context change retire
    /// the operation; cancellation remains available to the exact owner even
    /// after registry removal. No locks across actual pipe/OS work.
    fn current<T>(&self,key:SessionKey,context:&VerifiedContext,apply:impl FnOnce(&mut Lifecycle)->Result<T>)->Result<T>{
        self.check_owner(key)?;
        if self.signal.is_cancelled()||context!=&self.scope||Instant::now()>=self.deadline{self.retire_owned(key)?;return Err(Error::Stale);}
        let result=self.registry.with_current(&self.stamp,|_|{
            let mut state=self.state.lock().map_err(|_|Error::State)?;
            if self.signal.is_cancelled()||Instant::now()>=self.deadline{Self::retire(&mut state);return Err(Error::Stale);}
            apply(&mut state)
        });
        if matches!(result,Err(Error::Stale)){self.retire_owned(key)?;}
        result
    }
    fn dispatch(&self,key:SessionKey,context:&VerifiedContext)->Result<Vec<u8>>{
        self.current(key,context,|state|{
            if !matches!(state,Lifecycle::Prepared(_)){return Err(Error::State);}
            match std::mem::replace(state,Lifecycle::Awaiting){
                Lifecycle::Prepared(frame)=>Ok(frame),_=>Err(Error::State),
            }
        })
    }
    fn cancel(&self,key:SessionKey)->Result<()>{self.retire_owned(key)}
    fn cancel_requested(&self)->bool{self.signal.is_cancelled()||Instant::now()>=self.deadline}
    /// Exact private terminal cleanup receipt. A foreign pipe or worker
    /// receipt may not alter this operation. On cancellation/staleness discard
    /// output but remember cleanup, never manufacture success or ack.
    fn complete(&self,key:SessionKey,context:&VerifiedContext,receipt:ExecutableCompletion)->Result<()>{
        self.check_owner(key)?;
        if receipt.key!=self.key||receipt.pipe!=self.pipe||receipt.worker!=self.worker||!receipt.cleanup.fixture_allowed(){return Err(Error::Denied);}
        let result=self.current(key,context,|state|{
            match state{
                Lifecycle::Awaiting=>match response_frame(key.run.wire,&receipt.raw){
                    Ok(r)=>{*state=Lifecycle::Terminal(r);Ok(())},
                    Err(e)=>{*state=Lifecycle::RevokedClean;Err(e)}
                },
                Lifecycle::RevokedNeedsCleanup=>{*state=Lifecycle::RevokedClean;Err(Error::Stale)},
                Lifecycle::Prepared(_)=>{*state=Lifecycle::RevokedClean;Err(Error::State)},
                _=>Err(Error::State),
            }
        });
        if matches!(result,Err(Error::Stale)){
            // Stale registry/context/expiry already retired the op. Exact
            // cleanup ownership was checked above, no result returned.
            let mut state=self.state.lock().map_err(|_|Error::State)?;
            if matches!(*state,Lifecycle::RevokedNeedsCleanup){*state=Lifecycle::RevokedClean;}
        }
        result
    }
    fn take_result(&self,key:SessionKey,context:&VerifiedContext)->Result<HostTransformResult>{
        self.current(key,context,|state|{
            if !matches!(state,Lifecycle::Terminal(_)){return Err(Error::State);}
            match std::mem::replace(state,Lifecycle::Taken){
                Lifecycle::Terminal(result)=>Ok(HostTransformResult{session:key.session,run:key.run.nonce,
                    context:self.scope.clone(),registry_epoch:self.stamp.epoch,installed:self.stamp.identity.clone(),
                    sequence:1,result}),
                _=>Err(Error::State),
            }
        })
    }
}
impl Drop for ExecutableOperation<'_>{
    fn drop(&mut self){self.signal.cancel();}
}
/// Join actual installed snapshot identity to the *same* bounded frame codec
/// used by the existing worker transaction, not a new independent protocol.
fn prepare<'a>(registry:&'a ExecutableRegistry,approved:ApprovedOperation,launch:ExecutableLaunch)->Result<ExecutableOperation<'a>>{
    if !approved.consent.fixture_allowed()||!launch.authority.fixture_allowed()||launch.key!=approved.key||
        launch.stamp!=approved.stamp||launch.scope!=approved.scope||launch.worker!=approved.worker||!approved.worker.valid()||
        approved.stamp.enrollment.as_ref().is_some_and(|binding|!binding.matches_worker(approved.worker))||
        launch.pipe.is_nil()||approved.key.session.is_nil()||approved.key.run.nonce.is_nil()||approved.expires<=Instant::now()||approved.expires.saturating_duration_since(Instant::now())>MAX_LIFETIME{return Err(Error::Denied);}
    let(frame,signal)=registry.bind_operation(&approved.stamp,approved.key,&approved.input)?;
    Ok(ExecutableOperation{registry,stamp:approved.stamp,scope:approved.scope,key:approved.key,pipe:launch.pipe,
        worker:approved.worker,deadline:approved.expires,state:Mutex::new(Lifecycle::Prepared(frame)),signal,
        host_budget:Mutex::new(HostCallBudget::default())})
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::component_snapshot::verified_executable_fixture;
    fn context(g:u64)->VerifiedContext{VerifiedContext::verified("repo-fixture".into(),Some("wt-fixture".into()),None,"a".repeat(40),"b".repeat(40),g).unwrap()}
    fn install(registry:&ExecutableRegistry,origin:u8)->Stamp{
        registry.install(ApprovedInstall{snapshot:verified_executable_fixture(origin,COMPONENT_MAGIC.to_vec()),authority:InstallAuthority::Fixture}).unwrap()
    }
    fn authorized(registry:&ExecutableRegistry,stamp:&Stamp,scope:VerifiedContext)->ApprovedOperation{
        let input=b"immutable fixture context".to_vec();
        registry.with_current(stamp,|row|{
            let key=SessionKey{session:Uuid::new_v4(),run:OperationKey{nonce:Uuid::new_v4(),wire:WireIdentity{
                run:*Uuid::new_v4().as_bytes(),generation:*Uuid::new_v4().as_bytes(),component:sha(row.snapshot.component()),input:sha(&input)}}};
            Ok(ApprovedOperation{stamp:stamp.clone(),scope,key,input:input.into_boxed_slice(),expires:Instant::now()+Duration::from_secs(5),worker:WorkerPins{worker_digest:sha(b"synthetic worker"),deployment_digest:sha(b"synthetic deployment")},consent:Consent::SyntheticFixture})
        }).unwrap()
    }
    fn binding(a:&ApprovedOperation)->ExecutableLaunch{ExecutableLaunch{key:a.key,stamp:a.stamp.clone(),scope:a.scope.clone(),pipe:Uuid::new_v4(),worker:a.worker,authority:PrivateLaunch::SyntheticFixture}}
    fn op<'a>(r:&'a ExecutableRegistry,s:&Stamp,c:VerifiedContext)->ExecutableOperation<'a>{let a=authorized(r,s,c);let l=binding(&a);prepare(r,a,l).unwrap()}
    fn completed(o:&ExecutableOperation<'_>,raw:Vec<u8>)->ExecutableCompletion{ExecutableCompletion{key:o.key,pipe:o.pipe,worker:o.worker,raw,cleanup:TerminalCleanup::SyntheticReapedPrivatePipe}}
    fn response(o:&ExecutableOperation<'_>,data:&[u8])->Vec<u8>{
        let mut raw=Vec::from(RESPONSE_MAGIC.as_slice());o.key.run.wire.write(&mut raw);raw.push(0);raw.extend((data.len() as u32).to_be_bytes());raw.extend(data);raw
    }
    #[test]
    fn executable_acquisition_fixture_epoch_atomic_install_and_stale_confirmation(){
        use crate::extensions::broker::component_snapshot::acquisition_fixture::github_fixture_preview;
        let registry=ExecutableRegistry::new();let epoch=registry.state.lock().unwrap().epoch;
        let now=Instant::now();let preview=github_fixture_preview(epoch,now);let observed=preview.receipt();
        let stale=preview.approve(true,&observed,epoch,now).unwrap();
        let prior=install(&registry,1);registry.remove(&prior).unwrap();
        assert_eq!(registry.install_at_epoch(ApprovedInstall{snapshot:stale.snapshot,authority:InstallAuthority::Fixture},Some((stale.epoch,stale.expires))).err(),Some(Error::Stale));
        assert!(registry.state.lock().unwrap().installed.is_empty());
        let epoch=registry.state.lock().unwrap().epoch;
        let preview=github_fixture_preview(epoch,now);let observed=preview.receipt();
        let snapshot=preview.approve(true,&observed,epoch,now).unwrap();
        let installed=registry.install_at_epoch(ApprovedInstall{snapshot:snapshot.snapshot,authority:InstallAuthority::Fixture},Some((snapshot.epoch,snapshot.expires))).unwrap();
        assert_eq!(installed.identity,observed.id);
        assert_eq!(registry.observe(&observed.id).unwrap(),installed);
    }
    #[test]
    fn executable_registry_separates_origin_and_stale_identical_reinstall(){
        let r=ExecutableRegistry::new();let old=install(&r,1);assert_eq!(r.observe(&old.identity).unwrap(),old);
        assert!(r.install(ApprovedInstall{snapshot:verified_executable_fixture(1,COMPONENT_MAGIC.to_vec()),authority:InstallAuthority::Fixture}).is_err());
        r.remove(&old).unwrap();let same=install(&r,1);assert_eq!(old.identity,same.identity);assert_ne!(old,same);
        assert!(r.remove(&old).is_err());assert_eq!(r.observe(&same.identity).unwrap(),same);
        r.remove(&same).unwrap();let other=install(&r,3);assert_eq!(same.identity.package_digest,other.identity.package_digest);
        assert_ne!(same.identity.source_lock_digest,other.identity.source_lock_digest);
        assert!(r.observe(&same.identity).is_err());assert!(r.remove(&same).is_err());assert_eq!(r.observe(&other.identity).unwrap(),other);
    }
    #[test]
    fn executable_exact_installed_component_owns_request_and_host_result(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let c=context(1);let o=op(&r,&s,c.clone());
        let bytes=o.dispatch(o.key,&c).unwrap();assert_eq!(&bytes[..8],REQUEST_MAGIC);
        assert_eq!(&bytes[40..72],&s.identity.component_digest);assert_eq!(&bytes[112..120],COMPONENT_MAGIC);
        assert!(o.dispatch(o.key,&c).is_err());
        o.complete(o.key,&c,completed(&o,response(&o,b"fixture result"))).unwrap();
        let result=o.take_result(o.key,&c).unwrap();assert_eq!(result.session,o.key.session);assert_eq!(result.run,o.key.run.nonce);assert_eq!(result.context,c);
        assert_eq!(result.registry_epoch,s.epoch);assert_eq!(result.installed,s.identity);assert_eq!(result.sequence,1);assert_eq!(result.result.output,b"fixture result");
        assert!(o.take_result(o.key,&c).is_err());
    }
    #[test]
    fn executable_foreign_registry_context_and_launch_are_denied(){
        let a=ExecutableRegistry::new();let b=ExecutableRegistry::new();let stamp=install(&a,1);let other=install(&b,1);
        assert_eq!(stamp.identity,other.identity);assert!(b.with_current(&stamp,|_|Ok(())).is_err());
        let p=authorized(&a,&stamp,context(1));let mut l=binding(&p);l.stamp=other;assert!(prepare(&a,p,l).is_err());
        let o=op(&a,&stamp,context(1));assert!(o.dispatch(o.key,&context(2)).is_err());assert!(o.dispatch(o.key,&context(1)).is_err());
    }
    #[test]
    fn executable_revocation_requires_exact_cleanup_discards_late_result(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let c=context(1);let o=op(&r,&s,c.clone());
        o.dispatch(o.key,&c).unwrap();o.cancel(o.key).unwrap();assert!(matches!(*o.state.lock().unwrap(),Lifecycle::RevokedNeedsCleanup));
        let mut foreign=completed(&o,response(&o,b"late"));foreign.pipe=Uuid::new_v4();
        assert_eq!(o.complete(o.key,&c,foreign),Err(Error::Denied));assert!(matches!(*o.state.lock().unwrap(),Lifecycle::RevokedNeedsCleanup));
        assert_eq!(o.complete(o.key,&c,completed(&o,response(&o,b"late"))),Err(Error::Stale));
        assert!(matches!(*o.state.lock().unwrap(),Lifecycle::RevokedClean));assert!(o.take_result(o.key,&c).is_err());
    }
    #[test]
    fn executable_pre_dispatch_cancel_and_early_terminal_require_cleanup(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let c=context(1);let o=op(&r,&s,c.clone());
        o.cancel(o.key).unwrap();assert!(o.cancel_requested());assert!(matches!(*o.state.lock().unwrap(),Lifecycle::RevokedNeedsCleanup));
        assert_eq!(o.complete(o.key,&c,completed(&o,response(&o,b"no dispatch"))),Err(Error::Stale));
        assert!(matches!(*o.state.lock().unwrap(),Lifecycle::RevokedClean));
        let early=op(&r,&s,c.clone());
        assert_eq!(early.complete(early.key,&c,completed(&early,response(&early,b"premature"))),Err(Error::State));
        assert!(matches!(*early.state.lock().unwrap(),Lifecycle::RevokedClean));assert!(early.dispatch(early.key,&c).is_err());
    }
    #[test]
    fn executable_active_bound_and_one_native_operation_registration(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let c=context(1);
        let mut ops:Vec<_>=(0..MAX_ACTIVE).map(|_|op(&r,&s,c.clone())).collect();
        let p=authorized(&r,&s,c.clone());let l=binding(&p);assert!(prepare(&r,p,l).is_err());
        let retired=ops.pop().unwrap();let signal=Arc::clone(&retired.signal);drop(retired);assert!(signal.is_cancelled());drop(signal);
        assert!(r.bind_operation(&s,ops[0].key,b"immutable fixture context").is_err());
        let replacement=op(&r,&s,c.clone());assert!(!replacement.cancel_requested());
        r.remove(&s).unwrap();assert!(ops.iter().all(|o|o.cancel_requested())&&replacement.cancel_requested());
    }
    #[test]
    fn executable_registry_removed_during_run_and_before_publication_revokes(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let c=context(1);let o=op(&r,&s,c.clone());
        o.dispatch(o.key,&c).unwrap();r.remove(&s).unwrap();assert!(o.cancel_requested(),"registry mutation must signal current child immediately");let same=install(&r,1);
        assert_eq!(o.complete(o.key,&c,completed(&o,response(&o,b"old-run"))),Err(Error::Stale));
        assert!(matches!(*o.state.lock().unwrap(),Lifecycle::RevokedClean));assert!(o.take_result(o.key,&c).is_err());
        let newer=op(&r,&same,c.clone());newer.dispatch(newer.key,&c).unwrap();
        newer.complete(newer.key,&c,completed(&newer,response(&newer,b"old publication"))).unwrap();
        r.remove(&same).unwrap();assert!(newer.take_result(newer.key,&c).is_err());
    }
    #[test]
    fn executable_expiry_foreign_operation_malformed_result_fail_closed(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let c=context(1);let o=op(&r,&s,c.clone());let other=op(&r,&s,c.clone());
        assert_eq!(o.cancel(other.key),Err(Error::Denied));o.dispatch(o.key,&c).unwrap();
        assert_eq!(o.complete(o.key,&c,completed(&other,response(&other,b"foreign"))),Err(Error::Denied));
        let mut malformed=response(&o,b"tamper");malformed.push(0);assert!(o.complete(o.key,&c,completed(&o,malformed)).is_err());assert!(o.take_result(o.key,&c).is_err());
        let mut a=authorized(&r,&s,c.clone());a.expires=Instant::now();let l=binding(&a);assert!(prepare(&r,a,l).is_err());
        let mut expired=op(&r,&s,c.clone());expired.dispatch(expired.key,&c).unwrap();expired.deadline=Instant::now();
        assert_eq!(expired.complete(expired.key,&c,completed(&expired,response(&expired,b"late"))),Err(Error::Stale));
        assert!(matches!(*expired.state.lock().unwrap(),Lifecycle::RevokedClean));assert!(expired.take_result(expired.key,&c).is_err());
    }
}
