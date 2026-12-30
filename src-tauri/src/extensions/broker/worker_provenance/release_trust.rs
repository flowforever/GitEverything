//! Signed, bounded native release policy and in-process revocation/rollback
//! checks. No production root/installation identity or local owner issuer
//! is available. A policy cannot grant a launch or operation.
use super::*;
mod provisioning;
use std::{collections::BTreeSet,time::{Duration,Instant}};

const DOMAIN:&[u8]=b"GitEverything Installed Worker Trust Policy V1\0";
const MAX_POLICY:usize=16*1024;
const MAX_REVOKED:usize=64;
const MAX_ROLE_HISTORY:usize=128;
const MAX_LEASE_SECONDS:u64=24*60*60;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum TrustError{Unavailable,Signature,Invalid,InstalledMismatch,Rollback,Expired,Revoked,Stale}
type TrustResult<T>=std::result::Result<T,TrustError>;

/// All values independently observed from authenticated installation/release
/// metadata, NOT selected by trust-policy JSON, installer receipt or guest.
/// No production constructor exists until the platform installation verifier
/// and durable high-water store are implemented.
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct InstalledIdentity{
    app_identifier:String,source_version:String,bundle_version:String,
    source_commit:String,source_tree:String,app_identity_sha256:String,
    installer_sha256:String,installer_inspector_sha256:String,
    worker_manifest_sha256:String,worker_lock_sha256:String,
    platform:Platform,arch:Arch,
}
impl InstalledIdentity{
    fn valid(&self)->bool{
        bounded_label(&self.app_identifier)&&bounded_label(&self.bundle_version)&&
        self.source_version==env!("CARGO_PKG_VERSION")&&git_object_id(&self.source_commit)&&
        git_object_id(&self.source_tree)&&self.source_commit.len()==self.source_tree.len()&&
        [self.app_identity_sha256.as_str(),self.installer_sha256.as_str(),self.installer_inspector_sha256.as_str(),
         self.worker_manifest_sha256.as_str(),self.worker_lock_sha256.as_str()].into_iter().all(exact_sha)&&
        Target::current().ok()==Some(Target{platform:self.platform,arch:self.arch})
    }
}
#[derive(Debug,Clone,PartialEq,Eq,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Record{
    schema_version:u32,sequence:u64,not_before:u64,expires:u64,enabled:bool,
    installed:InstalledIdentity,worker_signer_id:String,worker_signer_public_key:String,
    catalog_signer_public_key:String,deployment_receipt_sha256:String,
    revoked_signer_sha256:Vec<String>,
}
fn message(raw:&[u8])->TrustResult<Vec<u8>>{
    if raw.is_empty()||raw.len()>MAX_POLICY{return Err(TrustError::Invalid);}
    let mut out=Vec::with_capacity(DOMAIN.len()+4+raw.len());
    out.extend(DOMAIN);out.extend((raw.len() as u32).to_be_bytes());out.extend(raw);Ok(out)
}
fn decode(value:&str)->TrustResult<[u8;32]>{
    if !exact_sha(value){return Err(TrustError::Invalid);}
    let mut out=[0;32];
    for(i,b)in out.iter_mut().enumerate(){*b=u8::from_str_radix(&value[i*2..i*2+2],16).map_err(|_|TrustError::Invalid)?;}
    Ok(out)
}
fn signer_revocation_digest(key:&[u8;32])->String{hex(&sha(key))}
struct VerifiedPolicy{
    record:Record,digest:[u8;32],worker_key:[u8;32],catalog_key:[u8;32],
    revoked:BTreeSet<String>,
}
impl VerifiedPolicy{
    fn read(root:&[u8;32],expected:&InstalledIdentity,raw:&[u8],signature:&[u8])->TrustResult<Self>{
        if *root==[0;32]||signature.len()!=64{return Err(TrustError::Signature);}
        ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519,root)
            .verify(&message(raw)?,signature).map_err(|_|TrustError::Signature)?;
        let record:Record=serde_json::from_slice(raw).map_err(|_|TrustError::Invalid)?;
        if !expected.valid()||&record.installed!=expected{return Err(TrustError::InstalledMismatch);}
        if record.schema_version!=1||record.sequence==0||record.not_before==0||
            record.expires<=record.not_before||record.expires-record.not_before>MAX_LEASE_SECONDS||
            !bounded_label(&record.worker_signer_id)||!exact_sha(&record.deployment_receipt_sha256)||
            record.revoked_signer_sha256.len()>MAX_REVOKED||
            !record.revoked_signer_sha256.iter().all(|d|exact_sha(d))||
            !record.revoked_signer_sha256.windows(2).all(|w|w[0]<w[1]){
            return Err(TrustError::Invalid);
        }
        let worker_key=decode(&record.worker_signer_public_key)?;
        let catalog_key=decode(&record.catalog_signer_public_key)?;
        if worker_key==[0;32]||catalog_key==[0;32]||worker_key==catalog_key||worker_key==*root||catalog_key==*root{return Err(TrustError::Invalid);}
        let revoked:BTreeSet<_>=record.revoked_signer_sha256.iter().cloned().collect();
        if revoked.contains(&signer_revocation_digest(root)){return Err(TrustError::Invalid);}
        // An authenticated disabled record can retire the current policy.
        // An enabled policy may never name a revoked signer.
        if record.enabled&&(revoked.contains(&signer_revocation_digest(&worker_key))||
            revoked.contains(&signer_revocation_digest(&catalog_key))){return Err(TrustError::Revoked);}
        Ok(Self{record,digest:sha(raw),worker_key,catalog_key,revoked})
    }
}
/// Private policy tracker, not a durable rollback counter. The future actual
/// loader must independently acquire the root and authenticated installation,
/// and restore a durable protected high-water state before any use. A fresh
/// empty tracker can only be constructed in test/internal code, never IPC.
struct TrustLoader{
    root:[u8;32],installed:InstalledIdentity,current:Option<VerifiedPolicy>,
    highest_time:u64,clock_retired:bool,expires_monotonic:Option<Instant>,
    // All authenticated current/retired release-role and explicitly revoked
    // signer digests survive rotation, disabled records and owner changes.
    // Bounded history is never pruned to allow a former signer as owner.
    role_history:BTreeSet<String>,history_retired:bool,
}
/// Opaque policy epoch tied to exact trust record; no host launch/owner grant.
#[derive(Debug,Clone,PartialEq,Eq)]
struct ReleaseLease{
    sequence:u64,record_sha256:[u8;32],worker_signer_sha256:[u8;32],
    catalog_key:[u8;32],deployment_receipt_sha256:[u8;32],
}
// A held verified candidate is affinely tied to the exact policy lease that
// authenticated it. No caller can substitute a newer lease for old bytes.
struct TrustedDeployment{lease:ReleaseLease,candidate:AuthenticatedDeploymentCandidate}
impl TrustLoader{
    /// Actual native acquisition remains absent. No config/env/path/API
    /// override, fixture root or input-controlled rollback floor is accepted.
    fn from_installed_host()->TrustResult<Self>{Err(TrustError::Unavailable)}
    fn time(&mut self,now:u64)->TrustResult<()>{
        if self.history_retired{return Err(TrustError::Revoked);}
        // No backward time resumption within this tracker, including after
        // expiry, preventing an old lease from becoming current again.
        if now<self.highest_time{self.clock_retired=true;}
        if self.clock_retired{return Err(TrustError::Rollback);}
        self.highest_time=now;Ok(())
    }
    fn accept(&mut self,raw:&[u8],signature:&[u8],now:u64)->TrustResult<()>{
        self.time(now)?;
        let next=VerifiedPolicy::read(&self.root,&self.installed,raw,signature)?;
        if now<next.record.not_before||now>=next.record.expires{return Err(TrustError::Expired);}
        if let Some(old)=&self.current{
            if next.record.sequence<old.record.sequence||
                next.record.sequence==old.record.sequence&&next.digest!=old.digest||
                !old.revoked.is_subset(&next.revoked){return Err(TrustError::Rollback);}
            if next.record.sequence==old.record.sequence{return Ok(());}
        }
        let mut history=self.role_history.clone();
        history.insert(signer_revocation_digest(&next.worker_key));
        history.insert(signer_revocation_digest(&next.catalog_key));
        history.extend(next.revoked.iter().cloned());
        if history.len()>MAX_ROLE_HISTORY{
            // A valid newer policy cannot be safely represented. Retire
            // the tracker instead of retaining an older active lease or
            // evicting a known release/revoked signer.
            self.history_retired=true;return Err(TrustError::Revoked);
        }
        self.expires_monotonic=Some(Instant::now().checked_add(Duration::from_secs(next.record.expires-now)).ok_or(TrustError::Expired)?);
        self.role_history=history;self.current=Some(next);Ok(())
    }
    fn current(&mut self,now:u64)->TrustResult<&VerifiedPolicy>{
        self.time(now)?;
        let policy=self.current.as_ref().ok_or(TrustError::Unavailable)?;
        if !policy.record.enabled{return Err(TrustError::Revoked);}
        if now<policy.record.not_before||now>=policy.record.expires||
            self.expires_monotonic.is_none_or(|deadline|Instant::now()>=deadline){return Err(TrustError::Expired);}
        Ok(policy)
    }
    fn lease(&mut self,now:u64)->TrustResult<ReleaseLease>{
        let p=self.current(now)?;
        Ok(ReleaseLease{sequence:p.record.sequence,record_sha256:p.digest,worker_signer_sha256:sha(&p.worker_key),
            catalog_key:p.catalog_key,deployment_receipt_sha256:decode(&p.record.deployment_receipt_sha256)?})
    }
    fn recheck(&mut self,lease:&ReleaseLease,now:u64)->TrustResult<()>{
        if &self.lease(now)?!=lease{return Err(TrustError::Stale);}
        Ok(())
    }
    /// Join the current signed trust policy to the existing actual detached
    /// receipt, manifest and held Worker file verifier. No new signature
    /// protocol, caller-provided Worker path or alternate execution method.
    /// 'resource_root' must eventually come from the authenticated native
    /// installation resolver, not a request. No production caller exists.
    fn authenticate(&mut self,lease:&ReleaseLease,resource_root:&Path,receipt:&[u8],signature:&[u8],manifest:&[u8],now:u64)
        ->TrustResult<TrustedDeployment>{
        self.recheck(lease,now)?;
        if receipt.is_empty()||receipt.len()>MAX_DEPLOYMENT_RECEIPT||manifest.is_empty()||manifest.len()>MAX_MANIFEST||
            sha(receipt)!=lease.deployment_receipt_sha256{return Err(TrustError::InstalledMismatch);}
        let pins=self.deployment_pins(now)?;
        let candidate=verify_authenticated_deployment(resource_root,&pins,receipt,signature,manifest).map_err(|_|TrustError::InstalledMismatch)?;
        Ok(TrustedDeployment{lease:lease.clone(),candidate})
    }
    fn deployment_pins(&mut self,now:u64)->TrustResult<DeploymentPins>{
        let p=self.current(now)?;let i=&p.record.installed;
        Ok(DeploymentPins{worker:Expected{app_identifier:i.app_identifier.clone(),bundle_version:i.bundle_version.clone(),
            source_version:i.source_version.clone(),app_manifest:decode(&i.app_identity_sha256)?,worker_lock:decode(&i.worker_lock_sha256)?,
            worker_manifest:decode(&i.worker_manifest_sha256)?,target:Target{platform:i.platform,arch:i.arch}},
            signer_id:p.record.worker_signer_id.clone(),signer_public_key:p.worker_key,source_commit:i.source_commit.clone(),
            source_tree:i.source_tree.clone(),installer:decode(&i.installer_sha256)?,installer_inspector:decode(&i.installer_inspector_sha256)?})
    }
    /// Release policy changes invalidate previously held deployment
    /// candidates, even if the replacement signs identical bytes.
    fn recheck_candidate(&mut self,held:&mut TrustedDeployment,now:u64)->TrustResult<()>{
        self.recheck(&held.lease,now)?;
        let identity=held.candidate.rechecked_release_identity().map_err(|_|TrustError::InstalledMismatch)?;
        if identity.signer_sha256!=held.lease.worker_signer_sha256||identity.receipt_sha256!=held.lease.deployment_receipt_sha256{
            return Err(TrustError::InstalledMismatch);}
        Ok(())
    }
}
/// Owner identity is deliberately independent of the signed release policy.
/// A separate native owner enrollment/reauthentication system must acquire
/// and revoke this key; no production owner loader exists. This private
/// join binds the exact policy generation and independently held owner
/// generation without granting an operation or minting a signature.
struct LocalOwnerBinding{key:[u8;32],generation:[u8;32]}
impl LocalOwnerBinding{
    fn from_native_owner()->TrustResult<Self>{Err(TrustError::Unavailable)}
}
#[derive(Debug,PartialEq,Eq)]
struct JoinedTrust{release:ReleaseLease,owner_key:[u8;32],owner_generation:[u8;32]}
fn join_current_owner(loader:&mut TrustLoader,lease:&ReleaseLease,owner:&LocalOwnerBinding,now:u64)->TrustResult<JoinedTrust>{
    loader.recheck(lease,now)?;
    if owner.key==[0;32]||owner.generation==[0;32]||owner.key==loader.root||owner.key==lease.catalog_key||
        sha(&owner.key)==lease.worker_signer_sha256||
        loader.role_history.contains(&signer_revocation_digest(&owner.key)){return Err(TrustError::Invalid);}
    // Release signer cannot enroll an owner by placing their key in the
    // signed policy schema. This key comes only from the separate issuer.
    Ok(JoinedTrust{release:lease.clone(),owner_key:owner.key,owner_generation:owner.generation})
}

