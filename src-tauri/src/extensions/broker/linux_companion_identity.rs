//! Linux x86_64/aarch64 private filesystem packet channel. All endpoint
//! authority remains uninhabited outside tests until native release trust,
//! real selection/target consent and mutual live peer identity are integrated.
//! This verifies a running ELF image and kernel message sender, not an
//! interpreter script/module, runtime confinement, or a provider session.
use super::git_identity::ExactDirectory;
use ring::digest;
use zeroize::Zeroize;
use std::{
    ffi::CString, fs::{self,File,OpenOptions}, io::{self,Read,Write,Seek,SeekFrom}, mem::{self,MaybeUninit},
    os::{fd::{AsRawFd,FromRawFd,OwnedFd,RawFd},unix::{ffi::OsStrExt,fs::{FileTypeExt,MetadataExt,OpenOptionsExt}}},
    path::PathBuf, time::{Duration,Instant},
};
const SO_PASSPIDFD:libc::c_int=76;
const SO_PEERPIDFD:libc::c_int=77;
const SCM_PIDFD:libc::c_int=4;
const MAX_IMAGE:u64=256*1024*1024;
const MAX_PACKET:usize=8192;
const MAX_WAIT:Duration=Duration::from_secs(120);
const SOCK_NAME:&str="peer.sock";
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Error{Unsupported,Denied,Changed,Timeout,Closed,Io,Malformed}
type Result<T>=std::result::Result<T,Error>;
fn io()->Error{
    match std::io::Error::last_os_error().raw_os_error(){
        Some(libc::ENOPROTOOPT)|Some(libc::EOPNOTSUPP)|Some(libc::EPERM)|Some(libc::ENOSYS)=>Error::Unsupported,
        Some(libc::EAGAIN)|Some(libc::ETIMEDOUT)=>Error::Timeout,
        Some(libc::EPIPE)|Some(libc::ECONNRESET)=>Error::Closed,
        _=>Error::Io
    }
}
fn local_user()->Result<(u32,u32)>{
    // SAFETY: libc queries own immutable-at-call credentials.
    let (u,g,eu,eg)=unsafe{(libc::getuid(),libc::getgid(),libc::geteuid(),libc::getegid())};
    if u==0||u!=eu||g!=eg{return Err(Error::Denied)} Ok((u,g))
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct Node{dev:u64,ino:u64,len:u64,mtime:i64,mtime_ns:i64,ctime:i64,ctime_ns:i64}
fn image_stamp(f:&File)->Result<Node>{
    let m=f.metadata().map_err(|_|Error::Changed)?;
    if !m.is_file()||m.nlink()!=1||m.ino()==0||m.mode()&0o111==0||m.len()==0||m.len()>MAX_IMAGE||
        m.mode()&0o6022!=0{return Err(Error::Denied);}
    Ok(Node{dev:m.dev(),ino:m.ino(),len:m.len(),mtime:m.mtime(),mtime_ns:m.mtime_nsec(),ctime:m.ctime(),ctime_ns:m.ctime_nsec()})
}
fn image_hash(f:&mut File,node:Node)->Result<[u8;32]>{
    if image_stamp(f)?!=node{return Err(Error::Changed)}
    f.seek(SeekFrom::Start(0)).map_err(|_|Error::Io)?;
    let mut header=[0_u8;4];f.read_exact(&mut header).map_err(|_|Error::Denied)?;
    if &header!=b"\x7fELF"{return Err(Error::Denied)} // not an interpreter script
    let mut h=digest::Context::new(&digest::SHA256);h.update(&header);
    let mut n=4_u64;let mut block=[0u8;64*1024];
    loop{let count=f.read(&mut block).map_err(|_|Error::Io)?;if count==0{break;}n=n.checked_add(count as u64).filter(|v|*v<=node.len).ok_or(Error::Changed)?;h.update(&block[..count]);}
    if n!=node.len||image_stamp(f)?!=node{return Err(Error::Changed)}
    Ok(h.finish().as_ref().try_into().expect("SHA256 length"))
}
fn file_at(dir:&File,name:&std::ffi::CStr,flags:i32)->Result<File>{
    // SAFETY: borrowed live directory FD and NUL-terminated basename.
    let fd=unsafe{libc::openat(dir.as_raw_fd(),name.as_ptr(),flags|libc::O_CLOEXEC)};
    if fd<0{return Err(io())}
    // SAFETY: successful openat returned newly owned FD.
    Ok(unsafe{File::from_raw_fd(fd)})
}
struct ExpectedImage{parent:ExactDirectory,name:CString,retained:File,stamp:Node,sha:[u8;32]}
impl ExpectedImage{
    fn recheck(&mut self)->Result<()>{
        self.parent.verify().map_err(|_|Error::Changed)?;
        let mut current=file_at(self.parent.held_file(),&self.name,libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK)?;
        if image_hash(&mut current,self.stamp)?!=self.sha||image_hash(&mut self.retained,self.stamp)?!=self.sha{return Err(Error::Changed)}
        self.parent.verify().map_err(|_|Error::Changed)
    }
}
/// A future authoritative native resolver must mint this exact dedicated
/// directory and retained verified external selection. No generic IPC mint.
struct EndpointPermit{directory:ExactDirectory,expected:ExpectedImage,
    #[cfg(not(any(test,feature="native-companion-fixture")))] _unavailable:std::convert::Infallible,
}
fn socket_option(fd:RawFd,opt:i32)->Result<i32>{
    let mut value=0_i32;let mut len=mem::size_of::<i32>() as libc::socklen_t;
    // SAFETY: borrowed FD, writable scalar and exact capacity.
    if unsafe{libc::getsockopt(fd,libc::SOL_SOCKET,opt,(&mut value as *mut i32).cast(),&mut len)}!=0||len as usize!=mem::size_of::<i32>(){return Err(io())}
    Ok(value)
}
fn set_option(fd:RawFd,opt:i32)->Result<()>{
    let one=1_i32;
    // SAFETY: borrowed FD, initialized scalar.
    if unsafe{libc::setsockopt(fd,libc::SOL_SOCKET,opt,(&one as *const i32).cast(),mem::size_of::<i32>() as libc::socklen_t)}!=0{return Err(io())}
    if socket_option(fd,opt)?!=1{return Err(Error::Unsupported)} Ok(())
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct Credential{pid:i32,uid:u32,gid:u32}
fn peer_cred(fd:RawFd)->Result<Credential>{
    let mut value=MaybeUninit::<libc::ucred>::uninit();let mut len=mem::size_of::<libc::ucred>() as libc::socklen_t;
    // SAFETY: kernel initializes exact ucred on success.
    if unsafe{libc::getsockopt(fd,libc::SOL_SOCKET,libc::SO_PEERCRED,value.as_mut_ptr().cast(),&mut len)}!=0||len as usize!=mem::size_of::<libc::ucred>(){return Err(io())}
    let c=unsafe{value.assume_init()};let (uid,gid)=local_user()?;
    if c.pid<=0||c.uid!=uid||c.gid!=gid{return Err(Error::Denied)}
    Ok(Credential{pid:c.pid,uid:c.uid,gid:c.gid})
}
fn owned(raw:RawFd)->Result<OwnedFd>{if raw<0{return Err(io())} // SAFETY: only successful FD-producing kernel calls.
    Ok(unsafe{OwnedFd::from_raw_fd(raw)})
}
fn live(fd:RawFd)->bool{
    let mut p=libc::pollfd{fd,events:libc::POLLIN,revents:0};
    // SAFETY: one initialized pollfd; timeout 0.
    (unsafe{libc::poll(&mut p,1,0)})==0
}
fn procfs(f:&File)->Result<()>{
    let mut info=MaybeUninit::<libc::statfs>::uninit();
    // SAFETY: exact output on success.
    if unsafe{libc::fstatfs(f.as_raw_fd(),info.as_mut_ptr())}!=0{return Err(Error::Unsupported)}
    if unsafe{info.assume_init()}.f_type!=0x9fa0{return Err(Error::Unsupported)} Ok(())
}
fn pidfd_identity(fd:&OwnedFd,pid:i32)->Result<(u64,u64)>{
    if !live(fd.as_raw_fd()){return Err(Error::Closed)}
    // Kernel fdinfo Pid is in the procfs namespace. Require explicit matching
    // peer PID and liveness, never open a pidfd from a numeric PID.
    let info=File::open(format!("/proc/self/fdinfo/{}",fd.as_raw_fd())).map_err(|_|Error::Unsupported)?;
    procfs(&info)?;let mut value=String::new();info.take(4097).read_to_string(&mut value).map_err(|_|Error::Unsupported)?;
    if value.len()>4096{return Err(Error::Unsupported)}
    let mut rows=value.lines().filter_map(|l|l.strip_prefix("Pid:"));
    if rows.next().and_then(|s|s.trim().parse::<i32>().ok())!=Some(pid)||rows.next().is_some(){return Err(Error::Changed)}
    let m=File::from(fd.try_clone().map_err(|_|Error::Io)?).metadata().map_err(|_|Error::Unsupported)?;
    if m.ino()==0||!live(fd.as_raw_fd()){return Err(Error::Closed)} Ok((m.dev(),m.ino()))
}
fn wait_fd(fd:RawFd,events:i16,deadline:Instant,peer:Option<&OwnedFd>)->Result<()>{
    loop{
        let time=deadline.checked_duration_since(Instant::now()).ok_or(Error::Timeout)?;
        let timeout=time.as_millis().max(1).min(i32::MAX as u128) as i32;
        let mut fds=[libc::pollfd{fd,events,revents:0},libc::pollfd{fd:peer.map_or(-1,AsRawFd::as_raw_fd),events:libc::POLLIN,revents:0}];
        // SAFETY: valid two-entry array, negative optional FD ignored.
        let n=unsafe{libc::poll(fds.as_mut_ptr(),2,timeout)};
        if n<0{if std::io::Error::last_os_error().raw_os_error()==Some(libc::EINTR){continue;}return Err(io())}
        if n==0{return Err(Error::Timeout)}
        if fds[1].revents!=0{return Err(Error::Closed)}
        if fds[0].revents&events!=0{return Ok(())}
        return Err(Error::Closed)
    }
}
fn deadline_ok(deadline:Instant)->Result<()>{
    let now=Instant::now();if deadline<=now||deadline.saturating_duration_since(now)>MAX_WAIT{return Err(Error::Timeout)}Ok(())
}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct SocketNode{dev:u64,ino:u64}
struct EndpointGuard{directory:ExactDirectory,node:SocketNode,unlink_on_drop:bool}
impl EndpointGuard{
    fn path(&self)->PathBuf{self.directory.path().join(SOCK_NAME)}
    fn recheck(&self)->Result<()>{
        self.directory.verify().map_err(|_|Error::Changed)?;
        let (uid,_)=local_user()?;let meta=self.directory.held_file().metadata().map_err(|_|Error::Changed)?;
        if meta.uid()!=uid||meta.mode()&0o777!=0o700{return Err(Error::Denied)}
        let m=fs::symlink_metadata(self.path()).map_err(|_|Error::Changed)?;
        if !m.file_type().is_socket()||m.uid()!=uid||m.nlink()!=1||(SocketNode{dev:m.dev(),ino:m.ino()})!=self.node{return Err(Error::Changed)} Ok(())
    }
}
impl Drop for EndpointGuard{
    fn drop(&mut self){
        // Only this dedicated private directory's exact original socket name;
        // never remove a replaced node, recurse, follow a link or touch paths
        // supplied by an untrusted client.
        if self.unlink_on_drop&&self.recheck().is_ok(){let _=fs::remove_file(self.path());}
    }
}
// Host-only synthetic fixture boundary. Retain the actual filesystem
// socket inode so replacement cannot recycle the recorded identity.
#[cfg(feature="native-companion-fixture")]
struct OwnerSocketMode{directory:ExactDirectory,held:File,node:SocketNode}
#[cfg(feature="native-companion-fixture")]
impl OwnerSocketMode{
    fn restrict(directory:&ExactDirectory,node:SocketNode)->Result<Self>{
        directory.verify().map_err(|_|Error::Changed)?;
        let retained=file_at(directory.held_file(),c"peer.sock",libc::O_PATH|libc::O_NOFOLLOW)?;
        let copy=ExactDirectory::capture(directory.path()).map_err(|_|Error::Changed)?;
        let original=directory.held_file().metadata().map_err(|_|Error::Changed)?;
        let current=copy.held_file().metadata().map_err(|_|Error::Changed)?;
        if (original.dev(),original.ino())!=(current.dev(),current.ino()){return Err(Error::Changed)}
        let guard=Self{directory:copy,held:retained,node};
        guard.verify(false)?;
        // Linux >=6.6 AT_EMPTY_PATH operates on the exact held O_PATH
        // inode. No global umask, path chmod, symlink or unsupported fallback.
        // libc 0.2.191 exposes SYS_fchmodat2 on x86_64; Linux asm-generic
        // UAPI reserves the same syscall 452 on the only other supported
        // module architecture, aarch64.
        #[cfg(target_arch="x86_64")]
        const FCHMODAT2:libc::c_long=libc::SYS_fchmodat2;
        #[cfg(target_arch="aarch64")]
        const FCHMODAT2:libc::c_long=452;
        // SAFETY: exact live O_PATH FD and empty C string; only this
        // synthetic bound socket receives mode 0600.
        if unsafe{libc::syscall(FCHMODAT2,guard.held.as_raw_fd(),c"".as_ptr(),
            0o600 as libc::mode_t,libc::AT_EMPTY_PATH)}!=0{return Err(io())}
        guard.verify(true)?;directory.verify().map_err(|_|Error::Changed)?;
        Ok(guard)
    }
    fn verify(&self,require_mode:bool)->Result<()>{
        self.directory.verify().map_err(|_|Error::Changed)?;
        let (uid,gid)=local_user()?;
        let dir=self.directory.held_file().metadata().map_err(|_|Error::Changed)?;
        if dir.uid()!=uid||dir.mode()&0o7777!=0o700{return Err(Error::Denied)}
        let current=file_at(self.directory.held_file(),c"peer.sock",libc::O_PATH|libc::O_NOFOLLOW)?;
        let visible=fs::symlink_metadata(self.directory.path().join(SOCK_NAME)).map_err(|_|Error::Changed)?;
        let held=self.held.metadata().map_err(|_|Error::Changed)?;
        let fresh=current.metadata().map_err(|_|Error::Changed)?;
        for m in [&held,&fresh,&visible]{
            if !m.file_type().is_socket()||m.uid()!=uid||m.gid()!=gid||m.nlink()!=1||
                (SocketNode{dev:m.dev(),ino:m.ino()})!=self.node{return Err(Error::Changed)}
            if require_mode&&m.mode()&0o7777!=0o600{return Err(Error::Denied)}
        }
        self.directory.verify().map_err(|_|Error::Changed)
    }
    fn verify_closed(&self)->Result<()>{
        self.directory.verify().map_err(|_|Error::Changed)?;
        let (uid,gid)=local_user()?;
        let held=self.held.metadata().map_err(|_|Error::Changed)?;
        // PacketIo's owned EndpointGuard has unlinked the original
        // socket. The retained O_PATH still proves the exact inode and
        // owner-only mode; the name must now be absent, never replaced.
        if !held.file_type().is_socket()||held.uid()!=uid||held.gid()!=gid||held.nlink()!=0||
            held.mode()&0o7777!=0o600||(SocketNode{dev:held.dev(),ino:held.ino()})!=self.node{return Err(Error::Changed)}
        // SAFETY: retained directory and fixed basename; close any
        // accidentally opened replacement, and reject every non-ENOENT.
        let fd=unsafe{libc::openat(self.directory.held_file().as_raw_fd(),c"peer.sock".as_ptr(),
            libc::O_PATH|libc::O_NOFOLLOW|libc::O_CLOEXEC)};
        if fd>=0{drop(unsafe{File::from_raw_fd(fd)});return Err(Error::Changed)}
        if std::io::Error::last_os_error().raw_os_error()!=Some(libc::ENOENT){return Err(Error::Changed)}
        match fs::symlink_metadata(self.directory.path().join(SOCK_NAME)){
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},
            _=>return Err(Error::Changed),
        }
        self.directory.verify().map_err(|_|Error::Changed)
    }
}
struct Endpoint{listener:OwnedFd,guard:EndpointGuard,expected:ExpectedImage,
    #[cfg(feature="native-companion-fixture")] owner_mode:Option<OwnerSocketMode>}

impl Endpoint{
    fn bind(permit:EndpointPermit)->Result<Self>{
        let EndpointPermit{directory,mut expected,..}=permit;
        let (uid,_)=local_user()?;directory.verify().map_err(|_|Error::Changed)?;expected.recheck()?;
        let m=directory.held_file().metadata().map_err(|_|Error::Changed)?;
        if m.uid()!=uid||m.mode()&0o777!=0o700{return Err(Error::Denied)}
        let visible=directory.path().join(SOCK_NAME);
        if visible.as_os_str().as_bytes().len()>=108{return Err(Error::Denied)}
        match fs::symlink_metadata(&visible){Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{},_=>return Err(Error::Denied)}
        // Bind beneath the retained directory handle, not a mutable visible
        // parent path. Procfs magic link is kernel-owned; no client path input.
        let at=format!("/proc/self/fd/{}/{}",directory.held_file().as_raw_fd(),SOCK_NAME);
        let b=at.as_bytes();
        let mut addr:libc::sockaddr_un=unsafe{mem::zeroed()};addr.sun_family=libc::AF_UNIX as libc::sa_family_t;
        if b.len()>=addr.sun_path.len(){return Err(Error::Denied)}
        for (slot,byte) in addr.sun_path.iter_mut().zip(b){*slot=*byte as libc::c_char;}
        // SAFETY: fixed family/type flags; no TCP/network.
        let listener=owned(unsafe{libc::socket(libc::AF_UNIX,libc::SOCK_SEQPACKET|libc::SOCK_CLOEXEC|libc::SOCK_NONBLOCK,0)})?;
        // SAFETY: initialized sockaddr_un and exact full size.
        if unsafe{libc::bind(listener.as_raw_fd(),(&addr as *const libc::sockaddr_un).cast(),mem::size_of::<libc::sockaddr_un>() as libc::socklen_t)}!=0{return Err(io())}
        let m=fs::symlink_metadata(&visible).map_err(|_|Error::Changed)?;
        let node=SocketNode{dev:m.dev(),ino:m.ino()};
        #[cfg(feature="native-companion-fixture")]
        let owner_mode=Some(OwnerSocketMode::restrict(&directory,node)?);
        let guard=EndpointGuard{directory,node,unlink_on_drop:true};guard.recheck()?;
        set_option(listener.as_raw_fd(),libc::SO_PASSCRED)?;
        set_option(listener.as_raw_fd(),SO_PASSPIDFD)?;
        // SAFETY: bound socket; allow one queued peer.
        if unsafe{libc::listen(listener.as_raw_fd(),1)}!=0{return Err(io())}
        Ok(Self{listener,guard,expected,
            #[cfg(feature="native-companion-fixture")] owner_mode})
    }
    fn accept(self,deadline:Instant)->Result<PeerChannel>{
        deadline_ok(deadline)?;self.guard.recheck()?;
        wait_fd(self.listener.as_raw_fd(),libc::POLLIN,deadline,None)?;
        // SAFETY: no peer address is read from user input; newly owned FD.
        let fd=owned(unsafe{libc::accept4(self.listener.as_raw_fd(),std::ptr::null_mut(),std::ptr::null_mut(),libc::SOCK_CLOEXEC|libc::SOCK_NONBLOCK)})?;
        if socket_option(fd.as_raw_fd(),libc::SO_PASSCRED)?!=1||socket_option(fd.as_raw_fd(),SO_PASSPIDFD)?!=1{return Err(Error::Unsupported)}
        PeerChannel::capture(fd,self.guard,self.expected)
    }
}
struct PeerChannel{fd:OwnedFd,pfd:OwnedFd,identity:(u64,u64),cred:Credential,proc:File,exe:File,guard:EndpointGuard,expected:ExpectedImage,closed:bool}
impl PeerChannel{
    fn capture(fd:OwnedFd,guard:EndpointGuard,expected:ExpectedImage)->Result<Self>{
        if socket_option(fd.as_raw_fd(),libc::SO_PASSCRED)?!=1||socket_option(fd.as_raw_fd(),SO_PASSPIDFD)?!=1{return Err(Error::Unsupported)}
        let cred=peer_cred(fd.as_raw_fd())?;
        let pfd=owned(socket_option(fd.as_raw_fd(),SO_PEERPIDFD)?)?;
        // SAFETY: owned kernel-issued PIDFD must already be close-on-exec.
        let flags=unsafe{libc::fcntl(pfd.as_raw_fd(),libc::F_GETFD)};
        if flags<0||flags&libc::FD_CLOEXEC==0{return Err(Error::Unsupported)}
        let identity=pidfd_identity(&pfd,cred.pid)?;
        let proc=OpenOptions::new().read(true).custom_flags(libc::O_DIRECTORY|libc::O_NOFOLLOW|libc::O_CLOEXEC).open(format!("/proc/{}",cred.pid)).map_err(|_|Error::Unsupported)?;procfs(&proc)?;
        let exe=file_at(&proc,c"exe",libc::O_RDONLY|libc::O_NONBLOCK)?;
        let mut channel=PeerChannel{fd,pfd,identity,cred,proc,exe,guard,expected,closed:false};
        channel.recheck()?;Ok(channel)
    }
    fn close(&mut self){self.closed=true; // SAFETY: owned connected socket only.
        unsafe{libc::shutdown(self.fd.as_raw_fd(),libc::SHUT_RDWR);}
    }
    fn recheck(&mut self)->Result<()>{
        if self.closed{return Err(Error::Closed)} self.guard.recheck()?;
        if pidfd_identity(&self.pfd,self.cred.pid)?!=self.identity||peer_cred(self.fd.as_raw_fd())?!=self.cred{return Err(Error::Changed)}
        self.expected.recheck()?;
        let mut current=file_at(&self.proc,c"exe",libc::O_RDONLY|libc::O_NONBLOCK)?;
        if image_hash(&mut current,self.expected.stamp)?!=self.expected.sha||image_hash(&mut self.exe,self.expected.stamp)?!=self.expected.sha{return Err(Error::Changed)}
        if pidfd_identity(&self.pfd,self.cred.pid)?!=self.identity{return Err(Error::Changed)}
        Ok(())
    }
    fn receive(&mut self,deadline:Instant)->Result<Vec<u8>>{
        let result=self.receive_one(deadline);if result.is_err(){self.close();}result
    }
    fn receive_one(&mut self,deadline:Instant)->Result<Vec<u8>>{
        deadline_ok(deadline)?;self.recheck()?;wait_fd(self.fd.as_raw_fd(),libc::POLLIN,deadline,Some(&self.pfd))?;
        let mut bytes=zeroize::Zeroizing::new([0_u8;MAX_PACKET]);let mut control=[0_usize;512]; // aligned cmsghdr buffer
        let mut iov=libc::iovec{iov_base:bytes.as_mut_ptr().cast(),iov_len:bytes.len()};
        let mut msg:libc::msghdr=unsafe{mem::zeroed()};msg.msg_iov=&mut iov;msg.msg_iovlen=1;msg.msg_control=control.as_mut_ptr().cast();msg.msg_controllen=mem::size_of_val(&control);
        // SAFETY: exact writable buffers; CLOEXEC on any received descriptor.
        let n=unsafe{libc::recvmsg(self.fd.as_raw_fd(),&mut msg,libc::MSG_CMSG_CLOEXEC)};
        if n<=0{return Err(if n==0{Error::Closed}else{io()})}
        let mut credentials=None;let mut packet_pidfd=None;let mut rejected=false;
        // SAFETY: control data/length initialized by kernel in bounded aligned
        // buffer. Every received fd (including forbidden rights) is RAII-closed.
        unsafe{
            let mut c=libc::CMSG_FIRSTHDR(&msg);
            while !c.is_null(){
                let header=&*c;
                let base=libc::CMSG_LEN(0) as usize;
                let offset=(c as usize).checked_sub(control.as_ptr() as usize).ok_or(Error::Malformed)?;
                if header.cmsg_len<base||offset.checked_add(header.cmsg_len).is_none_or(|v|v>msg.msg_controllen){return Err(Error::Malformed)}
                let len=header.cmsg_len-base;let data=libc::CMSG_DATA(c);
                if header.cmsg_level!=libc::SOL_SOCKET{rejected=true;}
                else if header.cmsg_type==libc::SCM_CREDENTIALS&&len==mem::size_of::<libc::ucred>(){
                    let cred=std::ptr::read_unaligned(data.cast::<libc::ucred>());
                    if credentials.replace(Credential{pid:cred.pid,uid:cred.uid,gid:cred.gid}).is_some(){rejected=true;}
                }else if matches!(header.cmsg_type,libc::SCM_RIGHTS|SCM_PIDFD){
                    let count=len/mem::size_of::<RawFd>();
                    for i in 0..count{
                        let raw=std::ptr::read_unaligned(data.cast::<RawFd>().add(i));
                        if let Ok(fd)=owned(raw){
                            if header.cmsg_type==SCM_PIDFD&&count==1&&packet_pidfd.is_none(){packet_pidfd=Some(fd);}else{drop(fd);rejected=true;}
                        }else{rejected=true;}
                    }
                    if header.cmsg_type==libc::SCM_RIGHTS||count!=1{rejected=true;}
                }else{rejected=true;}
                c=libc::CMSG_NXTHDR(&msg,c);
            }
        }
        if rejected||msg.msg_flags&(libc::MSG_TRUNC|libc::MSG_CTRUNC)!=0||n as usize>bytes.len()||credentials!=Some(self.cred){return Err(Error::Denied)}
        let packet_pidfd=packet_pidfd.ok_or(Error::Denied)?;
        if pidfd_identity(&packet_pidfd,self.cred.pid)?!=self.identity{return Err(Error::Changed)}
        self.recheck()?;Ok(bytes[..n as usize].to_vec())
    }
    fn send(&mut self,bytes:&[u8],deadline:Instant)->Result<()>{
        let result=self.send_one(bytes,deadline);if result.is_err(){self.close();}result
    }
    fn send_one(&mut self,bytes:&[u8],deadline:Instant)->Result<()>{
        deadline_ok(deadline)?;if bytes.is_empty()||bytes.len()>MAX_PACKET{return Err(Error::Malformed)}
        self.recheck()?;wait_fd(self.fd.as_raw_fd(),libc::POLLOUT,deadline,Some(&self.pfd))?;
        // SAFETY: initialized bounded bytes, MSG_NOSIGNAL prevents SIGPIPE.
        let n=unsafe{libc::send(self.fd.as_raw_fd(),bytes.as_ptr().cast(),bytes.len(),libc::MSG_NOSIGNAL)};
        if n<0{return Err(io())}
        if n as usize!=bytes.len(){return Err(Error::Io)}self.recheck()
    }
}

/// Adapt kernel-authenticated bounded packets to existing Core's framed
/// stream. Each send/receive already revalidates actual peer; buffered
/// bytes also recheck before release. Secret bootstrap buffer is erased.
pub(in crate::extensions::broker) struct NativePacketIo{channel:PeerChannel,deadline:Instant,buffer:Vec<u8>,cursor:usize}
fn io_error(e:Error)->io::Error{
    let kind=match e{Error::Timeout=>io::ErrorKind::TimedOut,Error::Closed=>io::ErrorKind::UnexpectedEof,
        Error::Denied|Error::Changed|Error::Unsupported=>io::ErrorKind::PermissionDenied,_=>io::ErrorKind::Other};
    io::Error::new(kind,"native kernel channel closed or denied")
}
impl NativePacketIo{
    // Only a native already authenticated PeerChannel can become a stream.
    // EndpointPermit's production OS/selection issuer remains uninhabited.
    fn from_peer(mut channel:PeerChannel,deadline:Instant)->Result<Self>{
        deadline_ok(deadline)?;channel.recheck()?;
        Ok(Self{channel,deadline,buffer:Vec::new(),cursor:0})
    }
    pub(in crate::extensions::broker) fn absolute_deadline(&self)->Instant{self.deadline}
    pub(in crate::extensions::broker) fn verify_current(&mut self)->io::Result<()>{self.check()}
    fn check(&mut self)->io::Result<()>{
        let result=deadline_ok(self.deadline).and_then(|_|self.channel.recheck()).and_then(|_|deadline_ok(self.deadline));
        if let Err(e)=result{self.erase();self.channel.close();return Err(io_error(e))}
        Ok(())
    }
    fn erase(&mut self){self.buffer.zeroize();self.buffer.clear();self.cursor=0;}
}
impl Drop for NativePacketIo{fn drop(&mut self){self.erase();self.channel.close();}}
impl Read for NativePacketIo{
    fn read(&mut self,output:&mut [u8])->io::Result<usize>{
        if output.is_empty(){return Ok(0)}
        self.check()?;
        if self.cursor==self.buffer.len(){
            self.erase();self.buffer=self.channel.receive(self.deadline).map_err(io_error)?;
        }
        self.check()?;
        let count=output.len().min(self.buffer.len()-self.cursor);
        let end=self.cursor+count;
        output[..count].copy_from_slice(&self.buffer[self.cursor..end]);
        self.buffer[self.cursor..end].zeroize();self.cursor=end;
        if self.cursor==self.buffer.len(){self.erase();}
        Ok(count)
    }
}
impl Write for NativePacketIo{
    fn write(&mut self,input:&[u8])->io::Result<usize>{
        if input.is_empty(){return Ok(0)}
        self.check()?;let count=input.len().min(MAX_PACKET);
        self.channel.send(&input[..count],self.deadline).map_err(io_error)?;
        self.check()?;Ok(count)
    }
    fn flush(&mut self)->io::Result<()>{self.check()}
}

#[cfg(test)]
mod tests{
    use super::*;
    use ring::{rand::SystemRandom,signature::{Ed25519KeyPair,KeyPair,UnparsedPublicKey,ED25519}};
    use std::{os::unix::fs::{DirBuilderExt,PermissionsExt},path::Path,process::{Child,Command,Stdio},thread};
    const FIXTURE:&str=include_str!("../../../../test/e2e/companion/linux-peer-fixture.c");
    struct ChildGuard(Child);
    impl Drop for ChildGuard{
        fn drop(&mut self){
            // Own exact private child only; bounded cleanup, never a real provider.
            if self.0.try_wait().ok().flatten().is_none(){let _=self.0.kill();}
            let _=self.0.wait();
        }
    }
    fn wait_child(c:&mut ChildGuard){
        let end=Instant::now()+Duration::from_secs(5);
        loop{if let Some(status)=c.0.try_wait().unwrap(){assert!(status.success());return;}
            assert!(Instant::now()<end,"synthetic child failed to exit");thread::sleep(Duration::from_millis(10));}
    }
    fn prepare()->(tempfile::TempDir,PathBuf,Endpoint){
        let root=tempfile::Builder::new().permissions(fs::Permissions::from_mode(0o700)).tempdir_in("/tmp").unwrap();
        let root_path=fs::canonicalize(root.path()).unwrap();
        let source=root_path.join("fixture.c");let binary=root_path.join("fixture");
        fs::write(&source,FIXTURE).unwrap();
        // Fixed source, fixed known hosted Linux compiler, empty inherited
        // environment, no arbitrary user command or provider installation.
        assert!(Command::new("/usr/bin/cc").args(["-std=c11","-Wall","-Wextra","-Werror","-O2"])
            .arg(&source).arg("-o").arg(&binary).env_clear().env("PATH","/usr/bin:/bin")
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::inherit()).status().unwrap().success());
        fs::set_permissions(&binary,fs::Permissions::from_mode(0o700)).unwrap();
        let parent=ExactDirectory::capture(&root_path).unwrap();let name=CString::new("fixture").unwrap();
        let mut retained=file_at(parent.held_file(),&name,libc::O_RDONLY|libc::O_NOFOLLOW).unwrap();
        let stamp=image_stamp(&retained).unwrap();let sha=image_hash(&mut retained,stamp).unwrap();
        // Synthetic signature over the EXACT actual ELF built above, not an
        // interpreter hash or independently opaque fixture bytes. Ephemeral
        // private key is not persisted; this is not a production trust root.
        let signed=serde_json::to_vec(&serde_json::json!({"schemaVersion":2,"signer":"synthetic-linux-kernel-fixture-only","catalogEpoch":1,"profileId":"fixture.linux-peer",
            "provider":"opencode","providerVersion":"1.0.0","appRelease":"fixture","os":"linux","arch":std::env::consts::ARCH,"protocol":1,
            "transport":"local-companion","capabilities":["subscribe_events"],"executableSha256":sha.iter().map(|b|format!("{b:02x}")).collect::<String>(),
            "notBeforeUnix":1800000000_u64,"notAfterUnix":1800003000_u64})).unwrap();
        let msg=[b"GitEverything External Harness Provider Profile V2\0".as_slice(),&(signed.len() as u32).to_be_bytes(),signed.as_slice()].concat();
        {
            let pkcs8=Ed25519KeyPair::generate_pkcs8(&SystemRandom::new()).unwrap();
            let key=Ed25519KeyPair::from_pkcs8(pkcs8.as_ref()).unwrap();let sig=key.sign(&msg);
            UnparsedPublicKey::new(&ED25519,key.public_key().as_ref()).verify(&msg,sig.as_ref()).unwrap();
        }
        let directory_path=root_path.join("slot");
        fs::DirBuilder::new().mode(0o700).create(&directory_path).unwrap();
        let directory=ExactDirectory::capture(&directory_path).unwrap();
        let endpoint=Endpoint::bind(EndpointPermit{directory,expected:ExpectedImage{parent,name,retained,stamp,sha}})
            .expect("Linux filesystem AF_UNIX/SO_PEERPIDFD/SO_PASSPIDFD capability required; no fallback");
        (root,binary,endpoint)
    }
    // Explicitly own and close the destination writer before any exec. Keep
    // the exact ELF/bytes and distinct inode witnesses (both are test fixtures).
    fn copy_fixture(source:&Path,target:&Path){
        let mut reader=OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(source).unwrap();
        let original=image_stamp(&reader).unwrap();let expected=image_hash(&mut reader,original).unwrap();
        reader.seek(SeekFrom::Start(0)).unwrap();
        {
            let mut writer=OpenOptions::new().write(true).create_new(true).mode(0o700)
                .custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(target).unwrap();
            writer.set_permissions(fs::Permissions::from_mode(0o700)).unwrap();
            assert_eq!(io::copy(&mut reader,&mut writer).unwrap(),original.len);
            writer.sync_all().unwrap();
        } // The only destination writer is closed here, before validation/exec.
        assert_eq!(image_stamp(&reader).unwrap(),original);
        let mut copied=OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW|libc::O_CLOEXEC).open(target).unwrap();
        let node=image_stamp(&copied).unwrap();
        assert_ne!((node.dev,node.ino),(original.dev,original.ino));
        assert_eq!(image_hash(&mut copied,node).unwrap(),expected);
    }
    const FIXTURE_SPAWN_MAX_RETRIES:usize=20;
    fn retry_fixture_spawn<T>(mut spawn:impl FnMut()->io::Result<T>,mut pause:impl FnMut()->bool)->io::Result<T>{
        let mut retries=0;
        loop{
            match spawn(){
                // Err means no live Child was returned. Never retry a peer,
                // packet, failed assertion, process exit or any other errno.
                Err(e) if e.raw_os_error()==Some(libc::ETXTBSY)&&retries<FIXTURE_SPAWN_MAX_RETRIES&&pause()=>{retries+=1;}
                result=>return result,
            }
        }
    }
    fn start(binary:&Path,endpoint:&Endpoint,mode:&str)->ChildGuard{
        // Fixed test-only substitute, never a production launcher. The
        // compiler has exited and explicitly copied fixture writers closed.
        // ETXTBSY can still transiently precede exec on the hosted filesystem;
        // allow only that pre-Child error within both an attempt/time bound.
        let mut cmd=Command::new(binary);
        cmd.arg(endpoint.guard.path()).arg(std::process::id().to_string()).arg(mode)
            .env_clear().stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        let deadline=Instant::now()+Duration::from_millis(500);
        let child=retry_fixture_spawn(||cmd.spawn(),||{
            let remaining=deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero(){return false;}
            thread::sleep(remaining.min(Duration::from_millis(10)));
            Instant::now()<deadline
        }).unwrap_or_else(|e|panic!("exact synthetic fixture pre-exec failed ({mode}, {}): {e}",binary.display()));
        ChildGuard(child)
    }
    #[test]
    fn fixture_spawn_retries_only_pre_child_text_busy_with_bounded_budget(){
        let(mut attempts,mut pauses)=(0,0);
        let result=retry_fixture_spawn(||{
            attempts+=1;if attempts==1{Err(io::Error::from_raw_os_error(libc::ETXTBSY))}else{Ok(7)}
        },||{pauses+=1;true});
        assert_eq!(result.unwrap(),7);assert_eq!((attempts,pauses),(2,1));
        let(mut attempts,mut pauses)=(0,0);
        let result=retry_fixture_spawn(||{attempts+=1;Err::<(),_>(io::Error::from_raw_os_error(libc::EACCES))},||{pauses+=1;true});
        assert_eq!(result.unwrap_err().raw_os_error(),Some(libc::EACCES));assert_eq!((attempts,pauses),(1,0));
        let mut attempts=0;
        let result=retry_fixture_spawn(||{attempts+=1;Err::<(),_>(io::Error::from_raw_os_error(libc::ETXTBSY))},||false);
        assert_eq!(result.unwrap_err().raw_os_error(),Some(libc::ETXTBSY));assert_eq!(attempts,1);
        let(mut attempts,mut pauses)=(0,0);
        let result=retry_fixture_spawn(||{attempts+=1;Err::<(),_>(io::Error::from_raw_os_error(libc::ETXTBSY))},||{pauses+=1;true});
        assert_eq!(result.unwrap_err().raw_os_error(),Some(libc::ETXTBSY));
        assert_eq!((attempts,pauses),(FIXTURE_SPAWN_MAX_RETRIES+1,FIXTURE_SPAWN_MAX_RETRIES));
    }
    fn end()->Instant{Instant::now()+Duration::from_secs(10)}
    #[test]
    fn real_linux_signed_fixture_kernel_peer_pidfd_and_exact_packet(){
        let (_root,binary,endpoint)=prepare();let mut child=start(&binary,&endpoint,"normal");
        let mut peer=endpoint.accept(end()).unwrap();assert_eq!(peer.cred.pid,child.0.id() as i32);
        assert_eq!(peer.receive(end()).unwrap(),b"ready");peer.send(b"next",end()).unwrap();
        assert_eq!(peer.receive(end()).unwrap(),b"second");drop(peer);wait_child(&mut child);
        println!("GE_LINUX_COMPANION_KERNEL_PEER signed_synthetic_elf=true peerpidfd=true per_packet_pidfd=true exact_selected_node=true credential_binding=true production_authority=false");
    }
    #[test]
    fn native_linux_packet_io_exact_buffer_deadline_and_truncated_packet_closed(){
        let (_root,binary,endpoint)=prepare();let mut child=start(&binary,&endpoint,"normal");
        let peer=endpoint.accept(end()).unwrap();let mut stream=NativePacketIo::from_peer(peer,end()).unwrap();
        let mut first=[0u8;2];stream.read_exact(&mut first).unwrap();assert_eq!(&first,b"re");
        let mut second=[0u8;3];stream.read_exact(&mut second).unwrap();assert_eq!(&second,b"ady");
        stream.write_all(b"next").unwrap();let mut ready=[0u8;6];stream.read_exact(&mut ready).unwrap();assert_eq!(&ready,b"second");
        stream.deadline=Instant::now();let mut output=[0x55u8;2];assert_eq!(stream.read(&mut output).unwrap_err().kind(),io::ErrorKind::TimedOut);
        assert_eq!(output,[0x55;2]);assert!(stream.channel.closed);drop(stream);wait_child(&mut child);
        let (_root,binary,endpoint)=prepare();let _child=start(&binary,&endpoint,"oversize");
        let peer=endpoint.accept(end()).unwrap();let mut stream=NativePacketIo::from_peer(peer,end()).unwrap();
        let mut first=[0;5];stream.read_exact(&mut first).unwrap();stream.write_all(b"next").unwrap();
        let mut output=[0x55u8;16];assert!(stream.read(&mut output).is_err());assert_eq!(output,[0x55;16]);assert!(stream.channel.closed);
        assert!(stream.write(b"denied").is_err());
    }
    #[test]
    fn real_linux_foreign_inherited_packet_fd_rights_and_truncation_deny(){
        for mode in ["fork","rights","oversize"]{
            let (_root,binary,endpoint)=prepare();let _child=start(&binary,&endpoint,mode);
            let mut peer=endpoint.accept(end()).unwrap();assert_eq!(peer.receive(end()).unwrap(),b"ready");
            peer.send(b"next",end()).unwrap();assert!(peer.receive(end()).is_err(),"{mode}");
            assert!(peer.closed);assert_eq!(peer.send(b"no",end()),Err(Error::Closed));
        }
    }
    #[test]
    fn real_linux_same_bytes_other_inode_selected_replacement_and_exit_deny(){
        let (root,binary,endpoint)=prepare();let clone=root.path().join("other");
        copy_fixture(&binary,&clone);let _child=start(&clone,&endpoint,"normal");
        assert!(endpoint.accept(end()).is_err());
        let (root,binary,endpoint)=prepare();let _child=start(&binary,&endpoint,"normal");
        let mut peer=endpoint.accept(end()).unwrap();assert_eq!(peer.receive(end()).unwrap(),b"ready");
        let old=root.path().join("old");fs::rename(&binary,&old).unwrap();copy_fixture(&old,&binary);
        assert_eq!(peer.send(b"no",end()),Err(Error::Changed));
        let (_root,binary,endpoint)=prepare();let mut child=start(&binary,&endpoint,"exit");
        let mut peer=endpoint.accept(end()).unwrap();assert_eq!(peer.receive(end()).unwrap(),b"ready");
        // The peer can exit between our successful send and post-send recheck.
        let _=peer.send(b"next",end());wait_child(&mut child);
        assert!(peer.recheck().is_err());
    }
}

// Deliberately absent from default application or release features. The
// dedicated isolated preview runner is the only caller. No generic native
// endpoint selection, authority mint or external provider integration.
#[cfg(feature="native-companion-fixture")]
pub(in crate::extensions::broker) mod fixture {
    use super::*;
    use std::{io::{self,Read,Write},path::Path};
    use zeroize::Zeroize;
    const ROOT_PREFIX:&str="ge-native-companion-fixture-";
    const PEER_NAME:&str="ge-native-companion-fixture-peer";
    const HOST_NAME:&str="ge-native-companion-fixture";
    const SLOT:&str="peer-slot";
    fn mapped(_:Error)->&'static str{"fixture kernel peer identity unavailable or changed"}
    fn private_root(path:&Path)->Result<()>{
        if path.parent()!=Some(Path::new("/tmp"))||!path.file_name().and_then(|n|n.to_str()).is_some_and(|s|s.starts_with(ROOT_PREFIX))||
            fs::canonicalize(path).map_err(|_|Error::Denied)?!=path{return Err(Error::Denied)}
        let m=fs::symlink_metadata(path).map_err(|_|Error::Denied)?;let (uid,_)=local_user()?;
        if !m.is_dir()||m.file_type().is_symlink()||m.uid()!=uid||m.mode()&0o777!=0o700{return Err(Error::Denied)}Ok(())
    }
    fn expected(path:&Path,sha:[u8;32])->Result<ExpectedImage>{
        if !path.is_absolute()||fs::canonicalize(path).map_err(|_|Error::Denied)?!=path{return Err(Error::Denied)}
        let parent=ExactDirectory::capture(path.parent().ok_or(Error::Denied)?).map_err(|_|Error::Changed)?;
        let name=CString::new(path.file_name().ok_or(Error::Denied)?.as_bytes()).map_err(|_|Error::Denied)?;
        let mut retained=file_at(parent.held_file(),&name,libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_NONBLOCK)?;
        let stamp=image_stamp(&retained)?;
        if image_hash(&mut retained,stamp)?!=sha{return Err(Error::Changed)}
        let mut expected=ExpectedImage{parent,name,retained,stamp,sha};expected.recheck()?;Ok(expected)
    }
    fn slot(path:&Path)->Result<ExactDirectory>{
        let root=path.parent().ok_or(Error::Denied)?;private_root(root)?;
        if path.file_name().and_then(|n|n.to_str())!=Some(SLOT){return Err(Error::Denied)}
        let directory=ExactDirectory::capture(path).map_err(|_|Error::Changed)?;
        let m=directory.held_file().metadata().map_err(|_|Error::Changed)?;
        if m.uid()!=local_user()?.0||m.mode()&0o777!=0o700{return Err(Error::Denied)}
        Ok(directory)
    }
    pub(in crate::extensions::broker) struct FixtureEndpoint{endpoint:Endpoint,path:PathBuf}
    pub(in crate::extensions::broker) struct FixtureChannel{channel:PeerChannel}
    pub(in crate::extensions::broker) fn bind(dir:&Path,peer_elf:&Path,signed_sha:[u8;32])->std::result::Result<FixtureEndpoint,&'static str>{
        let perform=||->Result<FixtureEndpoint>{
            let directory=slot(dir)?;
            let root=dir.parent().ok_or(Error::Denied)?;
            if peer_elf!=root.join(PEER_NAME){return Err(Error::Denied)}
            let expected=expected(peer_elf,signed_sha)?;
            let endpoint=Endpoint::bind(EndpointPermit{directory,expected})?;
            let path=endpoint.guard.path();Ok(FixtureEndpoint{endpoint,path})
        };
        perform().map_err(mapped)
    }
    impl FixtureEndpoint{
        pub(in crate::extensions::broker) fn path(&self)->&Path{&self.path}
        pub(in crate::extensions::broker) fn verify_owner_only(&self)->std::result::Result<(),&'static str>{
            self.endpoint.owner_mode.as_ref().ok_or("fixture socket ownership guard absent")?.verify(true).map_err(mapped)
        }
        pub(in crate::extensions::broker) fn accept(mut self,deadline:Instant)->std::result::Result<(FixtureChannel,FixtureOwnerMode),&'static str>{
            let mode=self.endpoint.owner_mode.take().ok_or("fixture socket ownership guard absent")?;
            mode.verify(true).map_err(mapped)?;
            let channel=self.endpoint.accept(deadline).map_err(mapped)?;
            mode.verify(true).map_err(mapped)?;
            Ok((FixtureChannel{channel},FixtureOwnerMode{mode}))
        }
    }
    pub(in crate::extensions::broker) struct FixtureOwnerMode{mode:OwnerSocketMode}
    impl FixtureOwnerMode{
        pub(in crate::extensions::broker) fn recheck(&self)->std::result::Result<(),&'static str>{self.mode.verify(true).map_err(mapped)}
        pub(in crate::extensions::broker) fn verify_closed(&self)->std::result::Result<(),&'static str>{self.mode.verify_closed().map_err(mapped)}
    }
    impl FixtureChannel{
        pub(in crate::extensions::broker) fn check_image(&mut self,device:u64,inode:u64,size:u64,sha:[u8;32])->std::result::Result<(),&'static str>{
            let image=&self.channel.expected;
            if image.stamp.dev!=device||image.stamp.ino!=inode||image.stamp.len!=size||image.sha!=sha{return Err("fixture selected image differs from authenticated peer");}
            self.channel.recheck().map_err(mapped)
        }
        pub(in crate::extensions::broker) fn packet_io(self,deadline:Instant)->std::result::Result<PacketIo,&'static str>{
            NativePacketIo::from_peer(self.channel,deadline).map_err(mapped)
        }
    }
    // The separately started fixed peer authenticates the kernel listener
    // against its nonsecret independently pinned fixture host PID/image.
    // No user provider/argv execution, no endpoint discovery or TCP fallback.
    pub(in crate::extensions::broker) fn connect(path:&Path,host_elf:&Path,host_pid:i32,host_sha:[u8;32],deadline:Instant)->std::result::Result<FixtureChannel,&'static str>{
        let perform=||->Result<FixtureChannel>{
            deadline_ok(deadline)?;
            if path.file_name().and_then(|n|n.to_str())!=Some(SOCK_NAME)||host_elf.file_name().and_then(|n|n.to_str())!=Some(HOST_NAME)||host_pid<=0||
                host_pid==std::process::id() as i32{return Err(Error::Denied)}
            let directory=slot(path.parent().ok_or(Error::Denied)?)?;
            let m=fs::symlink_metadata(path).map_err(|_|Error::Changed)?;
            let guard=EndpointGuard{directory,node:SocketNode{dev:m.dev(),ino:m.ino()},unlink_on_drop:false};
            guard.recheck()?;let expected=expected(host_elf,host_sha)?;
            let b=path.as_os_str().as_bytes();
            // SAFETY: initialized sockaddr for one fixed filesystem name.
            let mut addr:libc::sockaddr_un=unsafe{mem::zeroed()};addr.sun_family=libc::AF_UNIX as libc::sa_family_t;
            if b.len()>=addr.sun_path.len(){return Err(Error::Denied)}
            for (slot,byte) in addr.sun_path.iter_mut().zip(b){*slot=*byte as libc::c_char;}
            // SAFETY: local packet socket only.
            let fd=owned(unsafe{libc::socket(libc::AF_UNIX,libc::SOCK_SEQPACKET|libc::SOCK_CLOEXEC|libc::SOCK_NONBLOCK,0)})?;
            // SAFETY: fully initialized address. No automatic connect retries.
            let ret=unsafe{libc::connect(fd.as_raw_fd(),(&addr as *const libc::sockaddr_un).cast(),mem::size_of::<libc::sockaddr_un>() as libc::socklen_t)};
            if ret!=0{
                if std::io::Error::last_os_error().raw_os_error()!=Some(libc::EINPROGRESS){return Err(io())}
                wait_fd(fd.as_raw_fd(),libc::POLLOUT,deadline,None)?;
                if socket_option(fd.as_raw_fd(),libc::SO_ERROR)?!=0{return Err(Error::Denied)}
            }
            // Set after filesystem connect (do not autobind an abstract address).
            // Native host sends no bootstrap until explicit consent completes.
            set_option(fd.as_raw_fd(),libc::SO_PASSCRED)?;
            set_option(fd.as_raw_fd(),SO_PASSPIDFD)?;
            let mut channel=PeerChannel::capture(fd,guard,expected)?;
            if channel.cred.pid!=host_pid{return Err(Error::Denied)}
            channel.recheck()?;Ok(FixtureChannel{channel})
        };
        perform().map_err(mapped)
    }
    /// Same native bounded stream used by the fixture only with its separate
    /// fixture endpoint authority. Terminal fixture helpers remain scoped.
    pub(in crate::extensions::broker) type PacketIo=NativePacketIo;
    // Host-only terminal operation, after authenticated Closed. A zero-length
    // SEQPACKET record is NOT EOF, even if the peer subsequently half-closes.
    // SO_PASSCRED and SO_PASSPIDFD attach ancillary data to every packet.
    // Deliberately provide NO control buffer: Linux discards ancillary data,
    // closes unreceived SCM_RIGHTS/PIDFD descriptors and sets MSG_CTRUNC.
    // True EOF has no control message. Never parse or expose terminal bytes.
    fn terminal_peer_eof(fd:RawFd,deadline:Instant)->std::result::Result<(),&'static str>{
        if socket_option(fd,libc::SO_PASSCRED).map_err(mapped)?!=1||
            socket_option(fd,SO_PASSPIDFD).map_err(mapped)?!=1{return Err("fixture terminal credential options unavailable")}
        loop{
            deadline_ok(deadline).map_err(mapped)?;
            let remaining=deadline.saturating_duration_since(Instant::now()).as_millis().max(1).min(i32::MAX as u128) as i32;
            let mut p=libc::pollfd{fd,events:libc::POLLIN|libc::POLLRDHUP|libc::POLLHUP,revents:0};
            // SAFETY: exact held connected socket only.
            let n=unsafe{libc::poll(&mut p,1,remaining)};
            if n==0{return Err("fixture terminal peer EOF timeout")}
            if n<0{if io::Error::last_os_error().raw_os_error()==Some(libc::EINTR){continue;}return Err("fixture terminal peer poll failed")}
            if p.revents&(libc::POLLERR|libc::POLLNVAL)!=0{return Err("fixture terminal peer poll invalid")}
            let mut byte=[0_u8;1];
            let mut iov=libc::iovec{iov_base:byte.as_mut_ptr().cast(),iov_len:byte.len()};
            // SAFETY: initialized header/writable byte, no control buffer;
            // no received descriptor can be installed in the caller.
            let mut msg:libc::msghdr=unsafe{mem::zeroed()};msg.msg_iov=&mut iov;msg.msg_iovlen=1;
            let count=unsafe{libc::recvmsg(fd,&mut msg,libc::MSG_DONTWAIT|libc::MSG_CMSG_CLOEXEC)};
            if count<0{
                if matches!(io::Error::last_os_error().raw_os_error(),Some(libc::EINTR)|Some(libc::EAGAIN)){continue;}
                return Err("fixture terminal peer recv failed")
            }
            if count!=0||msg.msg_controllen!=0||msg.msg_flags&(libc::MSG_TRUNC|libc::MSG_CTRUNC)!=0{
                return Err("fixture trailing terminal packet or ancillary data")
            }
            if p.revents&(libc::POLLRDHUP|libc::POLLHUP)==0{return Err("fixture terminal zero without peer half-close")}
            return Ok(())
        }
    }
    fn shutdown_fixture_write(fd:RawFd)->std::result::Result<(),&'static str>{
        // SAFETY: exact held connected socket, no new I/O path.
        if unsafe{libc::shutdown(fd,libc::SHUT_WR)}!=0{return Err("fixture terminal write shutdown failed")}
        Ok(())
    }
    // Dedicated fixed host binary preflight; no filesystem path, peer
    // process, provider, secret, or authority. Exercises the SAME kernel
    // EOF classifier used by the fixture exchange.
    pub(in crate::extensions::broker) fn verify_terminal_close()->std::result::Result<(),&'static str>{
        local_user().map_err(mapped)?;
        fn pair()->std::result::Result<(OwnedFd,OwnedFd),&'static str>{
            let mut fds=[-1;2];
            // SAFETY: writable pair for fixed private AF_UNIX packet socket.
            if unsafe{libc::socketpair(libc::AF_UNIX,libc::SOCK_SEQPACKET|libc::SOCK_CLOEXEC|libc::SOCK_NONBLOCK,0,fds.as_mut_ptr())}!=0{
                return Err("fixture terminal preflight socketpair unavailable")
            }
            let a=owned(fds[0]).map_err(mapped)?;let b=owned(fds[1]).map_err(mapped)?;
            for fd in [&a,&b]{set_option(fd.as_raw_fd(),libc::SO_PASSCRED).map_err(mapped)?;set_option(fd.as_raw_fd(),SO_PASSPIDFD).map_err(mapped)?;}
            Ok((a,b))
        }
        let deadline=||Instant::now()+Duration::from_secs(2);
        let (a,b)=pair()?;
        shutdown_fixture_write(a.as_raw_fd())?;
        terminal_peer_eof(b.as_raw_fd(),deadline())?;
        shutdown_fixture_write(b.as_raw_fd())?;
        terminal_peer_eof(a.as_raw_fd(),deadline())?;
        for packet in [&b""[..],&b"trailing"[..]]{
            let (a,b)=pair()?;
            // SAFETY: bounded fixed synthetic packet, including zero-length.
            let n=unsafe{libc::send(b.as_raw_fd(),packet.as_ptr().cast(),packet.len(),libc::MSG_NOSIGNAL)};
            if n!=packet.len() as isize{return Err("fixture terminal preflight packet send unavailable")}
            shutdown_fixture_write(b.as_raw_fd())?;
            if terminal_peer_eof(a.as_raw_fd(),deadline())!=Err("fixture trailing terminal packet or ancillary data"){
                return Err("fixture terminal preflight failed to reject trailing packet")
            }
        }
        // Also check the actual descriptor-passing negative without using
        // any file or process outside these private socketpairs. A zero-byte
        // record with SCM_RIGHTS must be denied and leave the exact FD set
        // unchanged; no ancillary descriptors are ever accepted.
        fn fd_set()->std::result::Result<Vec<String>,&'static str>{
            let mut fds=Vec::new();
            for entry in fs::read_dir("/proc/self/fd").map_err(|_|"fixture terminal FD inventory unavailable")?{
                let name=entry.map_err(|_|"fixture terminal FD inventory unavailable")?.file_name();
                let name=name.into_string().map_err(|_|"fixture terminal FD inventory malformed")?;
                if name.parse::<RawFd>().ok().filter(|v|*v>=0).is_none(){return Err("fixture terminal FD inventory malformed")}
                fds.push(name);
            }
            fds.sort();Ok(fds)
        }
        let (a,b)=pair()?;
        let before=fd_set()?;
        let mut control=[0_usize;8];
        let mut empty=[0_u8;1];
        let mut iov=libc::iovec{iov_base:empty.as_mut_ptr().cast(),iov_len:0};
        // SAFETY: aligned bounded control buffer; initialized socket FD
        // and exact single SCM_RIGHTS header. No unrelated descriptor.
        let sent=unsafe{
            let mut msg:libc::msghdr=mem::zeroed();
            msg.msg_iov=&mut iov;msg.msg_iovlen=1;
            msg.msg_control=control.as_mut_ptr().cast();
            msg.msg_controllen=libc::CMSG_SPACE(mem::size_of::<RawFd>() as u32) as usize;
            if msg.msg_controllen>mem::size_of_val(&control){return Err("fixture terminal rights buffer unavailable")}
            let c=libc::CMSG_FIRSTHDR(&msg);
            if c.is_null(){return Err("fixture terminal rights header unavailable")}
            (*c).cmsg_level=libc::SOL_SOCKET;(*c).cmsg_type=libc::SCM_RIGHTS;
            (*c).cmsg_len=libc::CMSG_LEN(mem::size_of::<RawFd>() as u32) as usize;
            std::ptr::write_unaligned(libc::CMSG_DATA(c).cast::<RawFd>(),a.as_raw_fd());
            libc::sendmsg(b.as_raw_fd(),&msg,libc::MSG_NOSIGNAL)
        };
        if sent!=0{return Err("fixture terminal rights send unavailable")}
        shutdown_fixture_write(b.as_raw_fd())?;
        if terminal_peer_eof(a.as_raw_fd(),deadline())!=Err("fixture trailing terminal packet or ancillary data"){
            return Err("fixture terminal preflight failed to reject descriptor passing")
        }
        if fd_set()?!=before{return Err("fixture terminal preflight descriptor inventory changed")}
        Ok(())
    }
    impl NativePacketIo{
        /// Host retains its live identity/path until the old fixed peer
        /// finishes its final send/flush and observes real write-half EOF.
        /// All live identity and consent checks precede this terminal phase;
        /// it issues no frame and accepts no subsequent data.
        pub(in crate::extensions::broker) fn finish_host_after_closed(&mut self)->std::result::Result<(),&'static str>{
            if self.cursor!=self.buffer.len(){return Err("fixture trailing buffered bytes")}
            self.check().map_err(|_|"fixture terminal host identity denied")?;
            let fd=self.channel.fd.as_raw_fd();
            shutdown_fixture_write(fd)?;
            terminal_peer_eof(fd,self.deadline)
        }
        /// After the authenticated Closed frame only, require exact socket EOF.
        /// Host may already unlink its private listener node: path absence
        /// alone is NOT accepted or treated as a protocol result. No data or
        /// further operation is exposed, and any trailing byte denies.
        pub(in crate::extensions::broker) fn await_fixture_eof(&mut self)->std::result::Result<(),&'static str>{
            if self.cursor!=self.buffer.len(){return Err("fixture trailing buffered bytes")}
            loop{
                deadline_ok(self.deadline).map_err(mapped)?;
                let remaining=self.deadline.saturating_duration_since(Instant::now()).as_millis().max(1).min(i32::MAX as u128) as i32;
                let mut p=libc::pollfd{fd:self.channel.fd.as_raw_fd(),events:libc::POLLIN|libc::POLLHUP,revents:0};
                // SAFETY: exact owned socket, no new path or process lookup.
                let n=unsafe{libc::poll(&mut p,1,remaining)};
                if n==0{return Err("fixture peer close timeout")}
                if n<0{if std::io::Error::last_os_error().raw_os_error()==Some(libc::EINTR){continue;}return Err("fixture peer close poll failed")}
                let mut byte=[0_u8;1];
                // SAFETY: inspect only EOF/trailing byte on held socket,
                // never return or parse untrusted data after Closed.
                let count=unsafe{libc::recv(self.channel.fd.as_raw_fd(),byte.as_mut_ptr().cast(),1,libc::MSG_PEEK|libc::MSG_DONTWAIT)};
                if count==0{self.channel.close();return Ok(())}
                if count>0{return Err("fixture trailing socket bytes")}
                if std::io::Error::last_os_error().raw_os_error()==Some(libc::EAGAIN){continue;}
                return Err("fixture peer close did not prove EOF")
            }
        }
    }

}
