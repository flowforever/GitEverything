//! Linux held AF_UNIX seqpacket identity and bounded frame transport. The
//! future platform provisioner must independently authenticate service image,
//! protected endpoint/owner, OS namespace, four anchors and session key before
//! providing this *already connected* exact socket. Neither a path, uid/pid,
//! a kernel socket credential nor a peer-controlled frame is such authority.
//! Kernel-approved SCM_CREDENTIALS/SCM_PIDFD do not prove an unforgeable
//! sender against privileged credential override. Provisioning must exclude
//! untrusted privileged sharing/namespace interference and authenticate the
//! existing frame HMAC separately; receipt signatures remain independent.
//! No connect/listen, filesystem lookup, service launch, key or privilege.
//! Only the fixed anonymous local test pair is currently constructible.
use super::*;
use std::os::fd::{AsRawFd,FromRawFd,OwnedFd,RawFd};

// Linux UAPI asm-generic/socket.h, supported x86_64/aarch64 Linux only.
// Older kernels lacking SO_PEERPIDFD are unavailable, never a PID-only fallback.
const PEER_PIDFD:libc::c_int=77;
const COOKIE:libc::c_int=57;
const PASS_PIDFD:libc::c_int=76;
const SCM_PIDFD:libc::c_int=4;
// Linux UAPI linux/magic.h: only pidfs provides unique process identity by inode.
const PID_FS_MAGIC:libc::c_long=0x50494446;
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct Peer{pid:libc::pid_t,uid:libc::uid_t,gid:libc::gid_t}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct Id{dev:libc::dev_t,ino:libc::ino_t}
fn stat(fd:RawFd)->TrustResult<(Id,libc::mode_t)>{
    let mut raw=std::mem::MaybeUninit::<libc::stat>::zeroed();
    if unsafe{libc::fstat(fd,raw.as_mut_ptr())}!=0{return Err(TrustError::Unavailable);}
    let raw=unsafe{raw.assume_init()};Ok((Id{dev:raw.st_dev,ino:raw.st_ino},raw.st_mode))
}
// Older anon-inode pidfds may share dev+ino across distinct processes.
// Never compare them as identity; require the kernel pidfs superblock first.
fn pidfd_id(fd:RawFd)->TrustResult<Id>{
    let mut raw=std::mem::MaybeUninit::<libc::statfs>::zeroed();
    if unsafe{libc::fstatfs(fd,raw.as_mut_ptr())}!=0{return Err(TrustError::Unavailable);}
    if unsafe{raw.assume_init()}.f_type as libc::c_long!=PID_FS_MAGIC{return Err(TrustError::Unavailable);}
    let id=stat(fd)?.0;
    if id.ino==0{return Err(TrustError::Unavailable);}Ok(id)
}
fn option<T:Copy>(fd:RawFd,key:libc::c_int,mut value:T)->TrustResult<T>{
    let mut len=std::mem::size_of::<T>() as libc::socklen_t;
    if unsafe{libc::getsockopt(fd,libc::SOL_SOCKET,key,(&mut value as *mut T).cast(),&mut len)}!=0||len as usize!=std::mem::size_of::<T>(){
        return Err(TrustError::Unavailable);
    }Ok(value)
}
fn cloexec(fd:RawFd)->TrustResult<()>{
    let flags=unsafe{libc::fcntl(fd,libc::F_GETFD)};
    if flags<0||flags&libc::FD_CLOEXEC==0{return Err(TrustError::Unavailable);}Ok(())
}
fn cred(fd:RawFd)->TrustResult<Peer>{
    let r=option(fd,libc::SO_PEERCRED,libc::ucred{pid:0,uid:0,gid:0})?;
    if r.pid<=0||r.uid==libc::uid_t::MAX||r.gid==libc::gid_t::MAX{return Err(TrustError::Unavailable);}
    Ok(Peer{pid:r.pid,uid:r.uid,gid:r.gid})
}
fn peer_pidfd(fd:RawFd)->TrustResult<OwnedFd>{
    let raw=option(fd,PEER_PIDFD,-1 as libc::c_int)?;
    if raw<0{return Err(TrustError::Unavailable);}
    let handle=unsafe{OwnedFd::from_raw_fd(raw)};cloexec(handle.as_raw_fd())?;Ok(handle)
}
fn peer_live(fd:RawFd)->TrustResult<()>{
    let mut entry=libc::pollfd{fd,events:libc::POLLIN,revents:0};
    if unsafe{libc::poll(&mut entry,1,0)}!=0||entry.revents!=0{return Err(TrustError::Stale);}Ok(())
}
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
struct SocketIdentity{file:Id,cookie:u64,peer:Peer,pidfd:Id}
fn observe(socket:RawFd,pidfd:RawFd)->TrustResult<SocketIdentity>{
    cloexec(socket)?;cloexec(pidfd)?;peer_live(pidfd)?;
    let(file,mode)=stat(socket)?;
    if mode&libc::S_IFMT!=libc::S_IFSOCK||option(socket,libc::SO_DOMAIN,0i32)?!=libc::AF_UNIX||
        option(socket,libc::SO_TYPE,0i32)?!=libc::SOCK_SEQPACKET||option(socket,libc::SO_ACCEPTCONN,0i32)?!=0||
        option(socket,libc::SO_PASSCRED,0i32)?!=1||option(socket,PASS_PIDFD,0i32)?!=1{return Err(TrustError::Unavailable);}
    let cookie=option(socket,COOKIE,0u64)?;
    let peer=cred(socket)?;let p=peer_pidfd(socket)?;
    let id=pidfd_id(pidfd)?;
    if cookie==0||id.ino==0||pidfd_id(p.as_raw_fd())?!=id{return Err(TrustError::Stale);}
    peer_live(p.as_raw_fd())?;peer_live(pidfd)?;
    Ok(SocketIdentity{file,cookie,peer,pidfd:id})
}
/// Read-only identity preflight plus held kernel socket and pidfd. The missing
/// real provisioner must establish the expected identity from its own held
/// trusted launch/endpoint receipt (not from this observer). No legitimate
/// `NativeProvisioningInputs::from_platform` construction yet exists.
struct HeldLinuxPeer{socket:Option<OwnedFd>,pidfd:OwnedFd,expected:SocketIdentity,deadline:Instant}
impl HeldLinuxPeer{
    fn from_provisioned(authority:MissingNativeAuthenticatedServiceAuthority,_socket:OwnedFd,_pidfd:OwnedFd,
        _expected:SocketIdentity,_deadline:Instant)->TrustResult<Self>{match authority{}}
    #[cfg(test)]
    fn fixture(socket:OwnedFd,deadline:Instant)->TrustResult<Self>{
        load_deadline(deadline)?;let pidfd=peer_pidfd(socket.as_raw_fd())?;
        let expected=observe(socket.as_raw_fd(),pidfd.as_raw_fd())?;
        Ok(Self{socket:Some(socket),pidfd,expected,deadline})
    }
    fn check(&self)->TrustResult<RawFd>{
        if Instant::now()>=self.deadline{return Err(TrustError::Expired);}
        let sock=self.socket.as_ref().ok_or(TrustError::Stale)?.as_raw_fd();
        if observe(sock,self.pidfd.as_raw_fd())?!=self.expected{return Err(TrustError::Stale);}
        Ok(sock)
    }
    fn wait(&self,events:libc::c_short)->TrustResult<RawFd>{
        loop{
            let fd=self.check()?;let left=self.deadline.saturating_duration_since(Instant::now());
            let millis=left.as_millis().max(1).min(i32::MAX as u128) as i32;
            let mut e=[libc::pollfd{fd,events,revents:0},libc::pollfd{fd:self.pidfd.as_raw_fd(),events:libc::POLLIN,revents:0}];
            let n=unsafe{libc::poll(e.as_mut_ptr(),e.len() as libc::nfds_t,millis)};
            if n<0{if std::io::Error::last_os_error().raw_os_error()==Some(libc::EINTR){continue;}return Err(TrustError::Unavailable);}
            self.check()?;
            if e[1].revents!=0||e[0].revents&(libc::POLLERR|libc::POLLHUP|libc::POLLNVAL)!=0{return Err(TrustError::Stale);}
            if n>0&&e[0].revents&events!=0{return Ok(fd);}
        }
    }
    fn exchange_inner(&mut self,request:&[u8],max_reply:usize,deadline:Instant)->TrustResult<Vec<u8>>{
        if request.len()<HEADER+TAG||request.len()>MAX_FRAME||max_reply!=MAX_FRAME||deadline!=self.deadline{return Err(TrustError::Invalid);}
        let fd=self.wait(libc::POLLOUT)?;
        if Instant::now()>=self.deadline{return Err(TrustError::Expired);}
        // One send only; ambiguous delivery is never retransmitted, even EINTR.
        let n=unsafe{libc::send(fd,request.as_ptr().cast(),request.len(),libc::MSG_DONTWAIT|libc::MSG_NOSIGNAL)};
        if n!=request.len() as isize{return Err(TrustError::Unavailable);}
        self.check()?;
        let fd=self.wait(libc::POLLIN)?;
        if Instant::now()>=self.deadline{return Err(TrustError::Expired);}
        let reply=receive(fd,self.expected,max_reply)?;
        self.check()?;Ok(reply)
    }
}
impl ProtectedTransport for HeldLinuxPeer{
    fn exchange(&mut self,request:&[u8],max_reply:usize,deadline:Instant)->TrustResult<Vec<u8>>{
        let result=self.exchange_inner(request,max_reply,deadline);
        if result.is_err(){self.socket.take();}result
    }
}
// Use an aligned and bounded control buffer larger than Linux SCM_MAX_FD
// plus ucred and SCM_PIDFD; every delivered SCM_RIGHTS fd is closed even on rejected input.
// No use/adoption of ancillary fds. MSG_CMSG_CLOEXEC covers rejected rights.
fn receive(fd:RawFd,expected:SocketIdentity,max:usize)->TrustResult<Vec<u8>>{
    if max!=MAX_FRAME{return Err(TrustError::Invalid);}
    let mut raw=vec![0u8;max];let mut control=[0usize;256];
    let mut iov=libc::iovec{iov_base:raw.as_mut_ptr().cast(),iov_len:raw.len()};
    let mut msg:libc::msghdr=unsafe{std::mem::zeroed()};
    msg.msg_iov=&mut iov;msg.msg_iovlen=1;msg.msg_control=control.as_mut_ptr().cast();msg.msg_controllen=std::mem::size_of_val(&control);
    let n=unsafe{libc::recvmsg(fd,&mut msg,libc::MSG_DONTWAIT|libc::MSG_CMSG_CLOEXEC)};
    if n<0{return Err(TrustError::Unavailable);}
    let mut seen=None;let mut sender_pidfd=None;let mut invalid=(msg.msg_flags&(libc::MSG_TRUNC|libc::MSG_CTRUNC))!=0;
    // Kernel-populated control buffer. Validate lengths before dereference;
    // exact credentials and live kernel sender pidfd allowed. Any received rights always closed.
    let header=unsafe{libc::CMSG_LEN(0)} as usize;
    let mut off=0usize;let total=msg.msg_controllen.min(std::mem::size_of_val(&control));
    while off+header<=total{
        let c=unsafe{&*control.as_ptr().cast::<u8>().add(off).cast::<libc::cmsghdr>()};
        let len=c.cmsg_len as usize;
        if len<header||len>total-off{invalid=true;break;}
        let data=unsafe{control.as_ptr().cast::<u8>().add(off+header)};
        let payload=len-header;
        if c.cmsg_level==libc::SOL_SOCKET&&c.cmsg_type==libc::SCM_CREDENTIALS&&payload==std::mem::size_of::<libc::ucred>(){
            let r=unsafe{data.cast::<libc::ucred>().read_unaligned()};
            if seen.replace(Peer{pid:r.pid,uid:r.uid,gid:r.gid}).is_some(){invalid=true;}
        }else if c.cmsg_level==libc::SOL_SOCKET&&c.cmsg_type==SCM_PIDFD&&payload==std::mem::size_of::<RawFd>(){
            let received=unsafe{data.cast::<RawFd>().read_unaligned()};
            if received<0{invalid=true;}else{
                let handle=unsafe{OwnedFd::from_raw_fd(received)};
                if cloexec(handle.as_raw_fd()).is_err()||peer_live(handle.as_raw_fd()).is_err()||
                    pidfd_id(handle.as_raw_fd())!=Ok(expected.pidfd)||sender_pidfd.replace(handle).is_some(){invalid=true;}
            }
        }else{
            invalid=true;
            if c.cmsg_level==libc::SOL_SOCKET&&matches!(c.cmsg_type,libc::SCM_RIGHTS|SCM_PIDFD){
                for i in 0..payload/std::mem::size_of::<RawFd>(){
                    let received=unsafe{data.cast::<RawFd>().add(i).read_unaligned()};
                    if received>=0{drop(unsafe{OwnedFd::from_raw_fd(received)});}
                }
            }
        }
        let alignment=std::mem::size_of::<usize>();off+=(len+alignment-1)&!(alignment-1);
    }
    if invalid||seen!=Some(expected.peer)||sender_pidfd.is_none()||(n as usize)<HEADER+TAG||n as usize>max{return Err(TrustError::Invalid);}
    raw.truncate(n as usize);Ok(raw)
}

