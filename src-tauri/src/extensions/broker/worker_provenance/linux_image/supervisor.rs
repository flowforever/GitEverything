//! Exact Linux pidfd child lifecycle. Atomic creation remains sealed; no
//! executable launch, path, PID or FD API.
//! A future private atomic launcher must construct the owned kernel receipt
//! and transfer it to a durable supervisor owner. Production has no issuer.
use std::{
    io,
    os::fd::{AsRawFd,OwnedFd},
    time::{Duration,Instant},
};

pub(super) mod transport;
mod reaper;
mod host_guard;
mod launch;
mod resource_lease;

const PIDFD_IDTYPE:libc::idtype_t=3; // Linux UAPI P_PIDFD
const MAX_OPERATION:Duration=Duration::from_secs(10);
const MAX_SETTLE:Duration=Duration::from_millis(250);
type Result<T>=std::result::Result<T,Error>;

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Error{InvalidBound,IdentityUnavailable,OwnershipLost,Kernel(i32)}
fn errno()->i32{io::Error::last_os_error().raw_os_error().unwrap_or(libc::EIO)}
fn kernel_error()->Error{Error::Kernel(errno())}

/// Private atomic launch receipt. Its future issuer MUST own the exact
/// CLONE_PIDFD result or reviewed equivalent from child creation, not
/// pidfd_open on a caller-supplied/post-hoc PID. No public constructor,
/// Clone, serialization or numeric fallback. The expected PID is only a
/// redundant waitid identity check, never a signal or wait target.
struct AtomicChild{pidfd:OwnedFd,expected_pid:libc::pid_t}

// No production authority issuer exists. Only the own synthetic child's
// fixed fixture may create an atomic kernel receipt today.
enum MissingAtomicLaunchAuthority {}
enum AtomicLaunchAuthority {
    #[allow(dead_code)]
    Production(MissingAtomicLaunchAuthority),
    #[cfg(test)]
    FixedSyntheticChild,
}
#[must_use]
enum AtomicCreation {
    Parent(AtomicChild),
    Child,
}

/// Exact CLONE_PIDFD producer, never opens a pidfd from a numeric caller
/// process. No arbitrary flags, path, credentials, namespace/elevation,
/// or fallback. Loading the sealed image and obtaining real OS/consent
/// authority remain prerequisites for an actual production caller.
///
/// SAFETY: the child continuation MUST perform only fixed async-signal-safe
/// syscall operations until exec/_exit; never allocate, lock, panic, unwind,
/// invoke arbitrary callbacks, or run application code after clone.
unsafe fn create_atomic_child(_authority:AtomicLaunchAuthority)->Result<AtomicCreation>{
    use std::os::fd::FromRawFd;
    let mut fd:libc::c_int=-1;
    // All unsupported clone fields are zero: no CLONE_VM/FILES/THREAD,
    // parent reassignment, namespace, or caller-selected task ID.
    let mut args:libc::clone_args=unsafe{std::mem::zeroed()};
    args.flags=libc::CLONE_PIDFD as u64;
    args.pidfd=(&mut fd as *mut libc::c_int) as u64;
    args.exit_signal=libc::SIGCHLD as u64;
    let rc=unsafe{libc::syscall(libc::SYS_clone3,&args,std::mem::size_of::<libc::clone_args>())};
    if rc<0{return Err(kernel_error());}
    if rc==0{return Ok(AtomicCreation::Child);}
    // Linux CLONE_PIDFD promises a fresh descriptor at child creation.
    // An invalid kernel receipt never authorizes a numeric adoption.
    if fd<0 || rc>libc::pid_t::MAX as libc::c_long{return Err(Error::IdentityUnavailable);}
    Ok(AtomicCreation::Parent(AtomicChild{
        // SAFETY: successful clone3 transferred the owned parent pidfd.
        pidfd:unsafe{OwnedFd::from_raw_fd(fd)},expected_pid:rc as libc::pid_t,
    }))
}

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Exit{Code(u8),Signal{number:i32,core_dumped:bool}}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Cause{Natural,Cancelled,TimedOut}
/// Exact direct child was reaped via its held pidfd. No process-tree,
/// pipe cleanup, worker-response authentication or publication authority.
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
struct Terminal{cause:Cause,exit:Exit}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
enum Observation{Pending,Reaped(Terminal)}

