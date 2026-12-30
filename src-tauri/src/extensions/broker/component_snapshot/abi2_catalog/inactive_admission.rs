//! Separate ABI2 inactive registry and independent exact owner signature.
//! No conversion into ABI1 registry/authorization, no launch, renderer
//! command, external trust provisioning, arbitrary key source or grant.
use super::*;
use std::{collections::{BTreeMap,BTreeSet},sync::{Arc,Mutex,Weak,atomic::{AtomicBool,Ordering}},time::{Duration,Instant}};
use uuid::Uuid;
use crate::extensions::broker::VerifiedContext;
use crate::extensions::broker::harness_selection::host_context::live_target::QuarantineOwner;

const MAX_INACTIVE:usize=32;
const MAX_RUNS:usize=64;
const MAX_USED_RUNS:usize=4096;
const MAX_RUN_AGE:Duration=Duration::from_secs(10);
const MAX_OFFER:Duration=Duration::from_secs(30);
const OWNER_DOMAIN:&[u8]=b"GitEverything ABI2 Owner Inactive Admission v1\0";
const OWNER_PURPOSE:&str="admit-exact-abi2-package-inactive-only";
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(in crate::extensions::broker) enum AdmissionDenied{TrustUnavailable,Owner,Stale,Signature,Package,State}
pub(in crate::extensions::broker) type Admission<T>=std::result::Result<T,AdmissionDenied>;
#[derive(Clone,PartialEq,Eq)]
struct InactiveStamp{
    registry:Uuid,epoch:Uuid,incarnation:Uuid,owner_generation:Uuid,id:String,
    package:[u8;32],catalog:[u8;32],worker_receipt:[u8;32],
}
struct Row{stamp:InactiveStamp,package:Arc<CompatibleAbi2Package>}
struct ActiveRun{stamp:InactiveStamp,signal:Weak<AtomicBool>}
struct State{epoch:Uuid,revision:Uuid,rows:BTreeMap<String,Row>,active:BTreeMap<Uuid,ActiveRun>,used_runs:BTreeSet<Uuid>,used_nonces:BTreeSet<Uuid>}
impl State{
    fn revoke_exact(&mut self,stamp:&InactiveStamp){self.active.retain(|_,active|{
        if active.stamp==*stamp{if let Some(signal)=active.signal.upgrade(){signal.store(true,Ordering::Release);}false}else{active.signal.strong_count()>0}
    });}
    fn revoke_all(&mut self){for active in self.active.values(){if let Some(signal)=active.signal.upgrade(){signal.store(true,Ordering::Release);}}self.active.clear();}
}
/// Distinct inactive ABI2 registry, never reachable through a declarative or
/// legacy ABI1 installed row. No external permission or runtime activation.
pub(in crate::extensions::broker) struct Abi2InactiveRegistry{instance:Uuid,state:Mutex<State>}
impl Abi2InactiveRegistry{
    pub(in crate::extensions::broker) fn new()->Self{
        Self{instance:Uuid::new_v4(),state:Mutex::new(State{epoch:Uuid::new_v4(),revision:Uuid::new_v4(),rows:BTreeMap::new(),active:BTreeMap::new(),used_runs:BTreeSet::new(),used_nonces:BTreeSet::new()})}
    }
    fn begin_with(&self,package:CompatibleAbi2Package,worker:&mut AuthenticatedDeploymentCandidate,
        owner_generation:Uuid,now:Instant,policy:Option<Policy>)->Admission<Offer>{
        let policy=policy.filter(Policy::valid).ok_or(AdmissionDenied::TrustUnavailable)?;
        if owner_generation.is_nil(){return Err(AdmissionDenied::Owner);}
        package.recheck_with(worker,Some(policy.clone())).map_err(|_|AdmissionDenied::Package)?;
        let state=self.state.lock().map_err(|_|AdmissionDenied::State)?;
        if state.rows.len()>=MAX_INACTIVE||state.rows.contains_key(&package.catalog.id){return Err(AdmissionDenied::State);}
        let epoch=state.epoch;let revision=state.revision;drop(state);
        let nonce=Uuid::new_v4();let expires=now.checked_add(MAX_OFFER).ok_or(AdmissionDenied::State)?;
        let c=&package.catalog;
        let challenge=serde_json::to_vec(&OwnerChallenge{schema_version:1,purpose:OWNER_PURPOSE,abi:ABI,
            nonce:nonce.to_string(),registry:self.instance.to_string(),epoch:epoch.to_string(),revision:revision.to_string(),owner_generation:owner_generation.to_string(),
            catalog_sha256:hex(&package.catalog_digest),plugin_id:&c.id,publisher:&c.publisher,plugin_version:&c.version,
            manifest_sha256:&c.manifest_sha256,component_sha256:&c.component_sha256,package_sha256:&c.package_sha256,
            source_lock_sha256:&c.source_lock_sha256,source_locator_sha256:&c.source_locator_sha256,
            resolved_material_sha256:&c.resolved_material_sha256,app_source_version:&c.app_source_version,
            app_bundle_version:&c.app_bundle_version,worker:&c.worker}).map_err(|_|AdmissionDenied::State)?;
        if owner_message(&challenge).is_none(){return Err(AdmissionDenied::State);}
        Ok(Offer{package,policy,registry:self.instance,epoch,revision,owner_generation,nonce,expires,challenge})
    }
    fn verify_offer(&self,offer:&Offer,worker:&mut AuthenticatedDeploymentCandidate,
        owner_generation:Uuid,signature:&[u8],now:Instant,policy:Option<Policy>)->Admission<()>{
        let policy=policy.filter(Policy::valid).ok_or(AdmissionDenied::TrustUnavailable)?;
        if offer.policy!=policy{return Err(AdmissionDenied::TrustUnavailable);}
        if offer.owner_generation!=owner_generation||owner_generation.is_nil(){return Err(AdmissionDenied::Owner);}
        if offer.registry!=self.instance||offer.nonce.is_nil()||now>=offer.expires{return Err(AdmissionDenied::Stale);}
        if !valid_owner_signature(&policy,&offer.challenge,signature){return Err(AdmissionDenied::Signature);}
        // Held Worker recheck performs bounded native I/O before registry/
        // owner generation locks. The package bytes themselves are immutable.
        offer.package.recheck_with(worker,Some(policy)).map_err(|_|AdmissionDenied::Package)?;
        Ok(())
    }
    fn verified_offer(&self,offer:Offer,worker:&mut AuthenticatedDeploymentCandidate,owner_generation:Uuid,
        signature:&[u8],now:Instant,policy:Option<Policy>)->Admission<VerifiedOffer>{
        self.verify_offer(&offer,worker,owner_generation,signature,now,policy)?;Ok(VerifiedOffer(offer))
    }
    /// Only after independent verification of exact owner signature and
    /// current protected trust. Bounded in-memory commit under owner lock.
    fn commit_verified(&self,verified:VerifiedOffer,owner_generation:Uuid,now:Instant)->Admission<InactiveStamp>{
        let VerifiedOffer(offer)=verified;
        let mut state=self.state.lock().map_err(|_|AdmissionDenied::State)?;
        if offer.registry!=self.instance||offer.epoch!=state.epoch||offer.revision!=state.revision||now>=offer.expires{return Err(AdmissionDenied::Stale);}
        if offer.owner_generation!=owner_generation{return Err(AdmissionDenied::Owner);}
        if state.rows.len()>=MAX_INACTIVE||state.rows.contains_key(&offer.package.catalog.id){return Err(AdmissionDenied::State);}
        let package_digest=decode_digest(&offer.package.catalog.package_sha256).map_err(|_|AdmissionDenied::Package)?;
        let receipt_digest=decode_digest(&offer.package.catalog.worker.receipt_sha256).map_err(|_|AdmissionDenied::Package)?;
        let id=offer.package.catalog.id.clone();
        state.revision=Uuid::new_v4();
        let stamp=InactiveStamp{registry:self.instance,epoch:state.epoch,incarnation:Uuid::new_v4(),owner_generation,id:id.clone(),
            package:package_digest,catalog:offer.package.catalog_digest,worker_receipt:receipt_digest};
        state.rows.insert(id,Row{stamp:stamp.clone(),package:Arc::new(offer.package)});
        Ok(stamp)
    }
    #[cfg(test)]
    fn approve_fixture(&self,offer:Offer,worker:&mut AuthenticatedDeploymentCandidate,owner_generation:Uuid,
        signature:&[u8],now:Instant,policy:Option<Policy>)->Admission<InactiveStamp>{
        let verified=self.verified_offer(offer,worker,owner_generation,signature,now,policy)?;
        self.commit_verified(verified,owner_generation,now)
    }
    fn exact_row<'a>(&self,state:&'a State,stamp:&InactiveStamp)->Admission<&'a Row>{
        if stamp.registry!=self.instance||stamp.epoch!=state.epoch{return Err(AdmissionDenied::Stale);}
        state.rows.get(&stamp.id).filter(|row|row.stamp==*stamp).ok_or(AdmissionDenied::Stale)
    }
    fn recheck_with(&self,stamp:&InactiveStamp,worker:&mut AuthenticatedDeploymentCandidate,
        owner_generation:Uuid,policy:Option<Policy>)->Admission<()>{
        if stamp.owner_generation!=owner_generation{return Err(AdmissionDenied::Owner);}
        let held={let state=self.state.lock().map_err(|_|AdmissionDenied::State)?;
            Arc::clone(&self.exact_row(&state,stamp)?.package)};
        held.recheck_with(worker,policy).map_err(|_|AdmissionDenied::Package)?;
        // No native I/O while locking registry and no stale/foreign row use.
        let state=self.state.lock().map_err(|_|AdmissionDenied::State)?;
        let row=self.exact_row(&state,stamp)?;
        if !Arc::ptr_eq(&held,&row.package){return Err(AdmissionDenied::Stale);}Ok(())
    }

    // Keep the consumed invocation grant, owner/context, snapshot and policy separately bound.
    #[allow(clippy::too_many_arguments)]
    fn register_run_with<'a>(&'a self,stamp:&InactiveStamp,worker:&mut AuthenticatedDeploymentCandidate,
        grant:SnapshotInvocationGrant,current_owner:Uuid,current_context:&VerifiedContext,snapshot_sha:[u8;32],
        now:Instant,policy:Option<Policy>)->Admission<SnapshotRunLease<'a>>{
        if grant.stamp!=*stamp||grant.owner_generation!=current_owner||grant.context!=*current_context||
            stamp.owner_generation!=current_owner||grant.run.is_nil()||grant.nonce.is_nil()||grant.snapshot_sha!=snapshot_sha||
            snapshot_sha==[0;32]||grant.expires<=now||grant.expires.saturating_duration_since(now)>MAX_RUN_AGE||
            current_context.worktree().is_none()||current_context.mr().is_some()||current_context.generation()==0{
            return Err(AdmissionDenied::Owner);
        }
        self.recheck_with(stamp,worker,current_owner,policy)?;
        let mut state=self.state.lock().map_err(|_|AdmissionDenied::State)?;
        let row=self.exact_row(&state,stamp)?;
        let package=Arc::clone(&row.package);
        let component_sha=decode_digest(&package.catalog.component_sha256).map_err(|_|AdmissionDenied::Package)?;
        let worker_binary=decode_digest(&package.catalog.worker.binary_sha256).map_err(|_|AdmissionDenied::Package)?;
        let meta=SnapshotRunMetadata{owner_generation:current_owner,context:current_context.clone(),run:grant.run,nonce:grant.nonce,
            snapshot_sha,component_sha,worker_binary,worker_receipt:stamp.worker_receipt,registry_epoch:stamp.epoch,
            plugin_id:package.catalog.id.clone(),plugin_version:package.catalog.version.clone(),package_sha:stamp.package};
        state.active.retain(|_,active|active.signal.strong_count()>0);
        if state.active.len()>=MAX_RUNS||state.used_runs.len()>=MAX_USED_RUNS||state.used_nonces.len()>=MAX_USED_RUNS||
            state.active.contains_key(&grant.run)||state.used_runs.contains(&grant.run)||state.used_nonces.contains(&grant.nonce){return Err(AdmissionDenied::State);}
        state.used_runs.insert(grant.run);state.used_nonces.insert(grant.nonce);
        let signal=Arc::new(AtomicBool::new(false));
        state.active.insert(grant.run,ActiveRun{stamp:stamp.clone(),signal:Arc::downgrade(&signal)});
        Ok(SnapshotRunLease{registry:self,stamp:stamp.clone(),package,meta,signal,deadline:grant.expires})
    }
    fn remove_exact(&self,stamp:&InactiveStamp,owner_generation:Uuid)->Admission<()>{
        if stamp.owner_generation!=owner_generation{return Err(AdmissionDenied::Owner);}
        let mut state=self.state.lock().map_err(|_|AdmissionDenied::State)?;
        self.exact_row(&state,stamp)?;
        state.revoke_exact(stamp);state.rows.remove(&stamp.id);state.revision=Uuid::new_v4();Ok(())
    }
    pub(in crate::extensions::broker) fn retire_context(&self){
        if let Ok(mut state)=self.state.lock(){state.revoke_all();state.rows.clear();state.used_runs.clear();state.used_nonces.clear();state.epoch=Uuid::new_v4();state.revision=Uuid::new_v4();}
    }
    fn retire_owner(&self,owner_generation:Uuid)->Admission<()>{
        if owner_generation.is_nil(){return Err(AdmissionDenied::Owner);}
        let mut state=self.state.lock().map_err(|_|AdmissionDenied::State)?;
        let stamps:Vec<_>=state.rows.values().filter(|row|row.stamp.owner_generation==owner_generation).map(|row|row.stamp.clone()).collect();
        for stamp in &stamps{state.revoke_exact(stamp);}
        state.rows.retain(|_,row|row.stamp.owner_generation!=owner_generation);
        // Also retire outstanding offers from any previous revision.
        state.revision=Uuid::new_v4();Ok(())
    }
    /// Native-only begin. Protected ABI2 policy is currently unavailable,
    /// so this rejects before any user prompt, signature or registration.
    pub(in crate::extensions::broker) fn begin_native(&self,window:&tauri::WebviewWindow,package:CompatibleAbi2Package,
        worker:&mut AuthenticatedDeploymentCandidate)->Admission<NativeOffer>{
        let policy=protected_policy().filter(Policy::valid).ok_or(AdmissionDenied::TrustUnavailable)?;
        let owner=QuarantineOwner::capture(window).map_err(|_|AdmissionDenied::Owner)?;
        let generation=owner.window_nonce();
        let offer=self.begin_with(package,worker,generation,Instant::now(),Some(policy))?;
        owner.recheck(window).map_err(|_|AdmissionDenied::Owner)?;
        Ok(NativeOffer{owner,offer})
    }
    pub(in crate::extensions::broker) fn approve_native(&self,window:&tauri::WebviewWindow,native:NativeOffer,
        worker:&mut AuthenticatedDeploymentCandidate,owner_signature:&[u8])->Admission<AdmittedAbi2Inactive<'_>>{
        let NativeOffer{owner,offer}=native;
        let policy=protected_policy().filter(Policy::valid).ok_or(AdmissionDenied::TrustUnavailable)?;
        owner.recheck(window).map_err(|_|AdmissionDenied::Owner)?;
        let generation=owner.window_nonce();
        let verified=self.verified_offer(offer,worker,generation,owner_signature,Instant::now(),Some(policy))?;
        owner.recheck(window).map_err(|_|AdmissionDenied::Owner)?;
        // No subprocess/filesystem/guest callback in native generation lock.
        let stamp=owner.with_commit(||Ok(self.commit_verified(verified,generation,Instant::now())))
            .map_err(|_|AdmissionDenied::Owner)??;
        let admitted=AdmittedAbi2Inactive{registry:self,stamp};
        owner.recheck(window).map_err(|_|AdmissionDenied::Owner)?;
        Ok(admitted)
    }
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct OwnerChallenge<'a>{
    schema_version:u32,purpose:&'static str,abi:&'static str,nonce:String,
    registry:String,epoch:String,revision:String,owner_generation:String,catalog_sha256:String,
    plugin_id:&'a str,publisher:&'a str,plugin_version:&'a str,
    manifest_sha256:&'a str,component_sha256:&'a str,package_sha256:&'a str,
    source_lock_sha256:&'a str,source_locator_sha256:&'a str,resolved_material_sha256:&'a str,
    app_source_version:&'a str,app_bundle_version:&'a str,worker:&'a WorkerCompatibility,
}
fn owner_message(raw:&[u8])->Option<Vec<u8>>{
    if raw.is_empty()||raw.len()>MAX_CATALOG{return None;}
    let mut message=Vec::with_capacity(OWNER_DOMAIN.len()+4+raw.len());
    message.extend_from_slice(OWNER_DOMAIN);message.extend_from_slice(&(raw.len() as u32).to_be_bytes());
    message.extend_from_slice(raw);Some(message)
}
fn valid_owner_signature(policy:&Policy,raw:&[u8],signature:&[u8])->bool{
    signature.len()==64&&owner_message(raw).is_some_and(|message|
        ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519,&policy.owner_key).verify(&message,signature).is_ok())
}
/// Affine offer retained by native code; no Deserialize or clone, no
/// renderer boolean, key material or authorization from a catalog alone.
struct Offer{
    package:CompatibleAbi2Package,policy:Policy,registry:Uuid,epoch:Uuid,revision:Uuid,owner_generation:Uuid,
    nonce:Uuid,expires:Instant,challenge:Vec<u8>,
}
struct VerifiedOffer(Offer);
pub(in crate::extensions::broker) struct NativeOffer{owner:QuarantineOwner,offer:Offer}
/// Affine inactive row guard. A cancelled/retired native decision cannot
/// leave an independently usable row behind. Still no executable authority.
pub(in crate::extensions::broker) struct AdmittedAbi2Inactive<'a>{registry:&'a Abi2InactiveRegistry,stamp:InactiveStamp}
impl Drop for AdmittedAbi2Inactive<'_>{fn drop(&mut self){let _=self.registry.remove_exact(&self.stamp,self.stamp.owner_generation);}}

