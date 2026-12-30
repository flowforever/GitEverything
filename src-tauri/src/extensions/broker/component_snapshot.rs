//! Closed immutable executable Component *byte snapshot* contract.
//! Separate from declarative v1 registry/acquisition; no production verified
//! executable constructor, guest import/IPC, runtime loading or dispatch.
//! Inert acquisition/quarantine does not create execution authority.
use crate::extensions::worker_readiness::{MAX_COMPONENT_BYTES, WORKER_ABI};
use ring::digest;
use serde::{Deserialize, Serialize};

pub(super) mod abi2_catalog;

const SCHEMA:u32=2;
const PLUGIN_API:&str="1.0.0";
const WORLD:&str="giteverything:plugin-transform/isolated-transform@1.0.0";
const MANIFEST_NAME:&str="manifest.json";
const COMPONENT_NAME:&str="component.wasm";
const MAX_MANIFEST_BYTES:usize=16*1024;
const MAX_LOCK_BYTES:usize=16*1024;
const COMPONENT_MAGIC:[u8;8]=[0,b'a',b's',b'm',0x0d,0,1,0];
const PACKAGE_DOMAIN:&[u8]=b"GitEverything executable component package v2\x00";

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(crate) enum SnapshotError{
    ExecutableSnapshotUnavailable,
    EntrySet,
    EntryKind,
    Bounds,
    Manifest,
    Version,
    RuntimeDeclaration,
    ComponentFormat,
    Digest,
    SourceLock,
    Scope,
}
type Result<T>=std::result::Result<T,SnapshotError>;

/// Production stays closed. Current v1 discovery/install/registry never calls
/// the private contract below and cannot opt into its synthetic success.
pub(crate) fn require_executable_snapshot()->Result<()> {
    Err(SnapshotError::ExecutableSnapshotUnavailable)
}

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum EntryKind{Regular,Executable,Directory,Symlink,Hardlink,Special}
/// Future trusted materializer input, not a parser of user-supplied type tags.
/// Actual acquisition must independently establish kind and bounded copy from
/// archive/tree/directory metadata before creating these values. No current
/// production constructor; this contract never reads a source pathname.
struct Entry{name:String,kind:EntryKind,bytes:Vec<u8>}

#[derive(Debug,Clone,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct ExecutableManifest{
    schema_version:u32,
    id:String,
    publisher:String,
    version:String,
    plugin_api_version:String,
    runtime:RuntimeDeclaration,
    permissions:Vec<String>,
    activation_events:Vec<String>,
}
#[derive(Debug,Clone,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct RuntimeDeclaration{
    kind:String,
    abi:String,
    world:String,
    entry:String,
    component_bytes:usize,
    component_sha256:String,
    imports:Vec<String>,
    exports:Vec<String>,
}
#[derive(Debug,Clone,Copy,PartialEq,Eq,Deserialize,Serialize)]
#[serde(rename_all="kebab-case")]
enum SourceKind{Github,Npm,LocalDirectory}

/// Separate executable v2 source lock. Exact raw lock digest is independently
/// approved by trusted Core; source locator/material digest is an opaque
/// verified acquisition identity, not a URL/path or an authentication claim.
#[derive(Debug,Clone,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct ExecutableSourceLock{
    schema_version:u32,
    source_kind:SourceKind,
    source_locator_sha256:String,
    resolved_material_sha256:String,
    plugin_id:String,
    publisher:String,
    plugin_version:String,
    plugin_api_version:String,
    app_source_version:String,
    app_bundle_version:String,
    manifest_sha256:String,
    component_sha256:String,
    package_sha256:String,
}

/// Future host-only exact acquisition/consent pins. Private fields and no
/// deserialization or production approval/constructor. Unit fixtures alone
/// can supply synthetic pins today.
struct Expected{
    source_kind:SourceKind,
    source_locator:[u8;32],
    resolved_material:[u8;32],
    id:String,
    publisher:String,
    version:String,
    app_source_version:String,
    app_bundle_version:String,
    manifest_digest:[u8;32],
    component_digest:[u8;32],
    package_digest:[u8;32],
    source_lock_digest:[u8;32],
}

