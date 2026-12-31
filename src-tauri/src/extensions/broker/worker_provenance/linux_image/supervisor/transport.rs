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
pub(super) fn valid_request_size(request:&[u8])->bool{!request.is_empty()&&request.len()<=MAX_REQUEST}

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

    // Private supervisor-only exact pair consumption. Future caller obtains
    // only the held anonymous peer, never a path/caller-selected FD.
    pub(super) fn child_fd(&self)->libc::c_int{self.child.as_raw_fd()}
    pub(super) fn into_host(self)->OwnedFd{let Self{host,child}=self;drop(child);host}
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
pub(super) enum Outcome {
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
pub(super) struct Exchange {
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
/// Allocate the entire bounded response capacity before child creation.
/// The trusted launch continuation never needs to allocate between clone
/// and durable reaper adoption. This does not create launch authority.
#[must_use]
pub(super) struct PreparedResponse { bytes:Vec<u8> }
impl PreparedResponse {
    pub(super) fn prepare()->std::result::Result<Self,std::collections::TryReserveError>{
        let mut bytes=Vec::new();bytes.try_reserve_exact(MAX_RESPONSE)?;Ok(Self{bytes})
    }
}
impl Exchange {
    // Private post-launch join only. The future trusted launcher must bind
    // this fresh host half to its exact child creation receipt. No production
    // issuer yet exists; only the fixed owned test fixture joins a pair.
    #[cfg(test)]
    pub(super) fn new(supervisor: Supervisor, host: OwnedFd, request: Vec<u8>) -> Self {
        Self::join_prepared(supervisor,host,request,PreparedResponse::prepare().expect("fixed test response buffer"))
    }
    /// Parent continuation after successful clone: this join cannot allocate
    /// response capacity. The private prepared buffer is affine and empty.
    pub(super) fn join_prepared(supervisor:Supervisor,host:OwnedFd,request:Vec<u8>,prepared:PreparedResponse)->Self {
        let mut exchange = Self {
            supervisor, socket: Some(host), input: request, sent: 0,
            sent_eof: false, output: prepared.bytes, received_eof: false,
            failed: None, taken: false,
        };
        if exchange.input.is_empty() || exchange.input.len() > MAX_REQUEST {
            exchange.fail(TransportError::Bounds);
        }
        exchange
    }

