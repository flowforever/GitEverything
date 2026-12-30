//! Exact host-death binding and no-descendant policy for the Linux Worker.
//!
//! This is a concrete kernel boundary, not an installed launch permit. The
//! parent-death guard is set after final credentials and before exec; the
//! no-descendant filter is for a fixed trusted post-exec continuation before
//! any guest input. Filesystem/network namespaces, exact image, FD allowlist,
//! hard resource ceilings, signed deployment, consent and broker publication
//! remain independent prerequisites. Unsupported kernels fail closed.
use super::*;
use std::os::fd::FromRawFd;

const SECCOMP_SET_MODE_FILTER:libc::c_uint=1;
const SECCOMP_FILTER_FLAG_TSYNC:libc::c_uint=1;
const RET_ALLOW:u32=0x7fff0000;
const RET_KILL_PROCESS:u32=0x80000000;
const RET_ERRNO:u32=0x00050000;
const LD_ABS:u16=0x20;
const JMP_EQ:u16=0x15;
const JMP_SET:u16=0x45;
const ALU_AND:u16=0x54;
const RET_K:u16=0x06;
const NR:u32=0;
const ARCH:u32=4;
const ARG0_LO:u32=16;
const ARG0_HI:u32=20;
#[cfg(target_arch="x86_64")]
const AUDIT_ARCH:u32=0xc000003e;
#[cfg(target_arch="aarch64")]
const AUDIT_ARCH:u32=0xc00000b7;
#[cfg(not(any(target_arch="x86_64",target_arch="aarch64")))]
const AUDIT_ARCH:u32=0;

const THREAD_REQUIRED:u64=(libc::CLONE_VM|libc::CLONE_SIGHAND|libc::CLONE_THREAD) as u64;
const THREAD_ALLOWED:u64=THREAD_REQUIRED|(libc::CLONE_FS|libc::CLONE_FILES|
    libc::CLONE_SYSVSEM|libc::CLONE_SETTLS|libc::CLONE_PARENT_SETTID|
    libc::CLONE_CHILD_CLEARTID|libc::CLONE_CHILD_SETTID) as u64;
fn instruction(code:u16,jt:u8,jf:u8,k:u32)->libc::sock_filter{libc::sock_filter{code,jt,jf,k}}
fn stmt(code:u16,k:u32)->libc::sock_filter{instruction(code,0,0,k)}
fn eq(value:u32,jt:u8,jf:u8)->libc::sock_filter{instruction(JMP_EQ,jt,jf,value)}
fn err(value:i32)->libc::sock_filter{stmt(RET_K,RET_ERRNO|(value as u32))}
fn allow()->libc::sock_filter{stmt(RET_K,RET_ALLOW)}
fn clause(out:&mut Vec<libc::sock_filter>,nr:libc::c_long,body:&[libc::sock_filter]){
    // Every matching clause returns; nonmatching nr skips its complete body.
    assert!(body.len()<=u8::MAX as usize);
    out.push(eq(nr as u32,0,body.len() as u8));out.extend_from_slice(body);
}

