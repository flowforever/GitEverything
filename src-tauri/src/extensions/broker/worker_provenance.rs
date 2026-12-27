//! Passive bundled-worker provenance contract. Nothing here launches a
//! process, loads an executable, exposes a path/handle to a guest, or grants
//! readiness. Actual signed deployment metadata is currently absent.
use super::git_identity::ExactDirectory;
use crate::extensions::worker_readiness::{REQUEST_MAGIC, RESPONSE_MAGIC, WORKER_ABI};
use ring::digest;
use serde::{Deserialize, Serialize};
use std::{fs::{self, File}, io::{Read, Seek, SeekFrom}, path::Path, time::SystemTime};

const WORKER_VERSION: &str = "0.1.0";
const MAX_MANIFEST: usize = 16 * 1024;
const MAX_BINARY: u64 = 256 * 1024 * 1024;
const MAX_HEADER: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ProvenanceError {
    SigningMetadataUnavailable,
    UnsupportedTarget,
    ManifestMismatch,
    BundleMismatch,
    PathMismatch,
    FileIdentityMismatch,
    BinaryMismatch,
    InvalidHeader,
}
type Result<T> = std::result::Result<T, ProvenanceError>;

/// Production remains closed. There is no signed installed-worker record in
/// the current bundle, no pinned worker lockfile, and no platform signature
/// verifier. No env override, caller path, test key, or renderer-supplied
/// "verified" boolean can create this authority.
pub(crate) fn require_installed_worker_provenance() -> Result<()> {
    Err(ProvenanceError::SigningMetadataUnavailable)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
enum Platform { Linux, Macos, Windows }
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Arch { X86_64, Aarch64 }
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Target { platform: Platform, arch: Arch }
impl Target {
    fn current() -> Result<Self> {
        let platform=match std::env::consts::OS {
            "linux"=>Platform::Linux, "macos"=>Platform::Macos, "windows"=>Platform::Windows,
            _=>return Err(ProvenanceError::UnsupportedTarget),
        };
        let arch=match std::env::consts::ARCH {
            "x86_64"=>Arch::X86_64, "aarch64"=>Arch::Aarch64,
            _=>return Err(ProvenanceError::UnsupportedTarget),
        };
        Ok(Self{platform,arch})
    }
    // Fixed, per-architecture filename under the trusted app resource root.
    // A future universal macOS bundle can contain these two thin workers;
    // no ad-hoc fat binary selection or PATH lookup is supported.
    fn filename(self)->&'static str {
        match (self.platform,self.arch) {
            (Platform::Linux,Arch::X86_64)=>"ge-plugin-host-linux-x86_64",
            (Platform::Linux,Arch::Aarch64)=>"ge-plugin-host-linux-aarch64",
            (Platform::Macos,Arch::X86_64)=>"ge-plugin-host-macos-x86_64",
            (Platform::Macos,Arch::Aarch64)=>"ge-plugin-host-macos-aarch64",
            (Platform::Windows,Arch::X86_64)=>"ge-plugin-host-windows-x86_64.exe",
            (Platform::Windows,Arch::Aarch64)=>"ge-plugin-host-windows-aarch64.exe",
        }
    }
    fn relative(self)->String {format!("workers/{}",self.filename())}
}