fn observe_exit(child:&AtomicChild,peek:bool)->Result<Option<Exit>>{
    let mut info:libc::siginfo_t=unsafe{std::mem::zeroed()};
    let options=libc::WEXITED|libc::WNOHANG|if peek{libc::WNOWAIT}else{0};
    let rc=unsafe{libc::waitid(PIDFD_IDTYPE,child.pidfd.as_raw_fd() as libc::id_t,&mut info,options)};
    if rc!=0{
        let err=errno();
        return Err(if err==libc::ECHILD{Error::OwnershipLost}else{Error::Kernel(err)});
    }
    // POSIX/Linux: zero si_pid means no waitable state with WNOHANG.
    let actual=unsafe{info.si_pid()};
    if actual==0{return Ok(None);}
    if actual!=child.expected_pid||info.si_signo!=libc::SIGCHLD{return Err(Error::OwnershipLost);}
    let status=unsafe{info.si_status()};
    let exit=match info.si_code{
        libc::CLD_EXITED if (0..=255).contains(&status)=>Exit::Code(status as u8),
        libc::CLD_KILLED|libc::CLD_DUMPED if status>0&&status<=64=>
            Exit::Signal{number:status,core_dumped:info.si_code==libc::CLD_DUMPED},
        _=>return Err(Error::OwnershipLost),
    };
    Ok(Some(exit))
}

/// A lifecycle owner must retain this object through a pending cleanup;
/// bounded settle cannot guarantee kernel death (e.g. an uninterruptible
/// task). There is intentionally no release/detach method. The production
/// launcher/long-lived reaper registry is still absent. Rust Drop only
/// closes the owned descriptor, never manufactures cleanup; such a registry
/// must guarantee it cannot drop an unresolved process.
#[must_use="retain the exact pidfd until actual waitid reaping"]
struct Supervisor{
    child:AtomicChild,
    deadline:Instant,
    cause:Cause,
    signal_sent:bool,
    terminal:Option<Terminal>,
    ownership_lost:bool,
}

impl Supervisor{

    /// Retain an exact raw child creation receipt solely for cleanup if any
    /// later admission validation fails. This does not reauthorize a child
    /// with invalid bounds/FD metadata, and never returns response bytes.
    /// An actual waitid ownership failure remains unresolved and retained.
    fn cleanup_only(child:AtomicChild)->Self{
        Self{child,deadline:Instant::now(),cause:Cause::Cancelled,signal_sent:false,terminal:None,ownership_lost:false}
    }
    /// Keep ownership even if validation fails: an eventual real launcher
    /// owns recovery of the returned affine receipt, never a guessed PID.
    fn from_atomic(child:AtomicChild,lifetime:Duration)->std::result::Result<Self,(Error,AtomicChild)>{
        if lifetime.is_zero()||lifetime>MAX_OPERATION{return Err((Error::InvalidBound,child));}
        let Some(deadline)=Instant::now().checked_add(lifetime) else{return Err((Error::InvalidBound,child));};
        let flags=unsafe{libc::fcntl(child.pidfd.as_raw_fd(),libc::F_GETFD)};
        if child.expected_pid<=0||flags<0||flags&libc::FD_CLOEXEC==0{
            return Err((Error::IdentityUnavailable,child));
        }
        if let Err(e)=observe_exit(&child,true){return Err((e,child));}
        Ok(Self{child,deadline,cause:Cause::Natural,signal_sent:false,terminal:None,ownership_lost:false})
    }

    fn note_deadline(&mut self){
        if self.terminal.is_none()&&self.cause==Cause::Natural&&Instant::now()>=self.deadline{
            self.cause=Cause::TimedOut;
        }
    }
    fn check_ownership<T>(&mut self,result:Result<T>)->Result<T>{
        if matches!(&result,Err(Error::OwnershipLost)){self.ownership_lost=true;}
        result
    }
    fn reap_if_ready(&mut self)->Result<Observation>{
        if self.ownership_lost{return Err(Error::OwnershipLost);}
        if let Some(t)=self.terminal{return Ok(Observation::Reaped(t));}
        let peek=observe_exit(&self.child,true);
        let Some(expected)=self.check_ownership(peek)? else{return Ok(Observation::Pending);};
        // Reap exactly the same owned pidfd, never a numeric wait. Compare
        // the immutable terminal status observed before consuming it. Another
        // reaper or inconsistent receipt is a fail-closed ownership loss.
        let reaped=observe_exit(&self.child,false);
        if self.check_ownership(reaped)?!=Some(expected){
            self.ownership_lost=true;return Err(Error::OwnershipLost);
        }
        // A deadline may have elapsed during the exact kernel transaction.
        self.note_deadline();
        let terminal=Terminal{cause:self.cause,exit:expected};
        self.terminal=Some(terminal);
        Ok(Observation::Reaped(terminal))
    }

