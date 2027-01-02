//! App-local background media. Explicit native picker, exact owned storage and
//! opaque record IDs. No asset protocol scope, network, renderer file path,
//! plugin/Agent access, external process or metadata transfer.
mod format;
pub(crate) mod power;
use super::git_identity::ExactDirectory;
use crate::extensions::package;
use base64::Engine;
use serde::{Deserialize,Serialize};
use std::{fs::{self,File},io::{Read,Write,Seek,SeekFrom},path::{Path,PathBuf},sync::atomic::{AtomicBool,Ordering},time::{Duration,SystemTime}};
use tauri::{Manager,WebviewWindow};
use tauri_plugin_dialog::DialogExt;
use uuid::Uuid;

type Result<T>=std::result::Result<T,&'static str>;
const DIRECTORY:&str="background-media-v1";
const MAGIC:&[u8;8]=b"GEBGM001";
const MAX_HEADER:usize=1024;
const MAX_TOTAL:u64=96*1024*1024;
const MAX_ITEMS:usize=12;
const MAX_DIRECTORY_ENTRIES:usize=64;
const PICK_TIMEOUT:Duration=Duration::from_secs(120);
static PICKER:AtomicBool=AtomicBool::new(false);
static IO:AtomicBool=AtomicBool::new(false);

#[derive(Debug,Clone,Serialize,Deserialize,PartialEq,Eq)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub(crate) struct BackgroundMedia{
    id:String,
    kind:String,
    mime:String,
    bytes:u64,
    width:u32,
    height:u32,
    digest:String,
    #[serde(skip_serializing_if="Option::is_none")]
    duration_ms:Option<u64>,
}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
pub(crate) struct MediaBytes{
    id:String,mime:String,digest:String,base64:String,
}
struct Exclusive(&'static AtomicBool);
impl Exclusive{
    fn take(flag:&'static AtomicBool)->Result<Self>{
        flag.compare_exchange(false,true,Ordering::AcqRel,Ordering::Acquire).map_err(|_|"background media operation busy")?;
        Ok(Self(flag))
    }
}
impl Drop for Exclusive{fn drop(&mut self){self.0.store(false,Ordering::Release)}}
fn exact_id(raw:&str)->Result<Uuid>{
    if raw.len()!=36{return Err("invalid background media identifier")}
    let id=Uuid::parse_str(raw).map_err(|_|"invalid background media identifier")?;
    if id.is_nil()||id.to_string()!=raw{return Err("invalid background media identifier")}
    Ok(id)
}
fn name(id:Uuid)->String{format!("{id}.bgm")}
fn hash(bytes:&[u8])->String{
    ring::digest::digest(&ring::digest::SHA256,bytes).as_ref().iter().map(|b|format!("{b:02x}")).collect()
}
fn digest_valid(s:&str)->bool{s.len()==64&&s.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))}
fn format_extension(mime:&str)->Option<&'static str>{
    match mime{"image/png"=>Some("png"),"image/jpeg"=>Some("jpg"),"image/webp"=>Some("webp"),
        "video/mp4"=>Some("mp4"),"video/webm"=>Some("webm"),_=>None}
}
fn meta_valid(meta:&BackgroundMedia,id:Uuid)->bool{
    meta.id==id.to_string()&&digest_valid(&meta.digest)&&meta.bytes>0&&
        match meta.kind.as_str(){
            "image"=>matches!(meta.mime.as_str(),"image/png"|"image/jpeg"|"image/webp")&&meta.duration_ms.is_none()&&
                meta.bytes<=format::MAX_IMAGE_BYTES as u64&&crate::image_sniff::dimensions_within_caps(meta.width,meta.height),
            "video"=>matches!(meta.mime.as_str(),"video/mp4"|"video/webm")&&meta.bytes<=format::MAX_VIDEO_BYTES as u64&&
                meta.width>0&&meta.height>0&&meta.width<=3840&&meta.height<=3840&&u64::from(meta.width)*u64::from(meta.height)<=3840*2160&&
                meta.duration_ms.is_some_and(|d|d>0&&d<=120_000),
            _=>false,
        }
}
fn make_meta(id:Uuid,media:format::Format,data:&[u8])->BackgroundMedia{
    BackgroundMedia{id:id.to_string(),kind:if media.duration_ms.is_some(){"video"}else{"image"}.into(),
        mime:media.mime.into(),bytes:data.len() as u64,width:media.width,height:media.height,digest:hash(data),duration_ms:media.duration_ms}
}
#[derive(PartialEq,Eq)]
struct Stamp{
    length:u64,modified:SystemTime,
    #[cfg(unix)] device:u64,
    #[cfg(unix)] inode:u64,
    #[cfg(unix)] changed:(i64,i64),
    #[cfg(windows)] volume:u64,
    #[cfg(windows)] identity:[u8;16],
}
fn stamp(file:&File)->Result<Stamp>{
    let m=file.metadata().map_err(|_|"background media file unavailable")?;
    if !package::plain_file(&m){return Err("unsafe background media file")}
    #[cfg(unix)]{
        use std::os::unix::fs::MetadataExt;
        if m.ino()==0{return Err("background media identity unavailable")}
        Ok(Stamp{length:m.len(),modified:m.modified().map_err(|_|"background media timestamp unavailable")?,
            device:m.dev(),inode:m.ino(),changed:(m.ctime(),m.ctime_nsec())})
    }
    #[cfg(windows)]{
        use std::{mem::{MaybeUninit,size_of},os::windows::io::AsRawHandle};
        use windows_sys::Win32::Storage::FileSystem::{BY_HANDLE_FILE_INFORMATION,FILE_ID_INFO,FileIdInfo,GetFileInformationByHandle,GetFileInformationByHandleEx};
        let mut info=MaybeUninit::<FILE_ID_INFO>::uninit();
        let mut links=MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::uninit();
        // SAFETY: live regular file handle and exact writable buffer.
        if unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileIdInfo,info.as_mut_ptr().cast(),size_of::<FILE_ID_INFO>() as u32)}==0||
            unsafe{GetFileInformationByHandle(file.as_raw_handle(),links.as_mut_ptr())}==0{
            return Err("background media identity unavailable")
        }
        let info=unsafe{info.assume_init()};
        if unsafe{links.assume_init()}.nNumberOfLinks!=1||info.VolumeSerialNumber==0||info.FileId.Identifier==[0;16]{return Err("background media identity unavailable")}
        Ok(Stamp{length:m.len(),modified:m.modified().map_err(|_|"background media timestamp unavailable")?,
            volume:info.VolumeSerialNumber,identity:info.FileId.Identifier})
    }
}
fn open_file(parent:&ExactDirectory,leaf:&std::ffi::OsStr)->Result<File>{
    if Path::new(leaf).components().count()!=1||
        !matches!(Path::new(leaf).components().next(),Some(std::path::Component::Normal(_))){
        return Err("invalid background media file")
    }
    parent.verify().map_err(|_|"background media directory changed")?;
    #[cfg(unix)] let file={
        use std::{ffi::CString,os::{fd::{AsRawFd,FromRawFd},unix::ffi::OsStrExt}};
        let name=CString::new(leaf.as_bytes()).map_err(|_|"invalid background media file")?;
        // SAFETY: fixed single name, live held directory, no-follow and
        // nonblocking prevent redirect or substituted FIFO before metadata.
        let fd=unsafe{libc::openat(parent.held_file().as_raw_fd(),name.as_ptr(),
            libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC)};
        if fd<0{return Err("background media file unavailable")}
        unsafe{File::from_raw_fd(fd)}
    };
    #[cfg(windows)] let file={
        use std::os::windows::fs::OpenOptionsExt;
        let path=parent.path().join(leaf);
        let file=fs::OpenOptions::new().read(true).share_mode(0x1).custom_flags(0x00200000)
            .open(&path).map_err(|_|"background media file unavailable")?;
        super::git_identity::check_handle_path(&file,&path).map_err(|_|"background media file changed")?;
        file
    };
    let _=stamp(&file)?;
    parent.verify().map_err(|_|"background media directory changed")?;
    Ok(file)
}
// Native picker must select a verifiably local filesystem. On Windows
// ExactDirectory already rejects remote/mapped/unknown drives. On Unix
// refuse unknown/network-backed filesystem types rather than probing them.
fn local_volume(dir:&ExactDirectory)->Result<()>{
    #[cfg(target_os="macos")]{
        use std::{mem::MaybeUninit,os::fd::AsRawFd};
        let mut stat=MaybeUninit::<libc::statfs>::uninit();
        // SAFETY: held directory fd and initialized output on success.
        if unsafe{libc::fstatfs(dir.held_file().as_raw_fd(),stat.as_mut_ptr())}!=0{return Err("media filesystem unavailable")}
        if unsafe{stat.assume_init()}.f_flags & libc::MNT_LOCAL as u32==0{return Err("media filesystem is not local")}
    }
    #[cfg(target_os="linux")]{
        use std::{mem::MaybeUninit,os::fd::AsRawFd};
        let mut stat=MaybeUninit::<libc::statfs>::uninit();
        // SAFETY: held directory fd and initialized output on success.
        if unsafe{libc::fstatfs(dir.held_file().as_raw_fd(),stat.as_mut_ptr())}!=0{return Err("media filesystem unavailable")}
        let kind=unsafe{stat.assume_init()}.f_type as u64;
        if !matches!(kind,0xef53|0x58465342|0x9123683e|0x01021994|0x794c7630|0xf2f52010|0x2fc12fc1|0x2011bab0|0x4d44|0x5346544e){
            return Err("media filesystem is not a supported local volume")
        }
    }
    #[cfg(windows)]dir.verify().map_err(|_|"media filesystem unavailable")?;
    #[cfg(not(any(target_os="macos",target_os="linux",windows)))]{let _=dir;return Err("media filesystem unavailable")}
    Ok(())
}
fn selected_media(path:&Path)->Result<(format::Format,Vec<u8>)>{
    let ext=path.extension().and_then(|s|s.to_str()).map(str::to_ascii_lowercase)
        .ok_or("unsupported background media format")?;
    let cap=match ext.as_str(){
        "png"|"jpg"|"jpeg"|"webp"=>format::MAX_IMAGE_BYTES,
        "mp4"|"m4v"|"webm"=>format::MAX_VIDEO_BYTES,
        _=>return Err("unsupported background media format"),
    };
    let parent=ExactDirectory::capture(path.parent().ok_or("selected media directory unavailable")?)
        .map_err(|_|"selected media directory is redirected or unavailable")?;
    local_volume(&parent)?;
    let leaf=path.file_name().ok_or("selected media unavailable")?;
    let mut file=open_file(&parent,leaf)?;
    let before=stamp(&file)?;
    if before.length==0||before.length>cap as u64{return Err("background media exceeds size limit")}
    let mut bytes=Vec::with_capacity(before.length as usize);
    (&mut file).take(cap as u64+1).read_to_end(&mut bytes).map_err(|_|"background media unreadable")?;
    if bytes.len() as u64!=before.length||stamp(&file)?!=before{return Err("background media changed while reading")}
    let named=open_file(&parent,leaf)?;if stamp(&named)?!=before{return Err("background media selection changed")}
    let validated=format::validate(&ext,&bytes).ok_or("unsupported, malformed, animated or oversized background media")?;
    Ok((validated,bytes))
}
struct Store{root:ExactDirectory}
impl Store{
    fn open(app_data:&Path,create:bool)->Result<Option<Self>>{
        match fs::symlink_metadata(app_data){
            Err(e) if e.kind()==std::io::ErrorKind::NotFound&&!create=>return Ok(None),
            Ok(_)=>{},
            Err(_)=>return Err("background media storage unavailable"),
        }
        let parent=ExactDirectory::capture(app_data).map_err(|_|"background media storage redirected")?;
        local_volume(&parent)?;
        let path=parent.path().join(DIRECTORY);
        if create{
            let mut builder=fs::DirBuilder::new();
            #[cfg(unix)]{use std::os::unix::fs::DirBuilderExt;builder.mode(0o700);}
            match builder.create(&path){Ok(())=>{},Err(e) if e.kind()==std::io::ErrorKind::AlreadyExists=>{},
                Err(_)=>return Err("background media storage unavailable")}
        }
        match fs::symlink_metadata(&path){
            Err(e) if e.kind()==std::io::ErrorKind::NotFound&&!create=>return Ok(None),
            Ok(m) if package::plain_dir(&m)=>{
                #[cfg(unix)]{use std::os::unix::fs::MetadataExt;
                    // SAFETY: OS process user identity only.
                    if m.uid()!=unsafe{libc::geteuid()}||m.mode()&0o077!=0{return Err("background media storage is not user-private")}
                }
            }
            _=>return Err("background media storage redirected"),
        }
        let root=ExactDirectory::capture(&path).map_err(|_|"background media storage redirected")?;
        local_volume(&root)?;
        parent.verify().map_err(|_|"background media storage changed")?;
        Ok(Some(Self{root}))
    }
    fn lock(&self)->Result<crate::store_lock::StoreLock>{
        self.root.verify().map_err(|_|"background media storage changed")?;
        let lock=crate::store_lock::lock_store(&self.root.path().join("catalog"));
        if !lock.acquired(){return Err("background media storage busy")}
        self.root.verify().map_err(|_|"background media storage changed")?;
        Ok(lock)
    }
    fn record(&self,id:Uuid)->Result<(File,Stamp,BackgroundMedia)>{
        let file=open_file(&self.root,std::ffi::OsStr::new(&name(id)))?;
        let initial=stamp(&file)?;let mut f=file;
        let mut magic=[0u8;8];f.read_exact(&mut magic).map_err(|_|"invalid background media record")?;
        let mut size=[0u8;4];f.read_exact(&mut size).map_err(|_|"invalid background media record")?;
        let size=u32::from_be_bytes(size) as usize;
        if &magic!=MAGIC||size==0||size>MAX_HEADER{return Err("invalid background media record")}
        let mut json=vec![0;size];f.read_exact(&mut json).map_err(|_|"invalid background media record")?;
        let meta:BackgroundMedia=serde_json::from_slice(&json).map_err(|_|"invalid background media record")?;
        if !meta_valid(&meta,id)||initial.length!=12+size as u64+meta.bytes||stamp(&f)?!=initial{
            return Err("invalid background media record")
        }
        Ok((f,initial,meta))
    }
    fn catalog_locked(&self)->Result<Vec<BackgroundMedia>>{
        self.root.verify().map_err(|_|"background media storage changed")?;
        let mut items=Vec::new();let mut total=0u64;
        for (i,entry) in fs::read_dir(self.root.path()).map_err(|_|"background media catalog unavailable")?.enumerate(){
            if i>=MAX_DIRECTORY_ENTRIES{return Err("background media catalog exceeds limit")}
            let entry=entry.map_err(|_|"background media catalog unavailable")?;
            let name=entry.file_name();let text=name.to_str().ok_or("invalid background media catalog entry")?;
            let Some(raw)=text.strip_suffix(".bgm")else{
                // Ignore only cooperating writer lock/staging names. Failed
                // imports use a temporary file with automatic cleanup.
                if text=="catalog.lock"||text.starts_with(".stage-"){continue}
                return Err("unexpected background media catalog entry")
            };
            let id=exact_id(raw)?;
            let (_,_,meta)=self.record(id)?;
            total=total.checked_add(meta.bytes).ok_or("background media quota exceeded")?;
            items.push(meta);
            if items.len()>MAX_ITEMS||total>MAX_TOTAL{return Err("background media quota exceeded")}
        }
        self.root.verify().map_err(|_|"background media storage changed")?;
        items.sort_by(|a,b|a.id.cmp(&b.id));Ok(items)
    }
    fn list(&self)->Result<Vec<BackgroundMedia>>{let _lock=self.lock()?;self.catalog_locked()}
    fn insert(&self,media:format::Format,data:&[u8],live:impl Fn()->bool)->Result<BackgroundMedia>{
        if !live(){return Err("background media selection closed")}
        let id=Uuid::new_v4();let meta=make_meta(id,media,data);
        let header=serde_json::to_vec(&meta).map_err(|_|"background media encoding failed")?;
        if header.len()>MAX_HEADER||!meta_valid(&meta,id){return Err("invalid background media record")}
        {
            let _lock=self.lock()?;let catalog=self.catalog_locked()?;
            if catalog.len()>=MAX_ITEMS||catalog.iter().map(|m|m.bytes).sum::<u64>().checked_add(meta.bytes).is_none_or(|v|v>MAX_TOTAL){
                return Err("background media quota exceeded")
            }
        }
        // Stage the bounded file before locking; do not hold the short-lived
        // cross-process store lock across a potentially slow media write.
        self.root.verify().map_err(|_|"background media storage changed")?;
        let mut staged=tempfile::Builder::new().prefix(".stage-").tempfile_in(self.root.path())
            .map_err(|_|"background media staging unavailable")?;
        staged.write_all(MAGIC).and_then(|_|staged.write_all(&(header.len() as u32).to_be_bytes()))
            .and_then(|_|staged.write_all(&header)).and_then(|_|staged.write_all(data))
            .and_then(|_|staged.as_file().sync_all()).map_err(|_|"background media write failed")?;
        // Verify actual persisted stage bytes before the commit lock. No
        // second full media allocation and no long lock over this readback.
        let file=staged.as_file_mut();
        file.seek(SeekFrom::Start(12+header.len() as u64)).map_err(|_|"background media readback failed")?;
        let mut check=ring::digest::Context::new(&ring::digest::SHA256);
        let mut bytes=0u64;let mut block=[0u8;32*1024];
        loop{
            let n=file.read(&mut block).map_err(|_|"background media readback failed")?;
            if n==0{break}
            bytes=bytes.checked_add(n as u64).ok_or("background media readback failed")?;
            if bytes>meta.bytes{return Err("background media readback changed")}
            check.update(&block[..n]);
        }
        let digest=check.finish().as_ref().iter().map(|b|format!("{b:02x}")).collect::<String>();
        if bytes!=meta.bytes||digest!=meta.digest{return Err("background media readback changed")}
        let _lock=self.lock()?;
        let catalog=self.catalog_locked()?;
        if catalog.len()>=MAX_ITEMS||catalog.iter().map(|m|m.bytes).sum::<u64>().checked_add(meta.bytes).is_none_or(|v|v>MAX_TOTAL){
            return Err("background media quota exceeded")
        }
        if !live(){return Err("background media selection closed")}
        self.root.verify().map_err(|_|"background media storage changed")?;
        staged.persist_noclobber(self.root.path().join(name(id))).map_err(|_|"background media commit failed")?;
        #[cfg(unix)]{let _=File::open(self.root.path()).and_then(|d|d.sync_all());}
        let (_,_,actual)=self.record(id)?;
        if actual!=meta{return Err("background media commit could not be verified")}
        Ok(meta)
    }
    fn read(&self,id:Uuid)->Result<MediaBytes>{
        let (mut file,before,meta)={let _lock=self.lock()?;self.record(id)?};
        let len=usize::try_from(meta.bytes).map_err(|_|"invalid background media size")?;
        let mut data=Vec::with_capacity(len);
        (&mut file).take(meta.bytes+1).read_to_end(&mut data).map_err(|_|"background media unreadable")?;
        if data.len()!=len||stamp(&file)?!=before||hash(&data)!=meta.digest{return Err("background media changed")}
        let media=format::validate(format_extension(&meta.mime).ok_or("invalid background media format")?,&data)
            .ok_or("background media is no longer valid")?;
        if make_meta(id,media,&data)!=meta{return Err("background media metadata changed")}
        let _lock=self.lock()?;
        let (_,fresh,actual)=self.record(id)?;
        if fresh!=before||actual!=meta{return Err("background media changed or deleted")}
        drop(_lock);
        Ok(MediaBytes{id:meta.id,mime:meta.mime,digest:meta.digest,base64:base64::engine::general_purpose::STANDARD.encode(data)})
    }
    fn delete(&self,id:Uuid)->Result<bool>{
        let _lock=self.lock()?;
        let path=self.root.path().join(name(id));
        match fs::symlink_metadata(&path){Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(false),
            Ok(_) =>{},Err(_)=>return Err("background media record unavailable")}
        let (file,before,_)=self.record(id)?;
        let (named,actual,_)=self.record(id)?;
        if actual!=before{return Err("background media changed")}
        self.root.verify().map_err(|_|"background media storage changed")?;
        #[cfg(unix)]{
            use std::{ffi::CString,os::fd::AsRawFd};
            let leaf=CString::new(name(id)).map_err(|_|"invalid background media identifier")?;
            // SAFETY: a single fixed UUID name relative to the verified owned
            // directory. No renderer path and no recursive directory deletion.
            if unsafe{libc::unlinkat(self.root.held_file().as_raw_fd(),leaf.as_ptr(),0)}!=0{return Err("background media delete failed")}
            let _=File::open(self.root.path()).and_then(|d|d.sync_all());
        }
        #[cfg(windows)]{
            // Our cooperating lock excludes replacement. Windows retained
            // directory handles prevent parent deletion/redirection; release
            // the named read handles before removing the exact UUID file.
            drop(file);drop(named);
            fs::remove_file(&path).map_err(|_|"background media delete failed")?;
        }
        #[cfg(unix)]{drop(file);drop(named);}
        Ok(true)
    }
}
fn owner(window:&WebviewWindow,interactive:bool)->bool{
    if window.label()!="main"||window.app_handle().config().identifier!=crate::app_identity::APP_IDENTIFIER||
        (interactive&&(!window.is_visible().unwrap_or(false)||!window.is_focused().unwrap_or(false))){return false}
    let Ok(url)=window.url()else{return false};
    if !url.username().is_empty()||url.password().is_some(){return false}
    if cfg!(windows){
        let https=window.app_handle().config().app.windows.iter().find(|w|w.label=="main").is_some_and(|w|w.use_https_scheme);
        url.scheme()==(if https{"https"}else{"http"})&&url.host_str()==Some("tauri.localhost")&&url.port_or_known_default()==Some(if https{443}else{80})
    }else{url.scheme()=="tauri"&&url.host_str()==Some("localhost")&&url.port().is_none()}
}
fn data(window:&WebviewWindow,interactive:bool)->Result<PathBuf>{
    if !owner(window,interactive){return Err("background media requires the actual local main window")}
    window.app_handle().path().app_data_dir().map_err(|_|"background media storage unavailable")
}
#[tauri::command]
pub(crate) async fn background_media_import(window:WebviewWindow)->std::result::Result<Option<BackgroundMedia>,String>{
    let root=data(&window,true)?;
    let physical=Exclusive::take(&PICKER)?;
    let(tx,rx)=tokio::sync::oneshot::channel();
    let picker=window.dialog().file().set_title("Choose a local background photo or video")
        .add_filter("Background media",&["png","jpg","jpeg","webp","mp4","m4v","webm"]);
    #[cfg(any(windows,target_os="macos"))]let picker=picker.set_parent(&window);
    picker.pick_file(move|picked|{let _hold=physical;let _=tx.send(picked);});
    let Some(picked)=tokio::time::timeout(PICK_TIMEOUT,rx).await.map_err(|_|"background media selection expired")?
        .map_err(|_|"background media selection closed")?else{return Ok(None)};
    if !owner(&window,false){return Err("background media selection closed".into())}
    let chosen=picked.into_path().map_err(|_|"background media selection unavailable")?;
    let slot=Exclusive::take(&IO)?;
    let result=tauri::async_runtime::spawn_blocking(move||{
        let _slot=slot;
        let(media,bytes)=selected_media(&chosen)?;
        let store=Store::open(&root,true)?.ok_or("background media storage unavailable")?;
        store.insert(media,&bytes,||owner(&window,false))
    }).await.map_err(|_|"background media import did not complete")??;
    Ok(Some(result))
}
#[tauri::command]
pub(crate) async fn background_media_list(window:WebviewWindow)->std::result::Result<Vec<BackgroundMedia>,String>{
    let root=data(&window,false)?;let slot=Exclusive::take(&IO)?;
    let result=tauri::async_runtime::spawn_blocking(move||{let _slot=slot;match Store::open(&root,false)?{Some(s)=>s.list(),None=>Ok(vec![])}}
    ).await.map_err(|_|"background media list did not complete")??;Ok(result)
}
#[tauri::command]
pub(crate) async fn background_media_read(window:WebviewWindow,id:String)->std::result::Result<MediaBytes,String>{
    let root=data(&window,false)?;let id=exact_id(&id)?;let slot=Exclusive::take(&IO)?;
    let result=tauri::async_runtime::spawn_blocking(move||{let _slot=slot;Store::open(&root,false)?.ok_or("background media unavailable")?.read(id)})
        .await.map_err(|_|"background media read did not complete")??;
    if !owner(&window,false){return Err("background media window closed".into())}Ok(result)
}
#[tauri::command]
pub(crate) async fn background_media_delete(window:WebviewWindow,id:String)->std::result::Result<bool,String>{
    let root=data(&window,true)?;let id=exact_id(&id)?;let slot=Exclusive::take(&IO)?;
    let result=tauri::async_runtime::spawn_blocking(move||{let _slot=slot;
        if !owner(&window,false){return Err("background media window closed")}
        match Store::open(&root,false)?{Some(s)=>s.delete(id),None=>Ok(false)}
    }).await.map_err(|_|"background media deletion did not complete")??;Ok(result)
}
#[cfg(test)]
mod tests{
    use super::*;
    const PNG:&str="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7X0AAAAASUVORK5CYII=";
    fn fixture()->(tempfile::TempDir,PathBuf,Vec<u8>,format::Format){
        let temp=tempfile::tempdir().unwrap();let root=fs::canonicalize(temp.path()).unwrap();
        let bytes=base64::engine::general_purpose::STANDARD.decode(PNG).unwrap();
        let media=format::validate("png",&bytes).expect("static fixture PNG");
        (temp,root,bytes,media)
    }
    #[test]
    fn exact_owned_media_import_read_list_delete_and_tamper(){
        let (_temp,root,bytes,media)=fixture();
        let store=Store::open(&root,true).unwrap().unwrap();
        let meta=store.insert(media,&bytes,||true).unwrap();
        assert_eq!(store.list().unwrap(),vec![meta.clone()]);
        let id=exact_id(&meta.id).unwrap();
        let result=store.read(id).unwrap();
        assert_eq!(result.id,meta.id);assert_eq!(result.mime,"image/png");
        assert_eq!(base64::engine::general_purpose::STANDARD.decode(result.base64).unwrap(),bytes);
        let path=store.root.path().join(name(id));let mut corrupt=fs::read(&path).unwrap();
        *corrupt.last_mut().unwrap()^=1;fs::write(&path,&corrupt).unwrap();
        assert!(store.read(id).is_err());
        assert!(store.delete(id).unwrap());assert!(!store.delete(id).unwrap());
        assert!(store.list().unwrap().is_empty());
        assert!(exact_id("../outside").is_err());
    }
    #[test]
    fn media_count_quota_and_cancelled_write(){
        let (_temp,root,bytes,media)=fixture();
        let store=Store::open(&root,true).unwrap().unwrap();
        assert!(store.insert(media,&bytes,||false).is_err());
        for _ in 0..MAX_ITEMS{store.insert(media,&bytes,||true).unwrap();}
        assert_eq!(store.list().unwrap().len(),MAX_ITEMS);
        assert!(store.insert(media,&bytes,||true).is_err());
    }
    #[cfg(unix)]
    #[test]
    fn picker_does_not_follow_final_or_parent_symlinks(){
        use std::os::unix::fs::symlink;
        let (_temp,root,bytes,_media)=fixture();
        let original=root.join("photo.png");fs::write(&original,bytes).unwrap();
        assert!(selected_media(&original).is_ok());
        let alias=root.join("alias.png");symlink(&original,&alias).unwrap();
        assert!(selected_media(&alias).is_err());
        let child=root.join("real");fs::create_dir(&child).unwrap();
        fs::copy(&original,child.join("photo.png")).unwrap();
        let redirected=root.join("redirected");symlink(&child,&redirected).unwrap();
        assert!(selected_media(&redirected.join("photo.png")).is_err());
    }
}