fn sha(bytes:&[u8])->[u8;32]{
    digest::digest(&digest::SHA256,bytes).as_ref().try_into().expect("SHA-256 width")
}
fn hex(bytes:&[u8])->String{bytes.iter().map(|b|format!("{b:02x}")).collect()}
fn stable_version(value:&str)->bool{
    if value.len()>128{return false;}
    let mut parts=value.split('.');
    (0..3).all(|_|parts.next().is_some_and(|p|!p.is_empty() &&
        (p.len()==1||!p.starts_with('0')) && p.bytes().all(|b|b.is_ascii_digit()) &&
        p.parse::<u32>().is_ok()))&&parts.next().is_none()
}
fn bundle_version(value:&str)->bool{
    // Current preview bundle has an independently versioned numeric core;
    // deliberately exact stable versions only in this closed contract.
    stable_version(value)
}
fn package_digest(manifest:&[u8],component:&[u8])->[u8;32]{
    let mut ctx=digest::Context::new(&digest::SHA256);ctx.update(PACKAGE_DOMAIN);
    for (name,bytes) in [(MANIFEST_NAME,manifest),(COMPONENT_NAME,component)]{
        ctx.update(&(name.len() as u64).to_be_bytes());ctx.update(name.as_bytes());
        ctx.update(&(bytes.len() as u64).to_be_bytes());ctx.update(bytes);
    }
    ctx.finish().as_ref().try_into().expect("SHA-256 width")
}
fn pins_valid(p:&Expected)->bool{
    [p.source_locator,p.resolved_material,p.manifest_digest,p.component_digest,
        p.package_digest,p.source_lock_digest].iter().all(|v|*v!=[0;32])&&
    crate::extensions::manifest::valid_id(&p.id)&&p.publisher!="giteverything"&&
    p.id.split_once('.').is_some_and(|(publisher,_)|publisher==p.publisher.as_str())&&
    stable_version(&p.version)&&p.app_source_version==env!("CARGO_PKG_VERSION")&&
    bundle_version(&p.app_bundle_version)
}
fn exact_entries(entries:Vec<Entry>)->Result<(Vec<u8>,Vec<u8>)>{
    if entries.len()!=2{return Err(SnapshotError::EntrySet);}
    let(mut manifest,mut component)=(None,None);
    for entry in entries{
        // Exact root names; no path normalization, traversal, case folding,
        // duplicate keys, extra documents, native binary or nested entry.
        let (slot,limit)=match entry.name.as_str(){
            MANIFEST_NAME=>(&mut manifest,MAX_MANIFEST_BYTES),
            COMPONENT_NAME=>(&mut component,MAX_COMPONENT_BYTES),
            _=>return Err(SnapshotError::EntrySet),
        };
        if slot.is_some(){return Err(SnapshotError::EntrySet);}
        if entry.kind!=EntryKind::Regular{return Err(SnapshotError::EntryKind);}
        if entry.bytes.is_empty()||entry.bytes.len()>limit{return Err(SnapshotError::Bounds);}
        *slot=Some(entry.bytes);
    }
    Ok((manifest.ok_or(SnapshotError::EntrySet)?,component.ok_or(SnapshotError::EntrySet)?))
}
fn verify_manifest(m:&ExecutableManifest,p:&Expected,component:&[u8])->Result<()>{
    if m.schema_version!=SCHEMA || m.plugin_api_version!=PLUGIN_API ||
        !stable_version(&m.version) || m.version!=p.version {return Err(SnapshotError::Version);}
    if m.id!=p.id||m.publisher!=p.publisher{return Err(SnapshotError::Scope);}
    let r=&m.runtime;
    if r.kind!="wasm-component"||r.abi!=WORKER_ABI||r.world!=WORLD||
        r.entry!=COMPONENT_NAME||!r.imports.is_empty()||!m.permissions.is_empty()||
        !m.activation_events.is_empty()||r.exports.len()!=2||
        r.exports[0]!="abi-version"||r.exports[1]!="run"{
        return Err(SnapshotError::RuntimeDeclaration);
    }
    if r.component_bytes!=component.len()||r.component_sha256!=hex(&p.component_digest){
        return Err(SnapshotError::Digest);
    }
    // Header sanity only. Actual imports, exports, signatures, canonical ABI
    // and type validity require independent Wasmtime worker validation.
    if !component.starts_with(&COMPONENT_MAGIC){return Err(SnapshotError::ComponentFormat);}
    Ok(())
}
fn verify_lock(lock:&ExecutableSourceLock,p:&Expected)->Result<()>{
    if lock.schema_version!=SCHEMA||lock.plugin_api_version!=PLUGIN_API||
        lock.source_kind!=p.source_kind||lock.source_locator_sha256!=hex(&p.source_locator)||
        lock.resolved_material_sha256!=hex(&p.resolved_material)||
        lock.plugin_id!=p.id||lock.publisher!=p.publisher||lock.plugin_version!=p.version||
        lock.app_source_version!=p.app_source_version||lock.app_bundle_version!=p.app_bundle_version||
        lock.manifest_sha256!=hex(&p.manifest_digest)||lock.component_sha256!=hex(&p.component_digest)||
        lock.package_sha256!=hex(&p.package_digest){return Err(SnapshotError::SourceLock);}
    Ok(())
}

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Validation{WorkerTypeAndImportsUnvalidated}
/// Internal immutable owned bytes, not an executable lease. No export or
/// mutable access outside the module; no Ready/validated constructor.
struct ExecutableSnapshot{
    manifest:Box<[u8]>,
    component:Box<[u8]>,
    source_lock:Box<[u8]>,
    manifest_digest:[u8;32],
    component_digest:[u8;32],
    package_digest:[u8;32],
    source_lock_digest:[u8;32],
    validation:Validation,
}
impl ExecutableSnapshot{
    fn verify_retained(&self,p:&Expected)->Result<()>{
        if self.validation!=Validation::WorkerTypeAndImportsUnvalidated||
            self.manifest_digest!=p.manifest_digest||self.component_digest!=p.component_digest||
            self.package_digest!=p.package_digest||self.source_lock_digest!=p.source_lock_digest||
            sha(&self.manifest)!=p.manifest_digest||sha(&self.component)!=p.component_digest||
            package_digest(&self.manifest,&self.component)!=p.package_digest||
            sha(&self.source_lock)!=p.source_lock_digest{return Err(SnapshotError::Digest);}
        let manifest:ExecutableManifest=serde_json::from_slice(&self.manifest).map_err(|_|SnapshotError::Manifest)?;
        let lock:ExecutableSourceLock=serde_json::from_slice(&self.source_lock).map_err(|_|SnapshotError::SourceLock)?;
        if !pins_valid(p){return Err(SnapshotError::Scope);}
        verify_manifest(&manifest,p,&self.component)?;
        verify_lock(&lock,p)
    }
}

