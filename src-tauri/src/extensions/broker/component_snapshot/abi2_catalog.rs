//! Separate, signed ABI2 compatibility policy. A verified package is
//! inactive, immutable and not an installation, consent or runtime grant.
//! Legacy ABI1 acquisition, quarantine, Worker deployment and stdio unchanged.
use super::*;
use crate::extensions::broker::worker_provenance::{AuthenticatedDeploymentCandidate,WorkerReleaseIdentity};

pub(in crate::extensions::broker) mod inactive_admission;

const ABI:&str="2.0.0";
const WORLD_ABI2:&str="giteverything:extension/authorized-transform@1.0.0";
const IMPORT:&str="giteverything:extension/authorized-snapshot@1.0.0";
const SCHEMA_ABI2:u32=3;
const PURPOSE:&str="inactive-authorized-snapshot-abi2";
const CATALOG_DOMAIN:&[u8]=b"GitEverything executable ABI2 compatibility catalog v1\0";
const PACKAGE_DOMAIN_ABI2:&[u8]=b"GitEverything executable component package v3\0";
const MAX_CATALOG:usize=16*1024;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum CompatibilityDenied{TrustUnavailable,Catalog,Worker,Package,Stale}
type Checked<T>=std::result::Result<T,CompatibilityDenied>;

/// Independent protected host configuration. No renderer/manifest/CLI
/// override, no reuse of the ABI1 catalog root, no production issuance yet.
#[derive(Clone,PartialEq,Eq)]
struct Policy{abi2_catalog_key:[u8;32],abi1_catalog_key:[u8;32],owner_key:[u8;32],worker_signer_sha256:[u8;32]}
impl Policy {
    fn valid(&self)->bool{
        let keys=[self.abi2_catalog_key,self.abi1_catalog_key,self.owner_key];
        keys.iter().all(|k|*k!=[0;32]&&sha(k)!=self.worker_signer_sha256)&&
        keys[0]!=keys[1]&&keys[0]!=keys[2]&&keys[1]!=keys[2]&&self.worker_signer_sha256!=[0;32]
    }
}
fn protected_policy()->Option<Policy>{None}

