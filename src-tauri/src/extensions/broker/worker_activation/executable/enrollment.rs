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
    #[serde(skip_serializing_if="Option::is_none")]
    quarantine_stamp_sha256:Option<String>,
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
    quarantine_digest:Option<[u8;32]>,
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
    quarantine:Option<Arc<QuarantineStamp>>,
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
    offer_with_policy_bound(registry,snapshot,worker,raw_catalog,catalog_signature,policy,None)
}
fn offer_with_policy_bound(registry:&ExecutableRegistry,snapshot:VerifiedExecutable,
    worker:&mut AuthenticatedDeploymentCandidate,raw_catalog:&[u8],catalog_signature:&[u8],
    policy:Option<Policy>,quarantine_digest:Option<[u8;32]>)->EnrollmentResult<EnrollmentOffer>{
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
        catalog_sha256:hex(&sha(raw_catalog)),plugin:record.plugin,worker:record.worker,quarantine_stamp_sha256:quarantine_digest.map(|d|hex(&d))})
        .map_err(|_|EnrollmentDenied::State)?;
    if challenge.len()>MAX_RECORD{return Err(EnrollmentDenied::State);}
    Ok(EnrollmentOffer{snapshot,identity,worker:verified_worker,policy,registry:registry.instance,epoch,expires,
        catalog_sha256:sha(raw_catalog),challenge:challenge.into_boxed_slice(),quarantine_digest})
}
pub(in crate::extensions::broker) fn request_enrollment(registry:&ExecutableRegistry,snapshot:VerifiedExecutable,
    worker:&mut AuthenticatedDeploymentCandidate,raw_catalog:&[u8],catalog_signature:&[u8])->EnrollmentResult<EnrollmentOffer>{
    offer_with_policy(registry,snapshot,worker,raw_catalog,catalog_signature,host_policy())
}