/// Private contract; no production caller, no registry or v1 source lock
/// conversion. Digest pins MUST be from independently verified acquisition
/// and explicit host consent before a future caller reaches this boundary.
fn verify_candidate(entries:Vec<Entry>,raw_lock:Vec<u8>,p:&Expected)->Result<ExecutableSnapshot>{
    if !pins_valid(p){return Err(SnapshotError::Scope);}
    if raw_lock.is_empty()||raw_lock.len()>MAX_LOCK_BYTES{return Err(SnapshotError::Bounds);}
    if sha(&raw_lock)!=p.source_lock_digest{return Err(SnapshotError::Digest);}
    let(manifest,component)=exact_entries(entries)?;
    if sha(&manifest)!=p.manifest_digest||sha(&component)!=p.component_digest||
        package_digest(&manifest,&component)!=p.package_digest{return Err(SnapshotError::Digest);}
    let m:ExecutableManifest=serde_json::from_slice(&manifest).map_err(|_|SnapshotError::Manifest)?;
    let lock:ExecutableSourceLock=serde_json::from_slice(&raw_lock).map_err(|_|SnapshotError::SourceLock)?;
    verify_manifest(&m,p,&component)?;verify_lock(&lock,p)?;
    let snapshot=ExecutableSnapshot{manifest:manifest.into_boxed_slice(),component:component.into_boxed_slice(),
        source_lock:raw_lock.into_boxed_slice(),manifest_digest:p.manifest_digest,component_digest:p.component_digest,
        package_digest:p.package_digest,source_lock_digest:p.source_lock_digest,
        validation:Validation::WorkerTypeAndImportsUnvalidated};
    snapshot.verify_retained(p)?;
    Ok(snapshot)
}

