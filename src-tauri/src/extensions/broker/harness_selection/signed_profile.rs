//! Host-owned curated executable profile authentication. This is metadata
//! authentication only: no executable permission, path, IPC, provider launch,
//! key supplied by a manifest/renderer, or install/enable mutation.
use super::{ExactScope, Provider};
use ring::{digest, signature};
use serde::Deserialize;
use std::time::{SystemTime, UNIX_EPOCH};

const DOMAIN: &[u8]=b"GitEverything Curated Harness Profile V1\0";
const MAX_PROFILE: usize=4096;
const MAX_VALIDITY: u64=366*24*60*60;
const CURATED_ID: &str="giteverything.opencode";
const CAPABILITIES: [&str;3]=["subscribe_events","send_message","cancel_run"];

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum ProfileError {
    CatalogUnavailable, SignatureInvalid, ContextMismatch, ExpiredOrRevoked,
    Selection(super::Error),
}
type Result<T>=std::result::Result<T,ProfileError>;

/// Only a trusted, release-owned catalog loader may construct this value.
/// The loader does not exist in this release. No serde or public constructor.
pub(super) struct TrustedCatalog {
    public_key:[u8;32], signer:&'static str, epoch:u64, minimum_epoch:u64,
    revoked:bool, descriptor_sha:[u8;32], app_release:&'static str,
    os:&'static str, arch:&'static str, provider_version:&'static str,
}

#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Profile {
    schema_version:u32, signer:String, catalog_epoch:u64, profile_id:String,
    provider:String, provider_version:String, app_release:String,
    os:String, arch:String, protocol:u32, capabilities:Vec<String>,
    package_id:String, package_version:String, package_digest:String,
    executable_sha256:String, not_before_unix:u64, not_after_unix:u64,
}

/// Nonserializable, affine authenticated metadata; not a process permit.
/// It has no path, public key, argv, execution or capability-grant accessor.
#[derive(Debug)]
pub(super) struct VerifiedProfile {
    _descriptor_sha:[u8;32], _catalog_epoch:u64, _valid_from:u64, _valid_until:u64, _app_release:String,
}

impl VerifiedProfile {
    pub(super) fn digest(&self)->[u8;32]{self._descriptor_sha}
    pub(super) fn epoch(&self)->u64{self._catalog_epoch}
    pub(super) fn app_release(&self)->&str{&self._app_release}
    pub(super) fn valid_from(&self)->u64{self._valid_from}
    pub(super) fn valid_until(&self)->u64{self._valid_until}
}

fn sha(raw:&[u8])->[u8;32] {
    digest::digest(&digest::SHA256,raw).as_ref().try_into().expect("SHA-256 length")
}
fn hex(bytes:&[u8])->String {bytes.iter().map(|b|format!("{b:02x}")).collect()}
fn message(raw:&[u8])->Result<Vec<u8>> {
    if raw.is_empty()||raw.len()>MAX_PROFILE{return Err(ProfileError::SignatureInvalid)}
    let mut data=Vec::with_capacity(DOMAIN.len()+4+raw.len());
    data.extend_from_slice(DOMAIN);
    data.extend_from_slice(&(raw.len() as u32).to_be_bytes());
    data.extend_from_slice(raw);
    Ok(data)
}
impl TrustedCatalog {
    /// No authoritative release-pinned public key/catalog exists. In
    /// particular no selected path, source-lock claim, package publisher,
    /// renderer config, environment value or peer may provide this root.
    pub(super) fn current()->Result<Self> { Err(ProfileError::CatalogUnavailable) }

