//! Explicit directory snapshots, never a live load path. The preview accepts
//! only a manifest and optional inert UTF-8 documentation at the package root.
//! No extraction, runtime entry, shell, JS, SVG/HTML, network or resource reads.
use ring::digest::{Context, SHA256};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs::{self, File, Metadata, OpenOptions},
    io::Read,
    path::{Component, Path, PathBuf},
};

use super::{invalid, manifest, Result};

const MAX_DOC: usize = 64 * 1024;
const ALLOWED: &[&str] = &["manifest.json", "README.md", "LICENSE", "LICENSE.txt"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Snapshot {
    manifest_json: String,
    docs: BTreeMap<String, String>,
    pub digest: String,
}

fn private_regular(meta: &Metadata) -> bool {
    if !meta.is_file() || meta.file_type().is_symlink() { return false; }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink()!=1 || meta.mode()&0o111!=0 { return false; }
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if meta.file_attributes()&0x400 != 0 { return false; } // reparse point
    }
    true
}
pub fn plain_dir(meta: &Metadata) -> bool {
    let directory = meta.is_dir() && !meta.file_type().is_symlink();
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        directory && meta.file_attributes()&0x400 == 0
    }
    #[cfg(not(windows))]
    { directory }
}
pub fn plain_file(meta:&Metadata)->bool { private_regular(meta) }

#[cfg(windows)]
pub fn verify_registry_file(file:&File,path:&Path)->Result<()> {
    let expected=fs::canonicalize(path).map_err(|_|invalid("Cannot resolve opened registry."))?;
    windows::check_handle(file,&expected,true)
}

fn source_path(input: &Path) -> Result<PathBuf> {
    if !input.is_absolute() || input.as_os_str().len()>4096
        || input.components().any(|c| matches!(c,Component::ParentDir|Component::CurDir)) {
        return Err(invalid("Choose an absolute local directory without parent traversal."));
    }
    #[cfg(windows)]
    {
        use std::path::Prefix;
        if input.components().any(|c| match c {
            Component::Prefix(p) => !matches!(p.kind(),Prefix::Disk(_)|Prefix::VerbatimDisk(_)),
            _=>false,
        }) { return Err(invalid("Only local disk directories are supported.")); }
    }
    let canonical=fs::canonicalize(input).map_err(|_| invalid("Cannot resolve extension directory."))?;
    // Refuse aliases and symlink/reparse traversal, even when a canonical
    // destination happens to contain a syntactically valid manifest.
    #[cfg(unix)]
    if canonical != input { return Err(invalid("Redirected extension directories are not allowed.")); }
    #[cfg(windows)]
    {
        let spelling=dunce::simplified(&canonical).to_string_lossy();
        let supplied=dunce::simplified(input).to_string_lossy();
        if !spelling.eq_ignore_ascii_case(&supplied) {
            return Err(invalid("Redirected extension directories are not allowed."));
        }
    }
    let meta=fs::symlink_metadata(input).map_err(|_|invalid("Cannot inspect extension directory."))?;
    if !plain_dir(&meta) { return Err(invalid("Expected a real local directory, not a link.")); }
    Ok(canonical)
}

#[cfg(unix)]
fn same_node(a:&Metadata,b:&Metadata)->bool {
    use std::os::unix::fs::MetadataExt;
    a.dev()==b.dev() && a.ino()==b.ino()
}