    fn signal_kill(&mut self)->Result<()>{
        if self.ownership_lost{return Err(Error::OwnershipLost);}
        if self.signal_sent||self.terminal.is_some(){return Ok(());}
        let rc=unsafe{libc::syscall(libc::SYS_pidfd_send_signal,
            self.child.pidfd.as_raw_fd(),libc::SIGKILL,std::ptr::null::<libc::siginfo_t>(),0u32)};
        if rc==0{self.signal_sent=true;return Ok(());}
        // ESRCH can race with an actual child exit; only exact waitid reaping
        // can prove terminal cleanup. Never claim that signal success proves
        // death, and never signal the redundant numeric PID.
        if errno()==libc::ESRCH{
            return match self.reap_if_ready()?{
                Observation::Reaped(_)=>Ok(()),
                Observation::Pending=>Err(Error::Kernel(libc::ESRCH)),
            };
        }
        Err(kernel_error())
    }

    /// Monotonic deadline is evaluated before consuming an unobserved exit:
    /// if an expired/cancelled operation races completion it cannot become a
    /// natural success. No locks/callbacks/guest IO in this lifecycle.
    fn tick(&mut self)->Result<Observation>{
        self.note_deadline();
        let observed=self.reap_if_ready()?;
        if observed!=Observation::Pending{return Ok(observed);}
        if self.cause!=Cause::Natural{
            self.signal_kill()?;
            return self.reap_if_ready();
        }
        Ok(Observation::Pending)
    }
    fn cancel(&mut self)->Result<Observation>{
        self.note_deadline();
        if self.terminal.is_none()&&self.cause==Cause::Natural{self.cause=Cause::Cancelled;}
        self.tick()
    }

