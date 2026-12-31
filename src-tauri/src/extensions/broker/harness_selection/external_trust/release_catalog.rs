//! Build-time external provider trust catalog. This is release metadata only,
//! never account/transport/launch/operation permission. Runtime environment,
//! user config, plugin manifest, package publisher and developer enrollment
//! cannot select these root keys. No production signer is configured today.
use super::{Error,Result,Provider,RolePins,TrustedCatalog,sha,hex};
use ring::signature;
use serde::Deserialize;
use std::{sync::{Mutex,OnceLock},time::{SystemTime,UNIX_EPOCH}};
mod release_catalog_config;
const DOMAIN:&[u8]=b"GitEverything External Adapter Release Catalog V1\0";
const MAX_MANIFEST:usize=16*1024;
const MAX_VALIDITY:u64=366*24*60*60;
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Role<'a>{
    signer:&'a str,public_key:&'a str,artifact_sha256:&'a str,
    epoch:u64,minimum_epoch:u64,
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Entry<'a>{
    provider:&'a str,provider_version:&'a str,profile_id:&'a str,publisher:&'a str,
    #[serde(borrow)] provider_role:Role<'a>,
    #[serde(borrow)] package_role:Role<'a>,
}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Manifest<'a>{
    schema_version:u32,app_identifier:&'a str,source_version:&'a str,app_release:&'a str,
    os:&'a str,arch:&'a str,epoch:u64,minimum_epoch:u64,not_before_unix:u64,not_after_unix:u64,
    #[serde(borrow)] revoked_signer_sha256:Vec<&'a str>,
    #[serde(borrow)] entries:Vec<Entry<'a>>,
}
struct Expected<'a>{identifier:&'a str,source:&'a str,release:&'a str,os:&'a str,arch:&'a str}
fn label(v:&str)->bool{!v.is_empty()&&v.len()<=128&&v.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'.'|b'-'|b'_'))}
fn decode(v:&str)->Result<[u8;32]>{
    if v.len()!=64||!v.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)){return Err(Error::SchemaInvalid)}
    let mut out=[0;32];for (i,b) in out.iter_mut().enumerate(){*b=u8::from_str_radix(&v[i*2..i*2+2],16).map_err(|_|Error::SchemaInvalid)?;}Ok(out)
}
fn message(raw:&[u8])->Result<Vec<u8>>{
    if raw.is_empty()||raw.len()>MAX_MANIFEST{return Err(Error::SchemaInvalid)}
    let mut msg=Vec::with_capacity(DOMAIN.len()+4+raw.len());msg.extend_from_slice(DOMAIN);msg.extend_from_slice(&(raw.len() as u32).to_be_bytes());msg.extend_from_slice(raw);Ok(msg)
}
fn role<'a>(r:&'a Role<'a>,root:&[u8;32],revoked:&[&str])->Result<RolePins<'a>>{
    let key=decode(r.public_key)?;let raw_sha=decode(r.artifact_sha256)?;
    if !label(r.signer)||r.minimum_epoch==0||r.epoch<r.minimum_epoch||key==[0;32]||key==*root||raw_sha==[0;32]{return Err(Error::InvalidRole)}
    if revoked.iter().any(|digest|*digest==hex(&sha(&key))){return Err(Error::ExpiredOrRevoked)}
    Ok(RolePins{signer:r.signer,key,raw_sha,epoch:r.epoch,minimum_epoch:r.minimum_epoch,revoked:false})
}
fn parse<'a>(root:&[u8;32],raw:&'a[u8],sig:&[u8],expected:&Expected<'_>,now:u64)->Result<Manifest<'a>>{
    if *root==[0;32]||sig.len()!=64{return Err(Error::SignatureInvalid)}
    signature::UnparsedPublicKey::new(&signature::ED25519,root).verify(&message(raw)?,sig).map_err(|_|Error::SignatureInvalid)?;
    let m:Manifest<'a>=serde_json::from_slice(raw).map_err(|_|Error::SchemaInvalid)?;
    if m.schema_version!=1||m.app_identifier!=expected.identifier||m.source_version!=expected.source||
        m.app_release!=expected.release||m.os!=expected.os||m.arch!=expected.arch||m.minimum_epoch==0||
        m.epoch<m.minimum_epoch||m.revoked_signer_sha256.len()>64||
        !m.revoked_signer_sha256.windows(2).all(|w|w[0]<w[1])||
        m.revoked_signer_sha256.iter().any(|v|decode(v).is_err())||
        m.entries.is_empty()||m.entries.len()>2||m.entries.windows(2).any(|w|w[0].provider>=w[1].provider){
        return Err(Error::ContextMismatch)
    }
    if m.not_before_unix==0||m.not_after_unix.checked_sub(m.not_before_unix).is_none_or(|n|n==0||n>MAX_VALIDITY)||
        now<m.not_before_unix||now>=m.not_after_unix{return Err(Error::ExpiredOrRevoked)}
    if m.revoked_signer_sha256.iter().any(|v|*v==hex(&sha(root))){return Err(Error::ExpiredOrRevoked)}
    // Validate all entries before exposing any. One malformed/revoked
    // entry makes the compiled manifest invalid, not a partial grant.
    for e in &m.entries{
        if !matches!((e.provider,e.provider_version),("pi","1.12.0")|("opencode","2.3.2"))||
            !label(e.profile_id)||!label(e.publisher){return Err(Error::ProtocolMismatch)}
        let p=role(&e.provider_role,root,&m.revoked_signer_sha256)?;
        let q=role(&e.package_role,root,&m.revoked_signer_sha256)?;
        if p.key==q.key||p.signer==q.signer||p.raw_sha==q.raw_sha{return Err(Error::InvalidRole)}
    }
    Ok(m)
}
fn select<'a>(root:&[u8;32],m:&Manifest<'a>,provider:Provider)->Result<TrustedCatalog<'a>>{
    let name=match provider{Provider::Pi=>"pi",Provider::OpenCode=>"opencode",_=>return Err(Error::CatalogUnavailable)};
    let e=m.entries.iter().find(|v|v.provider==name).ok_or(Error::CatalogUnavailable)?;
    // All returned strings borrow the signed immutable input bytes, not
    // the temporary parsed vector. No key or path is returned to callers.
    let role_value=|r:&Role<'a>|->Result<RolePins<'a>>{Ok(RolePins{signer:r.signer,key:decode(r.public_key)?,
        raw_sha:decode(r.artifact_sha256)?,epoch:r.epoch,minimum_epoch:r.minimum_epoch,revoked:false})};
    let result=TrustedCatalog{provider:role_value(&e.provider_role)?,package:role_value(&e.package_role)?,
        provider_family:provider,provider_version:e.provider_version,profile_id:e.profile_id,publisher:e.publisher,
        app_release:m.app_release,os:m.os,arch:m.arch};
    result.verify_role_separation()?;if result.provider.key==*root||result.package.key==*root{return Err(Error::InvalidRole)}
    Ok(result)
}
#[derive(Default)]
struct Clock{last:u64,retired:bool}
impl Clock{
    fn check(&mut self,now:u64)->Result<()>{
        if now<self.last{self.retired=true}
        if self.retired{return Err(Error::ExpiredOrRevoked)}
        self.last=now;Ok(())
    }
}
static CLOCK:OnceLock<Mutex<Clock>>=OnceLock::new();
/// No runtime configuration, network fetch, filesystem path discovery,
/// or fixture fallback. Source-reviewed build embeds exact immutable raw
/// manifest/signature + independent release-root public key. Actual native
/// Store observation verifies the requested running bundle version.
pub(super) fn current(provider:Provider,release:&str)->Result<TrustedCatalog<'static>>{
    let Some(root)=release_catalog_config::ROOT else{return Err(Error::CatalogUnavailable)};
    let (Some(raw),Some(sig))=(release_catalog_config::MANIFEST,release_catalog_config::SIGNATURE)else{return Err(Error::CatalogUnavailable)};
    let now=SystemTime::now().duration_since(UNIX_EPOCH).map_err(|_|Error::ExpiredOrRevoked)?.as_secs();
    let mut clock=CLOCK.get_or_init(||Mutex::new(Clock::default())).lock().map_err(|_|Error::CatalogUnavailable)?;
    clock.check(now)?;
    let expected=Expected{identifier:crate::app_identity::APP_IDENTIFIER,source:env!("CARGO_PKG_VERSION"),release,os:std::env::consts::OS,arch:std::env::consts::ARCH};
    let m=parse(&root,raw,sig,&expected,now)?;
    select(&root,&m,provider)
}

