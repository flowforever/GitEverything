//! Internal Project Tools input collector, not a Tauri command or permission.
//! The native host supplies a held, approved exact checkout and a liveness
//! check. No Git/manager/project subprocess, wrapper or script is invoked.
use super::git_identity::ExactDirectory;
use ring::digest::{digest, SHA256};
use serde::Serialize;
use std::{
    fs::{self, File},
    io::Read,
    path::PathBuf,
    time::{Duration, Instant, SystemTime},
};

const MAX_DEPTH: usize = 24;
const MAX_ENTRIES: usize = 12_000;
const MAX_DIRECTORIES: usize = 512;
const MAX_FILES: usize = 4096;
const MAX_TEXT_FILE: u64 = 256 * 1024;
const MAX_TEXT_TOTAL: u64 = 2 * 1024 * 1024;
const MAX_DURATION: Duration = Duration::from_secs(4);

#[derive(Clone, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SnapshotIdentity {
    // Opaque host-minted identity; never a renderer-supplied path or claim.
    pub(super) checkout_id: String,
    pub(super) worktree_id: String,
    pub(super) generation: String,
    // Host-proven source snapshot token, not an inferred current Git commit.
    pub(super) revision: String,
}
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(super) struct ManifestFile {
    pub(super) path: String,
    pub(super) digest: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) text: Option<String>,
}
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ManifestSnapshot {
    pub(super) identity: SnapshotIdentity,
    pub(super) files: Vec<ManifestFile>,
    pub(super) complete: bool,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum CollectError { Stale, Cancelled, Unavailable }
type Result<T> = std::result::Result<T, CollectError>;

/// Closed host-owned provider namespace. This is not a grant or an IPC decoder.
/// The native issuer must derive the selected provider from an enabled exact
/// registered built-in; the existing Node issuer still uses Node exclusively.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(super) enum ProjectProvider {
    Node, Maven, Gradle, Cargo, Python, Go, Dotnet, Swift, Composer, Ruby, Cmake, Make,
}
impl ProjectProvider {
    pub(super) fn from_builtin(id:&str)->Option<Self>{
        Some(match id{
            "ge.project.node"=>Self::Node,"ge.project.maven"=>Self::Maven,
            "ge.project.gradle"=>Self::Gradle,"ge.project.cargo"=>Self::Cargo,
            "ge.project.python"=>Self::Python,"ge.project.go"=>Self::Go,
            "ge.project.dotnet"=>Self::Dotnet,"ge.project.swift"=>Self::Swift,
            "ge.project.composer"=>Self::Composer,"ge.project.ruby"=>Self::Ruby,
            "ge.project.cmake"=>Self::Cmake,"ge.project.make"=>Self::Make,_=>return None,
        })
    }
    fn id(self)->&'static str{match self{
        Self::Node=>"ge.project.node",Self::Maven=>"ge.project.maven",Self::Gradle=>"ge.project.gradle",
        Self::Cargo=>"ge.project.cargo",Self::Python=>"ge.project.python",Self::Go=>"ge.project.go",
        Self::Dotnet=>"ge.project.dotnet",Self::Swift=>"ge.project.swift",Self::Composer=>"ge.project.composer",
        Self::Ruby=>"ge.project.ruby",Self::Cmake=>"ge.project.cmake",Self::Make=>"ge.project.make",
    }}
    fn text_file(self,name:&str)->bool{match self{
        Self::Node=>matches!(name,"package.json"|"pnpm-workspace.yaml"|".yarnrc.yml"),
        Self::Maven=>name=="pom.xml",
        Self::Cargo=>name=="Cargo.toml",
        Self::Python=>name=="pyproject.toml",
        Self::Go=>matches!(name,"go.mod"|"go.work"),
        Self::Dotnet=>name.ends_with(".csproj")||name.ends_with(".fsproj")||name.ends_with(".vbproj"),
        Self::Composer=>name=="composer.json",
        // These are executable/declarative build programs. A static scanner
        // does not read or interpret them, let alone invoke the toolchain.
        _=>false,
    }}
    fn known_file(self,name:&str)->bool{
        self.text_file(name)||match self{
            Self::Node=>matches!(name,"package-lock.json"|"npm-shrinkwrap.json"|"pnpm-lock.yaml"|"yarn.lock"|".pnp.cjs"|".pnp.js"),
            Self::Maven=>false,
            Self::Gradle=>matches!(name,"build.gradle"|"build.gradle.kts"|"settings.gradle"|"settings.gradle.kts"|"gradle.properties"|"libs.versions.toml"),
            Self::Cargo=>name=="Cargo.lock",
            Self::Python=>matches!(name,"poetry.lock"|"uv.lock"|"Pipfile"|"Pipfile.lock"|"setup.py"|"setup.cfg"|"requirements.txt"),
            Self::Go=>matches!(name,"go.sum"|"go.work.sum"),
            Self::Dotnet=>name.ends_with(".sln")||name.ends_with(".slnx"),
            Self::Swift=>matches!(name,"Package.swift"|"Package.resolved"),
            Self::Composer=>name=="composer.lock",
            Self::Ruby=>matches!(name,"Gemfile"|"Gemfile.lock"|"Rakefile"),
            Self::Cmake=>matches!(name,"CMakeLists.txt"|"CMakePresets.json"),
            Self::Make=>matches!(name,"Makefile"|"makefile"|"GNUmakefile"),
        }
    }
}
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all="camelCase")]
pub(crate) struct ScopedManifestSnapshot {
    provider_id:&'static str,
    #[serde(flatten)] pub(super) snapshot:ManifestSnapshot,
}
fn segment(name: &str) -> bool {
    !name.is_empty() && name != "." && name != ".." && name.len() <= 255
        && !name.chars().any(|c| c.is_control() || matches!(c,'/'|'\\'|':'))
}
fn skipped(name: &str) -> bool {
    name.starts_with('.') || matches!(name.to_ascii_lowercase().as_str(),
        "node_modules"|"target"|"dist"|"build"|"coverage"|"vendor")
}
fn sha(bytes: &[u8]) -> String {
    digest(&SHA256,bytes).as_ref().iter().map(|b|format!("{b:02x}")).collect()
}
fn valid_identity(identity: &SnapshotIdentity) -> bool {
    [&identity.checkout_id,&identity.worktree_id,&identity.generation,&identity.revision]
        .iter().all(|s|!s.is_empty()&&s.len()<=128&&!s.chars().any(char::is_control))
}
#[derive(Clone, Debug, Eq, PartialEq)]
pub(super) struct Stamp {
    pub(super) identity: (u64,u128), pub(super) length: u64, modified: SystemTime,
    #[cfg(unix)]
    changed: (i64,i64),
}
pub(super) fn stamp(file:&File,regular:bool)->Result<Stamp>{stamp_policy(file,regular,false)}
/// Only for a native-approved exact pnpm source folder: hardlinks are
/// ordinary regular-file storage, not symlinks or a same-user trust boundary.
pub(super) fn stamp_approved_pnpm_file(file:&File)->Result<Stamp>{stamp_policy(file,true,true)}
#[cfg(unix)]
fn stamp_policy(file: &File, regular: bool, allow_hardlinks:bool) -> Result<Stamp> {
    use std::os::unix::fs::MetadataExt;
    let meta=file.metadata().map_err(|_|CollectError::Unavailable)?;
    if (regular&&(!meta.is_file()||meta.nlink()==0||(!allow_hardlinks&&meta.nlink()!=1)))||(!regular&&!meta.is_dir())||meta.ino()==0 {
        return Err(CollectError::Unavailable);
    }
    Ok(Stamp{identity:(meta.dev(),meta.ino() as u128),length:meta.len(),
        modified:meta.modified().map_err(|_|CollectError::Unavailable)?,
        changed:(meta.ctime(),meta.ctime_nsec())})
}
#[cfg(windows)]
fn stamp_policy(file: &File, regular: bool, allow_hardlinks:bool) -> Result<Stamp> {
    use std::{mem::{size_of,MaybeUninit},os::windows::{fs::MetadataExt,io::AsRawHandle}};
    use windows_sys::Win32::Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION,FILE_ID_INFO,FileIdInfo,GetFileInformationByHandle,GetFileInformationByHandleEx,
    };
    let meta=file.metadata().map_err(|_|CollectError::Unavailable)?;
    if meta.file_attributes()&0x400!=0 || (regular&&!meta.is_file()) || (!regular&&!meta.is_dir()){
        return Err(CollectError::Unavailable);
    }
    let mut links=MaybeUninit::<BY_HANDLE_FILE_INFORMATION>::uninit();
    let mut id=MaybeUninit::<FILE_ID_INFO>::uninit();
    // SAFETY: borrowed live handle and exact output buffers; consume only success.
    if unsafe{GetFileInformationByHandle(file.as_raw_handle(),links.as_mut_ptr())}==0 ||
        unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileIdInfo,id.as_mut_ptr().cast(),
            size_of::<FILE_ID_INFO>() as u32)}==0 {return Err(CollectError::Unavailable);}
    let links=unsafe{links.assume_init()};
    let id=unsafe{id.assume_init()};
    if (regular&&(links.nNumberOfLinks==0||(!allow_hardlinks&&links.nNumberOfLinks!=1)))||id.VolumeSerialNumber==0||id.FileId.Identifier==[0;16]{
        return Err(CollectError::Unavailable);
    }
    Ok(Stamp{identity:(id.VolumeSerialNumber,u128::from_le_bytes(id.FileId.Identifier)),
        length:meta.len(),modified:meta.modified().map_err(|_|CollectError::Unavailable)?})
}

