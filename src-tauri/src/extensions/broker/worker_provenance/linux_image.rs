//! Linux authenticated immutable image staging. No exec, fd export, path
//! selection, privilege or process policy changes. A sealed image is NOT a
//! launch permit: the dynamic loader and OS containment remain unverified.
use super::*;
mod static_elf;
mod supervisor;
use std::{io::Write, os::{fd::{AsRawFd, FromRawFd},unix::fs::MetadataExt}};

// Linux UAPI include/uapi/linux/{memfd,fcntl}.h. Explicit flags rather than
// legacy implicit executable memfds. If a kernel/admin policy refuses the
// requested kind, fail closed; never change vm.memfd_noexec or try a fallback.
const MFD_EXEC:u32=0x0010;
const MFD_NOEXEC_SEAL:u32=0x0008;
const F_SEAL_EXEC:i32=0x0020;
const F_SEAL_FUTURE_WRITE:i32=0x0010;
const REQUIRED_SEALS:i32=libc::F_SEAL_SEAL|libc::F_SEAL_SHRINK|libc::F_SEAL_GROW|
    libc::F_SEAL_WRITE|F_SEAL_FUTURE_WRITE|F_SEAL_EXEC;

fn unavailable()->ProvenanceError{ProvenanceError::SealedImageUnavailable}
fn create(kind:u32)->Result<File>{
    // Fixed anonymous object only; no filesystem name or caller-controlled
    // path and no executable bytes accepted by the diagnostic probe.
    let fd=unsafe{libc::memfd_create(c"ge-worker-image".as_ptr(),
        libc::MFD_CLOEXEC|libc::MFD_ALLOW_SEALING|kind)};
    if fd<0{return Err(unavailable());}
    // On success memfd_create returned a fresh owned descriptor.
    Ok(unsafe{File::from_raw_fd(fd)})
}
fn exact_mode(file:&File,mode:u32)->Result<()>{
    if unsafe{libc::fchmod(file.as_raw_fd(),mode as libc::mode_t)}!=0{
        return Err(unavailable());
    }
    Ok(())
}
fn lock_image(file:&File)->Result<()>{
    if unsafe{libc::fcntl(file.as_raw_fd(),libc::F_ADD_SEALS,REQUIRED_SEALS)}!=0{
        return Err(unavailable());
    }
    Ok(())
}
fn check_kernel(file:&File,mode:u32,bytes:u64)->Result<()>{
    let md=file.metadata().map_err(|_|unavailable())?;
    if !md.is_file()||md.nlink()!=0||md.uid()!=unsafe{libc::geteuid()}||
        md.mode()&0o7777!=mode||md.len()!=bytes{
        return Err(unavailable());
    }
    let fd=file.as_raw_fd();
    let flags=unsafe{libc::fcntl(fd,libc::F_GETFD)};
    let seals=unsafe{libc::fcntl(fd,libc::F_GET_SEALS)};
    if flags<0||flags&libc::FD_CLOEXEC==0||seals!=REQUIRED_SEALS{
        return Err(unavailable());
    }
    Ok(())
}
fn read_exact_hash(file:&mut File,bytes:u64)->Result<[u8;32]>{
    file.seek(SeekFrom::Start(0)).map_err(|_|unavailable())?;
    let mut hash=digest::Context::new(&digest::SHA256);
    let mut buf=[0u8;65536];let mut count=0u64;
    loop{
        let n=file.read(&mut buf).map_err(|_|unavailable())?;
        if n==0{break;}
        count=count.checked_add(n as u64).ok_or(unavailable())?;
        if count>bytes||count>MAX_BINARY{return Err(unavailable());}
        hash.update(&buf[..n]);
    }
    if count!=bytes{return Err(unavailable());}
    Ok(hash.finish().as_ref().try_into().expect("SHA-256 width"))
}
/// Own the exact authenticated original identity and the immutable staged
/// image. There is no raw descriptor accessor, Clone, serialization or launch
/// method. The original must still revalidate immediately before any future
/// authorized launch; the anonymous bytes are not substitute trust.
pub(super) struct SealedCandidate{
    source:AuthenticatedDeploymentCandidate,
    image:File,
    retired:bool,
}
impl SealedCandidate{
    pub(super) fn recheck(&mut self)->Result<()>{
        if self.retired{return Err(ProvenanceError::FileIdentityMismatch);}
        let result=self.recheck_inner();
        if result.is_err(){self.retired=true;}
        result
    }
    fn recheck_inner(&mut self)->Result<()>{
        self.source.recheck()?;
        let manifest=&self.source.worker.manifest;
        check_kernel(&self.image,0o500,manifest.bytes)?;
        if hex(&read_exact_hash(&mut self.image,manifest.bytes)?)!=manifest.binary_sha256{
            return Err(ProvenanceError::BinaryMismatch);
        }
        check_kernel(&self.image,0o500,manifest.bytes)?;
        self.source.recheck()
    }

