//! Native-only signed release catalog and owner-consent enrollment.
//! This admits immutable bytes into the INACTIVE registry only. No grant,
//! process, provider, renderer IPC, disk install or execution is authorized.
use super::*;
use crate::extensions::broker::worker_provenance::{AuthenticatedDeploymentCandidate,WorkerReleaseIdentity};
use serde::{Deserialize,Serialize};

const CATALOG_DOMAIN:&[u8]=b"GitEverything Executable Release Catalog V1\0";
const CONSENT_DOMAIN:&[u8]=b"GitEverything Owner Enrollment Consent V1\0";
const PURPOSE:&str="inactive-zero-import-enrollment";
const MAX_RECORD:usize=16*1024;
const MAX_OFFER_AGE:Duration=Duration::from_secs(30);

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(in crate::extensions::broker) enum EnrollmentDenied{
    TrustUnavailable, InvalidCatalog, WorkerUnavailable, SnapshotUnavailable,
    OwnerConsentRequired, Stale, State,
}
type EnrollmentResult<T>=std::result::Result<T,EnrollmentDenied>;

/// Independently authenticated host policy, never parsed from a plugin, a
/// catalog, an environment variable, a renderer or an approval response.
/// The owner key is DISTINCT from both release and Worker deployment keys.
/// No built-in or automatic trust in a third party.
#[derive(Clone,PartialEq,Eq)]
struct Policy{
    catalog_key:[u8;32],
    owner_key:[u8;32],
    worker_signer_sha256:[u8;32],
}
impl Policy{
    fn valid(&self)->bool{
        self.catalog_key!=[0;32]&&self.owner_key!=[0;32]&&self.worker_signer_sha256!=[0;32]&&
        self.catalog_key!=self.owner_key&&sha(&self.catalog_key)!=self.worker_signer_sha256&&
        sha(&self.owner_key)!=self.worker_signer_sha256
    }
}
fn host_policy()->Option<Policy>{
    // No production anchor or independently authenticated owner issuer
    // enrollment exists today. Future trusted host configuration must replace
    // this seam; no input argument, runtime override or fallback may do so.
    None
}

fn hex(bytes:&[u8])->String{bytes.iter().map(|b|format!("{b:02x}")).collect()}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct PluginIdentity{
    id:String,publisher:String,version:String,package_sha256:String,component_sha256:String,
    source_lock_sha256:String,source_locator_sha256:String,resolved_material_sha256:String,
    app_source_version:String,app_bundle_version:String,
}
impl From<&InstalledComponentIdentity> for PluginIdentity{
    fn from(p:&InstalledComponentIdentity)->Self{
        Self{id:p.id.clone(),publisher:p.publisher.clone(),version:p.version.clone(),
            package_sha256:hex(&p.package_digest),component_sha256:hex(&p.component_digest),
            source_lock_sha256:hex(&p.source_lock_digest),source_locator_sha256:hex(&p.source_locator_digest),
            resolved_material_sha256:hex(&p.resolved_material_digest),
            app_source_version:p.app_source_version.clone(),app_bundle_version:p.app_bundle_version.clone()}
    }
}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct WorkerIdentity{
    receipt_sha256:String,signer_sha256:String,binary_sha256:String,
    app_source_version:String,app_bundle_version:String,
}
// Durable signed catalog identity intentionally excludes the native held
// candidate nonce. The offer separately retains full WorkerReleaseIdentity
// and approval compares it (including that private nonce) after recheck.
impl From<&WorkerReleaseIdentity> for WorkerIdentity{
    fn from(w:&WorkerReleaseIdentity)->Self{
        Self{receipt_sha256:hex(&w.receipt_sha256),signer_sha256:hex(&w.signer_sha256),
            binary_sha256:w.binary_sha256.clone(),app_source_version:w.app_source_version.clone(),
            app_bundle_version:w.app_bundle_version.clone()}
    }
}
/// A single member of the catalog. Exact raw JSON is signed; equality with
/// native immutable snapshots is required, not merely a matching plugin ID.
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct CatalogRecord{
    schema_version:u32,purpose:String,plugin:PluginIdentity,worker:WorkerIdentity,
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
struct ConsentChallenge{
    schema_version:u32,purpose:&'static str,nonce:String,registry:String,epoch:String,
    catalog_sha256:String,plugin:PluginIdentity,worker:WorkerIdentity,
}
fn signature_message(domain:&[u8],raw:&[u8])->Option<Vec<u8>>{
    if raw.is_empty()||raw.len()>MAX_RECORD{return None;}
    let mut message=Vec::with_capacity(domain.len()+4+raw.len());
    message.extend_from_slice(domain);
    message.extend_from_slice(&(raw.len() as u32).to_be_bytes());
    message.extend_from_slice(raw);
    Some(message)
}
fn valid_signature(key:&[u8;32],domain:&[u8],raw:&[u8],signature:&[u8])->bool{
    if signature.len()!=64{return false;}
    signature_message(domain,raw).is_some_and(|message|
        ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519,key).verify(&message,signature).is_ok())
}