/// Every value is authenticated by the separate ABI2 catalog signature,
/// including source/manifest/package hashes and explicit Worker ABI/wire.
#[derive(Debug,Clone,PartialEq,Eq,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Catalog {
    schema_version:u32,purpose:String,plugin_api_version:String,abi:String,world:String,required_import:String,
    id:String,publisher:String,version:String,source_kind:SourceKind,
    source_locator_sha256:String,resolved_material_sha256:String,manifest_sha256:String,
    component_sha256:String,package_sha256:String,source_lock_sha256:String,
    app_source_version:String,app_bundle_version:String,
    worker:WorkerCompatibility,
}
#[derive(Debug,Clone,PartialEq,Eq,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct WorkerCompatibility {
    abi:String,request_magic:String,response_magic:String,
    receipt_sha256:String,signer_sha256:String,binary_sha256:String,
    app_source_version:String,app_bundle_version:String,
}
fn signature_message(raw:&[u8])->Option<Vec<u8>>{
    if raw.is_empty()||raw.len()>MAX_CATALOG{return None;}
    let mut message=Vec::with_capacity(CATALOG_DOMAIN.len()+4+raw.len());
    message.extend_from_slice(CATALOG_DOMAIN);
    message.extend_from_slice(&(raw.len() as u32).to_be_bytes());
    message.extend_from_slice(raw);Some(message)
}
fn valid_signature(policy:&Policy,raw:&[u8],signature:&[u8])->bool{
    signature.len()==64&&signature_message(raw).is_some_and(|message|
        ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519,&policy.abi2_catalog_key)
            .verify(&message,signature).is_ok())
}
fn decode_digest(value:&str)->Checked<[u8;32]>{
    if value.len()!=64{return Err(CompatibilityDenied::Catalog);}
    let mut out=[0;32];let bytes=value.as_bytes();
    fn nibble(b:u8)->Option<u8>{match b{b'0'..=b'9'=>Some(b-b'0'),b'a'..=b'f'=>Some(b-b'a'+10),_=>None}}
    for (index,item) in out.iter_mut().enumerate(){
        *item=(nibble(bytes[index*2]).ok_or(CompatibilityDenied::Catalog)?<<4)|
            nibble(bytes[index*2+1]).ok_or(CompatibilityDenied::Catalog)?;
    }
    if out==[0;32]{return Err(CompatibilityDenied::Catalog);}Ok(out)
}
impl Catalog{
    fn expected(&self)->Checked<Expected>{
        if self.schema_version!=1||self.purpose!=PURPOSE||self.plugin_api_version!=PLUGIN_API||
            self.abi!=ABI||self.world!=WORLD_ABI2||self.required_import!=IMPORT{return Err(CompatibilityDenied::Catalog);}
        let expected=Expected{source_kind:self.source_kind,source_locator:decode_digest(&self.source_locator_sha256)?,
            resolved_material:decode_digest(&self.resolved_material_sha256)?,id:self.id.clone(),publisher:self.publisher.clone(),
            version:self.version.clone(),app_source_version:self.app_source_version.clone(),app_bundle_version:self.app_bundle_version.clone(),
            manifest_digest:decode_digest(&self.manifest_sha256)?,component_digest:decode_digest(&self.component_sha256)?,
            package_digest:decode_digest(&self.package_sha256)?,source_lock_digest:decode_digest(&self.source_lock_sha256)?};
        if !pins_valid(&expected){return Err(CompatibilityDenied::Package);}Ok(expected)
    }
    fn verify_worker(&self,policy:&Policy,held:&WorkerReleaseIdentity)->Checked<()>{
        let w=&self.worker;
        // Existing held signed Worker receipt is independently verified by
        // the ABI1 provenance verifier. It alone never demonstrates ABI2.
        // The distinct signed compatibility record explicitly authorizes
        // this exact deployed binary for the additional ABI2/wire contract.
        if w.abi!=ABI||w.request_magic!="GEWASM2Q"||w.response_magic!="GEWASM2R"||
            w.receipt_sha256!=hex(&held.receipt_sha256)||w.signer_sha256!=hex(&held.signer_sha256)||
            held.signer_sha256!=policy.worker_signer_sha256||w.binary_sha256!=held.binary_sha256||
            w.app_source_version!=held.app_source_version||w.app_bundle_version!=held.app_bundle_version||
            self.app_source_version!=w.app_source_version||self.app_bundle_version!=w.app_bundle_version{
            return Err(CompatibilityDenied::Worker);
        }
        Ok(())
    }
}
fn package_digest_abi2(manifest:&[u8],component:&[u8])->[u8;32]{
    let mut ctx=digest::Context::new(&digest::SHA256);ctx.update(PACKAGE_DOMAIN_ABI2);
    for (name,bytes) in [(MANIFEST_NAME,manifest),(COMPONENT_NAME,component)]{
        ctx.update(&(name.len() as u64).to_be_bytes());ctx.update(name.as_bytes());
        ctx.update(&(bytes.len() as u64).to_be_bytes());ctx.update(bytes);
    }
    ctx.finish().as_ref().try_into().expect("SHA-256 width")
}
fn validate_material(manifest:&[u8],component:&[u8],raw_lock:&[u8],p:&Expected)->Checked<()>{
    if !pins_valid(p)||manifest.is_empty()||manifest.len()>MAX_MANIFEST_BYTES||
        component.is_empty()||component.len()>MAX_COMPONENT_BYTES||raw_lock.is_empty()||raw_lock.len()>MAX_LOCK_BYTES||
        sha(manifest)!=p.manifest_digest||sha(component)!=p.component_digest||
        sha(raw_lock)!=p.source_lock_digest||package_digest_abi2(manifest,component)!=p.package_digest{
        return Err(CompatibilityDenied::Package);
    }
    let m:ExecutableManifest=serde_json::from_slice(manifest).map_err(|_|CompatibilityDenied::Package)?;
    let r=&m.runtime;
    if m.schema_version!=SCHEMA_ABI2||m.plugin_api_version!=PLUGIN_API||m.id!=p.id||m.publisher!=p.publisher||
        m.version!=p.version||!stable_version(&m.version)||r.kind!="wasm-component"||r.abi!=ABI||
        r.world!=WORLD_ABI2||r.entry!=COMPONENT_NAME||r.imports.len()!=1||r.imports[0]!=IMPORT||
        !m.permissions.is_empty()||!m.activation_events.is_empty()||r.exports.len()!=2||
        r.exports[0]!="abi-version"||r.exports[1]!="run"||r.component_bytes!=component.len()||
        r.component_sha256!=hex(&p.component_digest)||!component.starts_with(&COMPONENT_MAGIC){
        return Err(CompatibilityDenied::Package);
    }
    let mut lock:ExecutableSourceLock=serde_json::from_slice(raw_lock).map_err(|_|CompatibilityDenied::Package)?;
    if lock.schema_version!=SCHEMA_ABI2{return Err(CompatibilityDenied::Package);}
    // Exact schema3 checked above; reuse the established full scalar source
    // pin equality validator without changing any legacy caller/payload.
    lock.schema_version=SCHEMA;verify_lock(&lock,p).map_err(|_|CompatibilityDenied::Package)
}