    /// Conservative self-contained image profile. This does not prove a
    /// loader cannot be invoked by the program later, and is never a launch
    /// grant. Existing dynamically linked reviewed worker must be denied.
    pub(super) fn inspect_static_shape(&mut self)->Result<()>{
        self.recheck()?;
        let page=unsafe{libc::sysconf(libc::_SC_PAGESIZE)};
        let result=if page>0{static_elf::inspect(&mut self.image,self.source.worker.manifest.bytes,
            self.source.worker.target.arch,page as u64)}else{Err(ProvenanceError::StaticImageProfileUnavailable)};
        if result.is_err(){self.retired=true;return result;}
        self.recheck()
    }

    #[cfg(test)]
    pub(super) fn test_drop_closes(self){
        let fd=self.image.as_raw_fd();
        let md=self.image.metadata().unwrap();
        let identity=(md.dev(),md.ino());
        drop(self);
        let mut current:libc::stat=unsafe{std::mem::zeroed()};
        // Read-only check. Parallel libtests may reuse a closed descriptor
        // number; only retention of the exact anonymous inode is failure.
        if unsafe{libc::fstat(fd,&mut current)}==0{
            assert_ne!((current.st_dev as u64,current.st_ino as u64),identity);
        }else{
            assert_eq!(std::io::Error::last_os_error().raw_os_error(),Some(libc::EBADF));
        }
    }

    #[cfg(test)]
    pub(super) fn test_mutation_denials(&mut self,expected:&[u8]){
        prove_mutation_denied(&self.image,false,expected.len() as u64).unwrap();
        assert_eq!(read_exact_hash(&mut self.image,expected.len() as u64).unwrap(),sha(expected));
        check_kernel(&self.image,0o500,expected.len() as u64).unwrap();
    }
}

/// Private consumer of an already authenticated held worker, never a caller
/// path/digest. Stream at most MAX_BINARY of retained bytes, check exact signed
/// digest, seal and independently rehash the staged file. Detect original
/// replacement before and after copying. There is no production issuer for
/// AuthenticatedDeploymentCandidate at present.
fn stage_image(source:&mut AuthenticatedDeploymentCandidate)->Result<File>{
    source.recheck()?;
    let bytes=source.worker.manifest.bytes;
    if bytes==0||bytes>MAX_BINARY{return Err(ProvenanceError::BinaryMismatch);}
    let mut image=create(MFD_EXEC)?;
    // Restrict access prior to copying, with no executable bits initially.
    // No file is ever made accessible by a public name.
    exact_mode(&image,0o600)?;
    source.worker.file.seek(SeekFrom::Start(0)).map_err(|_|file_error())?;
    let mut hash=digest::Context::new(&digest::SHA256);
    let mut buffer=[0;65536];let mut total=0u64;
    loop{
        let n=source.worker.file.read(&mut buffer).map_err(|_|file_error())?;
        if n==0{break;}
        total=total.checked_add(n as u64).ok_or(ProvenanceError::BinaryMismatch)?;
        if total>bytes||total>MAX_BINARY{return Err(ProvenanceError::BinaryMismatch);}
        image.write_all(&buffer[..n]).map_err(|_|unavailable())?;
        hash.update(&buffer[..n]);
    }
    if total!=bytes||hex(hash.finish().as_ref())!=source.worker.manifest.binary_sha256{
        return Err(ProvenanceError::BinaryMismatch);
    }
    source.recheck()?;
    exact_mode(&image,0o500)?;
    lock_image(&image)?;
    check_kernel(&image,0o500,bytes)?;
    Ok(image)
}
pub(super) fn stage(mut source:AuthenticatedDeploymentCandidate)->Result<SealedCandidate>{
    let image=stage_image(&mut source)?;
    let mut prepared=SealedCandidate{source,image,retired:false};
    prepared.recheck()?;
    Ok(prepared)
}