/// Private expected values supplied only by the future authenticated
/// app/deployment metadata loader. Current code has NO production constructor
/// or successful loader. Tests construct synthetic pins only within this module.
struct Expected {
    app_identifier: String,
    bundle_version: String,
    source_version: String,
    app_manifest: [u8;32],
    worker_lock: [u8;32],
    worker_manifest: [u8;32],
    target: Target,
}
#[derive(Debug,Clone,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
struct Manifest {
    app_identifier: String,
    bundle_version: String,
    source_version: String,
    app_manifest_sha256: String,
    worker_version: String,
    worker_lock_sha256: String,
    platform: Platform,
    arch: Arch,
    abi: String,
    request_magic: String,
    response_magic: String,
    relative_path: String,
    bytes: u64,
    binary_sha256: String,
}
fn sha(bytes:&[u8])->[u8;32] {
    digest::digest(&digest::SHA256,bytes).as_ref().try_into().expect("SHA-256 width")
}
fn hex(bytes:&[u8])->String {bytes.iter().map(|b|format!("{b:02x}")).collect()}
fn exact_sha(value:&str)->bool {
    value.len()==64 && value.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b))
        && value.bytes().any(|b|b!=b'0')
}
fn bounded_label(value:&str)->bool{
    !value.is_empty() && value.len()<=128 && value.bytes().all(|b|
        b.is_ascii_alphanumeric()||matches!(b,b'.'|b'-'|b'_'|b'+'))
}
fn verify_manifest(expected:&Expected,raw:&[u8])->Result<Manifest>{
    if raw.is_empty()||raw.len()>MAX_MANIFEST||expected.worker_manifest==[0;32]||
        sha(raw)!=expected.worker_manifest {return Err(ProvenanceError::ManifestMismatch);}
    let m:Manifest=serde_json::from_slice(raw).map_err(|_|ProvenanceError::ManifestMismatch)?;
    if expected.target!=Target::current()? || expected.app_manifest==[0;32] ||
        expected.worker_lock==[0;32] || !bounded_label(&expected.app_identifier) ||
        !bounded_label(&expected.bundle_version)||expected.source_version!=env!("CARGO_PKG_VERSION")||
        m.app_identifier!=expected.app_identifier || m.bundle_version!=expected.bundle_version ||
        m.source_version!=expected.source_version || m.app_manifest_sha256!=hex(&expected.app_manifest) ||
        m.worker_version!=WORKER_VERSION || m.worker_lock_sha256!=hex(&expected.worker_lock) ||
        m.platform!=expected.target.platform || m.arch!=expected.target.arch ||
        m.abi!=WORKER_ABI || m.request_magic.as_bytes()!=REQUEST_MAGIC.as_slice() ||
        m.response_magic.as_bytes()!=RESPONSE_MAGIC.as_slice() {return Err(ProvenanceError::BundleMismatch);}
    if m.relative_path!=expected.target.relative(){return Err(ProvenanceError::PathMismatch);}
    if m.bytes==0||m.bytes>MAX_BINARY||!exact_sha(&m.binary_sha256){return Err(ProvenanceError::BinaryMismatch);}
    Ok(m)
}

