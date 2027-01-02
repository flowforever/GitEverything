//! Single-file immutable snapshot registry. Every mutation holds the existing
//! cross-process app-store lock (but fails CLOSED if acquisition fails) and
//! persists the new complete registry atomically. No source folder is retained
//! as a live execution path, and uninstall never removes the user's directory.
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};

use super::{acquisition, invalid, manifest, package, Result};

const STORE_DIR: &str = "extensions-v1";
const DESCRIPTOR_STORE_DIR: &str = "extensions-harness-v1";
const PASSIVE_SLOT_STORE_DIR:&str="extensions-passive-slots-v1";
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Namespace{Declarative,HarnessDescriptor,PassiveSlots,Builtin}
mod builtin;
pub(super) use builtin::{BuiltinEntry, BuiltinToggle};
const BUILTIN_STORE_DIR: &str = "extensions-builtin-v1";
const STORE_FILE: &str = "registry.json";
const MAX_INSTALLED: usize = 32;
const MAX_REGISTRY: usize = 12 * 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionSummary {
    id: String,
    display_name: String,
    version: String,
    publisher: String,
    runtime_kind: String,
    manifest_schema_version: u32,
    #[serde(skip_serializing_if="Option::is_none")]
    descriptor_conflict: Option<bool>,
    #[serde(skip_serializing_if="Option::is_none")]
    descriptor_retired: Option<bool>,
    #[serde(skip_serializing_if="Option::is_none")]
    passive_slot_session_only:Option<bool>,
    enabled: bool,
    built_in: bool,
    source: String,
    digest: String,
    #[serde(skip_serializing_if="Option::is_none")]
    source_lock: Option<acquisition::SourceLock>,
    #[serde(skip_serializing_if="Option::is_none")]
    lock_digest: Option<String>,
    permissions: Vec<manifest::Permission>,
    contributes: manifest::Contributions,
}
/// Exact immutable installed identity shown in a declarative lifecycle action.
// A missing nullable lock field is rejected by the explicit deserializer;
// null means an exact *local* snapshot, not a wildcard over source origins.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DeclarativeSnapshotIdentity {
    id: String,
    version: String,
    expected_digest: String,
    #[serde(deserialize_with="required_lock_digest")]
    expected_lock_digest: Option<String>,
}
fn required_lock_digest<'de,D:serde::Deserializer<'de>>(deserializer:D)->std::result::Result<Option<String>,D::Error>{
    Option::<String>::deserialize(deserializer)
}
impl DeclarativeSnapshotIdentity{
    fn find(&self,registry:&Registry)->Result<usize>{
        let i=registry.find(&self.id)?;
        let installed=&registry.packages[i];
        let manifest=installed.snapshot.validate()?;
        if manifest.is_harness_descriptor()||manifest.version!=self.version||
            installed.snapshot.digest!=self.expected_digest||
            installed.remote_origin.as_ref().map(|r|r.lock_digest.as_str())!=self.expected_lock_digest.as_deref(){
            return Err(invalid("Installed extension changed; refresh before continuing."));
        }
        Ok(i)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryState {
    developer_mode: bool,
    #[serde(skip_serializing_if="Option::is_none")]
    built_ins: Option<Vec<BuiltinEntry>>,
    plugins: Vec<ExtensionSummary>,
    curated_harnesses: [super::curated_harness::CuratedHarnessStatus; 2],
    harness_descriptors: Vec<ExtensionSummary>,
    harness_descriptor_registry_available: bool,
    #[serde(skip_serializing_if="Vec::is_empty")]
    passive_slot_conflicts:Vec<ExtensionSummary>,
    #[serde(skip_serializing_if="Option::is_none")]
    passive_slot_registry_available:Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Registry {
    schema_version: u32,
    developer_mode: bool,
    packages: Vec<Installed>,
    #[serde(default,skip_serializing_if="Vec::is_empty")]
    builtin_disabled: Vec<String>,
    #[serde(default,skip_serializing_if="is_zero")]
    builtin_epoch: u64,
}
type OwnedRegistry = (Registry, File, Option<[u8;32]>);
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Installed {
    snapshot: package::Snapshot,
    #[serde(default,skip_serializing_if="Option::is_none")]
    remote_origin:Option<RemoteOrigin>,
    // Explicit enable applies to the exact app version. App update or
    // downgrade never silently re-enables an old plugin consent.
    enabled_for_app_version: Option<String>,
}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct RemoteOrigin{
    source_lock:acquisition::SourceLock,
    lock_digest:String,
}
impl RemoteOrigin{
    fn validate(&self,snapshot:&package::Snapshot)->Result<()>{
        self.source_lock.validate_stored_snapshot(snapshot)?;
        if self.source_lock.digest()?!=self.lock_digest{
            return Err(invalid("Saved extension source lock digest mismatch."));
        }
        Ok(())
    }
}
fn is_zero(value:&u64)->bool{*value==0}
impl Default for Registry {
    fn default() -> Self {
        Self {schema_version:1,developer_mode:false,packages:Vec::new(),builtin_disabled:vec![],builtin_epoch:0}
    }
}
impl Installed {
    fn summary(&self, dev:bool, current:&str, compatibility:&str)->Result<ExtensionSummary> {
        let m=self.snapshot.validate_stored()?;
        if let Some(remote)=&self.remote_origin{remote.validate(&self.snapshot)?;}
        let enabled=!m.is_harness_descriptor() && dev && self.enabled_for_app_version.as_deref()==Some(current)
            && m.permissions.is_empty() && manifest::compatible(&m,compatibility).is_ok();
        let descriptor_retired=manifest::retired_descriptor(&m).then_some(true);
        let passive_slot_session_only=m.uses_new_passive_slots().then_some(true);
        Ok(ExtensionSummary{
            id:m.id,display_name:m.display_name,version:m.version,publisher:m.publisher,
            runtime_kind:m.runtime.kind,manifest_schema_version:m.schema_version,descriptor_conflict:None,descriptor_retired,passive_slot_session_only,enabled,built_in:false,
            source:self.remote_origin.as_ref().map_or("local-directory",|r|r.source_lock.kind()).into(),
            source_lock:self.remote_origin.as_ref().map(|r|r.source_lock.clone()),
            lock_digest:self.remote_origin.as_ref().map(|r|r.lock_digest.clone()),
            digest:self.snapshot.digest.clone(),permissions:m.permissions,contributes:m.contributes,
        })
    }
}
impl Registry {
    fn validate(&self,namespace:Namespace)->Result<()> {
        let schema=match namespace{Namespace::Declarative=>1,Namespace::HarnessDescriptor=>2,Namespace::PassiveSlots=>3,Namespace::Builtin=>4};
        if self.schema_version!=schema || self.packages.len()>MAX_INSTALLED ||
            (namespace!=Namespace::Declarative&&self.developer_mode) {
            return Err(invalid("Unsupported or oversized extension registry."));
        }
        if namespace==Namespace::Builtin {
            return builtin::validate_preferences(self);
        }
        if !self.builtin_disabled.is_empty() || self.builtin_epoch!=0 {return Err(invalid("Invalid built-in registry namespace."));}
        let mut ids=HashSet::new();
        for installed in &self.packages {
            let m=installed.snapshot.validate_stored()?;
            if let Some(remote)=&installed.remote_origin{remote.validate(&installed.snapshot)?;}
            if m.is_harness_descriptor()!=(namespace==Namespace::HarnessDescriptor) ||
                m.uses_new_passive_slots()!=(namespace==Namespace::PassiveSlots) ||
                (namespace!=Namespace::Declarative&&installed.enabled_for_app_version.is_some()) ||
                !ids.insert(m.id) || (installed.enabled_for_app_version.is_some() &&
                (!self.developer_mode || !m.permissions.is_empty())) {
                return Err(invalid("Invalid or duplicate extension registry entry."));
            }
            if installed.enabled_for_app_version.as_ref().is_some_and(|v|v.len()>128) {
                return Err(invalid("Invalid extension enabled version."));
            }
        }
        Ok(())
    }
    fn state(&self,current:&str,compatibility:&str,namespace:Namespace)->Result<RegistryState> {
        let mut plugins=self.packages.iter().map(|p|p.summary(self.developer_mode,current,compatibility))
            .collect::<Result<Vec<_>>>()?;
        plugins.sort_by(|a,b|a.id.cmp(&b.id));
        let (plugins,harness_descriptors)=if namespace==Namespace::HarnessDescriptor{(vec![],plugins)}else{(plugins,vec![])};
        Ok(RegistryState{developer_mode:self.developer_mode,built_ins:None,plugins,curated_harnesses: super::curated_harness::statuses(),
            harness_descriptors,harness_descriptor_registry_available:true,passive_slot_conflicts:vec![],passive_slot_registry_available:None})
    }
    fn contains_id(&self,id:&str)->Result<bool>{
        for installed in &self.packages {
            if installed.snapshot.validate_stored()?.id==id{return Ok(true);}
        }
        Ok(false)
    }
    fn find(&self,id:&str)->Result<usize> {
        if !manifest::valid_id(id) { return Err(invalid("Invalid extension ID.")); }
        for (i,p) in self.packages.iter().enumerate() {
            if p.snapshot.validate_stored()?.id==id {return Ok(i);}
        }
        Err(invalid("Extension is not installed."))
    }
    fn require_dev(&self)->Result<()> {
        if self.developer_mode {Ok(())} else {Err(invalid("Enable Developer Mode before installing or enabling local extensions."))}
    }
}

#[derive(Debug,Clone,PartialEq,Eq)]
struct RegistryFileId {
    volume:u64,
    file:[u8;16],
}
fn registry_file_id(file:&File)->Result<RegistryFileId>{
    let meta=file.metadata().map_err(|_|invalid("Passive registry identity unavailable."))?;
    if !package::plain_file(&meta){return Err(invalid("Passive registry identity unavailable."));}
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.ino()==0{return Err(invalid("Passive registry identity unavailable."));}
        let mut id=[0;16];id[..8].copy_from_slice(&meta.ino().to_be_bytes());
        Ok(RegistryFileId{volume:meta.dev(),file:id})
    }
    #[cfg(windows)]
    {
        use std::{ffi::c_void,mem::{size_of,MaybeUninit},os::windows::io::AsRawHandle};
        use windows_sys::Win32::Storage::FileSystem::{FILE_ID_INFO,FileIdInfo,GetFileInformationByHandleEx};
        let mut info=MaybeUninit::<FILE_ID_INFO>::uninit();
        // SAFETY: borrowed live regular file handle and exact writable buffer.
        if unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileIdInfo,info.as_mut_ptr().cast::<c_void>(),size_of::<FILE_ID_INFO>() as u32)}==0{
            return Err(invalid("Passive registry identity unavailable."));
        }
        let info=unsafe{info.assume_init()};
        if info.VolumeSerialNumber==0||info.FileId.Identifier==[0;16]{return Err(invalid("Passive registry identity unavailable."));}
        Ok(RegistryFileId{volume:info.VolumeSerialNumber,file:info.FileId.Identifier})
    }
}
/// The epoch is independent of the persisted registry JSON schema. It is
/// created only for explicit passive admission. Every cooperating mutation
/// rotates the exact token durably before replacing the registry snapshot.
const PASSIVE_EPOCH_FILE:&str="passive-epoch-v1";
const EPOCH_MAGIC:&[u8;8]=b"GEPEV1!!";
const EPOCH_LEN:usize=24;
#[derive(Debug,PartialEq,Eq)]
struct EpochIdentity{file:RegistryFileId,token:[u8;16]}
/// An explicit unlock guard releases the transaction's OS lock even if a
/// Unix child temporarily inherited the open file description across fork
/// before exec (or another duplicate descriptor is still live). Dropping
/// only the original descriptor can leave that lock held until the last
/// duplicate closes. Never unlock before the scoped transaction ends.
struct LockedEpochFile(File);
impl LockedEpochFile{
    fn acquire(file:File)->Result<Self>{
        file.try_lock().map_err(|error|{
            #[cfg(test)]
            {match error{
                std::fs::TryLockError::WouldBlock=>invalid("Passive registry epoch lock busy."),
                std::fs::TryLockError::Error(_)=>invalid("Passive registry epoch lock I/O failure."),
            }}
            #[cfg(not(test))]
            {let _=error;epoch_error()}
        })?;
        Ok(Self(file))
    }
}
impl std::ops::Deref for LockedEpochFile{
    type Target=File;
    fn deref(&self)->&File{&self.0}
}
impl std::ops::DerefMut for LockedEpochFile{
    fn deref_mut(&mut self)->&mut File{&mut self.0}
}
impl Drop for LockedEpochFile{
    fn drop(&mut self){
        // Unlock errors cannot grant authority. Close the owned descriptor
        // regardless; a later lock acquisition still fails closed if busy.
        let _=self.0.unlock();
    }
}
struct PassiveEpoch{file:LockedEpochFile,identity:EpochIdentity}
#[derive(Clone,Copy)]
pub(super) enum PassiveEpochMode{RequireExisting,#[cfg(test)] CreateIfAbsent}
fn epoch_error()->String{invalid("Passive registry epoch unavailable.")}
impl PassiveEpoch{
    fn options()->OpenOptions{
        let mut opts=OpenOptions::new();opts.read(true).write(true);
        #[cfg(unix)]
        {use std::os::unix::fs::OpenOptionsExt;opts.mode(0o600).custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC);}
        #[cfg(windows)]
        {use std::os::windows::fs::OpenOptionsExt;opts.custom_flags(0x00200000).share_mode(0x1|0x2);}
        opts
    }
    fn secure_file(file:&File,path:&Path)->Result<RegistryFileId>{
        let id=registry_file_id(file)?;
        #[cfg(windows)]
        package::verify_registry_file(file,path)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            let fresh=fs::symlink_metadata(path).map_err(|_|epoch_error())?;
            let held=file.metadata().map_err(|_|epoch_error())?;
            if !package::plain_file(&fresh)||fresh.dev()!=held.dev()||fresh.ino()!=held.ino(){return Err(epoch_error());}
        }
        Ok(id)
    }
    fn read_token(file:&mut File)->Result<[u8;16]>{
        if file.metadata().map_err(|_|epoch_error())?.len()!=EPOCH_LEN as u64{return Err(epoch_error());}
        let mut bytes=[0;EPOCH_LEN];
        file.seek(SeekFrom::Start(0)).and_then(|_|file.read_exact(&mut bytes)).map_err(|_|epoch_error())?;
        if &bytes[..8]!=EPOCH_MAGIC{return Err(epoch_error());}
        let token:[u8;16]=bytes[8..].try_into().map_err(|_|epoch_error())?;
        let id=uuid::Uuid::from_bytes(token);
        if id.get_version_num()!=4||id.get_variant()!=uuid::Variant::RFC4122{return Err(epoch_error());}
        Ok(token)
    }
    fn write_token(file:&mut File,token:[u8;16])->Result<()>{
        let mut bytes=[0;EPOCH_LEN];bytes[..8].copy_from_slice(EPOCH_MAGIC);bytes[8..].copy_from_slice(&token);
        file.seek(SeekFrom::Start(0)).and_then(|_|file.write_all(&bytes))
            .and_then(|_|file.flush()).and_then(|_|file.sync_all()).map_err(|_|epoch_error())
    }
    /// The existing cross-process Store lock always precedes this OS lock.
    /// No held registry target or sidecar handle survives an observation.
    /// A same-source contender whose advisory Store lock was evicted cannot
    /// acquire a live epoch file lock. A busy epoch denies, never waits.
    fn existing(path:&Path)->Result<Option<Self>>{
        let meta=match fs::symlink_metadata(path){
            Ok(m)=>m,Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(_)=>return Err(epoch_error()),
        };
        if !package::plain_file(&meta)||meta.len()!=EPOCH_LEN as u64{return Err(epoch_error());}
        let file=Self::options().open(path).map_err(|_|epoch_error())?;
        let id=Self::secure_file(&file,path)?;
        let mut file=LockedEpochFile::acquire(file)?;
        let token=Self::read_token(&mut file)?;
        if Self::secure_file(&file,path)?!=id{return Err(epoch_error());}
        Ok(Some(Self{file,identity:EpochIdentity{file:id,token}}))
    }
    // Only the test and explicitly enabled native-companion fixture can initialize an epoch.
    #[cfg(any(test,feature="native-companion-fixture"))]
    fn create(path:&Path)->Result<Self>{
        // Exclusive create only after a verified installed package and
        // explicit host admission, never ordinary read/enable.
        let file=Self::options().create_new(true).open(path).map_err(|_|epoch_error())?;
        let id=Self::secure_file(&file,path)?;
        let mut file=LockedEpochFile::acquire(file)?;
        let token=*uuid::Uuid::new_v4().as_bytes();
        Self::write_token(&mut file,token)?;
        if Self::read_token(&mut file)?!=token||Self::secure_file(&file,path)?!=id{return Err(epoch_error());}
        // A crash before the registry mutation can only leave a fresh epoch
        // or malformed record. A missing/corrupt record never restores an old lease.
        #[cfg(unix)]
        if let Some(parent)=path.parent(){File::open(parent).and_then(|f|f.sync_all()).map_err(|_|epoch_error())?;}
        Ok(Self{file,identity:EpochIdentity{file:id,token}})
    }
    fn verify(&mut self,path:&Path)->Result<()>{
        if Self::secure_file(&self.file,path)?!=self.identity.file||Self::read_token(&mut self.file)?!=self.identity.token{return Err(epoch_error());}
        Ok(())
    }
    fn advance(&mut self,path:&Path)->Result<()>{
        self.verify(path)?;
        let token=*uuid::Uuid::new_v4().as_bytes();
        if token==self.identity.token{return Err(epoch_error());}
        // No registry persist is called after any write/flush/sync error.
        // If interrupted before persist, invalidate conservatively even
        // when registry contents and FileID have not changed at all.
        Self::write_token(&mut self.file,token)?;
        if Self::read_token(&mut self.file)?!=token||Self::secure_file(&self.file,path)?!=self.identity.file{return Err(epoch_error());}
        self.identity.token=token;
        Ok(())
    }
}
/// Exact native registry file identity, raw SHA and transaction epoch.
/// No long-lived registry descriptor: Windows cannot portably replace a
/// target with an existing read handle using tempfile's MoveFileExW path.
pub(super) struct RegistryStamp{id:RegistryFileId,digest:[u8;32],epoch:EpochIdentity}
impl RegistryStamp{
    fn new(file:&File,digest:[u8;32],epoch:&PassiveEpoch)->Result<Self>{
        Ok(Self{id:registry_file_id(file)?,digest,epoch:EpochIdentity{
            file:RegistryFileId{volume:epoch.identity.file.volume,file:epoch.identity.file.file},token:epoch.identity.token}})
    }
    pub(super) fn matches(&self,fresh:&Self)->bool{
        self.id==fresh.id&&self.digest==fresh.digest&&self.epoch==fresh.epoch
    }
}
/// Host-only exact installed descriptor query. Expected values are checked
/// against persisted immutable bytes, never treated as authority. No serde,
/// IPC, context/grant flags, or endpoint/path fields.
pub(super) struct DescriptorQuery<'a>{
    pub(super) id:&'a str,pub(super) publisher:&'a str,pub(super) version:&'a str,
    pub(super) package_digest:&'a str,pub(super) contribution:&'a str,
    pub(super) provider:&'a str,pub(super) provider_version:&'a str,
    pub(super) declared_profile_sha:&'a str,pub(super) app_release:&'a str,
    pub(super) requested:&'a [String],
}
/// A locked read of actual installed metadata, NEVER an activation permit.
pub(super) struct DescriptorObservation{
    package:super::broker::PackageIdentity, projection_sha:[u8;32],
    declared_profile_sha:String, adapter:manifest::AgentAdapterDescriptor,
    source_lock_digest:Option<String>, app_release:String,
    requested:Vec<String>,
    stamps:Option<(RegistryStamp,RegistryStamp)>,
}
impl DescriptorObservation{
    pub(super) fn package(&self)->&super::broker::PackageIdentity{&self.package}
    pub(super) fn projection_sha(&self)->[u8;32]{self.projection_sha}
    pub(super) fn declared_profile_sha(&self)->&str{&self.declared_profile_sha}
    pub(super) fn adapter(&self)->&manifest::AgentAdapterDescriptor{&self.adapter}
    pub(super) fn app_release(&self)->&str{&self.app_release}
    pub(super) fn requested(&self)->&[String]{&self.requested}
    /// Missing either epoch is explicitly not revalidatable across prompts.
    /// No read creates epoch/consent or enables a descriptor.
    pub(super) fn revalidates(&self,fresh:&Self)->bool{
        self.package==fresh.package&&self.projection_sha==fresh.projection_sha&&
        self.declared_profile_sha==fresh.declared_profile_sha&&self.adapter==fresh.adapter&&
        self.source_lock_digest==fresh.source_lock_digest&&self.app_release==fresh.app_release&&
        self.requested==fresh.requested&&match (&self.stamps,&fresh.stamps){
            (Some((a,b)),Some((c,d)))=>a.matches(c)&&b.matches(d),
            _=>false,
        }
    }
}
const DESCRIPTOR_PROJECTION_DOMAIN:&[u8]=b"GitEverything Harness Descriptor Projection V2\0";
/// Canonical semantic projection of the validated v2 manifest, not the raw
/// signed profile, package or authorization digest. Remove only the declared
/// profile reference, so generating the profile cannot require a SHA fixed
/// point. Keys sorted recursively even with serde preserve_order enabled.
fn descriptor_projection(m:&manifest::Manifest)->Result<[u8;32]>{
    if !m.is_harness_descriptor(){return Err(invalid("Invalid Harness descriptor projection."));}
    let mut value=serde_json::to_value(m).map_err(|_|invalid("Cannot encode Harness descriptor projection."))?;
    let adapter=value.get_mut("contributes").and_then(|v|v.get_mut("agentAdapters"))
        .and_then(|v|v.as_array_mut()).and_then(|v|if v.len()==1{v.first_mut()}else{None})
        .and_then(|v|v.as_object_mut()).ok_or_else(||invalid("Invalid Harness descriptor projection."))?;
    if adapter.remove("declaredProfileSha256").is_none(){return Err(invalid("Invalid Harness descriptor projection."));}
    fn canonical(v:&serde_json::Value,out:&mut String)->Result<()>{
        match v{
            serde_json::Value::Object(m)=>{
                out.push('{');let mut keys=m.keys().collect::<Vec<_>>();keys.sort();
                for (i,k) in keys.into_iter().enumerate(){if i>0{out.push(',');}
                    out.push_str(&serde_json::to_string(k).map_err(|_|invalid("Cannot encode descriptor key."))?);
                    out.push(':');canonical(m.get(k).ok_or_else(||invalid("Missing descriptor key."))?,out)?;
                }out.push('}');
            },
            serde_json::Value::Array(a)=>{out.push('[');for(i,v)in a.iter().enumerate(){if i>0{out.push(',');}canonical(v,out)?;}out.push(']');},
            _=>out.push_str(&serde_json::to_string(v).map_err(|_|invalid("Cannot encode descriptor value."))?),
        }Ok(())
    }
    let mut encoded=String::new();canonical(&value,&mut encoded)?;
    let mut h=ring::digest::Context::new(&ring::digest::SHA256);
    h.update(DESCRIPTOR_PROJECTION_DOMAIN);h.update(&(encoded.len() as u64).to_be_bytes());h.update(encoded.as_bytes());
    Ok(h.finish().as_ref().try_into().expect("SHA256 length"))
}
fn exact_lower_digest(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
const COMPANION_CAPS:[(&str,&str);3]=[("subscribe_events","subscribeEvents"),("send_message","sendMessage"),("cancel_run","cancelRun")];
fn requested_companion_caps(requested:&[String],declared:&[String])->bool{
    !requested.is_empty()&&requested.len()<=COMPANION_CAPS.len()&&
    COMPANION_CAPS.iter().filter(|(wire,_)|requested.iter().any(|r|r.as_str()==*wire))
        .map(|(wire,_)|*wire).eq(requested.iter().map(String::as_str))&&
    requested.iter().all(|r|COMPANION_CAPS.iter().any(|(wire,manifest)|r.as_str()==*wire&&declared.iter().any(|d|d.as_str()==*manifest)))
}

pub struct Store {
    app_data: PathBuf,
    app_version: String,
    compatibility_version: String,
    namespace: Namespace,
}
impl Store {
    pub fn new(app_data:PathBuf, compatibility_version:String, app_version:String)->Self {
        Self{app_data,app_version,compatibility_version,namespace:Namespace::Declarative}
    }
    fn descriptor_store(&self)->Self {
        Self{app_data:self.app_data.clone(),app_version:self.app_version.clone(),
            compatibility_version:self.compatibility_version.clone(),namespace:Namespace::HarnessDescriptor}
    }
    fn dir(&self)->PathBuf {self.app_data.join(match self.namespace{Namespace::Declarative=>STORE_DIR,Namespace::HarnessDescriptor=>DESCRIPTOR_STORE_DIR,Namespace::PassiveSlots=>PASSIVE_SLOT_STORE_DIR,Namespace::Builtin=>BUILTIN_STORE_DIR})}
    fn empty(&self)->Registry {
        Registry{schema_version:match self.namespace{Namespace::Declarative=>1,Namespace::HarnessDescriptor=>2,Namespace::PassiveSlots=>3,Namespace::Builtin=>4},..Registry::default()}
    }
    fn path(&self)->PathBuf {self.dir().join(STORE_FILE)}
    fn epoch_path(&self)->PathBuf {self.dir().join(PASSIVE_EPOCH_FILE)}
    fn directory(&self,create:bool)->Result<bool> {
        if create {fs::create_dir_all(&self.app_data).map_err(|_|invalid("Extension storage is unavailable."))?;}
        let parent=match fs::symlink_metadata(&self.app_data) {
            Ok(m)=>m,
            Err(e) if e.kind()==std::io::ErrorKind::NotFound && !create=>return Ok(false),
            Err(_)=>return Err(invalid("Cannot inspect extension storage.")),
        };
        if !package::plain_dir(&parent) {return Err(invalid("Extension storage directory is redirected."));}
        let dir=self.dir();
        if create {
            #[cfg(unix)] let mut builder=fs::DirBuilder::new();
            #[cfg(not(unix))] let builder=fs::DirBuilder::new();
            #[cfg(unix)] {use std::os::unix::fs::DirBuilderExt;builder.mode(0o700);}
            match builder.create(&dir) {
                Ok(())=>{},
                Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>{},
                Err(_)=>return Err(invalid("Cannot create extension storage.")),
            }
        }
        match fs::symlink_metadata(dir) {
            Ok(m) if package::plain_dir(&m)=>Ok(true),
            Ok(_)=>Err(invalid("Extension storage directory is redirected.")),
            Err(e) if e.kind()==std::io::ErrorKind::NotFound && !create=>Ok(false),
            Err(_)=>Err(invalid("Cannot inspect extension storage.")),
        }
    }
    fn read(&self)->Result<Registry>{
        Ok(self.read_owned(false)?.map_or_else(||self.empty(),|(registry,_,_)|registry))
    }
    // Read exact immutable registry bytes and retain the opened file only
    // within the current trusted transaction to capture native identity.
    fn read_owned(&self,with_identity:bool)->Result<Option<OwnedRegistry>> {
        if !self.directory(false)? {return Ok(None);}
        let path=self.path();
        let meta=match fs::symlink_metadata(&path) {
            Ok(m)=>m,
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),
            Err(_)=>return Err(invalid("Cannot inspect extension registry.")),
        };
        if !package::plain_file(&meta)||meta.len()>MAX_REGISTRY as u64 {
            return Err(invalid("Extension registry file is linked or too large."));
        }
        let mut opts=OpenOptions::new();opts.read(true);
        #[cfg(unix)]
        {use std::os::unix::fs::OpenOptionsExt;opts.custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC);}
        #[cfg(windows)]
        {use std::os::windows::fs::OpenOptionsExt;opts.custom_flags(0x00200000);}
        let file=opts.open(&path).map_err(|_|invalid("Cannot open extension registry."))?;
        let opened=file.metadata().map_err(|_|invalid("Cannot inspect opened registry."))?;
        if !package::plain_file(&opened)||opened.len()>MAX_REGISTRY as u64 {
            return Err(invalid("Invalid opened extension registry."));
        }
        #[cfg(windows)]
        package::verify_registry_file(&file,&path)?;
        // The GUI may atomically replace the file while an unlocked read is in
        // progress; the securely opened, no-follow regular file handle retains
        // whichever complete snapshot it actually acquired.
        let mut bytes=Vec::new();
        (&file).take(MAX_REGISTRY as u64+1).read_to_end(&mut bytes)
            .map_err(|_|invalid("Cannot read extension registry."))?;
        if bytes.len()>MAX_REGISTRY {return Err(invalid("Extension registry exceeds storage limit."));}
        let registry:Registry=serde_json::from_slice(&bytes).map_err(|_|invalid("Invalid extension registry file."))?;
        registry.validate(self.namespace)?;
        // Ordinary preview reads do not compute another whole-file digest.
        let digest=if with_identity{
            Some(ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref().try_into()
                .map_err(|_|invalid("Cannot establish registry identity."))?)
        }else{None};
        Ok(Some((registry,file,digest)))
    }
    /// Hold the real cross-process store lock across exact snapshot admission
    /// and bounded synchronous host state update. No callbacks to renderer,
    /// providers, or untrusted code; caller must not reenter this Store.
    pub(super) fn with_enabled_passive_snapshot<T>(&self,id:&str,expected_digest:&str,app_version:&str,mode:PassiveEpochMode,
        apply:impl FnOnce(super::broker::PackageIdentity,RegistryStamp,&[manifest::Permission])->Result<T>)->Result<T>{
        if self.namespace!=Namespace::Declarative||app_version!=self.app_version||!self.directory(false)?{return Err(invalid("Passive package unavailable."));}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Passive registry is unavailable."));}
        let existing_epoch=PassiveEpoch::existing(&self.epoch_path())?;
        if matches!(mode,PassiveEpochMode::RequireExisting)&&existing_epoch.is_none(){return Err(epoch_error());}
        let (registry,file,digest)=self.read_owned(true)?.ok_or_else(||invalid("Passive package unavailable."))?;
        if self.passive_store().read()?.contains_id(id)?{return Err(invalid("Passive package namespace conflict."));}
        let installed=&registry.packages[registry.find(id)?];
        let m=installed.snapshot.validate()?;
        manifest::compatible(&m,&self.compatibility_version)?;
        if !registry.developer_mode||installed.enabled_for_app_version.as_deref()!=Some(self.app_version.as_str())||
            installed.snapshot.digest!=expected_digest{return Err(invalid("Passive package unavailable."));}
        let package=super::broker::PackageIdentity::verified(m.id,m.publisher,m.version,installed.snapshot.digest.clone())
            .map_err(|_|invalid("Passive package unavailable."))?;
        let mut epoch=match existing_epoch{
            Some(epoch)=>epoch,
            #[cfg(test)]
            None if matches!(mode,PassiveEpochMode::CreateIfAbsent)=>PassiveEpoch::create(&self.epoch_path())?,
            None=>return Err(epoch_error()),
        };
        epoch.verify(&self.epoch_path())?;
        let stamp=RegistryStamp::new(&file,digest.ok_or_else(||invalid("Passive registry identity unavailable."))?,&epoch)?;
        // No target file survives state publication; epoch lock remains
        // scoped through the synchronous callback under the Store guard.
        drop(file);
        let result=apply(package,stamp,&m.permissions);
        drop(epoch);
        result
    }
    /// Resolve actual v2 metadata under ordinary v1 -> v2 descriptor store
    /// locks, then existing native epoch locks in that order. This does not
    /// create either epoch, enable an entry, trust a declaration, call a
    /// renderer/provider, or authorize a connection. No async work or
    /// untrusted callbacks while locks are held.
    pub(super) fn with_current_harness_descriptor<T>(&self,q:&DescriptorQuery<'_>,
        apply:impl FnOnce(DescriptorObservation)->Result<T>)->Result<T>{
        if self.namespace!=Namespace::Declarative||q.app_release!=self.app_version||
            !matches!(q.provider,"opencode"|"pi")||!manifest::valid_id(q.id)||!exact_lower_digest(q.package_digest)||
            !exact_lower_digest(q.declared_profile_sha)||!self.directory(false)?{
            return Err(invalid("Harness descriptor unavailable."));
        }
        let legacy_guard=crate::store_lock::lock_store(&self.path());
        if !legacy_guard.acquired(){return Err(invalid("Harness descriptor registry is busy."));}
        let descriptor=self.descriptor_store();
        if !descriptor.directory(false)?{return Err(invalid("Harness descriptor unavailable."));}
        let descriptor_guard=crate::store_lock::lock_store(&descriptor.path());
        if !descriptor_guard.acquired(){return Err(invalid("Harness descriptor registry is busy."));}
        let mut legacy_epoch=PassiveEpoch::existing(&self.epoch_path())?;
        let mut descriptor_epoch=PassiveEpoch::existing(&descriptor.epoch_path())?;
        let (legacy,legacy_file,legacy_digest)=self.read_owned(true)?.ok_or_else(||invalid("Harness descriptor unavailable."))?;
        legacy.require_dev()?;
        if legacy.contains_id(q.id)?||self.passive_store().read()?.contains_id(q.id)?{return Err(invalid("Harness descriptor namespace conflict."));}
        let (registry,descriptor_file,descriptor_digest)=descriptor.read_owned(true)?.ok_or_else(||invalid("Harness descriptor unavailable."))?;
        let installed=&registry.packages[registry.find(q.id)?];
        let m=installed.snapshot.validate()?;
        manifest::compatible(&m,&self.compatibility_version)?;
        let [adapter]=m.contributes.agent_adapters.as_deref().unwrap_or_default()else{return Err(invalid("Harness descriptor unavailable."));};
        if !m.is_harness_descriptor()||installed.enabled_for_app_version.is_some()||m.id!=q.id||
            m.publisher!=q.publisher||m.version!=q.version||installed.snapshot.digest!=q.package_digest||
            adapter.id!=q.contribution||adapter.provider!=q.provider||adapter.provider_version!=q.provider_version||
            adapter.protocol_version!=1||adapter.transport!="local-companion"||
            adapter.declared_profile_sha256!=q.declared_profile_sha||
            !requested_companion_caps(q.requested,&adapter.capabilities){
            return Err(invalid("Harness descriptor identity or requested capabilities changed."));
        }
        let package=super::broker::PackageIdentity::verified(m.id.clone(),m.publisher.clone(),m.version.clone(),installed.snapshot.digest.clone())
            .map_err(|_|invalid("Harness descriptor unavailable."))?;
        let projection_sha=descriptor_projection(&m)?;
        // Existing epochs alone do not grant access. A strict future
        // revalidation must require both native identities; absence never
        // becomes a reusable authority. Lock sidecars held through apply.
        let stamps=match (&mut legacy_epoch,&mut descriptor_epoch){
            (Some(a),Some(b))=>{
                a.verify(&self.epoch_path())?;b.verify(&descriptor.epoch_path())?;
                Some((RegistryStamp::new(&legacy_file,legacy_digest.ok_or_else(epoch_error)?,a)?,
                      RegistryStamp::new(&descriptor_file,descriptor_digest.ok_or_else(epoch_error)?,b)?))
            },_=>None,
        };
        drop(legacy_file);drop(descriptor_file);
        let result=apply(DescriptorObservation{package,projection_sha,declared_profile_sha:adapter.declared_profile_sha256.clone(),
            adapter:adapter.clone(),source_lock_digest:installed.remote_origin.as_ref().map(|r|r.lock_digest.clone()),
            app_release:self.app_version.clone(),requested:q.requested.to_vec(),stamps});
        drop(descriptor_epoch);drop(legacy_epoch);drop(descriptor_guard);drop(legacy_guard);
        result
    }
    /// Test-only initialization of both epoch sidecars for a disposable
    /// installed descriptor. No production caller can create this receipt
    /// or bypass the explicit native admission/consent boundary.
    #[cfg(any(test,feature="native-companion-fixture"))]
    pub(super) fn initialize_fixture_descriptor_epochs(&self)->Result<()>{
        if self.namespace!=Namespace::Declarative||!self.directory(false)?{return Err(epoch_error());}
        let ordinary=crate::store_lock::lock_store(&self.path());
        if !ordinary.acquired(){return Err(epoch_error());}
        let descriptor=self.descriptor_store();
        if !descriptor.directory(false)?{return Err(epoch_error());}
        let separate=crate::store_lock::lock_store(&descriptor.path());
        if !separate.acquired(){return Err(epoch_error());}
        self.read()?.require_dev()?;
        if descriptor.read()?.packages.is_empty(){return Err(epoch_error());}
        drop(PassiveEpoch::create(&self.epoch_path())?);
        drop(PassiveEpoch::create(&descriptor.epoch_path())?);
        Ok(())
    }
    fn persist(&self,registry:&Registry)->Result<()> {
        registry.validate(self.namespace)?;
        if !self.directory(false)? {return Err(invalid("Extension storage disappeared."));}
        let path=self.path();
        match fs::symlink_metadata(&path) {
            Ok(m) if !package::plain_file(&m)=>return Err(invalid("Extension registry is redirected.")),
            Ok(_)=>{},
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},
            Err(_)=>return Err(invalid("Cannot inspect extension registry path.")),
        }
        let bytes=serde_json::to_vec(registry).map_err(|_|invalid("Cannot serialize extension registry."))?;
        if bytes.len()>MAX_REGISTRY{return Err(invalid("Extension registry exceeds storage limit."));}
        #[cfg(windows)]
        {windows_commit::commit(self,&bytes)}
        #[cfg(not(windows))]
        {
        let mut staged=tempfile::NamedTempFile::new_in(self.dir()).map_err(|_|invalid("Cannot stage extension registry."))?;
        staged.write_all(&bytes).and_then(|_|staged.flush()).and_then(|_|staged.as_file().sync_all())
            .map_err(|_|invalid("Cannot write extension registry."))?;
        staged.persist(path).map_err(|_|invalid("Cannot commit extension registry."))?;
        // The atomic rename already committed. A best-effort directory fsync
        // strengthens crash durability on Unix; never report a failed/rolled
        // back transaction after the rename succeeded.
        #[cfg(unix)]
        {let _=fs::File::open(self.dir()).and_then(|d|d.sync_all());}
        Ok(())
        }
    }
    fn mutate(&self,change:impl FnOnce(&mut Registry)->Result<()>)->Result<RegistryState> {
        self.mutate_inner(change,|epoch,path|epoch.advance(path),Self::persist)
    }
    // Private deterministic fault seam for transaction tests; production
    // always supplies the fixed epoch advance and original registry persist.
    fn mutate_inner(&self,change:impl FnOnce(&mut Registry)->Result<()>,
        advance:impl FnOnce(&mut PassiveEpoch,&Path)->Result<()>,
        commit:impl FnOnce(&Self,&Registry)->Result<()>)->Result<RegistryState>{
        self.directory(true)?;
        // This existing lock helper is deliberately fail-open for best-effort
        // journals; registry uses its acquired() bit to make it fail CLOSED.
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Extension registry is busy; retry after the current operation."));}
        let mut epoch=PassiveEpoch::existing(&self.epoch_path())?;
        let mut registry=self.read()?;
        change(&mut registry)?;
        let state=registry.state(&self.app_version,&self.compatibility_version,self.namespace)?;
        // This includes successful no-op, enable, disable, uninstall and
        // reinstall mutations. Pre-invalidate before any registry commit.
        // Ordinary no-sidecar state remains the original persist path.
        // Recheck if absent initially; a sidecar unexpectedly created since
        // read must also be pre-invalidated rather than silently bypassed.
        if epoch.is_none(){epoch=PassiveEpoch::existing(&self.epoch_path())?;}
        if let Some(epoch)=&mut epoch{advance(epoch,&self.epoch_path())?;}
        commit(self,&registry)?;
        drop(epoch);
        drop(guard);
        Ok(if self.namespace==Namespace::Declarative{self.with_builtins(self.with_descriptors(self.with_passive_slots(state)))}else{state})
    }
    /// Host-only diagnostic snapshot. This is not an authorization or
    /// activation lease: the registry may change immediately after this read.
    /// No source directory, worker path, package bytes or capability handle
    /// can be obtained through this boundary.
    pub(crate) fn inspect_worker_readiness(
        &self,id:&str,expected_digest:&str,expected_app_version:&str,
    )->super::worker_readiness::Readiness {
        use super::worker_readiness::{Blocker,Readiness};
        if self.namespace!=Namespace::Declarative||!manifest::valid_id(id)||expected_digest.len()!=64||
            !expected_digest.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))||
            expected_app_version!=self.app_version {
            return Readiness::blocked(Blocker::IdentityMismatch);
        }
        let registry=match self.read() {
            Ok(r)=>r,Err(_)=>return Readiness::blocked(Blocker::RegistryInvalid),
        };
        let index=match registry.find(id) {
            Ok(i)=>i,Err(_)=>return Readiness::blocked(Blocker::NotInstalled),
        };
        let installed=&registry.packages[index];
        if expected_digest!=installed.snapshot.digest {
            return Readiness::blocked(Blocker::IdentityMismatch);
        }
        let m=match installed.snapshot.validate() {
            Ok(m)=>m,Err(_)=>return Readiness::blocked(Blocker::RegistryInvalid),
        };
        if manifest::compatible(&m,&self.compatibility_version).is_err() {
            return Readiness::blocked(Blocker::IncompatibleApp);
        }
        if !registry.developer_mode||
            installed.enabled_for_app_version.as_deref()!=Some(self.app_version.as_str()) {
            return Readiness::blocked(Blocker::Disabled);
        }
        if !m.permissions.is_empty() {
            return Readiness::blocked(Blocker::CapabilityGrantUnavailable);
        }
        // A declarative manifest never grants execution, even if enabled.
        // Keep this closed until a separately reviewed executable snapshot
        // schema and native packaging/sandbox evidence exist.
        Readiness::installed_declarative()
    }
    fn with_descriptors(&self,mut state:RegistryState)->RegistryState {
        if self.namespace!=Namespace::Declarative{return state;}
        let other=self.descriptor_store();
        match other.read().and_then(|r|r.state(&other.app_version,&other.compatibility_version,other.namespace)){
            Ok(descriptors)=>{
                state.harness_descriptors=descriptors.harness_descriptors;
                for d in &mut state.harness_descriptors {
                    d.descriptor_conflict=Some(state.plugins.iter().chain(state.passive_slot_conflicts.iter()).any(|p|p.id==d.id));
                }
            },
            Err(_)=>{state.harness_descriptor_registry_available=false;}
        }
        state
    }
    pub fn list(&self)->Result<RegistryState> {
        let state=self.read()?.state(&self.app_version,&self.compatibility_version,self.namespace)?;
        Ok(if self.namespace==Namespace::Declarative{self.with_builtins(self.with_descriptors(self.with_passive_slots(state)))}else{state})
    }
    // Descriptor mutations lock the old v1 store FIRST, then the separate
    // descriptor file. Older clients share the v1 lock, cannot read or mutate
    // the v2 file, and are never required to migrate their immutable bytes.
    fn install_descriptor(&self,installed:Installed)->Result<RegistryState>{
        let manifest=installed.snapshot.validate()?;
        manifest::compatible(&manifest,&self.compatibility_version)?;
        if self.namespace!=Namespace::Declarative||!manifest.is_harness_descriptor(){return Err(invalid("Invalid descriptor namespace."));}
        self.directory(true)?;
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Extension registry is busy; retry."));}
        let legacy=self.read()?;
        legacy.require_dev()?;
        if legacy.contains_id(&manifest.id)?||self.passive_store().read()?.contains_id(&manifest.id)?||executable_quarantine::Quarantine::new(self.app_data.clone()).contains(&manifest.id)?{
            return Err(invalid("An extension with this ID is already installed in another namespace."));
        }
        self.descriptor_store().mutate(move |registry|{
            if registry.contains_id(&manifest.id)?{
                return Err(invalid("A Harness descriptor with this ID is already installed."));
            }
            if registry.packages.len()>=MAX_INSTALLED{return Err(invalid("Harness descriptor registry is full."));}
            registry.packages.push(installed);
            Ok(())
        })?;
        drop(guard);
        self.list()
    }
    pub fn uninstall_descriptor(&self,id:&str,version:&str,expected_digest:&str)->Result<RegistryState>{
        if self.namespace!=Namespace::Declarative||!manifest::valid_id(id) {
            return Err(invalid("Invalid descriptor identity."));
        }
        self.directory(true)?;
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Extension registry is busy; retry."));}
        // Read the legacy store under lock, but do not modify it.
        self.read()?;
        self.descriptor_store().mutate(|registry|{
            let index=registry.find(id)?;
            let installed=&registry.packages[index];
            let m=installed.snapshot.validate_stored()?;
            if !m.is_harness_descriptor()||m.version!=version||installed.snapshot.digest!=expected_digest {
                return Err(invalid("Harness descriptor changed; refresh before uninstalling."));
            }
            registry.packages.remove(index);
            Ok(())
        })?;
        drop(guard);
        self.list()
    }
    fn require_no_descriptor_id(&self,id:&str)->Result<()> {
        // Called inside old v1 mutation lock. If the separate descriptor store
        // is corrupt, uniqueness cannot be proven: no new install. Existing
        // legacy list/enable/disable/uninstall remain usable independently.
        if self.descriptor_store().read()?.contains_id(id)?||self.passive_store().read()?.contains_id(id)?||executable_quarantine::Quarantine::new(self.app_data.clone()).contains(id)?{
            return Err(invalid("A Harness descriptor with this ID is already installed."));
        }
        Ok(())
    }
    pub fn set_dev_mode(&self,enabled:bool)->Result<RegistryState> {
        if self.namespace!=Namespace::Declarative{return Err(invalid("Harness descriptor Developer Mode is unavailable."));}
        self.mutate(|registry|{
            registry.developer_mode=enabled;
            if !enabled {
                for p in &mut registry.packages {p.enabled_for_app_version=None;}
            }
            Ok(())
        })
    }
    pub(super) fn require_developer_mode(&self)->Result<()> { self.read()?.require_dev() }
    pub(super) fn acquired_summary(snapshot:package::Snapshot, source_lock:acquisition::SourceLock)->Result<ExtensionSummary>{
        source_lock.validate_snapshot(&snapshot)?;
        let lock_digest=source_lock.digest()?;
        Installed{snapshot,remote_origin:Some(RemoteOrigin{source_lock,lock_digest}),enabled_for_app_version:None}.summary(false,"",env!("CARGO_PKG_VERSION"))
    }
    pub fn preview(&self,path:&Path)->Result<ExtensionSummary> {
        self.read()?.require_dev()?;
        let snapshot=package::Snapshot::from_directory(path,&self.compatibility_version)?;
        Installed{snapshot,remote_origin:None,enabled_for_app_version:None}.summary(false,&self.app_version,&self.compatibility_version)
    }
    pub fn install(&self,path:&Path,expected_digest:Option<&str>)->Result<RegistryState> {
        self.read()?.require_dev()?;
        let expected_digest=expected_digest.filter(|digest| digest.len()==64 && digest.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b)))
            .ok_or_else(||invalid("Preview the directory before installing an extension."))?;
        let snapshot=package::Snapshot::from_directory(path,&self.compatibility_version)?;
        if expected_digest!=snapshot.digest {
            return Err(invalid("Extension changed since preview. Preview the directory again."));
        }
        let manifest=snapshot.validate()?;
        if manifest.is_harness_descriptor(){
            return self.install_descriptor(Installed{snapshot,remote_origin:None,enabled_for_app_version:None});
        }
        if manifest.uses_new_passive_slots(){
            return self.install_passive_slot(Installed{snapshot,remote_origin:None,enabled_for_app_version:None});
        }
        if self.namespace!=Namespace::Declarative{return Err(invalid("Invalid extension namespace."));}
        self.mutate(move |registry|{
            // Dev mode may have turned off in another window during package read.
            registry.require_dev()?;
            self.require_no_descriptor_id(&manifest.id)?;
            for existing in &registry.packages {
                if existing.snapshot.validate()?.id==manifest.id {
                    return Err(invalid("An extension with this ID is already installed. Uninstall it explicitly before reinstalling."));
                }
            }
            if registry.packages.len()>=MAX_INSTALLED{return Err(invalid("Extension registry is full."));}
            registry.packages.push(Installed{snapshot,remote_origin:None,enabled_for_app_version:None});
            Ok(())
        })
    }
    /// Host-only entry for a network-fetched candidate. Approved cannot be
    /// constructed through serde or IPC: the host must consume the exact
    /// in-memory acquisition preview after both digest approvals. Persist the
    /// unverified source lock alongside the snapshot; install disabled.
    #[allow(dead_code)]
    pub(super) fn install_acquired(&self,approved:acquisition::Approved)->Result<RegistryState>{
        let (lock,snapshot)=approved.into_parts();
        let manifest=snapshot.validate()?;
        manifest::compatible(&manifest,&self.compatibility_version)?;
        lock.validate_snapshot(&snapshot)?;
        let lock_digest=lock.digest()?;
        if manifest.is_harness_descriptor(){
            return self.install_descriptor(Installed{snapshot,remote_origin:Some(RemoteOrigin{source_lock:lock,lock_digest}),enabled_for_app_version:None});
        }
        if manifest.uses_new_passive_slots(){
            return self.install_passive_slot(Installed{snapshot,remote_origin:Some(RemoteOrigin{source_lock:lock,lock_digest}),enabled_for_app_version:None});
        }
        if self.namespace!=Namespace::Declarative{return Err(invalid("Invalid extension namespace."));}
        self.mutate(move |registry|{
            registry.require_dev()?;
            self.require_no_descriptor_id(&manifest.id)?;
            for existing in &registry.packages{
                if existing.snapshot.validate()?.id==manifest.id{
                    return Err(invalid("An extension with this ID is already installed. Uninstall it explicitly before reinstalling."));
                }
            }
            if registry.packages.len()>=MAX_INSTALLED{return Err(invalid("Extension registry is full."));}
            registry.packages.push(Installed{snapshot,remote_origin:Some(RemoteOrigin{source_lock:lock,lock_digest}),
                enabled_for_app_version:None});
            Ok(())
        })
    }
    /// The explicitly selected local directory is re-read and compared with
    /// the reviewed digest. Paths are not stored; local→local does not imply
    /// that an old path has been authenticated.
    pub(super) fn update_directory(&self,path:&Path,expected_digest:Option<&str>,previous:&DeclarativeSnapshotIdentity)->Result<RegistryState>{
        self.read()?.require_dev()?;
        let expected=expected_digest.filter(|d|exact_lower_digest(d))
            .ok_or_else(||invalid("Preview the directory before updating an extension."))?;
        let snapshot=package::Snapshot::from_directory(path,&self.compatibility_version)?;
        if snapshot.digest!=expected{return Err(invalid("Extension changed since preview. Preview the directory again."));}
        let replacement=Installed{snapshot,remote_origin:None,enabled_for_app_version:None};
        self.update_declarative_namespace(previous,replacement)
    }
    /// Consume the same one-use immutable approved candidate as install. No
    /// source fetch happens inside the registry transaction.
    pub(super) fn update_acquired(&self,approved:acquisition::Approved,previous:&DeclarativeSnapshotIdentity)->Result<RegistryState>{
        let (lock,snapshot)=approved.into_parts();
        lock.validate_snapshot(&snapshot)?;
        let lock_digest=lock.digest()?;
        let replacement=Installed{snapshot,remote_origin:Some(RemoteOrigin{source_lock:lock,lock_digest}),enabled_for_app_version:None};
        self.update_declarative_namespace(previous,replacement)
    }
    fn replace_declarative_locked(&self,registry:&mut Registry,previous:&DeclarativeSnapshotIdentity,replacement:Installed)->Result<()>{
        if self.namespace!=Namespace::Declarative{return Err(invalid("Invalid extension namespace."));}
        registry.require_dev()?;
        let index=previous.find(registry)?;
        let current=&registry.packages[index];
        let old=current.snapshot.validate()?;
        let new=replacement.snapshot.validate()?;
        manifest::compatible(&new,&self.compatibility_version)?;
        if new.is_harness_descriptor()||new.uses_new_passive_slots()||old.id!=new.id||old.publisher!=new.publisher||
            !manifest::strictly_newer(&old.version,&new.version)?||
            current.snapshot.digest==replacement.snapshot.digest||replacement.enabled_for_app_version.is_some(){
            return Err(invalid("Update requires the same declarative extension and a strictly newer version."));
        }
        self.require_no_descriptor_id(&new.id)?;
        let same_origin=match (&current.remote_origin,&replacement.remote_origin){
            (None,None)=>true,
            (Some(a),Some(b))=>{
                a.validate(&current.snapshot)?;b.validate(&replacement.snapshot)?;
                a.source_lock.same_update_origin(&b.source_lock)?
            },
            _=>false,
        };
        if !same_origin{return Err(invalid("Update source origin differs; installed extension is unchanged."));}
        // One atomic replacement under the existing cross-process lock, no
        // uninstall gap or permission carryover. Epoch advances before persist;
        // on disk failure old snapshot bytes survive, but leases stay retired.
        registry.packages[index]=replacement;
        Ok(())
    }
    pub fn set_enabled_exact(&self,identity:&DeclarativeSnapshotIdentity,enabled:bool)->Result<RegistryState>{
        if identity.find(&self.read()?).is_ok(){return self.set_enabled_with(|registry|identity.find(registry),enabled)}
        self.enable_passive_exact(identity,enabled)
    }
    pub fn uninstall_exact(&self,identity:&DeclarativeSnapshotIdentity)->Result<RegistryState>{
        if identity.find(&self.read()?).is_ok(){return self.uninstall_with(|registry|identity.find(registry))}
        self.uninstall_passive_exact(identity)
    }
    // Existing isolated broker lifecycle fixtures use ID-only helpers; these
    // are never compiled into production and cannot be called through IPC.
    #[cfg(test)]
    pub fn set_enabled(&self,id:&str,enabled:bool)->Result<RegistryState>{
        self.set_enabled_with(|registry|registry.find(id),enabled)
    }
    #[cfg(test)]
    pub fn uninstall(&self,id:&str)->Result<RegistryState>{
        self.uninstall_with(|registry|registry.find(id))
    }
    fn set_enabled_with(&self,find:impl FnOnce(&Registry)->Result<usize>,enabled:bool)->Result<RegistryState> {
        if self.namespace!=Namespace::Declarative{return Err(invalid("Harness descriptors cannot be enabled."));}
        self.mutate(|registry|{
            let index=find(registry)?;
            if enabled {
                registry.require_dev()?;
                let m=registry.packages[index].snapshot.validate()?;
                if self.passive_store().read()?.contains_id(&m.id)?{return Err(invalid("Extension namespace conflict; resolve the passive slot first."));}
                manifest::compatible(&m,&self.compatibility_version)?;
                if !m.permissions.is_empty() {
                    return Err(invalid("Requested capabilities cannot be granted in this preview. Extension remains disabled."));
                }
            }
            registry.packages[index].enabled_for_app_version=enabled.then(||self.app_version.clone());
            Ok(())
        })
    }
    fn uninstall_with(&self,find:impl FnOnce(&Registry)->Result<usize>)->Result<RegistryState> {
        if self.namespace!=Namespace::Declarative{return Err(invalid("Use exact descriptor identity to uninstall."));}
        self.mutate(|registry|{
            let index=find(registry)?;
            registry.packages.remove(index);
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json,Value};

    fn manifest()->Value{
        json!({"schemaVersion":1,"id":"example.preview","displayName":"Preview","publisher":"example",
            "version":"1.0.0","engines":{"gitEverything":">=0.14.0 <1.0.0","pluginApi":"^1.0.0"},
            "runtime":{"kind":"declarative"},"activationEvents":[],"permissions":[],
            "contributes":{"reviewProfiles":[{"id":"review","title":"Review","prompt":"Read only."}]}})
    }
    fn fixture()->(tempfile::TempDir,PathBuf,Store) {
        let temp=tempfile::tempdir().unwrap();
        let canonical=fs::canonicalize(temp.path()).unwrap();
        let source=canonical.join("source");
        fs::create_dir(&source).unwrap();
        fs::write(source.join("manifest.json"),manifest().to_string()).unwrap();
        let store=Store::new(canonical.join("app-data"),"0.14.0".into(),"1.0.0-preview.1".into());
        (temp,source,store)
    }
    fn descriptor() -> Value {
        let mut m=manifest::tests::descriptor_manifest();
        m["id"]=json!("example.companion");
        m
    }
    fn locked_descriptor_fixture()->(tempfile::TempDir,PathBuf,Store,String){
        let (temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        fs::write(source.join("manifest.json"),descriptor().to_string()).unwrap();
        let preview=store.preview(&source).unwrap();
        store.install(&source,Some(&preview.digest)).unwrap();
        (temp,source,store,preview.digest)
    }
    fn descriptor_query<'a>(digest:&'a str,requested:&'a [String],profile:&'a str)->DescriptorQuery<'a>{
        DescriptorQuery{id:"example.companion",publisher:"example",version:"1.0.0",package_digest:digest,
            contribution:"adapter",provider:"opencode",provider_version:"1.2.3",declared_profile_sha:profile,
            app_release:"1.0.0-preview.1",requested}
    }
    fn current_descriptor(store:&Store,q:&DescriptorQuery<'_>)->DescriptorObservation{
        store.with_current_harness_descriptor(q,Ok).unwrap()
    }
    #[test]
    fn harness_descriptor_locked_observation_is_exact_inert_and_v1_profile_cannot_authorize(){
        let (_temp,_source,store,digest)=locked_descriptor_fixture();
        let caps=vec!["subscribe_events".into(),"send_message".into()];
        let profile="a".repeat(64);let q=descriptor_query(&digest,&caps,&profile);
        let a=current_descriptor(&store,&q);let b=current_descriptor(&store,&q);
        assert_eq!(a.package.digest(),digest);assert_eq!(a.package.id(),"example.companion");
        assert_eq!(a.declared_profile_sha,profile);assert_eq!(a.adapter.provider_version,"1.2.3");
        assert_eq!(a.requested,caps);assert!(a.source_lock_digest.is_none());
        assert!(!a.revalidates(&b));assert!(!store.epoch_path().exists());assert!(!store.descriptor_store().epoch_path().exists());
        assert_eq!(super::super::broker::harness_selection::native_approval::require_current_descriptor_authority(&store,&q),
            Err("profile-binding-unavailable"));
        assert!(!store.list().unwrap().harness_descriptors[0].enabled);
    }
    #[test]
    fn harness_descriptor_projection_excludes_only_profile_reference_and_is_acyclic(){
        let a=descriptor();
        let original=manifest::parse(&a.to_string()).unwrap();
        let observed=descriptor_projection(&original).unwrap();
        assert_eq!(observed.iter().map(|b|format!("{b:02x}")).collect::<String>(), "4a542a0958eede8a8175a275678eaffbf6ebeccbea29d00bab1ee61252837192");
        let mut b=a.clone();b["contributes"]["agentAdapters"][0]["declaredProfileSha256"]=json!("b".repeat(64));
        assert_eq!(observed,descriptor_projection(&manifest::parse(&b.to_string()).unwrap()).unwrap());
        for (key,value) in [("id",json!("other")),("providerVersion",json!("1.2.4")),
            ("capabilities",json!(["subscribeEvents","cancelRun"])),("provider",json!("pi"))]{
            let mut b=a.clone();b["contributes"]["agentAdapters"][0][key]=value;
            assert_ne!(observed,descriptor_projection(&manifest::parse(&b.to_string()).unwrap()).unwrap(),"{key}");
        }
        let mut b=a.clone();b["displayName"]=json!("Changed display");
        assert_ne!(observed,descriptor_projection(&manifest::parse(&b.to_string()).unwrap()).unwrap());
        let mut b=a.clone();b["engines"]["gitEverything"]=json!(">=0.15.0 <1.0.0");
        assert_ne!(observed,descriptor_projection(&manifest::parse(&b.to_string()).unwrap()).unwrap());
    }
    #[test]
    fn harness_descriptor_locked_query_denies_identity_capability_profile_and_dev_mismatch(){
        let (_temp,_source,store,digest)=locked_descriptor_fixture();
        let caps=vec!["subscribe_events".into(),"send_message".into()];let profile="a".repeat(64);
        let bad="b".repeat(64);
        for mode in 0..10{
            let mut q=descriptor_query(&digest,&caps,&profile);
            let extra=vec!["subscribe_events".into(),"host_command".into()];
            let duplicate=vec!["subscribe_events".into(),"subscribe_events".into()];
            match mode{0=>q.package_digest=&bad,1=>q.publisher="foreign",2=>q.version="2.0.0",
                3=>q.contribution="other",4=>q.provider="pi",5=>q.provider_version="1.2.4",
                6=>q.declared_profile_sha=&bad,7=>q.app_release="wrong",8=>q.requested=&extra,_=>q.requested=&duplicate}
            assert!(store.with_current_harness_descriptor::<()>(&q,|_|panic!("invalid query invoked callback")).is_err());
        }
        let q=descriptor_query(&digest,&caps,&profile);store.set_dev_mode(false).unwrap();
        assert!(store.with_current_harness_descriptor(&q,|_|Ok(())).is_err());
    }
    #[test]
    fn harness_descriptor_locked_observation_both_epochs_revoke_on_v1_and_v2_mutation(){
        let (_temp,source,store,digest)=locked_descriptor_fixture();
        let other=store.descriptor_store();
        // Explicit isolated fixture epoch initialization; ordinary reads
        // and all production descriptor installs still never do this.
        {
            let a=crate::store_lock::lock_store(&store.path());assert!(a.acquired());
            let b=crate::store_lock::lock_store(&other.path());assert!(b.acquired());
            drop(PassiveEpoch::create(&store.epoch_path()).unwrap());
            drop(PassiveEpoch::create(&other.epoch_path()).unwrap());
        }
        let caps=vec!["cancel_run".into()];let profile="a".repeat(64);let q=descriptor_query(&digest,&caps,&profile);
        let initial=current_descriptor(&store,&q);assert!(initial.revalidates(&current_descriptor(&store,&q)));
        store.set_dev_mode(true).unwrap();
        let next=current_descriptor(&store,&q);assert!(!initial.revalidates(&next));
        assert!(next.revalidates(&current_descriptor(&store,&q)));
        store.uninstall_descriptor("example.companion","1.0.0",&digest).unwrap();
        assert!(store.with_current_harness_descriptor(&q,|_|Ok(())).is_err());
        store.install(&source,Some(&digest)).unwrap();
        let again=current_descriptor(&store,&q);assert!(!next.revalidates(&again));
        store.set_dev_mode(false).unwrap();assert!(store.with_current_harness_descriptor(&q,|_|Ok(())).is_err());
        store.set_dev_mode(true).unwrap();assert!(!again.revalidates(&current_descriptor(&store,&q)));
    }
    #[test]
    fn harness_descriptor_locked_observation_rejects_busy_both_locks_collision_and_corruption(){
        let (_temp,source,store,digest)=locked_descriptor_fixture();
        let caps=vec!["send_message".into()];let profile="a".repeat(64);let q=descriptor_query(&digest,&caps,&profile);
        let other=store.descriptor_store();
        for path in [store.path(),other.path()]{
            let lock=crate::store_lock::lock_store(&path);assert!(lock.acquired());
            assert!(store.with_current_harness_descriptor(&q,|_|Ok(())).is_err());
            drop(lock);assert!(store.with_current_harness_descriptor(&q,|_|Ok(())).is_ok());
        }
        // Mimic the older v1 writer that could not inspect the v2 registry.
        let mut v1=manifest();v1["id"]=json!("example.companion");
        fs::write(source.join("manifest.json"),v1.to_string()).unwrap();
        let snapshot=package::Snapshot::from_directory(&source,&store.compatibility_version).unwrap();
        {let lock=crate::store_lock::lock_store(&store.path());assert!(lock.acquired());
            let mut legacy=store.read().unwrap();
            legacy.packages.push(Installed{snapshot,remote_origin:None,enabled_for_app_version:None});
            store.persist(&legacy).unwrap();
        }
        assert!(store.with_current_harness_descriptor(&q,|_|Ok(())).is_err());
        store.uninstall("example.companion").unwrap();
        assert!(store.with_current_harness_descriptor(&q,|_|Ok(())).is_ok());
        fs::write(other.path(),b"corrupt descriptor").unwrap();
        assert!(store.with_current_harness_descriptor(&q,|_|Ok(())).is_err());
    }
    #[test]
    fn retired_harness_descriptor_is_removable_never_acquirable_or_authoritative(){
        let (_temp,source,store)=fixture();store.set_dev_mode(true).unwrap();
        let mut old=descriptor();old["contributes"]["agentAdapters"][0]["provider"]=json!("python");
        let raw=old.to_string();
        fs::write(source.join("manifest.json"),&raw).unwrap();
        assert!(store.preview(&source).is_err());
        let snapshot=package::Snapshot::retired_fixture(raw);
        assert!(store.install(&source,Some(&snapshot.digest)).is_err());
        assert!(snapshot.validate().is_err());assert!(snapshot.validate_stored().is_ok());
        let digest=snapshot.digest.clone();
        let installed=Installed{snapshot,enabled_for_app_version:None,remote_origin:None};
        // Simulate the exact old version's persisted inert row, never use current install.
        let other=store.descriptor_store();
        other.mutate(|registry|{registry.packages.push(installed);Ok(())}).unwrap();
        let legacy_bytes=fs::read(store.path()).unwrap();let descriptor_bytes=fs::read(other.path()).unwrap();
        let listed=store.list().unwrap();
        assert_eq!(listed.harness_descriptors.len(),1);
        let row=&listed.harness_descriptors[0];assert!(!row.enabled);assert_eq!(row.descriptor_retired,Some(true));
        assert_eq!(row.digest,digest);
        let caps=vec!["subscribe_events".into()];let profile="a".repeat(64);
        let mut q=descriptor_query(&digest,&caps,&profile);q.provider="python";
        assert!(store.with_current_harness_descriptor::<()>(&q,|_|panic!("retired descriptor authority")).is_err());
        q.provider="opencode";
        assert!(store.with_current_harness_descriptor::<()>(&q,|_|panic!("foreign authority")).is_err());
        assert!(store.set_enabled("example.companion",true).is_err());
        assert!(store.uninstall_descriptor("example.companion","1.0.0",&"0".repeat(64)).is_err());
        assert_eq!(fs::read(other.path()).unwrap(),descriptor_bytes);assert_eq!(fs::read(store.path()).unwrap(),legacy_bytes);
        assert!(store.uninstall_descriptor("example.companion","1.0.0",&digest).unwrap().harness_descriptors.is_empty());
        assert_eq!(fs::read(store.path()).unwrap(),legacy_bytes);
    }
    #[test]
    fn retired_remote_descriptor_preserves_exact_source_lock_and_refuses_acquisition(){
        let (_temp,_source,store)=fixture();store.set_dev_mode(true).unwrap();
        let mut old=descriptor();old["contributes"]["agentAdapters"][0]["provider"]=json!("python");
        let snapshot=package::Snapshot::retired_fixture(old.to_string());let digest=snapshot.digest.clone();
        let source_lock=acquisition::retired_source_fixture(&snapshot).unwrap();
        assert!(source_lock.validate_snapshot(&snapshot).is_err());
        assert!(source_lock.validate_stored_snapshot(&snapshot).is_ok());
        assert!(Store::acquired_summary(snapshot.clone(),source_lock.clone()).is_err());
        let lock_digest=source_lock.digest().unwrap();
        let other=store.descriptor_store();
        let installed=Installed{snapshot,enabled_for_app_version:None,
            remote_origin:Some(RemoteOrigin{source_lock,lock_digest:lock_digest.clone()})};
        other.mutate(|registry|{registry.packages.push(installed);Ok(())}).unwrap();
        let before=fs::read(other.path()).unwrap();
        let state=store.list().unwrap();let row=&state.harness_descriptors[0];
        assert!(!row.enabled);assert_eq!(row.descriptor_retired,Some(true));assert_eq!(row.lock_digest.as_deref(),Some(lock_digest.as_str()));
        assert_eq!(fs::read(other.path()).unwrap(),before);
        assert!(store.uninstall_descriptor("example.companion","1.0.0",&digest).unwrap().harness_descriptors.is_empty());
    }
    #[test]
    fn harness_descriptor_install_is_separate_downgrade_safe_and_exact_uninstall() {
        let (_temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        let review=store.preview(&source).unwrap();
        store.install(&source,Some(&review.digest)).unwrap();
        store.set_enabled("example.preview",true).unwrap();
        let legacy_bytes=fs::read(store.path()).unwrap();
        fs::write(source.join("manifest.json"),descriptor().to_string()).unwrap();
        let preview=store.preview(&source).unwrap();
        assert_eq!(preview.manifest_schema_version,2);
        assert!(!preview.enabled);
        assert!(store.install(&source,Some(&"0".repeat(64))).is_err());
        let listed=store.install(&source,Some(&preview.digest)).unwrap();
        assert_eq!(listed.plugins.len(),1);
        assert!(listed.plugins[0].enabled);
        assert_eq!(listed.harness_descriptors.len(),1);
        assert!(!listed.harness_descriptors[0].enabled);
        assert_eq!(listed.harness_descriptors[0].descriptor_conflict,Some(false));
        assert_eq!(fs::read(store.path()).unwrap(),legacy_bytes);
        let legacy:Value=serde_json::from_slice(&legacy_bytes).unwrap();
        assert_eq!(legacy["schemaVersion"],1);
        assert_eq!(legacy["packages"].as_array().unwrap().len(),1);
        let separate:Value=serde_json::from_slice(&fs::read(store.descriptor_store().path()).unwrap()).unwrap();
        assert_eq!(separate["schemaVersion"],2);
        assert_eq!(separate["developerMode"],false);
        assert!(separate["packages"][0]["enabledForAppVersion"].is_null());
        assert!(store.install(&source,Some(&preview.digest)).is_err());
        assert!(store.set_enabled("example.companion",true).is_err());
        assert!(store.uninstall("example.companion").is_err());
        assert!(store.uninstall_descriptor("example.companion","2.0.0",&preview.digest).is_err());
        assert!(store.uninstall_descriptor("example.companion","1.0.0",&"0".repeat(64)).is_err());
        let restarted=Store::new(store.app_data.clone(),store.compatibility_version.clone(),"1.0.0-preview.2".into());
        assert!(!restarted.list().unwrap().harness_descriptors[0].enabled);
        assert!(!store.set_dev_mode(false).unwrap().harness_descriptors[0].enabled);
        assert!(store.install(&source,Some(&preview.digest)).is_err());
        assert!(store.uninstall_descriptor("example.companion","1.0.0",&preview.digest).unwrap().harness_descriptors.is_empty());
        assert_eq!(store.list().unwrap().plugins.len(),1);
    }

    #[test]
    fn cross_namespace_collision_after_older_v1_write_is_reported_and_only_exact_descriptor_removed() {
        let (_temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        fs::write(source.join("manifest.json"),descriptor().to_string()).unwrap();
        let preview=store.preview(&source).unwrap();
        store.install(&source,Some(&preview.digest)).unwrap();
        let mut review=manifest();review["id"]=json!("example.companion");
        fs::write(source.join("manifest.json"),review.to_string()).unwrap();
        let same_id=store.preview(&source).unwrap();
        assert!(store.install(&source,Some(&same_id.digest)).is_err());
        // Simulate the older v1 client committing its original format without
        // observing the new namespace, under the actual v1 lock.
        let guard=crate::store_lock::lock_store(&store.path());assert!(guard.acquired());
        let mut legacy=store.read().unwrap();
        let snapshot=package::Snapshot::from_directory(&source,&store.compatibility_version).unwrap();
        legacy.packages.push(Installed{snapshot,remote_origin:None,enabled_for_app_version:None});
        store.persist(&legacy).unwrap();drop(guard);
        let listed=store.list().unwrap();assert_eq!(listed.plugins[0].id,"example.companion");
        assert_eq!(listed.harness_descriptors[0].descriptor_conflict,Some(true));
        assert!(!listed.harness_descriptors[0].enabled);
        let prior=fs::read(store.path()).unwrap();
        assert!(store.uninstall_descriptor("example.companion","1.0.0",&same_id.digest).is_err());
        let result=store.uninstall_descriptor("example.companion","1.0.0",&preview.digest).unwrap();
        assert!(result.harness_descriptors.is_empty());assert_eq!(result.plugins.len(),1);
        assert_eq!(fs::read(store.path()).unwrap(),prior);
        fs::write(source.join("manifest.json"),descriptor().to_string()).unwrap();
        assert!(store.install(&source,Some(&preview.digest)).is_err());
    }

    #[test]
    fn corrupt_harness_descriptor_registry_does_not_poison_legacy_operations_or_grant_new_install() {
        let (_temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        let review=store.preview(&source).unwrap();store.install(&source,Some(&review.digest)).unwrap();
        fs::write(source.join("manifest.json"),descriptor().to_string()).unwrap();
        let d=store.preview(&source).unwrap();store.install(&source,Some(&d.digest)).unwrap();
        let path=store.descriptor_store().path();fs::write(&path,b"corrupt descriptor only").unwrap();
        let list=store.list().unwrap();
        assert!(!list.harness_descriptor_registry_available);assert!(list.harness_descriptors.is_empty());assert_eq!(list.plugins.len(),1);
        assert!(store.set_enabled("example.preview",true).unwrap().plugins[0].enabled);
        assert!(store.install(&source,Some(&d.digest)).is_err());
        let mut another=manifest();another["id"]=json!("example.another");
        fs::write(source.join("manifest.json"),another.to_string()).unwrap();
        let candidate=store.preview(&source).unwrap();assert!(store.install(&source,Some(&candidate.digest)).is_err());
        assert!(store.uninstall("example.preview").unwrap().plugins.is_empty());
        assert_eq!(fs::read(&path).unwrap(),b"corrupt descriptor only");
    }

    #[test]
    fn curated_harness_state_is_host_owned_and_never_enabled_by_declarative_registry() {
        let (_temp,source,store)=fixture();
        let before=serde_json::to_value(store.list().unwrap()).unwrap();
        let curated=before["curatedHarnesses"].clone();
        assert_eq!(curated[0]["id"],"giteverything.opencode");
        assert_eq!(curated[0]["grant"],"unavailable");
        assert_eq!(curated[0]["executionAuthorized"],false);
        assert_eq!(curated.as_array().unwrap().len(),2);
        assert_eq!(curated[1]["id"],"giteverything.pi");
        assert_eq!(curated[1]["provider"],"pi");
        assert_eq!(curated[1]["existingIntegration"],"not-integrated");
        assert_eq!(curated[1]["grant"],"unavailable");
        assert_eq!(curated[1]["executionAuthorized"],false);
        assert!(before["plugins"].as_array().unwrap().is_empty());
        store.set_dev_mode(true).unwrap();
        let mut fake=manifest();
        fake["publisher"]=json!("giteverything");
        for id in ["giteverything.opencode","giteverything.pi"] {
            fake["id"]=json!(id);
            fs::write(source.join("manifest.json"),fake.to_string()).unwrap();
            assert!(store.preview(&source).is_err());
            assert!(store.install(&source,None).is_err());
            assert!(store.set_enabled(id,true).is_err());
        }
        fs::write(source.join("manifest.json"),manifest().to_string()).unwrap();
        let preview=store.preview(&source).unwrap();
        store.install(&source,Some(&preview.digest)).unwrap();
        let enabled=serde_json::to_value(store.set_enabled("example.preview",true).unwrap()).unwrap();
        assert_eq!(enabled["plugins"][0]["enabled"],true);
        assert_eq!(enabled["curatedHarnesses"],curated);
        let persisted:Value=serde_json::from_slice(&fs::read(store.dir().join(STORE_FILE)).unwrap()).unwrap();
        assert!(persisted.get("curatedHarnesses").is_none());
        assert_eq!(serde_json::to_value(store.set_dev_mode(false).unwrap()).unwrap()["curatedHarnesses"],curated);
        assert_eq!(serde_json::to_value(store.uninstall("example.preview").unwrap()).unwrap()["curatedHarnesses"],curated);
    }

    fn exact_identity(summary:&ExtensionSummary)->DeclarativeSnapshotIdentity{
        DeclarativeSnapshotIdentity{id:summary.id.clone(),version:summary.version.clone(),
            expected_digest:summary.digest.clone(),expected_lock_digest:summary.lock_digest.clone()}
    }
    #[test]
    fn declarative_lifecycle_requires_explicit_nullable_source_lock_and_complete_identity(){
        let valid=json!({"id":"example.preview","version":"1.0.0","expectedDigest":"a".repeat(64),"expectedLockDigest":Value::Null});
        let decoded:DeclarativeSnapshotIdentity=serde_json::from_value(valid.clone()).unwrap();
        assert!(decoded.expected_lock_digest.is_none());
        for field in ["id","version","expectedDigest","expectedLockDigest"]{
            let mut missing=valid.clone();missing.as_object_mut().unwrap().remove(field);
            assert!(serde_json::from_value::<DeclarativeSnapshotIdentity>(missing).is_err(),"{field} is mandatory");
        }
        // Parse the actual JSON wire shape rather than Value, which would collapse duplicate keys.
        let wire=valid.to_string();
        for field in ["id","version","expectedDigest","expectedLockDigest"]{
            let duplicate=format!("{},{}:{}}}",wire.strip_suffix('}').unwrap(),
                serde_json::to_string(field).unwrap(),valid[field]);
            assert!(serde_json::from_str::<DeclarativeSnapshotIdentity>(&duplicate).is_err(),"{field} must not be duplicated");
        }
        let mut malformed=valid.clone();malformed["expectedLockDigest"]=json!(false);
        assert!(serde_json::from_value::<DeclarativeSnapshotIdentity>(malformed).is_err());
        let mut extra=valid;extra["enabled"]=json!(true);
        assert!(serde_json::from_value::<DeclarativeSnapshotIdentity>(extra).is_err());
    }
    #[test]
    fn theme_resource_snapshot_uses_same_exact_declarative_lifecycle(){
        let (_temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        let m=manifest::tests::theme_manifest();
        fs::write(source.join("manifest.json"),m.to_string()).unwrap();
        let preview=store.preview(&source).unwrap();
        let old=exact_identity(&preview);
        let installed=store.install(&source,Some(&preview.digest)).unwrap();
        assert!(!installed.plugins[0].enabled);
        assert_eq!(installed.plugins[0].contributes.themes,preview.contributes.themes);
        assert!(store.set_enabled_exact(&old,true).unwrap().plugins[0].enabled);
        assert!(!store.set_dev_mode(false).unwrap().plugins[0].enabled);
        assert!(!store.set_dev_mode(true).unwrap().plugins[0].enabled);
        assert!(store.uninstall_exact(&old).unwrap().plugins.is_empty());
        let mut replacement=m;
        replacement["contributes"]["themes"][0]["title"]=json!("Different resource snapshot");
        fs::write(source.join("manifest.json"),replacement.to_string()).unwrap();
        let next=store.preview(&source).unwrap();
        assert_ne!(next.digest,preview.digest);
        store.install(&source,Some(&next.digest)).unwrap();
        assert!(store.set_enabled_exact(&old,true).is_err());
        assert!(store.uninstall_exact(&old).is_err());
        assert!(!store.list().unwrap().plugins[0].enabled);
        assert!(store.set_enabled_exact(&exact_identity(&next),true).unwrap().plugins[0].enabled);
    }
    #[test]
    fn declarative_lifecycle_stale_identity_cannot_mutate_replacement_in_other_store(){
        let (_temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        let preview=store.preview(&source).unwrap();
        store.install(&source,Some(&preview.digest)).unwrap();
        let old=exact_identity(&preview);
        let other=Store::new(store.app_data.clone(),store.compatibility_version.clone(),store.app_version.clone());
        assert!(store.set_enabled_exact(&old,true).unwrap().plugins[0].enabled);
        epoch_stamp(&store,&old.expected_digest,PassiveEpochMode::CreateIfAbsent).unwrap();
        assert!(!other.set_enabled_exact(&old,false).unwrap().plugins[0].enabled);
        other.uninstall_exact(&old).unwrap();
        // Same ID and version, distinct content digest (not just version comparison).
        let mut next=manifest();next["contributes"]["reviewProfiles"][0]["prompt"]=json!("Different snapshot.");
        fs::write(source.join("manifest.json"),next.to_string()).unwrap();
        let replacement=other.preview(&source).unwrap();
        assert_eq!(replacement.version,old.version);
        assert_ne!(replacement.digest,old.expected_digest);
        other.install(&source,Some(&replacement.digest)).unwrap();
        let fresh=exact_identity(&replacement);
        let unchanged=fs::read(store.path()).unwrap();
        let unchanged_epoch=fs::read(store.epoch_path()).unwrap();
        for enabled in [true,false]{assert!(store.set_enabled_exact(&old,enabled).is_err());}
        assert!(store.uninstall_exact(&old).is_err());
        let mut wrong_version=fresh.clone();wrong_version.version="9.0.0".into();
        assert!(store.set_enabled_exact(&wrong_version,true).is_err());
        assert!(store.uninstall_exact(&wrong_version).is_err());
        let mut wrong_source=fresh.clone();wrong_source.expected_lock_digest=Some("b".repeat(64));
        assert!(store.set_enabled_exact(&wrong_source,true).is_err());
        assert!(store.uninstall_exact(&wrong_source).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),unchanged);
        assert_eq!(fs::read(store.epoch_path()).unwrap(),unchanged_epoch);
        assert!(!store.list().unwrap().plugins[0].enabled);
        assert!(other.set_enabled_exact(&fresh,true).unwrap().plugins[0].enabled);
        let enabled_bytes=fs::read(store.path()).unwrap();
        let enabled_epoch=fs::read(store.epoch_path()).unwrap();
        let enabled_stamp=epoch_stamp(&store,&fresh.expected_digest,PassiveEpochMode::RequireExisting).unwrap();
        assert!(store.set_enabled_exact(&old,false).is_err());
        assert!(store.uninstall_exact(&old).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),enabled_bytes);
        assert_eq!(fs::read(store.epoch_path()).unwrap(),enabled_epoch);
        assert!(enabled_stamp.matches(&epoch_stamp(&store,&fresh.expected_digest,PassiveEpochMode::RequireExisting).unwrap()));
        assert!(!other.set_enabled_exact(&fresh,false).unwrap().plugins[0].enabled);
        assert!(other.uninstall_exact(&fresh).unwrap().plugins.is_empty());
        assert_eq!(fs::read_to_string(source.join("manifest.json")).unwrap(),next.to_string());
    }
    #[test]
    fn structured_views_preserve_exact_immutable_snapshot_and_do_not_grant_authority() {
        let (_temp,source,store)=fixture();
        let sample=include_str!("../../../examples/plugins/structured-dashboard/manifest.json");
        fs::write(source.join("manifest.json"),sample).unwrap();
        store.set_dev_mode(true).unwrap();
        let preview=store.preview(&source).unwrap();
        assert!(preview.permissions.is_empty()&&!preview.enabled);
        assert_eq!(preview.contributes.views[0].kind,"structured");
        assert_eq!(preview.contributes.views[0].nodes.as_ref().unwrap().len(),4);
        let identity=exact_identity(&preview);
        let disabled=store.install(&source,Some(&preview.digest)).unwrap();
        assert!(!disabled.plugins[0].enabled);
        let enabled=store.set_enabled_exact(&identity,true).unwrap();
        assert!(enabled.plugins[0].enabled);
        assert_eq!(enabled.plugins[0].contributes,preview.contributes);
        assert!(enabled.plugins[0].permissions.is_empty());
        assert!(!store.set_enabled_exact(&identity,false).unwrap().plugins[0].enabled);
        store.uninstall_exact(&identity).unwrap();
        assert!(store.list().unwrap().plugins.is_empty());
        assert_eq!(fs::read_to_string(source.join("manifest.json")).unwrap(),sample);
        let mut requested:Value=serde_json::from_str(sample).unwrap();
        requested["permissions"]=json!([{"capability":"command.register","scope":"activeRepo"}]);
        fs::write(source.join("manifest.json"),requested.to_string()).unwrap();
        let requested=store.preview(&source).unwrap();
        store.install(&source,Some(&requested.digest)).unwrap();
        assert!(store.set_enabled_exact(&exact_identity(&requested),true).is_err());
        assert!(!store.list().unwrap().plugins[0].enabled);
    }
    #[test]
    fn mywork_static_dashboard_installs_disabled_and_revokes_exact_snapshot() {
        let (_temp,source,store)=fixture();
        let sample=include_str!("../../../examples/plugins/mywork-dashboard/manifest.json");
        fs::write(source.join("manifest.json"),sample).unwrap();
        store.set_dev_mode(true).unwrap();
        let preview=store.preview(&source).unwrap();
        assert_eq!(preview.contributes.views[0].location,"myWork.queue");
        assert!(preview.permissions.is_empty()&&!preview.enabled);
        let identity=exact_identity(&preview);
        let installed=store.install(&source,Some(&preview.digest)).unwrap();
        assert_eq!(installed.plugins[0].contributes,preview.contributes);
        assert!(!installed.plugins[0].enabled);
        let enabled=store.set_enabled_exact(&identity,true).unwrap();
        assert!(enabled.plugins[0].enabled);
        assert_eq!(enabled.plugins[0].contributes,preview.contributes);
        assert!(!store.set_enabled_exact(&identity,false).unwrap().plugins[0].enabled);
        assert!(store.uninstall_exact(&identity).unwrap().plugins.is_empty());
        assert_eq!(fs::read_to_string(source.join("manifest.json")).unwrap(),sample);
        let mut requested:Value=serde_json::from_str(sample).unwrap();
        requested["permissions"]=json!([{"capability":"forge.read","scope":"activeAccount"}]);
        fs::write(source.join("manifest.json"),requested.to_string()).unwrap();
        let requested=store.preview(&source).unwrap();
        store.install(&source,Some(&requested.digest)).unwrap();
        assert!(store.set_enabled_exact(&exact_identity(&requested),true).is_err());
        assert!(!store.list().unwrap().plugins[0].enabled);
    }
    #[test]
    fn declarative_update_local_is_atomic_disabled_and_rejects_stale_preview(){
        let (_temp,source,store,old_digest)=enabled_epoch_fixture();
        let previous=exact_identity(&store.list().unwrap().plugins[0]);
        let old_stamp=epoch_stamp(&store,&old_digest,PassiveEpochMode::CreateIfAbsent).unwrap();
        let before=fs::read(store.path()).unwrap();let epoch_before=fs::read(store.epoch_path()).unwrap();
        let mut updated=manifest();updated["version"]=json!("1.10.0");
        fs::write(source.join("manifest.json"),updated.to_string()).unwrap();
        let target=store.preview(&source).unwrap();
        let mut stale=previous.clone();stale.expected_digest="0".repeat(64);
        assert!(store.update_directory(&source,Some(&target.digest),&stale).is_err());
        assert!(store.update_directory(&source,Some(&old_digest),&previous).is_err());
        assert!(store.install(&source,Some(&target.digest)).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),before);assert_eq!(fs::read(store.epoch_path()).unwrap(),epoch_before);
        assert!(old_stamp.matches(&epoch_stamp(&store,&old_digest,PassiveEpochMode::RequireExisting).unwrap()));
        let state=store.update_directory(&source,Some(&target.digest),&previous).unwrap();
        assert_eq!(state.plugins.len(),1);assert_eq!(state.plugins[0].version,"1.10.0");assert_eq!(state.plugins[0].digest,target.digest);assert!(!state.plugins[0].enabled);
        assert!(epoch_stamp(&store,&old_digest,PassiveEpochMode::RequireExisting).is_err());assert_ne!(fs::read(store.epoch_path()).unwrap(),epoch_before);
        let persisted=fs::read(store.path()).unwrap();let fresh=exact_identity(&state.plugins[0]);
        assert!(store.set_enabled_exact(&previous,true).is_err());assert!(store.uninstall_exact(&previous).is_err());
        assert!(store.update_directory(&source,Some(&target.digest),&previous).is_err());assert!(store.update_directory(&source,Some(&target.digest),&fresh).is_err());
        updated["version"]=json!("1.2.0");fs::write(source.join("manifest.json"),updated.to_string()).unwrap();
        let downgrade=store.preview(&source).unwrap();assert!(store.update_directory(&source,Some(&downgrade.digest),&fresh).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),persisted);assert!(store.set_enabled_exact(&fresh,true).unwrap().plugins[0].enabled);
        assert!(!old_stamp.matches(&epoch_stamp(&store,&target.digest,PassiveEpochMode::RequireExisting).unwrap()));
        assert!(store.uninstall_exact(&fresh).unwrap().plugins.is_empty());assert_eq!(fs::read_to_string(source.join("manifest.json")).unwrap(),updated.to_string());
    }
    #[test]
    fn declarative_update_denies_descriptor_and_new_permissions_never_enable(){
        let (_temp,source,store,_)=enabled_epoch_fixture();
        let old=exact_identity(&store.list().unwrap().plugins[0]);let before=fs::read(store.path()).unwrap();
        let mut descriptor=descriptor();descriptor["id"]=json!("example.preview");descriptor["version"]=json!("2.0.0");
        fs::write(source.join("manifest.json"),descriptor.to_string()).unwrap();let target=store.preview(&source).unwrap();
        assert!(store.update_directory(&source,Some(&target.digest),&old).is_err());assert_eq!(fs::read(store.path()).unwrap(),before);assert!(store.list().unwrap().harness_descriptors.is_empty());
        let mut updated=manifest();updated["version"]=json!("2.0.0");updated["permissions"]=json!([{"capability":"command.register","scope":"activeRepo"}]);
        fs::write(source.join("manifest.json"),updated.to_string()).unwrap();let target=store.preview(&source).unwrap();
        let next=store.update_directory(&source,Some(&target.digest),&old).unwrap();assert!(!next.plugins[0].enabled);assert_eq!(next.plugins[0].permissions.len(),1);
        assert!(store.set_enabled_exact(&exact_identity(&next.plugins[0]),true).is_err());
    }
    #[test]
    fn declarative_update_persist_failure_preserves_old_snapshot_without_restoring_lease(){
        let (_temp,source,store,old_digest)=enabled_epoch_fixture();
        let previous=exact_identity(&store.list().unwrap().plugins[0]);let old_stamp=epoch_stamp(&store,&old_digest,PassiveEpochMode::CreateIfAbsent).unwrap();let before=fs::read(store.path()).unwrap();
        let mut updated=manifest();updated["version"]=json!("2.0.0");fs::write(source.join("manifest.json"),updated.to_string()).unwrap();
        let snapshot=package::Snapshot::from_directory(&source,&store.compatibility_version).unwrap();let target_digest=snapshot.digest.clone();let replacement=Installed{snapshot,remote_origin:None,enabled_for_app_version:None};
        assert!(store.mutate_inner(|registry|store.replace_declarative_locked(registry,&previous,replacement),|epoch,path|epoch.advance(path),|_,_|Err(invalid("Synthetic persist failure"))).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),before);let listed=store.list().unwrap();assert_eq!(listed.plugins[0].digest,old_digest);assert!(listed.plugins[0].enabled);
        assert!(!old_stamp.matches(&epoch_stamp(&store,&old_digest,PassiveEpochMode::RequireExisting).unwrap()));
        let next=store.update_directory(&source,Some(&target_digest),&previous).unwrap();assert_eq!(next.plugins[0].digest,target_digest);assert!(!next.plugins[0].enabled);
    }
    #[test]
    fn dev_directory_snapshot_enable_revoke_uninstall() {
        let (_temp,source,store)=fixture();
        assert!(!store.list().unwrap().developer_mode);
        assert!(!store.dir().exists());
        assert!(store.preview(&source).is_err());
        assert!(store.install(&source,None).is_err());
        store.set_dev_mode(true).unwrap();
        let preview=store.preview(&source).unwrap();
        assert!(!preview.enabled);
        assert_eq!(preview.digest.len(),64);
        assert!(store.install(&source,None).is_err());
        assert!(store.install(&source,Some("wrong")).is_err());
        assert!(store.list().unwrap().plugins.is_empty());
        let list=store.install(&source,Some(&preview.digest)).unwrap();
        assert!(!list.plugins[0].enabled);
        assert_eq!(list.plugins[0].digest,preview.digest);
        assert!(store.install(&source,None).is_err());
        assert!(store.set_enabled("example.preview",true).unwrap().plugins[0].enabled);
        // Actual immutable copy. The source may subsequently change or vanish.
        fs::write(source.join("manifest.json"),"invalid changed source").unwrap();
        assert_eq!(store.list().unwrap().plugins[0].digest,preview.digest);
        let restarted=Store::new(store.app_data.clone(),store.compatibility_version.clone(),store.app_version.clone());
        assert!(restarted.list().unwrap().plugins[0].enabled);
        let updated=Store::new(store.app_data.clone(),store.compatibility_version.clone(),"1.0.0-preview.2".into());
        assert!(!updated.list().unwrap().plugins[0].enabled);
        assert!(!store.set_dev_mode(false).unwrap().plugins[0].enabled);
        assert!(store.set_enabled("example.preview",true).is_err());
        assert!(!store.set_dev_mode(true).unwrap().plugins[0].enabled);
        assert!(store.uninstall("example.preview").unwrap().plugins.is_empty());
        assert_eq!(fs::read_to_string(source.join("manifest.json")).unwrap(),"invalid changed source");
    }
    fn enabled_epoch_fixture()->(tempfile::TempDir,PathBuf,Store,String){
        let (temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        let digest=store.preview(&source).unwrap().digest;
        store.install(&source,Some(&digest)).unwrap();
        store.set_enabled("example.preview",true).unwrap();
        (temp,source,store,digest)
    }
    fn epoch_stamp(store:&Store,digest:&str,mode:PassiveEpochMode)->Result<RegistryStamp>{
        store.with_enabled_passive_snapshot("example.preview",digest,&store.app_version,mode,|_,stamp,_|Ok(stamp))
    }
    #[test]
    fn passive_epoch_preserves_no_sidecar_registry_schema_and_rotates_noop_unrelated(){
        let (temp,_source,store,digest)=enabled_epoch_fixture();
        // Old registry schema and ordinary no-sidecar behavior unchanged.
        assert!(!store.epoch_path().exists());
        let before=fs::read(store.path()).unwrap();
        let parsed:Value=serde_json::from_slice(&before).unwrap();
        assert_eq!(parsed.as_object().unwrap().len(),3);
        let installed=parsed["packages"][0].as_object().unwrap();
        assert_eq!(installed.len(),2);
        assert!(installed.contains_key("snapshot")&&installed.contains_key("enabledForAppVersion"));
        assert!(epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).is_err());
        assert!(!store.epoch_path().exists());
        let first=epoch_stamp(&store,&digest,PassiveEpochMode::CreateIfAbsent).unwrap();
        assert_eq!(fs::read(store.path()).unwrap(),before);
        store.set_enabled("example.preview",true).unwrap();
        assert_eq!(fs::read(store.path()).unwrap(),before);
        let second=epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).unwrap();
        assert_ne!(first.epoch.token,second.epoch.token);assert!(!first.matches(&second));
        let other=fs::canonicalize(temp.path()).unwrap().join("other");
        fs::create_dir(&other).unwrap();let mut other_manifest=manifest();other_manifest["id"]=json!("example.other");
        fs::write(other.join("manifest.json"),other_manifest.to_string()).unwrap();
        let preview=store.preview(&other).unwrap();store.install(&other,Some(&preview.digest)).unwrap();
        let third=epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).unwrap();
        assert_ne!(second.epoch.token,third.epoch.token);assert!(!second.matches(&third));
    }
    #[test]
    fn passive_epoch_preinvalidate_persist_failure_and_write_failure_are_closed(){
        use std::cell::Cell;
        let (_temp,_source,store,digest)=enabled_epoch_fixture();
        let before=fs::read(store.path()).unwrap();
        let old=epoch_stamp(&store,&digest,PassiveEpochMode::CreateIfAbsent).unwrap();
        // Simulated process interruption after durable pre-invalidation but
        // before registry commit: exact same bytes and FileID, different epoch.
        let guard=crate::store_lock::lock_store(&store.path());assert!(guard.acquired());
        let mut epoch=PassiveEpoch::existing(&store.epoch_path()).unwrap().unwrap();
        epoch.advance(&store.epoch_path()).unwrap();drop(epoch);drop(guard);
        let interrupted=epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).unwrap();
        assert_eq!(interrupted.id,old.id);assert_eq!(interrupted.digest,old.digest);
        assert!(!old.matches(&interrupted));assert_eq!(fs::read(store.path()).unwrap(),before);
        assert!(store.mutate_inner(|_|Ok(()),|epoch,path|epoch.advance(path),|_,_|Err(invalid("Synthetic persist failure"))).is_err());
        let after=epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).unwrap();
        assert_eq!(after.id,interrupted.id);assert_eq!(after.digest,interrupted.digest);
        assert!(!after.matches(&interrupted));assert_eq!(fs::read(store.path()).unwrap(),before);
        let committed=Cell::new(false);
        assert!(store.mutate_inner(|_|Ok(()),|epoch,_|{
            // Deterministic interrupted/torn write under the actual held
            // epoch lock. Malformed state must not permit registry commit.
            epoch.file.seek(SeekFrom::Start(0)).unwrap();
            epoch.file.write_all(b"BROKEN!!").unwrap();epoch.file.sync_all().unwrap();
            Err(epoch_error())
        },|_,_|{committed.set(true);Ok(())}).is_err());
        assert!(!committed.get());assert_eq!(fs::read(store.path()).unwrap(),before);
        assert!(epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).is_err());
        assert!(epoch_stamp(&store,&digest,PassiveEpochMode::CreateIfAbsent).is_err());
        assert!(store.set_enabled("example.preview",false).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),before);
    }
    #[test]
    fn passive_epoch_busy_linked_missing_and_new_explicit_admission(){
        let (temp,_source,store,digest)=enabled_epoch_fixture();
        let first=epoch_stamp(&store,&digest,PassiveEpochMode::CreateIfAbsent).unwrap();
        let before=fs::read(store.path()).unwrap();
        let held=PassiveEpoch::existing(&store.epoch_path()).unwrap().unwrap();
        assert!(epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).is_err());
        assert!(store.set_enabled("example.preview",false).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),before);
        drop(held);
        let alias=temp.path().join("epoch-hardlink");
        fs::hard_link(store.epoch_path(),&alias).unwrap();
        assert!(epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).is_err());
        assert!(store.set_enabled("example.preview",false).is_err());
        fs::remove_file(alias).unwrap();
        fs::remove_file(store.epoch_path()).unwrap();
        assert!(epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).is_err());
        let fresh=epoch_stamp(&store,&digest,PassiveEpochMode::CreateIfAbsent).unwrap();
        assert!(!first.matches(&fresh));assert_ne!(first.epoch.token,fresh.epoch.token);
        assert_eq!(fs::read(store.path()).unwrap(),before);
    }
    #[cfg(unix)]
    #[test]
    fn passive_epoch_unlocks_transaction_even_with_inherited_open_description(){
        let (_temp,_source,store,digest)=enabled_epoch_fixture();
        epoch_stamp(&store,&digest,PassiveEpochMode::CreateIfAbsent).unwrap();
        let path=store.epoch_path();
        let transaction=PassiveEpoch::existing(&path).unwrap().unwrap();
        // try_clone() duplicates the descriptor sharing the same Unix open
        // file description, just as fork temporarily does before exec.
        let inherited=transaction.file.try_clone().unwrap();
        assert!(PassiveEpoch::existing(&path).is_err());
        drop(transaction);
        // The inherited descriptor remains alive, but the old transaction's
        // lock has been explicitly unlocked. Old implementation (close only)
        // deterministically refuses this fresh independent acquisition.
        let fresh=PassiveEpoch::existing(&path).unwrap().unwrap();
        assert!(PassiveEpoch::existing(&path).is_err());
        drop(fresh);
        drop(inherited);
        assert!(PassiveEpoch::existing(&path).unwrap().is_some());
    }
    #[test]
    fn passive_epoch_observation_and_mutation_serialize_with_real_store_lock(){
        use std::{sync::mpsc,thread,time::Duration};
        let (_temp,_source,store,digest)=enabled_epoch_fixture();
        let first=epoch_stamp(&store,&digest,PassiveEpochMode::CreateIfAbsent).unwrap();
        thread::scope(|scope|{
            let (observed_tx,observed_rx)=mpsc::channel();let (release_tx,release_rx)=mpsc::channel();
            let (started_tx,started_rx)=mpsc::channel();let (done_tx,done_rx)=mpsc::channel();
            let observer_store=&store;let observer_digest=&digest;
            let observer=scope.spawn(move||observer_store.with_enabled_passive_snapshot("example.preview",observer_digest,
                &observer_store.app_version,PassiveEpochMode::RequireExisting,|_,stamp,_|{
                    observed_tx.send(()).unwrap();release_rx.recv_timeout(Duration::from_secs(2)).unwrap();Ok(stamp)
                }));
            observed_rx.recv_timeout(Duration::from_secs(2)).unwrap();
            let writer_store=&store;
            let writer=scope.spawn(move||{started_tx.send(()).unwrap();let result=writer_store.set_enabled("example.preview",false);done_tx.send(result.is_ok()).unwrap();result});
            started_rx.recv_timeout(Duration::from_secs(2)).unwrap();
            // Native writer must not commit while observer owns both real
            // locks. Release within the existing configured lock retry budget.
            assert!(done_rx.recv_timeout(Duration::from_millis(50)).is_err());
            release_tx.send(()).unwrap();
            let observed=observer.join().unwrap().unwrap();assert!(first.matches(&observed));
            assert!(done_rx.recv_timeout(Duration::from_secs(2)).unwrap());
            writer.join().unwrap().unwrap();
        });
        store.set_enabled("example.preview",true).unwrap();
        let next=epoch_stamp(&store,&digest,PassiveEpochMode::RequireExisting).unwrap();
        assert!(!first.matches(&next));
    }
    #[test]
    fn worker_readiness_tracks_exact_registry_lifecycle_and_never_activates() {
        use super::super::worker_readiness::Blocker;
        let (_temp,source,store)=fixture();
        let id="example.preview";
        let version=store.app_version.as_str();
        let state=|digest:&str|store.inspect_worker_readiness(id,digest,version);
        assert_eq!(state(&"0".repeat(64)).blockers()[0],Blocker::NotInstalled);
        store.set_dev_mode(true).unwrap();
        let preview=store.preview(&source).unwrap();
        store.install(&source,Some(&preview.digest)).unwrap();
        assert_eq!(state(&preview.digest).blockers()[0],Blocker::Disabled);
        store.set_enabled(id,true).unwrap();
        let before=fs::read(store.path()).unwrap();
        let report=state(&preview.digest);
        assert_eq!(report.blockers()[0],Blocker::ExecutableSnapshotUnavailable);
        assert!(report.blockers().contains(&Blocker::OsConfinementUnavailable));
        assert!(report.blockers().contains(&Blocker::InstalledWorkerProvenanceUnavailable));
        assert!(report.blockers().contains(&Blocker::ExecutionConsentUnavailable));
        assert_eq!(fs::read(store.path()).unwrap(),before);
        assert_eq!(state(&"0".repeat(64)).blockers()[0],Blocker::IdentityMismatch);
        assert_eq!(store.inspect_worker_readiness(id,&preview.digest,"wrong").blockers()[0],
            Blocker::IdentityMismatch);
        fs::write(source.join("manifest.json"),"changed source").unwrap();
        assert_eq!(state(&preview.digest),report);
        let updated=Store::new(store.app_data.clone(),store.compatibility_version.clone(),"2.0.0".into());
        assert_eq!(updated.inspect_worker_readiness(id,&preview.digest,"2.0.0").blockers()[0],Blocker::Disabled);
        store.set_dev_mode(false).unwrap();
        assert_eq!(state(&preview.digest).blockers()[0],Blocker::Disabled);
        store.set_dev_mode(true).unwrap();
        assert_eq!(state(&preview.digest).blockers()[0],Blocker::Disabled);
        store.uninstall(id).unwrap();
        assert_eq!(state(&preview.digest).blockers()[0],Blocker::NotInstalled);
        // An executable manifest and component are still un-installable.
        let mut m=manifest();
        m["runtime"]["kind"]=json!("wasm");
        fs::write(source.join("manifest.json"),m.to_string()).unwrap();
        assert!(store.preview(&source).is_err());
        fs::write(source.join("manifest.json"),manifest().to_string()).unwrap();
        fs::write(source.join("component.wasm"),b"\0asm\x0d\0\x01\0").unwrap();
        assert!(store.preview(&source).is_err());
        assert!(store.list().unwrap().plugins.is_empty());
    }
    #[test]
    fn permissions_and_untrusted_files_fail_closed() {
        let (_temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        let mut m=manifest();
        m["permissions"]=json!([{"capability":"ai.run","scope":"activeRepo"}]);
        fs::write(source.join("manifest.json"),m.to_string()).unwrap();
        fs::write(source.join("script.sh"),"no execution").unwrap();
        assert!(store.preview(&source).is_err());
        fs::remove_file(source.join("script.sh")).unwrap();
        let p=store.preview(&source).unwrap();
        assert_eq!(p.permissions.len(),1);
        store.install(&source,Some(&p.digest)).unwrap();
        assert!(store.set_enabled("example.preview",true).is_err());
        assert!(!store.list().unwrap().plugins[0].enabled);
        let before=fs::read(store.path()).unwrap();
        assert!(store.set_enabled("../outside",true).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),before);
        let changed=String::from_utf8(before).unwrap().replace(&p.digest,&"0".repeat(64));
        fs::write(store.path(),changed).unwrap();
        assert!(store.list().is_err());
        assert!(store.set_dev_mode(false).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn denied_symlink_hardlink_exec_and_changed_digest() {
        use std::os::unix::fs::{symlink,PermissionsExt};
        let (temp,source,store)=fixture();
        store.set_dev_mode(true).unwrap();
        let readme=source.join("README.md");
        let outside=temp.path().join("outside.txt");
        fs::write(&outside,"private").unwrap();
        symlink(&outside,&readme).unwrap();
        assert!(store.preview(&source).is_err());
        fs::remove_file(&readme).unwrap();
        fs::hard_link(&outside,&readme).unwrap();
        assert!(store.preview(&source).is_err());
        fs::remove_file(&readme).unwrap();
        fs::write(&readme,"docs").unwrap();
        fs::set_permissions(&readme,fs::Permissions::from_mode(0o700)).unwrap();
        assert!(store.preview(&source).is_err());
        fs::set_permissions(&readme,fs::Permissions::from_mode(0o600)).unwrap();
        let preview=store.preview(&source).unwrap();
        fs::write(&readme,"updated docs").unwrap();
        assert!(store.install(&source,Some(&preview.digest)).is_err());
        assert!(store.list().unwrap().plugins.is_empty());
        let link=temp.path().join("source-link");
        symlink(&source,&link).unwrap();
        assert!(store.preview(&link).is_err());
        assert_eq!(fs::read_to_string(outside).unwrap(),"private");
    }
}

pub(crate) mod executable_quarantine;

mod passive_slots;
#[cfg(windows)]
mod windows_commit;