#[cfg(unix)]
pub(super) fn open_regular(parent:&ExactDirectory,name:&str)->Result<File>{
    use std::{ffi::CString,os::fd::{AsRawFd,FromRawFd}};
    if !segment(name){return Err(CollectError::Unavailable);}
    let name=CString::new(name).map_err(|_|CollectError::Unavailable)?;
    // SAFETY: a single validated relative component + a live held parent.
    // NONBLOCK prevents a substituted FIFO blocking before metadata validation.
    let fd=unsafe{libc::openat(parent.held_file().as_raw_fd(),name.as_ptr(),
        libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC)};
    if fd<0{return Err(CollectError::Stale);}
    Ok(unsafe{File::from_raw_fd(fd)})
}
#[cfg(windows)]
pub(super) fn open_regular(parent:&ExactDirectory,name:&str)->Result<File>{
    use std::{fs::OpenOptions,os::windows::fs::OpenOptionsExt};
    use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_OPEN_REPARSE_POINT,FILE_SHARE_READ};
    if !segment(name){return Err(CollectError::Unavailable);}
    let path=parent.path().join(name);
    let file=OpenOptions::new().read(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
        .share_mode(FILE_SHARE_READ).open(&path).map_err(|_|CollectError::Stale)?;
    super::git_identity::check_handle_path(&file,&path).map_err(|_|CollectError::Stale)?;
    Ok(file)
}