fn recheck_join(loader:&mut TrustLoader,joined:&JoinedTrust,current_owner:&LocalOwnerBinding,now:u64)->TrustResult<()>{
    if &join_current_owner(loader,&joined.release,current_owner,now)?!=joined{return Err(TrustError::Stale);}
    Ok(())
}

#[cfg(test)]
mod tests{
    use super::*;
    use ring::signature::{Ed25519KeyPair,KeyPair};
    fn signer()->Ed25519KeyPair{
        let seed=Ed25519KeyPair::generate_pkcs8(&ring::rand::SystemRandom::new()).unwrap();
        Ed25519KeyPair::from_pkcs8(seed.as_ref()).unwrap()
    }
    fn key(s:&Ed25519KeyPair)->[u8;32]{s.public_key().as_ref().try_into().unwrap()}
    fn signed(s:&Ed25519KeyPair,r:&Record)->(Vec<u8>,Vec<u8>){
        let raw=serde_json::to_vec(r).unwrap();let sig=s.sign(&message(&raw).unwrap()).as_ref().to_vec();(raw,sig)
    }
    fn expected(p:&DeploymentPins)->InstalledIdentity{
        InstalledIdentity{app_identifier:p.worker.app_identifier.clone(),source_version:p.worker.source_version.clone(),
            bundle_version:p.worker.bundle_version.clone(),source_commit:p.source_commit.clone(),source_tree:p.source_tree.clone(),
            app_identity_sha256:hex(&p.worker.app_manifest),installer_sha256:hex(&p.installer),
            installer_inspector_sha256:hex(&p.installer_inspector),worker_manifest_sha256:hex(&p.worker.worker_manifest),
            worker_lock_sha256:hex(&p.worker.worker_lock),platform:p.worker.target.platform,arch:p.worker.target.arch}
    }
    fn record(p:&DeploymentPins,receipt:&[u8],catalog:&Ed25519KeyPair)->Record{
        Record{schema_version:1,sequence:1,not_before:100,expires:200,enabled:true,installed:expected(p),
            worker_signer_id:p.signer_id.clone(),worker_signer_public_key:hex(&p.signer_public_key),
            catalog_signer_public_key:hex(&key(catalog)),deployment_receipt_sha256:hex(&sha(receipt)),revoked_signer_sha256:vec![]}
    }
    fn loader(root:&Ed25519KeyPair,p:&DeploymentPins)->TrustLoader{
        TrustLoader{root:key(root),installed:expected(p),current:None,highest_time:0,clock_retired:false,expires_monotonic:None,role_history:BTreeSet::new(),history_retired:false}
    }
    fn accept(l:&mut TrustLoader,s:&Ed25519KeyPair,r:&Record,now:u64)->TrustResult<()>{
        let(raw,sig)=signed(s,r);l.accept(&raw,&sig,now)
    }
    #[test]
    fn installed_invocation_trust_affine_policy_owner_and_exact_held_source(){
        let(_temp,root,p,receipt,manifest,worker,_)=super::super::tests::deployment_fixture();
        let(raw,sig)=super::super::tests::sign_receipt(&worker,&receipt);
        let anchor=signer();let catalog=signer();let owner=signer();
        let record=record(&p,&raw,&catalog);let mut l=loader(&anchor,&p);
        accept(&mut l,&anchor,&record,101).unwrap();let lease=l.lease(101).unwrap();
        let held=l.authenticate(&lease,&root,&raw,&sig,&manifest,101).unwrap();
        let owner_binding=LocalOwnerBinding{key:key(&owner),generation:[1;32]};
        let mut joined=InstalledInvocationTrust::join(l,owner_binding,held,101).unwrap();
        let view=joined.recheck_at(102).unwrap();
        assert_eq!(view.role_keys(),(key(&catalog),key(&owner),sha(&p.signer_public_key)));
        #[cfg(all(target_os="linux",target_arch="x86_64"))]
        assert_eq!(joined.stage_current(&view).err(),Some(ProvenanceError::SigningMetadataUnavailable));
        joined.owner.generation=[2;32];assert_eq!(joined.recheck_at(103).err(),Some(TrustError::Stale));
        joined.owner.generation=[1;32];
        let mut replacement=record.clone();replacement.sequence=2;
        accept(&mut joined.loader,&anchor,&replacement,104).unwrap();
        assert_eq!(joined.recheck_at(105).err(),Some(TrustError::Stale));
        assert!(matches!(InstalledInvocationTrust::from_installed_host(),Err(ProvenanceError::SigningMetadataUnavailable)));
    }
    #[test]
    fn release_trust_signed_policy_joins_real_held_receipt_without_launch(){
        let(_temp,root,p,receipt,manifest,worker,_)=super::super::tests::deployment_fixture();
        let(raw,signature)=super::super::tests::sign_receipt(&worker,&receipt);
        let anchor=signer();let catalog=signer();let r=record(&p,&raw,&catalog);let mut l=loader(&anchor,&p);
        assert_eq!(TrustLoader::from_installed_host().err(),Some(TrustError::Unavailable));
        assert_eq!(LocalOwnerBinding::from_native_owner().err(),Some(TrustError::Unavailable));
        assert_eq!(l.lease(100).err(),Some(TrustError::Unavailable));
        accept(&mut l,&anchor,&r,101).unwrap();let lease=l.lease(101).unwrap();
        let mut candidate=l.authenticate(&lease,&root,&raw,&signature,&manifest,101).unwrap();
        l.recheck_candidate(&mut candidate,102).unwrap();
        assert_eq!(candidate.candidate.rechecked_release_identity().unwrap().signer_sha256,lease.worker_signer_sha256);
        assert_eq!(require_installed_worker_provenance(),Err(ProvenanceError::SigningMetadataUnavailable));
        let mut changed=raw.clone();changed.push(b' ');
        assert_eq!(l.authenticate(&lease,&root,&changed,&signature,&manifest,103).err(),Some(TrustError::InstalledMismatch));
    }
    #[test]
    fn release_trust_refuses_wrong_anchor_unknown_duplicate_and_install_identity(){
        let(_temp,_root,p,receipt,_manifest,worker,_)=super::super::tests::deployment_fixture();
        let(raw,_)=super::super::tests::sign_receipt(&worker,&receipt);
        let anchor=signer();let catalog=signer();let r=record(&p,&raw,&catalog);let mut l=loader(&anchor,&p);
        assert_eq!(accept(&mut l,&catalog,&r,101),Err(TrustError::Signature));
        for extra in [r#""schemaVersion":1,"#,r#""ownerPublicKey":"untrusted","#]{
            let text=serde_json::to_string(&r).unwrap().replacen('{',&format!("{{{extra}"),1);
            let sig=anchor.sign(&message(text.as_bytes()).unwrap());
            assert_eq!(l.accept(text.as_bytes(),sig.as_ref(),101),Err(TrustError::Invalid));
        }
        for variant in 0..6{
            let mut f=r.clone();
            match variant{
                0=>f.installed.source_commit="c".repeat(40),1=>f.installed.installer_sha256="d".repeat(64),
                2=>f.installed.worker_manifest_sha256="e".repeat(64),3=>f.installed.worker_lock_sha256="f".repeat(64),
                4=>f.installed.bundle_version="foreign".into(),_=>f.installed.app_identity_sha256="a".repeat(64)}
            assert_eq!(accept(&mut l,&anchor,&f,101),Err(TrustError::InstalledMismatch));
        }
        let mut f=r.clone();f.catalog_signer_public_key=hex(&key(&anchor));
        assert_eq!(accept(&mut l,&anchor,&f,101),Err(TrustError::Invalid));
        assert_eq!(l.lease(101).err(),Some(TrustError::Unavailable));
    }
    #[test]
    fn release_trust_revocation_and_sequence_retire_old_candidate_and_prevent_rollback(){
        let(_temp,root,p,receipt,manifest,worker,_)=super::super::tests::deployment_fixture();
        let(raw,sig)=super::super::tests::sign_receipt(&worker,&receipt);
        let anchor=signer();let catalog=signer();let r=record(&p,&raw,&catalog);let mut l=loader(&anchor,&p);
        accept(&mut l,&anchor,&r,101).unwrap();let lease=l.lease(101).unwrap();
        let mut candidate=l.authenticate(&lease,&root,&raw,&sig,&manifest,101).unwrap();
        accept(&mut l,&anchor,&r,102).unwrap();
        let mut changed=r.clone();changed.expires=201;
        assert_eq!(accept(&mut l,&anchor,&changed,102),Err(TrustError::Rollback));
        changed=r.clone();changed.sequence=2;
        accept(&mut l,&anchor,&changed,103).unwrap();
        assert_eq!(l.recheck_candidate(&mut candidate,103),Err(TrustError::Stale));
        let current_lease=l.lease(103).unwrap();
        let mut candidate=l.authenticate(&current_lease,&root,&raw,&sig,&manifest,103).unwrap();
        changed.sequence=3;changed.enabled=false;
        changed.revoked_signer_sha256=vec![signer_revocation_digest(&p.signer_public_key)];
        accept(&mut l,&anchor,&changed,103).unwrap();
        assert_eq!(l.lease(103).err(),Some(TrustError::Revoked));
        assert_eq!(l.recheck_candidate(&mut candidate,103),Err(TrustError::Revoked));
        assert_eq!(accept(&mut l,&anchor,&r,103),Err(TrustError::Rollback));
        let mut restored=r.clone();restored.sequence=4;
        assert_eq!(accept(&mut l,&anchor,&restored,103),Err(TrustError::Rollback));
        restored.revoked_signer_sha256=changed.revoked_signer_sha256;
        assert_eq!(accept(&mut l,&anchor,&restored,103),Err(TrustError::Revoked));
        assert_eq!(l.lease(103).err(),Some(TrustError::Revoked));
    }
    #[test]
    fn release_trust_expired_future_and_backward_clock_never_resume_old_policy(){
        let(_temp,_root,p,receipt,_manifest,worker,_)=super::super::tests::deployment_fixture();
        let(raw,_)=super::super::tests::sign_receipt(&worker,&receipt);
        let anchor=signer();let catalog=signer();let r=record(&p,&raw,&catalog);let mut l=loader(&anchor,&p);
        assert_eq!(accept(&mut l,&anchor,&r,99),Err(TrustError::Expired));
        accept(&mut l,&anchor,&r,100).unwrap();let lease=l.lease(100).unwrap();
        assert_eq!(l.recheck(&lease,200),Err(TrustError::Expired));
        assert_eq!(l.recheck(&lease,199),Err(TrustError::Rollback));
        assert_eq!(accept(&mut l,&anchor,&r,201),Err(TrustError::Rollback));
        let mut fresh=loader(&anchor,&p);
        let mut f=r;f.sequence=2;f.not_before=201;f.expires=201+MAX_LEASE_SECONDS+1;
        assert_eq!(accept(&mut fresh,&anchor,&f,201),Err(TrustError::Invalid));
        // Independent monotonic expiry cannot be reversed by repeated wall
        // time, nor extended by reloading an identical signed record.
        f.expires=210;accept(&mut fresh,&anchor,&f,201).unwrap();
        fresh.expires_monotonic=Some(Instant::now());
        accept(&mut fresh,&anchor,&f,201).unwrap();
        assert_eq!(fresh.lease(201).err(),Some(TrustError::Expired));
    }
    #[test]
    fn release_trust_independent_local_owner_lease_rechecks_owner_and_policy_generation(){
        let(_temp,_root,p,receipt,_manifest,worker,_)=super::super::tests::deployment_fixture();
        let(raw,_)=super::super::tests::sign_receipt(&worker,&receipt);
        let anchor=signer();let catalog=signer();let r=record(&p,&raw,&catalog);let mut l=loader(&anchor,&p);
        accept(&mut l,&anchor,&r,101).unwrap();let lease=l.lease(101).unwrap();
        for key in [key(&anchor),key(&catalog),p.signer_public_key,[0;32]]{
            let owner=LocalOwnerBinding{key,generation:[1;32]};
            assert_eq!(join_current_owner(&mut l,&lease,&owner,101).err(),Some(TrustError::Invalid));
        }
        let owner=LocalOwnerBinding{key:key(&signer()),generation:[1;32]};
        let joined=join_current_owner(&mut l,&lease,&owner,101).unwrap();
        recheck_join(&mut l,&joined,&owner,102).unwrap();
        let changed=LocalOwnerBinding{key:owner.key,generation:[2;32]};
        assert_eq!(recheck_join(&mut l,&joined,&changed,102),Err(TrustError::Stale));
        let mut fresh=r;fresh.sequence=2;
        accept(&mut l,&anchor,&fresh,103).unwrap();
        assert_eq!(recheck_join(&mut l,&joined,&owner,103),Err(TrustError::Stale));
        let fresh_lease=l.lease(103).unwrap();assert!(join_current_owner(&mut l,&fresh_lease,&owner,103).is_ok());
    }
    #[test]
    fn release_trust_zero_role_keys_denied_and_sticky_retired_keys_never_become_owner(){
        let(_temp,_root,p,receipt,_manifest,worker,_)=super::super::tests::deployment_fixture();
        let(raw,_)=super::super::tests::sign_receipt(&worker,&receipt);
        let anchor=signer();let catalog=signer();let r=record(&p,&raw,&catalog);let mut l=loader(&anchor,&p);
        for role in 0..2{
            let mut zero=r.clone();
            if role==0{zero.worker_signer_public_key="0".repeat(64);}else{zero.catalog_signer_public_key="0".repeat(64);}
            assert_eq!(accept(&mut l,&anchor,&zero,101),Err(TrustError::Invalid));
        }
        accept(&mut l,&anchor,&r,101).unwrap();
        let revoked_owner=key(&signer());
        let mut next=r.clone();next.sequence=2;
        next.worker_signer_public_key=hex(&key(&signer()));next.catalog_signer_public_key=hex(&key(&signer()));
        // Explicitly revoked key need never previously have appeared in a
        // release role; it still cannot become an independent owner.
        next.revoked_signer_sha256=vec![signer_revocation_digest(&revoked_owner)];
        accept(&mut l,&anchor,&next,102).unwrap();let lease=l.lease(102).unwrap();
        for former_key in [p.signer_public_key,key(&catalog),revoked_owner]{
            let owner=LocalOwnerBinding{key:former_key,generation:[1;32]};
            assert_eq!(join_current_owner(&mut l,&lease,&owner,102).err(),Some(TrustError::Invalid));
        }
        let owner=LocalOwnerBinding{key:key(&signer()),generation:[1;32]};
        assert!(join_current_owner(&mut l,&lease,&owner,102).is_ok());
    }
    #[test]
    fn release_trust_role_history_capacity_retires_without_eviction_or_old_lease(){
        let(_temp,_root,p,receipt,_manifest,worker,_)=super::super::tests::deployment_fixture();
        let(raw,_)=super::super::tests::sign_receipt(&worker,&receipt);
        let anchor=signer();let catalog=signer();let mut r=record(&p,&raw,&catalog);let mut l=loader(&anchor,&p);
        accept(&mut l,&anchor,&r,101).unwrap();
        for _ in 1..MAX_ROLE_HISTORY/2{
            r.sequence+=1;r.worker_signer_public_key=hex(&key(&signer()));r.catalog_signer_public_key=hex(&key(&signer()));
            accept(&mut l,&anchor,&r,101).unwrap();
        }
        assert_eq!(l.role_history.len(),MAX_ROLE_HISTORY);
        assert!(l.role_history.contains(&signer_revocation_digest(&p.signer_public_key)));
        let lease=l.lease(101).unwrap();let prior=r.clone();
        r.sequence+=1;r.worker_signer_public_key=hex(&key(&signer()));r.catalog_signer_public_key=hex(&key(&signer()));
        assert_eq!(accept(&mut l,&anchor,&r,102),Err(TrustError::Revoked));
        assert_eq!(l.role_history.len(),MAX_ROLE_HISTORY);
        assert_eq!(l.recheck(&lease,102),Err(TrustError::Revoked));
        assert_eq!(accept(&mut l,&anchor,&prior,102),Err(TrustError::Revoked));
    }

}

