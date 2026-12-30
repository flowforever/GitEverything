//! Acyclic two-artifact external companion trust. Provider signs its exact
//! profile first; an independently trusted package signer then binds the
//! resulting immutable package + descriptor projection and raw profile hash.
//! No production catalog/key, IPC, prompt, connection, process or secret.
use super::{ExactScope,LaunchReadiness,Provider};
use crate::extensions::registry::{DescriptorObservation,DescriptorQuery,Store};
use ring::{digest,signature};
use serde::Deserialize;
use std::time::{Instant,SystemTime,UNIX_EPOCH};
use uuid::Uuid;

const PROFILE_DOMAIN:&[u8]=b"GitEverything External Harness Provider Profile V2\0";
const BINDING_DOMAIN:&[u8]=b"GitEverything External Harness Package Binding V1\0";
const MAX_ARTIFACT:usize=4096;
const MAX_VALIDITY:u64=366*24*60*60;
const CAPABILITIES:[(&str,&str);3]=[("subscribe_events","subscribeEvents"),("send_message","sendMessage"),("cancel_run","cancelRun")];

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum Error {
    CatalogUnavailable,RegistryUnavailable,Selection(super::Error),InvalidRole,
    SignatureInvalid,PinnedDigestMismatch,SchemaInvalid,ContextMismatch,ExpiredOrRevoked,
    ProtocolMismatch,CapabilityMismatch,ProfileLinkMismatch,PackageBindingMismatch,
    BindingProfileMismatch,ProjectionMismatch,ContributionMismatch,
}
type Result<T>=std::result::Result<T,Error>;

/// Independently reviewed release-owned pins for one signer role. No public
/// constructor, serde, dynamic trust-root override or private key.
mod developer_enrollment;
mod release_catalog;
#[cfg(feature="native-companion-fixture")]
pub(super) mod native_fixture_profile;