/// Distinct one-shot native snapshot invocation authorization. Neither the
/// inactive owner signature nor ABI1 can mint it; production issuer is
/// intentionally unavailable until protected purpose/target/lease approval.
pub(in crate::extensions::broker) struct SnapshotInvocationGrant{
    stamp:InactiveStamp,owner_generation:Uuid,context:VerifiedContext,run:Uuid,nonce:Uuid,
    snapshot_sha:[u8;32],expires:Instant,
    #[cfg(not(test))]
    _missing_native_invocation:std::convert::Infallible,
}
#[derive(Clone,PartialEq,Eq)]
pub(in crate::extensions::broker) struct SnapshotRunMetadata{
    pub(in crate::extensions::broker) owner_generation:Uuid,
    pub(in crate::extensions::broker) context:VerifiedContext,
    pub(in crate::extensions::broker) run:Uuid,
    pub(in crate::extensions::broker) nonce:Uuid,
    pub(in crate::extensions::broker) snapshot_sha:[u8;32],
    pub(in crate::extensions::broker) component_sha:[u8;32],
    pub(in crate::extensions::broker) worker_binary:[u8;32],
    pub(in crate::extensions::broker) worker_receipt:[u8;32],
    pub(in crate::extensions::broker) registry_epoch:Uuid,
    pub(in crate::extensions::broker) plugin_id:String,
    pub(in crate::extensions::broker) plugin_version:String,
    pub(in crate::extensions::broker) package_sha:[u8;32],
}
/// Affine run lease against exact inactive row. Revoke on owner/context
/// registry retirement. No public bytes, renderer IPC, execution or grant.
pub(in crate::extensions::broker) struct SnapshotRunLease<'a>{
    registry:&'a Abi2InactiveRegistry,stamp:InactiveStamp,package:Arc<CompatibleAbi2Package>,
    meta:SnapshotRunMetadata,signal:Arc<AtomicBool>,deadline:Instant,
}
impl SnapshotRunLease<'_>{
    pub(in crate::extensions::broker) fn metadata(&self)->&SnapshotRunMetadata{&self.meta}
    pub(in crate::extensions::broker) fn deadline(&self)->Instant{self.deadline}
    pub(in crate::extensions::broker) fn cancelled(&self,now:Instant)->bool{self.signal.load(Ordering::Acquire)||now>=self.deadline}
    pub(in crate::extensions::broker) fn cancel(&self){self.signal.store(true,Ordering::Release);}
    /// Bounded native wire encoding only: no subprocess, native I/O, guest
    /// callback or renderer emission under registry lock. Exact held bytes.
    pub(in crate::extensions::broker) fn with_component<T>(&self,now:Instant,apply:impl FnOnce(&[u8])->T)->Admission<T>{
        if self.cancelled(now){return Err(AdmissionDenied::Stale);}
        let state=self.registry.state.lock().map_err(|_|AdmissionDenied::State)?;
        let row=self.registry.exact_row(&state,&self.stamp)?;
        let active=state.active.get(&self.meta.run).ok_or(AdmissionDenied::Stale)?;
        if !Arc::ptr_eq(&row.package,&self.package)||active.stamp!=self.stamp||
            !active.signal.upgrade().is_some_and(|signal|Arc::ptr_eq(&signal,&self.signal))||
            self.cancelled(now){return Err(AdmissionDenied::Stale);}
        Ok(apply(&row.package.component))
    }
}
impl Drop for SnapshotRunLease<'_>{fn drop(&mut self){self.cancel();}}
impl AdmittedAbi2Inactive<'_>{
    pub(in crate::extensions::broker) fn is_for(&self,registry:&Abi2InactiveRegistry)->bool{std::ptr::eq(self.registry,registry)}
    pub(in crate::extensions::broker) fn register_run<'a>(&'a self,worker:&mut AuthenticatedDeploymentCandidate,
        grant:SnapshotInvocationGrant,current_owner:Uuid,current_context:&VerifiedContext,snapshot_sha:[u8;32],now:Instant)->Admission<SnapshotRunLease<'a>>{
        self.registry.register_run_with(&self.stamp,worker,grant,current_owner,current_context,snapshot_sha,now,protected_policy())
    }
    #[cfg(test)]
    pub(in crate::extensions::broker) fn fixture<'a>(registry:&'a Abi2InactiveRegistry,worker:&mut AuthenticatedDeploymentCandidate,
        owner:Uuid,now:Instant)->AdmittedAbi2Inactive<'a>{
        let(package,policy)=super::tests::compatible_fixture(worker);
        let offer=registry.begin_with(package,worker,owner,now,Some(policy.clone())).unwrap();
        let signature=super::tests::signer(19).sign(&owner_message(&offer.challenge).unwrap()).as_ref().to_vec();
        let stamp=registry.approve_fixture(offer,worker,owner,&signature,now,Some(policy)).unwrap();
        AdmittedAbi2Inactive{registry,stamp}
    }
    #[cfg(test)]
    pub(in crate::extensions::broker) fn grant_fixture(&self,context:VerifiedContext,run:Uuid,nonce:Uuid,
        snapshot_sha:[u8;32],expires:Instant)->SnapshotInvocationGrant{
        SnapshotInvocationGrant{stamp:self.stamp.clone(),owner_generation:self.stamp.owner_generation,context,run,nonce,snapshot_sha,expires}
    }
    #[cfg(test)]
    pub(in crate::extensions::broker) fn register_run_fixture<'a>(&'a self,worker:&mut AuthenticatedDeploymentCandidate,
        grant:SnapshotInvocationGrant,owner:Uuid,context:&VerifiedContext,snapshot_sha:[u8;32],now:Instant)->Admission<SnapshotRunLease<'a>>{
        let policy={let state=self.registry.state.lock().map_err(|_|AdmissionDenied::State)?;
            self.registry.exact_row(&state,&self.stamp)?.package.policy.clone()};
        self.registry.register_run_with(&self.stamp,worker,grant,owner,context,snapshot_sha,now,Some(policy))
    }
}