/// Affine native offer: private immutable bytes, exact independently signed
/// catalog and held Worker identity, current registry and fresh owner challenge.
/// No Deserialize, clone, or constructor from untrusted caller data.
pub(in crate::extensions::broker) struct EnrollmentOffer{
    snapshot:VerifiedExecutable,identity:InstalledComponentIdentity,worker:WorkerReleaseIdentity,
    policy:Policy,registry:Uuid,epoch:Uuid,expires:Instant,catalog_sha256:[u8;32],challenge:Box<[u8]>,
}
impl EnrollmentOffer{
    /// Native trusted owner-consent UI/issuer must display this exact purpose
    /// and identity, obtain explicit approval and sign THESE bytes in the
    /// consent domain. There is no renderer-facing signing or approval API.
    pub(in crate::extensions::broker) fn challenge_bytes(&self)->&[u8]{&self.challenge}
}
/// This opaque authority can only be constructed by the checked consent path.
/// It is consumed by a single inactive registry installation, not execution.
pub(super) struct EnrollmentAuthority{
    registry:Uuid,epoch:Uuid,identity:InstalledComponentIdentity,expires:Instant,binding:EnrollmentBinding,
}
/// Retain the exact admitted release and owner decision in the native registry
/// incarnation. Future operation authority must use the same Worker pins.
#[derive(Debug,Clone,PartialEq,Eq)]
pub(super) struct EnrollmentBinding{
    catalog_sha256:[u8;32],worker:WorkerReleaseIdentity,
    catalog_signer_sha256:[u8;32],owner_signer_sha256:[u8;32],consent_challenge_sha256:[u8;32],
}
impl EnrollmentBinding{
    pub(super) fn matches_worker(&self,pins:WorkerPins)->bool{
        self.worker.receipt_sha256==pins.deployment_digest&&self.worker.binary_sha256==hex(&pins.worker_digest)
    }
}
impl EnrollmentAuthority{
    pub(super) fn permits(&self,registry:Uuid,epoch:Uuid,identity:&InstalledComponentIdentity)->bool{
        self.registry==registry&&self.epoch==epoch&& &self.identity==identity&&Instant::now()<self.expires
    }
    pub(super) fn binding(&self)->&EnrollmentBinding{&self.binding}
}