/// Exact self-process pidfd opened before clone; no caller PID, no arbitrary
/// process adoption, no numeric signal target. The held descriptor is only
/// used for a zero-time liveness observation in the child. No FD export.
pub(super) struct ParentWatch{fd:OwnedFd,parent:libc::pid_t}
impl ParentWatch{
    pub(super) fn own_process()->Result<Self>{
        let parent=unsafe{libc::getpid()};if parent<=1{return Err(Error::IdentityUnavailable);}
        let fd=unsafe{libc::syscall(libc::SYS_pidfd_open,parent,0u32)};
        if fd<0{return Err(kernel_error());}
        if fd>libc::c_int::MAX as libc::c_long{return Err(Error::IdentityUnavailable);}
        let watch=Self{fd:unsafe{OwnedFd::from_raw_fd(fd as libc::c_int)},parent};
        let flags=unsafe{libc::fcntl(watch.fd.as_raw_fd(),libc::F_GETFD)};
        if flags<0||flags&libc::FD_CLOEXEC==0||!watch.alive(){return Err(Error::IdentityUnavailable);}
        Ok(watch)
    }
    fn alive(&self)->bool{
        let mut fd=libc::pollfd{fd:self.fd.as_raw_fd(),events:libc::POLLIN,revents:0};
        // A concurrent death/error is not a successful liveness receipt.
        unsafe{libc::poll(&mut fd,1,0)==0&&fd.revents==0}
    }
    /// Child-only fixed continuation in the same PID namespace. Call AFTER
    /// final credential transitions; PR_SET_PDEATHSIG is cleared by those
    /// transitions and elevated/file-capability exec. This does not authorize
    /// a later privileged exec. The initial PPID and held pidfd also reject
    /// a parent that died before the death signal was installed.
    ///
    /// SAFETY: invoke only in exact freshly cloned child before arbitrary
    /// process activity. No allocation/lock/panic or user input here.
    pub(super) unsafe fn arm_child(&self)->bool{
        if unsafe{libc::getpid()==self.parent||libc::getppid()!=self.parent}||!self.alive(){return false;}
        if unsafe{libc::prctl(libc::PR_SET_PDEATHSIG,libc::SIGKILL as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)}!=0{return false;}
        let mut signal:libc::c_int=0;
        if unsafe{libc::prctl(libc::PR_GET_PDEATHSIG,&mut signal as *mut libc::c_int,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)}!=0||signal!=libc::SIGKILL{return false;}
        (unsafe{libc::getppid()==self.parent})&&self.alive()
    }
    #[cfg(test)]
    fn test_signal_is_armed()->bool{
        let mut value:libc::c_int=0;
        unsafe{libc::prctl(libc::PR_GET_PDEATHSIG,&mut value as *mut libc::c_int,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)==0&&value==libc::SIGKILL}
    }
}

