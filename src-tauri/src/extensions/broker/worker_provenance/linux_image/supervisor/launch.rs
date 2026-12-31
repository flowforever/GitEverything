//! Exact affine Linux private launch handoff. Production entry remains sealed:
//! no installed signer/owner grant, delegated resource confinement or trusted
//! post-exec readiness issuer yet. Real kernel launch mechanics below consume
//! the already authenticated immutable image, never a path or caller FD.
use super::*;
use super::super::{PreparedTransport,SealedCandidate};
use super::{host_guard::ParentWatch,reaper::{Registry,Ticket},transport::Exchange};
#[cfg(test)]
use super::transport::TransportError;
use std::os::fd::FromRawFd;

const READY:&[u8;8]=b"GEWRDY1\n";
const MIN_PRIVATE_FD:libc::c_int=16;
const READY_FD:libc::c_int=3;
const IMAGE_FD:libc::c_int=4;
const NO_NEW_PRIVS:libc::c_int=libc::PR_SET_NO_NEW_PRIVS;
const MAX_CPU:libc::rlim_t=5;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum LaunchError{Identity,Kernel,Reservation,Image,Preflight,NotReady,TimedOut}

// Deliberately no production constructor until real deployment trust,
// owner lease, exact context and delegated OS limits are independently issued.
// In particular, neither a signed image, a synthetic fixture nor this
// readiness stream can instantiate the authority.
enum MissingConfinementAuthority{}
pub(super) struct LaunchAuthorization{atomic:MissingAtomicLaunchAuthority,_containment:MissingConfinementAuthority}

/// Private exact descriptor duplicate for deterministic child dup3 targets.
/// CLOEXEC, no arbitrary descriptor returned to renderer or caller.
fn high_fd(fd:libc::c_int)->std::result::Result<OwnedFd,LaunchError>{
    let fd=unsafe{libc::fcntl(fd,libc::F_DUPFD_CLOEXEC,MIN_PRIVATE_FD)};
    if fd<MIN_PRIVATE_FD{return Err(LaunchError::Kernel);}
    Ok(unsafe{OwnedFd::from_raw_fd(fd)})
}
fn ready_pair()->std::result::Result<(OwnedFd,OwnedFd),LaunchError>{
    let mut fds=[-1;2];
    if unsafe{libc::pipe2(fds.as_mut_ptr(),libc::O_CLOEXEC|libc::O_NONBLOCK)}!=0{return Err(LaunchError::Kernel);}
    Ok((unsafe{OwnedFd::from_raw_fd(fds[0])},unsafe{OwnedFd::from_raw_fd(fds[1])}))
}
fn null_stderr()->std::result::Result<OwnedFd,LaunchError>{
    // Fixed system device only, not a caller path. Reject alias or ordinary
    // file. The child never opens a host path or passes this FD to guest code.
    let fd=unsafe{libc::open(c"/dev/null".as_ptr(),libc::O_WRONLY|libc::O_CLOEXEC|libc::O_NOFOLLOW|libc::O_NONBLOCK)};
    if fd<0{return Err(LaunchError::Kernel);}
    let fd=unsafe{OwnedFd::from_raw_fd(fd)};
    let mut s:libc::stat=unsafe{std::mem::zeroed()};
    if unsafe{libc::fstat(fd.as_raw_fd(),&mut s)}!=0||s.st_mode&libc::S_IFMT!=libc::S_IFCHR||s.st_uid!=0||
        libc::major(s.st_rdev)!=1||libc::minor(s.st_rdev)!=3{return Err(LaunchError::Identity);}
    high_fd(fd.as_raw_fd())
}
struct ChildDescriptors{socket:OwnedFd,stderr:OwnedFd,ready:OwnedFd,image:OwnedFd}
impl ChildDescriptors{
    fn new(transport:&PreparedTransport,ready:&OwnedFd)->std::result::Result<Self,LaunchError>{
        // Disjoint high-owned copies ensure dup3(src,fixed) never aliases
        // another source and cannot clobber image/readiness during remap.
        Ok(Self{socket:high_fd(transport._pair.child_fd())?,stderr:null_stderr()?,
            ready:high_fd(ready.as_raw_fd())?,image:high_fd(transport.sealed.image.as_raw_fd())?})
    }
}
fn limit(resource:libc::c_int,value:libc::rlim_t)->bool{
    let v=libc::rlimit{rlim_cur:value,rlim_max:value};
    unsafe{libc::setrlimit(resource as _,&v)==0}
}
unsafe fn child_exec(watch:&ParentWatch,fd:&ChildDescriptors)->!{
    // Post-clone continuation: fixed syscalls only, no allocation, unwinding,
    // logging, Rust callbacks or application/guest work before exec.
    let good=unsafe{libc::getuid()==libc::geteuid()&&libc::getgid()==libc::getegid()&&libc::geteuid()!=0};
    if !good||unsafe{libc::chdir(c"/".as_ptr())}!=0||!limit(libc::RLIMIT_CORE as libc::c_int,0)||!limit(libc::RLIMIT_FSIZE as libc::c_int,0)||!limit(libc::RLIMIT_NOFILE as libc::c_int,64)||!limit(libc::RLIMIT_CPU as libc::c_int,MAX_CPU){
        unsafe{libc::_exit(125)}
    }
    // No privileged exec allowed: staged worker is exact regular 0500 sealed
    // anonymous inode, no set-id or file-capability installation.
    if unsafe{libc::prctl(NO_NEW_PRIVS,1 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)}!=0||
        !unsafe{watch.arm_child()}{unsafe{libc::_exit(125)}}
    let pairs=[(fd.socket.as_raw_fd(),0,0),(fd.socket.as_raw_fd(),1,0),(fd.stderr.as_raw_fd(),2,0),
        (fd.ready.as_raw_fd(),READY_FD,0),(fd.image.as_raw_fd(),IMAGE_FD,libc::O_CLOEXEC)];
    for (from,to,flags) in pairs{if unsafe{libc::dup3(from,to,flags)}!=to{unsafe{libc::_exit(125)}}}
    // Drops all ambient inherited file handles, including the parent-watch FD
    // after the death signal is armed, before any guest data or trusted exec.
    if unsafe{libc::syscall(libc::SYS_close_range,5u32,u32::MAX,0u32)}!=0{unsafe{libc::_exit(125)}}
    let argv=[c"git-everything-plugin-host".as_ptr(),c"--worker-v1".as_ptr(),std::ptr::null()];
    let envp=[c"GE_WORKER_READY_FD=3".as_ptr(),std::ptr::null()];
    // Exactly the sealed image object, not a pathname or loader selected by
    // the caller. The trusted static worker must independently self-seal and
    // report its private readiness before dispatch. Old images never report it.
    unsafe{libc::syscall(libc::SYS_execveat,IMAGE_FD,c"".as_ptr(),argv.as_ptr(),envp.as_ptr(),libc::AT_EMPTY_PATH);libc::_exit(125)}
}