fn offer_with_policy(registry:&ExecutableRegistry,snapshot:VerifiedExecutable,
    worker:&mut AuthenticatedDeploymentCandidate,raw_catalog:&[u8],catalog_signature:&[u8],
    policy:Option<Policy>)->EnrollmentResult<EnrollmentOffer>{
    let policy=policy.filter(Policy::valid).ok_or(EnrollmentDenied::TrustUnavailable)?;
    if !valid_signature(&policy.catalog_key,CATALOG_DOMAIN,raw_catalog,catalog_signature){
        return Err(EnrollmentDenied::InvalidCatalog);
    }
    // Strict serde schema only after detached signature verification.
    let record:CatalogRecord=serde_json::from_slice(raw_catalog).map_err(|_|EnrollmentDenied::InvalidCatalog)?;
    let identity=snapshot.revalidate().map_err(|_|EnrollmentDenied::SnapshotUnavailable)?;
    // Existing real signature/manifest/held bytes verifier, not caller hash.
    let verified_worker=worker.rechecked_release_identity().map_err(|_|EnrollmentDenied::WorkerUnavailable)?;
    if verified_worker.signer_sha256!=policy.worker_signer_sha256||
        verified_worker.app_source_version!=identity.app_source_version||
        verified_worker.app_bundle_version!=identity.app_bundle_version{
        return Err(EnrollmentDenied::WorkerUnavailable);
    }
    if record.schema_version!=1||record.purpose!=PURPOSE||record.plugin!=PluginIdentity::from(&identity)||
        record.worker!=WorkerIdentity::from(&verified_worker){return Err(EnrollmentDenied::InvalidCatalog);}
    let epoch=registry.state.lock().map_err(|_|EnrollmentDenied::State)?.epoch;
    let expires=Instant::now().checked_add(MAX_OFFER_AGE).ok_or(EnrollmentDenied::State)?;
    let challenge=serde_json::to_vec(&ConsentChallenge{schema_version:1,purpose:PURPOSE,
        nonce:Uuid::new_v4().to_string(),registry:registry.instance.to_string(),epoch:epoch.to_string(),
        catalog_sha256:hex(&sha(raw_catalog)),plugin:record.plugin,worker:record.worker})
        .map_err(|_|EnrollmentDenied::State)?;
    if challenge.len()>MAX_RECORD{return Err(EnrollmentDenied::State);}
    Ok(EnrollmentOffer{snapshot,identity,worker:verified_worker,policy,registry:registry.instance,epoch,expires,
        catalog_sha256:sha(raw_catalog),challenge:challenge.into_boxed_slice()})
}
pub(in crate::extensions::broker) fn request_enrollment(registry:&ExecutableRegistry,snapshot:VerifiedExecutable,
    worker:&mut AuthenticatedDeploymentCandidate,raw_catalog:&[u8],catalog_signature:&[u8])->EnrollmentResult<EnrollmentOffer>{
    offer_with_policy(registry,snapshot,worker,raw_catalog,catalog_signature,host_policy())
}

