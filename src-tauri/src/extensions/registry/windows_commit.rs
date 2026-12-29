//! Same-directory atomic registry replacement on Windows. Session consent
//! retains read handles to the old file identities; classic MoveFileExW
//! used by tempfile::persist may refuse to replace such an open destination.
//! FileRenameInfoEx with REPLACE_IF_EXISTS | POSIX_SEMANTICS preserves those
//! old handles and atomically names the new image. No unlink or weaker fallback.
use super::*;
use std::{ffi::c_void, io, mem::size_of, os::windows::fs::OpenOptionsExt, os::windows::io::AsRawHandle};
use windows_sys::Win32::Storage::FileSystem::{FileDispositionInfo, FileRenameInfoEx, SetFileInformationByHandle, FILE_DISPOSITION_INFO, FILE_RENAME_INFO};

const READ_WRITE_DELETE:u32=0x8000_0000|0x4000_0000|0x0001_0000;
const SHARE_READ_WRITE:u32=0x1|0x2;
const OPEN_REPARSE_POINT:u32=0x0020_0000;
const REPLACE_IF_EXISTS:u32=0x1;
const POSIX_SEMANTICS:u32=0x2;

// FILE_RENAME_INFO (Win32 winbase.h), Flags union member and a fixed
// sufficient UTF-16 array for the *only* accepted basename, registry.json.
// The actual length excludes the trailing NUL; root is a live held directory.
const BASENAME:[u16;14]=[114,101,103,105,115,116,114,121,46,106,115,111,110,0];
#[repr(C)]
struct RenameInfo {
    flags:u32,
    root:*mut c_void,
    name_bytes:u32,
    name:[u16;14],
}
// Build-time ABI checks against the exact locked windows-sys SDK binding,
// not an assumed pointer layout or another crate revision.
const _:()={
    assert!(std::mem::offset_of!(RenameInfo,flags)==std::mem::offset_of!(FILE_RENAME_INFO,Anonymous));
    assert!(std::mem::offset_of!(RenameInfo,root)==std::mem::offset_of!(FILE_RENAME_INFO,RootDirectory));
    assert!(std::mem::offset_of!(RenameInfo,name_bytes)==std::mem::offset_of!(FILE_RENAME_INFO,FileNameLength));
    assert!(std::mem::offset_of!(RenameInfo,name)==std::mem::offset_of!(FILE_RENAME_INFO,FileName));
    assert!(size_of::<FILE_DISPOSITION_INFO>()==1);
};

struct Stage { file:File, committed:bool }
impl Drop for Stage {
    fn drop(&mut self) {
        if self.committed {return;}
        // Cleanup only this exact newly created stage handle, never delete
        // by pathname. FILE_DISPOSITION_INFO contains a single BOOLEAN.
        // If the OS refuses cleanup the random inert stage may be left behind;
        // it never becomes a registry and we must not delete another file.
        let delete=FILE_DISPOSITION_INFO{DeleteFile:true};
        // SAFETY: live stage handle with DELETE access, exact one-byte
        // FILE_DISPOSITION_INFO structure and no use after handle release.
        unsafe {SetFileInformationByHandle(self.file.as_raw_handle(),FileDispositionInfo,(&delete as *const FILE_DISPOSITION_INFO).cast(),size_of::<FILE_DISPOSITION_INFO>() as u32)};
    }
}
fn exact_dir(path:&Path)->Result<PathBuf> {
    let canonical=fs::canonicalize(path).map_err(|_|invalid("Cannot resolve extension registry directory."))?;
    if !dunce::simplified(&canonical).to_string_lossy().eq_ignore_ascii_case(&dunce::simplified(path).to_string_lossy()) || !package::plain_dir(&fs::symlink_metadata(path).map_err(|_|invalid("Cannot inspect extension registry directory."))?) {
        return Err(invalid("Extension registry directory is redirected."));
    }
    Ok(canonical)
}
fn current_image(path:&Path)->Result<Option<(File,RegistryFileId)>> {
    let meta=match fs::symlink_metadata(path) {
        Ok(m)=>m,Err(e) if e.kind()==io::ErrorKind::NotFound=>return Ok(None),
        Err(_)=>return Err(invalid("Cannot inspect extension registry path.")),
    };
    if !package::plain_file(&meta) {return Err(invalid("Extension registry is redirected."));}
    // Hold a share-delete reader deliberately. The POSIX rename preserves
    // this old object rather than recycling its ID into new consent.
    let file=OpenOptions::new().read(true).custom_flags(OPEN_REPARSE_POINT).share_mode(SHARE_READ_WRITE|0x4).open(path)
        .map_err(|_|invalid("Cannot securely open extension registry target."))?;
    package::verify_registry_file(&file,path)?;
    let id=registry_file_id(&file)?;
    Ok(Some((file,id)))
}
fn same_target(path:&Path,old:&Option<(File,RegistryFileId)>)->Result<()> {
    let now=current_image(path)?;
    if old.as_ref().map(|(_,id)|id)!=now.as_ref().map(|(_,id)|id) || old.as_ref().is_some_and(|(file,id)|registry_file_id(file).as_ref()!=Ok(id)) {
        return Err(invalid("Extension registry target changed before atomic commit."));
    }
    Ok(())
}
fn rename_held(stage:&File,dir:&File,replace:bool)->io::Result<()> {
    let data=RenameInfo{flags:if replace{REPLACE_IF_EXISTS|POSIX_SEMANTICS}else{0},root:dir.as_raw_handle(),name_bytes:(BASENAME.len() as u32-1)*2,name:BASENAME};
    // SAFETY: live stage with DELETE right, live held same-directory root,
    // repr(C) Win32 FILE_RENAME_INFO flags union/length and bounded basename.
    // No caller-supplied filename, absolute path, or directory traversal.
    let ok=unsafe {SetFileInformationByHandle(stage.as_raw_handle(),FileRenameInfoEx,(&data as *const RenameInfo).cast(),size_of::<RenameInfo>() as u32)};
    if ok==0 {Err(io::Error::last_os_error())} else {Ok(())}
}