#[cfg(test)]
mod tests{
    use super::*;
    use ring::{rand::SystemRandom,signature::{Ed25519KeyPair,KeyPair}};
    use serde_json::{json,Value};
    fn key()->Ed25519KeyPair{
        let raw=Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
        Ed25519KeyPair::from_pkcs8(raw.as_ref()).unwrap()
    }
    fn manifest()->(Ed25519KeyPair,Value){
        let root=key();let provider=key();let package=key();
        let p=hex(provider.public_key().as_ref());let q=hex(package.public_key().as_ref());
        (root,json!({"schemaVersion":1,"appIdentifier":"example.synthetic","sourceVersion":"0.14.0","appRelease":"1.0.0-preview.1",
            "os":"test-os","arch":"test-arch","epoch":18,"minimumEpoch":17,"notBeforeUnix":100,"notAfterUnix":200,"revokedSignerSha256":[],
            "entries":[{"provider":"opencode","providerVersion":"2.3.2","profileId":"example.opencode","publisher":"example",
                "providerRole":{"signer":"synthetic-provider","publicKey":p,"artifactSha256":"a".repeat(64),"epoch":7,"minimumEpoch":7},
                "packageRole":{"signer":"synthetic-package","publicKey":q,"artifactSha256":"b".repeat(64),"epoch":8,"minimumEpoch":8}}]}))
    }
    fn expected()->Expected<'static>{Expected{identifier:"example.synthetic",source:"0.14.0",release:"1.0.0-preview.1",os:"test-os",arch:"test-arch"}}
    fn verify_case(root:&Ed25519KeyPair,raw:&[u8],now:u64)->Result<()>{
        let root_key:[u8;32]=root.public_key().as_ref().try_into().unwrap();
        let sig=root.sign(&message(raw)?);
        let m=parse(&root_key,raw,sig.as_ref(),&expected(),now)?;
        let catalog=select(&root_key,&m,Provider::OpenCode)?;
        assert_eq!(catalog.provider_version,"2.3.2");
        assert_eq!(catalog.provider.raw_sha,[0xaa;32]);assert_eq!(catalog.package.raw_sha,[0xbb;32]);
        assert!(matches!(select(&root_key,&m,Provider::Pi),Err(Error::CatalogUnavailable)));
        Ok(())
    }
    #[test]
    fn external_release_catalog_actual_signature_and_precise_missing_production_keys(){
        let (root,value)=manifest();let raw=serde_json::to_vec(&value).unwrap();verify_case(&root,&raw,150).unwrap();
        let root_key:[u8;32]=root.public_key().as_ref().try_into().unwrap();
        let sig=root.sign(&message(&raw).unwrap());let mut tampered=raw.clone();tampered.push(b' ');
        assert!(matches!(parse(&root_key,&tampered,sig.as_ref(),&expected(),150),Err(Error::SignatureInvalid)));
        assert!(matches!(current(Provider::Pi,"1.0.0-preview.1"),Err(Error::CatalogUnavailable)));
        assert!(matches!(current(Provider::OpenCode,"1.0.0-preview.1"),Err(Error::CatalogUnavailable)));
    }
    #[test]
    fn external_release_catalog_downgrade_revocation_wrong_release_and_role_alias_refused(){
        let (root,value)=manifest();
        for change in 0..9{
            let mut v=value.clone();
            match change{
                0=>v["appRelease"]=json!("other"),
                1=>v["os"]=json!("other"),
                2=>v["minimumEpoch"]=json!(19),
                3=>v["entries"][0]["providerVersion"]=json!("2.3.1"),
                4=>{let k=v["entries"][0]["providerRole"]["publicKey"].as_str().unwrap();v["revokedSignerSha256"]=json!([hex(&sha(&decode(k).unwrap()))]);},
                5=>{let p=v["entries"][0]["providerRole"]["publicKey"].clone();v["entries"][0]["packageRole"]["publicKey"]=p;},
                6=>v["entries"][0]["providerRole"]["publicKey"]=json!(hex(root.public_key().as_ref())),
                7=>{let e=v["entries"][0].clone();v["entries"].as_array_mut().unwrap().push(e);},
                _=>v["entries"][0]["packageRole"]["minimumEpoch"]=json!(9),
            }
            assert!(verify_case(&root,&serde_json::to_vec(&v).unwrap(),150).is_err());
        }
        let raw=serde_json::to_vec(&value).unwrap();
        assert!(verify_case(&root,&raw,99).is_err());assert!(verify_case(&root,&raw,200).is_err());
        let mut clock=Clock::default();clock.check(150).unwrap();assert_eq!(clock.check(149),Err(Error::ExpiredOrRevoked));
        assert_eq!(clock.check(151),Err(Error::ExpiredOrRevoked));
    }
}
