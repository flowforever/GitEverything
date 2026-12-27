//! Single-file immutable snapshot registry. Every mutation holds the existing
//! cross-process app-store lock (but fails CLOSED if acquisition fails) and
//! persists the new complete registry atomically. No source folder is retained
//! as a live execution path, and uninstall never removes the user's directory.
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Path, PathBuf},
};

use super::{acquisition, invalid, manifest, package, Result};

const STORE_DIR: &str = "extensions-v1";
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
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryState {
    developer_mode: bool,
    plugins: Vec<ExtensionSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Registry {
    schema_version: u32,
    developer_mode: bool,
    packages: Vec<Installed>,
}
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
        self.source_lock.validate_snapshot(snapshot)?;
        if self.source_lock.digest()?!=self.lock_digest{
            return Err(invalid("Saved extension source lock digest mismatch."));
        }
        Ok(())
    }
}
impl Default for Registry {
    fn default() -> Self {
        Self {schema_version:1,developer_mode:false,packages:Vec::new()}
    }
}
impl Installed {
    fn summary(&self, dev:bool, current:&str, compatibility:&str)->Result<ExtensionSummary> {
        let m=self.snapshot.validate()?;
        if let Some(remote)=&self.remote_origin{remote.validate(&self.snapshot)?;}
        let enabled=dev && self.enabled_for_app_version.as_deref()==Some(current)
            && m.permissions.is_empty() && manifest::compatible(&m,compatibility).is_ok();
        Ok(ExtensionSummary{
            id:m.id,display_name:m.display_name,version:m.version,publisher:m.publisher,
            runtime_kind:m.runtime.kind,enabled,built_in:false,
            source:self.remote_origin.as_ref().map_or("local-directory",|r|r.source_lock.kind()).into(),
            source_lock:self.remote_origin.as_ref().map(|r|r.source_lock.clone()),
            lock_digest:self.remote_origin.as_ref().map(|r|r.lock_digest.clone()),
            digest:self.snapshot.digest.clone(),permissions:m.permissions,contributes:m.contributes,
        })
    }
}
impl Registry {
    fn validate(&self)->Result<()> {
        if self.schema_version!=1 || self.packages.len()>MAX_INSTALLED {
            return Err(invalid("Unsupported or oversized extension registry."));
        }
        let mut ids=HashSet::new();
        for installed in &self.packages {
            let m=installed.snapshot.validate()?;
            if let Some(remote)=&installed.remote_origin{remote.validate(&installed.snapshot)?;}
            if !ids.insert(m.id) || (installed.enabled_for_app_version.is_some() &&
                (!self.developer_mode || !m.permissions.is_empty())) {
                return Err(invalid("Invalid or duplicate extension registry entry."));
            }
            if installed.enabled_for_app_version.as_ref().is_some_and(|v|v.len()>128) {
                return Err(invalid("Invalid extension enabled version."));
            }
        }
        Ok(())
    }
    fn state(&self,current:&str,compatibility:&str)->Result<RegistryState> {
        let mut plugins=self.packages.iter().map(|p|p.summary(self.developer_mode,current,compatibility))
            .collect::<Result<Vec<_>>>()?;
        plugins.sort_by(|a,b|a.id.cmp(&b.id));
        Ok(RegistryState{developer_mode:self.developer_mode,plugins})
    }
    fn find(&self,id:&str)->Result<usize> {
        if !manifest::valid_id(id) { return Err(invalid("Invalid extension ID.")); }
        for (i,p) in self.packages.iter().enumerate() {
            if p.snapshot.validate()?.id==id {return Ok(i);}
        }
        Err(invalid("Extension is not installed."))
    }
    fn require_dev(&self)->Result<()> {
        if self.developer_mode {Ok(())} else {Err(invalid("Enable Developer Mode before installing or enabling local extensions."))}
    }
}