// Open each ancestor by a single name relative to an already-held parent
// directory descriptor. O_NOFOLLOW on only the final component is insufficient:
// an intermediate symlink can be swapped in after source_path canonicalization.
// Never traverse a symlink, even during an adversarial directory rename.
#[cfg(unix)]
pub(super) fn open_directory_chain(path: &Path) -> Result<File> {
    use std::{ffi::CString, os::{fd::{AsRawFd, FromRawFd}, unix::{ffi::OsStrExt, fs::OpenOptionsExt}}};
    let flags=libc::O_RDONLY|libc::O_DIRECTORY|libc::O_NOFOLLOW|libc::O_CLOEXEC;
    let mut components=path.components();
    if !matches!(components.next(),Some(Component::RootDir)) {
        return Err(invalid("Package directory must be absolute."));
    }
    let mut parent=OpenOptions::new().read(true)
        .custom_flags(libc::O_DIRECTORY|libc::O_NOFOLLOW|libc::O_CLOEXEC)
        .open("/").map_err(|_|invalid("Cannot securely open filesystem root."))?;
    for component in components {
        let Component::Normal(name)=component else {
            return Err(invalid("Package directory contains unsupported path components."));
        };
        let name=CString::new(name.as_bytes()).map_err(|_|invalid("Invalid directory name."))?;
        // SAFETY: parent owns a live directory descriptor; the CString
        // contains one component and is NUL-terminated. No traversal/reparse.
        let fd=unsafe {libc::openat(parent.as_raw_fd(),name.as_ptr(),flags)};
        if fd<0 {return Err(invalid("Package directory ancestor is redirected or unavailable."));}
        // SAFETY: each successful openat returns a new descriptor, owned
        // exactly once by this File. The previous parent drops only now.
        parent=unsafe {File::from_raw_fd(fd)};
    }
    Ok(parent)
}

pub(super) fn opened_directory(path:&Path) -> Result<File> {
    let before=fs::symlink_metadata(path).map_err(|_|invalid("Cannot inspect package directory."))?;
    if !plain_dir(&before) { return Err(invalid("Package directory is redirected.")); }
    #[cfg(unix)]
    let file=open_directory_chain(path)?;
    #[cfg(windows)]
    let file={
        use std::os::windows::fs::OpenOptionsExt;
        // No FILE_SHARE_DELETE while reading this exact directory.
        OpenOptions::new().read(true).custom_flags(0x00200000|0x02000000)
            .share_mode(0x1|0x2).open(path)
            .map_err(|_|invalid("Cannot securely open package directory."))?
    };
    let held=file.metadata().map_err(|_|invalid("Cannot inspect opened directory."))?;
    if !plain_dir(&held) { return Err(invalid("Opened package directory is redirected.")); }
    #[cfg(unix)]
    if !same_node(&before,&held) { return Err(invalid("Package directory changed while opening.")); }
    #[cfg(windows)]
    windows::check_handle(&file,path,false)?;
    Ok(file)
}

pub(super) fn verify_directory(path:&Path, directory:&File)->Result<()> {
    let current=fs::symlink_metadata(path).map_err(|_|invalid("Package directory moved."))?;
    if !plain_dir(&current) {return Err(invalid("Package directory redirected."));}
    #[cfg(unix)]
    if !same_node(&current,&directory.metadata().map_err(|_|invalid("Package directory unavailable."))?) {
        return Err(invalid("Package directory changed while reading."));
    }
    #[cfg(windows)]
    windows::check_handle(directory,path,false)?;
    Ok(())
}

fn names_allowed(root:&Path,directory:&File,allowed:&[&str])->Result<BTreeSet<String>> {
    verify_directory(root,directory)?;
    let mut result=BTreeSet::new();
    let entries=fs::read_dir(root).map_err(|_|invalid("Cannot list package directory."))?;
    for entry in entries {
        let entry=entry.map_err(|_|invalid("Cannot inspect package entry."))?;
        let name=entry.file_name().into_string().map_err(|_|invalid("Invalid file name."))?;
        if !allowed.contains(&name.as_str()) || !result.insert(name) {
            return Err(invalid("Preview packages may contain only manifest.json, README.md and LICENSE or LICENSE.txt."));
        }
        let meta=fs::symlink_metadata(entry.path()).map_err(|_|invalid("Cannot inspect package entry."))?;
        if !private_regular(&meta) {return Err(invalid("Links, subdirectories, executables and special files are forbidden."));}
    }
    verify_directory(root,directory)?;
    if !result.contains("manifest.json") || (result.contains("LICENSE")&&result.contains("LICENSE.txt")) {
        return Err(invalid("Package must have one manifest.json and at most one license file."));
    }
    Ok(result)
}

fn names(root:&Path,directory:&File)->Result<BTreeSet<String>> {names_allowed(root,directory,ALLOWED)}