/// A real invocation trust session must retain its independently protected
/// CAS/owner state and original held candidate. This stage borrows that exact
/// candidate instead of taking it out of trust. A separate immutable image
/// is held with its original opaque candidate identity, never a launch grant.
/// No raw fd, transfer into PreparedTransport, or constructor from bytes/path.
#[cfg(target_arch="x86_64")]
pub(in crate::extensions::broker) struct TrustBoundStagedImage{
    source:WorkerReleaseIdentity,image:File,retired:bool,
}
#[cfg(target_arch="x86_64")]
impl TrustBoundStagedImage{
    pub(super) fn stage(source:&mut AuthenticatedDeploymentCandidate)->Result<Self>{
        let identity=source.rechecked_release_identity()?;
        let image=stage_image(source)?;
        let mut stage=Self{source:identity,image,retired:false};
        stage.recheck(source)?;Ok(stage)
    }
    pub(super) fn recheck(&mut self,source:&mut AuthenticatedDeploymentCandidate)->Result<()>{
        if self.retired{return Err(ProvenanceError::FileIdentityMismatch);}
        let result=(||{
            if source.rechecked_release_identity()?!=self.source{return Err(ProvenanceError::FileIdentityMismatch);}
            let m=&source.worker.manifest;let bytes=m.bytes;let digest=m.binary_sha256.clone();
            check_kernel(&self.image,0o500,bytes)?;
            if hex(&read_exact_hash(&mut self.image,bytes)?)!=digest{return Err(ProvenanceError::BinaryMismatch);}
            let page=unsafe{libc::sysconf(libc::_SC_PAGESIZE)};
            if page<=0{return Err(ProvenanceError::StaticImageProfileUnavailable);}
            static_elf::inspect(&mut self.image,bytes,source.worker.target.arch,page as u64)?;
            check_kernel(&self.image,0o500,bytes)?;
            if source.rechecked_release_identity()?!=self.source{return Err(ProvenanceError::FileIdentityMismatch);}
            Ok(())
        })();
        if result.is_err(){self.retired=true;}result
    }
    #[cfg(test)]
    pub(super) fn test_drop_closes(self){
        let fd=self.image.as_raw_fd();let md=self.image.metadata().unwrap();let identity=(md.dev(),md.ino());drop(self);
        let mut current:libc::stat=unsafe{std::mem::zeroed()};
        if unsafe{libc::fstat(fd,&mut current)}==0{assert_ne!((current.st_dev as u64,current.st_ino as u64),identity);}
        else{assert_eq!(std::io::Error::last_os_error().raw_os_error(),Some(libc::EBADF));}
    }
}

/// Held authenticated static-image candidate plus a private fresh transport.
/// No descriptor export/launch/permit. The future atomic native launcher
/// must consume this exact owner and independently verify containment and
/// consent, rechecking the source immediately before process creation.
pub(super) struct PreparedTransport {
    sealed: SealedCandidate,
    _pair: supervisor::transport::PrivatePair,
}
impl PreparedTransport {
    pub(super) fn recheck(&mut self)->Result<()> {
        self.sealed.inspect_static_shape()
    }
}
pub(super) fn prepare_private_transport(mut sealed:SealedCandidate)->Result<PreparedTransport> {
    // Refuse the currently deployed dynamic ELF, stale source, or unsupported
    // kernel BEFORE allocating a child transport. The pair is never a grant.
    sealed.inspect_static_shape()?;
    let pair=supervisor::transport::PrivatePair::create()
        .map_err(|_|ProvenanceError::PrivateTransportUnavailable)?;
    let mut pending=PreparedTransport{sealed,_pair:pair};
    pending.recheck()?;
    Ok(pending)
}
#[cfg(test)]
pub(super) fn test_static_fixture(arch:Arch)->Vec<u8>{
    static_elf::tests::fixture(arch)
}

fn denied(rc:libc::c_int)->Result<()>{
    if rc==-1&&std::io::Error::last_os_error().raw_os_error()==Some(libc::EPERM){Ok(())}
    else{Err(unavailable())}
}
fn prove_mutation_denied(file:&File,noexec:bool,bytes:u64)->Result<()>{
    let fd=file.as_raw_fd();
    let one=[0u8;1];
    // Check actual write/resize denial on the same held inode. Never write
    // to a named worker or user file.
    let wrote=unsafe{libc::pwrite(fd,one.as_ptr().cast(),1,0)};
    if wrote!=-1||std::io::Error::last_os_error().raw_os_error()!=Some(libc::EPERM){return Err(unavailable());}
    denied(unsafe{libc::ftruncate(fd,0)})?;
    denied(unsafe{libc::ftruncate(fd,(bytes+1) as libc::off_t)})?;
    denied(unsafe{libc::fchmod(fd,if noexec{0o700}else{0o600})})?;
    // A shared writable mapping must fail, including on this writable open
    // description. Private copy-on-write mappings aren't persistence.
    let mapping=unsafe{libc::mmap(std::ptr::null_mut(),bytes as usize,
        libc::PROT_READ|libc::PROT_WRITE,libc::MAP_SHARED,fd,0)};
    if mapping!=libc::MAP_FAILED{
        unsafe{libc::munmap(mapping,bytes as usize);};
        return Err(unavailable());
    }
    if std::io::Error::last_os_error().raw_os_error()!=Some(libc::EPERM){return Err(unavailable());}
    Ok(())
}

/// Actual no-exec capability diagnostic on fixed non-executable bytes only.
/// No source file, worker, arbitrary input, launch, or privilege changes. The
/// descriptor closes by RAII on every path; an absent capability denies.
pub(super) fn probe_noexec()->Result<()>{
    const DATA:&[u8]=b"fixed synthetic no-exec image probe";
    let mut image=create(MFD_NOEXEC_SEAL)?;
    exact_mode(&image,0o600)?;
    image.write_all(DATA).map_err(|_|unavailable())?;
    lock_image(&image)?;
    check_kernel(&image,0o600,DATA.len() as u64)?;
    prove_mutation_denied(&image,true,DATA.len() as u64)?;
    if read_exact_hash(&mut image,DATA.len() as u64)?!=sha(DATA){return Err(unavailable());}
    check_kernel(&image,0o600,DATA.len() as u64)
}