#[cfg(any(target_os="linux",target_os="macos"))]
pub(super) fn names(directory:&ExactDirectory,remaining:usize,check:&mut impl FnMut()->Result<()>)
    ->Result<(Vec<String>,bool)> {
    use std::{ffi::CStr,os::fd::AsRawFd};
    // Fresh fd for "." uses the held directory without sharing earlier offsets.
    // SAFETY: fixed NUL-terminated name and valid borrowed directory descriptor.
    let fd=unsafe{libc::openat(directory.held_file().as_raw_fd(),b".\0".as_ptr().cast(),
        libc::O_RDONLY|libc::O_DIRECTORY|libc::O_NOFOLLOW|libc::O_CLOEXEC)};
    if fd<0{return Err(CollectError::Stale);}
    let ptr=unsafe{libc::fdopendir(fd)};
    if ptr.is_null(){unsafe{libc::close(fd);}return Err(CollectError::Unavailable);}
    struct Dir(*mut libc::DIR);
    impl Drop for Dir{fn drop(&mut self){unsafe{libc::closedir(self.0);}}}
    let ptr=Dir(ptr);
    let mut result=Vec::new();
    let mut complete=true;
    #[cfg(target_os="linux")]
    let errno=unsafe{libc::__errno_location()};
    #[cfg(target_os="macos")]
    let errno=unsafe{libc::__error()};
    loop{
        check()?;
        unsafe{*errno=0;}
        let entry=unsafe{libc::readdir(ptr.0)};
        if entry.is_null(){if unsafe{*errno}!=0{complete=false;}break;}
        // SAFETY: d_name is NUL-terminated and valid until the next readdir.
        let raw=unsafe{CStr::from_ptr((*entry).d_name.as_ptr())};
        if let Ok(name)=raw.to_str(){
            if name=="."||name==".."{continue;}
        }
        if result.len()>=remaining{complete=false;break;}
        match raw.to_str(){
            Ok(name) if segment(name)=>result.push(name.to_owned()),
            _=>{complete=false;result.push(String::new());}
        }
    }
    result.sort();
    Ok((result,complete))
}
#[cfg(windows)]
pub(super) fn names(directory:&ExactDirectory,remaining:usize,check:&mut impl FnMut()->Result<()>)
    ->Result<(Vec<String>,bool)> {
    use std::{mem::offset_of,os::windows::io::AsRawHandle};
    use windows_sys::Win32::{
        Foundation::{GetLastError,ERROR_NO_MORE_FILES},
        Storage::FileSystem::{FILE_ID_BOTH_DIR_INFO,FileIdBothDirectoryInfo,
            FileIdBothDirectoryRestartInfo,GetFileInformationByHandleEx},
    };
    // An independently opened verified directory handle avoids sharing a
    // mutable enumeration cursor with another user of the retained lease.
    let enumeration=ExactDirectory::capture(directory.path()).map_err(|_|CollectError::Stale)?;
    if stamp(enumeration.held_file(),false)?!=stamp(directory.held_file(),false)?{
        return Err(CollectError::Stale);
    }
    let mut storage=vec![0u64;8192]; // aligned 64KiB, all bytes initialized
    let mut result=Vec::new();let mut complete=true;
    let mut class=FileIdBothDirectoryRestartInfo;
    let name_offset=offset_of!(FILE_ID_BOTH_DIR_INFO,FileName);
    let length_offset=offset_of!(FILE_ID_BOTH_DIR_INFO,FileNameLength);
    let next_offset=offset_of!(FILE_ID_BOTH_DIR_INFO,NextEntryOffset);
    loop {
        check()?;
        storage.fill(0);
        // SAFETY: live verified directory handle, aligned exact-capacity buffer.
        let ok=unsafe{GetFileInformationByHandleEx(enumeration.held_file().as_raw_handle(),
            class,storage.as_mut_ptr().cast(),(storage.len()*8) as u32)};
        if ok==0{
            if unsafe{GetLastError()}==ERROR_NO_MORE_FILES{break;}
            return Err(CollectError::Unavailable);
        }
        class=FileIdBothDirectoryInfo;
        // SAFETY: initialized storage, no mutation during borrowed slice.
        let bytes=unsafe{std::slice::from_raw_parts(storage.as_ptr().cast::<u8>(),storage.len()*8)};
        let mut pos=0usize;
        loop{
            check()?;
            let field=|offset:usize|->Result<usize>{
                let start=pos.checked_add(offset).ok_or(CollectError::Unavailable)?;
                let end=start.checked_add(4).ok_or(CollectError::Unavailable)?;
                let raw:[u8;4]=bytes.get(start..end).ok_or(CollectError::Unavailable)?
                    .try_into().map_err(|_|CollectError::Unavailable)?;
                Ok(u32::from_ne_bytes(raw) as usize)
            };
            let next=field(next_offset)?;
            let length=field(length_offset)?;
            let record_end=if next==0{bytes.len()}else{
                if next<name_offset||next%8!=0{return Err(CollectError::Unavailable);}
                pos.checked_add(next).filter(|end|*end<=bytes.len()).ok_or(CollectError::Unavailable)?
            };
            let start=pos.checked_add(name_offset).ok_or(CollectError::Unavailable)?;
            let end=start.checked_add(length).filter(|end|*end<=record_end).ok_or(CollectError::Unavailable)?;
            if length==0||length%2!=0||length>510{return Err(CollectError::Unavailable);}
            let chars:Vec<u16>=bytes.get(start..end).ok_or(CollectError::Unavailable)?
                .chunks_exact(2).map(|b|u16::from_le_bytes([b[0],b[1]])).collect();
            let name=String::from_utf16(&chars);
            if !matches!(name.as_deref(),Ok(".")|Ok("..")){
                if result.len()>=remaining{complete=false;break;}
                match name{
                    Ok(name) if segment(&name)=>result.push(name),
                    _=>{complete=false;result.push(String::new());}
                }
            }
            if next==0{break;}
            pos=record_end;
        }
        if !complete&&result.len()>=remaining{break;}
    }
    enumeration.verify().map_err(|_|CollectError::Stale)?;
    directory.verify().map_err(|_|CollectError::Stale)?;
    result.sort();
    Ok((result,complete))
}
#[cfg(not(any(target_os="linux",target_os="macos",windows)))]
pub(super) fn names(_directory:&ExactDirectory,_remaining:usize,_check:&mut impl FnMut()->Result<()>)
    ->Result<(Vec<String>,bool)> {
    // No weaker path-based fallback on an unqualified platform.
    Err(CollectError::Unavailable)
}

