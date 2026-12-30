//! Darwin Unix-domain connection-origin observation. Require kernel peer
//! audit token (not PID fallback), same effective credentials, stable
//! process start identity, dynamically validated Security.framework guest
//! from that exact audit token, and retained expected signed file digest.
//! LOCAL_PEERTOKEN identifies the connection origin, NOT per-message sender
//! after descriptor transfer. No production companion endpoint/authority.
#![cfg(target_os="macos")]
mod worker_sandbox;
use super::git_identity::ExactDirectory;
use ring::digest;
use std::{ffi::{c_void,OsString},fs::{self,File},io::{self,Read,Write,Seek,SeekFrom},
    mem::{size_of,MaybeUninit},os::{fd::{AsRawFd,FromRawFd},unix::{ffi::{OsStrExt,OsStringExt},fs::{FileTypeExt,MetadataExt,PermissionsExt},net::{UnixListener,UnixStream}}},
    path::{Path,PathBuf},ptr,time::{Duration,Instant,SystemTime}};
const MAX_IMAGE:u64=256*1024*1024;
const WALL:Duration=Duration::from_secs(10);
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Error{Denied,Unavailable,IdentityChanged,SignatureInvalid,Expired,Closed}
type Result<T>=std::result::Result<T,Error>;

// Public CoreFoundation/Security C APIs, no private task ports, csops,
// debugger entitlement, process manipulation or signature-policy changes.
// Opaque CF objects are retained/released exactly once.
type Cf=*const c_void;
#[link(name="CoreFoundation",kind="framework")]
extern "C"{
    fn CFRelease(object:Cf);
    fn CFDataCreate(allocator:Cf,bytes:*const u8,length:isize)->Cf;
    fn CFDataGetLength(data:Cf)->isize;
    fn CFDataGetBytePtr(data:Cf)->*const u8;
    fn CFDataGetTypeID()->usize;
    fn CFGetTypeID(object:Cf)->usize;
    fn CFDictionaryCreate(allocator:Cf,keys:*const Cf,values:*const Cf,count:isize,key_callbacks:*const c_void,value_callbacks:*const c_void)->Cf;
    fn CFDictionaryGetValue(dict:Cf,key:Cf)->Cf;
    fn CFURLCreateFromFileSystemRepresentation(allocator:Cf,path:*const u8,length:isize,is_directory:u8)->Cf;
    fn CFURLGetFileSystemRepresentation(url:Cf,resolve:u8,buffer:*mut u8,capacity:isize)->u8;
    static kCFTypeDictionaryKeyCallBacks:u8;
    static kCFTypeDictionaryValueCallBacks:u8;
}
#[link(name="Security",kind="framework")]
extern "C"{
    static kSecGuestAttributeAudit:Cf;
    static kSecCodeInfoUnique:Cf;
    fn SecCodeCopyGuestWithAttributes(host:Cf,attributes:Cf,flags:u32,guest:*mut Cf)->i32;
    fn SecCodeCheckValidity(code:Cf,flags:u32,requirement:Cf)->i32;
    fn SecCodeCopyStaticCode(code:Cf,flags:u32,static_code:*mut Cf)->i32;
    fn SecStaticCodeCreateWithPath(path:Cf,flags:u32,static_code:*mut Cf)->i32;
    fn SecStaticCodeCheckValidity(code:Cf,flags:u32,requirement:Cf)->i32;
    fn SecCodeCopySigningInformation(code:Cf,flags:u32,information:*mut Cf)->i32;
    fn SecCodeCopyPath(code:Cf,flags:u32,path:*mut Cf)->i32;
}
struct OwnedCf(Cf);
impl OwnedCf{
    fn new(raw:Cf)->Result<Self>{if raw.is_null(){Err(Error::Unavailable)}else{Ok(Self(raw))}}
    fn output(status:i32,raw:Cf)->Result<Self>{
        // CF functions return ownership only on success. Fail closed on
        // a missing output, never a PID/static-only fallback.
        if status!=0{return Err(Error::SignatureInvalid);}
        Self::new(raw)
    }
}
impl Drop for OwnedCf{fn drop(&mut self){unsafe{CFRelease(self.0);}}}
fn unique_code_id(code:&OwnedCf)->Result<Vec<u8>>{
    let mut raw=ptr::null();
    let status=unsafe{SecCodeCopySigningInformation(code.0,0,&mut raw)};
    let info=OwnedCf::output(status,raw)?;
    let value=unsafe{CFDictionaryGetValue(info.0,kSecCodeInfoUnique)};
    if value.is_null()||unsafe{CFGetTypeID(value)}!=unsafe{CFDataGetTypeID()}{return Err(Error::SignatureInvalid);}
    let n=unsafe{CFDataGetLength(value)};
    if !(20..=64).contains(&n){return Err(Error::SignatureInvalid);}
    let bytes=unsafe{CFDataGetBytePtr(value)};
    if bytes.is_null(){return Err(Error::SignatureInvalid);}
    // Borrowed data is live inside owned dictionary; copy bounded bytes.
    Ok(unsafe{std::slice::from_raw_parts(bytes,n as usize)}.to_vec())
}
fn code_path(code:&OwnedCf)->Result<PathBuf>{
    let mut raw=ptr::null();let status=unsafe{SecCodeCopyPath(code.0,0,&mut raw)};
    let url=OwnedCf::output(status,raw)?;let mut b=[0u8;4096];
    if unsafe{CFURLGetFileSystemRepresentation(url.0,1,b.as_mut_ptr(),b.len() as isize)}==0{return Err(Error::Unavailable);}
    let end=b.iter().position(|x|*x==0).filter(|n|*n>0).ok_or(Error::Unavailable)?;
    Ok(PathBuf::from(OsString::from_vec(b[..end].to_vec())))
}
fn static_code(path:&Path)->Result<OwnedCf>{
    let bytes=path.as_os_str().as_bytes();if bytes.is_empty()||bytes.len()>4096||bytes.contains(&0){return Err(Error::Denied);}
    let url=OwnedCf::new(unsafe{CFURLCreateFromFileSystemRepresentation(ptr::null(),bytes.as_ptr(),bytes.len() as isize,0)})?;
    let mut raw=ptr::null();let status=unsafe{SecStaticCodeCreateWithPath(url.0,0,&mut raw)};
    let code=OwnedCf::output(status,raw)?;
    if unsafe{SecStaticCodeCheckValidity(code.0,0,ptr::null())}!=0{return Err(Error::SignatureInvalid);}
    Ok(code)
}
#[repr(C)]
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct AuditToken([u32;8]);
fn dynamic_code(audit:AuditToken)->Result<OwnedCf>{
    // Data from kernel LOCAL_PEERTOKEN only. No PID lookup guest attribute;
    // Apple's audit-token guest lookup binds the connection-origin token.
    let data=OwnedCf::new(unsafe{CFDataCreate(ptr::null(),audit.0.as_ptr().cast(),size_of::<AuditToken>() as isize)})?;
    let keys=[unsafe{kSecGuestAttributeAudit}];let values=[data.0];
    let attributes=OwnedCf::new(unsafe{CFDictionaryCreate(ptr::null(),keys.as_ptr(),values.as_ptr(),1,
        ptr::addr_of!(kCFTypeDictionaryKeyCallBacks).cast(),ptr::addr_of!(kCFTypeDictionaryValueCallBacks).cast())})?;
    let mut raw=ptr::null();
    let status=unsafe{SecCodeCopyGuestWithAttributes(ptr::null(),attributes.0,0,&mut raw)};
    let code=OwnedCf::output(status,raw)?;
    if unsafe{SecCodeCheckValidity(code.0,0,ptr::null())}!=0{return Err(Error::SignatureInvalid);}
    Ok(code)
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct PeerOrigin{pid:libc::pid_t,uid:libc::uid_t,gid:libc::gid_t,audit:AuditToken}
fn origin(stream:&UnixStream)->Result<PeerOrigin>{
    let fd=stream.as_raw_fd();
    let mut uid=0;let mut gid=0;let mut pid=0;
    if unsafe{libc::getpeereid(fd,&mut uid,&mut gid)}!=0{return Err(Error::Unavailable);}
    let mut n=size_of::<libc::pid_t>() as libc::socklen_t;
    if unsafe{libc::getsockopt(fd,libc::SOL_LOCAL,libc::LOCAL_PEERPID,(&mut pid as *mut libc::pid_t).cast(),&mut n)}!=0||
        n as usize!=size_of::<libc::pid_t>()||pid<=0{return Err(Error::Unavailable);}
    let mut audit=AuditToken([0;8]);let mut n=size_of::<AuditToken>() as libc::socklen_t;
    if unsafe{libc::getsockopt(fd,libc::SOL_LOCAL,libc::LOCAL_PEERTOKEN,(&mut audit as *mut AuditToken).cast(),&mut n)}!=0||
        n as usize!=size_of::<AuditToken>()||audit.0==[0;8]{return Err(Error::Unavailable);}
    Ok(PeerOrigin{pid,uid,gid,audit})
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct ProcessStamp{pid:libc::pid_t,uid:libc::uid_t,gid:libc::gid_t,seconds:u64,micros:u64}
fn process_stamp(pid:libc::pid_t)->Result<ProcessStamp>{
    if pid<=0||pid==unsafe{libc::getpid()}{return Err(Error::Denied);}
    let mut info=MaybeUninit::<libc::proc_bsdinfo>::uninit();
    let size=size_of::<libc::proc_bsdinfo>() as i32;
    // Exactly sized writable buffer. Never use a PID-only fallback if
    // the kernel returns incomplete process identity or exited/zombie.
    if unsafe{libc::proc_pidinfo(pid,libc::PROC_PIDTBSDINFO,0,info.as_mut_ptr().cast(),size)}!=size{return Err(Error::Closed);}
    let info=unsafe{info.assume_init()};
    // SZOMB=5 in Darwin sys/proc.h.
    if info.pbi_pid!=pid as u32||info.pbi_status==0||info.pbi_status==5||
        info.pbi_start_tvsec==0||info.pbi_start_tvusec>=1_000_000{return Err(Error::Closed);}
    Ok(ProcessStamp{pid,uid:info.pbi_uid,gid:info.pbi_gid,seconds:info.pbi_start_tvsec,micros:info.pbi_start_tvusec})
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct ImageStamp{dev:u64,ino:u64,bytes:u64,modified:SystemTime}
fn file_stamp(file:&File)->Result<ImageStamp>{
    let m=file.metadata().map_err(|_|Error::IdentityChanged)?;
    if !m.is_file()||m.nlink()!=1||m.ino()==0||m.len()==0||m.len()>MAX_IMAGE||m.mode()&0o111==0{return Err(Error::Denied);}
    Ok(ImageStamp{dev:m.dev(),ino:m.ino(),bytes:m.len(),modified:m.modified().map_err(|_|Error::Unavailable)?})
}
fn open_exact(parent:&ExactDirectory,name:&std::ffi::OsStr)->Result<File>{
    use std::ffi::CString;
    if !matches!(Path::new(name).components().collect::<Vec<_>>().as_slice(),[std::path::Component::Normal(_)]){return Err(Error::Denied);}
    parent.verify().map_err(|_|Error::IdentityChanged)?;
    let name=CString::new(name.as_bytes()).map_err(|_|Error::Denied)?;
    // Exact single basename relative to retained O_NOFOLLOW directory
    // chain. Borrowed directory fd and one owned new descriptor.
    let fd=unsafe{libc::openat(parent.held_file().as_raw_fd(),name.as_ptr(),
        libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK|libc::O_CLOEXEC)};
    if fd<0{return Err(Error::Unavailable);}
    let file=unsafe{File::from_raw_fd(fd)};file_stamp(&file)?;parent.verify().map_err(|_|Error::IdentityChanged)?;Ok(file)
}
fn hash(file:&mut File,expected:ImageStamp)->Result<[u8;32]>{
    if file_stamp(file)?!=expected{return Err(Error::IdentityChanged);}
    file.seek(SeekFrom::Start(0)).map_err(|_|Error::Unavailable)?;
    let mut h=digest::Context::new(&digest::SHA256);let mut b=[0;65536];let mut total=0u64;
    loop{let n=file.read(&mut b).map_err(|_|Error::Unavailable)?;if n==0{break;}
        total=total.checked_add(n as u64).filter(|n|*n<=expected.bytes).ok_or(Error::IdentityChanged)?;h.update(&b[..n]);}
    if total!=expected.bytes||file_stamp(file)?!=expected{return Err(Error::IdentityChanged);}
    Ok(h.finish().as_ref().try_into().expect("SHA256 length"))
}
struct ExpectedImage{parent:ExactDirectory,path:PathBuf,name:OsString,file:File,stamp:ImageStamp,sha:[u8;32],code_id:Vec<u8>}
impl ExpectedImage{
    fn capture(path:&Path,expected_sha:[u8;32],expected_code_id:&[u8])->Result<Self>{
        if !(20..=64).contains(&expected_code_id.len()){return Err(Error::Denied);}
        let parent=ExactDirectory::capture(path.parent().ok_or(Error::Denied)?).map_err(|_|Error::Denied)?;
        let name=path.file_name().ok_or(Error::Denied)?.to_owned();
        let path=parent.path().join(&name);if fs::canonicalize(&path).map_err(|_|Error::Unavailable)?!=path{return Err(Error::Denied);}
        let mut file=open_exact(&parent,&name)?;let stamp=file_stamp(&file)?;
        if hash(&mut file,stamp)?!=expected_sha{return Err(Error::IdentityChanged);}
        let code=static_code(&path)?;
        if code_path(&code)?!=path||unique_code_id(&code)?!=expected_code_id{return Err(Error::SignatureInvalid);}
        let mut current=open_exact(&parent,&name)?;
        if file_stamp(&current)?!=stamp||hash(&mut current,stamp)?!=expected_sha{return Err(Error::IdentityChanged);}
        Ok(Self{parent,path,name,file,stamp,sha:expected_sha,code_id:expected_code_id.to_vec()})
    }
    fn verify_dynamic(&mut self,code:&OwnedCf)->Result<()>{
        self.parent.verify().map_err(|_|Error::IdentityChanged)?;
        if unsafe{SecCodeCheckValidity(code.0,0,ptr::null())}!=0{return Err(Error::SignatureInvalid);}
        // Dynamic checked object is audit-token-bound. Compare its actual
        // static origin path and exact code identifier to independently
        // selected signed file. Static-only validation would not suffice.
        let mut raw=ptr::null();let status=unsafe{SecCodeCopyStaticCode(code.0,0,&mut raw)};
        let origin=OwnedCf::output(status,raw)?;
        if code_path(&origin)?!=self.path||unique_code_id(&origin)?!=self.code_id{return Err(Error::SignatureInvalid);}
        let mut current=open_exact(&self.parent,&self.name)?;
        if file_stamp(&current)?!=self.stamp||hash(&mut current,self.stamp)?!=self.sha||hash(&mut self.file,self.stamp)?!=self.sha{
            return Err(Error::IdentityChanged);}
        self.parent.verify().map_err(|_|Error::IdentityChanged)?;
        if unsafe{SecCodeCheckValidity(code.0,0,ptr::null())}!=0{return Err(Error::SignatureInvalid);}
        Ok(())
    }
}
/// Host native context and approved process selection must mint this;
/// production cannot construct it and never exposes socket/launch API.
struct EndpointAuthority{#[cfg(not(test))] _unavailable:std::convert::Infallible}
struct Endpoint{directory:ExactDirectory,path:PathBuf,listener:UnixListener,dev:u64,ino:u64}
impl Endpoint{
    fn create(_authority:EndpointAuthority,private_dir:&Path)->Result<Self>{
        let directory=ExactDirectory::capture(private_dir).map_err(|_|Error::Denied)?;
        let m=directory.held_file().metadata().map_err(|_|Error::Unavailable)?;
        if m.uid()!=unsafe{libc::geteuid()}||m.mode()&0o777!=0o700{return Err(Error::Denied);}
        let path=directory.path().join("peer.sock");
        if path.as_os_str().as_bytes().len()>=104||fs::symlink_metadata(&path).is_ok(){return Err(Error::Denied);}
        let listener=UnixListener::bind(&path).map_err(|_|Error::Unavailable)?;
        // New exclusively bound socket under private directory. Never
        // chmod any external existing path or globally change umask.
        let meta=fs::symlink_metadata(&path).map_err(|_|Error::Unavailable)?;
        if !meta.file_type().is_socket()||meta.ino()==0||meta.nlink()!=1||meta.uid()!=unsafe{libc::geteuid()}{return Err(Error::Denied);}
        fs::set_permissions(&path,fs::Permissions::from_mode(0o600)).map_err(|_|Error::Unavailable)?;
        listener.set_nonblocking(true).map_err(|_|Error::Unavailable)?;
        let result=Self{directory,path,listener,dev:meta.dev(),ino:meta.ino()};result.verify()?;Ok(result)
    }
    fn verify(&self)->Result<()>{
        self.directory.verify().map_err(|_|Error::IdentityChanged)?;
        let d=self.directory.held_file().metadata().map_err(|_|Error::IdentityChanged)?;
        let m=fs::symlink_metadata(&self.path).map_err(|_|Error::IdentityChanged)?;
        if d.uid()!=unsafe{libc::geteuid()}||d.mode()&0o777!=0o700||!m.file_type().is_socket()||
            m.uid()!=unsafe{libc::geteuid()}||m.nlink()!=1||m.mode()&0o777!=0o600||m.dev()!=self.dev||m.ino()!=self.ino{return Err(Error::IdentityChanged);}
        Ok(())
    }
    fn connect(self,process:ProcessStamp,image:ExpectedImage,deadline:Instant)->Result<PeerObservation>{
        let stream=loop{
            self.verify()?;if Instant::now()>=deadline{return Err(Error::Expired);}
            if process_stamp(process.pid)?!=process{return Err(Error::Closed);}
            match self.listener.accept(){
                Ok((stream,_))=>break stream,
                Err(e) if e.kind()==std::io::ErrorKind::WouldBlock=>std::thread::sleep(Duration::from_millis(5)),
                Err(_)=>return Err(Error::Unavailable),
            }
        };
        let origin=origin(&stream)?;
        if origin.pid!=process.pid||origin.uid!=process.uid||origin.gid!=process.gid||
            origin.uid!=unsafe{libc::geteuid()}||origin.gid!=unsafe{libc::getegid()}{return Err(Error::Denied);}
        let mut peer=PeerObservation{endpoint:self,stream,origin,process,image};peer.recheck()?;Ok(peer)
    }
}
impl Drop for Endpoint{
    fn drop(&mut self){
        // Only clean our exact socket in its retained private fixture
        // directory; do not unlink a replaced name or external path.
        if self.verify().is_ok(){let _=fs::remove_file(&self.path);}
    }
}
struct PeerObservation{endpoint:Endpoint,stream:UnixStream,origin:PeerOrigin,process:ProcessStamp,image:ExpectedImage}
impl PeerObservation{
    fn recheck(&mut self)->Result<()>{
        self.endpoint.verify()?;
        if origin(&self.stream)?!=self.origin||process_stamp(self.process.pid)?!=self.process{return Err(Error::IdentityChanged);}
        let code=dynamic_code(self.origin.audit)?;
        self.image.verify_dynamic(&code)?;
        if origin(&self.stream)?!=self.origin||process_stamp(self.process.pid)?!=self.process{return Err(Error::IdentityChanged);}
        Ok(())
    }
}
const MAX_NATIVE_WAIT:Duration=Duration::from_secs(120);
fn native_remaining(deadline:Instant)->io::Result<Duration>{
    let left=deadline.saturating_duration_since(Instant::now());
    if left.is_zero()||left>MAX_NATIVE_WAIT{Err(io::ErrorKind::TimedOut.into())}else{Ok(left)}
}
/// Owns the actual already-authenticated private UnixStream, process stamp,
/// audit token and independently pinned code image. Per-operation deadline
/// is absolute (not renewed by partial input). No raw FD or constructor from
/// a caller stream. Connection-origin evidence is not per-message PID proof;
/// the production OS-owner/no-transfer authority remains unavailable.
pub(in crate::extensions::broker) struct NativePeerIo{peer:PeerObservation,deadline:Instant,closed:bool}
impl NativePeerIo{
    fn from_peer(peer:PeerObservation,deadline:Instant)->io::Result<Self>{
        native_remaining(deadline)?;
        peer.stream.set_nonblocking(false)?;
        let mut result=Self{peer,deadline,closed:false};result.verify_current()?;Ok(result)
    }
    pub(in crate::extensions::broker) fn absolute_deadline(&self)->Instant{self.deadline}
    fn close(&mut self){self.closed=true;let _=self.peer.stream.shutdown(std::net::Shutdown::Both);}
    pub(in crate::extensions::broker) fn verify_current(&mut self)->io::Result<()>{
        if self.closed{return Err(io::ErrorKind::BrokenPipe.into())}
        if let Err(e)=native_remaining(self.deadline){self.close();return Err(e)}
        if self.peer.recheck().is_err(){self.close();return Err(io::ErrorKind::PermissionDenied.into())}
        if let Err(e)=native_remaining(self.deadline){self.close();return Err(e)}
        Ok(())
    }
    fn read_one(&mut self,output:&mut[u8])->io::Result<usize>{
        self.verify_current()?;self.peer.stream.set_read_timeout(Some(native_remaining(self.deadline)?))?;
        // Retain peer bytes privately until the post-read code/audit/identity
        // check passes. A stale peer never copies bytes to the caller.
        let mut private=zeroize::Zeroizing::new([0u8;8192]);
        let bound=output.len().min(private.len());let count=self.peer.stream.read(&mut private[..bound])?;
        if count==0{return Err(io::ErrorKind::UnexpectedEof.into())}
        self.verify_current()?;output[..count].copy_from_slice(&private[..count]);Ok(count)
    }
    fn write_one(&mut self,input:&[u8])->io::Result<usize>{
        self.verify_current()?;self.peer.stream.set_write_timeout(Some(native_remaining(self.deadline)?))?;
        let count=self.peer.stream.write(&input[..input.len().min(8192)])?;
        if count==0{return Err(io::ErrorKind::WriteZero.into())}
        self.verify_current()?;Ok(count)
    }
}
impl Drop for NativePeerIo{fn drop(&mut self){self.close();}}
impl Read for NativePeerIo{
    fn read(&mut self,output:&mut[u8])->io::Result<usize>{
        if output.is_empty(){return Ok(0)}
        let result=self.read_one(output);if result.is_err(){self.close();}result
    }
}
impl Write for NativePeerIo{
    fn write(&mut self,input:&[u8])->io::Result<usize>{
        if input.is_empty(){return Ok(0)}
        let result=self.write_one(input);if result.is_err(){self.close();}result
    }
    fn flush(&mut self)->io::Result<()>{
        let result=(||{self.verify_current()?;self.peer.stream.flush()?;self.verify_current()})();
        if result.is_err(){self.close();}result
    }
}
pub(crate) fn production_macos_companion_available()->bool{false}

#[cfg(test)]
mod tests{
    #[test]
    fn native_macos_peer_deadline_absolute_refuses_expired_or_unbounded(){
        assert!(native_remaining(Instant::now()+Duration::from_secs(1)).is_ok());
        assert_eq!(native_remaining(Instant::now()).unwrap_err().kind(),io::ErrorKind::TimedOut);
        assert_eq!(native_remaining(Instant::now()+Duration::from_secs(121)).unwrap_err().kind(),io::ErrorKind::TimedOut);
    }

    use super::*;
    use std::process::{Child,Command,Stdio};
    const MARKER:&str="GE_TEST_MACOS_COMPANION_ORIGIN";
    const CHILD_TEST:&str="extensions::broker::macos_companion_identity::tests::macos_companion_fixed_fixture_child";
    struct ChildGuard(Child);
    impl Drop for ChildGuard{fn drop(&mut self){let _=self.0.kill();let _=self.0.wait();}}
    fn private_root()->tempfile::TempDir{
        // Short canonical local path fits Darwin sockaddr_un sun_path,
        // private mode set during exclusive tempfile creation (no chmod race).
        tempfile::Builder::new().prefix("ge-mac-peer-")
            .permissions(fs::Permissions::from_mode(0o700)).tempdir_in("/private/tmp").unwrap()
    }
    fn signed_fixture(root:&Path)->PathBuf{
        let exe=fs::canonicalize(std::env::current_exe().unwrap()).unwrap();
        let path=root.join("signed-fixture");fs::copy(exe,&path).unwrap();
        fs::set_permissions(&path,fs::Permissions::from_mode(0o700)).unwrap();
        // Only the disposable copy of this fixed Rust test binary. Ad-hoc
        // signature requires no real signing key, certificate, or entitlements.
        // Not an OS trust root or distribution signing proof.
        let mut signer=ChildGuard(Command::new("/usr/bin/codesign").args(["--force","--sign","-"])
            .arg(&path).env_clear().stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap());
        let deadline=Instant::now()+Duration::from_secs(60);
        loop{if let Some(status)=signer.0.try_wait().unwrap(){assert!(status.success());break;}
            assert!(Instant::now()<deadline,"ad-hoc synthetic code-signing timeout");
            std::thread::sleep(Duration::from_millis(10));}
        path
    }
    fn expected_image(path:&Path)->ExpectedImage{
        let parent=ExactDirectory::capture(path.parent().unwrap()).unwrap();
        let mut file=open_exact(&parent,path.file_name().unwrap()).unwrap();let st=file_stamp(&file).unwrap();
        let sha=hash(&mut file,st).unwrap();let code=static_code(path).unwrap();let id=unique_code_id(&code).unwrap();
        ExpectedImage::capture(path,sha,&id).unwrap()
    }
    fn spawn(endpoint:&Endpoint,path:&Path,exe:&Path)->ChildGuard{
        let child=Command::new(exe).args(["--exact",CHILD_TEST,"--nocapture","--test-threads=1"])
            .current_dir(path).env_clear().env(MARKER,&endpoint.path)
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
        ChildGuard(child)
    }
    fn selected_process(child:&ChildGuard)->ProcessStamp{
        let pid=libc::pid_t::try_from(child.0.id()).unwrap();let deadline=Instant::now()+WALL;
        loop{if let Ok(stamp)=process_stamp(pid){return stamp;}
            assert!(Instant::now()<deadline,"synthetic process identity unavailable");
            std::thread::sleep(Duration::from_millis(5));}
    }
    #[test]
    fn macos_companion_fixed_fixture_child(){
        let Some(path)=std::env::var_os(MARKER).map(PathBuf::from)else{return;};
        assert_eq!(path.file_name().and_then(|n|n.to_str()),Some("peer.sock"));
        let parent=path.parent().unwrap();assert_eq!(parent.parent(),Some(Path::new("/private/tmp")));
        assert!(parent.file_name().unwrap().to_string_lossy().starts_with("ge-mac-peer-"));
        let meta=fs::symlink_metadata(parent).unwrap();
        assert!(meta.is_dir()&&!meta.file_type().is_symlink()&&meta.uid()==unsafe{libc::geteuid()}&&meta.mode()&0o777==0o700);
        let _stream=UnixStream::connect(path).unwrap();
        // No payload/descriptor/secret; keep our exact socket open until
        // the parent verifies kernel identity and reaps this fixed helper.
        std::thread::sleep(Duration::from_secs(60));
    }
    #[test]
    fn macos_companion_real_audit_token_live_signature_process_exit(){
        let root=private_root();let path=fs::canonicalize(root.path()).unwrap();
        let signed=signed_fixture(&path);let image=expected_image(&signed);
        let endpoint=Endpoint::create(EndpointAuthority{},&path).unwrap();
        let mut child=spawn(&endpoint,&path,&signed);let process=selected_process(&child);
        let mut peer=endpoint.connect(process,image,Instant::now()+WALL).unwrap();
        assert_eq!(peer.origin.pid,child.0.id() as libc::pid_t);peer.recheck().unwrap();
        assert!(!production_macos_companion_available());
        child.0.kill().unwrap();child.0.wait().unwrap();
        assert!(peer.recheck().is_err());
    }
    #[test]
    fn native_macos_peer_io_refuses_stale_and_expired_without_releasing_bytes(){
        let root=private_root();let path=fs::canonicalize(root.path()).unwrap();
        let signed=signed_fixture(&path);let image=expected_image(&signed);
        let endpoint=Endpoint::create(EndpointAuthority{},&path).unwrap();
        let mut child=spawn(&endpoint,&path,&signed);let process=selected_process(&child);
        let peer=endpoint.connect(process,image,Instant::now()+WALL).unwrap();
        let mut stream=NativePeerIo::from_peer(peer,Instant::now()+Duration::from_secs(30)).unwrap();
        assert!(stream.verify_current().is_ok());
        child.0.kill().unwrap();child.0.wait().unwrap();
        let mut output=[0x55u8;8];assert!(stream.read(&mut output).is_err());assert_eq!(output,[0x55;8]);assert!(stream.closed);
        assert!(stream.write(b"no").is_err());
        assert!(native_remaining(Instant::now()).is_err());
    }
    #[test]
    fn macos_companion_same_bytes_other_signed_path_and_foreign_code_id_deny(){
        let root=private_root();let path=fs::canonicalize(root.path()).unwrap();
        let signed=signed_fixture(&path);let copy=path.join("other-signed-fixture");fs::copy(&signed,&copy).unwrap();
        fs::set_permissions(&copy,fs::Permissions::from_mode(0o700)).unwrap();
        let image=expected_image(&copy);
        let code=static_code(&copy).unwrap();let mut wrong=unique_code_id(&code).unwrap();wrong[0]^=1;
        assert!(matches!(ExpectedImage::capture(&copy,image.sha,&wrong),Err(Error::SignatureInvalid)));
        let endpoint=Endpoint::create(EndpointAuthority{},&path).unwrap();
        let child=spawn(&endpoint,&path,&signed);let process=selected_process(&child);
        // Correct real peer PID and same signed bytes, different exact
        // file/path identity. Never approve using code hash or PID alone.
        assert!(matches!(endpoint.connect(process,image,Instant::now()+WALL),Err(Error::SignatureInvalid|Error::IdentityChanged)));
    }
}