    /// Failed post-creation validation is adopted into the same durable
    /// slot, with no socket or request bytes and a latched failure.
    pub(super) fn cleanup_only(supervisor:Supervisor)->Self{
        Self{supervisor,socket:None,input:Vec::new(),sent:0,sent_eof:false,
            output:Vec::new(),received_eof:false,failed:Some(TransportError::Cancelled),taken:false}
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

    pub(super) fn cancel(&mut self) -> Outcome {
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

    #[cfg(test)]
    pub(super) fn fixture_dispatch_counters(&self)->(usize,bool){(self.sent,self.sent_eof)}

    // Ownership can be transferred before a separate native dispatch gate
    // permits the first byte. During this held phase only exact pidfd
    // lifecycle work is allowed: no socket send/recv or SHUT_WR.
    pub(super) fn hold_before_dispatch(&mut self)->Outcome{
        if self.taken{return Outcome::Taken;}
        if self.failed.is_some(){return self.failed_step();}
        if Instant::now()>=self.supervisor.deadline{
            self.fail(TransportError::TimedOut);return self.failed_step();
        }
        match self.supervisor.tick(){
            Ok(Observation::Pending)=>Outcome::Pending,
            Ok(Observation::Reaped(_))=>{self.fail(TransportError::ChildFailed);self.failed_step()},
            Err(_)=>{self.fail(TransportError::OwnershipLost);self.failed_step()},
        }
    }

    /// Driven by bounded scheduler turns. A child that has reaped but left
    /// its peer open cannot deliver, and deadline applies even after reaping.
    /// Native launcher/reaper registration and wire validation remain separate.
    pub(super) fn step(&mut self) -> Outcome {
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
    #[test]
    fn exact_response_capacity_is_preallocated_empty_before_child_creation(){
        let prepared=PreparedResponse::prepare().expect("bounded private response storage");
        assert!(prepared.bytes.is_empty());
        assert!(prepared.bytes.capacity()>=MAX_RESPONSE);
    }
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
            let (exchange,retained)=Self::start_owned(name,lifetime,request,retain_peer);
            Self{exchange,_retained_peer:retained}
        }
        // Same actual fixed syscall-only child, transferred directly to
        // the independent process-lifetime registry for reaper tests.
        fn start_owned(name: &'static str,lifetime:Duration,request:Vec<u8>,retain_peer:bool)->(Exchange,Option<OwnedFd>){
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
            (Exchange::new(supervisor,host,request),retained)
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
    fn reaper_wait(ticket:&super::super::reaper::Ticket)->super::super::reaper::TicketOutcome{
        use super::super::reaper::TicketOutcome;
        let until=Instant::now()+Duration::from_secs(5);
        loop{
            match ticket.take(){
                TicketOutcome::Pending=>{assert!(Instant::now()<until,"registry child not settled");std::thread::sleep(Duration::from_millis(5));}
                value=>return value,
            }
        }
    }
    fn reaper_stopped(registry:&super::super::reaper::Registry){
        let until=Instant::now()+Duration::from_secs(5);
        loop{
            let s=registry.status();
            assert!(!s.unhealthy,"unexpected native cleanup ownership failure");
            if s.stopped{assert_eq!((s.pending,s.retained),(0,0));return;}
            assert!(Instant::now()<until,"registry shutdown did not settle");
            std::thread::sleep(Duration::from_millis(5));
        }
    }
    fn fixture_reap_identity(exchange:&Exchange)->AtomicChild{
        // Actual kernel duplicate for independent FIXTURE observation only.
        // This never becomes another production owner or signal target.
        AtomicChild{pidfd:exchange.supervisor.child.pidfd.try_clone().unwrap(),
            expected_pid:exchange.supervisor.child.expected_pid}
    }
    fn assert_fixture_direct_reaped(observation:&AtomicChild){
        let mut p=libc::pollfd{fd:observation.pidfd.as_raw_fd(),events:libc::POLLIN,revents:0};
        assert_eq!(unsafe{libc::poll(&mut p,1,0)},1);
        assert_eq!(observe_exit(observation,true),Err(Error::OwnershipLost));
    }
    #[test]
    fn reaper_owned_exchange_natural_exact_reap_response_consumed_once(){
        use super::super::reaper::{Registry,TicketOutcome};
        let registry=Registry::new().unwrap();let reserved=registry.reserve().unwrap();
        let(exchange,retained)=Fixture::start_owned("echo",Duration::from_secs(5),vec![0x5a;MAX_REQUEST],false);
        assert!(retained.is_none());let observed=fixture_reap_identity(&exchange);
        let ticket=reserved.adopt(exchange);ticket.arm().unwrap();assert!(ticket.arm().is_err());
        assert!(matches!(reaper_wait(&ticket),TicketOutcome::ReapedResponse(bytes) if bytes==vec![0x7b;MAX_RESPONSE]));
        assert_fixture_direct_reaped(&observed);assert!(matches!(ticket.take(),TicketOutcome::Taken));
        registry.request_shutdown();reaper_stopped(&registry);
    }
    #[test]
    fn reaper_ticket_drop_cancels_exact_owned_child_and_shutdown_waits_for_reap(){
        use super::super::reaper::Registry;
        let registry=Registry::new().unwrap();let reserved=registry.reserve().unwrap();
        let(exchange,retained)=Fixture::start_owned("wait",Duration::from_secs(5),vec![1;8],false);
        assert!(retained.is_none());let observed=fixture_reap_identity(&exchange);
        let ticket=reserved.adopt(exchange);ticket.arm().unwrap();drop(ticket);
        registry.request_shutdown();reaper_stopped(&registry);
        assert_fixture_direct_reaped(&observed);
    }
    #[test]
    fn reaper_shutdown_retains_reserved_inflight_child_then_cancels_late_handoff(){
        use super::super::reaper::{Registry,ReserveError,TicketOutcome};
        let registry=Registry::new().unwrap();let reserved=registry.reserve().unwrap();
        let(exchange,retained)=Fixture::start_owned("wait",Duration::from_secs(5),vec![1;8],false);
        assert!(retained.is_none());let observed=fixture_reap_identity(&exchange);
        let closing=registry.request_shutdown();assert_eq!(closing.pending,1);assert!(!closing.stopped);
        assert_eq!(registry.reserve().err(),Some(ReserveError::Closed));
        let ticket=reserved.adopt(exchange);
        assert!(ticket.arm().is_err());
        assert!(matches!(reaper_wait(&ticket),TicketOutcome::ReapedFailure(TransportError::Cancelled)));
        reaper_stopped(&registry);assert_fixture_direct_reaped(&observed);
    }
    #[test]
    fn reaper_shutdown_rejects_buffered_response_even_after_exact_direct_reap(){
        use super::super::reaper::{Registry,TicketOutcome};
        let registry=Registry::new().unwrap();let reserved=registry.reserve().unwrap();
        let(exchange,retained)=Fixture::start_owned("echo",Duration::from_secs(5),vec![0x5a;MAX_REQUEST],false);
        assert!(retained.is_none());let observed=fixture_reap_identity(&exchange);
        let ticket=reserved.adopt(exchange);ticket.arm().unwrap();
        let until=Instant::now()+Duration::from_secs(5);
        while registry.status().pending!=0{
            assert!(Instant::now()<until);std::thread::sleep(Duration::from_millis(5));
        }
        assert_eq!(registry.status().retained,1);
        assert_fixture_direct_reaped(&observed);registry.request_shutdown();
        assert!(matches!(ticket.take(),TicketOutcome::ReapedFailure(TransportError::Cancelled)));
        reaper_stopped(&registry);
    }
    #[test]
    fn reaper_reservation_capacity_is_bounded_and_unlaunched_slots_release(){
        use super::super::reaper::{Registry,ReserveError};
        let registry=Registry::new().unwrap();
        let mut held=vec![];
        for _ in 0..64{held.push(registry.reserve().unwrap());}
        assert_eq!(registry.reserve().err(),Some(ReserveError::Capacity));
        let closing=registry.request_shutdown();assert_eq!(closing.pending,64);assert!(!closing.stopped);
        drop(held);reaper_stopped(&registry);
    }

    #[test]
    fn reaper_unarmed_held_exchange_never_dispatches_and_deadline_reaps(){
        use super::super::reaper::{Registry,TicketOutcome};
        let registry=Registry::new().unwrap();let reserved=registry.reserve().unwrap();
        let(exchange,retained)=Fixture::start_owned("wait",Duration::from_millis(500),vec![1;8],false);
        assert!(retained.is_none());let observed=fixture_reap_identity(&exchange);
        let ticket=reserved.adopt(exchange);
        // No arm: the actual held transport starts its native scheduler
        // turns without any byte/EOF dispatch. Deadline still reaps.
        std::thread::sleep(Duration::from_millis(30));
        assert_eq!(ticket.fixture_dispatch_counters(),Some((0,false)));
        assert!(matches!(reaper_wait(&ticket),TicketOutcome::ReapedFailure(TransportError::TimedOut)));
        assert!(ticket.arm().is_err());assert_fixture_direct_reaped(&observed);
        registry.request_shutdown();reaper_stopped(&registry);
    }

    #[test]
    fn reaper_first_unresolved_sweep_never_dispatches_later_armed_exchange(){
        // First actual fixed child exits nonzero and is independently
        // reaped. Re-use its already-consumed exchange only to inject an
        // impossible Taken scheduler result; it cannot threaten a live PID.
        let(mut first,retained)=Fixture::start_owned("fail",Duration::from_secs(5),vec![1;8],false);
        assert!(retained.is_none());let observed_first=fixture_reap_identity(&first);
        let until=Instant::now()+Duration::from_secs(5);
        loop{
            match first.step(){
                Outcome::Pending=>{assert!(Instant::now()<until);std::thread::sleep(Duration::from_millis(5));}
                Outcome::Failed(TransportError::ChildFailed)=>break,
                outcome=>panic!("unexpected fixture terminal: {outcome:?}"),
            }
        }
        assert_fixture_direct_reaped(&observed_first);
        let(later,retained)=Fixture::start_owned("wait",Duration::from_secs(5),vec![1;8],false);
        assert!(retained.is_none());let observed_later=fixture_reap_identity(&later);
        let(fail_closed,counters,settled)=super::super::reaper::fixture_unhealthy_sweep(first,later);
        assert!(fail_closed);assert_eq!(counters,(0,false),"later armed exchange dispatched after prior ownership failure");
        assert!(settled);assert_fixture_direct_reaped(&observed_later);
    }
    #[test]
    fn reaper_counter_exhaustion_immediately_cancels_buffered_and_reserved_slots(){
        use super::super::reaper::{Registry,ReserveError,TicketOutcome};
        let registry=Registry::new().unwrap();let reserved=registry.reserve().unwrap();
        let(exchange,retained)=Fixture::start_owned("echo",Duration::from_secs(5),vec![0x5a;MAX_REQUEST],false);
        assert!(retained.is_none());let observed=fixture_reap_identity(&exchange);
        let ticket=reserved.adopt(exchange);ticket.arm().unwrap();
        let until=Instant::now()+Duration::from_secs(5);
        while registry.status().pending!=0{
            assert!(Instant::now()<until);std::thread::sleep(Duration::from_millis(5));
        }
        assert_fixture_direct_reaped(&observed);assert_eq!(registry.status().retained,1);
        registry.fixture_next(u64::MAX-1);
        let last=registry.reserve().unwrap();
        assert_eq!(registry.reserve().err(),Some(ReserveError::Exhausted));
        // Inspect exact buffered receipt before calling take (which itself
        // also checks shutdown); exhaustion must have cancelled it already.
        assert!(ticket.fixture_buffered_cancelled());
        assert!(matches!(ticket.take(),TicketOutcome::ReapedFailure(TransportError::Cancelled)));
        assert_eq!(registry.reserve().err(),Some(ReserveError::Closed));
        assert!(!registry.status().stopped);drop(last);reaper_stopped(&registry);
    }

}