fn read_bytes(root:&Path,directory:&File,name:&str,limit:usize,allowed:&[&str])->Result<Vec<u8>> {
    if !allowed.contains(&name) { return Err(invalid("Unexpected package file.")); }
    verify_directory(root,directory)?;
    let path=root.join(name);
    let before=fs::symlink_metadata(&path).map_err(|_|invalid("Package file unavailable."))?;
    if !private_regular(&before) || before.len()>limit as u64 {
        return Err(invalid("Package file is linked, executable, special or too large."));
    }
    #[cfg(unix)]
    let file={
        use std::{ffi::CString,os::fd::{AsRawFd,FromRawFd}};
        let name=CString::new(name).map_err(|_|invalid("Invalid package file name."))?;
        // SECURITY: the parent directory file descriptor is already verified.
        // openat has one static allowlisted segment, no path traversal. A FIFO
        // substituted after lstat cannot block O_NONBLOCK; metadata rejects it.
        let fd=unsafe {libc::openat(directory.as_raw_fd(),name.as_ptr(),
            libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC)};
        if fd<0{return Err(invalid("Cannot securely open package file."));}
        // SAFETY: successful openat transfers exactly one owned descriptor.
        unsafe {File::from_raw_fd(fd)}
    };
    #[cfg(windows)]
    let file={
        use std::os::windows::fs::OpenOptionsExt;
        let f=OpenOptions::new().read(true).custom_flags(0x00200000).share_mode(0x1)
            .open(&path).map_err(|_|invalid("Cannot securely open package file."))?;
        windows::check_handle(&f,&path,true)?;
        f
    };
    let held=file.metadata().map_err(|_|invalid("Cannot inspect opened package file."))?;
    if !private_regular(&held)||held.len()>limit as u64 {
        return Err(invalid("Invalid opened package file."));
    }
    #[cfg(unix)]
    if !same_node(&before,&held) { return Err(invalid("Package file changed while opening.")); }
    let mut data=Vec::new();
    (&file).take(limit as u64+1).read_to_end(&mut data)
        .map_err(|_|invalid("Cannot read package file."))?;
    if data.len()>limit || data.len() as u64!=held.len() {
        return Err(invalid("Package file changed or exceeded its size limit."));
    }
    let after=file.metadata().map_err(|_|invalid("Cannot recheck opened package file."))?;
    if !private_regular(&after)||after.len()!=held.len()||after.modified().ok()!=held.modified().ok() {
        return Err(invalid("Package file changed while reading."));
    }
    #[cfg(unix)]
    if !same_node(&after,&fs::symlink_metadata(&path).map_err(|_|invalid("Package file moved."))?) {
        return Err(invalid("Package file replaced while reading."));
    }
    verify_directory(root,directory)?;
    Ok(data)
}
fn read_text(root:&Path,directory:&File,name:&str,limit:usize)->Result<String>{
    String::from_utf8(read_bytes(root,directory,name,limit,ALLOWED)?).map_err(|_|invalid("Package files must be UTF-8 text."))
}
// Closed inert package material uses the descriptor-anchored binary reader.
// Windows retains exact non-reparse ancestor handles. This is acquisition
// only, never runtime validation or an execution capability.
pub(crate) fn executable_directory(input:&Path,manifest_limit:usize,component_limit:usize)->Result<(PathBuf,BTreeMap<String,Vec<u8>>)>{
    const NAMES:&[&str]=&["manifest.json","component.wasm"];
    let root=source_path(input)?;
    // On Windows retain every canonical ancestor without FILE_SHARE_DELETE.
    #[cfg(windows)]
    let ancestors:Vec<_>={
        let mut paths:Vec<_>=root.ancestors().filter(|p|p.has_root()).collect();
        paths.reverse();
        paths.into_iter().map(opened_directory).collect::<Result<_>>()?
    };
    let directory=opened_directory(&root)?;
    let files=names_allowed(&root,&directory,NAMES)?;
    if files.len()!=2{return Err(invalid("Missing executable package entry."));}
    let mut out=BTreeMap::new();
    for (name,limit) in [("manifest.json",manifest_limit),("component.wasm",component_limit)]{
        out.insert(name.to_owned(),read_bytes(&root,&directory,name,limit,NAMES)?);
    }
    if names_allowed(&root,&directory,NAMES)?!=files{return Err(invalid("Executable package entries changed."));}
    #[cfg(windows)]
    {let mut paths:Vec<_>=root.ancestors().filter(|p|p.has_root()).collect();paths.reverse();
        for(path,handle)in paths.into_iter().zip(&ancestors){verify_directory(path,handle)?;}}
    Ok((root,out))
}

