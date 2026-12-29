//! Native-only, session-memory permission decision lifecycle. The current
//! executable manifest admits zero imports/permissions, and the real signed
//! Worker and independent owner issuer are not yet available. Consequently
//! no production grant is minted here, no prompt/IPC is exposed, and no
//! broker operation consumes a grant. The actual native request preflight
//! records a typed denial for an exact currently installed/prepared target.
use super::*;
mod typed_host;
use crate::extensions::broker::{
    Capability,
    harness_selection::host_context::live_target::WorkerTargetLease,
};
use tauri::WebviewWindow;

const MAX_REQUESTS:usize=128;
const MAX_REQUEST_TTL:Duration=Duration::from_secs(120);
const MAX_SESSION_GRANT_TTL:Duration=Duration::from_secs(60);

/// Separate typed native operations, not a wildcard/ambient permission.
/// New permission kinds require a specific handler and a reviewed issuer.
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Permission{
    SnapshotRead,
    DiffRead,
    StorageOwn,
}
impl Permission{
    fn exact(capability:Capability)->Option<Self>{
        match capability{
            Capability::SnapshotRead=>Some(Self::SnapshotRead),
            Capability::DiffRead=>Some(Self::DiffRead),
            Capability::StorageOwn=>Some(Self::StorageOwn),
            _=>None,
        }
    }
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(in crate::extensions::broker) enum PermissionDenied{
    UnsupportedCapability,
    InstalledIdentityUnavailable,
    TargetUnavailable,
    PermissionDeclarationUnavailable,
    SignedWorkerUnavailable,
    OwnerIssuerUnavailable,
    UserDeclined,
    Expired,
    Revoked,
    State,
}
type PermissionResult<T>=std::result::Result<T,PermissionDenied>;
#[derive(Debug,Clone,Copy,PartialEq,Eq,PartialOrd,Ord)]
struct RequestId(Uuid);

/// Every request/decision is bound to both independently frozen snapshot
/// identity (including package/component/source lock/locator/material,
/// registry UUID, epoch and install incarnation) and exact native target.
/// Even own storage requires this target lease; no ambient storage grant.
#[derive(Debug,Clone,PartialEq,Eq)]
struct Binding{
    stamp:Stamp,
    target:VerifiedContext,
    permission:Permission,
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Status{
    Pending,
    Denied(PermissionDenied),
    #[cfg(test)] FixtureGranted{expires:Instant},
    #[cfg(test)] FixtureHostBound{expires:Instant,call:Uuid},
    Revoked,
}
struct Entry{binding:Binding,expires:Instant,status:Status}
#[derive(Default)]
pub(super) struct Ledger{rows:BTreeMap<RequestId,Entry>}
impl Ledger{
    /// Registry lock owns all permission transitions. Mutation clears the
    /// entire epoch, including identical uninstall/reinstall and update.
    pub(super) fn invalidate(&mut self){self.rows.clear();}
    fn request(&mut self,binding:Binding,now:Instant,target_deadline:Instant)->PermissionResult<RequestId>{
        self.rows.retain(|_,row|row.expires>now);
        if target_deadline<=now{return Err(PermissionDenied::Expired)}
        let expires=now.checked_add(MAX_REQUEST_TTL).ok_or(PermissionDenied::State)?.min(target_deadline);
        if self.rows.len()>=MAX_REQUESTS{return Err(PermissionDenied::State)}
        let id=RequestId(Uuid::new_v4());
        if self.rows.contains_key(&id){return Err(PermissionDenied::State)}
        self.rows.insert(id,Entry{binding,expires,status:Status::Pending});
        Ok(id)
    }
    fn exact(&mut self,id:RequestId,binding:&Binding,now:Instant)->PermissionResult<&mut Entry>{
        let row=self.rows.get_mut(&id).ok_or(PermissionDenied::Revoked)?;
        if &row.binding!=binding{return Err(PermissionDenied::Revoked)}
        if row.expires<=now{return Err(PermissionDenied::Expired)}
        Ok(row)
    }
    fn deny(&mut self,id:RequestId,binding:&Binding,now:Instant,reason:PermissionDenied)->PermissionResult<()>{
        let row=self.exact(id,binding,now)?;
        if row.status!=Status::Pending{return Err(PermissionDenied::Revoked)}
        row.status=Status::Denied(reason);Ok(())
    }
    /// Explicit same-request revocation is available even after a native
    /// decline; a stale target/request cannot retire its successor.
    fn revoke(&mut self,id:RequestId,binding:&Binding,now:Instant)->PermissionResult<()>{
        let row=self.exact(id,binding,now)?;
        if row.status==Status::Revoked{return Err(PermissionDenied::Revoked)}
        row.status=Status::Revoked;Ok(())
    }
    // No production constructor for a grant: the installed v2 manifest has
    // no permissions and no authenticated Worker+owner issuance path exists.
    // This distinct test-only receipt exercises the intended state machine;
    // it is not a capability handle, execution receipt or production grant.
    #[cfg(test)]
    fn fixture_grant(&mut self,id:RequestId,binding:&Binding,now:Instant,authority:FixtureAuthority)->PermissionResult<()>{
        let row=self.exact(id,binding,now)?;
        if row.status!=Status::Pending||authority.id!=id||authority.binding!=*binding{
            return Err(PermissionDenied::Revoked)
        }
        let expires=now.checked_add(MAX_SESSION_GRANT_TTL).ok_or(PermissionDenied::State)?.min(row.expires);
        row.status=Status::FixtureGranted{expires};Ok(())
    }
    #[cfg(test)]
    fn fixture_check(&mut self,id:RequestId,binding:&Binding,now:Instant)->PermissionResult<()>{
        let row=self.exact(id,binding,now)?;
        match row.status{
            Status::FixtureGranted{expires} if now<expires=>Ok(()),
            Status::FixtureGranted{..}=>Err(PermissionDenied::Expired),
            Status::Denied(reason)=>Err(reason),
            _=>Err(PermissionDenied::Revoked),
        }
    }
}
#[cfg(test)]
struct FixtureAuthority{id:RequestId,binding:Binding}

/// Actual trusted native preflight only. A WebviewWindow is injected by the
/// native caller, not guest/renderer-supplied identity, and the prepared
/// local target is independently rechecked by the existing owner resolver.
/// Nothing is serialized or accepted from IPC. An exact installed identity
/// and target do not supply declaration/issuer/Worker authority.
pub(in crate::extensions::broker) async fn request_permission(
    registry:&ExecutableRegistry,window:&WebviewWindow,
    identity:&InstalledComponentIdentity,capability:Capability,
)->PermissionDenied{
    let Some(permission)=Permission::exact(capability)else{return PermissionDenied::UnsupportedCapability};
    let stamp=match registry.observe(identity){Ok(s)=>s,Err(_)=>return PermissionDenied::InstalledIdentityUnavailable};
    let target=match WorkerTargetLease::capture(window).await{Ok(t)=>t,Err(_)=>return PermissionDenied::TargetUnavailable};
    if target.recheck(window).await.is_err(){return PermissionDenied::TargetUnavailable}
    let binding=Binding{stamp,target:target.context().clone(),permission};
    let now=Instant::now();
    let mut state=match registry.state.lock(){Ok(s)=>s,Err(_)=>return PermissionDenied::State};
    if registry.same(&state,&binding.stamp).is_err(){return PermissionDenied::InstalledIdentityUnavailable}
    let id=match state.permissions.request(binding.clone(),now,target.deadline()){
        Ok(id)=>id,Err(reason)=>return reason,
    };
    // The exact v2 validator requires permissions: [] and imports: [].
    // Do not display a consent dialog or pretend an owner can grant an
    // undeclared capability. Future versioned manifests, independent signed
    // Worker and owner issuer must all be joined before any real grant.
    let reason=PermissionDenied::PermissionDeclarationUnavailable;
    match state.permissions.deny(id,&binding,Instant::now(),reason){Ok(())=>reason,Err(e)=>e}
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::component_snapshot::verified_executable_fixture;
    fn context(generation:u64)->VerifiedContext{
        VerifiedContext::verified("repo-fixture".into(),Some("wt-fixture".into()),None,
            "a".repeat(40),"b".repeat(40),generation).unwrap()
    }
    fn install(r:&ExecutableRegistry,origin:u8)->Stamp{
        r.install(ApprovedInstall{snapshot:verified_executable_fixture(origin,COMPONENT_MAGIC.to_vec()),authority:InstallAuthority::Fixture}).unwrap()
    }
    fn binding(stamp:&Stamp,generation:u64,permission:Permission)->Binding{
        Binding{stamp:stamp.clone(),target:context(generation),permission}
    }
    fn approve(l:&mut Ledger,id:RequestId,b:&Binding,now:Instant)->PermissionResult<()>{
        l.fixture_grant(id,b,now,FixtureAuthority{id,binding:b.clone()})
    }
    #[test]
    fn scoped_permission_ledger_denied_declined_and_replay_never_grant(){
        let r=ExecutableRegistry::new();let stamp=install(&r,1);let b=binding(&stamp,1,Permission::SnapshotRead);
        let n=Instant::now();let mut state=r.state.lock().unwrap();let l=&mut state.permissions;
        let id=l.request(b.clone(),n,n+MAX_REQUEST_TTL).unwrap();
        assert_eq!(l.fixture_check(id,&b,n),Err(PermissionDenied::Revoked));
        l.deny(id,&b,n,PermissionDenied::PermissionDeclarationUnavailable).unwrap();
        assert_eq!(l.fixture_check(id,&b,n),Err(PermissionDenied::PermissionDeclarationUnavailable));
        assert_eq!(approve(l,id,&b,n),Err(PermissionDenied::Revoked));
        let declined=l.request(b.clone(),n,n+MAX_REQUEST_TTL).unwrap();
        l.deny(declined,&b,n,PermissionDenied::UserDeclined).unwrap();
        assert_eq!(l.fixture_check(declined,&b,n),Err(PermissionDenied::UserDeclined));
        assert_eq!(approve(l,declined,&b,n),Err(PermissionDenied::Revoked));
        assert!(Permission::exact(Capability::ProcessLaunch).is_none());
        assert!(Permission::exact(Capability::ForgeMerge).is_none());
        assert!(Permission::exact(Capability::HttpRequest).is_none());
    }
    #[test]
    fn scoped_permission_ledger_exact_target_operation_expiry_and_revoke(){
        let r=ExecutableRegistry::new();let stamp=install(&r,1);let b=binding(&stamp,1,Permission::DiffRead);
        let n=Instant::now();let mut state=r.state.lock().unwrap();let l=&mut state.permissions;
        let id=l.request(b.clone(),n,n+Duration::from_secs(20)).unwrap();approve(l,id,&b,n).unwrap();
        assert_eq!(l.fixture_check(id,&b,n),Ok(()));
        assert_eq!(approve(l,id,&b,n),Err(PermissionDenied::Revoked));
        assert_eq!(l.fixture_check(id,&binding(&stamp,2,Permission::DiffRead),n),Err(PermissionDenied::Revoked));
        assert_eq!(l.fixture_check(id,&binding(&stamp,1,Permission::StorageOwn),n),Err(PermissionDenied::Revoked));
        assert_eq!(l.fixture_check(id,&b,n+Duration::from_secs(20)),Err(PermissionDenied::Expired));
        let next=l.request(b.clone(),n,n+MAX_REQUEST_TTL).unwrap();approve(l,next,&b,n).unwrap();
        assert_eq!(l.fixture_check(next,&b,n+MAX_SESSION_GRANT_TTL),Err(PermissionDenied::Expired));
        l.revoke(next,&b,n).unwrap();
        assert_eq!(l.fixture_check(next,&b,n),Err(PermissionDenied::Revoked));
        assert_eq!(approve(l,next,&b,n),Err(PermissionDenied::Revoked));
    }
    #[test]
    fn scoped_permission_ledger_registry_epoch_reinstall_origin_and_foreign_denied(){
        let r=ExecutableRegistry::new();let old=install(&r,1);let b=binding(&old,1,Permission::StorageOwn);
        let n=Instant::now();let id={let mut s=r.state.lock().unwrap();let l=&mut s.permissions;
            let id=l.request(b.clone(),n,n+MAX_REQUEST_TTL).unwrap();approve(l,id,&b,n).unwrap();id};
        let foreign=ExecutableRegistry::new();let fs=install(&foreign,1);
        assert_eq!(old.identity,fs.identity);
        assert!(foreign.same(&foreign.state.lock().unwrap(),&old).is_err());
        r.remove(&old).unwrap();let same=install(&r,1);
        assert_eq!(same.identity,old.identity);assert_ne!(same,old);
        {let mut s=r.state.lock().unwrap();assert_eq!(s.permissions.fixture_check(id,&b,n),Err(PermissionDenied::Revoked));}
        r.remove(&same).unwrap();let other=install(&r,3);
        assert_eq!(same.identity.package_digest,other.identity.package_digest);
        assert_ne!(same.identity.source_lock_digest,other.identity.source_lock_digest);
        let next=binding(&other,2,Permission::StorageOwn);let mut s=r.state.lock().unwrap();let l=&mut s.permissions;
        let new=l.request(next.clone(),n,n+MAX_REQUEST_TTL).unwrap();approve(l,new,&next,n).unwrap();
        assert_eq!(l.revoke(new,&b,n),Err(PermissionDenied::Revoked));
        assert_eq!(l.fixture_check(new,&next,n),Ok(()));
        assert_eq!(l.fixture_grant(new,&next,n,FixtureAuthority{id,binding:b}),Err(PermissionDenied::Revoked));
    }
    #[test]
    fn scoped_permission_ledger_bounded_pending_and_target_deadline(){
        let r=ExecutableRegistry::new();let stamp=install(&r,1);let b=binding(&stamp,1,Permission::SnapshotRead);
        let n=Instant::now();let mut s=r.state.lock().unwrap();let l=&mut s.permissions;
        assert_eq!(l.request(b.clone(),n,n),Err(PermissionDenied::Expired));
        for _ in 0..MAX_REQUESTS{l.request(b.clone(),n,n+MAX_REQUEST_TTL).unwrap();}
        assert_eq!(l.request(b.clone(),n,n+MAX_REQUEST_TTL),Err(PermissionDenied::State));
        assert!(l.request(b,n+MAX_REQUEST_TTL,n+MAX_REQUEST_TTL+Duration::from_secs(1)).is_ok());
        assert_eq!(l.rows.len(),1);
    }
}
