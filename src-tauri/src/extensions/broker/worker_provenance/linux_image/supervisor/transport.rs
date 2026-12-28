//! One bounded Linux exchange, joined to the exact owned pidfd. Anonymous
//! socketpair + SHUT_WR supplies worker stdin EOF; MSG_NOSIGNAL prevents a
//! closed/malicious peer from signalling the host. No process creation,
//! launch grant, raw descriptor API, or publication/cleanup authority.
use super::*;
use crate::extensions::worker_readiness::{
    MAX_COMPONENT_BYTES, MAX_CONTEXT_BYTES, MAX_OUTPUT_BYTES,
};
use std::os::fd::FromRawFd;

const MAX_REQUEST: usize = 8 + 16 + 16 + 32 + 32 + 4 + 4 + MAX_COMPONENT_BYTES + MAX_CONTEXT_BYTES;
const MAX_RESPONSE: usize = 8 + 16 + 16 + 32 + 32 + 1 + 4 + MAX_OUTPUT_BYTES;
const MAX_IO_STEP: usize = 16 * 1024;

#[derive(Debug, Copy, Clone, PartialEq, Eq)]
pub(in crate::extensions::broker::worker_provenance::linux_image) enum TransportError {
    Bounds,
    Kernel(i32),
    ResponseObservedBeforeHalfClose,
    ChildFailed,
    Cancelled,
    TimedOut,
    OwnershipLost,
}

/// Fresh anonymous stream pair. No path, external fd, or socket lookup.
/// A future atomic launcher must move only the child half into its reviewed
/// stdio allowlist and close every parent copy of that half.
pub(in crate::extensions::broker::worker_provenance::linux_image) struct PrivatePair {
    host: OwnedFd,
    child: OwnedFd,
}

impl PrivatePair {
    pub(in crate::extensions::broker::worker_provenance::linux_image) fn create() -> std::result::Result<Self, TransportError> {
        let mut fds = [-1; 2];
        if unsafe { libc::socketpair(libc::AF_UNIX, libc::SOCK_STREAM | libc::SOCK_CLOEXEC, 0, fds.as_mut_ptr()) } != 0 {
            return Err(TransportError::Kernel(errno()));
        }
        // SAFETY: successful socketpair transfers two fresh owned descriptors.
        let pair = Self {
            host: unsafe { OwnedFd::from_raw_fd(fds[0]) },
            child: unsafe { OwnedFd::from_raw_fd(fds[1]) },
        };
        for fd in [&pair.host, &pair.child] {
            let flags = unsafe { libc::fcntl(fd.as_raw_fd(), libc::F_GETFD) };
            if flags < 0 || flags & libc::FD_CLOEXEC == 0 {
                return Err(TransportError::Kernel(libc::EIO));
            }
        }
        Ok(pair)
    }
}

#[derive(Debug)]
enum Outcome {
    Pending,
    /// Full input, exact output EOF and natural zero exit reaped by pidfd.
    /// Still untrusted frame bytes: no authorization, Core wire validation,
    /// process-tree containment, or result-publication receipt is implied.
    Response(Vec<u8>),
    /// Failure and independently confirmed direct-child reap.
    Failed(TransportError),
    /// No reaping proof, exact owner must be retained for reconciliation.
    Unresolved(TransportError),
    Taken,
}

/// Failure closes the host socket and discards all buffered bytes. Ownership
/// must persist until an actual reap, even if cancellation or waitid fails.
/// There is no detach/release method and Drop is not cleanup.
#[must_use = "retain exact supervisor until actual reaping"]
struct Exchange {
    supervisor: Supervisor,
    socket: Option<OwnedFd>,
    input: Vec<u8>,
    sent: usize,
    sent_eof: bool,
    output: Vec<u8>,
    received_eof: bool,
    failed: Option<TransportError>,
    taken: bool,
}
impl Exchange {
    // Private post-launch join only. The future trusted launcher must bind
    // this fresh host half to its exact child creation receipt. No production
    // issuer yet exists; only the fixed owned test fixture joins a pair.
    fn new(supervisor: Supervisor, host: OwnedFd, request: Vec<u8>) -> Self {
        let mut exchange = Self {
            supervisor, socket: Some(host), input: request, sent: 0,
            sent_eof: false, output: Vec::with_capacity(MAX_RESPONSE), received_eof: false,
            failed: None, taken: false,
        };
        if exchange.input.is_empty() || exchange.input.len() > MAX_REQUEST {
            exchange.fail(TransportError::Bounds);
        }
        exchange
    }