/// Prevent the trusted Worker continuation from escaping parent-death
/// cleanup by creating another process or clearing/changing the death
/// signal/credentials. Linux threads sharing the exact thread group are
/// necessary for the Wasmtime epoch timer; SIGKILL kills that entire group.
/// This policy is intentionally NOT a filesystem/network sandbox.
/// Production must install it only in an exact trusted post-exec continuation
/// BEFORE guest input, after independent verified OS containment.
pub(super) struct NoDescendantFilter{program:Vec<libc::sock_filter>}
impl NoDescendantFilter{
    pub(super) fn prepare()->Result<Self>{
        if AUDIT_ARCH==0||!cfg!(target_endian="little"){return Err(Error::IdentityUnavailable);}
        let mut p=vec![stmt(LD_ABS,ARCH),eq(AUDIT_ARCH,1,0),stmt(RET_K,RET_KILL_PROCESS),stmt(LD_ABS,NR)];
        // x32 ABI syscall ambiguity on x86-64 must never reach the default.
        #[cfg(target_arch="x86_64")]
        {p.push(instruction(JMP_SET,0,1,0x40000000));p.push(stmt(RET_K,RET_KILL_PROCESS));}
        // libc may probe clone3 before falling back to legacy clone. Do not
        // accept an opaque userspace clone_args pointer; return ENOSYS.
        clause(&mut p,libc::SYS_clone3,&[err(libc::ENOSYS)]);
        let clone=[stmt(LD_ABS,ARG0_HI),eq(0,1,0),err(libc::EPERM),
            stmt(LD_ABS,ARG0_LO),stmt(ALU_AND,THREAD_REQUIRED as u32),
            eq(THREAD_REQUIRED as u32,1,0),err(libc::EPERM),
            stmt(LD_ABS,ARG0_LO),instruction(JMP_SET,0,1,!(THREAD_ALLOWED as u32)),
            err(libc::EPERM),allow()];
        clause(&mut p,libc::SYS_clone,&clone);
        // These calls may create/reassign a process or clear the installed
        // death signal; no numeric PID, namespace or privilege fallback.
        #[cfg(target_arch="x86_64")]
        for nr in [libc::SYS_fork,libc::SYS_vfork]{clause(&mut p,nr,&[err(libc::EPERM)]);}
        for nr in [libc::SYS_unshare,libc::SYS_setns,libc::SYS_execve,libc::SYS_execveat,
            libc::SYS_setuid,libc::SYS_setgid,libc::SYS_setreuid,libc::SYS_setregid,
            libc::SYS_setresuid,libc::SYS_setresgid,libc::SYS_setfsuid,libc::SYS_setfsgid,
            libc::SYS_setgroups,libc::SYS_capset,libc::SYS_seccomp,
            libc::SYS_ptrace,libc::SYS_process_vm_readv,libc::SYS_process_vm_writev,
            libc::SYS_pidfd_open,libc::SYS_pidfd_getfd,libc::SYS_pidfd_send_signal,
            libc::SYS_bpf,libc::SYS_io_uring_setup,libc::SYS_io_uring_enter,libc::SYS_io_uring_register]{
            clause(&mut p,nr,&[err(libc::EPERM)]);
        }
        // Thread naming and read-only guard inspection only; PR_SET_PDEATHSIG
        // and arbitrary prctl operations are not available after install.
        let mut pr=vec![stmt(LD_ABS,ARG0_HI),eq(0,1,0),err(libc::EPERM),stmt(LD_ABS,ARG0_LO)];
        for opt in [libc::PR_SET_NAME,libc::PR_GET_NAME,libc::PR_GET_PDEATHSIG,libc::PR_GET_NO_NEW_PRIVS,libc::PR_GET_SECCOMP]{
            pr.push(eq(opt as u32,0,1));pr.push(allow());
        }
        pr.push(err(libc::EPERM));clause(&mut p,libc::SYS_prctl,&pr);
        p.push(allow());
        if p.len()>4096{return Err(Error::IdentityUnavailable);}
        Ok(Self{program:p})
    }
    /// Fixed trusted post-exec continuation, or fixed synthetic child only.
    /// No arbitrary callbacks between set-NNP and actual kernel install.
    ///
    /// SAFETY: caller must be a dedicated private child, not the host.
    /// Program was allocated in the parent so no child allocation is needed.
    pub(super) unsafe fn install_child(&self)->bool{
        if unsafe{libc::prctl(libc::PR_SET_NO_NEW_PRIVS,1 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)}!=0{return false;}
        let prog=libc::sock_fprog{len:self.program.len() as u16,filter:self.program.as_ptr() as *mut libc::sock_filter};
        // TSYNC must return exactly 0; a positive blocked thread ID is not success.
        if unsafe{libc::syscall(libc::SYS_seccomp,SECCOMP_SET_MODE_FILTER,SECCOMP_FILTER_FLAG_TSYNC,&prog)}!=0{return false;}
        unsafe{libc::prctl(libc::PR_GET_NO_NEW_PRIVS,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)==1&&
            libc::prctl(libc::PR_GET_SECCOMP,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)==2}
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    fn evaluate(p:&NoDescendantFilter,arch:u32,nr:u32,arg:u64)->u32{
        let mut a=0u32;let mut pc=0usize;
        loop{let x=p.program.get(pc).expect("bounded BPF jump");pc+=1;
            match x.code{
                LD_ABS=>a=match x.k{ARCH=>arch,NR=>nr,ARG0_LO=>arg as u32,ARG0_HI=>(arg>>32) as u32,_=>panic!("unexpected BPF offset")},
                JMP_EQ=>pc+=(if a==x.k{x.jt}else{x.jf}) as usize,
                JMP_SET=>pc+=(if a&x.k!=0{x.jt}else{x.jf}) as usize,
                ALU_AND=>a&=x.k,RET_K=>return x.k,_=>panic!("unexpected BPF instruction"),
            }
        }
    }
    #[test]
    fn exact_worker_no_descendant_filter_rejects_process_and_credential_escape(){
        let p=NoDescendantFilter::prepare().unwrap();let e=RET_ERRNO|libc::EPERM as u32;
        assert_eq!(evaluate(&p,AUDIT_ARCH,libc::SYS_clone as u32,THREAD_ALLOWED),RET_ALLOW);
        for f in [0,libc::SIGCHLD as u64,THREAD_REQUIRED&!(libc::CLONE_THREAD as u64),THREAD_REQUIRED|(libc::CLONE_NEWUSER as u64),THREAD_REQUIRED|(1u64<<32),THREAD_REQUIRED|libc::SIGCHLD as u64]{
            assert_eq!(evaluate(&p,AUDIT_ARCH,libc::SYS_clone as u32,f),e);
        }
        assert_eq!(evaluate(&p,AUDIT_ARCH,libc::SYS_clone3 as u32,0),RET_ERRNO|libc::ENOSYS as u32);
        for nr in [libc::SYS_unshare,libc::SYS_setns,libc::SYS_execveat,libc::SYS_setresuid,libc::SYS_setfsuid,libc::SYS_pidfd_getfd]{
            assert_eq!(evaluate(&p,AUDIT_ARCH,nr as u32,0),e);
        }
        assert_eq!(evaluate(&p,AUDIT_ARCH,libc::SYS_prctl as u32,libc::PR_SET_PDEATHSIG as u64),e);
        assert_eq!(evaluate(&p,AUDIT_ARCH,libc::SYS_prctl as u32,libc::PR_SET_NAME as u64),RET_ALLOW);
        assert_eq!(evaluate(&p,AUDIT_ARCH^1,libc::SYS_getpid as u32,0),RET_KILL_PROCESS);
        #[cfg(target_arch="x86_64")]
        assert_eq!(evaluate(&p,AUDIT_ARCH,0x40000000|libc::SYS_getpid as u32,0),RET_KILL_PROCESS);
    }
    fn reap(mut supervisor:Supervisor)->Terminal{
        let until=Instant::now()+Duration::from_secs(5);
        loop{
            if let Observation::Reaped(t)=supervisor.settle(Duration::from_millis(50)).expect("exact synthetic child reaping"){return t;}
            if Instant::now()>=until{
                let _=supervisor.cancel();
                // Bounded fixture cleanup remains exact; fail if not independently reaped.
                for _ in 0..20{if let Ok(Observation::Reaped(_))=supervisor.settle(Duration::from_millis(100)){panic!("fixed child did not exit in time");}}
                panic!("fixed child not reaped");
            }
        }
    }
    // A real host-death fixture: the intermediate fixed controller owns a
    // second exact clone3 child, hands only its pidfd to this observer, then
    // exits. The guarded child is otherwise sleeping for five seconds.
    // Observer proves actual exact pidfd death, not a foreign-child reap.
    unsafe fn send_fd(sock:libc::c_int,fd:libc::c_int)->bool{
        let mut byte=0x47u8;let mut iov=libc::iovec{iov_base:(&mut byte as *mut u8).cast(),iov_len:1};
        let mut control=[0u64;8];let mut msg:libc::msghdr=unsafe{std::mem::zeroed()};
        msg.msg_iov=&mut iov;msg.msg_iovlen=1;msg.msg_control=control.as_mut_ptr().cast();
        msg.msg_controllen=unsafe{libc::CMSG_SPACE(std::mem::size_of::<libc::c_int>() as libc::c_uint)} as usize;
        let header=unsafe{libc::CMSG_FIRSTHDR(&msg)};
        if header.is_null(){return false;}
        unsafe{(*header).cmsg_level=libc::SOL_SOCKET;(*header).cmsg_type=libc::SCM_RIGHTS;
            (*header).cmsg_len=libc::CMSG_LEN(std::mem::size_of::<libc::c_int>() as libc::c_uint) as usize;
            std::ptr::write_unaligned(libc::CMSG_DATA(header).cast::<libc::c_int>(),fd);
            libc::sendmsg(sock,&msg,libc::MSG_NOSIGNAL)==1}
    }
    fn receive_fd(sock:libc::c_int)->Option<OwnedFd>{
        let mut byte=0u8;let mut iov=libc::iovec{iov_base:(&mut byte as *mut u8).cast(),iov_len:1};
        let mut control=[0u64;8];let mut msg:libc::msghdr=unsafe{std::mem::zeroed()};
        msg.msg_iov=&mut iov;msg.msg_iovlen=1;msg.msg_control=control.as_mut_ptr().cast();
        msg.msg_controllen=std::mem::size_of_val(&control);
        if unsafe{libc::recvmsg(sock,&mut msg,libc::MSG_CMSG_CLOEXEC)}!=1{return None;}
        let header=unsafe{libc::CMSG_FIRSTHDR(&msg)};
        if header.is_null(){return None;}
        if unsafe{(*header).cmsg_level!=libc::SOL_SOCKET||(*header).cmsg_type!=libc::SCM_RIGHTS||
            (*header).cmsg_len!=libc::CMSG_LEN(std::mem::size_of::<libc::c_int>() as libc::c_uint) as usize}{return None;}
        let fd=unsafe{std::ptr::read_unaligned(libc::CMSG_DATA(header).cast::<libc::c_int>())};
        if fd<0{return None;}let fd=unsafe{OwnedFd::from_raw_fd(fd)};
        if byte!=0x47||msg.msg_flags&(libc::MSG_TRUNC|libc::MSG_CTRUNC)!=0||
            !unsafe{libc::CMSG_NXTHDR(&msg,header)}.is_null(){return None;}
        let flags=unsafe{libc::fcntl(fd.as_raw_fd(),libc::F_GETFD)};
        if flags<0||flags&libc::FD_CLOEXEC==0{return None;}
        Some(fd)
    }
    fn readable(fd:libc::c_int,ms:libc::c_int)->bool{
        let mut p=libc::pollfd{fd,events:libc::POLLIN,revents:0};
        unsafe{libc::poll(&mut p,1,ms)==1&&p.revents&libc::POLLIN!=0}
    }
    unsafe fn controller(sock:libc::c_int,ready_read:libc::c_int,ready_write:libc::c_int,filter:&NoDescendantFilter)->!{
        let watch=match ParentWatch::own_process(){Ok(w)=>w,Err(_)=>unsafe{libc::_exit(81)}};
        match unsafe{create_atomic_child(AtomicLaunchAuthority::FixedSyntheticChild)}{
            Ok(AtomicCreation::Child)=>{
                unsafe{libc::close(sock);libc::close(ready_read);}
                if !(unsafe{watch.arm_child()&&filter.install_child()})||!ParentWatch::test_signal_is_armed(){unsafe{libc::_exit(82)}}
                let byte=0x52u8;
                if unsafe{libc::write(ready_write,(&byte as *const u8).cast(),1)}!=1{unsafe{libc::_exit(83)}}
                unsafe{libc::close(ready_write);libc::poll(std::ptr::null_mut(),0,5000);libc::_exit(84)}
            }
            Ok(AtomicCreation::Parent(child))=>{
                unsafe{libc::close(ready_write);}
                let mut byte=0u8;
                if unsafe{libc::read(ready_read,(&mut byte as *mut u8).cast(),1)}!=1||byte!=0x52{unsafe{libc::_exit(85)}}
                unsafe{libc::close(ready_read);}
                if !unsafe{send_fd(sock,child.pidfd.as_raw_fd())}{unsafe{libc::_exit(86)}}
                // Do not naturally close the test grandchild; its guard must
                // terminate it when this exact host controller exits.
                if unsafe{libc::recv(sock,(&mut byte as *mut u8).cast(),1,0)}!=1||byte!=0x41{unsafe{libc::_exit(87)}}
                unsafe{libc::_exit(0)}
            }
            Err(_)=>unsafe{libc::_exit(88)},
        }
    }
    #[test]
    fn actual_parent_process_exit_terminates_exact_guarded_child_without_numeric_pid(){
        let filter=NoDescendantFilter::prepare().unwrap();
        let mut sockets=[-1;2];assert_eq!(unsafe{libc::socketpair(libc::AF_UNIX,libc::SOCK_SEQPACKET|libc::SOCK_CLOEXEC,0,sockets.as_mut_ptr())},0);
        let observer=unsafe{OwnedFd::from_raw_fd(sockets[0])};let peer=unsafe{OwnedFd::from_raw_fd(sockets[1])};
        let mut pipe=[-1;2];assert_eq!(unsafe{libc::pipe2(pipe.as_mut_ptr(),libc::O_CLOEXEC)},0);
        let ready_read=unsafe{OwnedFd::from_raw_fd(pipe[0])};let ready_write=unsafe{OwnedFd::from_raw_fd(pipe[1])};
        match unsafe{create_atomic_child(AtomicLaunchAuthority::FixedSyntheticChild)}.expect("fixed controller"){
            AtomicCreation::Child=>unsafe{libc::close(observer.as_raw_fd());controller(peer.as_raw_fd(),ready_read.as_raw_fd(),ready_write.as_raw_fd(),&filter)},
            AtomicCreation::Parent(child)=>{
                drop(peer);drop(ready_read);drop(ready_write);
                let mut own=Supervisor::from_atomic(child,Duration::from_secs(5)).map_err(|(e,_)|e).expect("fixed controller owner");
                let held=if readable(observer.as_raw_fd(),2000){receive_fd(observer.as_raw_fd())}else{None};
                let initially_alive=held.as_ref().map(|fd|{let mut f=libc::pollfd{fd:fd.as_raw_fd(),events:libc::POLLIN,revents:0};unsafe{libc::poll(&mut f,1,0)==0&&f.revents==0}}).unwrap_or(false);
                let ack=0x41u8;
                let sent=if initially_alive{unsafe{libc::send(observer.as_raw_fd(),(&ack as *const u8).cast(),1,libc::MSG_NOSIGNAL)==1}}else{false};
                drop(observer);
                if !sent{let _=own.cancel();}
                let terminal=reap(own);
                assert!(initially_alive&&sent,"exact guarded child did not acknowledge before host death");
                assert_eq!(terminal,Terminal{cause:Cause::Natural,exit:Exit::Code(0)});
                let held=held.expect("exact received child pidfd");
                assert!(readable(held.as_raw_fd(),1500),"guarded child survived actual controller death");
                // Non-child pidfd is never waited or signalled by numeric PID.
            }
        }
    }
    #[test]
    fn actual_fixed_child_parent_death_signal_and_process_creation_guard(){
        let watch=ParentWatch::own_process().expect("kernel self pidfd");let filter=NoDescendantFilter::prepare().unwrap();
        match unsafe{create_atomic_child(AtomicLaunchAuthority::FixedSyntheticChild)}.expect("kernel atomic child"){
            AtomicCreation::Child=>{
                let ok=unsafe{watch.arm_child()&&filter.install_child()}&&ParentWatch::test_signal_is_armed();
                if !ok{unsafe{libc::_exit(70)}}
                let rc=unsafe{libc::syscall(libc::SYS_clone,libc::SIGCHLD as libc::c_ulong,0u64,0u64,0u64,0u64)};
                if rc>=0||errno()!=libc::EPERM{unsafe{libc::_exit(71)}}
                let rc=unsafe{libc::syscall(libc::SYS_clone3,std::ptr::null::<libc::clone_args>(),0usize)};
                if rc!=-1||errno()!=libc::ENOSYS{unsafe{libc::_exit(72)}}
                let rc=unsafe{libc::prctl(libc::PR_SET_PDEATHSIG,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)};
                if rc!=-1||errno()!=libc::EPERM||!ParentWatch::test_signal_is_armed(){unsafe{libc::_exit(73)}}
                unsafe{libc::_exit(0)}
            }
            AtomicCreation::Parent(child)=>{
                let supervisor=Supervisor::from_atomic(child,Duration::from_secs(5)).map_err(|(e,_)|e).expect("fixed owned child");
                assert_eq!(reap(supervisor),Terminal{cause:Cause::Natural,exit:Exit::Code(0)});
            }
        }
    }
}