fn le16(b:&[u8],at:usize)->Option<u16>{Some(u16::from_le_bytes(b.get(at..at.checked_add(2)?)?.try_into().ok()?))}
fn le32(b:&[u8],at:usize)->Option<u32>{Some(u32::from_le_bytes(b.get(at..at.checked_add(4)?)?.try_into().ok()?))}
/// Conservative header sanity check, not an OS loadability/signature parser.
/// The independently pinned whole executable digest is still mandatory.
fn executable_header(target:Target,bytes:&[u8])->bool{
    match target.platform {
        Platform::Linux=>{
            let machine=match target.arch{Arch::X86_64=>62,Arch::Aarch64=>183};
            bytes.len()>=64 && bytes.get(..7)==Some(&[0x7f,b'E',b'L',b'F',2,1,1][..])
                && matches!(le16(bytes,16),Some(2|3)) && le16(bytes,18)==Some(machine)
                && le32(bytes,20)==Some(1)
        }
        Platform::Macos=>{
            let cpu=match target.arch{Arch::X86_64=>0x01000007,Arch::Aarch64=>0x0100000c};
            bytes.len()>=32 && le32(bytes,0)==Some(0xfeedfacf) &&
                le32(bytes,4)==Some(cpu) && le32(bytes,12)==Some(2)
        }
        Platform::Windows=>{
            if bytes.get(..2)!=Some(&b"MZ"[..]){return false;}
            let Some(at)=le32(bytes,0x3c).map(|v|v as usize) else{return false;};
            if at<64 || at>MAX_HEADER-26 || bytes.get(at..at+4)!=Some(&b"PE\0\0"[..]){return false;}
            let machine=match target.arch{Arch::X86_64=>0x8664,Arch::Aarch64=>0xaa64};
            le16(bytes,at+4)==Some(machine)&&le16(bytes,at+20).is_some_and(|v|v>=2)&&
                le16(bytes,at+22).is_some_and(|v|v&0x0002!=0&&v&0x2000==0)&&
                le16(bytes,at+24)==Some(0x20b)
        }
    }
}

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct Stamp {
    volume: u64,
    identity: [u8;16],
    bytes: u64,
    modified: SystemTime,
}
fn file_error()->ProvenanceError{ProvenanceError::FileIdentityMismatch}
fn bounded_file(meta:&fs::Metadata)->Result<()> {
    if !meta.is_file()||meta.file_type().is_symlink()||meta.len()==0||meta.len()>MAX_BINARY{
        return Err(file_error());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if meta.nlink()!=1||meta.mode()&0o111==0||meta.ino()==0{return Err(file_error());}
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if !non_reparse_attributes(meta.file_attributes()){return Err(file_error());}
    }
    Ok(())
}
#[cfg(unix)]
fn stamp(file:&File)->Result<Stamp>{
    use std::os::unix::fs::MetadataExt;
    let meta=file.metadata().map_err(|_|file_error())?;bounded_file(&meta)?;
    let mut identity=[0u8;16];identity[..8].copy_from_slice(&meta.ino().to_be_bytes());
    Ok(Stamp{volume:meta.dev(),identity,bytes:meta.len(),modified:meta.modified().map_err(|_|file_error())?})
}
#[cfg(windows)]
fn non_reparse_attributes(attributes:u32)->bool {attributes&0x400==0}
#[cfg(windows)]
fn stamp(file:&File)->Result<Stamp>{
    use std::{ffi::c_void,mem::{size_of,MaybeUninit},os::windows::io::AsRawHandle};
    use windows_sys::Win32::Storage::FileSystem::{FILE_ID_INFO,FileIdInfo,FILE_STANDARD_INFO,FileStandardInfo,GetFileInformationByHandleEx};
    let meta=file.metadata().map_err(|_|file_error())?;bounded_file(&meta)?;
    let mut id=MaybeUninit::<FILE_ID_INFO>::uninit();
    let mut standard=MaybeUninit::<FILE_STANDARD_INFO>::uninit();
    // SAFETY: both buffers are exact typed writable storage and the File owns
    // its borrowed handle. Inspect initialized bytes only following success.
    if unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileIdInfo,id.as_mut_ptr().cast::<c_void>(),size_of::<FILE_ID_INFO>() as u32)}==0||
        unsafe{GetFileInformationByHandleEx(file.as_raw_handle(),FileStandardInfo,standard.as_mut_ptr().cast::<c_void>(),size_of::<FILE_STANDARD_INFO>() as u32)}==0{
        return Err(file_error());
    }
    let id=unsafe{id.assume_init()};
    let standard=unsafe{standard.assume_init()};
    if id.VolumeSerialNumber==0||id.FileId.Identifier==[0;16]||standard.NumberOfLinks!=1{return Err(file_error());}
    Ok(Stamp{volume:id.VolumeSerialNumber,identity:id.FileId.Identifier,bytes:meta.len(),
        modified:meta.modified().map_err(|_|file_error())?})
}
fn open_worker(parent:&ExactDirectory,target:Target)->Result<File>{
    parent.verify().map_err(|_|file_error())?;
    let name=target.filename(); // fixed native string, not metadata input
    let path=parent.path().join(name);
    bounded_file(&fs::symlink_metadata(&path).map_err(|_|file_error())?)?;
    #[cfg(unix)]
    let file={
        use std::{ffi::CString,os::fd::{AsRawFd,FromRawFd}};
        let name=CString::new(name).map_err(|_|file_error())?;
        // SAFETY: one fixed name relative to the held parent; no traversal.
        let fd=unsafe{libc::openat(parent.held_file().as_raw_fd(),name.as_ptr(),
            libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC)};
        if fd<0{return Err(file_error());}
        unsafe{File::from_raw_fd(fd)}
    };
    #[cfg(windows)]
    let file={
        use std::{fs::OpenOptions,os::windows::fs::OpenOptionsExt};
        use windows_sys::Win32::Storage::FileSystem::{FILE_FLAG_OPEN_REPARSE_POINT,
            FILE_SHARE_READ,FILE_SHARE_WRITE,FILE_SHARE_DELETE};
        let f=OpenOptions::new().read(true).custom_flags(FILE_FLAG_OPEN_REPARSE_POINT)
            .share_mode(FILE_SHARE_READ|FILE_SHARE_WRITE|FILE_SHARE_DELETE)
            .open(&path).map_err(|_|file_error())?;
        super::git_identity::check_handle_path(&f,&path).map_err(|_|file_error())?;
        f
    };
    stamp(&file)?;
    parent.verify().map_err(|_|file_error())?;
    Ok(file)
}
fn verify_bytes(file:&mut File,expected_stamp:Stamp,target:Target,m:&Manifest)->Result<()> {
    if stamp(file)?!=expected_stamp||expected_stamp.bytes!=m.bytes{return Err(ProvenanceError::BinaryMismatch);}
    file.seek(SeekFrom::Start(0)).map_err(|_|file_error())?;
    let mut hash=digest::Context::new(&digest::SHA256);
    let mut header=Vec::with_capacity(MAX_HEADER);
    let mut total=0u64;
    let mut buf=[0u8;64*1024];
    loop {
        let n=file.read(&mut buf).map_err(|_|file_error())?;
        if n==0{break;}
        total=total.checked_add(n as u64).ok_or(ProvenanceError::BinaryMismatch)?;
        if total>m.bytes||total>MAX_BINARY{return Err(ProvenanceError::BinaryMismatch);}
        if header.len()<MAX_HEADER {
            let take=n.min(MAX_HEADER-header.len());header.extend_from_slice(&buf[..take]);
        }
        hash.update(&buf[..n]);
    }
    if total!=m.bytes||hex(hash.finish().as_ref())!=m.binary_sha256{return Err(ProvenanceError::BinaryMismatch);}
    if !executable_header(target,&header){return Err(ProvenanceError::InvalidHeader);}
    if stamp(file)?!=expected_stamp{return Err(file_error());}
    Ok(())
}