    fn fail(&mut self, reason: TransportError) {
        self.failed.get_or_insert(reason);
        self.socket.take();
        self.input.clear();
        self.output.clear();
    }

    // Inspect without consuming: buffered data or peer EOF before the host
    // half-close is a protocol error. A stream cannot attest the instant a
    // concurrent peer wrote a byte; EAGAIN only means none were observable
    // here now. Exact response identity/handshake still belongs to Core.
    // EINTR defers this scheduler turn rather than treating it as a clean peek.
    fn check_peer_before_half_close(fd:libc::c_int)->std::result::Result<bool,TransportError>{
        let mut byte=0u8;
        let n=unsafe{libc::recv(fd,(&mut byte as *mut u8).cast(),1,libc::MSG_DONTWAIT|libc::MSG_PEEK)};
        if n>=0{return Err(TransportError::ResponseObservedBeforeHalfClose);}
        match errno(){
            libc::EAGAIN=>Ok(true),
            libc::EINTR=>Ok(false),
            e=>Err(TransportError::Kernel(e)),
        }
    }

    // A scheduler turn never blocks on peer IO: at most two one-byte peeks,
    // one send and one receive capped at 16 KiB each. DONTWAIT is per
    // syscall; the worker remains blocking for normal one-request stdin EOF.
    fn io_step(&mut self) -> std::result::Result<(), TransportError> {
        let fd = self.socket.as_ref().ok_or(TransportError::Kernel(libc::EBADF))?.as_raw_fd();
        if !self.sent_eof {
            if !Self::check_peer_before_half_close(fd)?{return Ok(());}
            let pending = &self.input[self.sent..];
            if !pending.is_empty() {
                let n = unsafe { libc::send(fd, pending.as_ptr().cast(),
                    pending.len().min(MAX_IO_STEP), libc::MSG_DONTWAIT | libc::MSG_NOSIGNAL) };
                if n > 0 {
                    self.sent += n as usize;
                } else if n == 0 {
                    return Err(TransportError::Kernel(libc::EIO));
                } else {
                    let e = errno();
                    if !matches!(e, libc::EINTR | libc::EAGAIN) { return Err(TransportError::Kernel(e)); }
                }
            }
            if self.sent == self.input.len() {
                // Recheck at the final write boundary, without claiming
                // proof against a concurrent write between peek and shutdown.
                if !Self::check_peer_before_half_close(fd)?{return Ok(());}
                if unsafe { libc::shutdown(fd, libc::SHUT_WR) } != 0 {
                    let e = errno();
                    if e == libc::EINTR { return Ok(()); }
                    return Err(TransportError::Kernel(e));
                }
                self.sent_eof = true;
                self.input.clear();
            }
        }
        if !self.received_eof {
            let mut buf = [0u8; MAX_IO_STEP];
            // Request one additional byte at cap: never accept a valid
            // prefix followed by trailing/excess data.
            let len = (MAX_RESPONSE + 1 - self.output.len()).min(buf.len());
            let n = unsafe { libc::recv(fd, buf.as_mut_ptr().cast(), len, libc::MSG_DONTWAIT) };
            if n == 0 {
                if !self.sent_eof { return Err(TransportError::ResponseObservedBeforeHalfClose); }
                self.received_eof = true;
            } else if n > 0 {
                if !self.sent_eof { return Err(TransportError::ResponseObservedBeforeHalfClose); }
                let n = n as usize;
                if n > MAX_RESPONSE - self.output.len() { return Err(TransportError::Bounds); }
                self.output.extend_from_slice(&buf[..n]);
            } else {
                let e = errno();
                if !matches!(e, libc::EINTR | libc::EAGAIN) { return Err(TransportError::Kernel(e)); }
            }
        }
        Ok(())
    }