fn verify_owner_enrollment(registry:&ExecutableRegistry,offer:&EnrollmentOffer,worker:&mut AuthenticatedDeploymentCandidate,
    owner_signature:&[u8],policy:Option<Policy>)->EnrollmentResult<Policy>{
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
    Ok(policy)
}
fn approve_with_policy(registry:&ExecutableRegistry,offer:EnrollmentOffer,worker:&mut AuthenticatedDeploymentCandidate,
    owner_signature:&[u8],policy:Option<Policy>)->EnrollmentResult<()>{
    if offer.quarantine_digest.is_some(){return Err(EnrollmentDenied::Stale);}
    let policy=verify_owner_enrollment(registry,&offer,worker,owner_signature,policy)?;
    let binding=EnrollmentBinding{catalog_sha256:offer.catalog_sha256,worker:offer.worker,
        catalog_signer_sha256:sha(&policy.catalog_key),owner_signer_sha256:sha(&policy.owner_key),consent_challenge_sha256:sha(&offer.challenge),quarantine:None};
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

/// Exact durable disabled entry and independently signed inactive owner
/// consent. A separate protected-platform admission consumes this receipt
/// only into the private inactive registry, retaining the durable stamp at
/// insertion and every native operation boundary. No grant/launch/enable.
use crate::extensions::registry::{Store,executable_quarantine::{Exact as QuarantinedIdentity,QuarantineStamp}};
pub(in crate::extensions::broker) struct QuarantinedEnrollmentOffer{
    stamp:QuarantineStamp,offer:EnrollmentOffer,
}
impl QuarantinedEnrollmentOffer{
    pub(in crate::extensions::broker) fn challenge_bytes(&self)->&[u8]{self.offer.challenge_bytes()}
    pub(super) fn expires(&self)->Instant{self.offer.expires}
    /// Display only the already independently authenticated immutable identity.
    /// Never show caller text, raw catalog JSON, private paths, or owner keys.
    pub(super) fn native_review_text(&self)->String{
        let plugin=PluginIdentity::from(&self.offer.identity);
        let worker=WorkerIdentity::from(&self.offer.worker);
        format!("Admit exactly one signed extension as INACTIVE?\n\nPlugin: {} @ {}\nPublisher: {}\nPackage SHA-256: {}\nComponent SHA-256: {}\nSource lock SHA-256: {}\nSource locator SHA-256: {}\nResolved material SHA-256: {}\nApp source: {}\nApp bundle: {}\nWorker receipt SHA-256: {}\nWorker signer SHA-256: {}\nWorker binary SHA-256: {}\nCatalog SHA-256: {}\nConsent challenge SHA-256: {}\n\nThe durable package stays disabled. This decision alone grants no execution, installation permission, host operation, Git write, network, credentials or provider access. An independent owner signature is required.",
            plugin.id,plugin.version,plugin.publisher,plugin.package_sha256,plugin.component_sha256,
            plugin.source_lock_sha256,plugin.source_locator_sha256,plugin.resolved_material_sha256,plugin.app_source_version,
            plugin.app_bundle_version,worker.receipt_sha256,worker.signer_sha256,worker.binary_sha256,
            hex(&self.offer.catalog_sha256),hex(&sha(self.challenge_bytes())))
    }
}
#[must_use="inactive owner consent only; not an installed or executable grant"]
pub(in crate::extensions::broker) struct QuarantinedInactiveConsent{
    stamp:QuarantineStamp,offer:EnrollmentOffer,owner_signature_sha256:[u8;32],owner_signature:Box<[u8]>,
}
#[cfg(test)]
impl QuarantinedInactiveConsent{
    /// Synthetic-only integration of a real durable disabled snapshot into
    /// the existing inactive fixture registry. No production constructor,
    /// launch, grant or renderer API. Recheck the durable row under the same
    /// legacy -> quarantine -> registry order; retire an inserted fixture
    /// if the post-transaction durable verification fails.
    fn fixture_install_after_recheck(self,store:&Store,registry:&ExecutableRegistry)->EnrollmentResult<Stamp>{
        self.fixture_install_with_postcheck_observation(store,registry,||{})
    }
    // Test-only observation seam, immediately before the real durable
    // postcheck; it must never mutate or reacquire the inactive registry.
    fn fixture_install_with_postcheck_observation(self,store:&Store,registry:&ExecutableRegistry,
        after_insert:impl FnOnce())->EnrollmentResult<Stamp>{
        let Self{stamp,offer,owner_signature_sha256,..}=self;
        if owner_signature_sha256==[0;32]||Instant::now()>=offer.expires{return Err(EnrollmentDenied::Stale);}
        let mut held=None;
        let mut inserted=None;
        let result=store.with_current_quarantine(stamp.exact(),|p,current,bundle|{
            let snapshot=p.verified_current(bundle)?;
            let identity=snapshot.revalidate().map_err(|_|crate::extensions::invalid("Fixture snapshot unavailable."))?;
            if current!=stamp||identity!=offer.identity||registry.instance!=offer.registry||Instant::now()>=offer.expires{
                return Err(crate::extensions::invalid("Fixture inactive consent stale."));
            }
            // Acquire only after both durable locks, then keep the exact
            // mutex guard alive across the complete durable postcheck.
            let mut state=registry.state.lock().map_err(|_|crate::extensions::invalid("Fixture inactive registry unavailable."))?;
            if state.epoch!=offer.epoch||Instant::now()>=offer.expires||state.installed.len()>=MAX_INSTALLED||
                state.installed.contains_key(&identity.id){
                return Err(crate::extensions::invalid("Fixture inactive install denied."));
            }
            let incarnation=Uuid::new_v4();
            state.invalidate();
            let active=Stamp{registry:registry.instance,epoch:state.epoch,incarnation,identity,enrollment:None};
            state.installed.insert(active.identity.id.clone(),Installed{incarnation,snapshot,enrollment:None});
            inserted=Some(active.clone());
            held=Some(state);
            after_insert();
            Ok(active)
        });
        match result{
            Ok(active)=>Ok(active), // held guard released only after postcheck
            Err(_)=>{
                if let Some(active)=inserted{
                    // No observer or competing mutation could acquire this
                    // registry in the interval. Roll back this exact fixture
                    // while still holding the same guard, without stale lookup.
                    let state=held.as_mut().expect("inserted fixture holds its registry");
                    let row=state.installed.get(&active.identity.id).expect("own inserted fixture");
                    assert_eq!(row.incarnation,active.incarnation);
                    assert_eq!(state.epoch,active.epoch);
                    state.installed.remove(&active.identity.id);
                    state.invalidate();
                }
                Err(EnrollmentDenied::Stale)
            }
        }
    }
}
#[cfg(test)]
pub(super) fn durable_fixture_inactive_install(registry:&ExecutableRegistry)->(tempfile::TempDir,Store,QuarantinedIdentity,Stamp){
    let (dir,store,exact)=tests::quarantined_store();
    let(_temp,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
    let prepared=tests::quarantined_offer(registry,&store,&exact,&mut worker);let policy=prepared.offer.policy.clone();
    let signature=tests::signed(&tests::signer(12),CONSENT_DOMAIN,prepared.challenge_bytes());
    let consent=quarantine_approve_with_policy(registry,&store,prepared,&mut worker,&signature,Some(policy)).unwrap();
    let stamp=consent.fixture_install_after_recheck(&store,registry).unwrap();
    (dir,store,exact,stamp)
}
fn quarantine_offer_with_policy(registry:&ExecutableRegistry,store:&Store,exact:&QuarantinedIdentity,
    worker:&mut AuthenticatedDeploymentCandidate,raw_catalog:&[u8],catalog_signature:&[u8],policy:Option<Policy>)
    ->EnrollmentResult<QuarantinedEnrollmentOffer>{
    let policy=policy.filter(Policy::valid).ok_or(EnrollmentDenied::TrustUnavailable)?;
    let (snapshot,stamp)=store.with_current_quarantine(exact,|package,stamp,bundle|Ok((package.verified_current(bundle)?,stamp)))
        .map_err(|_|EnrollmentDenied::SnapshotUnavailable)?;
    let digest=stamp.challenge_digest().map_err(|_|EnrollmentDenied::SnapshotUnavailable)?;
    let offer=offer_with_policy_bound(registry,snapshot,worker,raw_catalog,catalog_signature,Some(policy),Some(digest))?;
    Ok(QuarantinedEnrollmentOffer{stamp,offer})
}
/// Read-only continuity check for the native review/signing interval. No
/// synthetic receipt or caller-provided identity is accepted by the public
/// broker path. The signed approval later repeats all mutation gates.
fn recheck_quarantined_offer_with_policy(registry:&ExecutableRegistry,store:&Store,prepared:&QuarantinedEnrollmentOffer,
    worker:&mut AuthenticatedDeploymentCandidate,policy:Option<Policy>)->EnrollmentResult<()>{
    let offer=&prepared.offer;
    let policy=policy.filter(Policy::valid).ok_or(EnrollmentDenied::TrustUnavailable)?;
    if policy!=offer.policy{return Err(EnrollmentDenied::TrustUnavailable);}
    if offer.registry!=registry.instance||Instant::now()>=offer.expires{return Err(EnrollmentDenied::Stale);}
    if offer.snapshot.revalidate().map_err(|_|EnrollmentDenied::SnapshotUnavailable)?!=offer.identity{
        return Err(EnrollmentDenied::SnapshotUnavailable);
    }
    if worker.rechecked_release_identity().map_err(|_|EnrollmentDenied::WorkerUnavailable)?!=offer.worker{
        return Err(EnrollmentDenied::WorkerUnavailable);
    }
    let expected=prepared.stamp.challenge_digest().map_err(|_|EnrollmentDenied::SnapshotUnavailable)?;
    if offer.quarantine_digest!=Some(expected){return Err(EnrollmentDenied::Stale);}
    store.with_current_quarantine(prepared.stamp.exact(),|package,current,bundle|{
        let identity=package.verified_current(bundle)?.revalidate().map_err(|_|crate::extensions::invalid("Quarantined snapshot unavailable."))?;
        let state=registry.state.lock().map_err(|_|crate::extensions::invalid("Inactive registry unavailable."))?;
        if current!=prepared.stamp||identity!=offer.identity||state.epoch!=offer.epoch||
            Instant::now()>=offer.expires||current.challenge_digest()?!=expected||
            state.installed.contains_key(&identity.id)||state.installed.len()>=MAX_INSTALLED{
            return Err(crate::extensions::invalid("Inactive review stale."));
        }
        Ok(())
    }).map_err(|_|EnrollmentDenied::Stale)?;
    if Instant::now()>=offer.expires{return Err(EnrollmentDenied::Stale);}
    Ok(())
}
pub(super) fn recheck_quarantined_trusted(registry:&ExecutableRegistry,store:&Store,prepared:&QuarantinedEnrollmentOffer,
    trust:&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust,
    expected:&crate::extensions::broker::worker_provenance::InvocationTrustView)->EnrollmentResult<()>{
    trust.require_platform_provisioning().map_err(|_|EnrollmentDenied::TrustUnavailable)?;
    let(view,worker)=trust.recheck().map_err(|_|EnrollmentDenied::TrustUnavailable)?;
    if &view!=expected{return Err(EnrollmentDenied::Stale);}
    recheck_quarantined_offer_with_policy(registry,store,prepared,worker,Some(invocation_policy(&view)))
}
fn quarantine_approve_with_policy(registry:&ExecutableRegistry,store:&Store,prepared:QuarantinedEnrollmentOffer,
    worker:&mut AuthenticatedDeploymentCandidate,owner_signature:&[u8],policy:Option<Policy>)
    ->EnrollmentResult<QuarantinedInactiveConsent>{
    let QuarantinedEnrollmentOffer{stamp,offer}=prepared;
    // No remote trust service/signing/dialog under either durable store lock.
    verify_owner_enrollment(registry,&offer,worker,owner_signature,policy)?;
    let expected=stamp.challenge_digest().map_err(|_|EnrollmentDenied::SnapshotUnavailable)?;
    if offer.quarantine_digest!=Some(expected){return Err(EnrollmentDenied::Stale);}
    // Hold legacy Store -> exact quarantine epoch -> registry when checking
    // the final inactive consent. No code, worker, callback or provider work.
    let current=store.with_current_quarantine(stamp.exact(),|package,current,bundle|{
        let identity=package.verified_current(bundle)?.revalidate().map_err(|_|crate::extensions::invalid("Quarantined snapshot unavailable."))?;
        let state=registry.state.lock().map_err(|_|crate::extensions::invalid("Inactive registry unavailable."))?;
        if current!=stamp||identity!=offer.identity||registry.instance!=offer.registry||state.epoch!=offer.epoch||
            Instant::now()>=offer.expires||current.challenge_digest()?!=expected{
            return Err(crate::extensions::invalid("Inactive consent became stale."));
        }
        Ok(current)
    }).map_err(|_|EnrollmentDenied::Stale)?;
    if current!=stamp||Instant::now()>=offer.expires{return Err(EnrollmentDenied::Stale);}
    // The owner decision is an affine signed receipt only. The separate
    // protected-platform admission re-verifies it before inactive insertion;
    // this step never installs or converts it to executable Consent.
    Ok(QuarantinedInactiveConsent{stamp,offer,owner_signature_sha256:sha(owner_signature),owner_signature:owner_signature.into()})
}
pub(in crate::extensions::broker) fn offer_quarantined_trusted(registry:&ExecutableRegistry,store:&Store,exact:&QuarantinedIdentity,
    raw_catalog:&[u8],catalog_signature:&[u8],trust:&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust)
    ->EnrollmentResult<(QuarantinedEnrollmentOffer,crate::extensions::broker::worker_provenance::InvocationTrustView)>{
    let (view,worker)=trust.recheck().map_err(|_|EnrollmentDenied::TrustUnavailable)?;
    let offer=quarantine_offer_with_policy(registry,store,exact,worker,raw_catalog,catalog_signature,Some(invocation_policy(&view)))?;
    Ok((offer,view))
}
pub(in crate::extensions::broker) fn approve_quarantined_trusted(registry:&ExecutableRegistry,store:&Store,
    prepared:QuarantinedEnrollmentOffer,owner_signature:&[u8],trust:&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust,
    expected:&crate::extensions::broker::worker_provenance::InvocationTrustView)->EnrollmentResult<QuarantinedInactiveConsent>{
    let (view,worker)=trust.recheck().map_err(|_|EnrollmentDenied::TrustUnavailable)?;
    if &view!=expected{return Err(EnrollmentDenied::Stale);}
    quarantine_approve_with_policy(registry,store,prepared,worker,owner_signature,Some(invocation_policy(&view)))
}

/// Exact actual signed inactive admission. No enabled flag, execution grant,
/// Worker/guest/renderer route. Owns the genuine protected session and exact
/// durable registry stamp for every later native HEAD offer/stage recheck.
#[must_use="inactive registration and protected trust are affine; drop retires exact row"]
pub(in crate::extensions::broker) struct AdmittedInactive<'a>{
    registry:&'a ExecutableRegistry,store:Store,stamp:Stamp,quarantine:Arc<QuarantineStamp>,
    owner:crate::extensions::broker::harness_selection::host_context::live_target::QuarantineOwner,
    trust:crate::extensions::broker::worker_provenance::InstalledInvocationTrust,
    view:crate::extensions::broker::worker_provenance::InvocationTrustView,
    retired:bool,
}
// Actual signed data already verified; recheck at insertion under the exact
// legacy -> quarantine -> registry lock order. Only the same transaction
// retains its guard across durable postcheck/rollback; no external callback.
fn commit_signed_inactive(registry:&ExecutableRegistry,store:&Store,consent:QuarantinedInactiveConsent,
    worker:&mut AuthenticatedDeploymentCandidate,policy:Policy,#[cfg(test)] after_insert:impl FnOnce())
    ->EnrollmentResult<(Stamp,Arc<QuarantineStamp>)>{
    let QuarantinedInactiveConsent{stamp,offer,owner_signature_sha256,owner_signature}=consent;
    if owner_signature_sha256!=sha(&owner_signature)||owner_signature_sha256==[0;32]{return Err(EnrollmentDenied::OwnerConsentRequired);}
    let policy=verify_owner_enrollment(registry,&offer,worker,&owner_signature,Some(policy))?;
    let expected=stamp.challenge_digest().map_err(|_|EnrollmentDenied::SnapshotUnavailable)?;
    if offer.quarantine_digest!=Some(expected){return Err(EnrollmentDenied::Stale);}
    let stamp=Arc::new(stamp);
    let binding=EnrollmentBinding{catalog_sha256:offer.catalog_sha256,worker:offer.worker.clone(),
        catalog_signer_sha256:sha(&policy.catalog_key),owner_signer_sha256:sha(&policy.owner_key),
        consent_challenge_sha256:sha(&offer.challenge),quarantine:Some(Arc::clone(&stamp))};
    let mut held=None;let mut inserted=None;
    let result=store.with_current_quarantine(stamp.exact(),|package,current,bundle|{
        let snapshot=package.verified_current(bundle)?;
        let identity=snapshot.revalidate().map_err(|_|crate::extensions::invalid("Inactive snapshot unavailable."))?;
        if &current!=stamp.as_ref()||current.challenge_digest()?!=expected||identity!=offer.identity||
            registry.instance!=offer.registry||Instant::now()>=offer.expires{return Err(crate::extensions::invalid("Inactive consent stale."));}
        let mut state=registry.state.lock().map_err(|_|crate::extensions::invalid("Inactive registry unavailable."))?;
        if state.epoch!=offer.epoch||Instant::now()>=offer.expires||state.installed.len()>=MAX_INSTALLED||state.installed.contains_key(&identity.id){
            return Err(crate::extensions::invalid("Inactive install denied."));}
        let incarnation=Uuid::new_v4();state.invalidate();
        let exact=Stamp{registry:registry.instance,epoch:state.epoch,incarnation,identity,enrollment:Some(binding.clone())};
        state.installed.insert(exact.identity.id.clone(),Installed{incarnation,snapshot,enrollment:Some(binding.clone())});
        inserted=Some(exact.clone());held=Some(state);
        #[cfg(test)] after_insert(); // deterministic synthetic fault seam only
        Ok(exact)
    });
    if let Ok(exact)=result{
        // Retain registry guard through durable readback and expiry. No
        // provisional row is observable until this full transaction succeeds.
        if Instant::now()<offer.expires{return Ok((exact,stamp));}
    }
    if let Some(exact)=inserted{
        let state=held.as_mut().ok_or(EnrollmentDenied::State)?;
        if state.epoch!=exact.epoch||state.installed.get(&exact.identity.id).is_none_or(|r|r.incarnation!=exact.incarnation||r.enrollment!=exact.enrollment){return Err(EnrollmentDenied::State);}
        state.installed.remove(&exact.identity.id);state.invalidate();
    }
    Err(EnrollmentDenied::Stale)
}
fn durable_admission_current(registry:&ExecutableRegistry,store:&Store,stamp:&Stamp,quarantine:&QuarantineStamp)->EnrollmentResult<()>{
        let mut held=None;
        let result=store.with_current_quarantine(quarantine.exact(),|package,current,bundle|{
            let id=package.verified_current(bundle)?.revalidate().map_err(|_|crate::extensions::invalid("Inactive durable snapshot unavailable."))?;
            if &current!=quarantine||id!=stamp.identity{return Err(crate::extensions::invalid("Inactive durable identity changed."));}
            let guard=registry.state.lock().map_err(|_|crate::extensions::invalid("Inactive registry unavailable."))?;
            let row=registry.same(&guard,stamp).map_err(|_|crate::extensions::invalid("Inactive registry changed."))?;
            if row.enrollment.as_ref().and_then(|b|b.quarantine.as_deref())!=Some(quarantine){
                return Err(crate::extensions::invalid("Inactive durable binding changed."));
            }
            held=Some(guard);Ok(())
        }).map_err(|_|EnrollmentDenied::Stale);
        drop(held);result
    }

// Exact in-memory removal even after epoch rotation; never remove a
// replacement. Poison remains poison (no new admission); only cleanup of
// the matching owned row is permitted on the retained state.
fn retire_admission_exact(registry:&ExecutableRegistry,stamp:&Stamp){
    if registry.instance!=stamp.registry{return;}
    let mut state=registry.state.lock().unwrap_or_else(|p|p.into_inner());
    if state.installed.get(&stamp.identity.id).is_some_and(|r|r.incarnation==stamp.incarnation&&r.enrollment==stamp.enrollment){
        state.installed.remove(&stamp.identity.id);state.invalidate();
    }
}
impl<'a> AdmittedInactive<'a>{
    /// This method is native-only and consumes the already independently
    /// signed receipt. The real app-installed trust factory must be the
    /// protected platform route; fixture sessions cannot enter this branch.
    pub(super) fn admit(registry:&'a ExecutableRegistry,store:Store,consent:QuarantinedInactiveConsent,
        mut trust:crate::extensions::broker::worker_provenance::InstalledInvocationTrust,
        expected:&crate::extensions::broker::worker_provenance::InvocationTrustView,
        owner:crate::extensions::broker::harness_selection::host_context::live_target::QuarantineOwner,
        window:&tauri::WebviewWindow)->EnrollmentResult<Self>{
        owner.recheck(window).map_err(|_|EnrollmentDenied::Stale)?;
        trust.require_platform_provisioning().map_err(|_|EnrollmentDenied::TrustUnavailable)?;
        let(view,worker)=trust.recheck().map_err(|_|EnrollmentDenied::TrustUnavailable)?;
        if &view!=expected{return Err(EnrollmentDenied::Stale);}
        owner.recheck(window).map_err(|_|EnrollmentDenied::Stale)?;
        let policy=invocation_policy(&view);
        #[cfg(not(test))]
        let committed=owner.with_commit(||Ok(commit_signed_inactive(registry,&store,consent,worker,policy))).map_err(|_|EnrollmentDenied::Stale)?;
        #[cfg(test)]
        let committed=owner.with_commit(||Ok(commit_signed_inactive(registry,&store,consent,worker,policy,||{}))).map_err(|_|EnrollmentDenied::Stale)?;
        let(stamp,quarantine)=committed?;
        let mut admission=Self{registry,store,stamp,quarantine,owner,trust,view,retired:false};
        // Full protected current check outside durable locks; if it fails,
        // exact admission is retired and cannot be reused on a later call.
        admission.recheck_inactive(window)?;Ok(admission)
    }
    fn durable_current(&self)->EnrollmentResult<()>{
        if self.retired{return Err(EnrollmentDenied::Stale);}
        durable_admission_current(self.registry,&self.store,&self.stamp,&self.quarantine)
    }
    fn retire(&mut self){self.retired=true;retire_admission_exact(self.registry,&self.stamp);}
    pub(super) fn recheck_inactive(&mut self,window:&tauri::WebviewWindow)->EnrollmentResult<()>{
        let result=(||{
            self.owner.recheck(window).map_err(|_|EnrollmentDenied::Stale)?;
            self.durable_current()?;
            self.trust.require_platform_provisioning().map_err(|_|EnrollmentDenied::TrustUnavailable)?;
            let(view,worker)=self.trust.recheck().map_err(|_|EnrollmentDenied::TrustUnavailable)?;
            if view!=self.view{return Err(EnrollmentDenied::Stale);}
            let binding=self.stamp.enrollment.as_ref().ok_or(EnrollmentDenied::Stale)?;
            if worker.rechecked_release_identity().map_err(|_|EnrollmentDenied::WorkerUnavailable)?!=binding.worker{return Err(EnrollmentDenied::WorkerUnavailable);}
            self.durable_current()?;
            self.owner.recheck(window).map_err(|_|EnrollmentDenied::Stale)
        })();
        if result.is_err(){self.retire();}result
    }
    pub(super) fn is_for(&self,registry:&ExecutableRegistry)->bool{std::ptr::eq(self.registry,registry)}
    pub(super) fn identity(&self)->&InstalledComponentIdentity{&self.stamp.identity}
    // Only fixed native broker actions use this private protected join. A
    // durable/stale/owner failure retires the exact registration; no raw
    // trust borrow is exported to the broker or callers.
    fn with_current_trust<T>(&mut self,window:&tauri::WebviewWindow,
        action:impl FnOnce(&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust,&crate::extensions::broker::worker_provenance::InvocationTrustView)->ExecutionResult<T>)
        ->ExecutionResult<T>{
        self.recheck_inactive(window).map_err(inactive_execution_error)?;
        let result=action(&mut self.trust,&self.view);
        match result{Ok(value)=>{self.recheck_inactive(window).map_err(inactive_execution_error)?;Ok(value)},Err(e)=>{self.retire();Err(e)}}
    }
    pub(super) fn offer_head(&mut self,window:&tauri::WebviewWindow,scope:VerifiedContext,input:&[u8],lifetime:Duration)
        ->ExecutionResult<(ExecutionOffer,crate::extensions::broker::worker_provenance::InvocationTrustView)>{
        let registry=self.registry;let identity=self.stamp.identity.clone();
        self.with_current_trust(window,|trust,expected|{
            let(offer,view)=offer_trusted(registry,&identity,scope,input,lifetime,trust)?;
            if &view!=expected{return Err(ExecutionConsentDenied::Stale);}Ok((offer,view))
        })
    }
    pub(super) fn approve_head(&mut self,window:&tauri::WebviewWindow,offer:ExecutionOffer,current:&VerifiedContext,input:&[u8],
        expected:&crate::extensions::broker::worker_provenance::InvocationTrustView,signature:&[u8])->ExecutionResult<AuthorizedExecutionIntent>{
        let registry=self.registry;
        self.with_current_trust(window,|trust,view|{if view!=expected{return Err(ExecutionConsentDenied::Stale);}
            approve_trusted(registry,offer,current,input,trust,view,signature)})
    }
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    pub(super) fn prepare_head_frame(&mut self,window:&tauri::WebviewWindow,authorized:AuthorizedExecutionIntent,current:&VerifiedContext,input:&[u8],
        expected:&crate::extensions::broker::worker_provenance::InvocationTrustView)->ExecutionResult<HeadPrelaunch>{
        let registry=self.registry;
        self.with_current_trust(window,|trust,view|{if view!=expected{return Err(ExecutionConsentDenied::Stale);}
            prepare_trusted_head(registry,authorized,current,input,trust,view)})
    }
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    pub(super) fn stage_head_image(&mut self,window:&tauri::WebviewWindow,expected:&crate::extensions::broker::worker_provenance::InvocationTrustView)
        ->ExecutionResult<crate::extensions::broker::worker_provenance::TrustBoundStagedImage>{
        self.with_current_trust(window,|trust,view|{if view!=expected{return Err(ExecutionConsentDenied::Stale);}
            trust.stage_current(view).map_err(stage_execution_error)})
    }
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    pub(super) fn recheck_head_stage(&mut self,window:&tauri::WebviewWindow,expected:&crate::extensions::broker::worker_provenance::InvocationTrustView,
        image:&mut crate::extensions::broker::worker_provenance::TrustBoundStagedImage,prepared:&HeadPrelaunch,current:&VerifiedContext,input:&[u8])->ExecutionResult<()>{
        let registry=self.registry;
        self.with_current_trust(window,|trust,view|{if view!=expected{return Err(ExecutionConsentDenied::Stale);}
            trust.recheck_staged(view,image).map_err(stage_execution_error)?;
            recheck_trusted_head(registry,prepared,current,input,trust,view)})
    }
    #[cfg(not(all(target_os="linux",target_arch="x86_64")))]
    pub(super) fn deny_head_preflight(&mut self,window:&tauri::WebviewWindow,authorized:AuthorizedExecutionIntent,current:&VerifiedContext,input:&[u8],
        expected:&crate::extensions::broker::worker_provenance::InvocationTrustView)->ExecutionConsentDenied{
        let registry=self.registry;
        match self.with_current_trust(window,|trust,view|if view!=expected{Err(ExecutionConsentDenied::Stale)}else{Err::<(),_>(preflight_trusted(registry,authorized,current,input,trust,view))}){
            Err(e)=>e,Ok(())=>ExecutionConsentDenied::State
        }
    }

}
impl Drop for AdmittedInactive<'_>{fn drop(&mut self){self.retire();}}
fn inactive_execution_error(e:EnrollmentDenied)->ExecutionConsentDenied{match e{
    EnrollmentDenied::TrustUnavailable=>ExecutionConsentDenied::TrustUnavailable,
    EnrollmentDenied::WorkerUnavailable=>ExecutionConsentDenied::WorkerUnavailable,
    EnrollmentDenied::OwnerConsentRequired=>ExecutionConsentDenied::OwnerConsentRequired,
    EnrollmentDenied::Stale=>ExecutionConsentDenied::Stale,
    EnrollmentDenied::InvalidCatalog|EnrollmentDenied::SnapshotUnavailable=>ExecutionConsentDenied::NotEnrolled,
    EnrollmentDenied::State=>ExecutionConsentDenied::State,
}}
#[cfg(all(target_os="linux",target_arch="x86_64"))]
fn stage_execution_error(e:crate::extensions::broker::worker_provenance::ProvenanceError)->ExecutionConsentDenied{
    use crate::extensions::broker::worker_provenance::ProvenanceError::*;
    match e{SealedImageUnavailable|StaticImageProfileUnavailable|PrivateTransportUnavailable=>ExecutionConsentDenied::EnforcedWorkerUnavailable,
        _=>ExecutionConsentDenied::TrustUnavailable}
}

// A separately signed, affine operation intent. Unlike enrollment this
// authorizes one exact zero-import transform input and target, not installation.
// No production owner issuer or native launcher exists; this receipt can
// prepare only the separate private nonlaunchable HEAD frame/stage, never
// executable Consent, PrivateLaunch or TerminalCleanup.
const EXECUTION_DOMAIN:&[u8]=b"GitEverything Owner Execution Consent V1\0";
const EXECUTION_PURPOSE:&str="one-zero-import-transform";

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(in crate::extensions::broker) enum ExecutionConsentDenied{
    TrustUnavailable, UnsupportedPlatform, InvalidInput, NotEnrolled,
    WorkerUnavailable, OwnerConsentRequired, Stale, State,
    EnforcedWorkerUnavailable,
}
type ExecutionResult<T>=std::result::Result<T,ExecutionConsentDenied>;

#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct ExecutionTarget<'a>{
    repository:&'a str,worktree:Option<&'a str>,mr:Option<&'a str>,
    base:&'a str,head:&'a str,generation:u64,
}
impl<'a> From<&'a VerifiedContext> for ExecutionTarget<'a>{
    fn from(scope:&'a VerifiedContext)->Self{
        Self{repository:scope.repository(),worktree:scope.worktree(),mr:scope.mr(),
            base:scope.base(),head:scope.head(),generation:scope.generation()}
    }
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct ExecutionChallenge<'a>{
    schema_version:u32,purpose:&'static str,nonce:String,registry:String,epoch:String,
    incarnation:String,catalog_sha256:String,enrollment_consent_sha256:String,
    plugin:PluginIdentity,worker:WorkerIdentity,target:ExecutionTarget<'a>,
    input_sha256:String,input_bytes:usize,lease_millis:u64,
}
/// Opaque offer for a future native owner UI, no Deserialize or clone.
/// Exactly scoped to the same registry, enrollment and held Worker candidate.
pub(in crate::extensions::broker) struct ExecutionOffer{
    stamp:Stamp,scope:VerifiedContext,input_digest:[u8;32],input_len:usize,
    worker:WorkerReleaseIdentity,policy:Policy,expires:Instant,challenge:Box<[u8]>,
}
impl ExecutionOffer{
    pub(in crate::extensions::broker) fn challenge_bytes(&self)->&[u8]{&self.challenge}
}
/// Affine consent proof; intentionally no production launcher conversion.
/// A valid signature is not OS containment, process ownership or publication.
pub(in crate::extensions::broker) struct AuthorizedExecutionIntent{
    offer:ExecutionOffer,
}