/// Immutable executable registry identity, independently bound to the exact
/// package and its source lock. No raw path, plugin-controlled generation or
/// executable authority is exposed; identities alone cannot construct bytes.
#[derive(Debug,Clone,PartialEq,Eq)]
pub(super) struct InstalledComponentIdentity {
    pub(super) id:String,
    pub(super) publisher:String,
    pub(super) version:String,
    pub(super) package_digest:[u8;32],
    pub(super) component_digest:[u8;32],
    pub(super) source_lock_digest:[u8;32],
    pub(super) source_locator_digest:[u8;32],
    pub(super) resolved_material_digest:[u8;32],
    pub(super) app_source_version:String,
    pub(super) app_bundle_version:String,
}
/// This owns the actual validated immutable bytes and independently approved
/// digest pins. Production acquisition/consent cannot construct it yet. An
/// installed snapshot never means the Component is actually valid executable
/// code: the authenticated worker still validates the real type/import/ABI.
pub(super) struct VerifiedExecutable {
    expected:Expected,
    snapshot:ExecutableSnapshot,
}
impl VerifiedExecutable{
    pub(super) fn revalidate(&self)->Result<InstalledComponentIdentity>{
        self.snapshot.verify_retained(&self.expected)?;
        let p=&self.expected;
        Ok(InstalledComponentIdentity{id:p.id.clone(),publisher:p.publisher.clone(),version:p.version.clone(),
            package_digest:p.package_digest,component_digest:p.component_digest,source_lock_digest:p.source_lock_digest,
            source_locator_digest:p.source_locator,resolved_material_digest:p.resolved_material,
            app_source_version:p.app_source_version.clone(),app_bundle_version:p.app_bundle_version.clone()})
    }
    pub(super) fn component(&self)->&[u8]{&self.snapshot.component}
}
#[cfg(test)]
pub(super) fn verified_executable_fixture(origin:u8,body:Vec<u8>)->VerifiedExecutable{
    // Real immutable owned snapshot and independent origin pins; the caller
    // supplies synthetic bytes only. Format-header fixture is NOT a runnable
    // Wasm guest or production acquisition/approval.
    let(mut p,mut m,_)=tests::fixture();
    p.source_locator=[origin;32];p.resolved_material=[origin.wrapping_add(1);32];
    tests::mutable_body(&mut m,&body);
    let(entries,lock)=tests::seal(&mut p,&m,&body);
    let snapshot=verify_candidate(entries,lock,&p).expect("verified synthetic immutable fixture");
    VerifiedExecutable{expected:p,snapshot}
}

