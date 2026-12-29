//! Downgrade-isolated static passive slot packages. Old Preview binaries see
//! exactly their original extensions-v1 file and never parse new slot names.
//! New packages remain disabled on disk; enable is an exact process-local
//! consent bound to both native registry images. No migration of installed
//! bytes between namespaces, no write to an old registry for these actions.
use super::*;
use std::sync::{Mutex,OnceLock};

const MAX_SESSION_ENABLES:usize=128;
#[derive(Clone,PartialEq,Eq)]
struct Image{identity:RegistryFileId,digest:[u8;32]}
impl Image{
    fn from(file:&File,digest:Option<[u8;32]>)->Result<Self>{
        Ok(Self{identity:registry_file_id(file)?,digest:digest.ok_or_else(||invalid("Passive slot registry image unavailable."))?})
    }
}
#[derive(Clone,PartialEq,Eq)]
struct Enable{
    profile:PathBuf,app_version:String,legacy:Image,passive:Image,
    id:String,version:String,digest:String,source_lock:Option<String>,
}
// Retain the immutable opened files for the whole session consent so an
// old inode/file index cannot be recycled after replacement. Rust's ordinary
// Windows read handle permits deletion sharing; the newer writer uses
// FileRenameInfoEx POSIX replacement while readers remain open. An older
// external binary using classic MoveFileEx is not guaranteed to replace an
// open registry concurrently. We do not drop identity holds to mask this.
struct SessionEnable{token:Enable,legacy_file:File,passive_file:File}
impl SessionEnable{
    fn live(&self)->bool{
        registry_file_id(&self.legacy_file).is_ok_and(|id|id==self.token.legacy.identity)&&
            registry_file_id(&self.passive_file).is_ok_and(|id|id==self.token.passive.identity)
    }
}
fn enabled()->&'static Mutex<Vec<SessionEnable>>{
    static ENABLED:OnceLock<Mutex<Vec<SessionEnable>>>=OnceLock::new();
    ENABLED.get_or_init(||Mutex::new(Vec::new()))
}
fn exact(store:&Store,legacy:&Image,passive:&Image,row:&Installed)->Result<Enable>{
    let m=row.snapshot.validate()?;
    Ok(Enable{profile:store.app_data.clone(),app_version:store.app_version.clone(),legacy:legacy.clone(),
        passive:passive.clone(),id:m.id,version:m.version,digest:row.snapshot.digest.clone(),
        source_lock:row.remote_origin.as_ref().map(|p|p.lock_digest.clone())})
}
pub(super) fn clear_profile(store:&Store){
    if let Ok(mut rows)=enabled().lock(){rows.retain(|r|r.token.profile!=store.app_data);}
}
fn conflict(store:&Store,legacy:&Registry,id:&str)->Result<bool>{
    Ok(legacy.contains_id(id)?||store.descriptor_store().read()?.contains_id(id)?||
        executable_quarantine::Quarantine::new(store.app_data.clone()).contains(id)?)
}
fn same_origin(old:&Installed,new:&Installed)->Result<bool>{
    match (&old.remote_origin,&new.remote_origin){
        (None,None)=>Ok(true),
        (Some(a),Some(b))=>{
            a.validate(&old.snapshot)?;b.validate(&new.snapshot)?;
            a.source_lock.same_update_origin(&b.source_lock)
        },
        _=>Ok(false),
    }
}
impl Store{
    pub(super) fn passive_store(&self)->Self{
        Self{app_data:self.app_data.clone(),app_version:self.app_version.clone(),
            compatibility_version:self.compatibility_version.clone(),namespace:Namespace::PassiveSlots}
    }
    /// Existing old rows remain usable if the isolated namespace is absent
    /// or unavailable. Never synthesize a new package or grant in that case.
    pub(super) fn with_passive_slots(&self,mut state:RegistryState)->RegistryState{
        let separate=self.passive_store();
        let merge=(||->Result<Option<RegistryState>>{
            if !separate.directory(false)?{clear_profile(self);return Ok(None)}
            if !self.directory(false)?{return Err(invalid("Original extension registry unavailable."))}
            let old_guard=crate::store_lock::lock_store(&self.path());
            if !old_guard.acquired(){return Err(invalid("Extension registry is busy; retry."))}
            let new_guard=crate::store_lock::lock_store(&separate.path());
            if !new_guard.acquired(){return Err(invalid("Passive slot registry is busy; retry."))}
            let Some((passive,new_file,new_digest))=separate.read_owned(true)? else{clear_profile(self);return Ok(None)};
            let (legacy,old_file,old_digest)=self.read_owned(true)?.ok_or_else(||invalid("Original extension registry unavailable."))?;
            let old=Image::from(&old_file,old_digest)?;let new=Image::from(&new_file,new_digest)?;
            let mut current=legacy.state(&self.app_version,&self.compatibility_version,self.namespace)?;
            let mut session=enabled().lock().map_err(|_|invalid("Passive slot consent unavailable."))?;
            // Any old-client atomic registry rewrite or new package mutation,
            // version change, process restart, or Developer Mode exit retires
            // every prior consent. No stored grant can survive downgrade.
            session.retain(|r|r.token.profile!=self.app_data||
                (r.live()&&legacy.developer_mode&&r.token.app_version==self.app_version&&r.token.legacy==old&&r.token.passive==new));
            for row in &passive.packages{
                let mut summary=row.summary(false,&self.app_version,&self.compatibility_version)?;
                if conflict(self,&legacy,&summary.id)?{
                    session.retain(|r|r.token.profile!=self.app_data||r.token.id!=summary.id);
                    // Old packages remain in the ordinary list, only the
                    // exact colliding ID is disabled in this newer reader.
                    for other in &mut current.plugins{if other.id==summary.id{other.enabled=false;}}
                    current.passive_slot_conflicts.push(summary);
                    continue
                }
                let token=exact(self,&old,&new,row)?;
                let m=row.snapshot.validate()?;
                summary.enabled=legacy.developer_mode&&m.permissions.is_empty()&&manifest::compatible(&m,&self.compatibility_version).is_ok()&&session.iter().any(|r|r.token==token&&r.live());
                current.plugins.push(summary);
            }
            current.plugins.sort_by(|a,b|a.id.cmp(&b.id));
            current.passive_slot_conflicts.sort_by(|a,b|a.id.cmp(&b.id));
            current.passive_slot_registry_available=Some(true);
            Ok(Some(current))
        })();
        match merge{
            Ok(Some(current))=>current,
            Ok(None)=>state,
            Err(_)=>{clear_profile(self);state.passive_slot_registry_available=Some(false);state},
        }
    }
    pub(super) fn install_passive_slot(&self,installed:Installed)->Result<RegistryState>{
        let m=installed.snapshot.validate()?;
        manifest::compatible(&m,&self.compatibility_version)?;
        if self.namespace!=Namespace::Declarative||m.is_harness_descriptor()||!m.uses_new_passive_slots()||
            installed.enabled_for_app_version.is_some(){return Err(invalid("Invalid passive slot namespace."))}
        self.directory(true)?;
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Extension registry is busy; retry."))}
        let legacy=self.read()?;legacy.require_dev()?;
        if conflict(self,&legacy,&m.id)?{return Err(invalid("Extension ID already installed in another namespace."))}
        self.passive_store().mutate(move |registry|{
            if registry.contains_id(&m.id)?{return Err(invalid("An extension with this ID is already installed."))}
            if registry.packages.len()>=MAX_INSTALLED{return Err(invalid("Passive slot registry is full."))}
            registry.packages.push(installed);Ok(())
        })?;
        clear_profile(self);drop(guard);self.list()
    }
    pub(super) fn update_declarative_namespace(&self,previous:&DeclarativeSnapshotIdentity,replacement:Installed)->Result<RegistryState>{
        let new=replacement.snapshot.validate()?;
        let old=self.read()?;
        if previous.find(&old).is_ok(){
            if new.uses_new_passive_slots(){return Err(invalid("Update crosses Preview compatibility namespaces. Explicitly uninstall and reinstall; the installed package is unchanged."))}
            return self.mutate(|registry|self.replace_declarative_locked(registry,previous,replacement))
        }
        if !new.uses_new_passive_slots(){return Err(invalid("Update crosses Preview compatibility namespaces or installed identity changed. Explicitly uninstall and reinstall; the installed package is unchanged."))}
        let separate=self.passive_store();
        self.directory(true)?;
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Extension registry is busy; retry."))}
        let legacy=self.read()?;legacy.require_dev()?;
        if conflict(self,&legacy,&new.id)?{return Err(invalid("Extension namespace conflict; resolve it before updating."))}
        manifest::compatible(&new,&self.compatibility_version)?;
        separate.mutate(|registry|{
            let index=previous.find(registry)?;let row=&registry.packages[index];let old=row.snapshot.validate()?;
            if old.id!=new.id||old.publisher!=new.publisher||new.is_harness_descriptor()||
                !manifest::strictly_newer(&old.version,&new.version)?||row.snapshot.digest==replacement.snapshot.digest||
                replacement.enabled_for_app_version.is_some()||!same_origin(row,&replacement)?{
                return Err(invalid("Update requires the same passive slot package/source and a strictly newer version."))
            }
            registry.packages[index]=replacement;Ok(())
        })?;
        clear_profile(self);drop(guard);self.list()
    }
    pub(super) fn enable_passive_exact(&self,identity:&DeclarativeSnapshotIdentity,value:bool)->Result<RegistryState>{
        let separate=self.passive_store();
        if !self.directory(false)?||!separate.directory(false)?{return Err(invalid("Passive slot extension unavailable."))}
        let old_guard=crate::store_lock::lock_store(&self.path());
        if !old_guard.acquired(){return Err(invalid("Extension registry is busy; retry."))}
        let new_guard=crate::store_lock::lock_store(&separate.path());
        if !new_guard.acquired(){return Err(invalid("Passive slot registry is busy; retry."))}
        let (legacy,a,ad)=self.read_owned(true)?.ok_or_else(||invalid("Original extension registry unavailable."))?;
        let (passive,b,bd)=separate.read_owned(true)?.ok_or_else(||invalid("Passive slot registry unavailable."))?;
        let row=&passive.packages[identity.find(&passive)?];
        let old=Image::from(&a,ad)?;let new=Image::from(&b,bd)?;let token=exact(self,&old,&new,row)?;
        if value{
            legacy.require_dev()?;
            if conflict(self,&legacy,&token.id)?{return Err(invalid("Extension namespace conflict; resolve it before enabling."))}
            let m=row.snapshot.validate()?;manifest::compatible(&m,&self.compatibility_version)?;
            if !m.permissions.is_empty(){return Err(invalid("Requested capability grants are unavailable."))}
        }
        let mut session=enabled().lock().map_err(|_|invalid("Passive slot consent unavailable."))?;
        session.retain(|r|r.token.profile!=self.app_data||(r.live()&&r.token.app_version==self.app_version&&r.token.legacy==old&&r.token.passive==new&&r.token.id!=token.id));
        if value{
            if session.len()>=MAX_SESSION_ENABLES{return Err(invalid("Passive slot consent capacity reached."))}
            session.push(SessionEnable{token,legacy_file:a,passive_file:b});
        }
        drop(session);drop(new_guard);drop(old_guard);self.list()
    }
    pub(super) fn uninstall_passive_exact(&self,identity:&DeclarativeSnapshotIdentity)->Result<RegistryState>{
        let separate=self.passive_store();
        if !self.directory(false)?||!separate.directory(false)?{return Err(invalid("Passive slot extension unavailable."))}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(invalid("Extension registry is busy; retry."))}
        self.read()?;
        separate.mutate(|registry|{let index=identity.find(registry)?;registry.packages.remove(index);Ok(())})?;
        clear_profile(self);drop(guard);self.list()
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use serde_json::{json,Value};
    fn manifest(id:&str,version:&str,passive:bool)->Value{
        json!({"schemaVersion":1,"id":id,"displayName":"Fixture","publisher":"fixture",
            "version":version,"engines":{"gitEverything":">=0.14.0 <1.0.0","pluginApi":"^1.0.0"},
            "runtime":{"kind":"declarative"},"activationEvents":[],"permissions":[],
            "contributes":{"views":[{"id":"dash","title":"Fixture","location":if passive{"mr.diff"}else{"repo.tab"},
                "kind":"structured","nodes":[{"id":"label","type":"progress","label":"Fixture","value":50}]}]}})
    }
    fn fixture()->(tempfile::TempDir,PathBuf,Store){
        let t=tempfile::tempdir().unwrap();let root=fs::canonicalize(t.path()).unwrap();let s=root.join("source");fs::create_dir(&s).unwrap();
        let store=Store::new(root.join("appdata"),"0.14.0".into(),"1.0.0-preview.8".into());store.set_dev_mode(true).unwrap();(t,s,store)
    }
    fn write(source:&Path,id:&str,version:&str,passive:bool){fs::write(source.join("manifest.json"),manifest(id,version,passive).to_string()).unwrap();}
    fn install(store:&Store,source:&Path)->ExtensionSummary{
        let p=store.preview(source).unwrap();store.install(source,Some(&p.digest)).unwrap();p
    }
    fn identity(s:&ExtensionSummary)->DeclarativeSnapshotIdentity{
        DeclarativeSnapshotIdentity{id:s.id.clone(),version:s.version.clone(),expected_digest:s.digest.clone(),expected_lock_digest:s.lock_digest.clone()}
    }
    #[test]
    fn passive_slot_downgrade_isolated_legacy_unchanged_and_no_persisted_enable(){
        let (_tmp,source,store)=fixture();
        write(&source,"fixture.ordinary","1.0.0",false);let old=install(&store,&source);
        store.set_enabled_exact(&identity(&old),true).unwrap();
        let bytes=fs::read(store.path()).unwrap();let id=registry_file_id(&File::open(store.path()).unwrap()).unwrap();
        write(&source,"fixture.passive","1.0.0",true);let p=install(&store,&source);
        assert_eq!(fs::read(store.path()).unwrap(),bytes);assert_eq!(registry_file_id(&File::open(store.path()).unwrap()).unwrap(),id);
        assert_eq!(store.read().unwrap().packages.len(),1);assert_eq!(store.passive_store().read().unwrap().packages.len(),1);
        assert!(store.set_enabled_exact(&identity(&p),true).unwrap().plugins.iter().any(|x|x.id==p.id&&x.enabled));
        assert!(store.passive_store().read().unwrap().packages[0].enabled_for_app_version.is_none());
        assert_eq!(fs::read(store.path()).unwrap(),bytes);
        // Exact old-client atomic rewrite of identical legacy bytes retires
        // process-local permission even when both package/version match.
        let legacy=store.read().unwrap();store.persist(&legacy).unwrap();
        assert!(!store.list().unwrap().plugins.iter().find(|x|x.id==p.id).unwrap().enabled);
        assert!(store.list().unwrap().plugins.iter().find(|x|x.id==old.id).unwrap().enabled);
    }
    #[test]
    fn passive_slot_update_in_namespace_atomic_no_transfer_and_no_inherited_enable(){
        let (_tmp,source,store)=fixture();
        write(&source,"fixture.passive","1.0.0",true);let p=install(&store,&source);
        store.set_enabled_exact(&identity(&p),true).unwrap();
        let legacy=fs::read(store.path()).unwrap();
        write(&source,"fixture.passive","1.1.0",false);let incompatible=store.preview(&source).unwrap();
        assert!(store.update_directory(&source,Some(&incompatible.digest),&identity(&p)).is_err());
        assert_eq!(store.passive_store().read().unwrap().packages[0].snapshot.digest,p.digest);
        write(&source,"fixture.passive","1.1.0",true);let latest=store.preview(&source).unwrap();
        let state=store.update_directory(&source,Some(&latest.digest),&identity(&p)).unwrap();
        assert_eq!(fs::read(store.path()).unwrap(),legacy);
        assert!(!state.plugins.iter().find(|x|x.id==p.id).unwrap().enabled);
        assert!(store.set_enabled_exact(&identity(&p),true).is_err());
        assert!(store.uninstall_exact(&identity(&p)).is_err());
        assert!(store.uninstall_exact(&identity(&latest)).is_ok());
    }
    #[test]
    fn passive_slot_legacy_to_new_transfer_refused_and_corruption_preserves_old_list(){
        let (_tmp,source,store)=fixture();
        write(&source,"fixture.ordinary","1.0.0",false);let old=install(&store,&source);
        let bytes=fs::read(store.path()).unwrap();
        write(&source,"fixture.ordinary","1.1.0",true);let next=store.preview(&source).unwrap();
        assert!(store.update_directory(&source,Some(&next.digest),&identity(&old)).is_err());
        assert_eq!(fs::read(store.path()).unwrap(),bytes);
        assert!(store.install(&source,Some(&next.digest)).is_err());
        write(&source,"fixture.passive","1.0.0",true);let p=install(&store,&source);
        write(&source,"fixture.passive","1.0.0",false);let duplicate=store.preview(&source).unwrap();
        assert!(store.install(&source,Some(&duplicate.digest)).is_err());
        assert!(store.set_enabled_exact(&identity(&p),true).is_ok());
        let changed_version=Store::new(store.app_data.clone(),store.compatibility_version.clone(),"1.0.0-preview.9".into());
        assert!(!changed_version.list().unwrap().plugins.iter().find(|x|x.id==p.id).unwrap().enabled);
        assert!(!store.list().unwrap().plugins.iter().find(|x|x.id==p.id).unwrap().enabled);
        fs::write(store.passive_store().path(),b"broken").unwrap();
        let state=store.list().unwrap();assert_eq!(state.plugins.len(),1);assert_eq!(state.plugins[0].id,old.id);
        assert_eq!(state.passive_slot_registry_available,Some(false));
        assert!(store.uninstall_exact(&identity(&old)).is_ok());
    }
    #[test]
    fn passive_slot_older_writer_duplicate_conflict_visible_and_exact_remove(){
        let (_tmp,source,store)=fixture();
        write(&source,"fixture.passive","1.0.0",true);let p=install(&store,&source);
        store.set_enabled_exact(&identity(&p),true).unwrap();
        // Model older binary which cannot observe new passive registry.
        write(&source,"fixture.passive","1.0.0",false);
        let snapshot=package::Snapshot::from_directory(&source,&store.compatibility_version).unwrap();
        let mut legacy=store.read().unwrap();legacy.packages.push(Installed{snapshot,remote_origin:None,enabled_for_app_version:Some(store.app_version.clone())});store.persist(&legacy).unwrap();
        let state=store.list().unwrap();assert_eq!(state.plugins.len(),1);assert!(!state.plugins[0].enabled);
        assert_eq!(state.passive_slot_conflicts.len(),1);assert!(!state.passive_slot_conflicts[0].enabled);
        assert_eq!(state.passive_slot_conflicts[0].digest,p.digest);
        assert!(store.set_enabled_exact(&identity(&p),true).is_err());
        let state=store.uninstall_exact(&identity(&p)).unwrap();
        assert_eq!(state.plugins.len(),1);assert!(state.passive_slot_conflicts.is_empty());
        assert_eq!(store.read().unwrap().packages.len(),1);
    }
}