/// Held, unarmed exact child. Reaper owns the process through every failure.
/// No output publisher, no renderer data, no dispatch or lease issuer.
#[must_use="retain or cancel the held Worker; no implicit dispatch"]
pub(super) struct HeldLaunch{sealed:SealedCandidate,ticket:Ticket,ready:Option<OwnedFd>,bytes:[u8;8],used:usize,eof:bool,deadline:Instant}
impl HeldLaunch{
    pub(super) fn cancel(&self){self.ticket.cancel();}
    /// Nonblocking readiness observation. A fixed byte stream is an exact
    /// transport handshake only, not an OS/signer/consent attestation.
    pub(super) fn check_ready(&mut self)->std::result::Result<bool,LaunchError>{
        if Instant::now()>=self.deadline{self.cancel();self.ready.take();return Err(LaunchError::TimedOut);}
        if self.eof{return Ok(true);}
        let Some(fd)=&self.ready else{return Err(LaunchError::NotReady);};
        let mut buffer=[0u8;9];
        let rc=unsafe{libc::read(fd.as_raw_fd(),buffer.as_mut_ptr().cast(),buffer.len())};
        if rc<0{
            match errno(){libc::EAGAIN|libc::EINTR=>return Ok(false),_=>{self.cancel();self.ready.take();return Err(LaunchError::Kernel);}}
        }
        if rc==0{
            if self.used!=READY.len()||&self.bytes!=READY{self.cancel();self.ready.take();return Err(LaunchError::Preflight);}
            if self.sealed.inspect_static_shape().is_err(){self.cancel();self.ready.take();return Err(LaunchError::Image);}
            self.eof=true;self.ready.take();return Ok(true);
        }
        let n=rc as usize;
        let Some(end)=self.used.checked_add(n) else{self.cancel();self.ready.take();return Err(LaunchError::Preflight);};
        if end>READY.len()||buffer[..n]!=READY[self.used..end]{self.cancel();self.ready.take();return Err(LaunchError::Preflight);}
        self.bytes[self.used..end].copy_from_slice(&buffer[..n]);self.used=end;Ok(false)
    }
}
impl Drop for HeldLaunch{fn drop(&mut self){self.ticket.cancel();}}