/// Verify exact inactive enrollment and live held candidate, not a caller
/// asserted Worker digest or plugin-supplied path. Enrolled owner/catalog
/// keys must still match current host policy (including revocation/change).
fn execution_binding(registry:&ExecutableRegistry,stamp:&Stamp,policy:&Policy,
    worker:&WorkerReleaseIdentity)->ExecutionResult<()>{
    let binding=stamp.enrollment.as_ref().ok_or(ExecutionConsentDenied::NotEnrolled)?;
    if binding.catalog_signer_sha256!=sha(&policy.catalog_key)||
        binding.owner_signer_sha256!=sha(&policy.owner_key)||
        worker.signer_sha256!=policy.worker_signer_sha256{
        return Err(ExecutionConsentDenied::TrustUnavailable);
    }
    if &binding.worker!=worker{return Err(ExecutionConsentDenied::WorkerUnavailable);}
    registry.with_current(stamp,|_|Ok(())).map_err(|_|ExecutionConsentDenied::Stale)
}

fn execution_offer_with_policy(registry:&ExecutableRegistry,identity:&InstalledComponentIdentity,
    scope:VerifiedContext,input:&[u8],lifetime:Duration,worker:&mut AuthenticatedDeploymentCandidate,
    policy:Option<Policy>)->ExecutionResult<ExecutionOffer>{
    let policy=policy.filter(Policy::valid).ok_or(ExecutionConsentDenied::TrustUnavailable)?;
    if !cfg!(all(target_os="linux",target_arch="x86_64")){return Err(ExecutionConsentDenied::UnsupportedPlatform);}
    if input.len()>MAX_CONTEXT_BYTES||lifetime.is_zero()||lifetime>MAX_LIFETIME||
        !lifetime.subsec_nanos().is_multiple_of(1_000_000){return Err(ExecutionConsentDenied::InvalidInput);}
    let stamp=registry.observe(identity).map_err(|_|ExecutionConsentDenied::NotEnrolled)?;
    let worker=worker.rechecked_release_identity().map_err(|_|ExecutionConsentDenied::WorkerUnavailable)?;
    execution_binding(registry,&stamp,&policy,&worker)?;
    let binding=stamp.enrollment.as_ref().ok_or(ExecutionConsentDenied::NotEnrolled)?;
    let expires=Instant::now().checked_add(lifetime).ok_or(ExecutionConsentDenied::State)?;
    let input_digest=sha(input);
    let challenge=serde_json::to_vec(&ExecutionChallenge{schema_version:1,purpose:EXECUTION_PURPOSE,
        nonce:Uuid::new_v4().to_string(),registry:stamp.registry.to_string(),epoch:stamp.epoch.to_string(),
        incarnation:stamp.incarnation.to_string(),catalog_sha256:hex(&binding.catalog_sha256),
        enrollment_consent_sha256:hex(&binding.consent_challenge_sha256),plugin:PluginIdentity::from(&stamp.identity),
        worker:WorkerIdentity::from(&worker),target:ExecutionTarget::from(&scope),input_sha256:hex(&input_digest),
        input_bytes:input.len(),lease_millis:lifetime.as_millis() as u64}).map_err(|_|ExecutionConsentDenied::State)?;
    if challenge.len()>MAX_RECORD{return Err(ExecutionConsentDenied::State);}
    Ok(ExecutionOffer{stamp,scope,input_digest,input_len:input.len(),worker,policy,expires,challenge:challenge.into_boxed_slice()})
}
/// Native only. It must receive a host-observed current target and bounded
/// exact input. This call is denied until a genuine host trust issuer exists.
pub(in crate::extensions::broker) fn request_execution_consent(registry:&ExecutableRegistry,
    identity:&InstalledComponentIdentity,scope:VerifiedContext,input:&[u8],lifetime:Duration,
    worker:&mut AuthenticatedDeploymentCandidate)->ExecutionResult<ExecutionOffer>{
    execution_offer_with_policy(registry,identity,scope,input,lifetime,worker,host_policy())
}
fn recheck_execution(registry:&ExecutableRegistry,offer:&ExecutionOffer,current:&VerifiedContext,
    input:&[u8],worker:&mut AuthenticatedDeploymentCandidate,policy:Option<Policy>)->ExecutionResult<()>{
    let policy=policy.filter(Policy::valid).ok_or(ExecutionConsentDenied::TrustUnavailable)?;
    if policy!=offer.policy{return Err(ExecutionConsentDenied::TrustUnavailable);}
    if Instant::now()>=offer.expires||current!=&offer.scope{
        return Err(ExecutionConsentDenied::Stale);
    }
    if input.len()!=offer.input_len||sha(input)!=offer.input_digest{return Err(ExecutionConsentDenied::InvalidInput);}
    let wi=worker.rechecked_release_identity().map_err(|_|ExecutionConsentDenied::WorkerUnavailable)?;
    if wi!=offer.worker{return Err(ExecutionConsentDenied::WorkerUnavailable);}
    execution_binding(registry,&offer.stamp,&policy,&wi)?;
    // A slow held-file hash must not extend the monotonic decision lease.
    if Instant::now()>=offer.expires{return Err(ExecutionConsentDenied::Stale);}
    Ok(())
}
fn approve_execution_with_policy(registry:&ExecutableRegistry,offer:ExecutionOffer,current:&VerifiedContext,
    input:&[u8],worker:&mut AuthenticatedDeploymentCandidate,signature:&[u8],
    policy:Option<Policy>)->ExecutionResult<AuthorizedExecutionIntent>{
    recheck_execution(registry,&offer,current,input,worker,policy)?;
    if !valid_signature(&offer.policy.owner_key,EXECUTION_DOMAIN,&offer.challenge,signature){
        return Err(ExecutionConsentDenied::OwnerConsentRequired);
    }
    if Instant::now()>=offer.expires{return Err(ExecutionConsentDenied::Stale);}
    Ok(AuthorizedExecutionIntent{offer})
}
pub(in crate::extensions::broker) fn approve_execution_consent(registry:&ExecutableRegistry,
    offer:ExecutionOffer,current:&VerifiedContext,input:&[u8],worker:&mut AuthenticatedDeploymentCandidate,
    signature:&[u8])->ExecutionResult<AuthorizedExecutionIntent>{
    approve_execution_with_policy(registry,offer,current,input,worker,signature,host_policy())
}
/// Final exact recheck before any future trusted launcher handoff. This
/// deliberately consumes the intent and returns a denial, never a grant,
/// frame, fd, arbitrary command or proof of installed OS confinement.
fn execution_preflight_with_policy(registry:&ExecutableRegistry,authorized:AuthorizedExecutionIntent,
    current:&VerifiedContext,input:&[u8],worker:&mut AuthenticatedDeploymentCandidate,
    policy:Option<Policy>)->ExecutionConsentDenied{
    match recheck_execution(registry,&authorized.offer,current,input,worker,policy){
        Err(denied)=>denied,
        Ok(())=>ExecutionConsentDenied::EnforcedWorkerUnavailable,
    }
}
pub(in crate::extensions::broker) fn execution_preflight(registry:&ExecutableRegistry,
    authorized:AuthorizedExecutionIntent,current:&VerifiedContext,input:&[u8],
    worker:&mut AuthenticatedDeploymentCandidate)->ExecutionConsentDenied{
    execution_preflight_with_policy(registry,authorized,current,input,worker,host_policy())
}