impl NativeOffer{
    pub(in crate::extensions::broker) fn expires(&self)->Instant{self.offer.expires}
    pub(in crate::extensions::broker) fn challenge_bytes(&self,window:&tauri::WebviewWindow)->Admission<&[u8]>{
        self.owner.recheck(window).map_err(|_|AdmissionDenied::Owner)?;
        if Instant::now()>=self.offer.expires{return Err(AdmissionDenied::Stale);}
        Ok(&self.offer.challenge)
    }
    pub(in crate::extensions::broker) fn native_review_text(&self)->String{
        let c=&self.offer.package.catalog;
        format!("Admit this exact signed ABI2 extension INACTIVE only?\n\n{} @ {} (publisher {})\nPackage SHA-256: {}\nComponent SHA-256: {}\nSource lock SHA-256: {}\nWorker binary SHA-256: {}\nABI: {}\n\nNo execution, snapshot access, network, filesystem, process or provider permission is granted. Independent owner signature required.",
            c.id,c.version,c.publisher,c.package_sha256,c.component_sha256,c.source_lock_sha256,c.worker.binary_sha256,c.abi)
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use super::super::tests::{compatible_fixture,signer};
    fn consent(offer:&Offer,seed:u8)->Vec<u8>{
        signer(seed).sign(&owner_message(&offer.challenge).unwrap()).as_ref().to_vec()
    }
    #[test]
    fn abi2_inactive_exact_signed_owner_and_current_registry_receipt(){
        let(_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let(package,policy)=compatible_fixture(&mut worker);
        let registry=Abi2InactiveRegistry::new();let owner=Uuid::new_v4();let now=Instant::now();
        let offer=registry.begin_with(package,&mut worker,owner,now,Some(policy.clone())).unwrap();
        let signature=consent(&offer,19);
        let stamp=registry.approve_fixture(offer,&mut worker,owner,&signature,now,Some(policy.clone())).unwrap();
        assert_eq!(registry.state.lock().unwrap().rows.len(),1);
        assert!(registry.recheck_with(&stamp,&mut worker,owner,Some(policy.clone())).is_ok());
        assert!(matches!(registry.recheck_with(&stamp,&mut worker,Uuid::new_v4(),Some(policy.clone())),Err(AdmissionDenied::Owner)));
        assert!(matches!(registry.remove_exact(&stamp,Uuid::new_v4()),Err(AdmissionDenied::Owner)));
        registry.remove_exact(&stamp,owner).unwrap();
        assert!(matches!(registry.recheck_with(&stamp,&mut worker,owner,Some(policy)),Err(AdmissionDenied::Stale)));
    }
    #[test]
    fn abi2_inactive_denies_wrong_owner_catalog_signer_and_replayed_nonce(){
        let(_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let registry=Abi2InactiveRegistry::new();let owner=Uuid::new_v4();let now=Instant::now();
        let(package,policy)=compatible_fixture(&mut worker);
        let offer=registry.begin_with(package,&mut worker,owner,now,Some(policy.clone())).unwrap();
        let signature=consent(&offer,19);
        assert!(matches!(registry.verify_offer(&offer,&mut worker,Uuid::new_v4(),&signature,now,Some(policy.clone())),Err(AdmissionDenied::Owner)));
        let wrong=consent(&offer,17);
        assert!(matches!(registry.verify_offer(&offer,&mut worker,owner,&wrong,now,Some(policy.clone())),Err(AdmissionDenied::Signature)));
        let(package,_)=compatible_fixture(&mut worker);
        let other=registry.begin_with(package,&mut worker,owner,now,Some(policy.clone())).unwrap();
        assert!(matches!(registry.approve_fixture(other,&mut worker,owner,&signature,now,Some(policy.clone())),Err(AdmissionDenied::Signature)));
        assert!(registry.state.lock().unwrap().rows.is_empty());
    }
    #[test]
    fn abi2_inactive_context_retirement_invalidates_exact_row_and_pending_offer(){
        let(_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let registry=Abi2InactiveRegistry::new();let owner=Uuid::new_v4();let now=Instant::now();
        let(package,policy)=compatible_fixture(&mut worker);
        let offer=registry.begin_with(package,&mut worker,owner,now,Some(policy.clone())).unwrap();
        let signature=consent(&offer,19);
        let signed:serde_json::Value=serde_json::from_slice(&offer.challenge).unwrap();
        assert_eq!(signed["abi"],ABI);assert_eq!(signed["purpose"],OWNER_PURPOSE);
        assert_eq!(signed["packageSha256"],offer.package.catalog.package_sha256);
        assert_eq!(signed["worker"]["receiptSha256"],offer.package.catalog.worker.receipt_sha256);
        assert_eq!(signed["ownerGeneration"],owner.to_string());
        let stamp=registry.approve_fixture(offer,&mut worker,owner,&signature,now,Some(policy.clone())).unwrap();
        registry.retire_context();
        assert!(matches!(registry.recheck_with(&stamp,&mut worker,owner,Some(policy.clone())),Err(AdmissionDenied::Stale)));
        let(package,_)=compatible_fixture(&mut worker);
        let pending=registry.begin_with(package,&mut worker,owner,now,Some(policy.clone())).unwrap();
        let signature=consent(&pending,19);
        registry.retire_context();
        assert!(matches!(registry.approve_fixture(pending,&mut worker,owner,&signature,now,Some(policy)),Err(AdmissionDenied::Stale)));
        assert!(registry.state.lock().unwrap().rows.is_empty());
    }
    #[test]
    fn abi2_run_lease_exact_grant_foreign_admission_and_bounded_replay(){
        let(_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let registry=Abi2InactiveRegistry::new();let owner=Uuid::new_v4();let now=Instant::now();
        let admitted=AdmittedAbi2Inactive::fixture(&registry,&mut worker,owner,now);
        let other_registry=Abi2InactiveRegistry::new();
        let other=AdmittedAbi2Inactive::fixture(&other_registry,&mut worker,owner,now);
        let context=VerifiedContext::verified("fixture-repo".into(),Some("fixture-worktree".into()),None,"a".repeat(40),"b".repeat(40),1).unwrap();
        let run=Uuid::new_v4();let nonce=Uuid::new_v4();let snapshot_sha=sha(b"native fixture");
        let grant=admitted.grant_fixture(context.clone(),run,nonce,snapshot_sha,now+Duration::from_secs(5));
        assert!(other.register_run_fixture(&mut worker,grant,owner,&context,snapshot_sha,now).is_err());
        let grant=admitted.grant_fixture(context.clone(),run,nonce,snapshot_sha,now+MAX_RUN_AGE+Duration::from_millis(1));
        assert!(admitted.register_run_fixture(&mut worker,grant,owner,&context,snapshot_sha,now).is_err());
        let grant=admitted.grant_fixture(context.clone(),run,nonce,snapshot_sha,now+Duration::from_secs(5));
        assert!(admitted.register_run_fixture(&mut worker,grant,owner,&context,sha(b"changed"),now).is_err());
        let grant=admitted.grant_fixture(context.clone(),run,nonce,snapshot_sha,now+Duration::from_secs(5));
        let lease=admitted.register_run_fixture(&mut worker,grant,owner,&context,snapshot_sha,now).unwrap();
        assert_eq!(lease.with_component(now,sha).unwrap(),lease.metadata().component_sha);
        drop(lease);
        let grant=admitted.grant_fixture(context.clone(),run,Uuid::new_v4(),snapshot_sha,now+Duration::from_secs(5));
        assert!(admitted.register_run_fixture(&mut worker,grant,owner,&context,snapshot_sha,now).is_err());
        let grant=admitted.grant_fixture(context.clone(),Uuid::new_v4(),nonce,snapshot_sha,now+Duration::from_secs(5));
        assert!(admitted.register_run_fixture(&mut worker,grant,owner,&context,snapshot_sha,now).is_err());
        let grant=admitted.grant_fixture(context.clone(),Uuid::new_v4(),Uuid::new_v4(),snapshot_sha,now+Duration::from_secs(5));
        let lease=admitted.register_run_fixture(&mut worker,grant,owner,&context,snapshot_sha,now).unwrap();
        registry.retire_context();assert!(lease.cancelled(now));assert!(lease.with_component(now,sha).is_err());
    }
    #[test]
    fn abi2_inactive_denies_expiry_stale_epoch_foreign_worker_and_policy_absence(){
        let(_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let registry=Abi2InactiveRegistry::new();let owner=Uuid::new_v4();let now=Instant::now();
        let(package,policy)=compatible_fixture(&mut worker);
        let offer=registry.begin_with(package,&mut worker,owner,now,Some(policy.clone())).unwrap();
        let signature=consent(&offer,19);
        assert!(matches!(registry.verify_offer(&offer,&mut worker,owner,&signature,now,None),Err(AdmissionDenied::TrustUnavailable)));
        assert!(matches!(registry.verify_offer(&offer,&mut worker,owner,&signature,now+MAX_OFFER,Some(policy.clone())),Err(AdmissionDenied::Stale)));
        let(_other_dir,_other_path,mut other)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        assert!(matches!(registry.verify_offer(&offer,&mut other,owner,&signature,now,Some(policy.clone())),Err(AdmissionDenied::Package)));
        registry.state.lock().unwrap().revision=Uuid::new_v4();
        assert!(matches!(registry.approve_fixture(offer,&mut worker,owner,&signature,now,Some(policy.clone())),Err(AdmissionDenied::Stale)));
        assert!(registry.state.lock().unwrap().rows.is_empty());
        let(package,_)=compatible_fixture(&mut worker);
        assert!(matches!(registry.begin_with(package,&mut worker,owner,now,None),Err(AdmissionDenied::TrustUnavailable)));
    }
}