/// Separate inactive bytes. Deliberately not VerifiedExecutable, no
/// conversion into the ABI1 registry/consent, no methods exposing raw bytes.
pub(in crate::extensions::broker) struct CompatibleAbi2Package{
    manifest:Box<[u8]>,component:Box<[u8]>,source_lock:Box<[u8]>,
    catalog:Catalog,catalog_digest:[u8;32],policy:Policy,held:WorkerReleaseIdentity,
}
impl CompatibleAbi2Package{
    /// Recheck same held candidate (including private native nonce), policy
    /// and exact immutable bytes before any future separate admission.
    pub(super) fn recheck(&self,worker:&mut AuthenticatedDeploymentCandidate)->Checked<()>{
        self.recheck_with(worker,protected_policy())
    }
    fn recheck_with(&self,worker:&mut AuthenticatedDeploymentCandidate,policy:Option<Policy>)->Checked<()>{
        let policy=policy.filter(Policy::valid).ok_or(CompatibilityDenied::TrustUnavailable)?;
        if policy!=self.policy||self.catalog_digest==[0;32]{return Err(CompatibilityDenied::Stale);}
        let held=worker.rechecked_release_identity().map_err(|_|CompatibilityDenied::Worker)?;
        if held!=self.held{return Err(CompatibilityDenied::Stale);}
        self.catalog.verify_worker(&policy,&held)?;
        validate_material(&self.manifest,&self.component,&self.source_lock,&self.catalog.expected()?)
    }
}
fn authenticate_with(entries:Vec<Entry>,raw_lock:Vec<u8>,raw_catalog:&[u8],signature:&[u8],
    worker:&mut AuthenticatedDeploymentCandidate,policy:Option<Policy>)->Checked<CompatibleAbi2Package>{
    let policy=policy.filter(Policy::valid).ok_or(CompatibilityDenied::TrustUnavailable)?;
    if !valid_signature(&policy,raw_catalog,signature){return Err(CompatibilityDenied::Catalog);}
    let catalog:Catalog=serde_json::from_slice(raw_catalog).map_err(|_|CompatibilityDenied::Catalog)?;
    let expected=catalog.expected()?;
    let held=worker.rechecked_release_identity().map_err(|_|CompatibilityDenied::Worker)?;
    catalog.verify_worker(&policy,&held)?;
    let (manifest,component)=exact_entries(entries).map_err(|_|CompatibilityDenied::Package)?;
    validate_material(&manifest,&component,&raw_lock,&expected)?;
    Ok(CompatibleAbi2Package{manifest:manifest.into_boxed_slice(),component:component.into_boxed_slice(),
        source_lock:raw_lock.into_boxed_slice(),catalog,catalog_digest:sha(raw_catalog),policy,held})
}
/// Only future trusted native materializer can supply typed entries. Closed
/// protected policy returns before signature, file or worker processing.
fn authenticate(entries:Vec<Entry>,raw_lock:Vec<u8>,raw_catalog:&[u8],signature:&[u8],
    worker:&mut AuthenticatedDeploymentCandidate)->Checked<CompatibleAbi2Package>{
    authenticate_with(entries,raw_lock,raw_catalog,signature,worker,protected_policy())
}