fn approve_with_policy(registry:&ExecutableRegistry,offer:EnrollmentOffer,worker:&mut AuthenticatedDeploymentCandidate,
    owner_signature:&[u8],policy:Option<Policy>)->EnrollmentResult<()>{
    let policy=policy.filter(Policy::valid).ok_or(EnrollmentDenied::TrustUnavailable)?;
    if policy!=offer.policy{return Err(EnrollmentDenied::TrustUnavailable);}
    if offer.registry!=registry.instance||Instant::now()>=offer.expires{return Err(EnrollmentDenied::Stale);}
    if !valid_signature(&policy.owner_key,CONSENT_DOMAIN,&offer.challenge,owner_signature){
        return Err(EnrollmentDenied::OwnerConsentRequired);
    }
    if offer.snapshot.revalidate().map_err(|_|EnrollmentDenied::SnapshotUnavailable)?!=offer.identity{
        return Err(EnrollmentDenied::SnapshotUnavailable);
    }
    if worker.rechecked_release_identity().map_err(|_|EnrollmentDenied::WorkerUnavailable)?!=offer.worker{
        return Err(EnrollmentDenied::WorkerUnavailable);
    }
    let binding=EnrollmentBinding{catalog_sha256:offer.catalog_sha256,worker:offer.worker,
        catalog_signer_sha256:sha(&policy.catalog_key),owner_signer_sha256:sha(&policy.owner_key),consent_challenge_sha256:sha(&offer.challenge)};
    let authority=EnrollmentAuthority{registry:offer.registry,epoch:offer.epoch,identity:offer.identity,expires:offer.expires,binding};
    // Existing registry transaction checks epoch and expiry under lock and
    // refuses replacement, duplicate or stale identities. No invocation.
    registry.install_at_epoch(ApprovedInstall{snapshot:offer.snapshot,authority:InstallAuthority::Enrollment(authority)},
        Some((offer.epoch,offer.expires))).map_err(|e|match e{
            Error::Stale=>EnrollmentDenied::Stale,_=>EnrollmentDenied::State,
        })?;
    Ok(())
}
/// Explicit owner response only. Cancellation is dropping the offer. Neither
/// a signed catalog nor an enabled plugin row implies owner consent.
pub(in crate::extensions::broker) fn approve_enrollment(registry:&ExecutableRegistry,offer:EnrollmentOffer,
    worker:&mut AuthenticatedDeploymentCandidate,owner_signature:&[u8])->EnrollmentResult<()>{
    approve_with_policy(registry,offer,worker,owner_signature,host_policy())
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::{component_snapshot::verified_executable_fixture,
        worker_provenance::enrollment_worker_fixture};
    use ring::signature::{Ed25519KeyPair,KeyPair};
    fn signer(seed:u8)->Ed25519KeyPair{Ed25519KeyPair::from_seed_unchecked(&[seed;32]).unwrap()}
    fn key(s:&Ed25519KeyPair)->[u8;32]{s.public_key().as_ref().try_into().unwrap()}
    fn signed(s:&Ed25519KeyPair,domain:&[u8],raw:&[u8])->Vec<u8>{
        s.sign(&signature_message(domain,raw).unwrap()).as_ref().to_vec()
    }
    fn snapshot()->VerifiedExecutable{verified_executable_fixture(1,COMPONENT_MAGIC.to_vec())}
    fn policy(worker:&WorkerReleaseIdentity)->Policy{
        Policy{catalog_key:key(&signer(11)),owner_key:key(&signer(12)),worker_signer_sha256:worker.signer_sha256}
    }
    fn catalog(w:&WorkerReleaseIdentity)->CatalogRecord{
        CatalogRecord{schema_version:1,purpose:PURPOSE.into(),plugin:PluginIdentity::from(&snapshot().revalidate().unwrap()),
            worker:WorkerIdentity::from(w)}
    }
    fn offer(r:&ExecutableRegistry,w:&mut AuthenticatedDeploymentCandidate)->EnrollmentOffer{
        let wi=w.rechecked_release_identity().unwrap();
        let raw=serde_json::to_vec(&catalog(&wi)).unwrap();
        offer_with_policy(r,snapshot(),w,&raw,&signed(&signer(11),CATALOG_DOMAIN,&raw),Some(policy(&wi))).unwrap()
    }
    fn consent(offer:&EnrollmentOffer)->Vec<u8>{signed(&signer(12),CONSENT_DOMAIN,offer.challenge_bytes())}
    fn empty(r:&ExecutableRegistry){let st=r.state.lock().unwrap();assert!(st.installed.is_empty());assert!(st.active.is_empty());}
    #[test]
    fn enrollment_missing_production_issuers_denies_even_valid_signed_catalog_and_consent(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();
        let wi=w.rechecked_release_identity().unwrap();let raw=serde_json::to_vec(&catalog(&wi)).unwrap();
        let sig=signed(&signer(11),CATALOG_DOMAIN,&raw);
        assert_eq!(request_enrollment(&r,snapshot(),&mut w,&raw,&sig).err(),Some(EnrollmentDenied::TrustUnavailable));
        let e=offer(&r,&mut w);let sig=consent(&e);
        assert_eq!(approve_enrollment(&r,e,&mut w,&sig),Err(EnrollmentDenied::TrustUnavailable));empty(&r);
    }
    #[test]
    fn enrollment_exact_two_signatures_admit_inactive_snapshot_not_invocation(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();
        let e=offer(&r,&mut w);let id=e.identity.clone();let sig=consent(&e);let p=e.policy.clone();
        assert_eq!(approve_with_policy(&r,e,&mut w,&sig,Some(p)),Ok(()));
        let stamp=r.observe(&id).unwrap();assert_eq!(stamp.identity,id);
        let binding=stamp.enrollment.as_ref().unwrap();
        let wi=w.rechecked_release_identity().unwrap();
        assert_eq!(binding.worker,wi);assert_eq!(binding.owner_signer_sha256,sha(&key(&signer(12))));
        assert_eq!(binding.catalog_signer_sha256,sha(&key(&signer(11))));
        assert!(!binding.matches_worker(WorkerPins{worker_digest:[1;32],deployment_digest:wi.receipt_sha256}));
        let scope=VerifiedContext::verified("synthetic".into(),None,None,"a".repeat(40),"b".repeat(40),1).unwrap();
        assert_eq!(invocation::request_invocation(&r,&id,scope,b"synthetic",Duration::from_secs(1)),
            invocation::InvocationDenied::NativeConsentUnavailable);
        assert!(r.state.lock().unwrap().active.is_empty());
    }
    #[test]
    fn enrollment_wrong_key_domain_malformed_or_re_signed_mismatch_denied(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();let wi=w.rechecked_release_identity().unwrap();
        let raw=serde_json::to_vec(&catalog(&wi)).unwrap();let p=policy(&wi);
        let mut same=p.clone();same.owner_key=same.catalog_key;
        assert_eq!(offer_with_policy(&r,snapshot(),&mut w,&raw,&signed(&signer(11),CATALOG_DOMAIN,&raw),Some(same)).err(),
            Some(EnrollmentDenied::TrustUnavailable));
        let mut same=p.clone();same.worker_signer_sha256=sha(&same.owner_key);
        assert_eq!(offer_with_policy(&r,snapshot(),&mut w,&raw,&signed(&signer(11),CATALOG_DOMAIN,&raw),Some(same)).err(),
            Some(EnrollmentDenied::TrustUnavailable));
        for sig in [vec![],signed(&signer(12),CATALOG_DOMAIN,&raw),signed(&signer(11),CONSENT_DOMAIN,&raw)]{
            assert_eq!(offer_with_policy(&r,snapshot(),&mut w,&raw,&sig,Some(p.clone())).err(),Some(EnrollmentDenied::InvalidCatalog));
        }
        for mutate in 0..7{
            let mut c=catalog(&wi);
            match mutate{0=>c.plugin.version="9.0.0".into(),1=>c.plugin.source_lock_sha256="0".repeat(64),
                2=>c.plugin.source_locator_sha256="1".repeat(64),3=>c.plugin.resolved_material_sha256="2".repeat(64),
                4=>c.plugin.package_sha256="3".repeat(64),5=>c.worker.receipt_sha256="4".repeat(64),
                _=>c.worker.binary_sha256="5".repeat(64)}
            let raw=serde_json::to_vec(&c).unwrap();
            assert_eq!(offer_with_policy(&r,snapshot(),&mut w,&raw,&signed(&signer(11),CATALOG_DOMAIN,&raw),Some(p.clone())).err(),
                Some(EnrollmentDenied::InvalidCatalog));
        }
        let raw=String::from_utf8(raw).unwrap().replacen("{","{\"schemaVersion\":1,",1).into_bytes();
        assert_eq!(offer_with_policy(&r,snapshot(),&mut w,&raw,&signed(&signer(11),CATALOG_DOMAIN,&raw),Some(p)).err(),
            Some(EnrollmentDenied::InvalidCatalog));empty(&r);
    }
    #[test]
    fn enrollment_owner_response_cannot_cross_nonce_owner_or_policy(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();
        let no=offer(&r,&mut w);let p=no.policy.clone();
        assert_eq!(approve_with_policy(&r,no,&mut w,&[],Some(p)),Err(EnrollmentDenied::OwnerConsentRequired));
        let first=offer(&r,&mut w);let signature=consent(&first);let second=offer(&r,&mut w);let p=second.policy.clone();
        assert_ne!(first.challenge_bytes(),second.challenge_bytes());
        assert_eq!(approve_with_policy(&r,second,&mut w,&signature,Some(p.clone())),Err(EnrollmentDenied::OwnerConsentRequired));
        let e=offer(&r,&mut w);let wrong=signed(&signer(11),CONSENT_DOMAIN,e.challenge_bytes());
        assert_eq!(approve_with_policy(&r,e,&mut w,&wrong,Some(p.clone())),Err(EnrollmentDenied::OwnerConsentRequired));
        let e=offer(&r,&mut w);let sig=consent(&e);let mut replacement=p;replacement.owner_key=key(&signer(13));
        assert_eq!(approve_with_policy(&r,e,&mut w,&sig,Some(replacement)),Err(EnrollmentDenied::TrustUnavailable));
        empty(&r);
    }
    #[test]
    fn enrollment_registry_epoch_expiry_and_duplicate_replay_fail_closed(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();
        let e=offer(&r,&mut w);let sig=consent(&e);let p=e.policy.clone();
        let other=ExecutableRegistry::new();
        assert_eq!(approve_with_policy(&other,e,&mut w,&sig,Some(p.clone())),Err(EnrollmentDenied::Stale));empty(&other);
        let mut e=offer(&r,&mut w);let sig=consent(&e);e.expires=Instant::now();
        assert_eq!(approve_with_policy(&r,e,&mut w,&sig,Some(p.clone())),Err(EnrollmentDenied::Stale));
        let old=offer(&r,&mut w);let old_sig=consent(&old);let fresh=offer(&r,&mut w);let fresh_sig=consent(&fresh);
        assert_eq!(approve_with_policy(&r,fresh,&mut w,&fresh_sig,Some(p.clone())),Ok(()));
        let id=snapshot().revalidate().unwrap();let s=r.observe(&id).unwrap();r.remove(&s).unwrap();
        assert_eq!(approve_with_policy(&r,old,&mut w,&old_sig,Some(p.clone())),Err(EnrollmentDenied::Stale));
        let e=offer(&r,&mut w);
        assert_eq!(approve_with_policy(&r,e,&mut w,&fresh_sig,Some(p)),Err(EnrollmentDenied::OwnerConsentRequired));empty(&r);
    }
    #[test]
    fn enrollment_same_signed_worker_values_cannot_substitute_another_held_candidate(){
        let r=ExecutableRegistry::new();
        let(_temp,first_path,mut first)=enrollment_worker_fixture();
        let(_other,second_path,mut second)=enrollment_worker_fixture();
        assert_ne!(first_path,second_path);
        assert_eq!(std::fs::read(first_path).unwrap(),std::fs::read(second_path).unwrap());
        let first_identity=first.rechecked_release_identity().unwrap();
        let second_identity=second.rechecked_release_identity().unwrap();
        // Same independently authenticated signature/manifest/release/worker
        // digests, but the original held candidate identity is not transferable.
        assert_eq!(WorkerIdentity::from(&first_identity),WorkerIdentity::from(&second_identity));
        assert_ne!(first_identity,second_identity);
        let e=offer(&r,&mut first);let sig=consent(&e);let p=e.policy.clone();
        assert_eq!(approve_with_policy(&r,e,&mut second,&sig,Some(p.clone())),Err(EnrollmentDenied::WorkerUnavailable));
        empty(&r);
        // The alternate candidate is itself independently valid, not broken
        // bytes. It can enroll only through its own fresh explicit consent.
        let e=offer(&r,&mut second);let sig=consent(&e);
        assert_eq!(approve_with_policy(&r,e,&mut second,&sig,Some(p)),Ok(()));
    }
    #[test]
    fn enrollment_worker_held_bytes_and_independent_signer_rechecked(){
        let r=ExecutableRegistry::new();let(_temp,path,mut w)=enrollment_worker_fixture();
        let wi=w.rechecked_release_identity().unwrap();let raw=serde_json::to_vec(&catalog(&wi)).unwrap();
        let sig=signed(&signer(11),CATALOG_DOMAIN,&raw);let mut wrong=policy(&wi);wrong.worker_signer_sha256=[8;32];
        assert_eq!(offer_with_policy(&r,snapshot(),&mut w,&raw,&sig,Some(wrong)).err(),Some(EnrollmentDenied::WorkerUnavailable));
        let e=offer(&r,&mut w);let sig=consent(&e);let p=e.policy.clone();
        std::fs::write(path,b"changed").unwrap();
        assert_eq!(approve_with_policy(&r,e,&mut w,&sig,Some(p)),Err(EnrollmentDenied::WorkerUnavailable));empty(&r);
    }
}