#[cfg(all(test,unix))]
pub(crate) fn executable_directory_fixture(input:&Path,manifest_limit:usize,component_limit:usize)->Result<(PathBuf,BTreeMap<String,Vec<u8>>)>{
    executable_directory(input,manifest_limit,component_limit)
}

fn hash(manifest:&str,docs:&BTreeMap<String,String>)->String {
    // Canonical file ordering and length framing bind all exact bytes, including
    // whitespace. No path or ZIP extraction logic participates in this digest.
    let mut context=Context::new(&SHA256);
    for (name,content) in std::iter::once(("manifest.json",manifest))
        .chain(docs.iter().map(|(n,v)|(n.as_str(),v.as_str()))) {
        context.update(&(name.len() as u64).to_be_bytes());
        context.update(name.as_bytes());
        context.update(&(content.len() as u64).to_be_bytes());
        context.update(content.as_bytes());
    }
    context.finish().as_ref().iter().map(|b|format!("{b:02x}")).collect()
}

impl Snapshot {
    // Internal source acquisition hands over exact, already-bounded bytes,
    // never a directory to extract or a path supplied by remote metadata.
    pub(super) fn from_files(mut files:BTreeMap<String,Vec<u8>>,app_version:&str)->Result<Self>{
        if files.len()>3||files.keys().any(|name|!ALLOWED.contains(&name.as_str()))
            ||(files.contains_key("LICENSE")&&files.contains_key("LICENSE.txt")){
            return Err(invalid("Invalid acquired extension package layout."));
        }
        let bytes=files.remove("manifest.json").ok_or_else(||invalid("Acquired manifest is missing."))?;
        if bytes.len()>manifest::MAX_MANIFEST{return Err(invalid("Acquired manifest exceeds size limit."));}
        let manifest_json=String::from_utf8(bytes).map_err(|_|invalid("Acquired manifest must be UTF-8."))?;
        let mut docs=BTreeMap::new();
        for (name,bytes) in files{
            if bytes.len()>MAX_DOC{return Err(invalid("Acquired documentation exceeds size limit."));}
            docs.insert(name,String::from_utf8(bytes).map_err(|_|invalid("Acquired documentation must be UTF-8."))?);
        }
        let digest=hash(&manifest_json,&docs);
        let snapshot=Self{manifest_json,docs,digest};
        let m=snapshot.validate()?;
        if m.publisher=="ge"{return Err(invalid("Reserved built-in extension publisher."));}
        manifest::compatible(&m,app_version)?;
        Ok(snapshot)
    }
    pub fn from_directory(input:&Path,app_version:&str)->Result<Self> {
        let root=source_path(input)?;
        let directory=opened_directory(&root)?;
        let files=names(&root,&directory)?;
        let manifest_json=read_text(&root,&directory,"manifest.json",manifest::MAX_MANIFEST)?;
        let parsed=manifest::parse(&manifest_json)?;
        if parsed.publisher=="ge"{return Err(invalid("Reserved built-in extension publisher."));}
        manifest::compatible(&parsed,app_version)?;
        let mut docs=BTreeMap::new();
        for name in &files {
            if name!="manifest.json" {docs.insert(name.clone(),read_text(&root,&directory,name,MAX_DOC)?);}
        }
        if names(&root,&directory)?!=files { return Err(invalid("Package entries changed while reading.")); }
        let digest=hash(&manifest_json,&docs);
        let snapshot=Self{manifest_json,docs,digest};
        snapshot.validate()?;
        Ok(snapshot)
    }
    pub fn validate(&self)->Result<manifest::Manifest> {self.validate_inner(false)}
    pub(super) fn validate_stored(&self)->Result<manifest::Manifest>{self.validate_inner(true)}
    #[cfg(test)]
    pub(super) fn retired_fixture(raw:String)->Self{
        let docs=BTreeMap::new();let digest=hash(&raw,&docs);
        Self{manifest_json:raw,docs,digest}
    }
    fn validate_inner(&self,stored:bool)->Result<manifest::Manifest>{
        let m=if stored{manifest::parse_stored(&self.manifest_json)?}else{manifest::parse(&self.manifest_json)?};
        if self.docs.len()>2 || (self.docs.contains_key("LICENSE")&&self.docs.contains_key("LICENSE.txt"))
            || self.docs.iter().any(|(k,v)| k=="manifest.json" || !ALLOWED.contains(&k.as_str()) ||
                v.len()>MAX_DOC || v.contains('\0')) {
            return Err(invalid("Invalid saved package documentation."));
        }
        if self.digest!=hash(&self.manifest_json,&self.docs) {
            return Err(invalid("Saved extension digest mismatch."));
        }
        Ok(m)
    }
}