    pub(super) fn verify(&self,scope:&ExactScope,executable_sha:[u8;32],raw:&[u8],sig:&[u8],
        now:SystemTime)->Result<VerifiedProfile>{
        if self.revoked||self.epoch==0||self.epoch<self.minimum_epoch{
            return Err(ProfileError::ExpiredOrRevoked);
        }
        if self.public_key==[0;32]||sig.len()!=64{
            return Err(ProfileError::SignatureInvalid);
        }
        let data=message(raw)?;
        signature::UnparsedPublicKey::new(&signature::ED25519,&self.public_key)
            .verify(&data,sig).map_err(|_|ProfileError::SignatureInvalid)?;
        // A valid signature alone is not enough: exact independently pinned
        // catalog descriptor bytes are required, not an arbitrary old grant.
        let observed=sha(raw);
        if observed!=self.descriptor_sha{return Err(ProfileError::ContextMismatch);}
        let p:Profile=serde_json::from_slice(raw).map_err(|_|ProfileError::ContextMismatch)?;
        if p.schema_version!=1||p.signer!=self.signer||p.catalog_epoch!=self.epoch||
            p.profile_id!=CURATED_ID||p.provider!="opencode"||scope.provider!=Provider::OpenCode||
            p.provider_version!=self.provider_version||p.app_release!=self.app_release||
            p.os!=self.os||p.arch!=self.arch||self.os!=std::env::consts::OS||self.arch!=std::env::consts::ARCH||
            p.protocol!=1||!p.capabilities.iter().map(String::as_str).eq(CAPABILITIES)||
            p.package_id!=CURATED_ID||p.package_id!=scope.package.id()||
            scope.package.publisher()!="giteverything"||p.package_version!=scope.package.version()||
            p.package_digest!=scope.package.digest()||p.executable_sha256!=hex(&executable_sha) {
            return Err(ProfileError::ContextMismatch);
        }
        let now=now.duration_since(UNIX_EPOCH).map_err(|_|ProfileError::ExpiredOrRevoked)?.as_secs();
        if p.not_after_unix.checked_sub(p.not_before_unix).is_none_or(|n|n==0||n>MAX_VALIDITY)||
            now<p.not_before_unix||now>=p.not_after_unix{
            return Err(ProfileError::ExpiredOrRevoked);
        }
        Ok(VerifiedProfile{_descriptor_sha:observed,_catalog_epoch:p.catalog_epoch,_valid_from:p.not_before_unix,_valid_until:p.not_after_unix,_app_release:p.app_release})
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use super::super::{tests::{fixture,consent,write_fixture},SelectedExecutable,LaunchReadiness,PackageIdentity};
    use std::time::{Duration,Instant};

    // Synthetic signer only; public key and detached signatures exported by
    // independent Ed25519 fixture generation. No private material in repo.
    const VECTORS:&str=include_str!("signed-profile-test-vectors.json");
    #[derive(Deserialize)]
    struct Vectors {public_key:String,profiles:Vec<Vector>}
    #[derive(Deserialize)]
    struct Vector {os:String,arch:String,kind:String,body:String,signature:String}
    fn decode<const N:usize>(s:&str)->[u8;N] {
        assert_eq!(s.len(),N*2);
        std::array::from_fn(|i|u8::from_str_radix(&s[i*2..i*2+2],16).unwrap())
    }
    fn vector(kind:&str)->(TrustedCatalog,Vec<u8>,[u8;64]) {
        let v:Vectors=serde_json::from_str(VECTORS).unwrap();
        let p=v.profiles.into_iter().find(|p|p.os==std::env::consts::OS&&p.arch==std::env::consts::ARCH&&p.kind==kind)
            .expect("explicit synthetic fixture for supported product target");
        let raw=p.body.into_bytes();
        let pins=TrustedCatalog{public_key:decode(&v.public_key),signer:"synthetic-fixture-only",
            epoch:17,minimum_epoch:17,revoked:false,descriptor_sha:sha(&raw),
            app_release:"0.14.0",os:std::env::consts::OS,arch:std::env::consts::ARCH,
            provider_version:"1.2.3"};
        (pins,raw,decode(&p.signature))
    }
    pub(in crate::extensions::broker::harness_selection) fn current_vector()->(TrustedCatalog,Vec<u8>,[u8;64]) { vector("valid") }
    pub(in crate::extensions::broker::harness_selection) fn make_lease()->(tempfile::TempDir,LaunchReadiness,ExactScope,std::path::PathBuf,Instant) {
        let (temp,mut picker)=fixture(Provider::OpenCode);
        picker.scope.package=PackageIdentity::verified(CURATED_ID.into(),"giteverything".into(),"1.0.0".into(),"a".repeat(64)).unwrap();
        let scope=picker.scope.clone();let path=picker.path.clone();
        let chosen=SelectedExecutable::capture(picker).unwrap();let now=Instant::now();
        let consent=consent(&chosen,now);
        (temp,chosen.approve(consent,now).unwrap(),scope,path,now)
    }
    pub(in crate::extensions::broker::harness_selection) fn clock()->SystemTime{UNIX_EPOCH+Duration::from_secs(1_800_000_100)}
    #[test]
    fn curated_profile_production_catalog_absent_never_grants() {
        let (_temp,mut lease,scope,_,now)=make_lease();let (_,raw,sig)=current_vector();
        assert!(matches!(lease.authenticate_profile(&scope,now,&raw,&sig),Err(ProfileError::CatalogUnavailable)));
        assert_eq!(super::super::external_adapter_readiness(Provider::OpenCode),super::super::ExternalReadiness::NativeSelectionUnavailable);
        assert!(matches!(lease.authenticate_profile(&scope,now,&[],&[]),Err(ProfileError::CatalogUnavailable)));
    }
    #[test]
    fn curated_profile_exact_signed_metadata_is_not_execution_authority() {
        let (_temp,mut lease,scope,_,now)=make_lease();let (pins,raw,sig)=current_vector();
        assert!(lease.verify_profile_with_catalog(&scope,now,&pins,&raw,&sig,clock()).is_ok());
        assert_eq!(lease.check(&scope,now),Ok(super::super::ExternalReadiness::VersionProfileUnverified));
        assert!(matches!(lease.authenticate_profile(&scope,now,&raw,&sig),Err(ProfileError::CatalogUnavailable)));
        // Independently pinned exact source still required despite signature.
        let mut other=pins; other.descriptor_sha=[5;32];
        assert!(matches!(other.verify(&scope,lease.selected.sha,&raw,&sig,clock()),Err(ProfileError::ContextMismatch)));
    }
    #[test]
    fn curated_profile_wrong_key_tamper_length_and_catalog_rollback_deny() {
        let (_temp,lease,scope,_,_)=make_lease();
        let (mut pins,raw,sig)=current_vector();let binary=lease.selected.sha;
        let mut tampered=raw.clone();tampered[0]^=1;
        let mut wrong_sig=sig;wrong_sig[0]^=1;
        for (body,signature) in [(&tampered[..],&sig[..]),(&raw[..],&wrong_sig[..]),(&raw[..],&sig[..63]),(&[][..],&sig[..])]{
            assert!(matches!(pins.verify(&scope,binary,body,signature,clock()),Err(ProfileError::SignatureInvalid)));
        }
        assert!(pins.verify(&scope,binary,&vec![0;MAX_PROFILE+1],&sig,clock()).is_err());
        pins.public_key=[1;32];assert!(matches!(pins.verify(&scope,binary,&raw,&sig,clock()),Err(ProfileError::SignatureInvalid)));
        let (mut pins,_,_)=current_vector();pins.minimum_epoch=18;
        assert!(matches!(pins.verify(&scope,binary,&raw,&sig,clock()),Err(ProfileError::ExpiredOrRevoked)));
        pins.minimum_epoch=17;pins.revoked=true;
        assert!(matches!(pins.verify(&scope,binary,&raw,&sig,clock()),Err(ProfileError::ExpiredOrRevoked)));
    }
    #[test]
    fn curated_profile_signed_identity_cannot_expand_scope_platform_release_or_version() {
        let (_temp,lease,scope,_,_)=make_lease();let binary=lease.selected.sha;
        let (pins,raw,sig)=current_vector();
        assert!(matches!(pins.verify(&scope,[7;32],&raw,&sig,clock()),Err(ProfileError::ContextMismatch)));
        let mut other=scope.clone();other.provider=Provider::Pi;
        assert!(matches!(pins.verify(&other,binary,&raw,&sig,clock()),Err(ProfileError::ContextMismatch)));
        other=scope.clone();other.package=PackageIdentity::verified(CURATED_ID.into(),"giteverything".into(),"1.0.0".into(),"b".repeat(64)).unwrap();
        assert!(matches!(pins.verify(&other,binary,&raw,&sig,clock()),Err(ProfileError::ContextMismatch)));
        for mode in 0..4{let (mut pins,_,_)=current_vector();
            match mode{0=>pins.app_release="9.9.9",1=>pins.os="foreign-os",2=>pins.arch="foreign-arch",_=>pins.provider_version="9.9.9"};
            assert!(matches!(pins.verify(&scope,binary,&raw,&sig,clock()),Err(ProfileError::ContextMismatch)));
        }
        for at in [UNIX_EPOCH+Duration::from_secs(1_799_999_999),UNIX_EPOCH+Duration::from_secs(1_800_000_200)]{
            assert!(matches!(pins.verify(&scope,binary,&raw,&sig,at),Err(ProfileError::ExpiredOrRevoked)));
        }
    }
    #[test]
    fn curated_profile_valid_signature_and_pinned_bytes_cannot_widen_protocol_schema_or_capabilities() {
        let (_temp,lease,scope,_,_)=make_lease();let binary=lease.selected.sha;
        for kind in ["wrong-protocol","extra-capability","duplicate-capability","extra-field","duplicate-field","wrong-epoch","wrong-profile","wrong-signer"]{
            let (pins,body,sig)=vector(kind);
            // Prove these are validly signed, exact pinned independent bytes.
            signature::UnparsedPublicKey::new(&signature::ED25519,&pins.public_key)
                .verify(&message(&body).unwrap(),&sig).unwrap();
            assert_eq!(sha(&body),pins.descriptor_sha);
            assert!(matches!(pins.verify(&scope,binary,&body,&sig,clock()),Err(ProfileError::ContextMismatch)),"{kind}");
        }
    }
    #[test]
    fn curated_profile_rechecks_real_retained_binary_and_consent_before_authentication() {
        let (_temp,mut lease,scope,path,now)=make_lease();let (pins,raw,sig)=current_vector();
        let mut foreign=scope.clone();foreign.provider=Provider::Pi;
        assert!(matches!(lease.verify_profile_with_catalog(&foreign,now,&pins,&raw,&sig,clock()),Err(ProfileError::Selection(super::super::Error::WrongScope))));
        assert!(lease.verify_profile_with_catalog(&scope,now,&pins,&raw,&sig,clock()).is_ok());
        write_fixture(&path,b"tampered executable");
        assert!(matches!(lease.verify_profile_with_catalog(&scope,now,&pins,&raw,&sig,clock()),Err(ProfileError::Selection(_))));
        assert!(matches!(lease.verify_profile_with_catalog(&scope,now,&pins,&raw,&sig,clock()),Err(ProfileError::Selection(super::super::Error::Closed))));
        let (_temp,mut lease,scope,_,now)=make_lease();
        assert!(matches!(lease.verify_profile_with_catalog(&scope,now+Duration::from_secs(31),&pins,&raw,&sig,clock()),Err(ProfileError::Selection(super::super::Error::Expired))));
    }
}