#[cfg(test)]
mod tests{
    use super::*;
    fn pair(kind:libc::c_int)->(OwnedFd,OwnedFd){
        let mut fds=[-1;2];assert_eq!(unsafe{libc::socketpair(libc::AF_UNIX,kind|libc::SOCK_CLOEXEC,0,fds.as_mut_ptr())},0);
        (unsafe{OwnedFd::from_raw_fd(fds[0])},unsafe{OwnedFd::from_raw_fd(fds[1])})
    }
    fn passcred(socket:&OwnedFd){let value=1i32;for opt in [libc::SO_PASSCRED,PASS_PIDFD]{assert_eq!(unsafe{libc::setsockopt(socket.as_raw_fd(),libc::SOL_SOCKET,opt,(&value as *const i32).cast(),4)},0);}}
    fn deadline()->Instant{Instant::now()+Duration::from_secs(3)}
    fn send(socket:&OwnedFd,raw:&[u8]){assert_eq!(unsafe{libc::send(socket.as_raw_fd(),raw.as_ptr().cast(),raw.len(),libc::MSG_NOSIGNAL)},raw.len() as isize);}
    #[test]
    fn protected_linux_peer_pidfs_identity_rejects_non_pidfs_and_distinct_process(){
        let(h,_p)=pair(libc::SOCK_SEQPACKET);assert!(pidfd_id(h.as_raw_fd()).is_err());
        let(raw_a,raw_b)=unsafe{(libc::syscall(libc::SYS_pidfd_open,libc::getpid(),0),libc::syscall(libc::SYS_pidfd_open,libc::getpid(),0))};
        assert!(raw_a>=0&&raw_b>=0);let a=unsafe{OwnedFd::from_raw_fd(raw_a as RawFd)};let b=unsafe{OwnedFd::from_raw_fd(raw_b as RawFd)};
        let same=pidfd_id(a.as_raw_fd()).unwrap();assert_eq!(pidfd_id(b.as_raw_fd()),Ok(same));
        // Only an inert synthetic child, blocked on its anonymous pipe. In the
        // forked child use only async-signal-safe close/read/_exit; no service.
        let mut pipes=[-1;2];assert_eq!(unsafe{libc::pipe2(pipes.as_mut_ptr(),libc::O_CLOEXEC)},0);
        let read=unsafe{OwnedFd::from_raw_fd(pipes[0])};let write=unsafe{OwnedFd::from_raw_fd(pipes[1])};
        let child=unsafe{libc::fork()};
        if child==0{unsafe{libc::close(pipes[1]);let mut byte=0u8;let _=libc::read(pipes[0],(&mut byte as *mut u8).cast(),1);libc::_exit(0);}}
        assert!(child>0);drop(read);
        // Observe and retire the exact direct child before asserting any
        // identity result. No PID signal/kill, no launch or service authority.
        let raw=unsafe{libc::syscall(libc::SYS_pidfd_open,child,0)};
        let observed=if raw>=0{let peer=unsafe{OwnedFd::from_raw_fd(raw as RawFd)};pidfd_id(peer.as_raw_fd())}else{Err(TrustError::Unavailable)};
        let byte=0u8;let released=loop{let n=unsafe{libc::write(write.as_raw_fd(),(&byte as *const u8).cast(),1)};if n<0&&std::io::Error::last_os_error().raw_os_error()==Some(libc::EINTR){continue;}break n;};
        drop(write);let mut status=0;let waited=loop{let n=unsafe{libc::waitpid(child,&mut status,0)};if n<0&&std::io::Error::last_os_error().raw_os_error()==Some(libc::EINTR){continue;}break n;};
        assert_eq!(waited,child);assert_eq!(released,1);assert!(libc::WIFEXITED(status));assert_eq!(libc::WEXITSTATUS(status),0);
        assert_ne!(observed.unwrap(),same);
    }
    #[test]
    fn protected_linux_peer_exact_held_seqpacket_exchange_and_credentials(){
        let(host,peer)=pair(libc::SOCK_SEQPACKET);passcred(&host);let d=deadline();
        let mut held=HeldLinuxPeer::fixture(host,d).unwrap();let raw=vec![7;HEADER+TAG];let reply=vec![8;HEADER+TAG];
        // Prequeued synthetic inert bytes test transport only, not HMAC/receipt.
        send(&peer,&reply);assert_eq!(held.exchange(&raw,MAX_FRAME,d).unwrap(),reply);
        let mut seen=vec![0u8;raw.len()];assert_eq!(unsafe{libc::recv(peer.as_raw_fd(),seen.as_mut_ptr().cast(),seen.len(),libc::MSG_DONTWAIT)},raw.len() as isize);assert_eq!(seen,raw);
    }
    #[test]
    fn protected_linux_peer_refuses_stream_passcred_absence_and_wrong_identity(){
        let(h,_p)=pair(libc::SOCK_STREAM);passcred(&h);assert!(HeldLinuxPeer::fixture(h,deadline()).is_err());
        let(h,_p)=pair(libc::SOCK_SEQPACKET);assert!(HeldLinuxPeer::fixture(h,deadline()).is_err());
        let(h,_p)=pair(libc::SOCK_SEQPACKET);passcred(&h);let mut held=HeldLinuxPeer::fixture(h,deadline()).unwrap();held.expected.cookie^=1;
        assert_eq!(held.check(),Err(TrustError::Stale));
    }
    #[test]
    fn protected_linux_peer_truncation_wrong_credentials_and_closed_retire(){
        for mode in 0..3{
            let(h,p)=pair(libc::SOCK_SEQPACKET);passcred(&h);let d=deadline();let mut held=HeldLinuxPeer::fixture(h,d).unwrap();
            let request=vec![7;HEADER+TAG];let reply=vec![8;if mode==0{MAX_FRAME+1}else{HEADER+TAG}];
            if mode==1{held.expected.peer.uid^=1;}
            if mode==2{drop(p);}else{send(&p,&reply);let _keep=&p;assert!(held.exchange(&request,MAX_FRAME,d).is_err());assert!(held.socket.is_none());continue;}
            assert!(held.exchange(&request,MAX_FRAME,d).is_err());assert!(held.socket.is_none());
        }
    }
    #[test]
    fn protected_linux_peer_actual_missing_or_wrong_packet_sender_credentials_rejected(){
        let(h,p)=pair(libc::SOCK_SEQPACKET);passcred(&h);let pidfd=peer_pidfd(h.as_raw_fd()).unwrap();let actual=observe(h.as_raw_fd(),pidfd.as_raw_fd()).unwrap();let raw=vec![8;HEADER+TAG];
        send(&p,&raw);let foreign=SocketIdentity{peer:Peer{uid:actual.peer.uid^1,..actual.peer},..actual};
        assert_eq!(receive(h.as_raw_fd(),foreign,MAX_FRAME),Err(TrustError::Invalid));
        let(h,p)=pair(libc::SOCK_SEQPACKET);send(&p,&raw);
        assert_eq!(receive(h.as_raw_fd(),actual,MAX_FRAME),Err(TrustError::Invalid));
    }
    #[test]
    fn protected_linux_peer_rejects_and_closes_received_rights(){
        let(h,p)=pair(libc::SOCK_SEQPACKET);passcred(&h);let pidfd=peer_pidfd(h.as_raw_fd()).unwrap();
        let expected=observe(h.as_raw_fd(),pidfd.as_raw_fd()).unwrap();
        let mut pipe=[-1;2];assert_eq!(unsafe{libc::pipe2(pipe.as_mut_ptr(),libc::O_CLOEXEC)},0);
        let r=unsafe{OwnedFd::from_raw_fd(pipe[0])};let _w=unsafe{OwnedFd::from_raw_fd(pipe[1])};
        let identity=stat(r.as_raw_fd()).unwrap().0;
        let count=||std::fs::read_dir("/proc/self/fd").unwrap().filter_map(|e|e.ok()).filter_map(|e|e.file_name().to_str()?.parse::<RawFd>().ok()).filter(|fd|stat(*fd).is_ok_and(|x|x.0==identity)).count();
        let before=count();assert_eq!(before,2);
        let mut raw=vec![6u8;HEADER+TAG];let mut iov=libc::iovec{iov_base:raw.as_mut_ptr().cast(),iov_len:raw.len()};
        let mut control=[0usize;8];let mut msg:libc::msghdr=unsafe{std::mem::zeroed()};
        msg.msg_iov=&mut iov;msg.msg_iovlen=1;msg.msg_control=control.as_mut_ptr().cast();
        msg.msg_controllen=unsafe{libc::CMSG_SPACE(std::mem::size_of::<RawFd>() as u32)} as usize;
        unsafe{
            let c=libc::CMSG_FIRSTHDR(&msg);assert!(!c.is_null());(*c).cmsg_level=libc::SOL_SOCKET;(*c).cmsg_type=libc::SCM_RIGHTS;
            (*c).cmsg_len=libc::CMSG_LEN(std::mem::size_of::<RawFd>() as u32) as usize;
            libc::CMSG_DATA(c).cast::<RawFd>().write_unaligned(r.as_raw_fd());
            assert_eq!(libc::sendmsg(p.as_raw_fd(),&msg,libc::MSG_NOSIGNAL),raw.len() as isize);
        }
        assert_eq!(receive(h.as_raw_fd(),expected,MAX_FRAME),Err(TrustError::Invalid));assert_eq!(count(),before);
    }
    #[test]
    fn protected_linux_peer_deadline_and_bounds_sticky_no_retry(){
        let(h,p)=pair(libc::SOCK_SEQPACKET);passcred(&h);let d=deadline();let mut held=HeldLinuxPeer::fixture(h,d).unwrap();
        let raw=vec![7;HEADER+TAG];assert!(held.exchange(&raw,MAX_FRAME-1,d).is_err());assert!(held.socket.is_none());
        let mut byte=0u8;assert_eq!(unsafe{libc::recv(p.as_raw_fd(),(&mut byte as *mut u8).cast(),1,libc::MSG_DONTWAIT)},0);
        let(h,_p)=pair(libc::SOCK_SEQPACKET);passcred(&h);let d=deadline();let mut held=HeldLinuxPeer::fixture(h,d).unwrap();held.deadline=Instant::now();
        let at=held.deadline;assert_eq!(held.exchange(&raw,MAX_FRAME,at),Err(TrustError::Expired));assert!(held.socket.is_none());
    }
}
