//! A separate disabled-only durable quarantine. No executable/lease constructor.
use super::*;
use crate::extensions::broker::component_snapshot::quarantine::{DisabledPackage,Identity};

const DIRECTORY:&str="executable-plugins-quarantine-v1";
const LIMIT:u64=24*1024*1024;
const MAX_ROWS:usize=16;
const EPOCH_MAGIC:&[u8;8]=b"GEQEV1!!";
const EPOCH_BYTES:u64=56;
fn read_epoch(file:&mut File)->Result<([u8;16],[u8;32])>{
    if file.metadata().map_err(|_|unavailable())?.len()!=EPOCH_BYTES{return Err(unavailable());}
    let mut raw=[0;56];
    file.seek(SeekFrom::Start(0)).and_then(|_|file.read_exact(&mut raw)).map_err(|_|unavailable())?;
    if &raw[..8]!=EPOCH_MAGIC{return Err(unavailable());}
    let token:[u8;16]=raw[8..24].try_into().map_err(|_|unavailable())?;
    if !valid_nonce(&uuid::Uuid::from_bytes(token).to_string()){return Err(unavailable());}
    Ok((token,raw[24..].try_into().map_err(|_|unavailable())?))
}
fn write_epoch(file:&mut File,token:[u8;16],digest:[u8;32])->Result<()>{
    let mut raw=[0;56];raw[..8].copy_from_slice(EPOCH_MAGIC);raw[8..24].copy_from_slice(&token);raw[24..].copy_from_slice(&digest);
    file.seek(SeekFrom::Start(0)).and_then(|_|file.write_all(&raw)).and_then(|_|file.flush()).and_then(|_|file.sync_all()).map_err(|_|unavailable())
}
fn unavailable()->String{invalid("Executable quarantine is unavailable or changed; refresh before retrying.")}
fn nonce()->String{uuid::Uuid::new_v4().to_string()}
fn valid_nonce(s:&str)->bool{uuid::Uuid::parse_str(s).ok().is_some_and(|u|u.get_version_num()==4&&u.get_variant()==uuid::Variant::RFC4122&&u.to_string()==s)}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Exact{
    pub(crate) identity:Identity,
    pub(crate) incarnation:String,
    pub(crate) epoch:String,
}
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Row{incarnation:String,package:DisabledPackage}
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct State{schema_version:u32,epoch:String,rows:Vec<Row>}
impl State{
    fn empty()->Self{Self{schema_version:1,epoch:nonce(),rows:vec![]}}
    fn summaries(&self)->Result<Vec<Exact>>{
        if self.schema_version!=1||!valid_nonce(&self.epoch)||self.rows.len()>MAX_ROWS{return Err(unavailable());}
        let mut ids=std::collections::HashSet::new();
        let mut generations=std::collections::HashSet::new();
        self.rows.iter().map(|r|{
            let identity=r.package.identity()?;
            if !ids.insert(identity.id.clone())||!valid_nonce(&r.incarnation)||!generations.insert(r.incarnation.clone()){return Err(unavailable());}
            Ok(Exact{identity,incarnation:r.incarnation.clone(),epoch:self.epoch.clone()})
        }).collect()
    }
    fn locate(&self,expected:&Exact)->Result<usize>{
        self.summaries()?.iter().position(|x|x==expected).ok_or_else(unavailable)
    }
}
fn version(s:&str)->Option<[u32;3]>{
    s.split('.').map(str::parse::<u32>).collect::<std::result::Result<Vec<_>,_>>().ok()?.try_into().ok()
}
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct EnableUnavailable{
    enabled:bool,
    kind:&'static str,
    blockers:[&'static str;6],
}
/// Every Unix file operation is anchored to the retained directory descriptor.
/// Windows keeps every exact canonical ancestor open without delete sharing.
struct HeldDirectory{
    path:PathBuf,
    file:File,
    #[cfg(windows)]
    ancestors:Vec<(PathBuf,File)>,
}
impl HeldDirectory{
    fn open_root(path:&Path)->Result<Self>{
        let canonical=fs::canonicalize(path).map_err(|_|unavailable())?;
        #[cfg(unix)] if canonical!=path{return Err(unavailable());}
        #[cfg(windows)] if !dunce::simplified(&canonical).to_string_lossy().eq_ignore_ascii_case(&dunce::simplified(path).to_string_lossy()){return Err(unavailable());}
        let file=package::opened_directory(&canonical)?;
        #[cfg(windows)]
        let ancestors={
            let mut paths:Vec<_>=canonical.ancestors().filter(|p|p.has_root()).collect();paths.reverse();
            paths.into_iter().map(|p|Ok((p.to_owned(),package::opened_directory(p)?))).collect::<Result<Vec<_>>>()?
        };
        let out=Self{path:canonical,file,#[cfg(windows)] ancestors};out.verify()?;Ok(out)
    }
    fn verify(&self)->Result<()>{
        #[cfg(windows)] for(path,handle)in &self.ancestors{package::verify_directory(path,handle)?;}
        package::verify_directory(&self.path,&self.file)
    }
    fn child(&self,create:bool)->Result<Option<Self>>{
        self.verify()?;
        let path=self.path.join(DIRECTORY);
        #[cfg(unix)]
        let file={
            use std::os::fd::{AsRawFd,FromRawFd};
            let name=std::ffi::CString::new(DIRECTORY).map_err(|_|unavailable())?;
            let flags=libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_DIRECTORY|libc::O_CLOEXEC;
            let mut fd=unsafe{libc::openat(self.file.as_raw_fd(),name.as_ptr(),flags)};
            if fd<0&&std::io::Error::last_os_error().kind()==std::io::ErrorKind::NotFound{
                if !create{return Ok(None);}
                if unsafe{libc::mkdirat(self.file.as_raw_fd(),name.as_ptr(),0o700)}!=0&&std::io::Error::last_os_error().kind()!=std::io::ErrorKind::AlreadyExists{return Err(unavailable());}
                fd=unsafe{libc::openat(self.file.as_raw_fd(),name.as_ptr(),flags)};
            }
            if fd<0{return Err(unavailable());}
            unsafe{File::from_raw_fd(fd)}
        };
        #[cfg(windows)]
        let file={
            match fs::symlink_metadata(&path){
                Ok(_)=>{},Err(e)if e.kind()==std::io::ErrorKind::NotFound=>{
                    if !create{return Ok(None);}
                    match fs::create_dir(&path){Ok(())=>{},Err(e)if e.kind()==std::io::ErrorKind::AlreadyExists=>{},Err(_)=>return Err(unavailable())}
                },Err(_)=>return Err(unavailable())
            }
            package::opened_directory(&path)?
        };
        #[cfg(windows)]
        let ancestors=self.ancestors.iter().map(|(p,f)|Ok((p.clone(),f.try_clone().map_err(|_|unavailable())?))).collect::<Result<Vec<_>>>()?;
        let child=Self{path,file,#[cfg(windows)] ancestors};
        self.verify()?;child.verify()?;Ok(Some(child))
    }
    fn open(&self,name:&str,write:bool,create:bool)->Result<Option<File>>{
        self.verify()?;
        #[cfg(unix)]
        let result={
            use std::os::fd::{AsRawFd,FromRawFd};
            let name=std::ffi::CString::new(name).map_err(|_|unavailable())?;
            let flags=libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC|
                (if write{libc::O_RDWR}else{libc::O_RDONLY})|
                (if create{libc::O_CREAT|libc::O_EXCL}else{0});
            let fd=unsafe{libc::openat(self.file.as_raw_fd(),name.as_ptr(),flags,0o600)};
            if fd<0{Err(std::io::Error::last_os_error())}else{Ok(unsafe{File::from_raw_fd(fd)})}
        };
        #[cfg(windows)]
        let result={
            use std::os::windows::fs::OpenOptionsExt;
            let mut options=OpenOptions::new();options.read(true).write(write).create_new(create)
                .custom_flags(0x00200000).share_mode(0x1|0x2);
            options.open(self.path.join(name))
        };
        let file=match result{Ok(file)=>file,Err(e)if !create&&e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),Err(_)=>return Err(unavailable())};
        self.verify()?;
        registry_file_id(&file)?;
        #[cfg(windows)] package::verify_registry_file(&file,&self.path.join(name))?;
        Ok(Some(file))
    }
    fn check(&self,name:&str,file:&File)->Result<()>{
        let fresh=self.open(name,false,false)?.ok_or_else(unavailable)?;
        if registry_file_id(&fresh)?!=registry_file_id(file)?{return Err(unavailable());}
        Ok(())
    }
    fn read_state(&self)->Result<Option<(State,[u8;32],RegistryFileId)>>{
        let Some(file)=self.open("registry.json",false,false)? else{return Ok(None);};
        let id=registry_file_id(&file)?;
        let len=file.metadata().map_err(|_|unavailable())?.len();
        if len==0||len>LIMIT{return Err(unavailable());}
        let mut bytes=Vec::new();(&file).take(LIMIT+1).read_to_end(&mut bytes).map_err(|_|unavailable())?;
        if bytes.len()as u64!=len||file.metadata().map_err(|_|unavailable())?.len()!=len{return Err(unavailable());}
        self.check("registry.json",&file)?;
        let digest=ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref().try_into().map_err(|_|unavailable())?;
        let state=serde_json::from_slice(&bytes).map_err(|_|unavailable())?;
        Ok(Some((state,digest,id)))
    }
    fn unlink(&self,name:&str){
        #[cfg(unix)]{
            use std::os::fd::AsRawFd;
            if let Ok(name)=std::ffi::CString::new(name){unsafe{libc::unlinkat(self.file.as_raw_fd(),name.as_ptr(),0);}}
        }
        #[cfg(windows)]{if self.verify().is_ok(){let _=fs::remove_file(self.path.join(name));}}
    }
    fn replace(&self,name:&str)->Result<()>{
        self.verify()?;
        #[cfg(unix)]{
            use std::os::fd::AsRawFd;
            let old=std::ffi::CString::new(name).map_err(|_|unavailable())?;
            let new=std::ffi::CString::new("registry.json").map_err(|_|unavailable())?;
            if unsafe{libc::renameat(self.file.as_raw_fd(),old.as_ptr(),self.file.as_raw_fd(),new.as_ptr())}!=0{return Err(unavailable());}
            self.file.sync_all().map_err(|_|unavailable())?;
        }
        #[cfg(windows)]{
            use std::os::windows::ffi::OsStrExt;
            use windows_sys::Win32::Storage::FileSystem::{MoveFileExW,MOVEFILE_REPLACE_EXISTING,MOVEFILE_WRITE_THROUGH};
            let wide=|p:PathBuf|p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
            let old=wide(self.path.join(name));let new=wide(self.path.join("registry.json"));
            if unsafe{MoveFileExW(old.as_ptr(),new.as_ptr(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)}==0{return Err(unavailable());}
        }
        self.verify()
    }
}
struct Temporary<'a>{dir:&'a HeldDirectory,name:String,id:RegistryFileId,armed:bool}
impl Drop for Temporary<'_>{fn drop(&mut self){
    if self.armed&&self.dir.open(&self.name,false,false).ok().flatten().and_then(|f|registry_file_id(&f).ok()).as_ref()==Some(&self.id){self.dir.unlink(&self.name);}
}}