// Native invocation owns the exact authenticated deployment, release policy
// and separate owner lease in one affine session. A bare held image/receipt
// is insufficient. No production signer/owner loader or persisted high-water
// is synthesized. This is not OS enforcement or grant authority.
pub(in crate::extensions::broker) struct InstalledInvocationTrust{
    loader:TrustLoader,owner:LocalOwnerBinding,joined:JoinedTrust,held:TrustedDeployment,
    provisioning:Option<provisioning::Session>,
}
#[derive(Clone,PartialEq,Eq)]
pub(in crate::extensions::broker) struct InvocationTrustView{
    release_digest:[u8;32],owner_generation:[u8;32],catalog_key:[u8;32],
    owner_key:[u8;32],worker_signer:[u8;32],
}
impl InvocationTrustView{
    pub(in crate::extensions::broker) fn role_keys(&self)->([u8;32],[u8;32],[u8;32]){
        (self.catalog_key,self.owner_key,self.worker_signer)
    }
}
impl InstalledInvocationTrust{
    // A real installed app source and durable trust loader are mandatory.
    // No candidate, path, public key or claim may be supplied by renderer.
    pub(in crate::extensions::broker) fn from_installed_host()->std::result::Result<Self,ProvenanceError>{
        let _loader=TrustLoader::from_installed_host().map_err(|_|ProvenanceError::SigningMetadataUnavailable)?;
        let _owner=LocalOwnerBinding::from_native_owner().map_err(|_|ProvenanceError::SigningMetadataUnavailable)?;
        // The actual signed installed resource resolver is not provisioned.
        // Even if the above two loaders are later added, do not silently
        // promote their existence into a held deployment or owner grant.
        Err(ProvenanceError::SigningMetadataUnavailable)
    }
    /// Actual app-held inputs and a separately provisioned native backend.
    /// The platform factory is unavailable until independent trust roots and
    /// protected CAS/owner services are provisioned; no renderer fallback.
    pub(in crate::extensions::broker) fn from_installed_app(app:&tauri::AppHandle)->std::result::Result<Self,ProvenanceError>{
        provisioning::from_app(app).map_err(|_|ProvenanceError::SigningMetadataUnavailable)
    }
    // Private trusted acquisition join, reachable from the real independently
    // pinned loader or native tests; never from a receipt alone.
    fn join(mut loader:TrustLoader,owner:LocalOwnerBinding,mut held:TrustedDeployment,now:u64)->TrustResult<Self>{
        loader.recheck_candidate(&mut held,now)?;
        let joined=join_current_owner(&mut loader,&held.lease,&owner,now)?;
        Ok(Self{loader,owner,joined,held,provisioning:None})
    }
    fn recheck_at(&mut self,now:u64)->TrustResult<InvocationTrustView>{
        let result=(||{
            let now=if let Some(session)=self.provisioning.as_mut(){session.recheck(&mut self.loader,&self.owner,now)?}else{now};
            recheck_join(&mut self.loader,&self.joined,&self.owner,now)?;
            self.loader.recheck_candidate(&mut self.held,now)?;
            Ok(InvocationTrustView{release_digest:self.joined.release.record_sha256,
                owner_generation:self.joined.owner_generation,catalog_key:self.joined.release.catalog_key,
                owner_key:self.joined.owner_key,worker_signer:self.joined.release.worker_signer_sha256})
        })();
        if result.is_err(){if let Some(session)=self.provisioning.as_mut(){session.retire();}}
        result
    }
    /// Exact production platform route, not the synthetic protected CAS
    /// fixtures or the bare signed candidate join. No constructor or fallback.
    pub(in crate::extensions::broker) fn require_platform_provisioning(&self)->std::result::Result<(),ProvenanceError>{
        if !self.provisioning.as_ref().is_some_and(provisioning::Session::is_platform_source){return Err(ProvenanceError::SigningMetadataUnavailable);}Ok(())
    }
    // Actual protected session remains required, including in test builds.
    // The synthetic join without provisioning can never stage via this route.
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    pub(in crate::extensions::broker) fn stage_current(&mut self,expected:&InvocationTrustView)
        ->std::result::Result<super::TrustBoundStagedImage,ProvenanceError>{
        self.require_platform_provisioning()?;
        let mut stage={
            let (view,source)=self.recheck()?;
            if &view!=expected{return Err(ProvenanceError::SigningMetadataUnavailable);}
            super::TrustBoundStagedImage::stage(source)?
        };
        self.recheck_staged(expected,&mut stage)?;Ok(stage)
    }
    #[cfg(all(target_os="linux",target_arch="x86_64"))]
    pub(in crate::extensions::broker) fn recheck_staged(&mut self,expected:&InvocationTrustView,
        stage:&mut super::TrustBoundStagedImage)->std::result::Result<(),ProvenanceError>{
        self.require_platform_provisioning()?;
        let(view,source)=self.recheck()?;
        if &view!=expected{return Err(ProvenanceError::SigningMetadataUnavailable);}
        stage.recheck(source)
    }
    pub(in crate::extensions::broker) fn recheck(&mut self)
        ->std::result::Result<(InvocationTrustView,&mut AuthenticatedDeploymentCandidate),ProvenanceError>{
        let now=SystemTime::now().duration_since(std::time::UNIX_EPOCH)
            .map_err(|_|ProvenanceError::SigningMetadataUnavailable)?.as_secs();
        let policy=self.recheck_at(now).map_err(|_|ProvenanceError::SigningMetadataUnavailable)?;
        Ok((policy,&mut self.held.candidate))
    }
}