#[derive(Debug,PartialEq,Eq)]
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
/// Held old file prevents inode reuse; any atomic registry replacement or
/// in-place byte change conservatively invalidates passive authority.
pub(super) struct RegistryStamp{file:File,id:RegistryFileId,digest:[u8;32]}
impl RegistryStamp{
    fn new(file:File,digest:[u8;32])->Result<Self>{
        let id=registry_file_id(&file)?;
        Ok(Self{file,id,digest})
    }
    pub(super) fn matches(&self,fresh:&Self)->bool{
        self.id==fresh.id&&self.digest==fresh.digest&&registry_file_id(&self.file).is_ok_and(|id|id==self.id)
    }
}
pub struct Store {
    app_data: PathBuf,
    app_version: String,
    compatibility_version: String,
}
impl Store {
    pub fn new(app_data:PathBuf, compatibility_version:String, app_version:String)->Self {
        Self{app_data,app_version,compatibility_version}
    }
    fn dir(&self)->PathBuf {self.app_data.join(STORE_DIR)}
    fn path(&self)->PathBuf {self.dir().join(STORE_FILE)}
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
            let mut builder=fs::DirBuilder::new();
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
        Ok(self.read_owned(false)?.map_or_else(Registry::default,|(registry,_,_)|registry))
    }
    // Retain the opened verified immutable registry file for a passive
    // session lease. Normal registry reads immediately drop that handle.
    fn read_owned(&self,with_identity:bool)->Result<Option<(Registry,File,Option<[u8;32]>)>> {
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
        registry.validate()?;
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
    pub(super) fn with_enabled_passive_snapshot<T>(&self,id:&str,expected_digest:&str,app_version:&str,
        apply:impl FnOnce(super::broker::PackageIdentity,RegistryStamp,&[manifest::Permission])->Result<T>)->Result<T>{
        if app_version!=self.app_version||!self.directory(false)?{return Err(invalid("Passive package unavailable."));}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Passive registry is unavailable."));}
        let (registry,file,digest)=self.read_owned(true)?.ok_or_else(||invalid("Passive package unavailable."))?;
        let installed=&registry.packages[registry.find(id)?];
        let m=installed.snapshot.validate()?;
        manifest::compatible(&m,&self.compatibility_version)?;
        if !registry.developer_mode||installed.enabled_for_app_version.as_deref()!=Some(self.app_version.as_str())||
            installed.snapshot.digest!=expected_digest{return Err(invalid("Passive package unavailable."));}
        let package=super::broker::PackageIdentity::verified(m.id,m.publisher,m.version,installed.snapshot.digest.clone())
            .map_err(|_|invalid("Passive package unavailable."))?;
        let stamp=RegistryStamp::new(file,digest.ok_or_else(||invalid("Passive registry identity unavailable."))?)?;
        apply(package,stamp,&m.permissions)
    }
    fn persist(&self,registry:&Registry)->Result<()> {
        registry.validate()?;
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
    fn mutate(&self,change:impl FnOnce(&mut Registry)->Result<()>)->Result<RegistryState> {
        self.directory(true)?;
        // This existing lock helper is deliberately fail-open for best-effort
        // journals; registry uses its acquired() bit to make it fail CLOSED.
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Extension registry is busy; retry after the current operation."));}
        let mut registry=self.read()?;
        change(&mut registry)?;
        let state=registry.state(&self.app_version,&self.compatibility_version)?;
        self.persist(&registry)?;
        drop(guard);
        Ok(state)
    }
    /// Host-only diagnostic snapshot. This is not an authorization or
    /// activation lease: the registry may change immediately after this read.
    /// No source directory, worker path, package bytes or capability handle
    /// can be obtained through this boundary.
    pub(crate) fn inspect_worker_readiness(
        &self,id:&str,expected_digest:&str,expected_app_version:&str,
    )->super::worker_readiness::Readiness {
        use super::worker_readiness::{Blocker,Readiness};
        if !manifest::valid_id(id)||expected_digest.len()!=64||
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
    pub fn list(&self)->Result<RegistryState> {self.read()?.state(&self.app_version,&self.compatibility_version)}
    pub fn set_dev_mode(&self,enabled:bool)->Result<RegistryState> {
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
        self.mutate(move |registry|{
            // Dev mode may have turned off in another window during package read.
            registry.require_dev()?;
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
        self.mutate(move |registry|{
            registry.require_dev()?;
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
    pub fn set_enabled(&self,id:&str,enabled:bool)->Result<RegistryState> {
        self.mutate(|registry|{
            let index=registry.find(id)?;
            if enabled {
                registry.require_dev()?;
                let m=registry.packages[index].snapshot.validate()?;
                manifest::compatible(&m,&self.compatibility_version)?;
                if !m.permissions.is_empty() {
                    return Err(invalid("Requested capabilities cannot be granted in this preview. Extension remains disabled."));
                }
            }
            registry.packages[index].enabled_for_app_version=enabled.then(||self.app_version.clone());
            Ok(())
        })
    }
    pub fn uninstall(&self,id:&str)->Result<RegistryState> {
        self.mutate(|registry|{
            let index=registry.find(id)?;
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
