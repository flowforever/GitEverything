//! Fixture-only dynamic independent Ed25519 signers. No keys persist or
//! become release authority. Generated exact synthetic executable pin.
use super::{Artifacts,RolePins,TrustedCatalog,Provider,signature_message,PROFILE_DOMAIN,BINDING_DOMAIN,sha,hex};
use crate::extensions::registry::{Store,DescriptorQuery};
use ring::{rand::SystemRandom,signature::{Ed25519KeyPair,KeyPair}};
use serde_json::json;
use std::{path::Path,time::{SystemTime,UNIX_EPOCH}};
pub(in crate::extensions::broker::harness_selection) struct SignedFixture{
    pub package_digest:String,pub profile_sha:String,
    pub requested:Vec<String>,profile:Vec<u8>,binding:Vec<u8>,profile_sig:[u8;64],binding_sig:[u8;64],
    provider_key:[u8;32],package_key:[u8;32],binding_sha:[u8;32],
}
const APP:&str=env!("CARGO_PKG_VERSION");
const PROVIDER_SIGNER:&str="synthetic-native-fixture-provider";
const PACKAGE_SIGNER:&str="synthetic-native-fixture-publisher";
fn key()->Result<Ed25519KeyPair,String>{
    let bytes=Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).map_err(|_|"fixture signing key generation failed")?;
    Ed25519KeyPair::from_pkcs8(bytes.as_ref()).map_err(|_|"fixture signing key decode failed".into())
}
fn sign(k:&Ed25519KeyPair,domain:&[u8],raw:&[u8])->Result<[u8;64],String>{
    let msg=signature_message(domain,raw).map_err(|_|"fixture signing message rejected")?;
    k.sign(&msg).as_ref().try_into().map_err(|_|"fixture detached signature invalid".into())
}
impl SignedFixture{
    pub fn build(root:&Path,store:&Store,binary_sha:[u8;32],now:SystemTime)->Result<Self,String>{
        let from=now.duration_since(UNIX_EPOCH).map_err(|_|"fixture clock invalid")?.as_secs();
        let until=from.checked_add(600).ok_or("fixture clock overflow")?;
        let provider=key()?;let publisher=key()?;
        let provider_key=provider.public_key().as_ref().try_into().map_err(|_|"fixture provider key invalid")?;
        let package_key=publisher.public_key().as_ref().try_into().map_err(|_|"fixture publisher key invalid")?;
        if provider_key==package_key{return Err("fixture signers must differ".into())}
        let requested=vec!["subscribe_events".into(),"send_message".into(),"cancel_run".into()];
        let profile=serde_json::to_vec(&json!({
            "schemaVersion":2,"signer":PROVIDER_SIGNER,"catalogEpoch":1,"profileId":"fixture.native-companion",
            "provider":"opencode","providerVersion":"1.0.0","appRelease":APP,"os":"linux","arch":std::env::consts::ARCH,
            "protocol":1,"transport":"local-companion","capabilities":&requested,"executableSha256":hex(&binary_sha),
            "notBeforeUnix":from,"notAfterUnix":until
        })).map_err(|_|"fixture profile encode failed")?;
        let profile_sig=sign(&provider,PROFILE_DOMAIN,&profile)?;let profile_sha=hex(&sha(&profile));
        let src=root.join("descriptor");std::fs::create_dir(&src).map_err(|_|"fixture descriptor create failed")?;
        let manifest=json!({"schemaVersion":2,"id":"fixture.companion","publisher":"fixture","displayName":"Synthetic companion fixture",
            "version":"1.0.0","engines":{"gitEverything":">=0.14.0 <1.0.0","pluginApi":"^1.0.0"},
            "runtime":{"kind":"declarative"},"activationEvents":[],"permissions":[],"contributes":{"agentAdapters":[{
                "id":"adapter","provider":"opencode","providerVersion":"1.0.0","protocolVersion":1,"transport":"local-companion",
                "declaredProfileSha256":&profile_sha,"capabilities":["subscribeEvents","sendMessage","cancelRun"]}]}});
        std::fs::write(src.join("manifest.json"),serde_json::to_vec(&manifest).map_err(|_|"fixture manifest encode failed")?)
            .map_err(|_|"fixture manifest write failed")?;
        store.set_dev_mode(true)?;
        let preview=serde_json::to_value(store.preview(&src)?).map_err(|_|"fixture preview encode failed")?;
        let package_digest=preview["digest"].as_str().ok_or("fixture package digest missing")?.to_owned();
        store.install(&src,Some(&package_digest))?;store.initialize_fixture_descriptor_epochs()?;
        let q=DescriptorQuery{id:"fixture.companion",publisher:"fixture",version:"1.0.0",package_digest:&package_digest,
            contribution:"adapter",provider:"opencode",provider_version:"1.0.0",declared_profile_sha:&profile_sha,app_release:APP,requested:&requested};
        let projection=store.with_current_harness_descriptor(&q,|o|Ok(hex(&o.projection_sha())))?;
        let binding=serde_json::to_vec(&json!({"schemaVersion":1,"signer":PACKAGE_SIGNER,"catalogEpoch":1,
            "packageId":"fixture.companion","publisher":"fixture","packageVersion":"1.0.0","packageDigest":&package_digest,
            "contributionId":"adapter","profileSha256":&profile_sha,"descriptorProjectionSha256":projection,
            "appRelease":APP,"notBeforeUnix":from,"notAfterUnix":until})).map_err(|_|"fixture binding encode failed")?;
        let binding_sig=sign(&publisher,BINDING_DOMAIN,&binding)?;let binding_sha=sha(&binding);
        // keypair references are dropped, private keys never persisted.
        Ok(Self{package_digest,profile_sha,requested,profile,binding,profile_sig,binding_sig,provider_key,package_key,binding_sha})
    }
    pub fn query(&self)->DescriptorQuery<'_>{DescriptorQuery{id:"fixture.companion",publisher:"fixture",version:"1.0.0",
        package_digest:&self.package_digest,contribution:"adapter",provider:"opencode",provider_version:"1.0.0",
        declared_profile_sha:&self.profile_sha,app_release:APP,requested:&self.requested}}
    pub fn catalog(&self)->TrustedCatalog<'static>{
        TrustedCatalog{provider:RolePins{signer:PROVIDER_SIGNER,key:self.provider_key,raw_sha:sha(&self.profile),epoch:1,minimum_epoch:1,revoked:false},
            package:RolePins{signer:PACKAGE_SIGNER,key:self.package_key,raw_sha:self.binding_sha,epoch:1,minimum_epoch:1,revoked:false},
            provider_family:Provider::OpenCode,provider_version:"1.0.0",profile_id:"fixture.native-companion",publisher:"fixture",
            app_release:APP,os:"linux",arch:std::env::consts::ARCH}
    }
    pub fn artifacts(&self)->Artifacts<'_>{Artifacts{profile:&self.profile,profile_signature:&self.profile_sig,binding:&self.binding,binding_signature:&self.binding_sig}}
}