#[cfg(test)]
mod tests{
    use super::*;
    fn component_fixture()->Vec<u8>{
        // Minimal empty Component-format container. Snapshot accepts exact
        // bytes only; it does NOT have the required transform ABI exports and
        // no Wasmtime type/import/loadability claim may follow.
        COMPONENT_MAGIC.to_vec()
    }
    pub(super) fn fixture()->(Expected,ExecutableManifest,Vec<u8>){
        let bytes=component_fixture();
        let expected=Expected{source_kind:SourceKind::Github,source_locator:[1;32],resolved_material:[2;32],
            id:"fixture.transform".into(),publisher:"fixture".into(),version:"1.2.3".into(),
            app_source_version:env!("CARGO_PKG_VERSION").into(),app_bundle_version:"3.28.1".into(),
            manifest_digest:[0;32],component_digest:[0;32],package_digest:[0;32],source_lock_digest:[0;32]};
        let m=ExecutableManifest{schema_version:SCHEMA,id:expected.id.clone(),publisher:expected.publisher.clone(),
            version:expected.version.clone(),plugin_api_version:PLUGIN_API.into(),permissions:vec![],activation_events:vec![],
            runtime:RuntimeDeclaration{kind:"wasm-component".into(),abi:WORKER_ABI.into(),world:WORLD.into(),
                entry:COMPONENT_NAME.into(),component_bytes:bytes.len(),component_sha256:hex(&sha(&bytes)),
                imports:vec![],exports:vec!["abi-version".into(),"run".into()]}};
        (expected,m,bytes)
    }
    fn entries(m:Vec<u8>,component:Vec<u8>)->Vec<Entry>{
        vec![Entry{name:MANIFEST_NAME.into(),kind:EntryKind::Regular,bytes:m},
            Entry{name:COMPONENT_NAME.into(),kind:EntryKind::Regular,bytes:component}]
    }
    fn lock(p:&Expected)->ExecutableSourceLock{
        ExecutableSourceLock{schema_version:SCHEMA,source_kind:p.source_kind,source_locator_sha256:hex(&p.source_locator),
            resolved_material_sha256:hex(&p.resolved_material),plugin_id:p.id.clone(),publisher:p.publisher.clone(),
            plugin_version:p.version.clone(),plugin_api_version:PLUGIN_API.into(),app_source_version:p.app_source_version.clone(),
            app_bundle_version:p.app_bundle_version.clone(),manifest_sha256:hex(&p.manifest_digest),
            component_sha256:hex(&p.component_digest),package_sha256:hex(&p.package_digest)}
    }
    fn seal_lock(p:&mut Expected,l:&ExecutableSourceLock)->Vec<u8>{
        let raw=serde_json::to_vec(l).unwrap();p.source_lock_digest=sha(&raw);raw
    }
    fn seal_raw(p:&mut Expected,raw:Vec<u8>,bytes:Vec<u8>)->(Vec<Entry>,Vec<u8>){
        p.manifest_digest=sha(&raw);p.component_digest=sha(&bytes);p.package_digest=package_digest(&raw,&bytes);
        let l=lock(p);let raw_lock=seal_lock(p,&l);
        (entries(raw,bytes),raw_lock)
    }
    pub(super) fn seal(p:&mut Expected,m:&ExecutableManifest,bytes:&[u8])->(Vec<Entry>,Vec<u8>){
        seal_raw(p,serde_json::to_vec(m).unwrap(),bytes.to_vec())
    }
    pub(super) fn mutable_body(m:&mut ExecutableManifest,bytes:&[u8]){
        m.runtime.component_bytes=bytes.len();m.runtime.component_sha256=hex(&sha(bytes));
    }

