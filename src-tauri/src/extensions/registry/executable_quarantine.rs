//! A separate disabled-only durable quarantine. No executable/lease constructor.
use super::*;
use crate::extensions::broker::component_snapshot::quarantine::{DisabledPackage,Identity,PackageInspection};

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
fn stage_name(token:[u8;16])->String{format!("staging-{}",uuid::Uuid::from_bytes(token))}
fn valid_nonce(s:&str)->bool{uuid::Uuid::parse_str(s).ok().is_some_and(|u|u.get_version_num()==4&&u.get_variant()==uuid::Variant::RFC4122&&u.to_string()==s)}
#[derive(Clone,Debug,Serialize,Deserialize,PartialEq,Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct Exact{
    pub(crate) identity:Identity,
    pub(crate) incarnation:String,
    pub(crate) epoch:String,
}
/// A read-only snapshot of one current disabled installation under the same
/// exact registry epoch/incarnation boundary as inactive enrollment.
#[derive(Debug,Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct QuarantineInspection{exact:Exact,package:PackageInspection}
fn inspect_exact(package:&DisabledPackage,stamp:QuarantineStamp,bundle:&str)->Result<QuarantineInspection>{
    let inspection=package.inspect(bundle)?;
    if inspection.identity!=stamp.exact.identity{return Err(unavailable());}
    Ok(QuarantineInspection{exact:stamp.exact,package:inspection})
}
fn user_mode_disabled(value:&bool)->bool{!*value}
#[derive(Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Row{incarnation:String,package:DisabledPackage,
    // Separate local user approval. Never protected activation or publisher trust.
    #[serde(default,skip_serializing_if="user_mode_disabled")]
    user_mode_enabled:bool,
}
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
        self.verify()?;child.verify()?;
        // A new quarantine directory entry must be durable in its retained
        // parent before any child epoch or staged bytes can be acknowledged.
        // Sync even when create raced with an existing valid plain directory;
        // failure cannot bootstrap a fresh epoch or silently lose the entry.
        #[cfg(unix)] if create{
            self.file.sync_all().map_err(|_|unavailable())?;
            self.verify()?;child.verify()?;
        }
        Ok(Some(child))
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
    fn open_forward_stage(&self,name:&str)->Result<File>{
        if !name.strip_prefix("staging-").is_some_and(valid_nonce){return Err(unavailable());}
        #[cfg(unix)]
        {self.open(name,false,false)?.ok_or_else(unavailable)}
        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            self.verify()?;
            // Same tested atomic held-rename primitive as the passive
            // registry. The actual source gets DELETE access, no delete
            // sharing, and no external writers throughout recovery.
            let file=OpenOptions::new().read(true).access_mode(0x8000_0000|0x0001_0000)
                .share_mode(0x1).custom_flags(0x00200000).open(self.path.join(name)).map_err(|_|unavailable())?;
            self.verify()?;registry_file_id(&file)?;package::verify_registry_file(&file,&self.path.join(name))?;
            Ok(file)
        }
    }
    fn read_held_state(&self,name:&str,file:&File)->Result<(State,[u8;32],RegistryFileId)>{
        let id=registry_file_id(file)?;
        #[cfg(unix)] if name.starts_with("staging-"){
            use std::os::unix::fs::MetadataExt;
            let metadata=file.metadata().map_err(|_|unavailable())?;
            if metadata.uid()!=unsafe{libc::geteuid()}||metadata.mode()&0o077!=0{return Err(unavailable());}
        }
        let len=file.metadata().map_err(|_|unavailable())?.len();
        if len==0||len>LIMIT{return Err(unavailable());}
        let mut reader=file;
        reader.seek(SeekFrom::Start(0)).map_err(|_|unavailable())?;
        let mut bytes=Vec::new();reader.take(LIMIT+1).read_to_end(&mut bytes).map_err(|_|unavailable())?;
        if bytes.len()as u64!=len||file.metadata().map_err(|_|unavailable())?.len()!=len{return Err(unavailable());}
        #[cfg(unix)] self.check(name,file)?;
        #[cfg(windows)] {
            // The recovery stage is held without FILE_SHARE_DELETE or
            // external writes. The path/identity check uses that exact
            // handle, not a second open lacking DELETE sharing.
            self.verify()?;package::verify_registry_file(file,&self.path.join(name))?;
            if registry_file_id(file)?!=id{return Err(unavailable());}
            if !name.starts_with("staging-"){self.check(name,file)?;}
        }
        let digest=ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref().try_into().map_err(|_|unavailable())?;
        let state:State=serde_json::from_slice(&bytes).map_err(|_|unavailable())?;
        state.summaries()?;
        Ok((state,digest,id))
    }
    fn read_state(&self)->Result<Option<(State,[u8;32],RegistryFileId)>>{
        let Some(file)=self.open("registry.json",false,false)? else{return Ok(None);};
        self.read_held_state("registry.json",&file).map(Some)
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

/// Private native durable snapshot stamp. Not serializable, not a consent,
/// not a renderer identity and not executable authority. The guarded file
/// identities bind this specific profile even if another profile copies
/// identical registry bytes. Commit rechecks under the same lock order.
#[derive(Debug,PartialEq,Eq)]
pub(in crate::extensions) struct QuarantineStamp{
    exact:Exact,guard_id:RegistryFileId,registry_id:RegistryFileId,state_digest:[u8;32],
}
impl QuarantineStamp{
    pub(in crate::extensions) fn exact(&self)->&Exact{&self.exact}
    pub(in crate::extensions) fn challenge_digest(&self)->Result<[u8;32]>{
        let raw=serde_json::to_vec(&self.exact).map_err(|_|unavailable())?;
        let mut hash=ring::digest::Context::new(&ring::digest::SHA256);
        hash.update(b"GitEverything native quarantined inactive enrollment v1\0");
        hash.update(&(raw.len()as u64).to_be_bytes());hash.update(&raw);
        for id in [&self.guard_id,&self.registry_id]{hash.update(&id.volume.to_be_bytes());hash.update(&id.file);}
        hash.update(&self.state_digest);
        hash.finish().as_ref().try_into().map_err(|_|unavailable())
    }
}
struct Observation{guard_id:RegistryFileId,registry_id:RegistryFileId,state_digest:[u8;32]}
pub(crate) struct Quarantine{root:PathBuf}
impl Quarantine{
    pub(crate) fn new(root:PathBuf)->Self{Self{root}}
    fn transaction<T>(&self,create:bool,empty:impl FnOnce()->Result<T>,action:impl FnOnce(&mut State)->Result<(T,bool)>)->Result<T>{
        self.transaction_with(create,empty,action,||Ok(()))
    }
    // The only fault seam is after the exact new guard has reached durable
    // storage. Tests interrupt the same production path without a fake state.
    fn transaction_with<T>(&self,create:bool,empty:impl FnOnce()->Result<T>,action:impl FnOnce(&mut State)->Result<(T,bool)>,after_guard:impl FnOnce()->Result<()>)->Result<T>{
        self.transaction_observed(create,empty,move|state,_|action(state),after_guard)
    }
    fn transaction_observed<T>(&self,create:bool,empty:impl FnOnce()->Result<T>,action:impl FnOnce(&mut State,Option<Observation>)->Result<(T,bool)>,after_guard:impl FnOnce()->Result<()>)->Result<T>{
        match fs::symlink_metadata(&self.root){
            Err(e)if e.kind()==std::io::ErrorKind::NotFound&&!create=>return empty(),
            Err(_)=>return Err(unavailable()),
            Ok(_)=>{}
        }
        let root=HeldDirectory::open_root(&self.root)?;
        let Some(dir)=root.child(create)? else{return empty();};
        let existing=dir.open("epoch-v1",true,false)?;
        let (mut guard,new_guard)=match existing{
            Some(file)=>(LockedEpochFile::acquire(file)?,false),
            None if create=>{
                if dir.read_state()?.is_some(){return Err(unavailable());}
                let file=dir.open("epoch-v1",true,true)?.ok_or_else(unavailable)?;
                let mut locked=LockedEpochFile::acquire(file)?;
                write_epoch(&mut locked,*uuid::Uuid::new_v4().as_bytes(),[0;32])?;
                #[cfg(unix)] dir.file.sync_all().map_err(|_|unavailable())?;
                (locked,true)
            },
            None=>return Err(unavailable())
        };
        dir.check("epoch-v1",&guard)?;
        let (token,old_digest)=read_epoch(&mut guard)?;
        let epoch_text=uuid::Uuid::from_bytes(token).to_string();
        let mut old=dir.read_state()?;
        if old_digest==[0;32]{
            // Only the transaction that created this exact empty guard may
            // initialize it. A partial, missing or corrupted prior install
            // is not permission to start over.
            if !new_guard||old.is_some(){return Err(unavailable());}
        }else if old.as_ref().map(|(s,d,_)|(&s.epoch,*d))!=Some((&epoch_text,old_digest)){
            // A new guard is committed before the registry rename. It names
            // exactly one possible forward image, never a previous epoch.
            // A same-epoch content edit is corruption, not interrupted rename.
            if new_guard||old.as_ref().is_some_and(|(s,_,_)|s.epoch==epoch_text){return Err(unavailable());}
            old=Some(Self::finish_forward(&root,&dir,&mut guard,token,old_digest,old.as_ref())?);
        }
        let prior=old.as_ref().map(|(_,digest,id)|(*digest,id.clone()));
        if dir.read_state()?.map(|(_,digest,id)|(digest,id))!=prior{return Err(unavailable());}
        let mut state=match old{
            Some((state,_,_))=>state,
            None=>State{epoch:epoch_text.clone(),..State::empty()}
        };
        if state.epoch!=epoch_text{return Err(unavailable());}
        state.summaries()?;
        let observation=match prior.as_ref(){Some((d,id))=>Some(Observation{guard_id:registry_file_id(&guard)?,registry_id:id.clone(),state_digest:*d}),None=>None};
        let(result,changed)=action(&mut state,observation)?;
        if changed||prior.is_none(){
            if !changed{return Err(unavailable());}
            state.summaries()?;
            let bytes=serde_json::to_vec(&state).map_err(|_|unavailable())?;
            if bytes.len()as u64>LIMIT{return Err(unavailable());}
            let next=*uuid::Uuid::parse_str(&state.epoch).map_err(|_|unavailable())?.as_bytes();
            if next==token{return Err(unavailable());}
            let name=stage_name(next);
            let mut file=dir.open(&name,true,true)?.ok_or_else(unavailable)?;
            let mut temp=Temporary{dir:&dir,name,id:registry_file_id(&file)?,armed:true};
            file.write_all(&bytes).and_then(|_|file.flush()).and_then(|_|file.sync_all()).map_err(|_|unavailable())?;
            dir.check(&temp.name,&file)?;
            #[cfg(unix)] dir.file.sync_all().map_err(|_|unavailable())?;
            root.verify()?;dir.verify()?;dir.check("epoch-v1",&guard)?;
            if read_epoch(&mut guard)?!=(token,old_digest){return Err(unavailable());}
            if dir.read_state()?.map(|(_,digest,id)|(digest,id))!=prior{return Err(unavailable());}
            let digest:[u8;32]=ring::digest::digest(&ring::digest::SHA256,&bytes).as_ref().try_into().map_err(|_|unavailable())?;
            // Once any guard write starts, preserve the exact staged bytes.
            // A torn/invalid guard remains denied; never guess or roll back.
            temp.armed=false;
            write_epoch(&mut guard,next,digest)?;
            if read_epoch(&mut guard)?!=(next,digest){return Err(unavailable());}
            after_guard()?;
            // Reauthenticate old contents immediately before the anchored rename.
            root.verify()?;dir.verify()?;dir.check("epoch-v1",&guard)?;
            if read_epoch(&mut guard)?!=(next,digest)||dir.read_state()?.map(|(_,digest,id)|(digest,id))!=prior{return Err(unavailable());}
            let (staged,staged_digest,staged_id)=dir.read_held_state(&temp.name,&file)?;
            if staged.epoch!=state.epoch||staged_digest!=digest||staged_id!=temp.id{return Err(unavailable());}
            #[cfg(windows)] drop(file);
            dir.replace(&temp.name)?;temp.armed=false;
            let fresh=dir.read_state()?.ok_or_else(unavailable)?;
            if fresh.0.epoch!=state.epoch||fresh.1!=digest||fresh.2!=temp.id||read_epoch(&mut guard)?!=(next,digest){return Err(unavailable());}
        }else{
            root.verify()?;dir.verify()?;dir.check("epoch-v1",&guard)?;
            if read_epoch(&mut guard)?!=(token,old_digest)||dir.read_state()?.map(|(_,digest,id)|(digest,id))!=prior{return Err(unavailable());}
        }
        Ok(result)
    }
    fn finish_forward(root:&HeldDirectory,dir:&HeldDirectory,guard:&mut LockedEpochFile,token:[u8;16],digest:[u8;32],old:Option<&(State,[u8;32],RegistryFileId)>)->Result<(State,[u8;32],RegistryFileId)>{
        if digest==[0;32]{return Err(unavailable());}
        let name=stage_name(token);
        let expected_epoch=uuid::Uuid::from_bytes(token).to_string();
        let file=dir.open_forward_stage(&name)?;
        let (staged,staged_digest,staged_id)=dir.read_held_state(&name,&file)?;
        if staged.epoch!=expected_epoch||staged_digest!=digest{return Err(unavailable());}
        let prior=old.map(|(_,d,id)|(*d,id.clone()));
        root.verify()?;dir.verify()?;dir.check("epoch-v1",guard)?;
        if read_epoch(guard)?!=(token,digest)||dir.read_state()?.map(|(_,d,id)|(d,id))!=prior{return Err(unavailable());}
        let (again,again_digest,again_id)=dir.read_held_state(&name,&file)?;
        if again.epoch!=expected_epoch||again_digest!=digest||again_id!=staged_id{return Err(unavailable());}
        // The exact retained stage is the only candidate. On Unix the
        // directory descriptor anchors rename and the file remains held.
        // On Windows the tested exact source-handle rename keeps the same
        // object and held directories through the native atomic operation.
        // No path-source fallback, deletion, or relaxed sharing.
        #[cfg(unix)] dir.replace(&name)?;
        #[cfg(windows)] {
            windows_commit::rename_held(&file,&dir.path.join(STORE_FILE),prior.is_some()).map_err(|_|unavailable())?;
            drop(file);
        }
        let fresh=dir.read_state()?.ok_or_else(unavailable)?;
        root.verify()?;dir.verify()?;dir.check("epoch-v1",guard)?;
        if fresh.0.epoch!=expected_epoch||fresh.1!=digest||fresh.2!=staged_id||read_epoch(guard)?!=(token,digest){return Err(unavailable());}
        Ok(fresh)
    }
    fn with_exact<T>(&self,expected:&Exact,action:impl FnOnce(&DisabledPackage,QuarantineStamp)->Result<T>)->Result<T>{
        self.transaction_observed(false,||Err(unavailable()),|state,observation|{
            let i=state.locate(expected)?;
            let Observation{guard_id,registry_id,state_digest}=observation.ok_or_else(unavailable)?;
            let stamp=QuarantineStamp{exact:expected.clone(),guard_id,registry_id,state_digest};
            Ok((action(&state.rows[i].package,stamp)?,false))
        },||Ok(()))
    }
    fn user_mode_with<T>(&self,expected:&Exact,action:impl FnOnce(&DisabledPackage,bool)->Result<T>)->Result<T>{
        self.transaction(false,||Err(unavailable()),|state|{
            let row=&state.rows[state.locate(expected)?];
            Ok((action(&row.package,row.user_mode_enabled)?,false))
        })
    }
    fn user_mode_set(&self,expected:&Exact,enabled:bool,bundle:&str,developer:bool)->Result<Exact>{
        self.transaction(false,||Err(unavailable()),|state|{
            let index=state.locate(expected)?;
            let row=&mut state.rows[index];
            if enabled{
                if (row.package.user_mode_requires_developer()?&&!developer)||row.package.user_mode_role()?=="unsupported-mixed"{return Err(unavailable());}
                row.package.verified_user_mode_current(bundle)?;
            }
            let changed=row.user_mode_enabled!=enabled;
            if changed{row.user_mode_enabled=enabled;state.epoch=nonce();}
            let exact=state.summaries()?.get(index).cloned().ok_or_else(unavailable)?;
            Ok((exact,changed))
        })
    }
    pub(crate) fn contains(&self,id:&str)->Result<bool>{Ok(self.list()?.iter().any(|r|r.identity.id==id))}
    pub(crate) fn list(&self)->Result<Vec<Exact>>{self.transaction(false,||Ok(vec![]),|s|Ok((s.summaries()?,false)))}
    pub(crate) fn install(&self,p:DisabledPackage,expected:Option<&Exact>)->Result<Vec<Exact>>{
        self.install_with(p,expected,||Ok(()))
    }
    fn install_with(&self,p:DisabledPackage,expected:Option<&Exact>,after_guard:impl FnOnce()->Result<()>)->Result<Vec<Exact>>{
        p.identity()?;
        self.transaction_with(expected.is_none(),||Err(unavailable()),move|s|{
            let identity=p.identity()?;
            if let Some(previous)=expected{
                let i=s.locate(previous)?;
                let old=&previous.identity;
                if old.id!=identity.id||old.publisher!=identity.publisher||old.origin_sha256!=identity.origin_sha256||
                    version(&identity.version)<=version(&old.version){return Err(unavailable());}
                s.rows.remove(i);
            }else if s.summaries()?.iter().any(|r|r.identity.id==identity.id)||s.rows.len()>=MAX_ROWS{return Err(unavailable());}
            s.rows.push(Row{incarnation:nonce(),package:p,user_mode_enabled:false});
            s.epoch=nonce();
            Ok((s.summaries()?,true))
        },after_guard)
    }
    pub(crate) fn revoke(&self,expected:&Exact)->Result<Vec<Exact>>{
        self.revoke_with(expected,||Ok(()))
    }
    fn revoke_with(&self,expected:&Exact,after_guard:impl FnOnce()->Result<()>)->Result<Vec<Exact>>{
        self.transaction_with(false,||Err(unavailable()),|s|{let i=s.locate(expected)?;s.rows.remove(i);s.epoch=nonce();Ok((s.summaries()?,true))},after_guard)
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
    /// Native inactive-enrollment read/commit boundary. All cooperating
    /// operations use legacy Store lock -> quarantine epoch -> registry.
    /// The closure must be bounded internal validation only, never dialog,
    /// IPC, signing, remote acquisition or process/guest work.
    pub(in crate::extensions) fn with_current_quarantine<T>(&self,expected:&Exact,action:impl FnOnce(&DisabledPackage,QuarantineStamp,&str)->Result<T>)->Result<T>{
        if self.namespace!=Namespace::Declarative||!self.directory(false)?{return Err(unavailable());}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(unavailable());}
        let legacy=self.read()?;legacy.require_dev()?;
        let id=&expected.identity.id;
        if legacy.contains_id(id)?||self.descriptor_store().read()?.contains_id(id)?||self.passive_store().read()?.contains_id(id)?{return Err(unavailable());}
        Quarantine::new(self.app_data.clone()).with_exact(expected,|p,stamp|action(p,stamp,&self.app_version))
    }
    /// User-mode only; same native durable registry and namespace lock.
    /// No renderer-supplied permission or strict protected token is accepted.
    pub(in crate::extensions) fn user_mode_with<T>(&self,expected:&Exact,action:impl FnOnce(&DisabledPackage,bool,&str)->Result<T>)->Result<T>{
        if self.namespace!=Namespace::Declarative||!self.directory(false)?{return Err(unavailable());}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(unavailable());}
        let legacy=self.read()?;
        let id=&expected.identity.id;
        if legacy.contains_id(id)?||self.descriptor_store().read()?.contains_id(id)?||self.passive_store().read()?.contains_id(id)?{return Err(unavailable());}
        Quarantine::new(self.app_data.clone()).user_mode_with(expected,|p,enabled|{
            // Local directory permission remains Developer Mode-only even
            // after a restart. Pinned remote packages use explicit native
            // user-mode approval, no local source-directory trust.
            if p.user_mode_requires_developer()?{legacy.require_dev()?;}
            action(p,enabled,&self.app_version)
        })
    }
    pub(in crate::extensions) fn user_mode_inspect(&self,expected:&Exact)->Result<QuarantineInspection>{
        if self.namespace!=Namespace::Declarative||!self.directory(false)?{return Err(unavailable());}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(unavailable());}
        let legacy=self.read()?;let id=&expected.identity.id;
        if legacy.contains_id(id)?||self.descriptor_store().read()?.contains_id(id)?||self.passive_store().read()?.contains_id(id)?{return Err(unavailable());}
        Quarantine::new(self.app_data.clone()).user_mode_with(expected,|p,_|{
            let package=p.inspect(&self.app_version)?;
            if package.identity!=expected.identity{return Err(unavailable());}
            Ok(QuarantineInspection{exact:expected.clone(),package})
        })
    }
    pub(in crate::extensions) fn user_mode_status(&self,expected:&Exact)->Result<(bool,bool,bool,&'static str)>{
        if self.namespace!=Namespace::Declarative||!self.directory(false)?{return Err(unavailable());}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(unavailable());}
        let legacy=self.read()?;
        let id=&expected.identity.id;
        if legacy.contains_id(id)?||self.descriptor_store().read()?.contains_id(id)?||self.passive_store().read()?.contains_id(id)?{return Err(unavailable());}
        Quarantine::new(self.app_data.clone()).user_mode_with(expected,|p,enabled|
            Ok((enabled,!p.user_mode_requires_developer()?||legacy.require_dev().is_ok(),
                p.verified_user_mode_current(&self.app_version).is_ok(),p.user_mode_role()?)))
    }
    pub(in crate::extensions) fn user_mode_set(&self,expected:&Exact,enabled:bool)->Result<Exact>{
        if self.namespace!=Namespace::Declarative||!self.directory(false)?{return Err(unavailable());}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(unavailable());}
        let legacy=self.read()?;
        let id=&expected.identity.id;
        if legacy.contains_id(id)?||self.descriptor_store().read()?.contains_id(id)?||self.passive_store().read()?.contains_id(id)?{return Err(unavailable());}
        Quarantine::new(self.app_data.clone()).user_mode_set(expected,enabled,&self.app_version,legacy.require_dev().is_ok())
    }
    pub(in crate::extensions) fn user_mode_install_remote(&self,p:DisabledPackage,expected:Option<&Exact>,
        permit:crate::extensions::broker::worker_activation::user_mode::UserModeRemoteInstallPermit)->Result<Vec<Exact>>{
        if self.namespace!=Namespace::Declarative{return Err(unavailable());}
        permit.recheck(&p,&self.app_version)?;
        if !self.directory(true)?{return Err(unavailable());}
        let guard=crate::store_lock::lock_store(&self.path());
        if !guard.acquired(){return Err(unavailable());}
        let legacy=self.read()?;let identity=p.identity()?;
        if legacy.contains_id(&identity.id)?||self.descriptor_store().read()?.contains_id(&identity.id)?||
            self.passive_store().read()?.contains_id(&identity.id)?{return Err(unavailable());}
        Quarantine::new(self.app_data.clone()).install(p,expected)
    }
    pub(crate) fn quarantine_inspect(&self,expected:&Exact)->Result<QuarantineInspection>{
        self.with_current_quarantine(expected,inspect_exact)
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
    fn executable_quarantine_user_mode_enable_restarts_and_replacement_retires_epoch(){
        let root=tempfile::tempdir().unwrap();let path=fs::canonicalize(root.path()).unwrap();
        let store=Store::new(path.clone(),env!("CARGO_PKG_VERSION").into(),"3.44.1".into());
        store.set_dev_mode(true).unwrap();
        let old=store.quarantine_install(candidate("1.0.0",1),None).unwrap().pop().unwrap();
        let enabled=store.user_mode_set(&old,true).unwrap();
        assert_ne!(old.epoch,enabled.epoch);assert!(!enabled.identity.enabled);
        assert!(store.user_mode_with(&old,|_,_,_|Ok(())).is_err());
        drop(store);
        let store=Store::new(path,env!("CARGO_PKG_VERSION").into(),"3.44.1".into());
        assert!(store.user_mode_with(&enabled,|_,active,_|Ok(active)).unwrap());
        let disabled=store.user_mode_set(&enabled,false).unwrap();
        assert!(!store.user_mode_with(&disabled,|_,active,_|Ok(active)).unwrap());
        assert!(store.user_mode_with(&enabled,|_,_,_|Ok(())).is_err());
        let enabled=store.user_mode_set(&disabled,true).unwrap();
        let replacement=store.quarantine_install(candidate("1.0.1",1),Some(&enabled)).unwrap().pop().unwrap();
        assert!(!store.user_mode_with(&replacement,|_,active,_|Ok(active)).unwrap());
        assert!(store.user_mode_with(&enabled,|_,_,_|Ok(())).is_err());
    }
    #[test]
    fn executable_quarantine_inspection_uses_current_immutable_material_and_never_grants_authority(){
        let root=tempfile::tempdir().unwrap();let path=fs::canonicalize(root.path()).unwrap();
        let store=Store::new(path.clone(),env!("CARGO_PKG_VERSION").into(),"3.44.1".into());
        store.set_dev_mode(true).unwrap();
        let original=store.quarantine_install(candidate("1.0.0",1),None).unwrap().pop().unwrap();
        let registry=path.join(DIRECTORY).join("registry.json");let before=fs::read(&registry).unwrap();
        let observed=store.quarantine_inspect(&original).unwrap();
        assert_eq!(observed.exact,original);assert_eq!(observed.package.identity,original.identity);
        let json=serde_json::to_value(observed).unwrap();let p=&json["package"];
        assert_eq!(p["sourceKind"],"npm");assert_eq!(p["schemaVersion"],2);
        assert_eq!(p["runtimeKind"],"wasm-component");assert_eq!(p["abi"],"1.0.0");
        assert_eq!(p["componentBytes"],8);assert_eq!(p["componentValidation"],"header-only");
        assert_eq!(p["materialVerified"],true);assert_eq!(p["publisherVerified"],false);assert_eq!(p["executionEnabled"],false);
        assert_eq!(p["appVersionMatches"],true);assert_eq!(p["declaredImports"],serde_json::json!([]));
        assert_eq!(p["declaredExports"],serde_json::json!(["abi-version","run"]));
        assert_eq!(p["declaredPermissions"],serde_json::json!([]));assert_eq!(p["declaredActivationEvents"],serde_json::json!([]));
        let component_hash=ring::digest::digest(&ring::digest::SHA256,&[0,b'a',b's',b'm',0x0d,0,1,0]).as_ref().iter().map(|b|format!("{b:02x}")).collect::<String>();
        assert_eq!(p["componentSha256"],component_hash);
        let rendered=serde_json::to_string(&json).unwrap();
        for forbidden in ["manifestB64","componentB64","sourceLockB64","sourceLocator","resolvedMaterial","registryId","stateDigest","guardId"]{assert!(!rendered.contains(forbidden));}
        assert_eq!(fs::read(&registry).unwrap(),before);
        assert_eq!(store.quarantine_list().unwrap(),vec![original.clone()]);
        let foreign=Store::new(path.clone(),env!("CARGO_PKG_VERSION").into(),"3.45.0".into());
        assert_eq!(serde_json::to_value(foreign.quarantine_inspect(&original).unwrap()).unwrap()["package"]["appVersionMatches"],false);
        let next=store.quarantine_install(candidate("2.0.0",1),Some(&original)).unwrap().pop().unwrap();
        assert!(store.quarantine_inspect(&original).is_err());assert!(store.quarantine_inspect(&next).is_ok());
        store.quarantine_revoke(&next).unwrap();
        let reinstalled=store.quarantine_install(candidate("1.0.0",1),None).unwrap().pop().unwrap();
        assert_eq!(reinstalled.identity,original.identity);
        assert_ne!(reinstalled.incarnation,original.incarnation);assert_ne!(reinstalled.epoch,original.epoch);
        assert!(store.quarantine_inspect(&original).is_err());assert!(store.quarantine_inspect(&reinstalled).is_ok());
        store.set_dev_mode(false).unwrap();assert!(store.quarantine_inspect(&reinstalled).is_err());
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
    fn interrupted()->Result<()>{Err(invalid("fixture interrupted after durable guard"))}
    fn stage_path(root:&Path)->PathBuf{
        let d=root.join(DIRECTORY);
        let mut file=File::open(d.join("epoch-v1")).unwrap();
        let(token,digest)=read_epoch(&mut file).unwrap();
        assert_ne!(digest,[0;32]);d.join(stage_name(token))
    }
    #[test]
    fn executable_quarantine_forward_initial_interruption_reopens_disabled_once(){
        let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();
        let q=Quarantine::new(root.clone());
        assert!(!root.join(DIRECTORY).exists());
        #[cfg(unix)] let namespace_identity=std::cell::Cell::new(None);
        let err=q.install_with(candidate("1.0.0",1),None,||{
            #[cfg(unix)] {
                // Fault follows durable parent-entry sync, child stage sync
                // and acknowledged guard. Retain the observed directory
                // identities and require the reopened namespace to be the
                // same one; no new directory/epoch may be created on retry.
                use std::os::unix::fs::MetadataExt;
                let parent=HeldDirectory::open_root(&root).unwrap();
                let child=parent.child(false).unwrap().unwrap();
                let p=parent.file.metadata().unwrap();let c=child.file.metadata().unwrap();
                namespace_identity.set(Some((p.dev(),p.ino(),c.dev(),c.ino())));
            }
            // Actual competing open sees the held OS epoch lock; it may
            // neither list the incomplete install nor recover it yet.
            std::thread::scope(|s|assert!(s.spawn(||Quarantine::new(root.clone()).list().is_err()).join().unwrap()));
            interrupted()
        }).unwrap_err();
        assert!(err.contains("fixture interrupted"));
        let registry=root.join(DIRECTORY).join("registry.json");let stage=stage_path(&root);
        assert!(!registry.exists()&&stage.exists());
        let committed=fs::read(&stage).unwrap();
        let guard=fs::read(root.join(DIRECTORY).join("epoch-v1")).unwrap();
        let reopened=Quarantine::new(root.clone());
        let row=reopened.list().unwrap().pop().unwrap();
        assert!(!row.identity.enabled);assert!(!reopened.enable(&row).unwrap().enabled);
        assert_eq!(fs::read(&registry).unwrap(),committed);assert!(!stage.exists());
        assert_eq!(fs::read(root.join(DIRECTORY).join("epoch-v1")).unwrap(),guard);
        #[cfg(unix)] {
            use std::os::unix::fs::MetadataExt;
            let parent=HeldDirectory::open_root(&root).unwrap();
            let child=parent.child(false).unwrap().unwrap();
            let p=parent.file.metadata().unwrap();let c=child.file.metadata().unwrap();
            assert_eq!(namespace_identity.get(),Some((p.dev(),p.ino(),c.dev(),c.ino())));
        }
        assert_eq!(reopened.list().unwrap(),vec![row]);assert!(reopened.install(candidate("1.0.0",1),None).is_err());
    }
    #[test]
    fn executable_quarantine_forward_upgrade_and_revoke_never_restore_old_grant(){
        let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();
        let q=Quarantine::new(root.clone());let registry=root.join(DIRECTORY).join("registry.json");
        let old=q.install(candidate("1.0.0",1),None).unwrap().pop().unwrap();let old_raw=fs::read(&registry).unwrap();
        assert!(q.install_with(candidate("2.0.0",1),Some(&old),interrupted).unwrap_err().contains("fixture interrupted"));
        assert_eq!(fs::read(&registry).unwrap(),old_raw);let stage=stage_path(&root);
        let next_raw=fs::read(&stage).unwrap();
        // A delayed exact-old action may complete the previous committed
        // forward replacement, but it cannot revoke its successor.
        let reopened=Quarantine::new(root.clone());assert!(reopened.revoke(&old).is_err());
        let next=reopened.list().unwrap().pop().unwrap();assert_eq!(next.identity.version,"2.0.0");
        assert_ne!(old.epoch,next.epoch);assert_ne!(old.incarnation,next.incarnation);assert!(!next.identity.enabled);
        assert_eq!(fs::read(&registry).unwrap(),next_raw);assert!(!stage.exists());
        assert!(reopened.revoke_with(&next,interrupted).unwrap_err().contains("fixture interrupted"));
        let stage=stage_path(&root);assert_eq!(fs::read(&registry).unwrap(),next_raw);
        assert!(Quarantine::new(root.clone()).enable(&next).is_err());
        assert!(q.list().unwrap().is_empty());assert!(!stage.exists());
        // Restoring old bytes after recovery does not recreate the stage.
        fs::write(&registry,old_raw).unwrap();assert!(q.list().is_err());
    }
    #[test]
    fn executable_quarantine_forward_missing_foreign_corrupt_or_wrong_epoch_stage_denied(){
        for mode in 0..5{
            let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();let q=Quarantine::new(root.clone());
            let old=q.install(candidate("1.0.0",1),None).unwrap().pop().unwrap();let path=root.join(DIRECTORY).join("registry.json");let original=fs::read(&path).unwrap();
            assert!(q.install_with(candidate("2.0.0",1),Some(&old),interrupted).is_err());
            let stage=stage_path(&root);let guard=root.join(DIRECTORY).join("epoch-v1");let committed_guard=fs::read(&guard).unwrap();
            match mode{
                0=>fs::remove_file(&stage).unwrap(),
                1=>fs::rename(&stage,stage.with_file_name(format!("staging-{}",nonce()))).unwrap(),
                2=>fs::write(&stage,b"{broken").unwrap(),
                3=>{let mut foreign:State=serde_json::from_slice(&fs::read(&stage).unwrap()).unwrap();foreign.rows[0].package=candidate("3.0.0",1);fs::write(&stage,serde_json::to_vec(&foreign).unwrap()).unwrap();},
                4=>{let mut foreign:State=serde_json::from_slice(&fs::read(&stage).unwrap()).unwrap();foreign.epoch=nonce();fs::write(&stage,serde_json::to_vec(&foreign).unwrap()).unwrap();},
                _=>unreachable!()
            }
            assert!(Quarantine::new(root.clone()).list().is_err());
            assert_eq!(fs::read(&path).unwrap(),original);assert_eq!(fs::read(&guard).unwrap(),committed_guard);
        }
    }
    #[test]
    fn executable_quarantine_forward_hardlink_denied(){
        let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();let q=Quarantine::new(root.clone());
        assert!(q.install_with(candidate("1.0.0",1),None,interrupted).is_err());
        let stage=stage_path(&root);let alias=stage.with_file_name("foreign");let exact=fs::read(&stage).unwrap();
        fs::hard_link(&stage,&alias).unwrap();
        assert!(q.list().is_err());assert!(!root.join(DIRECTORY).join("registry.json").exists());
        assert_eq!(fs::read(&alias).unwrap(),exact);
    }
    #[cfg(unix)]
    #[test]
    fn executable_quarantine_forward_link_or_nonprivate_stage_denied(){
        use std::os::unix::fs::{symlink,PermissionsExt};
        for mode in 0..3{
            let tmp=tempfile::tempdir().unwrap();let root=fs::canonicalize(tmp.path()).unwrap();let q=Quarantine::new(root.clone());
            assert!(q.install_with(candidate("1.0.0",1),None,interrupted).is_err());
            let stage=stage_path(&root);let exact=fs::read(&stage).unwrap();let alias=stage.with_file_name("foreign");
            match mode{
                0=>{fs::rename(&stage,&alias).unwrap();symlink(&alias,&stage).unwrap();},
                1=>{fs::hard_link(&stage,&alias).unwrap();},
                2=>fs::set_permissions(&stage,fs::Permissions::from_mode(0o644)).unwrap(),
                _=>unreachable!()
            }
            assert!(q.list().is_err());assert!(!root.join(DIRECTORY).join("registry.json").exists());
            assert_eq!(fs::read(&stage).unwrap(),exact);
        }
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