// Real release and owner lease view, not a caller supplied Policy or
// a diagnostic boolean. The private fields of the trust session are opaque.
fn invocation_policy(view:&crate::extensions::broker::worker_provenance::InvocationTrustView)->Policy{
    let (catalog_key,owner_key,worker_signer_sha256)=view.role_keys();
    Policy{catalog_key,owner_key,worker_signer_sha256}
}
fn offer_trusted(registry:&ExecutableRegistry,identity:&InstalledComponentIdentity,
    scope:VerifiedContext,input:&[u8],lifetime:Duration,
    trust:&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust)
    ->ExecutionResult<(ExecutionOffer,crate::extensions::broker::worker_provenance::InvocationTrustView)>{
    let (view,worker)=trust.recheck().map_err(|_|ExecutionConsentDenied::TrustUnavailable)?;
    let offer=execution_offer_with_policy(registry,identity,scope,input,lifetime,worker,Some(invocation_policy(&view)))?;
    Ok((offer,view))
}
fn approve_trusted(registry:&ExecutableRegistry,offer:ExecutionOffer,current:&VerifiedContext,
    input:&[u8],trust:&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust,
    expected:&crate::extensions::broker::worker_provenance::InvocationTrustView,signature:&[u8])
    ->ExecutionResult<AuthorizedExecutionIntent>{
    let (view,worker)=trust.recheck().map_err(|_|ExecutionConsentDenied::TrustUnavailable)?;
    if &view!=expected{return Err(ExecutionConsentDenied::Stale)}
    approve_execution_with_policy(registry,offer,current,input,worker,signature,Some(invocation_policy(&view)))
}
fn preflight_trusted(registry:&ExecutableRegistry,authorized:AuthorizedExecutionIntent,
    current:&VerifiedContext,input:&[u8],trust:&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust,
    expected:&crate::extensions::broker::worker_provenance::InvocationTrustView)->ExecutionConsentDenied{
    let (view,worker)=match trust.recheck(){Ok(v)=>v,Err(_)=>return ExecutionConsentDenied::TrustUnavailable};
    if &view!=expected{return ExecutionConsentDenied::Stale}
    execution_preflight_with_policy(registry,authorized,current,input,worker,Some(invocation_policy(&view)))
}