struct RolePins<'a>{
    signer:&'a str,key:[u8;32],raw_sha:[u8;32],
    epoch:u64,minimum_epoch:u64,revoked:bool,
}
pub(super) struct TrustedCatalog<'a>{
    provider:RolePins<'a>,package:RolePins<'a>,
    provider_family:Provider,provider_version:&'a str,profile_id:&'a str,
    publisher:&'a str,app_release:&'a str,os:&'a str,arch:&'a str,
}
impl TrustedCatalog<'_>{
    // Legacy unscoped current remains closed: exact provider and actual
    // app-release identity are mandatory for any compiled catalog lookup.
    pub(super) fn current()->Result<Self>{Err(Error::CatalogUnavailable)}
    pub(super) fn current_for(provider:Provider,app_release:&str)->Result<TrustedCatalog<'static>>{release_catalog::current(provider,app_release)}
    fn verify_role_separation(&self)->Result<()>{
        if self.provider.key==self.package.key||self.provider.signer==self.package.signer||
            self.provider.key==[0;32]||self.package.key==[0;32]||self.provider.raw_sha==self.package.raw_sha{
            return Err(Error::InvalidRole);
        }
        if [&self.provider,&self.package].iter().any(|r|r.revoked||r.epoch==0||r.epoch<r.minimum_epoch){
            return Err(Error::ExpiredOrRevoked);
        }
        Ok(())
    }
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct ProviderProfile{
    schema_version:u32,signer:String,catalog_epoch:u64,profile_id:String,
    provider:String,provider_version:String,app_release:String,
    os:String,arch:String,protocol:u32,transport:String,capabilities:Vec<String>,
    executable_sha256:String,not_before_unix:u64,not_after_unix:u64,
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct PackageBinding{
    schema_version:u32,signer:String,catalog_epoch:u64,package_id:String,publisher:String,
    package_version:String,package_digest:String,contribution_id:String,profile_sha256:String,
    descriptor_projection_sha256:String,app_release:String,not_before_unix:u64,not_after_unix:u64,
}
pub(super) struct Artifacts<'a>{
    pub(super) profile:&'a [u8],pub(super) profile_signature:&'a [u8],
    pub(super) binding:&'a [u8],pub(super) binding_signature:&'a [u8],
}
/// Authenticated immutable metadata only. Not a native authority, process
/// token, peer secret, registry grant, executable path, or IPC receipt.
/// A revalidation requires BOTH current native registry epoch identities,
/// never a cached metadata snapshot or a declared profile string.
pub(super) struct VerifiedExternal{
    pub(super) selected:Uuid,pub(super) scope:ExactScope,pub(super) binary_sha:[u8;32],
    pub(super) profile_sha:[u8;32],pub(super) binding_sha:[u8;32],pub(super) provider_epoch:u64,pub(super) package_epoch:u64,
    pub(super) valid_from:u64,pub(super) valid_until:u64,pub(super) observation:DescriptorObservation,
}
impl VerifiedExternal{
    pub(super) fn revalidates(&self,fresh:&Self)->bool{
        self.selected==fresh.selected&&self.scope==fresh.scope&&self.binary_sha==fresh.binary_sha&&
        self.profile_sha==fresh.profile_sha&&self.binding_sha==fresh.binding_sha&&
        self.provider_epoch==fresh.provider_epoch&&self.package_epoch==fresh.package_epoch&&
        self.valid_from==fresh.valid_from&&self.valid_until==fresh.valid_until&&
        self.observation.revalidates(&fresh.observation)
    }
}
fn sha(raw:&[u8])->[u8;32]{digest::digest(&digest::SHA256,raw).as_ref().try_into().expect("SHA256 length")}
fn hex(raw:&[u8])->String{raw.iter().map(|b|format!("{b:02x}")).collect()}
fn signature_message(domain:&[u8],raw:&[u8])->Result<Vec<u8>>{
    if raw.is_empty()||raw.len()>MAX_ARTIFACT{return Err(Error::SignatureInvalid);}
    let mut msg=Vec::with_capacity(domain.len()+4+raw.len());
    msg.extend_from_slice(domain);msg.extend_from_slice(&(raw.len() as u32).to_be_bytes());msg.extend_from_slice(raw);
    Ok(msg)
}
fn verify_signed(role:&RolePins<'_>,domain:&[u8],raw:&[u8],sig:&[u8])->Result<[u8;32]>{
    if role.key==[0;32]||sig.len()!=64{return Err(Error::SignatureInvalid);}
    let msg=signature_message(domain,raw)?;
    signature::UnparsedPublicKey::new(&signature::ED25519,&role.key)
        .verify(&msg,sig).map_err(|_|Error::SignatureInvalid)?;
    let observed=sha(raw);
    if observed!=role.raw_sha{return Err(Error::PinnedDigestMismatch);}
    Ok(observed)
}
fn family(p:Provider)->Option<&'static str>{
    match p{Provider::OpenCode=>Some("opencode"),Provider::Pi=>Some("pi"),_=>None}
}
fn correct_capabilities(wire:&[String],declared:&[String],requested:&[String])->bool{
    // Provider profile is package-independent. Narrower descriptor
    // declarations are legitimate; extra declarations remain inert.
    // Exact requested canonical subset must be in BOTH signed provider
    // profile and the independently signed installed descriptor.
    !wire.is_empty()&&wire.len()<=CAPABILITIES.len()&&
    CAPABILITIES.iter().filter(|(w,_)|wire.iter().any(|v|v.as_str()==*w)).map(|(w,_)|*w)
        .eq(wire.iter().map(String::as_str))&&
    !requested.is_empty()&&requested.len()<=CAPABILITIES.len()&&
    CAPABILITIES.iter().filter(|(w,_)|requested.iter().any(|v|v.as_str()==*w)).map(|(w,_)|*w)
        .eq(requested.iter().map(String::as_str))&&
    requested.iter().all(|r|wire.contains(r)&&CAPABILITIES.iter().any(|(w,m)|r.as_str()==*w&&declared.iter().any(|d|d.as_str()==*m)))
}
fn valid_interval(from:u64,until:u64,now:u64)->bool{
    until.checked_sub(from).is_some_and(|width|width>0&&width<=MAX_VALIDITY)&&from<=now&&now<until
}
impl TrustedCatalog<'_>{
    pub(super) fn verify(&self,selected:Uuid,scope:&ExactScope,binary_sha:[u8;32],observation:DescriptorObservation,
        artifacts:&Artifacts<'_>,wall:SystemTime)->Result<VerifiedExternal>{
        self.verify_role_separation()?;
        let profile_sha=verify_signed(&self.provider,PROFILE_DOMAIN,artifacts.profile,artifacts.profile_signature)?;
        let binding_sha=verify_signed(&self.package,BINDING_DOMAIN,artifacts.binding,artifacts.binding_signature)?;
        let profile:ProviderProfile=serde_json::from_slice(artifacts.profile).map_err(|_|Error::SchemaInvalid)?;
        let binding:PackageBinding=serde_json::from_slice(artifacts.binding).map_err(|_|Error::SchemaInvalid)?;
        let adapter=observation.adapter();
        let package=observation.package();
        let expected_provider=family(self.provider_family).ok_or(Error::ContextMismatch)?;
        if profile.schema_version!=2||profile.signer!=self.provider.signer||profile.catalog_epoch!=self.provider.epoch||
            profile.profile_id!=self.profile_id||profile.provider!=expected_provider||scope.provider!=self.provider_family||
            profile.provider_version!=self.provider_version||profile.provider_version!=adapter.provider_version||
            profile.provider!=adapter.provider||profile.app_release!=self.app_release||profile.app_release!=observation.app_release()||
            profile.os!=self.os||profile.arch!=self.arch||self.os!=std::env::consts::OS||self.arch!=std::env::consts::ARCH||
            profile.executable_sha256!=hex(&binary_sha)||&scope.package!=package{
            return Err(Error::ContextMismatch);
        }
        if profile.protocol!=1||profile.protocol!=adapter.protocol_version||profile.transport!="local-companion"||
            profile.transport!=adapter.transport{return Err(Error::ProtocolMismatch);}
        if !correct_capabilities(&profile.capabilities,&adapter.capabilities,observation.requested()){
            return Err(Error::CapabilityMismatch);
        }
        if observation.declared_profile_sha()!=hex(&profile_sha){return Err(Error::ProfileLinkMismatch);}
        // Provider profile is acyclic: it contains no package fields.
        // Package signer binds the final full snapshot independently, after
        // the descriptor references the raw signed provider profile.
        if binding.schema_version!=1||binding.signer!=self.package.signer||binding.catalog_epoch!=self.package.epoch||
            binding.app_release!=self.app_release||binding.app_release!=observation.app_release(){
            return Err(Error::ContextMismatch);
        }
        if binding.publisher!=self.publisher||binding.publisher!=package.publisher()||
            binding.package_id!=package.id()||binding.package_version!=package.version()||
            binding.package_digest!=package.digest(){return Err(Error::PackageBindingMismatch);}
        if binding.contribution_id!=adapter.id{return Err(Error::ContributionMismatch);}
        if binding.profile_sha256!=hex(&profile_sha){return Err(Error::BindingProfileMismatch);}
        if binding.descriptor_projection_sha256!=hex(&observation.projection_sha()){return Err(Error::ProjectionMismatch);}
        let now=wall.duration_since(UNIX_EPOCH).map_err(|_|Error::ExpiredOrRevoked)?.as_secs();
        if !valid_interval(profile.not_before_unix,profile.not_after_unix,now)||
            !valid_interval(binding.not_before_unix,binding.not_after_unix,now){
            return Err(Error::ExpiredOrRevoked);
        }
        let valid_from=profile.not_before_unix.max(binding.not_before_unix);
        let valid_until=profile.not_after_unix.min(binding.not_after_unix);
        if !valid_interval(valid_from,valid_until,now){return Err(Error::ExpiredOrRevoked);}
        Ok(VerifiedExternal{selected,scope:scope.clone(),binary_sha,profile_sha,binding_sha,
            provider_epoch:profile.catalog_epoch,package_epoch:binding.catalog_epoch,
            valid_from,valid_until,observation})
    }
}
impl LaunchReadiness{
    /// This is the real host-only integration entry. The current release
    /// catalog is unavailable, and the retained native picker/consent is
    /// itself closed in production. Even an installed descriptor with the
    /// exact two artifacts cannot make this build connect or execute.
    pub(super) fn authenticate_external_artifacts(&mut self,store:&Store,query:&DescriptorQuery<'_>,
        scope:&ExactScope,now:Instant,artifacts:&Artifacts<'_>)->Result<VerifiedExternal>{
        self.check(scope,now).map_err(Error::Selection)?;
        store.with_current_harness_descriptor(query,|observation|Ok(
            TrustedCatalog::current_for(scope.provider,observation.app_release()).and_then(|catalog|
                catalog.verify(self.selected.id,&self.selected.scope,self.selected.sha,observation,artifacts,SystemTime::now()))
        )).map_err(|_|Error::RegistryUnavailable)?
    }
    #[cfg(test)]
    // Fixture verification binds independent catalog, artifacts, scope and both clocks.
    #[allow(clippy::too_many_arguments)]
    fn verify_external_test_catalog(&mut self,store:&Store,query:&DescriptorQuery<'_>,scope:&ExactScope,
        now:Instant,catalog:&TrustedCatalog<'_>,artifacts:&Artifacts<'_>,wall:SystemTime)->Result<VerifiedExternal>{
        self.check(scope,now).map_err(Error::Selection)?;
        store.with_current_harness_descriptor(query,|observation|Ok(
            catalog.verify(self.selected.id,&self.selected.scope,self.selected.sha,observation,artifacts,wall)
        )).map_err(|_|Error::RegistryUnavailable)?
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use super::super::{PackageIdentity,SelectedExecutable,tests::{fixture,consent,write_fixture}};
    use std::{fs,path::PathBuf,time::Duration};

    // Independent public keys and detached signatures only. No private key
    // or production trust root exists in this fixture or the release.
    const VECTORS:&str=include_str!("external-trust-test-vectors.json");
    #[derive(Deserialize)]
    #[serde(rename_all="camelCase")]
    struct Data{provider_public_key:String,package_public_key:String,vectors:Vec<Vector>,negative_vectors:Vec<Negative>}
    #[derive(Clone,Deserialize)]
    #[serde(rename_all="camelCase")]
    struct Vector{os:String,arch:String,provider:String,profile_body:String,profile_signature:String,
        profile_sha256:String,manifest_body:String,package_digest:String,projection_sha256:String,
        binding_body:String,binding_signature:String,binding_sha256:String}
    #[derive(Deserialize)]
    struct Negative{os:String,arch:String,provider:String,role:String,kind:String,body:String,signature:String,sha256:String}
    fn data()->Data{serde_json::from_str(VECTORS).unwrap()}
    fn decode<const N:usize>(s:&str)->[u8;N]{
        assert_eq!(s.len(),2*N);std::array::from_fn(|i|u8::from_str_radix(&s[i*2..i*2+2],16).unwrap())
    }
    fn clock()->SystemTime{UNIX_EPOCH+Duration::from_secs(1_800_001_000)}
    fn target(v:&Vector,p:Provider)->bool{v.os==std::env::consts::OS&&v.arch==std::env::consts::ARCH&&Some(v.provider.as_str())==family(p)}
    fn query<'a>(v:&'a Vector,requested:&'a [String])->DescriptorQuery<'a>{
        DescriptorQuery{id:"example.companion",publisher:"example",version:"1.0.0",package_digest:&v.package_digest,
            contribution:"adapter",provider:&v.provider,provider_version:"1.2.3",declared_profile_sha:&v.profile_sha256,
            app_release:"1.0.0-preview.1",requested}
    }
    struct Fixture{
        _temp:tempfile::TempDir,source:PathBuf,path:PathBuf,store:Store,scope:ExactScope,
        lease:LaunchReadiness,now:Instant,v:Vector,catalog:TrustedCatalog<'static>,
        profile_sig:[u8;64],binding_sig:[u8;64],requested:Vec<String>,
    }
    impl Fixture{
        fn new(provider:Provider)->Self{
            let d=data();let v=d.vectors.into_iter().find(|v|target(v,provider)).expect("exact target fixture");
            let (temp,mut picker)=fixture(provider);let root=fs::canonicalize(temp.path()).unwrap();
            let source=root.join("external-descriptor");fs::create_dir(&source).unwrap();
            fs::write(source.join("manifest.json"),v.manifest_body.as_bytes()).unwrap();
            let store=Store::new(root.join("external-data"),"0.14.0".into(),"1.0.0-preview.1".into());
            store.set_dev_mode(true).unwrap();
            let preview=serde_json::to_value(store.preview(&source).unwrap()).unwrap();
            assert_eq!(preview["digest"],v.package_digest.as_str());
            store.install(&source,Some(&v.package_digest)).unwrap();
            picker.scope.package=PackageIdentity::verified("example.companion".into(),"example".into(),"1.0.0".into(),v.package_digest.clone()).unwrap();
            let scope=picker.scope.clone();let path=picker.path.clone();
            let selected=SelectedExecutable::capture(picker).unwrap();let now=Instant::now();
            let consent=consent(&selected,now);let lease=selected.approve(consent,now).unwrap();
            let catalog=TrustedCatalog{
                provider:RolePins{signer:"synthetic-provider-fixture-only",key:decode(&d.provider_public_key),
                    raw_sha:decode(&v.profile_sha256),epoch:17,minimum_epoch:17,revoked:false},
                package:RolePins{signer:"synthetic-package-fixture-only",key:decode(&d.package_public_key),
                    raw_sha:decode(&v.binding_sha256),epoch:29,minimum_epoch:29,revoked:false},
                provider_family:provider,provider_version:"1.2.3",profile_id:"example.provider-profile",
                publisher:"example",app_release:"1.0.0-preview.1",os:std::env::consts::OS,arch:std::env::consts::ARCH,
            };
            let profile_sig=decode(&v.profile_signature);let binding_sig=decode(&v.binding_signature);
            Self{_temp:temp,source,path,store,scope,lease,now,v,catalog,profile_sig,binding_sig,
                requested:vec!["subscribe_events".into(),"cancel_run".into()]}
        }
        fn verify(&mut self,wall:SystemTime)->Result<VerifiedExternal>{
            let q=query(&self.v,&self.requested);
            let a=Artifacts{profile:self.v.profile_body.as_bytes(),profile_signature:&self.profile_sig,
                binding:self.v.binding_body.as_bytes(),binding_signature:&self.binding_sig};
            self.lease.verify_external_test_catalog(&self.store,&q,&self.scope,self.now,&self.catalog,&a,wall)
        }
        fn production(&mut self)->Result<VerifiedExternal>{
            let q=query(&self.v,&self.requested);
            let a=Artifacts{profile:self.v.profile_body.as_bytes(),profile_signature:&self.profile_sig,
                binding:self.v.binding_body.as_bytes(),binding_signature:&self.binding_sig};
            self.lease.authenticate_external_artifacts(&self.store,&q,&self.scope,self.now,&a)
        }
    }
    #[test]
    fn external_trust_exact_two_artifact_registry_and_retained_executable_metadata_all_families(){
        for provider in [Provider::OpenCode,Provider::Pi]{
            let mut f=Fixture::new(provider);
            let proof=f.verify(clock()).unwrap();
            assert_eq!(proof.profile_sha,decode::<32>(&f.v.profile_sha256));
            assert_eq!(proof.binding_sha,decode::<32>(&f.v.binding_sha256));
            assert_eq!(proof.observation.projection_sha(),decode::<32>(&f.v.projection_sha256));
            assert_eq!(proof.observation.package().digest(),f.v.package_digest);
            assert_eq!((proof.provider_epoch,proof.package_epoch),(17,29));
            assert_eq!((proof.valid_from,proof.valid_until),(1_800_000_100,1_800_002_000));
            // Read-only observation without epochs is not a revalidation
            // lease and actual production cannot use the fixture signer.
            assert!(!proof.revalidates(&f.verify(clock()).unwrap()));
            assert!(matches!(f.production(),Err(Error::CatalogUnavailable)));
            let q=query(&f.v,&f.requested);
            assert_eq!(super::super::native_approval::require_current_descriptor_authority(&f.store,&q),Err("profile-binding-unavailable"));
            let artifacts=Artifacts{profile:f.v.profile_body.as_bytes(),profile_signature:&f.profile_sig,
                binding:f.v.binding_body.as_bytes(),binding_signature:&f.binding_sig};
            assert_eq!(super::super::native_approval::require_external_consent_authority(
                &mut f.lease,&f.store,&q,&f.scope,f.now,&artifacts),Err("catalog-unavailable"));
        }
    }
    #[test]
    fn external_trust_capability_intersection_allows_narrower_declaration_never_expansion(){
        let labels=|vs:&[&str]|vs.iter().map(|v|v.to_string()).collect::<Vec<_>>();
        let wire=labels(&["subscribe_events","send_message","cancel_run"]);
        let declared=labels(&["subscribeEvents","review"]);
        assert!(correct_capabilities(&wire,&declared,&labels(&["subscribe_events"])));
        assert!(!correct_capabilities(&wire,&declared,&labels(&["send_message"])));
        assert!(!correct_capabilities(&wire,&declared,&labels(&["review"])));
        let wire=labels(&["subscribe_events"]);
        let declared=labels(&["sendMessage","subscribeEvents"]);
        assert!(correct_capabilities(&wire,&declared,&labels(&["subscribe_events"])));
        assert!(!correct_capabilities(&wire,&declared,&labels(&["send_message"])));
        assert!(!correct_capabilities(&wire,&declared,&labels(&["subscribe_events","subscribe_events"])));
        assert!(!correct_capabilities(&wire,&declared,&[]));
    }
    #[test]
    fn external_trust_rejects_role_swap_shared_keys_domains_tamper_and_wrong_pins(){
        {
            let mut f=Fixture::new(Provider::OpenCode);
            f.catalog.package.key=f.catalog.provider.key;
            assert!(matches!(f.verify(clock()),Err(Error::InvalidRole)));
        }
        {
            let mut f=Fixture::new(Provider::OpenCode);
            f.catalog.package.signer=f.catalog.provider.signer;
            assert!(matches!(f.verify(clock()),Err(Error::InvalidRole)));
        }
        for mode in 0..5{
            let mut f=Fixture::new(Provider::OpenCode);
            match mode{0=>std::mem::swap(&mut f.profile_sig,&mut f.binding_sig),1=>f.catalog.provider.key=[1;32],
                2=>f.v.profile_body.push(' '),3=>f.v.binding_body.push(' '),_=>f.binding_sig[0]^=1}
            assert!(matches!(f.verify(clock()),Err(Error::SignatureInvalid)));
        }
        for role in 0..2{
            let mut f=Fixture::new(Provider::OpenCode);
            if role==0{f.catalog.provider.raw_sha=[1;32];}else{f.catalog.package.raw_sha=[1;32];}
            assert!(matches!(f.verify(clock()),Err(Error::PinnedDigestMismatch)));
        }
        let f=Fixture::new(Provider::OpenCode);
        assert!(verify_signed(&f.catalog.provider,BINDING_DOMAIN,f.v.profile_body.as_bytes(),&f.profile_sig).is_err());
        assert!(verify_signed(&f.catalog.package,PROFILE_DOMAIN,f.v.binding_body.as_bytes(),&f.binding_sig).is_err());
        assert!(verify_signed(&f.catalog.provider,PROFILE_DOMAIN,&[],&f.profile_sig).is_err());
        assert!(verify_signed(&f.catalog.provider,PROFILE_DOMAIN,&vec![0;MAX_ARTIFACT+1],&f.profile_sig).is_err());
        assert!(verify_signed(&f.catalog.provider,PROFILE_DOMAIN,f.v.profile_body.as_bytes(),&f.profile_sig[..63]).is_err());
    }
    #[test]
    fn external_trust_valid_signatures_cannot_expand_profile_or_detached_package_binding(){
        let d=data();let negatives=d.negative_vectors.into_iter().filter(|n|n.os==std::env::consts::OS&&
            n.arch==std::env::consts::ARCH&&n.provider=="opencode").collect::<Vec<_>>();
        assert_eq!(negatives.len(),10);
        for n in negatives{
            let mut f=Fixture::new(Provider::OpenCode);
            let sig=decode::<64>(&n.signature);
            let domain=if n.role=="profile"{PROFILE_DOMAIN}else{BINDING_DOMAIN};
            let role=if n.role=="profile"{&mut f.catalog.provider}else{&mut f.catalog.package};
            role.raw_sha=decode(&n.sha256);
            // Prove each intentionally invalid policy record has a valid
            // detached signature under its correct independent role key
            // and independently pinned exact raw bytes.
            assert_eq!(verify_signed(role,domain,n.body.as_bytes(),&sig).unwrap(),decode::<32>(&n.sha256));
            let expected=match n.kind.as_str(){
                "profile-circular-package-digest"|"profile-duplicate-key"=>Error::SchemaInvalid,
                "profile-expanded-capability"=>Error::CapabilityMismatch,
                "profile-wrong-protocol"=>Error::ProtocolMismatch,
                "binding-foreign-package"|"binding-wrong-package-digest"=>Error::PackageBindingMismatch,
                "binding-wrong-projection"=>Error::ProjectionMismatch,
                "binding-wrong-profile"=>Error::BindingProfileMismatch,
                "binding-wrong-contribution"=>Error::ContributionMismatch,
                "binding-expiry"=>Error::ExpiredOrRevoked,
                _=>panic!("unexpected signed negative {}",n.kind),
            };
            if n.role=="profile"{f.v.profile_body=n.body;f.profile_sig=sig;}else{f.v.binding_body=n.body;f.binding_sig=sig;}
            assert!(matches!(f.verify(clock()),Err(e) if e==expected),"{}",n.kind);
        }
    }
    #[test]
    fn external_trust_independent_catalog_epochs_revocation_and_validity_intersection(){
        for mode in 0..4{
            let mut f=Fixture::new(Provider::OpenCode);
            match mode{0=>f.catalog.provider.minimum_epoch=18,1=>f.catalog.package.minimum_epoch=30,
                2=>f.catalog.provider.revoked=true,_=>f.catalog.package.revoked=true}
            assert!(matches!(f.verify(clock()),Err(Error::ExpiredOrRevoked)));
        }
        for seconds in [1_799_999_999,1_800_000_050,1_800_002_000,1_800_003_000]{
            let mut f=Fixture::new(Provider::OpenCode);
            assert!(matches!(f.verify(UNIX_EPOCH+Duration::from_secs(seconds)),Err(Error::ExpiredOrRevoked)));
        }
    }
    #[test]
    fn external_trust_foreign_provider_platform_installed_digest_and_requested_capabilities_deny(){
        for mode in 0..5{
            let mut f=Fixture::new(Provider::OpenCode);
            match mode{0=>f.catalog.provider_family=Provider::Pi,1=>f.catalog.os="foreign-os",
                2=>f.catalog.arch="foreign-arch",3=>f.catalog.app_release="foreign-release",_=>f.catalog.publisher="foreign"}
            assert!(matches!(f.verify(clock()),Err(Error::ContextMismatch|Error::PackageBindingMismatch)));
        }
        let mut f=Fixture::new(Provider::OpenCode);f.requested=vec!["host_command".into()];
        assert!(matches!(f.verify(clock()),Err(Error::RegistryUnavailable)));
        let mut f=Fixture::new(Provider::OpenCode);f.v.package_digest="0".repeat(64);
        assert!(matches!(f.verify(clock()),Err(Error::RegistryUnavailable)));
        let mut f=Fixture::new(Provider::OpenCode);f.v.profile_sha256="0".repeat(64);
        assert!(matches!(f.verify(clock()),Err(Error::RegistryUnavailable)));
    }
    #[test]
    fn external_trust_real_descriptor_epochs_revoke_uninstall_reinstall_and_dev_change(){
        let mut f=Fixture::new(Provider::OpenCode);
        f.store.initialize_fixture_descriptor_epochs().unwrap();
        let original=f.verify(clock()).unwrap();
        assert!(original.revalidates(&f.verify(clock()).unwrap()));
        f.store.set_dev_mode(true).unwrap();
        let next=f.verify(clock()).unwrap();assert!(!original.revalidates(&next));
        f.store.uninstall_descriptor("example.companion","1.0.0",&f.v.package_digest).unwrap();
        assert!(matches!(f.verify(clock()),Err(Error::RegistryUnavailable)));
        f.store.install(&f.source,Some(&f.v.package_digest)).unwrap();
        let after=f.verify(clock()).unwrap();assert!(!next.revalidates(&after));
        f.store.set_dev_mode(false).unwrap();
        assert!(matches!(f.verify(clock()),Err(Error::RegistryUnavailable)));
        f.store.set_dev_mode(true).unwrap();
        assert!(!after.revalidates(&f.verify(clock()).unwrap()));
    }
    #[test]
    fn external_trust_native_consent_real_authenticated_peer_exact_binding_or_denial(){
        use super::super::native_approval::{Error as ApprovalError,external_slot::{ExternalSlot,NativeContext}};
        for mode in 0..4{
            let mut f=Fixture::new(Provider::OpenCode);
            f.requested=vec!["subscribe_events".into(),"send_message".into(),"cancel_run".into()];
            f.store.initialize_fixture_descriptor_epochs().unwrap();
            let proof=f.verify(clock()).unwrap();
            let context=NativeContext::fixture(f.scope.clone(),f.requested.clone());let current=context.fixture_copy();
            let slot=ExternalSlot::new();
            let (id,text)=slot.reserve(context,f.lease,proof,f.now,clock()).unwrap();
            assert!(text.contains(&f.v.profile_sha256)&&text.contains(&f.v.binding_sha256)&&text.contains(&f.v.package_digest));
            let q=query(&f.v,&f.requested);
            let artifacts=Artifacts{profile:f.v.profile_body.as_bytes(),profile_signature:&f.profile_sig,
                binding:f.v.binding_body.as_bytes(),binding_signature:&f.binding_sig};
            assert!(matches!(slot.consume_current(id,current.fixture_copy(),&f.store,&q,&f.catalog,&artifacts,f.now,clock()),Err(ApprovalError::Denied)));
            // Synthetic explicit native decision seam only; real UI and
            // authoritative production context remain unavailable.
            slot.decision(id,true,f.now).unwrap();
            let consent=slot.consume_current(id,current.fixture_copy(),&f.store,&q,&f.catalog,&artifacts,f.now,clock()).unwrap();
            assert!(matches!(slot.consume_current(id,current,&f.store,&q,&f.catalog,&artifacts,f.now,clock()),Err(ApprovalError::Closed)));
            super::super::super::harness_process::verified_external_companion_fixture(consent,mode);
        }
    }
    #[test]
    fn external_trust_native_consent_revocation_registry_or_foreign_context_never_obtains_peer(){
        use super::super::native_approval::{Error as ApprovalError,external_slot::{ExternalSlot,NativeContext}};
        for mode in 0..3{
            let mut f=Fixture::new(Provider::OpenCode);
            f.store.initialize_fixture_descriptor_epochs().unwrap();
            let proof=f.verify(clock()).unwrap();
            let context=NativeContext::fixture(f.scope.clone(),f.requested.clone());let current=context.fixture_copy();
            let slot=ExternalSlot::new();let (id,_)=slot.reserve(context,f.lease,proof,f.now,clock()).unwrap();
            slot.decision(id,true,f.now).unwrap();
            let q=query(&f.v,&f.requested);
            let artifacts=Artifacts{profile:f.v.profile_body.as_bytes(),profile_signature:&f.profile_sig,
                binding:f.v.binding_body.as_bytes(),binding_signature:&f.binding_sig};
            match mode{
                0=>{slot.revoke(id).unwrap();assert_eq!(slot.decision(id,true,f.now),Err(ApprovalError::Closed));},
                1=>{f.store.set_dev_mode(true).unwrap();},
                _=>{
                    let foreign=NativeContext::fixture(f.scope.clone(),f.requested.clone());
                    assert!(matches!(slot.consume_current(id,foreign,&f.store,&q,&f.catalog,&artifacts,f.now,clock()),Err(ApprovalError::WrongScope)));
                    slot.revoke(id).unwrap();
                },
            }
            assert!(matches!(slot.consume_current(id,current,&f.store,&q,&f.catalog,&artifacts,f.now,clock()),
                Err(ApprovalError::Closed|ApprovalError::IdentityChanged)));
        }
    }
    #[test]
    fn external_trust_same_bytes_other_selection_and_rotation_never_revalidate(){
        let mut f=Fixture::new(Provider::OpenCode);f.store.initialize_fixture_descriptor_epochs().unwrap();
        let before=f.verify(clock()).unwrap();
        let mut other=Fixture::new(Provider::OpenCode);other.store.initialize_fixture_descriptor_epochs().unwrap();
        assert!(!before.revalidates(&other.verify(clock()).unwrap()));
        fs::rename(&f.path,f.path.with_file_name("old")).unwrap();
        write_fixture(&f.path,b"synthetic opaque executable bytes");
        assert!(matches!(f.verify(clock()),Err(Error::Selection(_))));
        assert!(matches!(f.verify(clock()),Err(Error::Selection(super::super::Error::Closed))));
    }
    fn developer_candidate(f:&Fixture)->developer_enrollment::Candidate{
        let a=Artifacts{profile:f.v.profile_body.as_bytes(),profile_signature:&f.profile_sig,
            binding:f.v.binding_body.as_bytes(),binding_signature:&f.binding_sig};
        developer_enrollment::Candidate::new(f.catalog.provider.key,f.catalog.package.key,&a).unwrap()
    }
    fn developer_host()->super::super::host_context::HostContexts{
        let h=super::super::host_context::HostContexts::default();
        h.fixture_open_window();h
    }
    #[test]
    fn developer_enrollment_exact_native_decision_once_never_release_catalog(){
        use super::developer_enrollment::{EnrollmentSlot,Error as E};
        let f=Fixture::new(Provider::OpenCode);f.store.initialize_fixture_descriptor_epochs().unwrap();
        let candidate=developer_candidate(&f);let host=developer_host();let foreign=developer_host();let slot=EnrollmentSlot::new();
        let q=query(&f.v,&f.requested);
        let (id,text)=slot.reserve(&host,candidate,f.lease,&f.store,&q,&f.scope,f.now,clock()).unwrap();
        assert!(text.contains(&hex(&sha(&f.catalog.provider.key)))&&text.contains(&hex(&sha(&f.catalog.package.key)))&&
            text.contains(&f.v.profile_sha256)&&text.contains(&f.v.binding_sha256)&&text.contains(&f.v.package_digest));
        assert!(matches!(slot.consume(id,&host,&f.store,&q,&f.scope,f.now,clock()),Err(E::Denied)));
        assert_eq!(slot.decision(id,&foreign,true,f.now),Err(E::Closed));
        slot.decision(id,&host,true,f.now).unwrap();
        assert!(matches!(slot.consume(id,&foreign,&f.store,&q,&f.scope,f.now,clock()),Err(E::Closed)));
        assert!(slot.consume(id,&host,&f.store,&q,&f.scope,f.now,clock()).is_ok());
        assert!(matches!(slot.consume(id,&host,&f.store,&q,&f.scope,f.now,clock()),Err(E::Closed)));
        assert!(matches!(TrustedCatalog::current(),Err(Error::CatalogUnavailable)));
    }
    #[test]
    fn developer_enrollment_revocation_expiry_registry_epoch_and_no_epoch_deny(){
        use super::developer_enrollment::{EnrollmentSlot,Error as E};
        for mode in 0..4{
            let f=Fixture::new(Provider::OpenCode);
            if mode!=3{f.store.initialize_fixture_descriptor_epochs().unwrap();}
            let candidate=developer_candidate(&f);let host=developer_host();let slot=EnrollmentSlot::new();
            let q=query(&f.v,&f.requested);
            let result=slot.reserve(&host,candidate,f.lease,&f.store,&q,&f.scope,f.now,clock());
            if mode==3{assert!(matches!(result,Err(E::Registry)));continue}
            let (id,_)=result.unwrap();slot.decision(id,&host,true,f.now).unwrap();
            let later=if mode==1{f.now+Duration::from_secs(121)}else{f.now};
            if mode==0{slot.revoke(id,&host).unwrap();}
            if mode==2{f.store.set_dev_mode(false).unwrap();f.store.set_dev_mode(true).unwrap();}
            assert!(matches!(slot.consume(id,&host,&f.store,&q,&f.scope,later,clock()),
                Err(E::Closed|E::Expired|E::Registry)));
            assert!(matches!(slot.consume(id,&host,&f.store,&q,&f.scope,f.now,clock()),Err(E::Closed)));
        }
    }
    #[test]
    fn developer_enrollment_distinct_keys_and_immutable_candidate_artifacts(){
        use super::developer_enrollment::{Candidate,EnrollmentSlot,Error as E};
        let mut f=Fixture::new(Provider::OpenCode);f.store.initialize_fixture_descriptor_epochs().unwrap();
        let a=Artifacts{profile:f.v.profile_body.as_bytes(),profile_signature:&f.profile_sig,
            binding:f.v.binding_body.as_bytes(),binding_signature:&f.binding_sig};
        assert!(matches!(Candidate::new(f.catalog.provider.key,f.catalog.provider.key,&a),Err(E::Invalid)));
        assert!(matches!(Candidate::new(f.catalog.package.key,f.catalog.provider.key,&a),Err(E::Trust(_))));
        let c=developer_candidate(&f);f.binding_sig[0]^=1;
        let host=developer_host();let slot=EnrollmentSlot::new();let q=query(&f.v,&f.requested);
        let (id,_)=slot.reserve(&host,c,f.lease,&f.store,&q,&f.scope,f.now,clock()).unwrap();
        slot.decision(id,&host,true,f.now).unwrap();
        assert!(slot.consume(id,&host,&f.store,&q,&f.scope,f.now,clock()).is_ok());
    }

    #[test]
    fn external_trust_verified_adapter_transaction_joins_actual_two_signed_fixture_artifacts(){
        use ring::{rand::SystemRandom,signature::{Ed25519KeyPair,KeyPair}};
        use super::super::native_approval::external_slot::{ExternalSlot,NativeContext};
        for (provider,version) in [(Provider::Pi,"1.12.0"),(Provider::OpenCode,"2.3.2")]{
            let original=data().vectors.into_iter().find(|v|target(v,provider)).unwrap();
            let (temp,mut picker)=fixture(provider);
            let root=fs::canonicalize(temp.path()).unwrap();
            let source=root.join("version-pinned-descriptor");fs::create_dir(&source).unwrap();
            let key=||{let pkcs8=Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap()};
            let provider_key=key();let package_key=key();
            let mut profile:serde_json::Value=serde_json::from_str(&original.profile_body).unwrap();
            profile["providerVersion"]=serde_json::json!(version);
            let profile_raw=serde_json::to_vec(&profile).unwrap();
            let profile_sha=hex(&sha(&profile_raw));
            let profile_sig=provider_key.sign(&signature_message(PROFILE_DOMAIN,&profile_raw).unwrap());
            let mut manifest:serde_json::Value=serde_json::from_str(&original.manifest_body).unwrap();
            manifest["contributes"]["agentAdapters"][0]["providerVersion"]=serde_json::json!(version);
            manifest["contributes"]["agentAdapters"][0]["declaredProfileSha256"]=serde_json::json!(profile_sha);
            fs::write(source.join("manifest.json"),serde_json::to_vec(&manifest).unwrap()).unwrap();
            let store=Store::new(root.join("adapter-test-data"),"0.14.0".into(),"1.0.0-preview.1".into());
            store.set_dev_mode(true).unwrap();
            let preview=serde_json::to_value(store.preview(&source).unwrap()).unwrap();
            let package_digest=preview["digest"].as_str().unwrap().to_string();
            store.install(&source,Some(&package_digest)).unwrap();
            store.initialize_fixture_descriptor_epochs().unwrap();
            picker.scope.package=PackageIdentity::verified("example.companion".into(),"example".into(),"1.0.0".into(),package_digest.clone()).unwrap();
            let requested=vec!["subscribe_events".into(),"send_message".into(),"cancel_run".into()];
            let query=DescriptorQuery{id:"example.companion",publisher:"example",version:"1.0.0",package_digest:&package_digest,
                contribution:"adapter",provider:family(provider).unwrap(),provider_version:version,declared_profile_sha:&profile_sha,
                app_release:"1.0.0-preview.1",requested:&requested};
            let projection=store.with_current_harness_descriptor(&query,|observation|Ok(observation.projection_sha())).unwrap();
            let mut binding:serde_json::Value=serde_json::from_str(&original.binding_body).unwrap();
            binding["packageDigest"]=serde_json::json!(package_digest);
            binding["profileSha256"]=serde_json::json!(profile_sha);
            binding["descriptorProjectionSha256"]=serde_json::json!(hex(&projection));
            let binding_raw=serde_json::to_vec(&binding).unwrap();
            let binding_sig=package_key.sign(&signature_message(BINDING_DOMAIN,&binding_raw).unwrap());
            let catalog=TrustedCatalog{
                provider:RolePins{signer:"synthetic-provider-fixture-only",key:provider_key.public_key().as_ref().try_into().unwrap(),
                    raw_sha:sha(&profile_raw),epoch:17,minimum_epoch:17,revoked:false},
                package:RolePins{signer:"synthetic-package-fixture-only",key:package_key.public_key().as_ref().try_into().unwrap(),
                    raw_sha:sha(&binding_raw),epoch:29,minimum_epoch:29,revoked:false},
                provider_family:provider,provider_version:version,profile_id:"example.provider-profile",
                publisher:"example",app_release:"1.0.0-preview.1",os:std::env::consts::OS,arch:std::env::consts::ARCH,
            };
            let artifacts=Artifacts{profile:&profile_raw,profile_signature:profile_sig.as_ref(),
                binding:&binding_raw,binding_signature:binding_sig.as_ref()};
            let scope=picker.scope.clone();
            let selected=SelectedExecutable::capture(picker).unwrap();let now=Instant::now();
            let permit=consent(&selected,now);let mut lease=selected.approve(permit,now).unwrap();
            let proof=lease.verify_external_test_catalog(&store,&query,&scope,now,&catalog,&artifacts,clock()).unwrap();
            let context=NativeContext::fixture(scope,requested.clone());let current=context.fixture_copy();let slot=ExternalSlot::new();
            let (id,_)=slot.reserve(context,lease,proof,now,clock()).unwrap();
            slot.decision(id,true,now).unwrap();
            let mut receipt=slot.consume_current(id,current.fixture_copy(),&store,&query,&catalog,&artifacts,now,clock()).unwrap();
            // The actual signed profile and exact retained native consent
            // reach the version-specific transaction metadata, but fixture
            // keys do not produce an OS transport or production authority.
            assert!(receipt.test_adapter_metadata_join(&current,&store,&query,&artifacts,now,clock()));
            assert!(matches!(TrustedCatalog::current(),Err(Error::CatalogUnavailable)));
        }
    }

}