struct Budget{deadline:Instant,entries:usize,dirs:usize,text:u64,complete:bool}
impl Budget{
    fn new()->Self{Self{deadline:Instant::now()+MAX_DURATION,entries:0,dirs:0,text:0,complete:true}}
}
struct HeldManifest{parent:PathBuf,name:String,stamp:Stamp,file:ManifestFile}
struct HeldDirectory{path:PathBuf,stamp:Stamp}
fn check_live(deadline:Instant,live:&mut impl FnMut()->bool)->Result<()>{
    if !live(){return Err(CollectError::Stale);}
    if Instant::now()>=deadline{return Err(CollectError::Cancelled);}
    Ok(())
}
fn read_manifest(provider:ProjectProvider,directory:&ExactDirectory,name:&str,path:&str,remaining:u64,
    check:&mut impl FnMut()->Result<()>)->Result<Option<HeldManifest>>{
    check()?;
    directory.verify().map_err(|_|CollectError::Stale)?;
    let file=open_regular(directory,name)?;
    let before=stamp(&file,true)?;
    if before.identity.0!=stamp(directory.held_file(),false)?.identity.0{
        return Err(CollectError::Unavailable);
    }
    let (text,hash)=if provider.text_file(name){
        if before.length>MAX_TEXT_FILE||before.length>remaining{return Ok(None);}
        let mut content=Vec::with_capacity(before.length as usize);
        let mut reader=(&file).take(before.length+1);
        let mut chunk=[0u8;16384];
        loop{
            check()?;
            let n=reader.read(&mut chunk).map_err(|_|CollectError::Unavailable)?;
            if n==0{break;}
            content.extend_from_slice(&chunk[..n]);
        }
        if content.len() as u64 != before.length{return Err(CollectError::Stale);}
        let hash=sha(&content);
        let text=String::from_utf8(content).map_err(|_|CollectError::Unavailable)?;
        (Some(text),hash)
    }else{
        // Locks/PnP loaders are presence-only evidence (no bytes read or
        // returned); this is a metadata fingerprint, not a content SHA.
        (None,sha(format!("project-evidence-v1\0{path}\0{before:?}").as_bytes()))
    };
    check()?;
    if stamp(&file,true)?!=before || stamp(&open_regular(directory,name)?,true)?!=before{
        return Err(CollectError::Stale);
    }
    directory.verify().map_err(|_|CollectError::Stale)?;
    Ok(Some(HeldManifest{parent:directory.path().to_owned(),name:name.to_owned(),
        stamp:before,file:ManifestFile{path:path.to_owned(),digest:hash,text}}))
}