pub(super) fn commit(store:&Store,bytes:&[u8])->Result<()> {
    commit_with(store,bytes,||Ok(()),rename_held)
}
fn commit_with(store:&Store,bytes:&[u8],before:impl FnOnce()->Result<()>,rename:impl FnOnce(&File,&File,bool)->io::Result<()>)->Result<()> {
    // The original app-store mutex is held by all normal mutate callers.
    // Keep root and exact registry namespace directory handles with no
    // FILE_SHARE_DELETE through staging and commit. Never follow reparse
    // points or let an arbitrary target path enter FILE_RENAME_INFO.
    let root=exact_dir(&store.app_data)?;let root_handle=package::opened_directory(&root)?;
    let dir=exact_dir(&store.dir())?;
    if dir.parent()!=Some(root.as_path())||store.path().file_name()!=Some(std::ffi::OsStr::new(STORE_FILE)) {return Err(invalid("Invalid extension registry namespace."));}
    let directory=package::opened_directory(&dir)?;
    let path=dir.join(STORE_FILE);
    let old=current_image(&path)?;
    let stage_path=dir.join(format!(".registry-stage-{}",uuid::Uuid::new_v4()));
    // create_new, no-follow, no share-delete or external writes while held.
    // DELETE is needed by SetFileInformationByHandle, not used to remove the
    // target. The failure cleanup acts only on this exact stage handle.
    let file=OpenOptions::new().read(true).write(true).create_new(true)
        .access_mode(READ_WRITE_DELETE).share_mode(0x1).custom_flags(OPEN_REPARSE_POINT).open(&stage_path)
        .map_err(|_|invalid("Cannot stage extension registry."))?;
    let mut stage=Stage{file,committed:false};
    package::verify_registry_file(&stage.file,&stage_path)?;
    let staged_id=registry_file_id(&stage.file)?;
    stage.file.write_all(bytes).and_then(|_|stage.file.flush()).and_then(|_|stage.file.sync_all())
        .map_err(|_|invalid("Cannot write extension registry."))?;
    before()?; // private deterministic fault seam; production no-op.
    package::verify_directory(&root,&root_handle)?;package::verify_directory(&dir,&directory)?;
    package::verify_registry_file(&stage.file,&stage_path)?;
    if registry_file_id(&stage.file)?!=staged_id{return Err(invalid("Extension registry stage identity changed."));}
    same_target(&path,&old)?;
    // Cooperating writers honor the held Store lock. This identity check
    // detects intervening replacement before the syscall. The OS rename is
    // one atomic operation relative to the held directory; there is no
    // pathname-based compare-and-swap guarantee against an uncooperative
    // same-user process replacing the destination in the final interval.
    // Missing targets use no replace flag: an intervening creation fails.
    rename(&stage.file,&directory,old.is_some()).map_err(|e|invalid(&format!("Cannot commit extension registry (Windows error {}).",e.raw_os_error().unwrap_or(0))))?;
    stage.committed=true;
    // The OS reports that the atomic replacement has committed. Reobserve
    // the *new* named target and old held object before claiming verified
    // success. A postcommit error explicitly says committed, never claims
    // rollback or attempts destructive cleanup. Retire all session consent.
    let verified=(||->Result<()> {
        package::verify_directory(&root,&root_handle)?;package::verify_directory(&dir,&directory)?;
        let (mut named,named_id)=current_image(&path)?.ok_or_else(||invalid("Registry target unavailable."))?;
        if named_id!=staged_id||registry_file_id(&stage.file)?!=staged_id||old.as_ref().is_some_and(|(f,id)|registry_file_id(f).as_ref()!=Ok(id)) {return Err(invalid("Registry replacement identity unavailable."));}
        let mut actual=Vec::new();(&mut named).take(MAX_REGISTRY as u64+1).read_to_end(&mut actual).map_err(|_|invalid("Registry replacement unreadable."))?;
        if actual!=bytes{return Err(invalid("Registry replacement bytes differ."));}Ok(())
    })();
    if verified.is_err(){passive_slots::clear_profile(store);return Err(invalid("Extension registry committed, but identity verification failed. Reload required."));}
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn disposable()->(tempfile::TempDir,Store){
        let root=tempfile::tempdir().unwrap();let canonical=fs::canonicalize(root.path()).unwrap();
        let store=Store::new(canonical,"0.14.0".into(),"0.15.111-preview.9".into());store.directory(true).unwrap();(root,store)
    }
    #[test]
    fn windows_posix_commit_retains_old_held_identity_and_bytes(){
        let (_root,store)=disposable();let path=store.path();
        commit(&store,b"old").unwrap();let (mut held,id)=current_image(&path).unwrap().unwrap();
        commit(&store,b"new").unwrap();let (_,new_id)=current_image(&path).unwrap().unwrap();
        assert_ne!(id,new_id);assert_eq!(registry_file_id(&held).unwrap(),id);
        let mut old=Vec::new();held.read_to_end(&mut old).unwrap();assert_eq!(old,b"old");assert_eq!(fs::read(&path).unwrap(),b"new");
        assert_eq!(fs::read_dir(store.dir()).unwrap().count(),1);
    }
    #[test]
    fn windows_classic_registry_replace_observation(){
        // Exact old primitive (tempfile 3.27.0, classic MoveFileExW) against
        // the same open share-delete reader. This is a diagnostic, not a
        // requirement that all Windows filesystems must refuse the old API.
        let (_root,store)=disposable();let path=store.path();commit(&store,b"old").unwrap();
        let (mut held,id)=current_image(&path).unwrap().unwrap();
        let mut classic=tempfile::NamedTempFile::new_in(store.dir()).unwrap();
        classic.write_all(b"classic").unwrap();classic.flush().unwrap();classic.as_file().sync_all().unwrap();
        match classic.persist(&path) {
            Ok(file)=>{drop(file);println!("WINDOWS_CLASSIC_REGISTRY_REPLACE success=true win32=0");assert_eq!(fs::read(&path).unwrap(),b"classic");},
            Err(e)=>{let code=e.error.raw_os_error().unwrap_or(0);println!("WINDOWS_CLASSIC_REGISTRY_REPLACE success=false win32={code}");drop(e);assert_eq!(fs::read(&path).unwrap(),b"old");},
        }
        assert_eq!(registry_file_id(&held).unwrap(),id);let mut old=Vec::new();held.read_to_end(&mut old).unwrap();assert_eq!(old,b"old");
        let current=fs::read(&path).unwrap();let current_id=current_image(&path).unwrap().unwrap().1;
        assert_eq!(current_id==id,current==b"old");drop(held);assert_eq!(fs::read_dir(store.dir()).unwrap().count(),1);
    }
    #[test]
    fn windows_posix_commit_unsupported_preserves_exact_old_image(){
        let (_root,store)=disposable();let path=store.path();commit(&store,b"old").unwrap();let (held,id)=current_image(&path).unwrap().unwrap();
        let refused=commit_with(&store,b"new",||Ok(()),|_,_,_|Err(io::Error::from_raw_os_error(50))).unwrap_err();
        assert!(refused.contains("Windows error 50"));assert_eq!(fs::read(&path).unwrap(),b"old");assert_eq!(registry_file_id(&held).unwrap(),id);assert_eq!(current_image(&path).unwrap().unwrap().1,id);
        assert_eq!(fs::read_dir(store.dir()).unwrap().count(),1);
    }
    #[test]
    fn windows_posix_commit_rejects_replaced_target_before_rename(){
        let (_root,store)=disposable();let path=store.path();commit(&store,b"old").unwrap();let (held,id)=current_image(&path).unwrap().unwrap();
        let refused=commit_with(&store,b"must not install",||commit(&store,b"old"),|_,_,_|panic!("conflicting target must not be renamed")).unwrap_err();
        assert!(refused.contains("target changed before atomic commit"));assert_eq!(fs::read(&path).unwrap(),b"old");assert_ne!(current_image(&path).unwrap().unwrap().1,id);assert_eq!(registry_file_id(&held).unwrap(),id);
        assert_eq!(fs::read_dir(store.dir()).unwrap().count(),1);
    }
}