pub(crate) struct Quarantine{root:PathBuf}
impl Quarantine{
    pub(crate) fn new(root:PathBuf)->Self{Self{root}}
    fn transaction<T>(&self,create:bool,empty:impl FnOnce()->Result<T>,action:impl FnOnce(&mut State)->Result<(T,bool)>)->Result<T>{
        match fs::symlink_metadata(&self.root){
            Err(e)if e.kind()==std::io::ErrorKind::NotFound&&!create=>return empty(),
            Err(_)=>return Err(unavailable()),
            Ok(_)=>{}
        }
        let root=HeldDirectory::open_root(&self.root)?;
        let Some(dir)=root.child(create)? else{return empty();};
        let old=dir.read_state()?;
        let existing=dir.open("epoch-v1",true,false)?;
        let mut guard=match(existing,old.as_ref()){
            (Some(file),Some(_))=>LockedEpochFile::acquire(file)?,
            (None,None)if create=>{
                let file=dir.open("epoch-v1",true,true)?.ok_or_else(unavailable)?;
                let mut locked=LockedEpochFile::acquire(file)?;
                write_epoch(&mut locked,*uuid::Uuid::new_v4().as_bytes(),[0;32])?;
                #[cfg(unix)] dir.file.sync_all().map_err(|_|unavailable())?;
                locked
            },
            _=>return Err(unavailable())
        };
        dir.check("epoch-v1",&guard)?;
        let (token,old_digest)=read_epoch(&mut guard)?;
        let epoch_text=uuid::Uuid::from_bytes(token).to_string();
        let prior=old.as_ref().map(|(_,digest,id)|(*digest,RegistryFileId{volume:id.volume,file:id.file}));
        if old_digest!=prior.as_ref().map(|(digest,_)|*digest).unwrap_or([0;32])||
            dir.read_state()?.map(|(_,digest,id)|(digest,id))!=prior{return Err(unavailable());}

        let mut state=match old{
            Some((state,_,_))=>state,
            None=>State{epoch:epoch_text.clone(),..State::empty()}
        };
        if state.epoch!=epoch_text{return Err(unavailable());}
        state.summaries()?;
        let(result,changed)=action(&mut state)?;
        if changed||prior.is_none(){
            if !changed{return Err(unavailable());}
            state.summaries()?;
            let bytes=serde_json::to_vec(&state).map_err(|_|unavailable())?;
            if bytes.len()as u64>LIMIT{return Err(unavailable());}
            let name=format!("staging-{}",nonce());
            let mut file=dir.open(&name,true,true)?.ok_or_else(unavailable)?;
            let mut temp=Temporary{dir:&dir,name,id:registry_file_id(&file)?,armed:true};
            file.write_all(&bytes).and_then(|_|file.flush()).and_then(|_|file.sync_all()).map_err(|_|unavailable())?;
            dir.check(&temp.name,&file)?;
            root.verify()?;dir.verify()?;dir.check("epoch-v1",&guard)?;
            if read_epoch(&mut guard)?!=(token,old_digest){return Err(unavailable());}
            if dir.read_state()?.map(|(_,digest,id)|(digest,id))!=prior{return Err(unavailable());}
            let next=*uuid::Uuid::parse_str(&state.epoch).map_err(|_|unavailable())?.as_bytes();
            if next==token{return Err(unavailable());}
            let digest:[u8;32]=ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref().try_into().map_err(|_|unavailable())?;
            write_epoch(&mut guard,next,digest)?;
            if read_epoch(&mut guard)?!=(next,digest){return Err(unavailable());}
            // Reauthenticate old contents immediately before the anchored rename.
            root.verify()?;dir.verify()?;dir.check("epoch-v1",&guard)?;
            if dir.read_state()?.map(|(_,digest,id)|(digest,id))!=prior{return Err(unavailable());}
            dir.check(&temp.name,&file)?;drop(file);
            dir.replace(&temp.name)?;temp.armed=false;
            let fresh=dir.read_state()?.ok_or_else(unavailable)?;
            if fresh.0.epoch!=state.epoch||fresh.1!=digest||fresh.2!=temp.id||read_epoch(&mut guard)?!=(next,digest){return Err(unavailable());}
        }else{
            root.verify()?;dir.verify()?;dir.check("epoch-v1",&guard)?;
            if read_epoch(&mut guard)?!=(token,old_digest)||dir.read_state()?.map(|(_,digest,id)|(digest,id))!=prior{return Err(unavailable());}
        }
        Ok(result)
    }
    pub(crate) fn contains(&self,id:&str)->Result<bool>{Ok(self.list()?.iter().any(|r|r.identity.id==id))}
    pub(crate) fn list(&self)->Result<Vec<Exact>>{self.transaction(false,||Ok(vec![]),|s|Ok((s.summaries()?,false)))}
    pub(crate) fn install(&self,p:DisabledPackage,expected:Option<&Exact>)->Result<Vec<Exact>>{
        p.identity()?;
        self.transaction(expected.is_none(),||Err(unavailable()),move|s|{
            let identity=p.identity()?;
            if let Some(previous)=expected{
                let i=s.locate(previous)?;
                let old=&previous.identity;
                if old.id!=identity.id||old.publisher!=identity.publisher||old.origin_sha256!=identity.origin_sha256||
                    version(&identity.version)<=version(&old.version){return Err(unavailable());}
                s.rows.remove(i);
            }else if s.summaries()?.iter().any(|r|r.identity.id==identity.id)||s.rows.len()>=MAX_ROWS{return Err(unavailable());}
            s.rows.push(Row{incarnation:nonce(),package:p});
            s.epoch=nonce();
            Ok((s.summaries()?,true))
        })
    }
    pub(crate) fn revoke(&self,expected:&Exact)->Result<Vec<Exact>>{
        self.transaction(false,||Err(unavailable()),|s|{let i=s.locate(expected)?;s.rows.remove(i);s.epoch=nonce();Ok((s.summaries()?,true))})
    }
    pub(crate) fn enable(&self,expected:&Exact)->Result<EnableUnavailable>{
        self.transaction(false,||Err(unavailable()),|s|{
            s.locate(expected)?;
            Ok((EnableUnavailable{enabled:false,kind:"unavailable",blockers:["signed-deployment-unavailable","publisher-enrollment-unavailable","native-owner-issuer-unavailable","os-enforcement-unavailable","hard-resource-limits-unavailable","output-publication-unavailable"]},false))
        })
    }
}