fn walk(provider:ProjectProvider,root:&ExactDirectory,directory:&ExactDirectory,rel:&str,depth:usize,budget:&mut Budget,
    found:&mut Vec<HeldManifest>,dirs:&mut Vec<HeldDirectory>,live:&mut impl FnMut()->bool)->Result<()>{
    let deadline=budget.deadline;
    check_live(deadline,live)?;
    root.verify().map_err(|_|CollectError::Stale)?;
    directory.verify().map_err(|_|CollectError::Stale)?;
    if depth>MAX_DEPTH||budget.dirs>=MAX_DIRECTORIES||budget.entries>=MAX_ENTRIES{
        budget.complete=false;return Ok(());
    }
    budget.dirs+=1;
    let original=stamp(directory.held_file(),false)?;
    // Never walk a nested mounted volume; a nested Git checkout is a distinct
    // identity requiring its own registered worktree scope.
    if original.identity.0!=stamp(root.held_file(),false)?.identity.0{
        budget.complete=false;return Ok(());
    }
    let (names,complete)=names(directory,MAX_ENTRIES-budget.entries,&mut ||check_live(deadline,live))?;
    budget.entries+=names.len();
    budget.complete&=complete;
    if depth>0&&names.iter().any(|name|name==".git"){
        budget.complete=false;return Ok(());
    }
    dirs.push(HeldDirectory{path:directory.path().to_owned(),stamp:original.clone()});
    for name in names{
        check_live(deadline,live)?;
        if name.is_empty(){continue;}
        let known=provider.known_file(&name);
        if !known&&skipped(&name){continue;}
        let full=directory.path().join(&name);
        let meta=fs::symlink_metadata(&full).map_err(|_|CollectError::Stale)?;
        if meta.file_type().is_symlink(){budget.complete=false;continue;}
        #[cfg(windows)]
        {
            use std::os::windows::fs::MetadataExt;
            if meta.file_attributes()&0x400!=0{budget.complete=false;continue;}
        }
        let relative=if rel.is_empty(){name.clone()}else{format!("{rel}/{name}")};
        if relative.len()>1024{budget.complete=false;continue;}
        if meta.is_dir()&&!known{
            let child=ExactDirectory::capture(&full).map_err(|_|CollectError::Stale)?;
            walk(provider,root,&child,&relative,depth+1,budget,found,dirs,live)?;
        }else if known{
            if !meta.is_file()||found.len()>=MAX_FILES{budget.complete=false;continue;}
            match read_manifest(provider,directory,&name,&relative,MAX_TEXT_TOTAL-budget.text,
                &mut ||check_live(deadline,live)){
                Ok(Some(item))=>{
                    budget.text+=item.file.text.as_ref().map_or(0,|s|s.len() as u64);
                    found.push(item);
                }
                Ok(None)|Err(CollectError::Unavailable)=>budget.complete=false,
                Err(error)=>return Err(error),
            }
        }
    }
    directory.verify().map_err(|_|CollectError::Stale)?;
    if stamp(directory.held_file(),false)?!=original{return Err(CollectError::Stale);}
    root.verify().map_err(|_|CollectError::Stale)?;
    Ok(())
}