#[cfg(test)]
mod tests{
    use super::*;
    use ring::signature::{Ed25519KeyPair,KeyPair};
    pub(super) fn signer(value:u8)->Ed25519KeyPair{Ed25519KeyPair::from_seed_unchecked(&[value;32]).unwrap()}
    fn seal(raw:&[u8],key:&Ed25519KeyPair)->Vec<u8>{key.sign(&signature_message(raw).unwrap()).as_ref().to_vec()}
    fn policy(held:&WorkerReleaseIdentity)->Policy{
        Policy{abi2_catalog_key:signer(17).public_key().as_ref().try_into().unwrap(),
            abi1_catalog_key:signer(18).public_key().as_ref().try_into().unwrap(),
            owner_key:signer(19).public_key().as_ref().try_into().unwrap(),worker_signer_sha256:held.signer_sha256}
    }
    fn fixture(held:&WorkerReleaseIdentity)->(ExecutableManifest,Vec<u8>,Catalog){
        let(p,mut m,body)=super::super::tests::fixture();
        m.schema_version=SCHEMA_ABI2;m.runtime.abi=ABI.into();m.runtime.world=WORLD_ABI2.into();
        m.runtime.imports=vec![IMPORT.into()];
        let c=Catalog{schema_version:1,purpose:PURPOSE.into(),plugin_api_version:PLUGIN_API.into(),abi:ABI.into(),
            world:WORLD_ABI2.into(),required_import:IMPORT.into(),id:p.id,publisher:p.publisher,version:p.version,
            source_kind:p.source_kind,source_locator_sha256:hex(&p.source_locator),resolved_material_sha256:hex(&p.resolved_material),
            manifest_sha256:String::new(),component_sha256:String::new(),package_sha256:String::new(),source_lock_sha256:String::new(),
            app_source_version:held.app_source_version.clone(),app_bundle_version:held.app_bundle_version.clone(),
            worker:WorkerCompatibility{abi:ABI.into(),request_magic:"GEWASM2Q".into(),response_magic:"GEWASM2R".into(),
                receipt_sha256:hex(&held.receipt_sha256),signer_sha256:hex(&held.signer_sha256),binary_sha256:held.binary_sha256.clone(),
                app_source_version:held.app_source_version.clone(),app_bundle_version:held.app_bundle_version.clone()}};
        (m,body,c)
    }
    fn material(m:&ExecutableManifest,body:&[u8],c:&mut Catalog)->(Vec<Entry>,Vec<u8>){
        let manifest=serde_json::to_vec(m).unwrap();
        c.manifest_sha256=hex(&sha(&manifest));c.component_sha256=hex(&sha(body));
        c.package_sha256=hex(&package_digest_abi2(&manifest,body));
        let lock=ExecutableSourceLock{schema_version:SCHEMA_ABI2,source_kind:c.source_kind,source_locator_sha256:c.source_locator_sha256.clone(),
            resolved_material_sha256:c.resolved_material_sha256.clone(),plugin_id:c.id.clone(),publisher:c.publisher.clone(),
            plugin_version:c.version.clone(),plugin_api_version:c.plugin_api_version.clone(),
            app_source_version:c.app_source_version.clone(),app_bundle_version:c.app_bundle_version.clone(),
            manifest_sha256:c.manifest_sha256.clone(),component_sha256:c.component_sha256.clone(),package_sha256:c.package_sha256.clone()};
        let lock=serde_json::to_vec(&lock).unwrap();c.source_lock_sha256=hex(&sha(&lock));
        (vec![Entry{name:MANIFEST_NAME.into(),kind:EntryKind::Regular,bytes:manifest},
            Entry{name:COMPONENT_NAME.into(),kind:EntryKind::Regular,bytes:body.to_vec()}],lock)
    }
    fn signed(c:&Catalog)->(Vec<u8>,Vec<u8>){
        let raw=serde_json::to_vec(c).unwrap();let sig=seal(&raw,&signer(17));(raw,sig)
    }
    pub(super) fn compatible_fixture(worker:&mut AuthenticatedDeploymentCandidate)->(CompatibleAbi2Package,Policy){
        let held=worker.rechecked_release_identity().unwrap();let policy=policy(&held);
        let(m,body,mut c)=fixture(&held);let(e,l)=material(&m,&body,&mut c);let(raw,sig)=signed(&c);
        (authenticate_with(e,l,&raw,&sig,worker,Some(policy.clone())).unwrap(),policy)
    }
    #[test]
    fn abi2_exact_signed_material_is_inactive_and_abi1_never_accepts_it(){
        let (_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let held=worker.rechecked_release_identity().unwrap();let policy=policy(&held);
        let(m,body,mut c)=fixture(&held);let(e,l)=material(&m,&body,&mut c);let(raw,sig)=signed(&c);
        let accepted=authenticate_with(e,l,&raw,&sig,&mut worker,Some(policy.clone())).unwrap();
        assert!(accepted.recheck_with(&mut worker,Some(policy)).is_ok());
        assert!(matches!(accepted.recheck(&mut worker),Err(CompatibilityDenied::TrustUnavailable)));
        let (e,l)=material(&m,&body,&mut c);assert!(matches!(authenticate(e,l,&raw,&sig,&mut worker),Err(CompatibilityDenied::TrustUnavailable)));
        let (e,l)=material(&m,&body,&mut c);assert!(verify_candidate(e,l,&c.expected().unwrap()).is_err());
        assert_ne!(package_digest(&accepted.manifest,&body),package_digest_abi2(&accepted.manifest,&body));
    }
    #[test]
    fn abi2_rejects_catalog_signature_key_scope_and_worker_wire_tamper(){
        let (_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let held=worker.rechecked_release_identity().unwrap();let policy=policy(&held);
        let(m,body,mut c)=fixture(&held);let(e,l)=material(&m,&body,&mut c);let(raw,_sig)=signed(&c);
        let bad=seal(&raw,&signer(18));assert!(matches!(authenticate_with(e,l,&raw,&bad,&mut worker,Some(policy.clone())),Err(CompatibilityDenied::Catalog)));
        let (e,l)=material(&m,&body,&mut c);let(_,sig)=signed(&c);let mut modified=raw.clone();modified.push(b' ');
        assert!(matches!(authenticate_with(e,l,&modified,&sig,&mut worker,Some(policy.clone())),Err(CompatibilityDenied::Catalog)));
        for field in 0..6{
            let mut changed=c.clone();match field{
                0=>changed.worker.abi="1.0.0".into(),1=>changed.worker.request_magic="GEWASM1Q".into(),
                2=>changed.worker.response_magic="GEWASM1R".into(),3=>changed.worker.binary_sha256="a".repeat(64),
                4=>changed.worker.receipt_sha256="b".repeat(64),_=>changed.worker.app_bundle_version="9.9.9".into()}
            let(e,l)=material(&m,&body,&mut changed);let(raw,sig)=signed(&changed);
            assert!(matches!(authenticate_with(e,l,&raw,&sig,&mut worker,Some(policy.clone())),Err(CompatibilityDenied::Worker)));
        }
        let mut bad_policy=policy.clone();bad_policy.abi2_catalog_key=bad_policy.abi1_catalog_key;
        let(e,l)=material(&m,&body,&mut c);let(raw,sig)=signed(&c);
        assert!(matches!(authenticate_with(e,l,&raw,&sig,&mut worker,Some(bad_policy)),Err(CompatibilityDenied::TrustUnavailable)));
    }
    #[test]
    fn abi2_rejects_even_correctly_signed_wrong_manifest_version_import_and_tampered_bytes(){
        let (_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let held=worker.rechecked_release_identity().unwrap();let policy=policy(&held);
        let(m,body,c)=fixture(&held);
        for field in 0..8{
            let mut m=m.clone();let mut c=c.clone();
            match field{
                0=>m.schema_version=SCHEMA,1=>m.runtime.abi="1.0.0".into(),2=>m.runtime.world=WORLD.into(),
                3=>m.runtime.imports.clear(),4=>m.runtime.imports.push("wasi:filesystem/types".into()),
                5=>m.permissions.push("network".into()),6=>m.plugin_api_version="2.0.0".into(),
                _=>m.version="9.9.9".into()}
            let(e,l)=material(&m,&body,&mut c);let(raw,sig)=signed(&c);
            assert!(matches!(authenticate_with(e,l,&raw,&sig,&mut worker,Some(policy.clone())),Err(CompatibilityDenied::Package)));
        }
        let mut c=c.clone();let(mut e,l)=material(&m,&body,&mut c);let(raw,sig)=signed(&c);e[1].bytes.push(0);
        assert!(matches!(authenticate_with(e,l,&raw,&sig,&mut worker,Some(policy.clone())),Err(CompatibilityDenied::Package)));
        let(mut e,l)=material(&m,&body,&mut c);e[1].kind=EntryKind::Symlink;
        assert!(matches!(authenticate_with(e,l,&raw,&sig,&mut worker,Some(policy.clone())),Err(CompatibilityDenied::Package)));
        let(e,mut l)=material(&m,&body,&mut c);l.push(b' ');
        assert!(matches!(authenticate_with(e,l,&raw,&sig,&mut worker,Some(policy)),Err(CompatibilityDenied::Package)));
    }
    #[test]
    fn abi2_rechecks_same_held_native_candidate_and_no_catalog_api_downgrade(){
        let (_dir,_path,mut worker)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        let held=worker.rechecked_release_identity().unwrap();let policy=policy(&held);
        let(m,body,mut c)=fixture(&held);let(e,l)=material(&m,&body,&mut c);let(raw,sig)=signed(&c);
        let accepted=authenticate_with(e,l,&raw,&sig,&mut worker,Some(policy.clone())).unwrap();
        let (_other_dir,_other_path,mut other)=crate::extensions::broker::worker_provenance::enrollment_worker_fixture();
        assert!(matches!(accepted.recheck_with(&mut other,Some(policy.clone())),Err(CompatibilityDenied::Stale)));
        for field in 0..4{
            let mut changed=c.clone();match field{0=>changed.schema_version=2,1=>changed.abi="1.0.0".into(),
                2=>changed.plugin_api_version="2.0.0".into(),_=>changed.required_import="*".into()}
            let(e,l)=material(&m,&body,&mut changed);let(raw,sig)=signed(&changed);
            assert!(matches!(authenticate_with(e,l,&raw,&sig,&mut worker,Some(policy.clone())),Err(CompatibilityDenied::Catalog)));
        }
    }
}