impl Store{
    pub(crate) fn quarantine_list(&self)->Result<Vec<Exact>>{Quarantine::new(self.app_data.clone()).list()}
    pub(crate) fn quarantine_install(&self,p:DisabledPackage,expected:Option<&Exact>)->Result<Vec<Exact>>{
        if !self.directory(false)?{return Err(unavailable());}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(unavailable());}
        let legacy=self.read()?;legacy.require_dev()?;
        let identity=p.identity()?;
        if legacy.contains_id(&identity.id)?||self.descriptor_store().read()?.contains_id(&identity.id)?||self.passive_store().read()?.contains_id(&identity.id)?{return Err(invalid("Extension ID already installed in another namespace."));}
        Quarantine::new(self.app_data.clone()).install(p,expected)
    }
    pub(crate) fn quarantine_revoke(&self,expected:&Exact)->Result<Vec<Exact>>{
        if !self.directory(false)?{return Err(unavailable());}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(unavailable());}
        Quarantine::new(self.app_data.clone()).revoke(expected)
    }
    pub(crate) fn quarantine_enable(&self,expected:&Exact)->Result<EnableUnavailable>{self.require_developer_mode()?;Quarantine::new(self.app_data.clone()).enable(expected)}
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::extensions::acquisition::executable::{Kind,Material};
    use base64::{engine::general_purpose::STANDARD,Engine};
    fn candidate(version:&str,origin:u8)->DisabledPackage{
        let bytes=vec![0,b'a',b's',b'm',0x0d,0,1,0];
        let hash=ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref().iter().map(|b|format!("{b:02x}")).collect::<String>();
        let manifest=serde_json::json!({"schemaVersion":2,"id":"fixture.transform","publisher":"fixture","version":version,
            "pluginApiVersion":"1.0.0","runtime":{"kind":"wasm-component","abi":crate::extensions::worker_readiness::WORKER_ABI,
            "world":"giteverything:plugin-transform/isolated-transform@1.0.0","entry":"component.wasm","componentBytes":bytes.len(),
            "componentSha256":hash,"imports":[],"exports":["abi-version","run"]},"permissions":[],"activationEvents":[]});
        DisabledPackage::from_material(Material{kind:Kind::Npm,origin:[origin;32],locator:[2;32],resolved:[3;32],version:Some(version.into()),
            files:[("manifest.json".into(),serde_json::to_vec(&manifest).unwrap()),("component.wasm".into(),bytes)].into_iter().collect()},"3.44.1").unwrap()
    }
    #[test]
    fn executable_quarantine_restart_upgrade_stale_revoke_and_enable_denied(){
        let root=tempfile::tempdir().unwrap();
        let q=Quarantine::new(fs::canonicalize(root.path()).unwrap());
        let old=q.install(candidate("1.0.0",1),None).unwrap().pop().unwrap();
        assert!(!old.identity.enabled);
        assert!(!q.enable(&old).unwrap().enabled);
        assert_eq!(Quarantine::new(fs::canonicalize(root.path()).unwrap()).list().unwrap(),vec![old.clone()]);
        assert!(q.install(candidate("1.0.0",1),Some(&old)).is_err());
        assert!(q.install(candidate("2.0.0",9),Some(&old)).is_err());
        let new=q.install(candidate("2.0.0",1),Some(&old)).unwrap().pop().unwrap();
        assert!(!new.identity.enabled);
        assert_ne!(new.epoch,old.epoch);assert_ne!(new.incarnation,old.incarnation);
        assert!(q.revoke(&old).is_err());assert!(q.enable(&old).is_err());
        assert!(q.revoke(&new).unwrap().is_empty());
        assert!(q.list().unwrap().is_empty());
    }
    #[test]
    fn executable_quarantine_rollback_corruption_duplicate_and_busy_fail_closed(){
        let root=tempfile::tempdir().unwrap();let q=Quarantine::new(fs::canonicalize(root.path()).unwrap());
        let old=q.install(candidate("1.0.0",1),None).unwrap().pop().unwrap();
        let path=root.path().join(DIRECTORY).join("registry.json");
        let raw=fs::read(&path).unwrap();
        let mut origin_edit:serde_json::Value=serde_json::from_slice(&raw).unwrap();
        origin_edit["rows"][0]["package"]["originSha256"]=serde_json::json!("9".repeat(64));
        fs::write(&path,serde_json::to_vec(&origin_edit).unwrap()).unwrap();
        assert!(q.list().is_err());
        fs::write(&path,&raw).unwrap();
        assert!(q.install(candidate("1.0.0",1),None).is_err());
        let mut malformed:serde_json::Value=serde_json::from_slice(&raw).unwrap();
        malformed["rows"][0]["package"]["componentB64"]=serde_json::json!(STANDARD.encode(b"bad"));
        fs::write(&path,serde_json::to_vec(&malformed).unwrap()).unwrap();
        assert!(q.list().is_err());
        fs::write(&path,&raw).unwrap();
        let held=HeldDirectory::open_root(&fs::canonicalize(root.path()).unwrap()).unwrap().child(false).unwrap().unwrap();
        let locked=LockedEpochFile::acquire(held.open("epoch-v1",true,false).unwrap().unwrap()).unwrap();
        assert!(q.list().is_err());drop(locked);
        q.install(candidate("2.0.0",1),Some(&old)).unwrap();
        fs::write(&path,&raw).unwrap();assert!(q.list().is_err());
    }
    #[test]
    fn executable_quarantine_absent_list_does_not_create_and_partial_epoch_denies(){
        let tmp=tempfile::tempdir().unwrap();
        let root=fs::canonicalize(tmp.path()).unwrap().join("absent");
        let q=Quarantine::new(root.clone());
        assert!(q.list().unwrap().is_empty());assert!(!root.exists());
        fs::create_dir(&root).unwrap();assert!(q.list().unwrap().is_empty());assert!(!root.join(DIRECTORY).exists());
        fs::create_dir(root.join(DIRECTORY)).unwrap();
        let dir=HeldDirectory::open_root(&root).unwrap().child(false).unwrap().unwrap();
        let mut epoch=dir.open("epoch-v1",true,true).unwrap().unwrap();
        write_epoch(&mut epoch,*uuid::Uuid::new_v4().as_bytes(),[0;32]).unwrap();drop(epoch);
        assert!(q.list().is_err());assert!(q.install(candidate("1.0.0",1),None).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn executable_quarantine_held_directory_move_never_redirects_write(){
        let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();
        let held=HeldDirectory::open_root(&root).unwrap();let child=held.child(true).unwrap().unwrap();
        fs::rename(root.join(DIRECTORY),root.join("moved")).unwrap();
        fs::create_dir(root.join(DIRECTORY)).unwrap();
        fs::write(root.join(DIRECTORY).join("registry.json"),b"sentinel").unwrap();
        assert!(child.open("registry.json",true,true).is_err());
        assert!(child.replace("registry.json").is_err());
        assert_eq!(fs::read(root.join(DIRECTORY).join("registry.json")).unwrap(),b"sentinel");
    }

}