/// Internal collector requires a native-held ExactDirectory, opaque source
/// identity and live host lease callback. The caller must recheck account,
/// window/checkout generation, enabled built-in/permission and cancellation.
/// No raw renderer path, no generic grant. Final recheck detects observed
/// replacements and config changes; not an atomic filesystem snapshot.
pub(super) fn collect(root:&ExactDirectory,identity:SnapshotIdentity,
    live:impl FnMut()->bool)->Result<ManifestSnapshot>{
    let provider=ProjectProvider::from_builtin("ge.project.node").ok_or(CollectError::Unavailable)?;
    collect_scoped(provider,root,identity,live).map(|value|value.snapshot)
}
/// Host-internal scoped collector. Never derive authority from the provider
/// string; the issuer must check enabled epoch, exact lease and provider.
pub(super) fn collect_scoped(provider:ProjectProvider,root:&ExactDirectory,identity:SnapshotIdentity,
    mut live:impl FnMut()->bool)->Result<ScopedManifestSnapshot>{
    if !valid_identity(&identity)||!live(){return Err(CollectError::Stale);}
    root.verify().map_err(|_|CollectError::Stale)?;
    let mut budget=Budget::new();
    let mut found=Vec::new();let mut dirs=Vec::new();
    walk(provider,root,root,"",0,&mut budget,&mut found,&mut dirs,&mut live)?;
    let deadline=budget.deadline;
    // Revalidate each manifest and directory membership without subprocesses.
    for held in &found{
        check_live(deadline,&mut live)?;
        let dir=ExactDirectory::capture(&held.parent).map_err(|_|CollectError::Stale)?;
        let next=read_manifest(provider,&dir,&held.name,&held.file.path,MAX_TEXT_TOTAL,
            &mut ||check_live(deadline,&mut live))?.ok_or(CollectError::Stale)?;
        if next.stamp!=held.stamp||next.file.digest!=held.file.digest{return Err(CollectError::Stale);}
    }
    for held in dirs{
        check_live(deadline,&mut live)?;
        let dir=ExactDirectory::capture(&held.path).map_err(|_|CollectError::Stale)?;
        if stamp(dir.held_file(),false)?!=held.stamp{return Err(CollectError::Stale);}
    }
    check_live(deadline,&mut live)?;
    root.verify().map_err(|_|CollectError::Stale)?;
    let mut files:Vec<_>=found.into_iter().map(|h|h.file).collect();
    files.sort_by(|a,b|a.path.cmp(&b.path));
    Ok(ScopedManifestSnapshot{provider_id:provider.id(),snapshot:ManifestSnapshot{identity,files,complete:budget.complete}})
}