    fn cancel(&mut self) -> Outcome {
        if self.taken { return Outcome::Taken; }
        // Even if direct child exited naturally, an explicit cancellation
        // before terminal consumption latches failure and discards bytes.
        self.fail(TransportError::Cancelled);
        self.step()
    }

    fn failed_step(&mut self) -> Outcome {
        let reason = self.failed.expect("latched failure");
        match self.supervisor.cancel() {
            Ok(Observation::Pending) => Outcome::Pending,
            Ok(Observation::Reaped(_)) => { self.taken = true; Outcome::Failed(reason) }
            Err(_) => Outcome::Unresolved(reason),
        }
    }

    /// Driven by bounded scheduler turns. A child that has reaped but left
    /// its peer open cannot deliver, and deadline applies even after reaping.
    /// Native launcher/reaper registration and wire validation remain separate.
    fn step(&mut self) -> Outcome {
        if self.taken { return Outcome::Taken; }
        if self.failed.is_some() { return self.failed_step(); }
        if Instant::now() >= self.supervisor.deadline {
            self.fail(TransportError::TimedOut);
            return self.failed_step();
        }
        let observed = match self.supervisor.tick() {
            Ok(observed) => observed,
            Err(_) => { self.fail(TransportError::OwnershipLost); return self.failed_step(); }
        };
        if let Observation::Reaped(t) = observed {
            match t {
                Terminal { cause: Cause::Natural, exit: Exit::Code(0) } => {}
                Terminal { cause: Cause::TimedOut, .. } => self.fail(TransportError::TimedOut),
                Terminal { cause: Cause::Cancelled, .. } => self.fail(TransportError::Cancelled),
                _ => self.fail(TransportError::ChildFailed),
            }
            if self.failed.is_some() { return self.failed_step(); }
        }
        if let Err(e) = self.io_step() { self.fail(e); return self.failed_step(); }
        if Instant::now() >= self.supervisor.deadline {
            self.fail(TransportError::TimedOut);
            return self.failed_step();
        }
        if matches!(observed, Observation::Reaped(Terminal { cause: Cause::Natural, exit: Exit::Code(0) })) {
            if !self.sent_eof {
                self.fail(TransportError::ChildFailed);
                return self.failed_step();
            }
            if self.received_eof {
                self.socket.take();
                self.taken = true;
                return Outcome::Response(std::mem::take(&mut self.output));
            }
        }
        Outcome::Pending
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[derive(Clone,Copy)]
    enum FixedMode{Echo,Oversize,Fail,Wait,EofWait,Early,EarlyDrain}
    fn mode(name:&str)->FixedMode{
        match name{
            "echo"=>FixedMode::Echo,"oversize"=>FixedMode::Oversize,"fail"=>FixedMode::Fail,
            "wait"=>FixedMode::Wait,"eof-wait"=>FixedMode::EofWait,"early"=>FixedMode::Early,
            "early-drain"=>FixedMode::EarlyDrain,
            _=>panic!("unknown fixed test mode"),
        }
    }

    // No allocator/locks/Rust runtime after clone in the fixed child.
    // These test-only helpers touch exactly one socket on fd0. They never
    // read user files, load code, run a Component, or start a descendant.
    fn child_exit(code:libc::c_int)->!{unsafe{libc::_exit(code)}}
    fn child_wait(){
        let two=libc::timespec{tv_sec:2,tv_nsec:0};
        if unsafe{libc::nanosleep(&two,std::ptr::null_mut())}!=0{child_exit(3);}
    }
    fn child_send(data:&[u8]){
        let mut sent=0;
        while sent<data.len(){
            let n=unsafe{libc::send(0,data.as_ptr().add(sent).cast(),data.len()-sent,libc::MSG_NOSIGNAL)};
            if n<=0{child_exit(3);}
            sent+=n as usize;
        }
    }
    fn fixed_child(mode:FixedMode,host_fd:libc::c_int,child_fd:libc::c_int)->!{
        // Child has its own fd table (no CLONE_FILES). Keep only exact
        // fd0 peer; no async-unsafe filesystem iteration or post-fork Rust
        // runtime. A missing close_range/dup3 denies this fixture.
        if child_fd!=0 && unsafe{libc::dup3(child_fd,0,0)}!=0{child_exit(3);}
        if unsafe{libc::syscall(libc::SYS_close_range,1u32,u32::MAX,0u32)}!=0{child_exit(3);}
        for fd in [1,2,host_fd,child_fd]{
            if fd>0&&unsafe{libc::fcntl(fd,libc::F_GETFD)}!=-1{child_exit(3);}
        }
        if matches!(mode,FixedMode::Early){child_send(b"early");child_wait();child_exit(0);}
        if matches!(mode,FixedMode::EarlyDrain){child_send(b"prewritten");}
        let mut request=[0u8;MAX_IO_STEP];
        let mut total=0usize;
        loop{
            let n=unsafe{libc::read(0,request.as_mut_ptr().cast(),request.len())};
            if n<0{child_exit(3);}
            if n==0{break;}
            let n=n as usize;
            if n>request.len(){child_exit(3);}
            total+=n;
            if total>MAX_REQUEST{child_exit(3);}
            if matches!(mode,FixedMode::Echo)&&request[..n].iter().any(|&b|b!=0x5a){child_exit(3);}
        }
        match mode{
            FixedMode::Echo|FixedMode::Oversize=>{
                if matches!(mode,FixedMode::Echo)&&total!=MAX_REQUEST{child_exit(3);}
                let mut remaining=MAX_RESPONSE+usize::from(matches!(mode,FixedMode::Oversize));
                let output=[0x7b;MAX_IO_STEP];
                while remaining>0{
                    let n=remaining.min(output.len());child_send(&output[..n]);remaining-=n;
                }
            }
            FixedMode::Fail=>{child_send(b"untrusted");child_exit(2);}
            FixedMode::Wait|FixedMode::EofWait=>{
                child_send(b"partial");
                if matches!(mode,FixedMode::EofWait)&&unsafe{libc::shutdown(0,libc::SHUT_WR)}!=0{
                    child_exit(3);
                }
                child_wait();
            }
            FixedMode::Early=>child_exit(3),
            // Test-only deliberately prewrites then drains the tiny request to
            // EOF and exits zero. No later response to disguise the ordering.
            FixedMode::EarlyDrain=>{},
        }
        child_exit(0)
    }

    struct Fixture { exchange: Exchange, _retained_peer: Option<OwnedFd> }
    impl Fixture {
        fn start(name: &'static str, lifetime: Duration, request: Vec<u8>) -> Self {
            Self::start_inner(name,lifetime,request,false)
        }
        fn start_inner(name: &'static str, lifetime: Duration, request: Vec<u8>, retain_peer:bool) -> Self {
            let mode=mode(name);
            let PrivatePair { host, child } = PrivatePair::create().unwrap();
            // Negative receipt simulation: parent-owned CLOEXEC copy held open
            // despite actual child exit, no foreign descendant.
            let retained=if retain_peer{Some(child.try_clone().unwrap())}else{None};
            let host_fd=host.as_raw_fd();let child_fd=child.as_raw_fd();
            // SAFETY: child dispatches immediately into syscall-only fixed
            // fixture and _exit. Parent retains the exact atomic pidfd.
            let receipt=match unsafe{create_atomic_child(AtomicLaunchAuthority::FixedSyntheticChild)}{
                Ok(AtomicCreation::Parent(receipt))=>receipt,
                Ok(AtomicCreation::Child)=>fixed_child(mode,host_fd,child_fd),
                Err(e)=>panic!("mandatory atomic CLONE_PIDFD unavailable: {e:?}"),
            };
            drop(child);
            let supervisor=match Supervisor::from_atomic(receipt,lifetime){
                Ok(s)=>s,
                Err((e,owned))=>{
                    // Exact owned fixture recovery only, no numeric fallback.
                    drop(host);drop(retained);
                    unsafe{libc::syscall(libc::SYS_pidfd_send_signal,owned.pidfd.as_raw_fd(),
                        libc::SIGKILL,std::ptr::null::<libc::siginfo_t>(),0u32)};
                    let mut pollfd=libc::pollfd{fd:owned.pidfd.as_raw_fd(),events:libc::POLLIN,revents:0};
                    let ready=unsafe{libc::poll(&mut pollfd,1,1000)};
                    let reaped=if ready>0{observe_exit(&owned,false).is_ok_and(|status|status.is_some())}else{false};
                    panic!("fixed atomic child ownership unavailable: {e:?}; fixture recovery reaped={reaped}");
                }
            };
            Self{exchange:Exchange::new(supervisor,host,request),_retained_peer:retained}
        }
        fn finish(&mut self) -> Outcome {
            let until = Instant::now() + Duration::from_secs(5);
            loop {
                match self.exchange.step() {
                    Outcome::Pending => {
                        assert!(Instant::now() < until, "exact child not settled");
                        std::thread::sleep(Duration::from_millis(1));
                    }
                    terminal => return terminal,
                }
            }
        }
        fn reap_verified(&self) {
            assert!(self.exchange.supervisor.terminal.is_some());
            assert!(self.exchange.socket.is_none());
            assert!(self.exchange.input.is_empty());
            assert!(self.exchange.output.is_empty());
        }
    }
    impl Drop for Fixture {
        fn drop(&mut self) {
            if self.exchange.supervisor.terminal.is_none() {
                let _=self.exchange.cancel();
                let until=Instant::now()+Duration::from_secs(3);
                while self.exchange.supervisor.terminal.is_none() && Instant::now()<until {
                    let _=self.exchange.step(); std::thread::sleep(Duration::from_millis(1));
                }
                if self.exchange.supervisor.terminal.is_none()&&!std::thread::panicking(){
                    panic!("fixed fixture cleanup not independently reaped");
                }
            }
        }
    }

    #[test]
    fn transport_full_bound_exact_half_close_natural_reap_and_take_once() {
        let mut f=Fixture::start("echo",Duration::from_secs(3),vec![0x5a;MAX_REQUEST]);
        assert!(matches!(f.finish(), Outcome::Response(output) if output == vec![0x7b;MAX_RESPONSE]));
        f.reap_verified();
        assert!(matches!(f.exchange.step(), Outcome::Taken));
        assert!(matches!(f.exchange.cancel(), Outcome::Taken));
        assert_eq!(f.exchange.supervisor.terminal.unwrap().cause, Cause::Natural);
    }

    #[test]
    fn transport_rejects_oversize_failed_exit_and_early_response() {
        for (mode,error,request) in [
            ("oversize",TransportError::Bounds,vec![1;16]),
            ("fail",TransportError::ChildFailed,vec![2;16]),
            ("early",TransportError::ResponseObservedBeforeHalfClose,vec![3;MAX_REQUEST]),
        ] {
            let mut f=Fixture::start(mode,Duration::from_secs(3),request);
            if mode=="early" {
                // Wait explicitly for the early peer data before first send.
                let mut p=libc::pollfd{fd:f.exchange.socket.as_ref().unwrap().as_raw_fd(),events:libc::POLLIN,revents:0};
                assert_eq!(unsafe{libc::poll(&mut p,1,1000)},1);
                assert_ne!(p.revents & libc::POLLIN,0);
            }
            let outcome=f.finish();
            assert!(matches!(outcome,Outcome::Failed(actual) if actual==error),"{mode}: {outcome:?}");
            f.reap_verified();
        }
    }

    #[test]
    fn transport_tiny_request_rejects_synchronously_prewritten_peer_response(){
        let mut f=Fixture::start("early-drain",Duration::from_secs(3),vec![0x4b;8]);
        // Explicitly prove data observable before the FIRST host send. This
        // case must fail even when the entire tiny request fits one syscall.
        let mut p=libc::pollfd{fd:f.exchange.socket.as_ref().unwrap().as_raw_fd(),events:libc::POLLIN,revents:0};
        assert_eq!(unsafe{libc::poll(&mut p,1,1000)},1);
        assert_ne!(p.revents & libc::POLLIN,0);
        let mut marker=[0u8;10];
        let n=unsafe{libc::recv(p.fd,marker.as_mut_ptr().cast(),marker.len(),libc::MSG_DONTWAIT|libc::MSG_PEEK)};
        assert_eq!(n,10);assert_eq!(&marker,b"prewritten");
        assert_eq!(f.exchange.sent,0);assert!(!f.exchange.sent_eof);
        let outcome=f.finish();
        assert!(matches!(outcome,Outcome::Failed(TransportError::ResponseObservedBeforeHalfClose)),
            "prewritten peer response must never deliver: {outcome:?}");
        assert_eq!(f.exchange.sent,0);assert!(!f.exchange.sent_eof);
        f.reap_verified();
    }

    #[test]
    fn transport_timeout_cancel_and_invalid_request_never_publish_partial_bytes() {
        let mut f=Fixture::start("wait",Duration::from_millis(100),vec![1;8]);
        assert!(matches!(f.finish(),Outcome::Failed(TransportError::TimedOut)));f.reap_verified();
        let mut f=Fixture::start("wait",Duration::from_secs(3),vec![1;8]);
        let until=Instant::now()+Duration::from_secs(2);
        while f.exchange.output.is_empty(){
            assert!(matches!(f.exchange.step(),Outcome::Pending));assert!(Instant::now()<until);
            std::thread::sleep(Duration::from_millis(1));
        }
        let result=f.exchange.cancel();
        let result=if matches!(result,Outcome::Pending){f.finish()}else{result};
        assert!(matches!(result,Outcome::Failed(TransportError::Cancelled)));f.reap_verified();
        let mut f=Fixture::start("wait",Duration::from_secs(3),Vec::new());
        assert!(matches!(f.finish(),Outcome::Failed(TransportError::Bounds)));f.reap_verified();
    }

    #[test]
    fn transport_eof_without_reap_and_reap_without_eof_never_deliver() {
        let mut f=Fixture::start("eof-wait",Duration::from_secs(1),vec![1;8]);
        let until=Instant::now()+Duration::from_millis(800);
        while !f.exchange.received_eof {
            assert!(matches!(f.exchange.step(),Outcome::Pending));assert!(Instant::now()<until);
            std::thread::sleep(Duration::from_millis(1));
        }
        assert_eq!(f.exchange.output,b"partial");
        assert!(f.exchange.supervisor.terminal.is_none());
        assert!(matches!(f.finish(),Outcome::Failed(TransportError::TimedOut)));f.reap_verified();

        let mut f=Fixture::start_inner("echo",Duration::from_secs(2),vec![0x5a;MAX_REQUEST],true);
        let until=Instant::now()+Duration::from_secs(1);
        while f.exchange.supervisor.terminal.is_none() || f.exchange.output.len()!=MAX_RESPONSE {
            assert!(matches!(f.exchange.step(),Outcome::Pending));assert!(Instant::now()<until);
            std::thread::sleep(Duration::from_millis(1));
        }
        assert!(!f.exchange.received_eof);
        assert_eq!(f.exchange.supervisor.terminal.unwrap().cause,Cause::Natural);
        assert!(matches!(f.finish(),Outcome::Failed(TransportError::TimedOut)));f.reap_verified();
    }

    #[test]
    fn transport_shut_peer_send_is_signal_safe_and_cloexec_pair() {
        let PrivatePair{host,child}=PrivatePair::create().unwrap();
        for fd in [&host,&child]{
            let flags=unsafe{libc::fcntl(fd.as_raw_fd(),libc::F_GETFD)};
            assert!(flags>=0 && flags&libc::FD_CLOEXEC!=0);
        }
        // CLOEXEC is not close-on-fork: another concurrent synthetic
        // clone can transiently inherit the peer before close_range.
        // Explicitly shut the exact socket in this SIGPIPE test so it
        // proves real EPIPE independently of an inherited descriptor copy.
        assert_eq!(unsafe{libc::shutdown(child.as_raw_fd(),libc::SHUT_RDWR)},0);
        drop(child);
        let n=unsafe{libc::send(host.as_raw_fd(),b"x".as_ptr().cast(),1,libc::MSG_NOSIGNAL|libc::MSG_DONTWAIT)};
        assert_eq!(n,-1);assert_eq!(errno(),libc::EPIPE);
    }
}