/// Internal byte/layout verification candidate, NOT a signed executable
/// lease. No getters or serialization; no actual production caller.
struct VerifiedCandidate {
    root: ExactDirectory,
    parent: ExactDirectory,
    file: File,
    file_stamp: Stamp,
    target: Target,
    manifest: Manifest,
}
impl VerifiedCandidate {
    fn recheck(&mut self)->Result<()> {
        self.root.verify().map_err(|_|file_error())?;
        self.parent.verify().map_err(|_|file_error())?;
        let current=open_worker(&self.parent,self.target)?;
        if stamp(&current)?!=self.file_stamp{return Err(file_error());}
        verify_bytes(&mut self.file,self.file_stamp,self.target,&self.manifest)?;
        let current=open_worker(&self.parent,self.target)?;
        if stamp(&current)?!=self.file_stamp{return Err(file_error());}
        self.root.verify().map_err(|_|file_error())?;
        self.parent.verify().map_err(|_|file_error())
    }
}
fn verify_contract(root:&Path,expected:&Expected,raw_manifest:&[u8])->Result<VerifiedCandidate>{
    let manifest=verify_manifest(expected,raw_manifest)?;
    // root is a future authenticated app installation/resource resolver,
    // never a user/guest path. Currently only unit fixtures reach this code.
    let root=ExactDirectory::capture(root).map_err(|_|ProvenanceError::PathMismatch)?;
    let parent=ExactDirectory::capture(&root.path().join("workers")).map_err(|_|ProvenanceError::PathMismatch)?;
    let file=open_worker(&parent,expected.target)?;
    let file_stamp=stamp(&file)?;
    let mut verified=VerifiedCandidate{root,parent,file,file_stamp,target:expected.target,manifest};
    verified.recheck()?;
    Ok(verified)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    fn header(target:Target)->Vec<u8>{
        // These are deliberately NOT runnable binaries: only synthetic
        // architecture-header bytes for the passive verifier.
        let mut b=vec![0u8;128];
        match target.platform {
            Platform::Linux=>{
                b[..7].copy_from_slice(&[0x7f,b'E',b'L',b'F',2,1,1]);
                b[16..18].copy_from_slice(&2u16.to_le_bytes());
                let machine:u16=match target.arch{Arch::X86_64=>62,Arch::Aarch64=>183};
                b[18..20].copy_from_slice(&machine.to_le_bytes());
                b[20..24].copy_from_slice(&1u32.to_le_bytes());
            }
            Platform::Macos=>{
                b[..4].copy_from_slice(&0xfeedfacfu32.to_le_bytes());
                let cpu:u32=match target.arch{Arch::X86_64=>0x01000007,Arch::Aarch64=>0x0100000c};
                b[4..8].copy_from_slice(&cpu.to_le_bytes());b[12..16].copy_from_slice(&2u32.to_le_bytes());
            }
            Platform::Windows=>{
                b[..2].copy_from_slice(b"MZ");b[60..64].copy_from_slice(&64u32.to_le_bytes());
                b[64..68].copy_from_slice(&[b'P',b'E',0,0]);
                let machine:u16=match target.arch{Arch::X86_64=>0x8664,Arch::Aarch64=>0xaa64};
                b[68..70].copy_from_slice(&machine.to_le_bytes());
                b[84..86].copy_from_slice(&2u16.to_le_bytes());
                b[86..88].copy_from_slice(&2u16.to_le_bytes());
                b[88..90].copy_from_slice(&0x20bu16.to_le_bytes());
            }
        }
        b
    }
    fn write_worker(path:&Path,bytes:&[u8]){
        fs::write(path,bytes).unwrap();
        #[cfg(unix)] {
            use std::os::unix::fs::PermissionsExt;
            fs::set_permissions(path,fs::Permissions::from_mode(0o700)).unwrap();
        }
    }
    fn seal(expected:&mut Expected,manifest:&Manifest)->Vec<u8>{
        let raw=serde_json::to_vec(manifest).unwrap();expected.worker_manifest=sha(&raw);raw
    }
    fn fixture()->(tempfile::TempDir,PathBuf,Expected,Manifest,Vec<u8>){
        let temp=tempfile::tempdir().unwrap();let root=fs::canonicalize(temp.path()).unwrap();
        let target=Target::current().unwrap();let parent=root.join("workers");fs::create_dir(&parent).unwrap();
        let bytes=header(target);write_worker(&parent.join(target.filename()),&bytes);
        let expected=Expected{app_identifier:"synthetic.app".into(),bundle_version:"3.28.1".into(),
            source_version:env!("CARGO_PKG_VERSION").into(),app_manifest:[1;32],worker_lock:[2;32],
            worker_manifest:[0;32],target};
        let manifest=Manifest{app_identifier:expected.app_identifier.clone(),bundle_version:expected.bundle_version.clone(),
            source_version:expected.source_version.clone(),app_manifest_sha256:hex(&expected.app_manifest),
            worker_version:WORKER_VERSION.into(),worker_lock_sha256:hex(&expected.worker_lock),
            platform:target.platform,arch:target.arch,abi:WORKER_ABI.into(),request_magic:"GEWASM1Q".into(),
            response_magic:"GEWASM1R".into(),relative_path:target.relative(),
            bytes:bytes.len() as u64,binary_sha256:hex(&sha(&bytes))};
        (temp,root,expected,manifest,bytes)
    }
    #[test]
    fn production_provenance_always_denied_without_authenticated_platform_deployment(){
        assert_eq!(require_installed_worker_provenance(),Err(ProvenanceError::SigningMetadataUnavailable));
        assert!(include_str!("../../../../plugin-host/Cargo.toml").contains(r#"version = "0.1.0""#));
        assert_eq!(WORKER_ABI,"1.0.0");
    }
    #[test]
    fn synthetic_exact_metadata_header_digest_path_and_retained_file_verify_without_execution(){
        let (_temp,root,mut pins,manifest,_bytes)=fixture();let raw=seal(&mut pins,&manifest);
        let mut candidate=verify_contract(&root,&pins,&raw).unwrap();candidate.recheck().unwrap();
        // Contract success is not production provenance.
        assert_eq!(require_installed_worker_provenance(),Err(ProvenanceError::SigningMetadataUnavailable));
    }
    #[test]
    fn manifest_digest_and_all_version_identity_protocol_target_bindings_fail_closed(){
        let (_temp,root,mut pins,manifest,_bytes)=fixture();let raw=seal(&mut pins,&manifest);
        let mut altered=raw.clone();altered.push(b' ');
        assert_eq!(verify_contract(&root,&pins,&altered).err(),Some(ProvenanceError::ManifestMismatch));
        let mut variants=Vec::new();
        let mut m=manifest.clone();m.app_identifier="foreign.app".into();variants.push(m);
        let mut m=manifest.clone();m.bundle_version="9.9.9".into();variants.push(m);
        let mut m=manifest.clone();m.source_version="9.9.9".into();variants.push(m);
        let mut m=manifest.clone();m.app_manifest_sha256="f".repeat(64);variants.push(m);
        let mut m=manifest.clone();m.worker_version="9.9.9".into();variants.push(m);
        let mut m=manifest.clone();m.worker_lock_sha256="f".repeat(64);variants.push(m);
        let mut m=manifest.clone();m.platform=if m.platform==Platform::Linux{Platform::Windows}else{Platform::Linux};variants.push(m);
        let mut m=manifest.clone();m.arch=if m.arch==Arch::X86_64{Arch::Aarch64}else{Arch::X86_64};variants.push(m);
        let mut m=manifest.clone();m.abi="9.9.9".into();variants.push(m);
        let mut m=manifest.clone();m.request_magic="OTHERREQ".into();variants.push(m);
        let mut m=manifest.clone();m.response_magic="OTHERRES".into();variants.push(m);
        for m in variants{
            let raw=seal(&mut pins,&m);
            assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::BundleMismatch));
        }
        let raw=seal(&mut pins,&manifest);pins.worker_lock=[0;32];
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::BundleMismatch));
    }
    #[test]
    fn metadata_cannot_select_traversal_absolute_paths_or_another_worker_or_wrong_bytes(){
        let (_temp,root,mut pins,manifest,_bytes)=fixture();
        for path in ["../worker","/tmp/ge-plugin-host","workers/../ge-plugin-host","workers/foreign.exe","C:\\worker.exe"]{
            let mut m=manifest.clone();m.relative_path=path.into();let raw=seal(&mut pins,&m);
            assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::PathMismatch));
        }
        let mut m=manifest.clone();m.binary_sha256="f".repeat(64);let raw=seal(&mut pins,&m);
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::BinaryMismatch));
        let mut m=manifest.clone();m.bytes+=1;let raw=seal(&mut pins,&m);
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::BinaryMismatch));
        let mut m=manifest.clone();m.bytes=MAX_BINARY+1;let raw=seal(&mut pins,&m);
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::BinaryMismatch));
    }
    #[test]
    fn actual_header_arch_and_platform_cannot_be_overridden_by_matching_synthetic_hash(){
        let (_temp,root,mut pins,mut m,_bytes)=fixture();
        let other=Target{platform:pins.target.platform,arch:if pins.target.arch==Arch::X86_64{Arch::Aarch64}else{Arch::X86_64}};
        let path=root.join("workers").join(pins.target.filename());
        let wrong=header(other);write_worker(&path,&wrong);m.binary_sha256=hex(&sha(&wrong));let raw=seal(&mut pins,&m);
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::InvalidHeader));
        let other=Target{platform:if pins.target.platform==Platform::Linux{Platform::Windows}else{Platform::Linux},arch:pins.target.arch};
        let wrong=header(other);write_worker(&path,&wrong);m.binary_sha256=hex(&sha(&wrong));let raw=seal(&mut pins,&m);
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::InvalidHeader));
    }
    #[test]
    fn retained_file_identity_rejects_same_path_same_bytes_replacement(){
        let (_temp,root,mut pins,manifest,bytes)=fixture();let raw=seal(&mut pins,&manifest);
        let mut candidate=verify_contract(&root,&pins,&raw).unwrap();
        let path=root.join("workers").join(pins.target.filename());
        fs::rename(&path,root.join("moved-worker")).unwrap();write_worker(&path,&bytes);
        assert_eq!(sha(&fs::read(&path).unwrap()),sha(&bytes));
        assert_eq!(candidate.recheck(),Err(ProvenanceError::FileIdentityMismatch));
    }
    #[test]
    fn retained_file_recheck_rejects_in_place_mutation_and_hardlinks(){
        let (_temp,root,mut pins,manifest,mut bytes)=fixture();let raw=seal(&mut pins,&manifest);
        let mut candidate=verify_contract(&root,&pins,&raw).unwrap();
        let path=root.join("workers").join(pins.target.filename());
        bytes[127]^=1;write_worker(&path,&bytes);assert!(candidate.recheck().is_err());drop(candidate);
        bytes[127]^=1;write_worker(&path,&bytes);
        fs::hard_link(&path,root.join("linked-worker")).unwrap();
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::FileIdentityMismatch));
    }
    #[cfg(unix)]
    #[test]
    fn final_symlink_and_redirected_worker_parent_are_denied_even_for_exact_bytes(){
        use std::os::unix::fs::symlink;
        let (_temp,root,mut pins,manifest,_bytes)=fixture();let raw=seal(&mut pins,&manifest);
        let path=root.join("workers").join(pins.target.filename());
        let outside=root.join("outside");fs::rename(&path,&outside).unwrap();symlink(&outside,&path).unwrap();
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::FileIdentityMismatch));
        fs::remove_file(&path).unwrap();fs::rename(&outside,&path).unwrap();
        fs::rename(root.join("workers"),root.join("moved-workers")).unwrap();
        symlink(root.join("moved-workers"),root.join("workers")).unwrap();
        assert_eq!(verify_contract(&root,&pins,&raw).err(),Some(ProvenanceError::PathMismatch));
    }
    #[cfg(windows)]
    #[test]
    fn reparse_attribute_policy_refuses_even_regular_looking_file(){
        assert!(non_reparse_attributes(0x80));assert!(!non_reparse_attributes(0x400|0x80));
        assert!(!non_reparse_attributes(0x400|0x10));
    }
}