    #[test]
    fn production_unavailable_and_current_declarative_manifest_schema_unchanged(){
        let (_p,m,_bytes)=fixture();
        assert_eq!(require_executable_snapshot(),Err(SnapshotError::ExecutableSnapshotUnavailable));
        let raw=serde_json::to_string(&m).unwrap();
        assert!(crate::extensions::manifest::parse(&raw).is_err());
        assert_eq!(MAX_COMPONENT_BYTES,1024*1024);assert_eq!(WORKER_ABI,"1.0.0");
    }
    #[test]
    fn exact_immutable_snapshot_retains_owned_bytes_but_worker_validation_remains_pending(){
        let (mut p,m,mut bytes)=fixture();let(mut e,mut raw_lock)=seal(&mut p,&m,&bytes);
        let manifest=e[0].bytes.clone();let original=bytes.clone();let lock_copy=raw_lock.clone();
        e.reverse(); // package framing uses fixed names/order, not archive enumeration order
        let snapshot=verify_candidate(e,raw_lock.clone(),&p).unwrap();
        // Change producer-owned sibling copies after capture; snapshot cannot
        // see mutable paths or caller-owned buffer versions.
        bytes[7]^=1;raw_lock[0]^=1;
        assert_eq!(snapshot.manifest.as_ref(),manifest.as_slice());
        assert_eq!(snapshot.component.as_ref(),original.as_slice());
        assert_eq!(snapshot.source_lock.as_ref(),lock_copy.as_slice());
        assert_eq!(snapshot.validation,Validation::WorkerTypeAndImportsUnvalidated);
        assert_eq!(snapshot.verify_retained(&p),Ok(()));
        assert_eq!(require_executable_snapshot(),Err(SnapshotError::ExecutableSnapshotUnavailable));
    }
    #[test]
    fn ambiguous_entries_extra_native_traversal_duplicates_and_nonregular_modes_refused(){
        let (mut p,m,bytes)=fixture();
        for name in ["../component.wasm","/component.wasm","./component.wasm","x/component.wasm","COMPONENT.WASM",
            "component.dll","component.exe","component.so","component.dylib","component.wasm:stream","component.wasm\\x"]{
            let (mut e,l)=seal(&mut p,&m,&bytes);e[1].name=name.into();
            assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::EntrySet));
        }
        let (mut e,l)=seal(&mut p,&m,&bytes);e[1].name=MANIFEST_NAME.into();
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::EntrySet));
        let (mut e,l)=seal(&mut p,&m,&bytes);e.push(Entry{name:"readme.md".into(),kind:EntryKind::Regular,bytes:vec![1]});
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::EntrySet));
        let (mut e,l)=seal(&mut p,&m,&bytes);e.pop();
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::EntrySet));
        for kind in [EntryKind::Executable,EntryKind::Directory,EntryKind::Symlink,EntryKind::Hardlink,EntryKind::Special]{
            for i in [0,1]{
                let (mut e,l)=seal(&mut p,&m,&bytes);e[i].kind=kind;
                assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::EntryKind));
            }
        }
    }
    #[test]
    fn independently_pinned_manifest_component_package_and_lock_detect_tamper(){
        let (mut p,m,bytes)=fixture();
        for i in [0,1]{
            let(mut e,l)=seal(&mut p,&m,&bytes);e[i].bytes[0]^=1;
            assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Digest));
        }
        let(e,mut l)=seal(&mut p,&m,&bytes);l.push(b' ');
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Digest));
        let(e,l)=seal(&mut p,&m,&bytes);p.package_digest[0]^=1;
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Digest));
        let(e,l)=seal(&mut p,&m,&bytes);p.source_lock_digest=[0;32];
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Scope));
    }
    #[test]
    fn versions_exact_identity_world_abi_and_manifest_declarations_cannot_expand_scope(){
        let(mut p,m,bytes)=fixture();
        let mut variants=Vec::new();
        let mut v=m.clone();v.schema_version=1;variants.push((v,SnapshotError::Version));
        let mut v=m.clone();v.plugin_api_version="2.0.0".into();variants.push((v,SnapshotError::Version));
        for version in ["1.2.4","01.2.3","1.2.3-alpha"]{
            let mut v=m.clone();v.version=version.into();variants.push((v,SnapshotError::Version));
        }
        let mut v=m.clone();v.id="other.transform".into();variants.push((v,SnapshotError::Scope));
        let mut v=m.clone();v.publisher="other".into();variants.push((v,SnapshotError::Scope));
        let mut v=m.clone();v.runtime.kind="native".into();variants.push((v,SnapshotError::RuntimeDeclaration));
        let mut v=m.clone();v.runtime.abi="2.0.0".into();variants.push((v,SnapshotError::RuntimeDeclaration));
        let mut v=m.clone();v.runtime.world="other".into();variants.push((v,SnapshotError::RuntimeDeclaration));
        let mut v=m.clone();v.runtime.entry="../component.wasm".into();variants.push((v,SnapshotError::RuntimeDeclaration));
        let mut v=m.clone();v.runtime.imports=vec!["wasi:filesystem/types".into()];variants.push((v,SnapshotError::RuntimeDeclaration));
        let mut v=m.clone();v.runtime.exports=vec!["run".into(),"run".into()];variants.push((v,SnapshotError::RuntimeDeclaration));
        let mut v=m.clone();v.permissions=vec!["process.launch".into()];variants.push((v,SnapshotError::RuntimeDeclaration));
        let mut v=m.clone();v.activation_events=vec!["startup".into()];variants.push((v,SnapshotError::RuntimeDeclaration));
        for(v,err)in variants{
            let(e,l)=seal(&mut p,&v,&bytes);assert_eq!(verify_candidate(e,l,&p).err(),Some(err));
        }
    }
    #[test]
    fn manifest_unknown_duplicate_and_omitted_import_fields_are_not_ambiguous(){
        let(mut p,m,bytes)=fixture();
        let raw=serde_json::to_string(&m).unwrap();
        for altered in [
            raw.replacen(r#""imports":[]"#,r#""imports":[],"imports":["wasi"]"#,1),
            raw.replacen(r#""imports":[],"#,"",1),
            raw.replacen(r#""imports":[]"#,r#""imports":null"#,1),
            raw.replacen(r#""imports":[]"#,r#""imports":[],"wasi":false"#,1),
        ]{
            assert_ne!(altered,raw);
            let(e,l)=seal_raw(&mut p,altered.into_bytes(),bytes.clone());
            assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Manifest));
        }
    }
    #[test]
    fn independently_pinned_source_lock_cannot_claim_other_origin_material_version_or_package(){
        let(mut p,m,bytes)=fixture();let _=seal(&mut p,&m,&bytes);let original=lock(&p);
        let raw=serde_json::to_vec(&m).unwrap();
        let mut variants=Vec::new();
        let mut v=original.clone();v.schema_version=1;variants.push(v);
        let mut v=original.clone();v.source_kind=SourceKind::Npm;variants.push(v);
        let mut v=original.clone();v.source_locator_sha256="f".repeat(64);variants.push(v);
        let mut v=original.clone();v.resolved_material_sha256="f".repeat(64);variants.push(v);
        let mut v=original.clone();v.plugin_id="foreign.transform".into();variants.push(v);
        let mut v=original.clone();v.publisher="foreign".into();variants.push(v);
        let mut v=original.clone();v.plugin_version="4.5.6".into();variants.push(v);
        let mut v=original.clone();v.app_source_version="9.9.9".into();variants.push(v);
        let mut v=original.clone();v.app_bundle_version="9.9.9".into();variants.push(v);
        let mut v=original.clone();v.manifest_sha256="f".repeat(64);variants.push(v);
        let mut v=original.clone();v.component_sha256="f".repeat(64);variants.push(v);
        let mut v=original.clone();v.package_sha256="f".repeat(64);variants.push(v);
        for l in variants{
            let l=seal_lock(&mut p,&l);
            assert_eq!(verify_candidate(entries(raw.clone(),bytes.clone()),l,&p).err(),Some(SnapshotError::SourceLock));
        }
        let mut l=serde_json::to_string(&original).unwrap();l.pop();l.push_str(r#","schemaVersion":2}"#);
        let l=l.into_bytes();p.source_lock_digest=sha(&l);
        assert_eq!(verify_candidate(entries(raw.clone(),bytes.clone()),l,&p).err(),Some(SnapshotError::SourceLock));
        let(e,l)=seal(&mut p,&m,&bytes);p.resolved_material=[0;32];
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Scope));
    }
    #[test]
    fn bounded_length_digest_header_reject_native_core_wasm_wat_and_truncated_bytes(){
        let(mut p,m,bytes)=fixture();
        let mut v=m.clone();v.runtime.component_bytes+=1;let(e,l)=seal(&mut p,&v,&bytes);
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Digest));
        let mut v=m.clone();v.runtime.component_sha256="f".repeat(64);let(e,l)=seal(&mut p,&v,&bytes);
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Digest));
        for bad in [b"MZnative".to_vec(),vec![0x7f,b'E',b'L',b'F',2,1,1,0],
            vec![0,b'a',b's',b'm',1,0,0,0],b"(component)".to_vec(),vec![0,b'a',b's',b'm',0x0d,0,1]]{
            let mut v=m.clone();mutable_body(&mut v,&bad);let(e,l)=seal(&mut p,&v,&bad);
            assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::ComponentFormat));
        }
        let mut huge=vec![0;MAX_COMPONENT_BYTES+1];huge[..8].copy_from_slice(&COMPONENT_MAGIC);
        let mut v=m.clone();mutable_body(&mut v,&huge);let(e,l)=seal(&mut p,&v,&huge);
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Bounds));
        let(e,mut l)=seal(&mut p,&m,&bytes);l.resize(MAX_LOCK_BYTES+1,b' ');
        p.source_lock_digest=sha(&l);
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::Bounds));
    }
    #[cfg(unix)]
    #[test]
    fn real_synthetic_link_and_executable_metadata_cannot_be_mislabeled_regular(){
        // This is only fixture materialization, not a production directory
        // acquisition implementation. Real source reading/race protection
        // must be delivered separately; links are never opened by the fixture.
        use std::{fs,os::unix::fs::{symlink,MetadataExt,PermissionsExt},path::Path};
        fn fixture_entry(path:&Path)->Entry{
            let meta=fs::symlink_metadata(path).unwrap();
            let kind=if meta.file_type().is_symlink(){EntryKind::Symlink}
                else if meta.is_dir(){EntryKind::Directory}
                else if !meta.is_file(){EntryKind::Special}
                else if meta.nlink()!=1{EntryKind::Hardlink}
                else if meta.mode()&0o111!=0{EntryKind::Executable}
                else{EntryKind::Regular};
            Entry{name:COMPONENT_NAME.into(),kind,bytes:if kind==EntryKind::Regular{fs::read(path).unwrap()}else{vec![]}}
        }
        let temp=tempfile::tempdir().unwrap();let outside=temp.path().join("fixture-only-bytes");
        let(mut p,m,bytes)=fixture();fs::write(&outside,&bytes).unwrap();
        let component=temp.path().join(COMPONENT_NAME);
        symlink(&outside,&component).unwrap();
        let(mut e,l)=seal(&mut p,&m,&bytes);e[1]=fixture_entry(&component);
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::EntryKind));
        fs::remove_file(&component).unwrap();fs::hard_link(&outside,&component).unwrap();
        let(mut e,l)=seal(&mut p,&m,&bytes);e[1]=fixture_entry(&component);
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::EntryKind));
        fs::remove_file(&component).unwrap();fs::write(&component,&bytes).unwrap();
        fs::set_permissions(&component,fs::Permissions::from_mode(0o700)).unwrap();
        let(mut e,l)=seal(&mut p,&m,&bytes);e[1]=fixture_entry(&component);
        assert_eq!(verify_candidate(e,l,&p).err(),Some(SnapshotError::EntryKind));
    }
}

#[cfg(test)]
pub(super) mod acquisition_fixture;

// Inert persistence; native validated byte snapshots remain inactive and cannot authorize execution.
pub(crate) mod quarantine;