/// All allocations/descriptors and affine slot are prepared before clone.
/// Every successfully created child is immediately transferred to durable
/// reaper ownership, including failed Supervisor validation.
pub(super) fn spawn(mut transport:PreparedTransport,registry:&Registry,request:Vec<u8>,lifetime:Duration,authority:LaunchAuthorization)
    ->std::result::Result<HeldLaunch,LaunchError>{
    if lifetime.is_zero()||lifetime>MAX_OPERATION||!transport::valid_request_size(&request){return Err(LaunchError::Preflight);}
    let deadline=Instant::now().checked_add(lifetime).ok_or(LaunchError::Preflight)?;
    transport.recheck().map_err(|_|LaunchError::Image)?;
    let reservation=registry.reserve().map_err(|_|LaunchError::Reservation)?;
    let response=transport::PreparedResponse::prepare().map_err(|_|LaunchError::Reservation)?;
    let watch=ParentWatch::own_process().map_err(|_|LaunchError::Identity)?;
    let (ready_read,ready_write)=ready_pair()?;
    let fd=ChildDescriptors::new(&transport,&ready_write)?;
    // Revalidate exact source/image immediately before process creation.
    transport.recheck().map_err(|_|LaunchError::Image)?;
    let creation=unsafe{create_atomic_child(AtomicLaunchAuthority::Production(authority.atomic))}.map_err(|_|LaunchError::Kernel)?;
    match creation{
        AtomicCreation::Child=>unsafe{child_exec(&watch,&fd)},
        AtomicCreation::Parent(child)=>{
            let PreparedTransport{sealed,_pair}=transport;
            let host=_pair.into_host();
            drop(fd);drop(ready_write);drop(watch);
            let remaining=deadline.saturating_duration_since(Instant::now());
            let supervisor=match Supervisor::from_atomic(child,remaining){
                Ok(owner)=>owner,
                Err((_error,child))=>{
                    // Exact raw child creation receipt is not dropped when
                    // validation fails. Keep a cleanup-only owner in reserved
                    // slot and never dispatch. No guessed signal target.
                    let owner=Supervisor::cleanup_only(child);
                    let ticket=reservation.adopt(Exchange::cleanup_only(owner));
                    ticket.cancel();drop(ticket);return Err(LaunchError::Preflight);
                }
            };
            let ticket=reservation.adopt(Exchange::join_prepared(supervisor,host,request,response));
            Ok(HeldLaunch{sealed,ticket,ready:Some(ready_read),bytes:[0;8],used:0,eof:false,deadline})
        }
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn failed_atomic_validation_is_retained_and_reaped_without_dispatch(){
        let registry=Registry::new().expect("private owner before clone");
        let reservation=registry.reserve().expect("affine reservation");
        match unsafe{create_atomic_child(AtomicLaunchAuthority::FixedSyntheticChild)}.expect("actual fixed clone"){
            AtomicCreation::Child=>unsafe{libc::poll(std::ptr::null_mut(),0,5000);libc::_exit(125)},
            AtomicCreation::Parent(child)=>{
                // Deliberate invalid lifetime exercises the actual affine
                // validation failure, not a caller-manufactured PID.
                let (_,child)=match Supervisor::from_atomic(child,Duration::ZERO){
                    Ok(_)=>panic!("invalid bound admitted"),
                    Err(returned)=>returned,
                };
                let ticket=reservation.adopt(Exchange::cleanup_only(Supervisor::cleanup_only(child)));
                ticket.cancel();
                let deadline=Instant::now()+Duration::from_secs(3);
                loop{
                    match ticket.take(){
                        reaper::TicketOutcome::Pending=>{},
                        reaper::TicketOutcome::ReapedFailure(TransportError::Cancelled)=>break,
                        result=>panic!("unexpected cleanup-only outcome: {result:?}"),
                    }
                    assert!(Instant::now()<deadline,"exact cleanup receipt missing");
                    std::thread::sleep(Duration::from_millis(5));
                }
                drop(ticket);registry.request_shutdown();
                while !registry.status().stopped{
                    assert!(Instant::now()<deadline,"cleanup-only owner not stopped");
                    std::thread::sleep(Duration::from_millis(5));
                }
                assert_eq!(registry.status().pending,0);
            }
        }
    }
    #[test]
    fn private_launch_fds_are_cloexec_and_never_reuse_fixed_targets(){
        let (r,w)=ready_pair().unwrap();
        for fd in [&r,&w]{
            let moved=high_fd(fd.as_raw_fd()).unwrap();
            assert!(moved.as_raw_fd()>=MIN_PRIVATE_FD);
            assert_ne!(moved.as_raw_fd(),READY_FD);assert_ne!(moved.as_raw_fd(),IMAGE_FD);
            assert_ne!(unsafe{libc::fcntl(moved.as_raw_fd(),libc::F_GETFD)}&libc::FD_CLOEXEC,0);
        }
        assert!(null_stderr().unwrap().as_raw_fd()>=MIN_PRIVATE_FD);
        assert!(!transport::valid_request_size(&[]));
    }
}