/// Verified signed HEAD request only. This owns the actual consumed owner
/// approval and an exact bounded frame, but no registry active operation,
/// slot permission, transport, dispatch method or production grant.
#[cfg(all(target_os="linux",target_arch="x86_64"))]
pub(super) struct HeadPrelaunch{
    authorized:AuthorizedExecutionIntent,wire:WireIdentity,frame:Box<[u8]>,
}
#[cfg(all(target_os="linux",target_arch="x86_64"))]
impl HeadPrelaunch{
    fn head_input(current:&VerifiedContext,input:&[u8])->ExecutionResult<()>{
        if input!=format!("ge-worker-head-v1\n{}\n",current.head()).as_bytes(){return Err(ExecutionConsentDenied::InvalidInput);}Ok(())
    }
    fn make_frame(registry:&ExecutableRegistry,offer:&ExecutionOffer,input:&[u8],wire:WireIdentity)->ExecutionResult<Vec<u8>>{
        registry.with_current(&offer.stamp,|row|request_frame(wire,row.snapshot.component(),input))
            .map_err(|e|if e==Error::Stale{ExecutionConsentDenied::Stale}else{ExecutionConsentDenied::InvalidInput})
    }
    fn build(registry:&ExecutableRegistry,authorized:AuthorizedExecutionIntent,current:&VerifiedContext,input:&[u8],
        worker:&mut AuthenticatedDeploymentCandidate,policy:Policy)->ExecutionResult<Self>{
        Self::head_input(current,input)?;
        recheck_execution(registry,&authorized.offer,current,input,worker,Some(policy))?;
        let offer=&authorized.offer;
        let wire=WireIdentity{run:*Uuid::new_v4().as_bytes(),generation:*offer.stamp.epoch.as_bytes(),
            component:offer.stamp.identity.component_digest,input:offer.input_digest};
        let frame=Self::make_frame(registry,offer,input,wire)?;
        if Instant::now()>=offer.expires{return Err(ExecutionConsentDenied::Stale);}
        Ok(Self{authorized,wire,frame:frame.into_boxed_slice()})
    }
    fn recheck(&self,registry:&ExecutableRegistry,current:&VerifiedContext,input:&[u8],
        worker:&mut AuthenticatedDeploymentCandidate,policy:Policy)->ExecutionResult<()>{
        Self::head_input(current,input)?;
        recheck_execution(registry,&self.authorized.offer,current,input,worker,Some(policy))?;
        if Self::make_frame(registry,&self.authorized.offer,input,self.wire)?.as_slice()!=self.frame.as_ref(){return Err(ExecutionConsentDenied::Stale);}
        if Instant::now()>=self.authorized.offer.expires{return Err(ExecutionConsentDenied::Stale);}Ok(())
    }
}
#[cfg(all(target_os="linux",target_arch="x86_64"))]
fn prepare_trusted_head(registry:&ExecutableRegistry,authorized:AuthorizedExecutionIntent,current:&VerifiedContext,
    input:&[u8],trust:&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust,
    expected:&crate::extensions::broker::worker_provenance::InvocationTrustView)->ExecutionResult<HeadPrelaunch>{
    let(view,worker)=trust.recheck().map_err(|_|ExecutionConsentDenied::TrustUnavailable)?;
    if &view!=expected{return Err(ExecutionConsentDenied::Stale);}
    HeadPrelaunch::build(registry,authorized,current,input,worker,invocation_policy(&view))
}
#[cfg(all(target_os="linux",target_arch="x86_64"))]
fn recheck_trusted_head(registry:&ExecutableRegistry,prepared:&HeadPrelaunch,current:&VerifiedContext,
    input:&[u8],trust:&mut crate::extensions::broker::worker_provenance::InstalledInvocationTrust,
    expected:&crate::extensions::broker::worker_provenance::InvocationTrustView)->ExecutionResult<()>{
    let(view,worker)=trust.recheck().map_err(|_|ExecutionConsentDenied::TrustUnavailable)?;
    if &view!=expected{return Err(ExecutionConsentDenied::Stale);}
    prepared.recheck(registry,current,input,worker,invocation_policy(&view))
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::broker::{component_snapshot::verified_executable_fixture,
        worker_provenance::enrollment_worker_fixture};
    use ring::signature::{Ed25519KeyPair,KeyPair};
    pub(super) fn signer(seed:u8)->Ed25519KeyPair{Ed25519KeyPair::from_seed_unchecked(&[seed;32]).unwrap()}
    fn key(s:&Ed25519KeyPair)->[u8;32]{s.public_key().as_ref().try_into().unwrap()}
    pub(super) fn signed(s:&Ed25519KeyPair,domain:&[u8],raw:&[u8])->Vec<u8>{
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
    fn quarantined_material(version:&str)->crate::extensions::broker::component_snapshot::quarantine::DisabledPackage{
        use crate::extensions::acquisition::executable::{Kind,Material};
        let bytes=COMPONENT_MAGIC.to_vec();
        let manifest=serde_json::json!({"schemaVersion":2,"id":"fixture.transform","publisher":"fixture","version":version,
            "pluginApiVersion":"1.0.0","runtime":{"kind":"wasm-component","abi":crate::extensions::worker_readiness::WORKER_ABI,
            "world":"giteverything:plugin-transform/isolated-transform@1.0.0","entry":"component.wasm","componentBytes":bytes.len(),
            "componentSha256":hex(&sha(&bytes)),"imports":[],"exports":["abi-version","run"]},"permissions":[],"activationEvents":[]});
        crate::extensions::broker::component_snapshot::quarantine::DisabledPackage::from_material(Material{kind:Kind::Npm,origin:[4;32],locator:[5;32],resolved:[6;32],version:Some(version.into()),
            files:[("manifest.json".into(),serde_json::to_vec(&manifest).unwrap()),("component.wasm".into(),bytes)].into_iter().collect()},"3.28.1").unwrap()
    }
    pub(super) fn quarantined_store()->(tempfile::TempDir,Store,QuarantinedIdentity){
        let dir=tempfile::tempdir().unwrap();let path=std::fs::canonicalize(dir.path()).unwrap();
        let store=Store::new(path,env!("CARGO_PKG_VERSION").into(),"3.28.1".into());store.set_dev_mode(true).unwrap();
        let exact=store.quarantine_install(quarantined_material("1.2.3"),None).unwrap().pop().unwrap();
        (dir,store,exact)
    }
    pub(super) fn quarantined_offer(r:&ExecutableRegistry,store:&Store,exact:&QuarantinedIdentity,w:&mut AuthenticatedDeploymentCandidate)->QuarantinedEnrollmentOffer{
        let wi=w.rechecked_release_identity().unwrap();
        let id=store.with_current_quarantine(exact,|p,_,b|p.verified_current(b)?.revalidate().map_err(|_|crate::extensions::invalid("fixture snapshot"))).unwrap();
        let raw=serde_json::to_vec(&CatalogRecord{schema_version:1,purpose:PURPOSE.into(),plugin:PluginIdentity::from(&id),worker:WorkerIdentity::from(&wi)}).unwrap();
        quarantine_offer_with_policy(r,store,exact,w,&raw,&signed(&signer(11),CATALOG_DOMAIN,&raw),Some(policy(&wi))).unwrap()
    }
    fn signed_inactive_receipt(r:&ExecutableRegistry,store:&Store,exact:&QuarantinedIdentity,w:&mut AuthenticatedDeploymentCandidate)->(QuarantinedInactiveConsent,Policy){
        let prepared=quarantined_offer(r,store,exact,w);let policy=prepared.offer.policy.clone();
        let signature=signed(&signer(12),CONSENT_DOMAIN,prepared.challenge_bytes());
        (quarantine_approve_with_policy(r,store,prepared,w,&signature,Some(policy.clone())).unwrap(),policy)
    }
    #[test]
    fn quarantined_native_review_exact_text_and_read_only_continuity(){
        let(_dir,store,exact)=quarantined_store();let r=ExecutableRegistry::new();let(_t,_path,mut w)=enrollment_worker_fixture();
        let offer=quarantined_offer(&r,&store,&exact,&mut w);let policy=offer.offer.policy.clone();
        let text=offer.native_review_text();
        assert!(text.contains("INACTIVE")&&text.contains(&exact.identity.id)&&text.contains(&exact.identity.package_sha256)&&
            text.contains(&exact.identity.source_lock_sha256)&&text.contains(&hex(&sha(offer.challenge_bytes()))));
        assert!(text.contains("independent owner signature")&&text.contains("no execution"));
        assert!(recheck_quarantined_offer_with_policy(&r,&store,&offer,&mut w,Some(policy.clone())).is_ok());
        assert_eq!(store.quarantine_list().unwrap(),vec![exact.clone()]);empty(&r);
        assert_eq!(recheck_quarantined_offer_with_policy(&ExecutableRegistry::new(),&store,&offer,&mut w,Some(policy.clone())),Err(EnrollmentDenied::Stale));
        assert_eq!(recheck_quarantined_offer_with_policy(&r,&store,&offer,&mut w,None),Err(EnrollmentDenied::TrustUnavailable));
        let(_other,_other_path,mut other)=enrollment_worker_fixture();
        assert_eq!(recheck_quarantined_offer_with_policy(&r,&store,&offer,&mut other,Some(policy)),Err(EnrollmentDenied::WorkerUnavailable));
        empty(&r);assert_eq!(store.quarantine_list().unwrap(),vec![exact]);
    }
    #[test]
    fn quarantined_native_review_rejects_stale_row_epoch_and_deadline_without_mutation(){
        let r=ExecutableRegistry::new();let(_t,_path,mut w)=enrollment_worker_fixture();
        for case in 0..4{
            let(_dir,store,exact)=quarantined_store();let mut offer=quarantined_offer(&r,&store,&exact,&mut w);let policy=offer.offer.policy.clone();
            match case{
                0=>{store.quarantine_revoke(&exact).unwrap();},
                1=>{store.quarantine_install(quarantined_material("2.0.0"),Some(&exact)).unwrap();},
                2=>{offer.offer.expires=Instant::now()-Duration::from_millis(1);},
                3=>{r.state.lock().unwrap().invalidate();},_=>unreachable!()
            }
            let before=store.quarantine_list().unwrap();
            assert_eq!(recheck_quarantined_offer_with_policy(&r,&store,&offer,&mut w,Some(policy)),Err(EnrollmentDenied::Stale));
            assert_eq!(store.quarantine_list().unwrap(),before);empty(&r);
        }
    }
    #[test]
    fn quarantined_signed_admission_durable_bound_inactive_duplicate_and_exact_retirement(){
        let r=ExecutableRegistry::new();let(_dir,store,exact)=quarantined_store();let(_t,_path,mut w)=enrollment_worker_fixture();
        let(a,p)=signed_inactive_receipt(&r,&store,&exact,&mut w);
        let(stamp,guard)=commit_signed_inactive(&r,&store,a,&mut w,p,||{}).unwrap();
        assert_eq!(stamp.enrollment.as_ref().unwrap().quarantine.as_deref(),Some(guard.as_ref()));
        assert!(durable_admission_current(&r,&store,&stamp,&guard).is_ok());assert!(!exact.identity.enabled);
        assert_eq!(store.quarantine_list().unwrap(),vec![exact.clone()]);assert!(r.state.lock().unwrap().active.is_empty());
        let(duplicate,p)=signed_inactive_receipt(&r,&store,&exact,&mut w);
        assert!(commit_signed_inactive(&r,&store,duplicate,&mut w,p,||{}).is_err());
        assert!(durable_admission_current(&r,&store,&stamp,&guard).is_ok());
        retire_admission_exact(&r,&stamp);empty(&r);
        let(a,p)=signed_inactive_receipt(&r,&store,&exact,&mut w);let(next,next_guard)=commit_signed_inactive(&r,&store,a,&mut w,p,||{}).unwrap();
        retire_admission_exact(&r,&stamp);assert!(durable_admission_current(&r,&store,&next,&next_guard).is_ok());
        store.quarantine_revoke(&exact).unwrap();assert!(durable_admission_current(&r,&store,&next,&next_guard).is_err());
        retire_admission_exact(&r,&next);empty(&r);
    }
    #[test]
    fn quarantined_signed_admission_refuses_changed_durable_row_before_insertion(){
        for change in 0..3{
            let r=ExecutableRegistry::new();let(_dir,store,exact)=quarantined_store();let(_t,_path,mut w)=enrollment_worker_fixture();
            let(a,p)=signed_inactive_receipt(&r,&store,&exact,&mut w);
            match change{0=>{store.quarantine_revoke(&exact).unwrap();},1=>{store.quarantine_install(quarantined_material("2.0.0"),Some(&exact)).unwrap();},2=>{store.set_dev_mode(false).unwrap();},_=>unreachable!()}
            assert_eq!(commit_signed_inactive(&r,&store,a,&mut w,p,||panic!("stale admission cannot insert")).err(),Some(EnrollmentDenied::Stale));empty(&r);
        }
    }
    #[test]
    fn quarantined_signed_admission_refuses_stale_signature_and_failed_postcheck(){
        let r=ExecutableRegistry::new();let(dir,store,exact)=quarantined_store();let(_t,_path,mut w)=enrollment_worker_fixture();
        let(mut a,p)=signed_inactive_receipt(&r,&store,&exact,&mut w);a.owner_signature[0]^=1;
        assert_eq!(commit_signed_inactive(&r,&store,a,&mut w,p,||{}).err(),Some(EnrollmentDenied::OwnerConsentRequired));empty(&r);
        let(a,p)=signed_inactive_receipt(&r,&store,&exact,&mut w);let id=a.offer.identity.clone();
        let raw=dir.path().join("executable-plugins-quarantine-v1").join("registry.json");
        std::thread::scope(|scope|{
            let(attempt_tx,attempt_rx)=std::sync::mpsc::sync_channel(0);let(blocked_tx,blocked_rx)=std::sync::mpsc::sync_channel(0);
            let registry=&r;let identity=&id;
            let observer=scope.spawn(move||{attempt_rx.recv().unwrap();assert!(matches!(registry.state.try_lock(),Err(std::sync::TryLockError::WouldBlock)));blocked_tx.send(()).unwrap();assert_eq!(registry.observe(identity).err(),Some(Error::Denied));});
            let failed=commit_signed_inactive(&r,&store,a,&mut w,p,||{std::fs::write(&raw,b"invalid test-only registry bytes").unwrap();attempt_tx.send(()).unwrap();blocked_rx.recv().unwrap();});
            assert_eq!(failed.err(),Some(EnrollmentDenied::Stale));observer.join().unwrap();
        });empty(&r);assert!(store.quarantine_list().is_err());
    }
    #[test]
    fn quarantined_inactive_consent_binds_durable_raw_bytes_and_never_installs_or_grants(){
        let (_dir,store,exact)=quarantined_store();let r=ExecutableRegistry::new();let(_t,_path,mut w)=enrollment_worker_fixture();
        let prepared=quarantined_offer(&r,&store,&exact,&mut w);
        let challenge:serde_json::Value=serde_json::from_slice(prepared.challenge_bytes()).unwrap();
        assert_eq!(challenge["quarantineStampSha256"],hex(&prepared.stamp.challenge_digest().unwrap()));
        assert_eq!(challenge["plugin"]["packageSha256"],exact.identity.package_sha256);
        assert_eq!(challenge["plugin"]["sourceLockSha256"],exact.identity.source_lock_sha256);
        let signature=signed(&signer(12),CONSENT_DOMAIN,prepared.challenge_bytes());let p=prepared.offer.policy.clone();
        let receipt=quarantine_approve_with_policy(&r,&store,prepared,&mut w,&signature,Some(p)).unwrap();
        assert_eq!(receipt.stamp.exact(),&exact);assert_eq!(receipt.owner_signature_sha256,sha(&signature));
        assert_eq!(receipt.offer.identity.id,exact.identity.id);empty(&r);
        assert_eq!(store.quarantine_list().unwrap(),vec![exact.clone()]);assert!(!exact.identity.enabled);
        let old=quarantined_offer(&r,&store,&exact,&mut w);let p=old.offer.policy.clone();let sig=signed(&signer(12),CONSENT_DOMAIN,old.challenge_bytes());
        assert_eq!(approve_with_policy(&r,old.offer,&mut w,&sig,Some(p)),Err(EnrollmentDenied::Stale));empty(&r);
    }
    #[test]
    fn quarantined_inactive_consent_rechecks_upgrade_revoke_expiry_and_dev_mode(){
        let r=ExecutableRegistry::new();let(_t,_path,mut w)=enrollment_worker_fixture();
        for case in 0..4{
            let (_dir,store,exact)=quarantined_store();
            let mut prepared=quarantined_offer(&r,&store,&exact,&mut w);
            let p=prepared.offer.policy.clone();let signature=signed(&signer(12),CONSENT_DOMAIN,prepared.challenge_bytes());
            match case{
                0=>{store.quarantine_install(quarantined_material("2.0.0"),Some(&exact)).unwrap();},
                1=>{store.quarantine_revoke(&exact).unwrap();},
                2=>{prepared.offer.expires=Instant::now()-Duration::from_millis(1);},
                3=>{store.set_dev_mode(false).unwrap();},
                _=>unreachable!()
            }
            assert_eq!(quarantine_approve_with_policy(&r,&store,prepared,&mut w,&signature,Some(p)).err(),Some(EnrollmentDenied::Stale));
            empty(&r);
        }
    }
    #[test]
    fn quarantined_current_bundle_and_foreign_profile_copy_cannot_reuse_consent(){
        let (dir,store,exact)=quarantined_store();let r=ExecutableRegistry::new();let(_t,_path,mut w)=enrollment_worker_fixture();
        let prepared=quarantined_offer(&r,&store,&exact,&mut w);let p=prepared.offer.policy.clone();
        let signature=signed(&signer(12),CONSENT_DOMAIN,prepared.challenge_bytes());
        let foreign_dir=tempfile::tempdir().unwrap();let foreign_root=std::fs::canonicalize(foreign_dir.path()).unwrap();
        let foreign=Store::new(foreign_root.clone(),env!("CARGO_PKG_VERSION").into(),"3.28.1".into());foreign.set_dev_mode(true).unwrap();
        let source=dir.path().join("executable-plugins-quarantine-v1");let dest=foreign_root.join("executable-plugins-quarantine-v1");std::fs::create_dir(&dest).unwrap();
        for name in ["epoch-v1","registry.json"]{std::fs::copy(source.join(name),dest.join(name)).unwrap();}
        assert_eq!(foreign.quarantine_list().unwrap(),vec![exact.clone()]);
        assert_eq!(quarantine_approve_with_policy(&r,&foreign,prepared,&mut w,&signature,Some(p)).err(),Some(EnrollmentDenied::Stale));empty(&r);
        let changed=Store::new(std::fs::canonicalize(dir.path()).unwrap(),env!("CARGO_PKG_VERSION").into(),"3.28.2".into());
        assert!(changed.with_current_quarantine(&exact,|p,_,bundle|p.verified_current(bundle)).is_err());
        assert_eq!(changed.quarantine_list().unwrap(),vec![exact.clone()]);
    }
    #[test]
    fn quarantined_inactive_owner_signature_wrong_or_policy_unavailable_denied(){
        let (_dir,store,exact)=quarantined_store();let r=ExecutableRegistry::new();let(_t,_path,mut w)=enrollment_worker_fixture();
        let prepared=quarantined_offer(&r,&store,&exact,&mut w);let p=prepared.offer.policy.clone();let signature=signed(&signer(11),CONSENT_DOMAIN,prepared.challenge_bytes());
        assert_eq!(quarantine_approve_with_policy(&r,&store,prepared,&mut w,&signature,Some(p)).err(),Some(EnrollmentDenied::OwnerConsentRequired));
        let prepared=quarantined_offer(&r,&store,&exact,&mut w);let signature=signed(&signer(12),CONSENT_DOMAIN,prepared.challenge_bytes());
        assert_eq!(quarantine_approve_with_policy(&r,&store,prepared,&mut w,&signature,None).err(),Some(EnrollmentDenied::TrustUnavailable));empty(&r);
    }
    #[test]
    fn quarantined_exact_synthetic_inactive_insert_rechecks_durable_before_commit(){
        let r=ExecutableRegistry::new();let(_dir,_store,exact,stamp)=durable_fixture_inactive_install(&r);
        assert_eq!(stamp.identity.id,exact.identity.id);assert!(!exact.identity.enabled);
        let scope=VerifiedContext::verified("synthetic".into(),None,None,"a".repeat(40),"b".repeat(40),1).unwrap();
        assert_eq!(invocation::request_invocation(&r,&stamp.identity,scope,b"fixture",Duration::from_secs(1)),invocation::InvocationDenied::NativeConsentUnavailable);
        let r=ExecutableRegistry::new();let(_d,store,exact)=quarantined_store();let(_t,_path,mut w)=enrollment_worker_fixture();
        let prepared=quarantined_offer(&r,&store,&exact,&mut w);let p=prepared.offer.policy.clone();
        let signature=signed(&signer(12),CONSENT_DOMAIN,prepared.challenge_bytes());
        let receipt=quarantine_approve_with_policy(&r,&store,prepared,&mut w,&signature,Some(p)).unwrap();
        store.quarantine_revoke(&exact).unwrap();
        assert_eq!(receipt.fixture_install_after_recheck(&store,&r).err(),Some(EnrollmentDenied::Stale));empty(&r);
    }
    #[test]
    fn quarantined_fixture_failed_durable_postcheck_hides_and_removes_exact_row(){
        let r=ExecutableRegistry::new();let(dir,store,exact)=quarantined_store();
        let(_t,_path,mut w)=enrollment_worker_fixture();
        let prepared=quarantined_offer(&r,&store,&exact,&mut w);let p=prepared.offer.policy.clone();
        let id=prepared.offer.identity.clone();
        let signature=signed(&signer(12),CONSENT_DOMAIN,prepared.challenge_bytes());
        let receipt=quarantine_approve_with_policy(&r,&store,prepared,&mut w,&signature,Some(p)).unwrap();
        let raw=dir.path().join("executable-plugins-quarantine-v1").join("registry.json");
        std::thread::scope(|scope|{
            let (attempt_tx,attempt_rx)=std::sync::mpsc::sync_channel(0);
            let (blocked_tx,blocked_rx)=std::sync::mpsc::sync_channel(0);
            let registry=&r;let identity=&id;
            let observer=scope.spawn(move||{
                attempt_rx.recv().unwrap();
                assert!(matches!(registry.state.try_lock(),Err(std::sync::TryLockError::WouldBlock)));
                blocked_tx.send(()).unwrap();
                // This exact observation must see no provisional row even
                // though it started before the durable postcheck failed.
                assert_eq!(registry.observe(identity).err(),Some(Error::Denied));
            });
            let result=receipt.fixture_install_with_postcheck_observation(&store,&r,||{
                // Actual held durable read must fail on changed bytes; this is
                // not a fake error from the action or a simulated result.
                std::fs::write(&raw,b"invalid test-only registry bytes").unwrap();
                attempt_tx.send(()).unwrap();blocked_rx.recv().unwrap();
            });
            assert_eq!(result.err(),Some(EnrollmentDenied::Stale));
            observer.join().unwrap();
        });
        empty(&r);
        assert!(store.quarantine_list().is_err());
    }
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
    // These prove only joined signed inactive-enrollment and one-operation
    // consent. The Worker fixture holds non-runnable header bytes.
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn execution_enrolled(r:&ExecutableRegistry,w:&mut AuthenticatedDeploymentCandidate)->(InstalledComponentIdentity,Policy){
        let e=offer(r,w);let id=e.identity.clone();let p=e.policy.clone();let sig=consent(&e);
        approve_with_policy(r,e,w,&sig,Some(p.clone())).unwrap();(id,p)
    }
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn execution_scope(g:u64)->VerifiedContext{
        VerifiedContext::verified("fixture-repo".into(),Some("fixture-worktree".into()),None,"a".repeat(40),"b".repeat(40),g).unwrap()
    }
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn operation_offer(r:&ExecutableRegistry,id:&InstalledComponentIdentity,w:&mut AuthenticatedDeploymentCandidate,p:&Policy)->ExecutionOffer{
        execution_offer_with_policy(r,id,execution_scope(1),b"exact fixture input",Duration::from_secs(5),w,Some(p.clone())).unwrap()
    }
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn operation_signature(o:&ExecutionOffer)->Vec<u8>{signed(&signer(12),EXECUTION_DOMAIN,o.challenge_bytes())}
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn operation_authorized(r:&ExecutableRegistry,id:&InstalledComponentIdentity,w:&mut AuthenticatedDeploymentCandidate,p:&Policy)->AuthorizedExecutionIntent{
        let o=operation_offer(r,id,w,p);let sig=operation_signature(&o);
        approve_execution_with_policy(r,o,&execution_scope(1),b"exact fixture input",w,&sig,Some(p.clone())).unwrap()
    }
    #[test]
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn execution_signed_exact_enrollment_and_intent_never_grants_launch(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();
        let (id,p)=execution_enrolled(&r,&mut w);
        assert_eq!(request_execution_consent(&r,&id,execution_scope(1),b"exact fixture input",Duration::from_secs(5),&mut w).err(),Some(ExecutionConsentDenied::TrustUnavailable));
        let o=operation_offer(&r,&id,&mut w,&p);
        let value:serde_json::Value=serde_json::from_slice(o.challenge_bytes()).unwrap();
        assert_eq!(value["purpose"],EXECUTION_PURPOSE);assert_eq!(value["target"]["generation"],1);
        assert_eq!(value["plugin"]["publisher"],id.publisher);assert_eq!(value["plugin"]["sourceLockSha256"],hex(&id.source_lock_digest));
        assert_eq!(value["inputSha256"],hex(&sha(b"exact fixture input")));assert_eq!(value["leaseMillis"],5000);
        let sig=operation_signature(&o);
        assert_eq!(approve_execution_consent(&r,o,&execution_scope(1),b"exact fixture input",&mut w,&sig).err(),Some(ExecutionConsentDenied::TrustUnavailable));
        let approved=operation_authorized(&r,&id,&mut w,&p);
        assert_eq!(execution_preflight(&r,approved,&execution_scope(1),b"exact fixture input",&mut w),ExecutionConsentDenied::TrustUnavailable);
        let approved=operation_authorized(&r,&id,&mut w,&p);
        assert_eq!(execution_preflight_with_policy(&r,approved,&execution_scope(1),b"exact fixture input",&mut w,Some(p)),ExecutionConsentDenied::EnforcedWorkerUnavailable);
        assert!(r.state.lock().unwrap().active.is_empty());
    }
    #[test]
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn execution_consent_denies_wrong_domain_nonce_or_issuer_and_bad_bounds(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();
        let (id,p)=execution_enrolled(&r,&mut w);
        let first=operation_offer(&r,&id,&mut w,&p);let prior=operation_signature(&first);
        let second=operation_offer(&r,&id,&mut w,&p);assert_ne!(first.challenge_bytes(),second.challenge_bytes());
        assert_eq!(approve_execution_with_policy(&r,second,&execution_scope(1),b"exact fixture input",&mut w,&prior,Some(p.clone())).err(),Some(ExecutionConsentDenied::OwnerConsentRequired));
        for domain in [CATALOG_DOMAIN,CONSENT_DOMAIN]{
            let o=operation_offer(&r,&id,&mut w,&p);let sig=signed(&signer(12),domain,o.challenge_bytes());
            assert_eq!(approve_execution_with_policy(&r,o,&execution_scope(1),b"exact fixture input",&mut w,&sig,Some(p.clone())).err(),Some(ExecutionConsentDenied::OwnerConsentRequired));
        }
        let o=operation_offer(&r,&id,&mut w,&p);let sig=signed(&signer(11),EXECUTION_DOMAIN,o.challenge_bytes());
        assert_eq!(approve_execution_with_policy(&r,o,&execution_scope(1),b"exact fixture input",&mut w,&sig,Some(p.clone())).err(),Some(ExecutionConsentDenied::OwnerConsentRequired));
        let mut changed=p.clone();changed.owner_key=key(&signer(13));
        assert_eq!(execution_offer_with_policy(&r,&id,execution_scope(1),b"input",Duration::from_secs(1),&mut w,Some(changed)).err(),Some(ExecutionConsentDenied::TrustUnavailable));
        for lifetime in [Duration::ZERO,MAX_LIFETIME+Duration::from_millis(1),Duration::from_nanos(1)]{
            assert_eq!(execution_offer_with_policy(&r,&id,execution_scope(1),b"input",lifetime,&mut w,Some(p.clone())).err(),Some(ExecutionConsentDenied::InvalidInput));
        }
        assert_eq!(execution_offer_with_policy(&r,&id,execution_scope(1),&vec![0;MAX_CONTEXT_BYTES+1],Duration::from_secs(1),&mut w,Some(p)).err(),Some(ExecutionConsentDenied::InvalidInput));
    }
    #[test]
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn execution_consent_rechecks_current_target_input_registry_and_expiry(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();
        let (id,p)=execution_enrolled(&r,&mut w);
        let o=operation_offer(&r,&id,&mut w,&p);let sig=operation_signature(&o);
        assert_eq!(approve_execution_with_policy(&r,o,&execution_scope(2),b"exact fixture input",&mut w,&sig,Some(p.clone())).err(),Some(ExecutionConsentDenied::Stale));
        let o=operation_offer(&r,&id,&mut w,&p);let sig=operation_signature(&o);
        assert_eq!(approve_execution_with_policy(&r,o,&execution_scope(1),b"other fixture input",&mut w,&sig,Some(p.clone())).err(),Some(ExecutionConsentDenied::InvalidInput));
        let o=operation_offer(&r,&id,&mut w,&p);let sig=operation_signature(&o);
        assert_eq!(approve_execution_with_policy(&ExecutableRegistry::new(),o,&execution_scope(1),b"exact fixture input",&mut w,&sig,Some(p.clone())).err(),Some(ExecutionConsentDenied::Stale));
        let mut o=operation_offer(&r,&id,&mut w,&p);let sig=operation_signature(&o);o.expires=Instant::now();
        assert_eq!(approve_execution_with_policy(&r,o,&execution_scope(1),b"exact fixture input",&mut w,&sig,Some(p.clone())).err(),Some(ExecutionConsentDenied::Stale));
        let approved=operation_authorized(&r,&id,&mut w,&p);
        r.remove(&r.observe(&id).unwrap()).unwrap();let (new_id,_)=execution_enrolled(&r,&mut w);assert_eq!(new_id,id);
        assert_eq!(execution_preflight_with_policy(&r,approved,&execution_scope(1),b"exact fixture input",&mut w,Some(p)),ExecutionConsentDenied::Stale);
        assert!(r.state.lock().unwrap().active.is_empty());
    }
    #[test]
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn execution_consent_denies_substituted_identical_worker_and_held_mutation(){
        let r=ExecutableRegistry::new();let(_temp,path,mut w)=enrollment_worker_fixture();
        let (id,p)=execution_enrolled(&r,&mut w);
        let (_other,_other_path,mut replacement)=enrollment_worker_fixture();
        assert_eq!(execution_offer_with_policy(&r,&id,execution_scope(1),b"exact fixture input",Duration::from_secs(5),&mut replacement,Some(p.clone())).err(),Some(ExecutionConsentDenied::WorkerUnavailable));
        let approved=operation_authorized(&r,&id,&mut w,&p);
        assert_eq!(execution_preflight_with_policy(&r,approved,&execution_scope(1),b"exact fixture input",&mut replacement,Some(p.clone())),ExecutionConsentDenied::WorkerUnavailable);
        let approved=operation_authorized(&r,&id,&mut w,&p);std::fs::write(path,b"changed").unwrap();
        assert_eq!(execution_preflight_with_policy(&r,approved,&execution_scope(1),b"exact fixture input",&mut w,Some(p)),ExecutionConsentDenied::WorkerUnavailable);
        assert!(r.state.lock().unwrap().active.is_empty());
    }
    #[test]
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    fn execution_signed_head_prelaunch_exact_frame_no_active_or_typed_authority(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();let(id,p)=execution_enrolled(&r,&mut w);
        let scope=execution_scope(1);let input=format!("ge-worker-head-v1\n{}\n",scope.head()).into_bytes();
        let o=execution_offer_with_policy(&r,&id,scope.clone(),&input,Duration::from_secs(5),&mut w,Some(p.clone())).unwrap();
        let sig=operation_signature(&o);let a=approve_execution_with_policy(&r,o,&scope,&input,&mut w,&sig,Some(p.clone())).unwrap();
        let mut staged=HeadPrelaunch::build(&r,a,&scope,&input,&mut w,p.clone()).unwrap();
        assert_eq!(&staged.frame[..8],REQUEST_MAGIC);staged.recheck(&r,&scope,&input,&mut w,p.clone()).unwrap();
        assert!(r.state.lock().unwrap().active.is_empty());
        assert!(matches!(staged.recheck(&r,&execution_scope(2),&input,&mut w,p.clone()),Err(ExecutionConsentDenied::Stale)));
        assert!(matches!(staged.recheck(&r,&scope,b"GEWTST1Q",&mut w,p.clone()),Err(ExecutionConsentDenied::InvalidInput)));
        let mut foreign=p.clone();foreign.owner_key=key(&signer(13));assert!(matches!(staged.recheck(&r,&scope,&input,&mut w,foreign),Err(ExecutionConsentDenied::TrustUnavailable)));
        let(_other,_path,mut replacement)=enrollment_worker_fixture();assert!(matches!(staged.recheck(&r,&scope,&input,&mut replacement,p.clone()),Err(ExecutionConsentDenied::WorkerUnavailable)));
        staged.frame[0]^=1;assert!(matches!(staged.recheck(&r,&scope,&input,&mut w,p.clone()),Err(ExecutionConsentDenied::Stale)));staged.frame[0]^=1;
        r.remove(&r.observe(&id).unwrap()).unwrap();assert!(matches!(staged.recheck(&r,&scope,&input,&mut w,p),Err(ExecutionConsentDenied::Stale)));
        assert!(r.state.lock().unwrap().active.is_empty());
    }
    #[test]
    #[cfg(not(all(target_os="linux",target_arch="x86_64")))]
    fn execution_consent_non_linux_x86_64_denies_even_signed_enrollment(){
        let r=ExecutableRegistry::new();let(_temp,_path,mut w)=enrollment_worker_fixture();let e=offer(&r,&mut w);
        let id=e.identity.clone();let p=e.policy.clone();let sig=consent(&e);approve_with_policy(&r,e,&mut w,&sig,Some(p.clone())).unwrap();
        let scope=VerifiedContext::verified("fixture".into(),None,None,"a".repeat(40),"b".repeat(40),1).unwrap();
        assert_eq!(execution_offer_with_policy(&r,&id,scope,b"input",Duration::from_secs(1),&mut w,Some(p)).err(),Some(ExecutionConsentDenied::UnsupportedPlatform));
        assert!(r.state.lock().unwrap().active.is_empty());
    }

}