#[cfg(test)]
mod tests{
    use super::*;
    fn identity()->SnapshotIdentity{SnapshotIdentity{
        checkout_id:"checkout".into(),worktree_id:"worktree".into(),
        generation:"generation".into(),revision:"native-source".into()}}
    fn root(dir:&tempfile::TempDir)->ExactDirectory{
        ExactDirectory::capture(&fs::canonicalize(dir.path()).unwrap()).unwrap()
    }
    #[test]
    fn provider_scope_is_disjoint_and_executable_configs_are_presence_only(){
        let dir=tempfile::tempdir().unwrap();
        for (name,bytes) in [("package.json","{}"),("Cargo.toml","[package]\nname='demo'"),
            ("build.gradle.kts","untrusted executable build code"),("pom.xml","<project/>"),
            ("Gemfile","untrusted ruby"),("pyproject.toml","[project]"),("Makefile","untrusted commands")]{
            fs::write(dir.path().join(name),bytes).unwrap();
        }
        let root=root(&dir);
        let node=collect(&root,identity(),||true).unwrap();
        assert_eq!(node.files.iter().map(|v|v.path.as_str()).collect::<Vec<_>>(),vec!["package.json"]);
        let cargo=collect_scoped(ProjectProvider::Cargo,&root,identity(),||true).unwrap();
        assert_eq!(cargo.provider_id,"ge.project.cargo");assert_eq!(cargo.snapshot.files.len(),1);
        assert_eq!(cargo.snapshot.files[0].path,"Cargo.toml");assert!(cargo.snapshot.files[0].text.is_some());
        for (provider,name) in [(ProjectProvider::Gradle,"build.gradle.kts"),(ProjectProvider::Ruby,"Gemfile"),(ProjectProvider::Make,"Makefile")]{
            let value=collect_scoped(provider,&root,identity(),||true).unwrap();
            assert_eq!(value.snapshot.files.len(),1);assert_eq!(value.snapshot.files[0].path,name);
            assert!(value.snapshot.files[0].text.is_none());
        }
        assert!(ProjectProvider::from_builtin("external.example").is_none());
        assert!(collect_scoped(ProjectProvider::Maven,&root,identity(),||false).is_err());
    }
    #[test]
    fn exact_manifest_bytes_and_no_evidence_contents(){
        let dir=tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("packages")).unwrap();
        let raw=b"{\"scripts\":{\"test\":\"never run\"}}";
        fs::write(dir.path().join("packages/package.json"),raw).unwrap();
        fs::write(dir.path().join(".pnp.cjs"),"throw new Error('never execute')").unwrap();
        let actual=collect(&root(&dir),identity(),||true).unwrap();
        assert!(actual.complete);
        assert_eq!(actual.files.len(),2);
        assert_eq!(actual.files[0].path,".pnp.cjs");
        assert!(actual.files[0].text.is_none());
        assert_eq!(actual.files[1].digest,sha(raw));
        assert_eq!(actual.files[1].text.as_deref(),Some(std::str::from_utf8(raw).unwrap()));
    }
    #[test]
    fn rejects_invalid_identity_and_retired_lease(){
        let dir=tempfile::tempdir().unwrap();
        fs::write(dir.path().join("package.json"),"{}").unwrap();
        let root=root(&dir);
        let mut invalid=identity();invalid.checkout_id.clear();
        assert_eq!(collect(&root,invalid,||true),Err(CollectError::Stale));
        let mut calls=0;
        assert_eq!(collect(&root,identity(),||{calls+=1;calls<7}),Err(CollectError::Stale));
        assert!(calls>=7);
    }
    #[test]
    fn oversize_and_non_utf8_are_partial(){
        let dir=tempfile::tempdir().unwrap();
        fs::write(dir.path().join("package.json"),vec![b'x';MAX_TEXT_FILE as usize+1]).unwrap();
        fs::write(dir.path().join("pnpm-workspace.yaml"),[0xff]).unwrap();
        let actual=collect(&root(&dir),identity(),||true).unwrap();
        assert!(!actual.complete);
        assert!(actual.files.is_empty());
    }
    #[cfg(unix)]
    #[test]
    fn refuses_symlink_escape_and_hardlink(){
        use std::os::unix::fs::symlink;
        let dir=tempfile::tempdir().unwrap();let external=tempfile::tempdir().unwrap();
        fs::write(external.path().join("package.json"),"private outside").unwrap();
        symlink(external.path(),dir.path().join("escape")).unwrap();
        fs::hard_link(external.path().join("package.json"),dir.path().join("package.json")).unwrap();
        let actual=collect(&root(&dir),identity(),||true).unwrap();
        assert!(!actual.complete);
        assert!(actual.files.is_empty());
    }
    #[test]
    fn nested_git_checkout_does_not_share_parent_scope(){
        let dir=tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("subrepo")).unwrap();
        fs::write(dir.path().join("subrepo/.git"),"gitdir: outside").unwrap();
        fs::write(dir.path().join("subrepo/package.json"),"{\"name\":\"private\"}").unwrap();
        let actual=collect(&root(&dir),identity(),||true).unwrap();
        assert!(!actual.complete);
        assert!(actual.files.is_empty());
    }
    #[cfg(unix)]
    #[test]
    fn manifest_change_between_open_and_read_is_stale(){
        let dir=tempfile::tempdir().unwrap();
        let path=dir.path().join("package.json");
        fs::write(&path,"{}").unwrap();
        let root=root(&dir);
        let mut calls=0;
        let result=read_manifest(ProjectProvider::Node,&root,"package.json","package.json",MAX_TEXT_TOTAL,&mut ||{
            calls+=1;
            if calls==2{fs::write(&path,"{\"different\":true}").unwrap();}
            Ok(())
        });
        assert!(matches!(result,Err(CollectError::Stale)));
    }
}