    /// Bounded waiting of at most MAX_SETTLE. A pending result retains the
    /// exact owner, who must continue settlement even after operation timeout.
    /// It is never permission to discard the process or accept its output.
    fn settle(&mut self,budget:Duration)->Result<Observation>{
        if budget.is_zero()||budget>MAX_SETTLE{return Err(Error::InvalidBound);}
        let until=Instant::now().checked_add(budget).ok_or(Error::InvalidBound)?;
        loop{
            let observed=self.tick()?;
            if observed!=Observation::Pending{return Ok(observed);}
            let now=Instant::now();
            if now>=until{return Ok(Observation::Pending);}
            let wake=if self.cause==Cause::Natural{until.min(self.deadline)}else{until};
            let remaining=wake.saturating_duration_since(now);
            // Do not request a kernel wait past the remaining budget.
            // Return pending rather than spin for a sub-millisecond interval.
            let ms=remaining.as_millis().min(250) as libc::c_int;
            if ms==0{return self.tick();}
            let mut pollfd=libc::pollfd{fd:self.child.pidfd.as_raw_fd(),events:libc::POLLIN,revents:0};
            let rc=unsafe{libc::poll(&mut pollfd,1,ms)};
            if rc<0{
                if errno()==libc::EINTR{continue;}
                return Err(kernel_error());
            }
            if pollfd.revents&!(libc::POLLIN|libc::POLLHUP)!=0{return Err(Error::IdentityUnavailable);}
            // Readiness/HUP alone is never a terminal receipt. Loop through
            // exact waitid before returning (even after a time budget).
        }
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use std::{env,io::{Read,Write},os::fd::FromRawFd,process::{Child,ChildStdin,Command,Stdio}};
    const MODE:&str="GE_INTERNAL_PIDFD_FIXED_CHILD";
    const TEST:&str="extensions::broker::worker_provenance::linux_image::supervisor::tests::fixed_child_waits_for_pipe";

    #[test]
    fn fixed_child_waits_for_pipe(){
        if env::var_os(MODE).as_deref()!=Some(std::ffi::OsStr::new("fixed")){return;}
        let mut data=[0;1];std::io::stdin().read_exact(&mut data).unwrap();assert_eq!(data,[b'x']);
    }
    struct Fixture{
        supervisor:Supervisor,
        stdin:Option<ChildStdin>,
        // Child is retained only for test setup and never used to wait/signal
        // once pidfd ownership has been adopted. Production atomic receipt
        // must originate from a launch that creates the pidfd atomically.
        _child:Child,
    }
    impl Fixture{
        fn new(lifetime:Duration)->Self{
            let mut child=Command::new(env::current_exe().unwrap()).args(["--exact",TEST,"--nocapture"])
                .env_clear().env(MODE,"fixed").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().unwrap();
            let pid=child.id() as libc::pid_t;
            // Fixed freshly-owned direct libtest child, unreaped, no external
            // PID and no competing reaper. NOT a production adoption method.
            let fd=unsafe{libc::syscall(libc::SYS_pidfd_open,pid,0u32)};
            if fd<0{
                // Only fixture failure cleanup: release the fixed pipe child
                // and wait for it, no numeric signal and no positive test.
                drop(child.stdin.take());let _=child.wait();panic!("required pidfd unavailable");
            }
            let receipt=AtomicChild{pidfd:unsafe{OwnedFd::from_raw_fd(fd as libc::c_int)},expected_pid:pid};
            let supervisor=match Supervisor::from_atomic(receipt,lifetime){
                Ok(s)=>s,
                Err((_e,_receipt))=>{
                    drop(child.stdin.take());let _=child.wait();panic!("fixed child ownership unavailable")
                }
            };
            let stdin=child.stdin.take();Self{supervisor,stdin,_child:child}
        }
        fn finish(&mut self)->Terminal{
            let until=Instant::now()+Duration::from_secs(5);
            loop{
                match self.supervisor.settle(Duration::from_millis(100)).unwrap(){
                    Observation::Reaped(t)=>return t,
                    Observation::Pending=>assert!(Instant::now()<until,"exact child did not settle"),
                }
            }
        }
        fn release(&mut self){
            self.stdin.take().unwrap().write_all(b"x").unwrap();
        }
    }
    impl Drop for Fixture{
        fn drop(&mut self){
            // Synthetic helper only: closing stdin releases the fixed fixture.
            // Never a substitute tree cleanup or production ownership receipt.
            let _=self.stdin.take();
            if self.supervisor.terminal.is_none(){
                let _=self.supervisor.cancel();
                let until=Instant::now()+Duration::from_secs(2);
                while self.supervisor.terminal.is_none()&&Instant::now()<until{
                    if self.supervisor.settle(Duration::from_millis(100)).is_err(){break;}
                }
                if self.supervisor.terminal.is_none(){
                    eprintln!("fixed synthetic child cleanup not independently reaped");
                    if !std::thread::panicking(){panic!("required exact child cleanup missing");}
                }
            }
        }
    }

    #[test]
    fn pidfd_supervisor_exact_cancel_reap_and_foreign_child_remains_live(){
        let mut a=Fixture::new(Duration::from_secs(5));
        let mut b=Fixture::new(Duration::from_secs(5));
        assert_eq!(a.supervisor.tick(),Ok(Observation::Pending));
        assert_eq!(b.supervisor.tick(),Ok(Observation::Pending));
        a.supervisor.cancel().unwrap();
        let terminal=a.finish();
        assert_eq!(terminal,Terminal{cause:Cause::Cancelled,exit:Exit::Signal{number:libc::SIGKILL,core_dumped:false}});
        assert_eq!(a.supervisor.tick(),Ok(Observation::Reaped(terminal)));
        assert_eq!(a.supervisor.cancel(),Ok(Observation::Reaped(terminal)));
        // Verify actual kernel reaping and stale-handle denial, without any
        // attempt to signal another process or a reused PID.
        assert_eq!(observe_exit(&a.supervisor.child,false),Err(Error::OwnershipLost));
        let rc=unsafe{libc::syscall(libc::SYS_pidfd_send_signal,a.supervisor.child.pidfd.as_raw_fd(),
            0,std::ptr::null::<libc::siginfo_t>(),0u32)};
        assert_eq!(rc,-1);assert_eq!(errno(),libc::ESRCH);
        assert_eq!(b.supervisor.tick(),Ok(Observation::Pending));
        b.release();
        assert_eq!(b.finish(),Terminal{cause:Cause::Natural,exit:Exit::Code(0)});
    }

    #[test]
    fn pidfd_supervisor_pending_budget_then_deadline_kills_and_reaps(){
        let mut f=Fixture::new(Duration::from_secs(5));
        assert_eq!(f.supervisor.settle(Duration::from_millis(10)),Ok(Observation::Pending));
        assert_eq!(f.supervisor.settle(Duration::ZERO),Err(Error::InvalidBound));
        assert_eq!(f.supervisor.settle(Duration::from_secs(1)),Err(Error::InvalidBound));
        // Test-only shortens the real monotonic deadline after the actual
        // pending observation; no host scheduling assumption before setup.
        f.supervisor.deadline=Instant::now()+Duration::from_millis(10);
        let t=f.finish();
        assert_eq!(t,Terminal{cause:Cause::TimedOut,exit:Exit::Signal{number:libc::SIGKILL,core_dumped:false}});
        assert_eq!(f.supervisor.cancel(),Ok(Observation::Reaped(t)));
    }

    #[test]
    fn pidfd_supervisor_cancel_before_consumed_exit_cannot_be_natural_success(){
        let mut f=Fixture::new(Duration::from_secs(5));f.release();
        // Wait only for readiness of exact pidfd, never consume/reap yet.
        let mut p=libc::pollfd{fd:f.supervisor.child.pidfd.as_raw_fd(),events:libc::POLLIN,revents:0};
        assert_eq!(unsafe{libc::poll(&mut p,1,2000)},1);
        assert_eq!(observe_exit(&f.supervisor.child,true),Ok(Some(Exit::Code(0))));
        assert_eq!(f.supervisor.cancel(),Ok(Observation::Reaped(Terminal{cause:Cause::Cancelled,exit:Exit::Code(0)})));
    }
}
