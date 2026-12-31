//! Versioned native-owned executable Host intent and one-shot result contract.
//! The installed executable manifest still has zero imports/permissions.
//! No production declaration, grant, native target issuer, Host IO, callback,
//! renderer IPC or Worker import is enabled here. The test-only transaction
//! joins the existing exact executable registry, permission ledger and live
//! operation signal. A real Host adapter must use the actual native window/
//! target lease, protected owner authorization, authenticated private Worker
//! and existing verified Git/storage readers before issuing any real receipt.
//! The wire remains closed: no guest path/selector/namespace or raw output can
//! construct this native typed contract. Existing Worktree publication is not
//! reused as a permission or changed by this module.

use super::*;

const VERSION:u16=1;
const MAX_BLOB_BYTES:u32=64*1024; // same per-blob ceiling as existing verified Git adapter
const MAX_STORAGE_VALUE_BYTES:u32=16*1024; // same per-value ceiling as existing own-storage adapter
const MAX_STORAGE_SCHEMA:u32=1_000_000;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Side{Base,Head}
#[derive(Debug,Clone,PartialEq,Eq)]
struct StorageValueMeta{sha256:[u8;32],bytes:u32}
impl StorageValueMeta{
    fn valid(&self)->bool{self.sha256!=[0;32]&&(1..=MAX_STORAGE_VALUE_BYTES).contains(&self.bytes)}
}
#[derive(Debug,Clone,PartialEq,Eq)]
enum StorageAction{Read,Write{value:StorageValueMeta},Delete}
#[derive(Debug,Clone,PartialEq,Eq)]
enum Selector{
    Snapshot{selection:Uuid,side:Side},
    Diff{selection:Uuid},
    Storage{schema:u32,key:String,action:StorageAction},
}
impl Selector{
    fn permission(&self)->Permission{
        match self{Self::Snapshot{..}=>Permission::SnapshotRead,Self::Diff{..}=>Permission::DiffRead,Self::Storage{..}=>Permission::StorageOwn}
    }
    // Budget the maximum authorized content, not the actual returned metadata.
    // Read costs are conservative; writes bind the exact validated value size.
    // Delete consumes a call slot even though it carries no content bytes.
    fn reserved_bytes(&self)->u32{
        match self{
            Self::Snapshot{..}=>MAX_BLOB_BYTES,
            Self::Diff{..}=>2*MAX_BLOB_BYTES,
            Self::Storage{action,..}=>match action{
                StorageAction::Read=>MAX_STORAGE_VALUE_BYTES,
                StorageAction::Write{value}=>value.bytes,
                StorageAction::Delete=>0,
            },
        }
    }
    fn valid(&self)->bool{
        match self{
            Self::Snapshot{selection,..}|Self::Diff{selection}=>!selection.is_nil(),
            Self::Storage{schema,key,action}=>{
                (1..=MAX_STORAGE_SCHEMA).contains(schema)&&!key.is_empty()&&key.len()<=128&&
                key!="."&&key!=".."&&key.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'_'|b'-'))&&
                !matches!(action,StorageAction::Write{value} if !value.valid())
            },
        }
    }
}
#[derive(Debug,Clone,PartialEq,Eq)]
struct Intent{version:u16,selector:Selector}
impl Intent{
    fn valid_for(&self,permission:Permission)->bool{
        self.version==VERSION&&self.selector.permission()==permission&&self.selector.valid()
    }
}
/// Versioned namespace derived only from the exact immutable installed
/// identity, including independently frozen source lock/locator/material.
/// Epoch/incarnation and target remain in the grant; neither an identical
/// reinstall nor a new session inherits grant authority. Namespace is stable
/// only for the exact same immutable identity. No path, storage migration or
/// IO API is enabled; the future adapter must use an independently reviewed
/// separate namespace and actual existing validated own-storage rules.
fn storage_namespace(stamp:&Stamp)->[u8;32]{
    let i=&stamp.identity;
    let mut d=ring::digest::Context::new(&ring::digest::SHA256);
    d.update(b"GitEverything executable private storage namespace v1\0");
    for value in [&i.id,&i.publisher,&i.version,&i.app_source_version,&i.app_bundle_version]{
        d.update(&(value.len()as u64).to_be_bytes());d.update(value.as_bytes());
    }
    for value in [&i.package_digest,&i.component_digest,&i.source_lock_digest,&i.source_locator_digest,&i.resolved_material_digest]{d.update(value);}
    d.finish().as_ref().try_into().expect("SHA256")
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum BlobMode{Regular,Executable}
#[derive(Debug,Clone,PartialEq,Eq)]
struct BlobMeta{object_id:String,mode:BlobMode,bytes:u32,content_sha256:[u8;32]}
impl BlobMeta{
    fn valid(&self,oid_len:usize)->bool{
        matches!(oid_len,40|64)&&self.object_id.len()==oid_len&&
            self.object_id.bytes().all(|b|b.is_ascii_digit()||matches!(b,b'a'..=b'f'))&&
            self.object_id.bytes().any(|b|b!=b'0')&&self.bytes<=MAX_BLOB_BYTES&&self.content_sha256!=[0;32]
    }
}
#[derive(Debug,Clone,PartialEq,Eq)]
enum StorageOutcome{Read{value:Option<StorageValueMeta>},Written{value:StorageValueMeta},Deleted}
#[derive(Debug,Clone,PartialEq,Eq)]
enum Observation{
    Snapshot{selection:Uuid,revision:String,blob:BlobMeta},
    Diff{selection:Uuid,base:String,head:String,before:Option<BlobMeta>,after:Option<BlobMeta>},
    Storage{namespace:[u8;32],schema:u32,key:String,outcome:StorageOutcome},
}
/// Native typed result metadata, never guest bytes or UI/IPC payload.
/// Read bytes/actual storage effects need the separate approved host services.
#[derive(Debug,PartialEq,Eq)]
enum Projection{
    Snapshot{revision:String,blob:BlobMeta},
    Diff{base:String,head:String,before:Option<BlobMeta>,after:Option<BlobMeta>,changed:bool},
    Storage{namespace:[u8;32],schema:u32,key:String,outcome:StorageOutcome},
}
fn project(intent:&Intent,permission:Permission,stamp:&Stamp,target:&VerifiedContext,obs:Observation)->Result<Projection>{
    if !intent.valid_for(permission){return Err(Error::Denied);}
    // This contract only supports the exact prepared native Worktree scope.
    // MR/base-revision host preparation remains an independent future issuer.
    if target.worktree().is_none()||target.mr().is_some()||!target.base().bytes().any(|b|b!=b'0')||!target.head().bytes().any(|b|b!=b'0'){return Err(Error::Denied);}
    let oid_len=target.head().len();
    match (&intent.selector,obs){
        (Selector::Snapshot{selection,side},Observation::Snapshot{selection:actual,revision,blob})=>{
            let expected=match side{Side::Base=>target.base(),Side::Head=>target.head()};
            if *selection!=actual||revision!=expected||!blob.valid(oid_len){return Err(Error::Denied);}
            Ok(Projection::Snapshot{revision,blob})
        },
        (Selector::Diff{selection},Observation::Diff{selection:actual,base,head,before,after})=>{
            if *selection!=actual||base!=target.base()||head!=target.head()||before.is_none()&&after.is_none()||
                before.as_ref().is_some_and(|b|!b.valid(oid_len))||after.as_ref().is_some_and(|b|!b.valid(oid_len)){
                return Err(Error::Denied);
            }
            // Independently known Git object identity is immutable. A pair
            // claiming the same object with different length/digest is invalid.
            if let (Some(b),Some(a))=(&before,&after){
                if b.object_id==a.object_id&&(b.bytes!=a.bytes||b.content_sha256!=a.content_sha256){return Err(Error::Denied);}
            }
            let changed=before.as_ref().map(|b|(&b.object_id,b.mode))!=after.as_ref().map(|b|(&b.object_id,b.mode));
            Ok(Projection::Diff{base,head,before,after,changed})
        },
        (Selector::Storage{schema,key,action},Observation::Storage{namespace,schema:actual_schema,key:actual_key,outcome})=>{
            if namespace!=storage_namespace(stamp)||*schema!=actual_schema||key!=&actual_key{return Err(Error::Denied);}
            let valid=match (action,&outcome){
                (StorageAction::Read,StorageOutcome::Read{value})=>value.as_ref().is_none_or(StorageValueMeta::valid),
                (StorageAction::Write{value},StorageOutcome::Written{value:actual})=>value==actual&&actual.valid(),
                (StorageAction::Delete,StorageOutcome::Deleted)=>true,
                _=>false,
            };
            if !valid{return Err(Error::Denied);}
            Ok(Projection::Storage{namespace,schema:actual_schema,key:actual_key,outcome})
        },
        _=>Err(Error::Denied),
    }
}

// No production authority. The actual native issuer must independently
// join the signed installed Worker, exact operation and prepared target
// with an explicit declared/owner-approved capability and host selector.
enum MissingExecutableHostIssuer{}
// The test-only fixture owns the complete affine approval; production remains uninhabited.
#[cfg_attr(test, allow(clippy::large_enum_variant))]
enum HostApproval{
    Production(MissingExecutableHostIssuer),
    #[cfg(test)] Fixture(FixtureApproval),
}
#[cfg(test)]
#[derive(Debug,Clone,PartialEq,Eq)]
struct FixtureTarget{window:Uuid,revision:Uuid,context:VerifiedContext,deadline:Instant}
#[cfg(test)]
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct Invocation{key:SessionKey,pipe:Uuid,worker:WorkerPins}
#[cfg(test)]
impl Invocation{
    fn of(op:&ExecutableOperation<'_>)->Self{Self{key:op.key,pipe:op.pipe,worker:op.worker}}
}
#[cfg(test)]
struct FixtureApproval{request:RequestId,binding:Binding,invocation:Invocation,signal:Weak<OperationSignal>,target:FixtureTarget,intent:Intent}
#[cfg(test)]
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct HostCallKey{request:RequestId,call:Uuid}
#[cfg(test)]
struct FixtureReceipt{key:HostCallKey,invocation:Invocation,target:FixtureTarget,intent:Intent,observation:Observation}
#[cfg(test)]
enum Phase{Waiting,Ready(Projection),Taken,Retired}
#[cfg(test)]
struct HostCall{
    key:HostCallKey,binding:Binding,invocation:Invocation,target:FixtureTarget,intent:Intent,
    signal:Arc<OperationSignal>,deadline:Instant,phase:Phase,
}
#[cfg(test)]
impl HostCall{
    fn live_operation(registry:&RegistryState,op:&ExecutableOperation<'_>)->Result<()>{
        op.registry.same(registry,&op.stamp)?;
        if op.signal.is_cancelled()||Instant::now()>=op.deadline||
            registry.active.get(&op.key.run.nonce).and_then(Weak::upgrade).is_none_or(|s|!Arc::ptr_eq(&s,&op.signal)){
            return Err(Error::Stale);
        }
        Ok(())
    }
    fn target_matches(target:&FixtureTarget,op:&ExecutableOperation<'_>)->bool{
        !target.window.is_nil()&&!target.revision.is_nil()&&target.context==op.scope&&
            target.context.worktree().is_some()&&target.context.mr().is_none()&&Instant::now()<target.deadline
    }
    fn bind(op:&ExecutableOperation<'_>,approval:HostApproval,current:&FixtureTarget,intent:&Intent)->Result<Self>{
        let a=match approval{HostApproval::Fixture(a)=>a,HostApproval::Production(sealed)=>match sealed{}};
        if a.binding.stamp!=op.stamp||a.binding.target!=op.scope||a.invocation!=Invocation::of(op)||
            &a.target!=current||&a.intent!=intent||!intent.valid_for(a.binding.permission)||!Self::target_matches(current,op){
            return Err(Error::Denied);
        }
        // Same registry -> operation order as existing publication gate.
        // Only bounded in-memory fixture transitions; never IO/callback.
        let mut registry=op.registry.state.lock().map_err(|_|Error::State)?;
        Self::live_operation(&registry,op)?;
        // Approval belongs to the exact original live allocation, not merely
        // reusable labels. A dead or substituted signal cannot consume it.
        let approved_signal=a.signal.upgrade().ok_or(Error::Denied)?;
        if !Arc::ptr_eq(&approved_signal,&op.signal)||approved_signal.is_cancelled(){return Err(Error::Denied);}
        let operation=op.state.lock().map_err(|_|Error::State)?;
        if !matches!(&*operation,Lifecycle::Awaiting){return Err(Error::State);}
        let now=Instant::now();
        let row=registry.permissions.exact(a.request,&a.binding,now).map_err(|_|Error::Stale)?;
        let expires=match row.status{Status::FixtureGranted{expires} if expires>now=>expires,_=>return Err(Error::Denied)};
        let deadline=expires.min(row.expires).min(op.deadline).min(current.deadline);
        if now>=deadline{return Err(Error::Stale);}
        // Registry -> operation -> budget, all bounded in-memory transitions.
        // Invalid/foreign/replayed approval never reaches reservation. A
        // limit refusal retires this exact grant; no retry/refund or host IO.
        let mut budget=op.host_budget.lock().map_err(|_|Error::State)?;
        if let Err(error)=budget.reserve(intent.selector.reserved_bytes()){
            row.status=Status::Revoked;
            return Err(error);
        }
        if op.signal.is_cancelled()||Instant::now()>=deadline{
            row.status=Status::Revoked;return Err(Error::Stale);
        }
        let call=Uuid::new_v4();
        row.status=Status::FixtureHostBound{expires:deadline,call};
        Ok(Self{key:HostCallKey{request:a.request,call},binding:a.binding,invocation:a.invocation,target:a.target,intent:a.intent,
            signal:Arc::clone(&op.signal),deadline,phase:Phase::Waiting})
    }
    fn current<T>(&mut self,op:&ExecutableOperation<'_>,target:&FixtureTarget,apply:impl FnOnce(&mut Self,&mut Entry)->Result<T>)->Result<T>{
        // A foreign invocation or same-label different window/target cannot
        // retire or consume the real call. A real host recheck must own the
        // native target lock before this bounded transition is permitted.
        if self.invocation!=Invocation::of(op)||self.binding.stamp!=op.stamp||
            self.binding.target!=op.scope||!Arc::ptr_eq(&self.signal,&op.signal){return Err(Error::Denied);}
        if target.window!=self.target.window{return Err(Error::Denied);}
        if matches!(&self.phase,Phase::Taken|Phase::Retired){return Err(Error::Stale);}
        let result=(||{
            if target!=&self.target||!Self::target_matches(target,op)||Instant::now()>=self.deadline{return Err(Error::Stale);}
            let mut registry=op.registry.state.lock().map_err(|_|Error::State)?;
            Self::live_operation(&registry,op)?;
            let operation=op.state.lock().map_err(|_|Error::State)?;
            if !matches!(&*operation,Lifecycle::Awaiting){return Err(Error::Stale);}
            let now=Instant::now();
            if now>=self.deadline{return Err(Error::Stale);}
            let row=registry.permissions.exact(self.key.request,&self.binding,now).map_err(|_|Error::Stale)?;
            if !matches!(row.status,Status::FixtureHostBound{expires,call} if call==self.key.call&&expires==self.deadline&&now<expires){return Err(Error::Stale);}
            let result=apply(self,row);
            if result.is_err(){row.status=Status::Revoked;}
            result
        })();
        if result.is_err()&&!matches!(&self.phase,Phase::Taken){self.phase=Phase::Retired;}
        result
    }
    fn complete(&mut self,op:&ExecutableOperation<'_>,target:&FixtureTarget,receipt:FixtureReceipt)->Result<()>{
        // Never let another slot/receipt consume the exact still-live call.
        if receipt.key!=self.key||receipt.invocation!=self.invocation||receipt.target!=self.target||receipt.intent!=self.intent{
            return Err(Error::Denied);
        }
        self.current(op,target,|this,row|{
            if !matches!(&this.phase,Phase::Waiting){return Err(Error::State);}
            let projected=match project(&this.intent,this.binding.permission,&this.binding.stamp,&this.binding.target,receipt.observation){
                Ok(p)=>p,Err(e)=>{row.status=Status::Revoked;return Err(e);}
            };
            if Instant::now()>=this.deadline{row.status=Status::Revoked;return Err(Error::Stale);}
            this.phase=Phase::Ready(projected);Ok(())
        })
    }
    fn take(&mut self,op:&ExecutableOperation<'_>,target:&FixtureTarget,key:HostCallKey)->Result<Projection>{
        if key!=self.key{return Err(Error::Denied);}
        self.current(op,target,|this,row|{
            if !matches!(&this.phase,Phase::Ready(_)){return Err(Error::State);}
            if Instant::now()>=this.deadline{row.status=Status::Revoked;return Err(Error::Stale);}
            // Consume permission and ready result together under registry
            // and exact operation locks. No second call/result can reuse it.
            row.status=Status::Revoked;
            match std::mem::replace(&mut this.phase,Phase::Taken){Phase::Ready(value)=>Ok(value),_=>Err(Error::State)}
        })
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::component_snapshot::verified_executable_fixture;
    fn install(r:&ExecutableRegistry,origin:u8)->Stamp{
        r.install(ApprovedInstall{snapshot:verified_executable_fixture(origin,COMPONENT_MAGIC.to_vec()),authority:InstallAuthority::Fixture}).unwrap()
    }
    fn context(generation:u64)->VerifiedContext{
        VerifiedContext::verified("repo-fixture".into(),Some("wt-fixture".into()),None,"a".repeat(40),"b".repeat(40),generation).unwrap()
    }
    fn operation<'a>(r:&'a ExecutableRegistry,s:&Stamp,ctx:&VerifiedContext)->ExecutableOperation<'a>{
        let input=b"synthetic typed host input".to_vec();
        let component=r.with_current(s,|row|Ok(sha(row.snapshot.component()))).unwrap();
        let key=SessionKey{session:Uuid::new_v4(),run:OperationKey{nonce:Uuid::new_v4(),wire:WireIdentity{
            run:*Uuid::new_v4().as_bytes(),generation:*Uuid::new_v4().as_bytes(),component,input:sha(&input)}}};
        let worker=WorkerPins{worker_digest:sha(b"synthetic worker"),deployment_digest:sha(b"synthetic deployment")};
        let approved=ApprovedOperation{stamp:s.clone(),scope:ctx.clone(),key,input:input.into_boxed_slice(),
            expires:Instant::now()+Duration::from_secs(5),worker,consent:Consent::SyntheticFixture};
        let launch=ExecutableLaunch{key,stamp:s.clone(),scope:ctx.clone(),pipe:Uuid::new_v4(),worker,authority:PrivateLaunch::SyntheticFixture};
        let op=prepare(r,approved,launch).unwrap();
        // Fixed in-memory dispatch state only. No actual guest, process,
        // channel or OS operation is invoked by this fixture.
        op.dispatch(op.key,&op.scope).unwrap();op
    }
    fn target(ctx:&VerifiedContext)->FixtureTarget{
        FixtureTarget{window:Uuid::new_v4(),revision:Uuid::new_v4(),context:ctx.clone(),deadline:Instant::now()+Duration::from_secs(5)}
    }
    fn approved(op:&ExecutableOperation<'_>,target:&FixtureTarget,i:&Intent)->FixtureApproval{
        let binding=Binding{stamp:op.stamp.clone(),target:op.scope.clone(),permission:i.selector.permission()};
        let mut registry=op.registry.state.lock().unwrap();let now=Instant::now();
        let id=registry.permissions.request(binding.clone(),now,target.deadline).unwrap();
        registry.permissions.fixture_grant(id,&binding,now,FixtureAuthority{id,binding:binding.clone()}).unwrap();
        FixtureApproval{request:id,binding,invocation:Invocation::of(op),signal:Arc::downgrade(&op.signal),target:target.clone(),intent:i.clone()}
    }
    fn duplicate(a:&FixtureApproval)->FixtureApproval{
        FixtureApproval{request:a.request,binding:a.binding.clone(),invocation:a.invocation,signal:a.signal.clone(),target:a.target.clone(),intent:a.intent.clone()}
    }
    fn snapshot(selection:Uuid)->Intent{Intent{version:VERSION,selector:Selector::Snapshot{selection,side:Side::Head}}}
    fn blob(which:char,bytes:u32)->BlobMeta{
        BlobMeta{object_id:which.to_string().repeat(40),mode:BlobMode::Regular,bytes,content_sha256:sha(which.to_string().as_bytes())}
    }
    fn observation(selection:Uuid)->Observation{Observation::Snapshot{selection,revision:"b".repeat(40),blob:blob('c',1)}}
    fn receipt(call:&HostCall,observation:Observation)->FixtureReceipt{
        FixtureReceipt{key:call.key,invocation:call.invocation,target:call.target.clone(),intent:call.intent.clone(),observation}
    }
    #[test]
    fn typed_host_exact_snapshot_bound_grant_consumed_once_and_no_replay(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);let op=operation(&r,&s,&ctx);
        let t=target(&ctx);let selection=Uuid::new_v4();let i=snapshot(selection);
        let approval=approved(&op,&t,&i);let replay=duplicate(&approval);
        let mut call=HostCall::bind(&op,HostApproval::Fixture(approval),&t,&i).unwrap();
        assert!(matches!(HostCall::bind(&op,HostApproval::Fixture(replay),&t,&i),Err(Error::Denied)));
        let grant=call.key.request;
        assert!(r.state.lock().unwrap().permissions.fixture_check(grant,&call.binding,Instant::now()).is_err());
        call.complete(&op,&t,receipt(&call,observation(selection))).unwrap();
        let key=call.key;
        assert_eq!(call.take(&op,&t,key).unwrap(),Projection::Snapshot{revision:"b".repeat(40),blob:blob('c',1)});
        assert!(call.take(&op,&t,key).is_err());
        assert!(call.complete(&op,&t,receipt(&call,observation(selection))).is_err());
        assert_eq!(r.state.lock().unwrap().permissions.rows.get(&grant).unwrap().status,Status::Revoked);
    }
    #[test]
    fn typed_host_foreign_session_worker_pipe_window_and_receipt_never_consume_exact_call(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);
        let op=operation(&r,&s,&ctx);let other=operation(&r,&s,&ctx);
        let t=target(&ctx);let selection=Uuid::new_v4();let i=snapshot(selection);let a=approved(&op,&t,&i);
        assert!(HostCall::bind(&other,HostApproval::Fixture(duplicate(&a)),&t,&i).is_err());
        let mut wrong=duplicate(&a);wrong.invocation.pipe=Uuid::new_v4();
        assert!(HostCall::bind(&op,HostApproval::Fixture(wrong),&t,&i).is_err());
        let mut wrong=duplicate(&a);wrong.invocation.worker.worker_digest=[3;32];
        assert!(HostCall::bind(&op,HostApproval::Fixture(wrong),&t,&i).is_err());
        let mut wrong=duplicate(&a);wrong.invocation.key.session=Uuid::new_v4();
        assert!(HostCall::bind(&op,HostApproval::Fixture(wrong),&t,&i).is_err());
        assert!(HostCall::bind(&op,HostApproval::Fixture(duplicate(&a)),&target(&ctx),&i).is_err());
        assert!(HostCall::bind(&op,HostApproval::Fixture(duplicate(&a)),&t,&snapshot(Uuid::new_v4())).is_err());
        let mut call=HostCall::bind(&op,HostApproval::Fixture(a),&t,&i).unwrap();
        let mut wrong=receipt(&call,observation(selection));wrong.key.call=Uuid::new_v4();
        assert_eq!(call.complete(&op,&t,wrong),Err(Error::Denied));
        let mut wrong=receipt(&call,observation(selection));wrong.invocation.pipe=Uuid::new_v4();
        assert_eq!(call.complete(&op,&t,wrong),Err(Error::Denied));
        assert_eq!(call.complete(&other,&t,receipt(&call,observation(selection))),Err(Error::Denied));
        assert_eq!(call.complete(&op,&target(&ctx),receipt(&call,observation(selection))),Err(Error::Denied));
        call.complete(&op,&t,receipt(&call,observation(selection))).unwrap();
        let key=call.key;let foreign=HostCallKey{request:key.request,call:Uuid::new_v4()};
        assert_eq!(call.take(&op,&t,foreign),Err(Error::Denied));
        assert!(call.take(&op,&t,key).is_ok());
    }
    #[test]
    fn typed_host_dropped_original_same_labels_cannot_consume_approval(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);let t=target(&ctx);
        let op=operation(&r,&s,&ctx);let selection=Uuid::new_v4();let i=snapshot(selection);
        let old=approved(&op,&t,&i);let old_id=old.request;let old_binding=old.binding.clone();
        let invocation=Invocation::of(&op);let key=op.key;let pipe=op.pipe;let worker=op.worker;
        let original=Arc::downgrade(&op.signal);drop(op);assert!(original.upgrade().is_none());
        let input=b"synthetic typed host input".to_vec();
        let approved_op=ApprovedOperation{stamp:s.clone(),scope:ctx.clone(),key,input:input.into_boxed_slice(),
            expires:Instant::now()+Duration::from_secs(5),worker,consent:Consent::SyntheticFixture};
        let launch=ExecutableLaunch{key,stamp:s.clone(),scope:ctx.clone(),pipe,worker,authority:PrivateLaunch::SyntheticFixture};
        let replacement=prepare(&r,approved_op,launch).unwrap();
        replacement.dispatch(key,&ctx).unwrap();
        assert_eq!(Invocation::of(&replacement),invocation);
        assert_eq!(replacement.stamp,old_binding.stamp);assert_eq!(replacement.scope,old_binding.target);
        assert!(matches!(HostCall::bind(&replacement,HostApproval::Fixture(old),&t,&i),Err(Error::Denied)));
        // The rejected substitute did not bind or consume the existing row.
        assert!(matches!(r.state.lock().unwrap().permissions.rows.get(&old_id).unwrap().status,Status::FixtureGranted{..}));
        let fresh=approved(&replacement,&t,&i);assert_ne!(fresh.request,old_id);
        let mut call=HostCall::bind(&replacement,HostApproval::Fixture(fresh),&t,&i).unwrap();
        call.complete(&replacement,&t,receipt(&call,observation(selection))).unwrap();let key=call.key;
        assert!(call.take(&replacement,&t,key).is_ok());
    }
    #[test]
    fn typed_host_revoke_cancel_stale_generation_expiry_never_deliver_ready(){
        for case in 0..5{
            let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);let op=operation(&r,&s,&ctx);
            let t=target(&ctx);let selection=Uuid::new_v4();let i=snapshot(selection);
            let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
            call.complete(&op,&t,receipt(&call,observation(selection))).unwrap();
            let mut current=t.clone();
            match case{
                0=>r.state.lock().unwrap().permissions.revoke(call.key.request,&call.binding,Instant::now()).unwrap(),
                1=>op.cancel(op.key).unwrap(),
                2=>{current.revision=Uuid::new_v4();current.context=context(2);},
                3=>{call.deadline=Instant::now();},
                4=>{r.remove(&s).unwrap();let _=install(&r,1);},
                _=>unreachable!()
            }
            let key=call.key;assert!(call.take(&op,&current,key).is_err());
            assert!(call.take(&op,&t,key).is_err());
            assert!(matches!(&call.phase,Phase::Retired));
        }
    }
    #[test]
    fn typed_host_wrong_selected_revision_or_blob_bounds_retires_before_publication(){
        for which in 0..5{
            let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);let op=operation(&r,&s,&ctx);
            let t=target(&ctx);let selection=Uuid::new_v4();let i=snapshot(selection);
            let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
            let mut obs=observation(selection);
            if let Observation::Snapshot{selection,revision,blob}= &mut obs{
                match which{0=>*selection=Uuid::new_v4(),1=>*revision="a".repeat(40),
                    2=>blob.bytes=MAX_BLOB_BYTES+1,3=>blob.object_id="C".repeat(40),4=>blob.content_sha256=[0;32],_=>unreachable!()}
            }
            assert_eq!(call.complete(&op,&t,receipt(&call,obs)),Err(Error::Denied));
            let key=call.key;assert!(call.take(&op,&t,key).is_err());
            assert_eq!(r.state.lock().unwrap().permissions.rows.get(&key.request).unwrap().status,Status::Revoked);
        }
    }
    #[test]
    fn typed_host_exact_base_and_premature_take_or_terminal_operation_are_closed(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);let t=target(&ctx);let selection=Uuid::new_v4();
        let i=Intent{version:VERSION,selector:Selector::Snapshot{selection,side:Side::Base}};
        let op=operation(&r,&s,&ctx);
        let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
        let obs=Observation::Snapshot{selection,revision:ctx.base().into(),blob:blob('c',1)};
        call.complete(&op,&t,receipt(&call,obs.clone())).unwrap();let key=call.key;
        assert_eq!(call.take(&op,&t,key).unwrap(),Projection::Snapshot{revision:ctx.base().into(),blob:blob('c',1)});
        let op=operation(&r,&s,&ctx);let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
        let key=call.key;assert!(call.take(&op,&t,key).is_err());
        assert!(call.complete(&op,&t,receipt(&call,obs.clone())).is_err());
        assert_eq!(r.state.lock().unwrap().permissions.rows.get(&key.request).unwrap().status,Status::Revoked);
        let op=operation(&r,&s,&ctx);let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
        call.complete(&op,&t,receipt(&call,obs)).unwrap();let key=call.key;
        let mut raw=Vec::from(RESPONSE_MAGIC.as_slice());op.key.run.wire.write(&mut raw);raw.push(0);raw.extend(0u32.to_be_bytes());
        op.complete(op.key,&op.scope,ExecutableCompletion{key:op.key,pipe:op.pipe,worker:op.worker,raw,cleanup:TerminalCleanup::SyntheticReapedPrivatePipe}).unwrap();
        assert!(call.take(&op,&t,key).is_err());
    }
    #[test]
    fn typed_host_diff_host_derives_change_and_rejects_conflicting_object_identity(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);let op=operation(&r,&s,&ctx);let t=target(&ctx);
        let selection=Uuid::new_v4();let i=Intent{version:VERSION,selector:Selector::Diff{selection}};
        let before=blob('c',1);let mut after=before.clone();after.mode=BlobMode::Executable;
        let obs=Observation::Diff{selection,base:ctx.base().into(),head:ctx.head().into(),before:Some(before.clone()),after:Some(after.clone())};
        let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
        call.complete(&op,&t,receipt(&call,obs)).unwrap();let key=call.key;
        assert_eq!(call.take(&op,&t,key).unwrap(),Projection::Diff{base:ctx.base().into(),head:ctx.head().into(),before:Some(before.clone()),after:Some(after.clone()),changed:true});
        let op=operation(&r,&s,&ctx);let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
        after.content_sha256=[8;32];
        let bad=Observation::Diff{selection,base:ctx.base().into(),head:ctx.head().into(),before:Some(before),after:Some(after)};
        assert!(call.complete(&op,&t,receipt(&call,bad)).is_err());
        assert!(project(&i,Permission::DiffRead,&s,&ctx,Observation::Diff{selection,base:ctx.base().into(),head:ctx.head().into(),before:None,after:None}).is_err());
    }
    #[test]
    fn typed_host_storage_exact_namespace_schema_key_action_and_value_meta_no_io(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);let t=target(&ctx);
        let ns=storage_namespace(&s);let value=StorageValueMeta{sha256:sha(b"fixture JSON"),bytes:12};
        let cases=[(StorageAction::Read,StorageOutcome::Read{value:Some(value.clone())}),
            (StorageAction::Write{value:value.clone()},StorageOutcome::Written{value:value.clone()}),
            (StorageAction::Delete,StorageOutcome::Deleted)];
        for (action,outcome) in cases{
            let op=operation(&r,&s,&ctx);
            let i=Intent{version:VERSION,selector:Selector::Storage{schema:1,key:"private-key".into(),action}};
            let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
            let obs=Observation::Storage{namespace:ns,schema:1,key:"private-key".into(),outcome:outcome.clone()};
            call.complete(&op,&t,receipt(&call,obs)).unwrap();let key=call.key;
            assert_eq!(call.take(&op,&t,key).unwrap(),Projection::Storage{namespace:ns,schema:1,key:"private-key".into(),outcome});
        }
        let i=Intent{version:VERSION,selector:Selector::Storage{schema:1,key:"private-key".into(),action:StorageAction::Write{value:value.clone()}}};
        let good=StorageOutcome::Written{value:value.clone()};
        for obs in [
            Observation::Storage{namespace:[8;32],schema:1,key:"private-key".into(),outcome:good.clone()},
            Observation::Storage{namespace:ns,schema:2,key:"private-key".into(),outcome:good.clone()},
            Observation::Storage{namespace:ns,schema:1,key:"foreign".into(),outcome:good.clone()},
            Observation::Storage{namespace:ns,schema:1,key:"private-key".into(),outcome:StorageOutcome::Deleted},
            Observation::Storage{namespace:ns,schema:1,key:"private-key".into(),outcome:StorageOutcome::Written{value:StorageValueMeta{bytes:value.bytes+1,..value.clone()}}},
        ]{assert!(project(&i,Permission::StorageOwn,&s,&ctx,obs).is_err());}
        for key in ["../escape","outside/path","outside\\path",".","..",""]{
            assert!(!Selector::Storage{schema:1,key:key.into(),action:StorageAction::Read}.valid());
        }
        assert!(!Selector::Storage{schema:0,key:"key".into(),action:StorageAction::Read}.valid());
        assert!(!Selector::Storage{schema:1,key:"key".into(),action:StorageAction::Write{value:StorageValueMeta{sha256:[0;32],bytes:1}}}.valid());
        assert!(!Selector::Storage{schema:1,key:"key".into(),action:StorageAction::Write{value:StorageValueMeta{sha256:[1;32],bytes:MAX_STORAGE_VALUE_BYTES+1}}}.valid());
    }
    #[test]
    fn typed_host_storage_namespace_origin_separation_and_no_ambient_version_scope(){
        let r=ExecutableRegistry::new();let first=install(&r,1);let ns=storage_namespace(&first);
        r.remove(&first).unwrap();let same=install(&r,1);
        assert_eq!(storage_namespace(&same),ns);assert_ne!(same,first); // no inherited grant
        r.remove(&same).unwrap();let other=install(&r,3);
        assert_eq!(first.identity.package_digest,other.identity.package_digest);
        assert_ne!(first.identity.source_lock_digest,other.identity.source_lock_digest);
        assert_ne!(storage_namespace(&other),ns);
        let ctx=context(1);let i=snapshot(Uuid::new_v4());
        assert!(!(Intent{version:2,selector:i.selector.clone()}).valid_for(Permission::SnapshotRead));
        assert!(!i.valid_for(Permission::DiffRead));
        let no_wt=VerifiedContext::verified("repo-fixture".into(),None,None,"a".repeat(40),"b".repeat(40),1).unwrap();
        let selection=Uuid::new_v4();assert!(project(&snapshot(selection),Permission::SnapshotRead,&other,&no_wt,observation(selection)).is_err());
        let _=ctx;
    }

    #[test]
    fn typed_host_operation_budget_reserves_maximum_before_binding_and_never_refunds(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);
        let op=operation(&r,&s,&ctx);let t=target(&ctx);
        let selection=Uuid::new_v4();
        let i=Intent{version:VERSION,selector:Selector::Diff{selection}};
        let a=approved(&op,&t,&i);let replay=duplicate(&a);
        let mut first=HostCall::bind(&op,HostApproval::Fixture(a),&t,&i).unwrap();
        assert_eq!(*op.host_budget.lock().unwrap(),HostCallBudget{calls:1,reserved_bytes:2*MAX_BLOB_BYTES});
        assert!(HostCall::bind(&op,HostApproval::Fixture(replay),&t,&i).is_err());
        assert_eq!(*op.host_budget.lock().unwrap(),HostCallBudget{calls:1,reserved_bytes:2*MAX_BLOB_BYTES});
        // A very small result still consumes the full granted read ceiling.
        first.complete(&op,&t,receipt(&first,Observation::Diff{selection,base:ctx.base().into(),head:ctx.head().into(),before:None,after:Some(blob('c',1))})).unwrap();
        let key=first.key;first.take(&op,&t,key).unwrap();
        let mut second=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
        assert_eq!(*op.host_budget.lock().unwrap(),HostCallBudget{calls:2,reserved_bytes:MAX_TYPED_HOST_BYTES});
        // A malformed result retires the grant but cannot refill the budget.
        let wrong=receipt(&second,Observation::Diff{selection,base:"0".repeat(40),head:ctx.head().into(),before:None,after:Some(blob('c',1))});
        assert!(second.complete(&op,&t,wrong).is_err());
        let refused=approved(&op,&t,&i);let refused_id=refused.request;
        assert!(matches!(HostCall::bind(&op,HostApproval::Fixture(refused),&t,&i),Err(Error::Denied)));
        assert_eq!(r.state.lock().unwrap().permissions.rows.get(&refused_id).unwrap().status,Status::Revoked);
        assert_eq!(*op.host_budget.lock().unwrap(),HostCallBudget{calls:2,reserved_bytes:MAX_TYPED_HOST_BYTES});
        // A new operation is distinct, while a foreign approval cannot move quota.
        let other=operation(&r,&s,&ctx);let foreign=approved(&op,&t,&i);
        assert!(HostCall::bind(&other,HostApproval::Fixture(foreign),&t,&i).is_err());
        assert_eq!(*other.host_budget.lock().unwrap(),HostCallBudget::default());
        assert!(HostCall::bind(&other,HostApproval::Fixture(approved(&other,&t,&i)),&t,&i).is_ok());
    }

    #[test]
    fn typed_host_operation_budget_counts_zero_byte_calls_and_exact_storage_value(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);
        let op=operation(&r,&s,&ctx);let t=target(&ctx);
        let i=Intent{version:VERSION,selector:Selector::Storage{schema:1,key:"bounded".into(),action:StorageAction::Delete}};
        for _ in 0..MAX_TYPED_HOST_CALLS{
            let mut call=HostCall::bind(&op,HostApproval::Fixture(approved(&op,&t,&i)),&t,&i).unwrap();
            let obs=Observation::Storage{namespace:storage_namespace(&s),schema:1,key:"bounded".into(),outcome:StorageOutcome::Deleted};
            call.complete(&op,&t,receipt(&call,obs)).unwrap();
            let key=call.key;call.take(&op,&t,key).unwrap();
        }
        let refused=approved(&op,&t,&i);let refused_id=refused.request;
        assert!(matches!(HostCall::bind(&op,HostApproval::Fixture(refused),&t,&i),Err(Error::Denied)));
        assert_eq!(r.state.lock().unwrap().permissions.rows.get(&refused_id).unwrap().status,Status::Revoked);
        assert_eq!(*op.host_budget.lock().unwrap(),HostCallBudget{calls:MAX_TYPED_HOST_CALLS,reserved_bytes:0});
        let other=operation(&r,&s,&ctx);let value=StorageValueMeta{sha256:sha(b"exact fixture value"),bytes:19};
        let i=Intent{version:VERSION,selector:Selector::Storage{schema:1,key:"bounded".into(),action:StorageAction::Write{value:value.clone()}}};
        let call=HostCall::bind(&other,HostApproval::Fixture(approved(&other,&t,&i)),&t,&i).unwrap();
        assert_eq!(*other.host_budget.lock().unwrap(),HostCallBudget{calls:1,reserved_bytes:value.bytes});
        drop(call);
        assert_eq!(*other.host_budget.lock().unwrap(),HostCallBudget{calls:1,reserved_bytes:value.bytes});
    }

    #[test]
    fn typed_host_concurrent_calls_share_only_their_own_operation_budget(){
        let r=ExecutableRegistry::new();let s=install(&r,1);let ctx=context(1);
        let first=operation(&r,&s,&ctx);let second=operation(&r,&s,&ctx);let t=target(&ctx);
        let i=Intent{version:VERSION,selector:Selector::Diff{selection:Uuid::new_v4()}};
        let mut requests=Vec::new();
        for (op,count) in [(&first,3usize),(&second,2usize)]{
            for _ in 0..count{requests.push((op,approved(op,&t,&i)));}
        }
        let barrier=std::sync::Barrier::new(requests.len());
        let results=std::thread::scope(|scope|{
            let mut jobs=Vec::new();
            for (op,a) in requests{
                let barrier=&barrier;let target=&t;let intent=&i;
                jobs.push(scope.spawn(move||{
                    barrier.wait();
                    (op.key,HostCall::bind(op,HostApproval::Fixture(a),target,intent).is_ok())
                }));
            }
            jobs.into_iter().map(|job|job.join().unwrap()).collect::<Vec<_>>()
        });
        assert_eq!(results.iter().filter(|(key,ok)|*key==first.key&&*ok).count(),2);
        assert_eq!(results.iter().filter(|(key,ok)|*key==first.key&&!*ok).count(),1);
        assert_eq!(results.iter().filter(|(key,ok)|*key==second.key&&*ok).count(),2);
        assert_eq!(*first.host_budget.lock().unwrap(),HostCallBudget{calls:2,reserved_bytes:MAX_TYPED_HOST_BYTES});
        assert_eq!(*second.host_budget.lock().unwrap(),HostCallBudget{calls:2,reserved_bytes:MAX_TYPED_HOST_BYTES});
    }

    #[test]
    fn typed_host_budget_arithmetic_overflow_and_failed_reserve_are_atomic(){
        let mut budget=HostCallBudget{calls:u32::MAX,reserved_bytes:0};
        let initial=budget;assert!(budget.reserve(0).is_err());assert_eq!(budget,initial);
        let mut budget=HostCallBudget{calls:0,reserved_bytes:u32::MAX};
        let initial=budget;assert!(budget.reserve(1).is_err());assert_eq!(budget,initial);
        let mut budget=HostCallBudget::default();
        assert!(budget.reserve(MAX_TYPED_HOST_CALL_BYTES+1).is_err());
        assert_eq!(budget,HostCallBudget::default());
        assert!(budget.reserve(MAX_TYPED_HOST_CALL_BYTES).is_ok());
        assert!(budget.reserve(MAX_TYPED_HOST_CALL_BYTES).is_ok());
        let initial=budget;
        assert!(budget.reserve(1).is_err());assert_eq!(budget,initial);
        assert!(budget.reserve(0).is_ok());
    }
}