#[cfg(windows)]
mod windows {
    use super::*;
    use std::{ffi::{c_void,OsString},os::windows::{ffi::OsStringExt,io::AsRawHandle}};
    // Minimal Win32 handle checks without new dependencies or enabling broad
    // filesystem APIs. Values are from the stable kernel32 ABI.
    #[repr(C)]
    struct FileInfo {
        file_attributes:u32, creation:[u32;2], access:[u32;2], write:[u32;2],
        volume_serial:u32, size_high:u32, size_low:u32, links:u32, index_high:u32,index_low:u32,
    }
    #[link(name="kernel32")]
    extern "system" {
        fn GetFinalPathNameByHandleW(handle:*mut c_void,out:*mut u16,len:u32,flags:u32)->u32;
        fn GetFileInformationByHandle(handle:*mut c_void, info:*mut FileInfo)->i32;
    }
    pub(super) fn check_handle(file:&File,expected:&Path,regular:bool)->Result<()> {
        let mut buffer=vec![0_u16;32768];
        // SAFETY: file owns a valid handle, buffer is writable for the exact
        // supplied capacity, and the returned count is checked before slicing.
        let count=unsafe{GetFinalPathNameByHandleW(file.as_raw_handle(),buffer.as_mut_ptr(),buffer.len() as u32,0)};
        if count==0 || count as usize>=buffer.len() {
            return Err(invalid("Cannot verify opened package path."));
        }
        let actual=PathBuf::from(OsString::from_wide(&buffer[..count as usize]));
        if actual!=expected { return Err(invalid("Opened package path does not match expected directory or file.")); }
        let mut info=std::mem::MaybeUninit::<FileInfo>::uninit();
        // SAFETY: kernel32 fills exactly FileInfo on a successful result.
        if unsafe{GetFileInformationByHandle(file.as_raw_handle(),info.as_mut_ptr())}==0 {
            return Err(invalid("Cannot verify opened package identity."));
        }
        let info=unsafe{info.assume_init()};
        if info.file_attributes&0x400!=0 || (regular && info.links!=1) {
            return Err(invalid("Reparse points and linked files are forbidden."));
        }
        Ok(())
    }
}


#[cfg(all(test,unix))]
mod ancestor_tests {
    use super::*;
    use std::os::unix::fs::symlink;

    #[test]
    fn opened_directory_rejects_intermediate_symlink_even_after_prior_validation() {
        let temp=tempfile::tempdir().unwrap();
        let root=fs::canonicalize(temp.path()).unwrap();
        let parent=root.join("selected");
        let source=parent.join("package");
        fs::create_dir_all(&source).unwrap();
        let prior=source_path(&source).unwrap();
        assert_eq!(prior,source);
        assert!(opened_directory(&prior).is_ok());

        // Simulate the exact race: after the first canonicalization, move
        // the original ancestor and substitute an intermediate symlink.
        // The final package directory itself is still a real directory,
        // so final-component O_NOFOLLOW alone would accept it.
        let replacement=root.join("replacement");
        fs::rename(&parent,&replacement).unwrap();
        symlink(&replacement,&parent).unwrap();
        assert!(fs::symlink_metadata(&prior).unwrap().is_dir());
        assert!(opened_directory(&prior).is_err());
        assert!(opened_directory(&replacement.join("package")).is_ok());
    }
}
