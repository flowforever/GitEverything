//! Trusted Linux Worker post-exec bootstrap. This is only a restriction
//! path, not a grant. Direct standalone/OCI fixture compatibility remains
//! separate; the installed Core launcher always requires the private ready
//! descriptor and cannot dispatch to a legacy binary. No guest/user input is
//! read until every actual kernel restriction and fixed descriptor check
//! succeeds, and the exact readiness stream is then closed.
use std::{mem::size_of,os::fd::{AsRawFd,OwnedFd,FromRawFd},ptr::null_mut};
const READY_FD:libc::c_int=3;
const READY:&[u8;8]=b"GEWRDY1\n";
const LANDLOCK_CREATE_RULESET_VERSION:u32=1;
const LANDLOCK_FS:u64=(1<<16)-1; // ABI 5: all known FS accesses through IOCTL_DEV
const LANDLOCK_NET:u64=3; // TCP bind/connect (ABI 4)
const LANDLOCK_SCOPE:u64=3; // abstract Unix socket + signals (ABI 6)
const RET_ALLOW:u32=0x7fff0000;const RET_KILL:u32=0x80000000;const RET_ERRNO:u32=0x00050000;
const LD:u16=0x20;const EQ:u16=0x15;const SET:u16=0x45;const AND:u16=0x54;const RET:u16=0x06;
const NR:u32=0;const ARCH:u32=4;
const REQUIRED:u32=(libc::CLONE_VM|libc::CLONE_SIGHAND|libc::CLONE_THREAD) as u32;
const ALLOWED:u32=REQUIRED|(libc::CLONE_FS|libc::CLONE_FILES|libc::CLONE_SYSVSEM|libc::CLONE_SETTLS|libc::CLONE_PARENT_SETTID|libc::CLONE_CHILD_CLEARTID|libc::CLONE_CHILD_SETTID) as u32;
#[cfg(target_arch="x86_64")]const AUDIT_ARCH:u32=0xc000003e;
#[cfg(target_arch="aarch64")]const AUDIT_ARCH:u32=0xc00000b7;
#[cfg(not(any(target_arch="x86_64",target_arch="aarch64")))]const AUDIT_ARCH:u32=0;
#[derive(Debug,Clone,Copy,PartialEq,Eq)]pub(super) enum Error{Unsupported,Identity,Kernel}
type Result<T>=std::result::Result<T,Error>;
fn pr(option:libc::c_int,arg:libc::c_ulong)->libc::c_int{
    unsafe{libc::prctl(option,arg,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)}
}
fn death_signal()->bool{
    let mut sig:libc::c_int=0;
    unsafe{libc::prctl(libc::PR_GET_PDEATHSIG,&mut sig as *mut libc::c_int,0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong)==0&&sig==libc::SIGKILL}
}
fn stat(fd:libc::c_int)->Result<libc::stat>{
    let mut s=unsafe{std::mem::zeroed()};
    if unsafe{libc::fstat(fd,&mut s)}!=0{Err(Error::Kernel)}else{Ok(s)}
}
fn socket_opt(fd:libc::c_int,opt:libc::c_int,value:libc::c_int)->bool{
    let mut out:libc::c_int=0;let mut n=size_of::<libc::c_int>() as libc::socklen_t;
    unsafe{libc::getsockopt(fd,libc::SOL_SOCKET,opt,(&mut out as *mut libc::c_int).cast(),&mut n)==0&&n==size_of::<libc::c_int>() as libc::socklen_t&&out==value}
}
fn anonymous_unix(fd:libc::c_int)->bool{
    let mut a:libc::sockaddr_un=unsafe{std::mem::zeroed()};let mut b:libc::sockaddr_un=unsafe{std::mem::zeroed()};
    let mut na=size_of::<libc::sockaddr_un>() as libc::socklen_t;let mut nb=na;
    unsafe{libc::getsockname(fd,(&mut a as *mut libc::sockaddr_un).cast(),&mut na)==0&&libc::getpeername(fd,(&mut b as *mut libc::sockaddr_un).cast(),&mut nb)==0&&
        a.sun_family==libc::AF_UNIX as libc::sa_family_t&&b.sun_family==libc::AF_UNIX as libc::sa_family_t&&
        na==size_of::<libc::sa_family_t>() as libc::socklen_t&&nb==na}
}
fn exact_descriptor(fd:libc::c_int,mode:libc::c_int)->bool{
    let flags=unsafe{libc::fcntl(fd,libc::F_GETFL)};let desc=unsafe{libc::fcntl(fd,libc::F_GETFD)};
    flags>=0&&flags&libc::O_ACCMODE==mode&&desc==0
}
#[repr(C)]struct CapHeader{version:u32,pid:i32}
#[repr(C)]#[derive(Clone,Copy)]struct CapData{effective:u32,permitted:u32,inheritable:u32}
fn no_ambient_credentials()->bool{
    let mut header=CapHeader{version:0x20080522,pid:0};let mut caps=[CapData{effective:0,permitted:0,inheritable:0};2];
    if unsafe{libc::syscall(libc::SYS_capget,&mut header,caps.as_mut_ptr())}!=0||caps.iter().any(|c|c.effective!=0||c.permitted!=0||c.inheritable!=0){return false;}
    let n=unsafe{libc::getgroups(0,null_mut())};
    if n<0||n>1{return false;}
    if n==1{let mut g:libc::gid_t=0;if unsafe{libc::getgroups(1,&mut g)}!=1||g!=unsafe{libc::getgid()}{return false;}}
    true
}
fn fixed_limits()->bool{
    for (resource,want) in [(libc::RLIMIT_CORE as libc::c_int,0),(libc::RLIMIT_FSIZE as libc::c_int,0),(libc::RLIMIT_NOFILE as libc::c_int,64),(libc::RLIMIT_CPU as libc::c_int,5)]{
        let mut out:libc::rlimit=unsafe{std::mem::zeroed()};
        if unsafe{libc::getrlimit(resource as _,&mut out)}!=0||out.rlim_cur!=want||out.rlim_max!=want{return false;}
    }
    true
}
fn verify_host_descriptor_contract()->Result<()>{
    if unsafe{libc::geteuid()==0||libc::geteuid()!=libc::getuid()||libc::getegid()!=libc::getgid()||libc::getppid()<=1}||
        pr(libc::PR_GET_NO_NEW_PRIVS,0)!=1||!death_signal()||!no_ambient_credentials()||!fixed_limits(){return Err(Error::Identity);}
    let a=stat(0)?;let b=stat(1)?;let c=stat(2)?;let d=stat(READY_FD)?;
    if a.st_mode&libc::S_IFMT!=libc::S_IFSOCK||b.st_mode&libc::S_IFMT!=libc::S_IFSOCK||a.st_dev!=b.st_dev||a.st_ino!=b.st_ino||
        !socket_opt(0,libc::SO_DOMAIN,libc::AF_UNIX)||!socket_opt(0,libc::SO_TYPE,libc::SOCK_STREAM)||!anonymous_unix(0)||
        !exact_descriptor(0,libc::O_RDWR)||!exact_descriptor(1,libc::O_RDWR)||
        c.st_mode&libc::S_IFMT!=libc::S_IFCHR||c.st_uid!=0||libc::major(c.st_rdev)!=1||libc::minor(c.st_rdev)!=3||!exact_descriptor(2,libc::O_WRONLY)||
        d.st_mode&libc::S_IFMT!=libc::S_IFIFO||!exact_descriptor(READY_FD,libc::O_WRONLY){return Err(Error::Identity);}
    // Never trust ambient inherited FDs; exact known 0..3 remain. Any
    // unsupported close_range denies instead of scanning/guessing.
    if unsafe{libc::syscall(libc::SYS_close_range,4u32,u32::MAX,0u32)}!=0{return Err(Error::Kernel);}
    if pr(libc::PR_SET_DUMPABLE,0)!=0||pr(libc::PR_GET_DUMPABLE,0)!=0||!death_signal(){return Err(Error::Identity);}
    Ok(())
}
#[repr(C)]struct Ruleset{handled_access_fs:u64,handled_access_net:u64,scoped:u64}
fn landlock()->Result<()>{
    let abi=unsafe{libc::syscall(libc::SYS_landlock_create_ruleset,std::ptr::null::<Ruleset>(),0usize,LANDLOCK_CREATE_RULESET_VERSION)};
    if abi<6{return Err(Error::Unsupported);}
    // No allow rules: filesystem access and TCP operations denied, including
    // abstract Unix socket addressing/signals outside this ruleset scope.
    let a=Ruleset{handled_access_fs:LANDLOCK_FS,handled_access_net:LANDLOCK_NET,scoped:LANDLOCK_SCOPE};
    let fd=unsafe{libc::syscall(libc::SYS_landlock_create_ruleset,&a,size_of::<Ruleset>(),0u32)};
    if fd<0||fd>libc::c_int::MAX as libc::c_long{return Err(Error::Unsupported);}
    let fd=unsafe{OwnedFd::from_raw_fd(fd as libc::c_int)};
    if unsafe{libc::syscall(libc::SYS_landlock_restrict_self,fd.as_raw_fd(),0u32)}!=0{return Err(Error::Unsupported);}
    Ok(())
}
fn op(code:u16,jt:u8,jf:u8,k:u32)->libc::sock_filter{libc::sock_filter{code,jt,jf,k}}
fn stmt(code:u16,k:u32)->libc::sock_filter{op(code,0,0,k)}
fn eq(k:u32,jt:u8,jf:u8)->libc::sock_filter{op(EQ,jt,jf,k)}
fn deny()->libc::sock_filter{stmt(RET,RET_ERRNO|libc::EPERM as u32)}
fn allow()->libc::sock_filter{stmt(RET,RET_ALLOW)}
fn clause(out:&mut Vec<libc::sock_filter>,nr:libc::c_long,body:&[libc::sock_filter]){
    assert!(body.len()<=u8::MAX as usize);out.push(eq(nr as u32,0,body.len() as u8));out.extend_from_slice(body);
}
fn arg_low(index:u32)->u32{16+index*8}
fn arg_high(index:u32)->u32{arg_low(index)+4}
fn same_pid(index:u32,pid:u32,zero:bool)->Vec<libc::sock_filter>{
    let mut p=vec![stmt(LD,arg_high(index)),eq(0,1,0),deny(),stmt(LD,arg_low(index))];
    if zero{p.push(eq(0,0,1));p.push(allow());}
    p.extend([eq(pid,0,1),allow(),deny()]);p
}
fn program(pid:u32)->Result<Vec<libc::sock_filter>>{
    if AUDIT_ARCH==0||pid<=1||!cfg!(target_endian="little"){return Err(Error::Unsupported);}
    let mut p=vec![stmt(LD,ARCH),eq(AUDIT_ARCH,1,0),stmt(RET,RET_KILL),stmt(LD,NR)];
    #[cfg(target_arch="x86_64")]
    {p.push(op(SET,0,1,0x40000000));p.push(stmt(RET,RET_KILL));}
    // No clone3 pointer inspection, no process/fork; musl/glibc may fall
    // back to the exact thread-only flags in legacy clone.
    clause(&mut p,libc::SYS_clone3,&[stmt(RET,RET_ERRNO|libc::ENOSYS as u32)]);
    clause(&mut p,libc::SYS_clone,&[stmt(LD,arg_high(0)),eq(0,1,0),deny(),stmt(LD,arg_low(0)),stmt(AND,REQUIRED),eq(REQUIRED,1,0),deny(),stmt(LD,arg_low(0)),op(SET,0,1,!ALLOWED),deny(),allow()]);
    // Only thread-local signal within this exact owned process; no host PID
    // signal, ptrace, pidfd adoption or process escape.
    clause(&mut p,libc::SYS_tgkill,&same_pid(0,pid,false));
    clause(&mut p,libc::SYS_sched_getaffinity,&same_pid(0,pid,true));
    // Read-only resource query: require new_limit pointer == NULL and own PID.
    let mut prlimit=vec![stmt(LD,arg_high(2)),eq(0,1,0),deny(),stmt(LD,arg_low(2)),eq(0,1,0),deny()];
    prlimit.extend(same_pid(0,pid,true));clause(&mut p,libc::SYS_prlimit64,&prlimit);
    // Do not expose F_SETOWN/F_SETSIG/O_ASYNC host-process signal routing.
    let mut fc=vec![stmt(LD,arg_high(1)),eq(0,1,0),deny(),stmt(LD,arg_low(1))];
    for cmd in [libc::F_GETFD,libc::F_GETFL,libc::F_SETFD,libc::F_DUPFD_CLOEXEC]{
        fc.extend([eq(cmd as u32,0,1),allow()]);
    }
    fc.push(deny());clause(&mut p,libc::SYS_fcntl,&fc);
    let mut pr=vec![stmt(LD,arg_high(0)),eq(0,1,0),deny(),stmt(LD,arg_low(0))];
    for x in [libc::PR_SET_NAME,libc::PR_GET_NAME,libc::PR_GET_PDEATHSIG,libc::PR_GET_NO_NEW_PRIVS,libc::PR_GET_DUMPABLE,libc::PR_GET_SECCOMP]{
        pr.extend([eq(x as u32,0,1),allow()]);
    }
    pr.push(deny());clause(&mut p,libc::SYS_prctl,&pr);
    // Strict syscall allowlist. No path opens, socket creation/connect,
    // filesystem writes other than already-owned protocol descriptors,
    // namespace/credential changes, exec, io_uring, bpf or arbitrary host
    // inspection. Existing Wasmtime has no host imports.
    for nr in [libc::SYS_read,libc::SYS_write,libc::SYS_readv,libc::SYS_writev,libc::SYS_close,libc::SYS_fstat,libc::SYS_lseek,
        libc::SYS_mmap,libc::SYS_mprotect,libc::SYS_munmap,libc::SYS_madvise,libc::SYS_mremap,libc::SYS_brk,
        libc::SYS_rt_sigaction,libc::SYS_rt_sigprocmask,libc::SYS_rt_sigreturn,libc::SYS_sigaltstack,
        libc::SYS_clock_gettime,libc::SYS_clock_nanosleep,libc::SYS_nanosleep,libc::SYS_gettimeofday,
        libc::SYS_getpid,libc::SYS_getppid,libc::SYS_gettid,libc::SYS_getuid,libc::SYS_getgid,libc::SYS_geteuid,libc::SYS_getegid,libc::SYS_getrandom,libc::SYS_getrlimit,
        libc::SYS_sched_yield,libc::SYS_uname,libc::SYS_sysinfo,libc::SYS_set_tid_address,libc::SYS_set_robust_list,libc::SYS_rseq,libc::SYS_getrusage,libc::SYS_futex,libc::SYS_restart_syscall,
        libc::SYS_ppoll,libc::SYS_eventfd2,libc::SYS_epoll_create1,libc::SYS_epoll_ctl,libc::SYS_epoll_pwait,libc::SYS_pipe2,libc::SYS_dup,libc::SYS_dup3,
        libc::SYS_exit,libc::SYS_exit_group]{
        clause(&mut p,nr,&[allow()]);
    }
    #[cfg(target_arch="x86_64")]
    for nr in [libc::SYS_arch_prctl,libc::SYS_poll,libc::SYS_epoll_wait,libc::SYS_dup2]{clause(&mut p,nr,&[allow()]);}
    p.push(deny());if p.len()>4096{return Err(Error::Unsupported);}Ok(p)
}
fn syscall_sandbox()->Result<()>{
    let pid=unsafe{libc::getpid()};if pid<=1{return Err(Error::Identity);}
    let p=program(pid as u32)?;
    // Allocate the program beforehand and require TSYNC exactly successful;
    // no unsupported positive thread ID, no fallback to unfiltered execution.
    let prog=libc::sock_fprog{len:p.len() as u16,filter:p.as_ptr() as *mut libc::sock_filter};
    if unsafe{libc::syscall(libc::SYS_seccomp,1u32,1u32,&prog)}!=0{return Err(Error::Unsupported);}
    if pr(libc::PR_GET_SECCOMP,0)!=2||pr(libc::PR_GET_NO_NEW_PRIVS,0)!=1||pr(libc::PR_GET_DUMPABLE,0)!=0||!death_signal(){return Err(Error::Identity);}
    Ok(())
}
pub(super) fn seal_and_ack()->Result<()>{
    verify_host_descriptor_contract()?;
    // Both restrictions are independent actual kernel operations. Failure
    // denies before stdin is read or readiness emitted. No policy weakening.
    landlock()?;syscall_sandbox()?;
    // Pipe write <= PIPE_BUF; exact sole short frame, close before guest.
    let n=unsafe{libc::write(READY_FD,READY.as_ptr().cast(),READY.len())};
    let closed=unsafe{libc::close(READY_FD)};
    if n!=READY.len() as isize||closed!=0{return Err(Error::Kernel);}
    Ok(())
}
#[cfg(test)]
mod tests{
    use super::*;
    fn eval(p:&[libc::sock_filter],arch:u32,nr:u32,args:[u64;6])->u32{
        let mut a=0u32;let mut pc=0usize;
        loop{let x=p.get(pc).expect("bounded filter");pc+=1;
            match x.code{
                LD=>a=match x.k{ARCH=>arch,NR=>nr,k if (16..64).contains(&k)=>{let n=(k-16)/8;if (k-16)%8==0{args[n as usize] as u32}else{(args[n as usize]>>32) as u32}},_=>panic!("offset")},
                EQ=>pc+=(if a==x.k{x.jt}else{x.jf}) as usize,
                SET=>pc+=(if a&x.k!=0{x.jt}else{x.jf}) as usize,
                AND=>a&=x.k,RET=>return x.k,_=>panic!("op"),
            }
        }
    }
    #[test]
    #[ignore = "dedicated actual Linux kernel sandbox proof; requires Landlock ABI >=6"]
    fn actual_kernel_landlock_and_syscall_sandbox_refuse_fixed_host_capabilities(){
        // Fresh test subprocess: never restrict the caller's libtest process.
        // This fixture checks actual kernel operations, not a product launch.
        const KEY:&str="GE_FIXED_SANDBOX_TEST_CHILD";
        if std::env::var_os(KEY).as_deref()!=Some(std::ffi::OsStr::new("exact")){
            let exe=std::env::current_exe().unwrap();
            let status=std::process::Command::new(exe).args(["--exact","linux_bootstrap::tests::actual_kernel_landlock_and_syscall_sandbox_refuse_fixed_host_capabilities","--ignored","--nocapture"])
                .env_clear().env(KEY,"exact").status().expect("fixed sandbox test subprocess");
            assert!(status.success());return;
        }
        assert_eq!(pr(libc::PR_SET_NO_NEW_PRIVS,1),0);assert_eq!(pr(libc::PR_SET_DUMPABLE,0),0);
        assert_eq!(pr(libc::PR_SET_PDEATHSIG,libc::SIGKILL as libc::c_ulong),0);
        landlock().expect("actual supported Landlock");syscall_sandbox().expect("actual supported seccomp");
        // This fixed public OS filename is never read; if access unexpectedly
        // succeeds, close immediately and fail. No caller path or credential.
        let fd=unsafe{libc::open(c"/etc/hostname".as_ptr(),libc::O_RDONLY|libc::O_CLOEXEC)};
        if fd>=0{unsafe{libc::close(fd)};panic!("fixed forbidden file open succeeded");}
        assert_eq!(std::io::Error::last_os_error().raw_os_error(),Some(libc::EPERM));
        let fd=unsafe{libc::socket(libc::AF_INET,libc::SOCK_STREAM|libc::SOCK_CLOEXEC,0)};
        if fd>=0{unsafe{libc::close(fd)};panic!("fixed forbidden socket creation succeeded");}
        assert_eq!(std::io::Error::last_os_error().raw_os_error(),Some(libc::EPERM));
        assert_eq!(pr(libc::PR_SET_PDEATHSIG,0),-1);assert!(death_signal());
    }
    #[test]
    fn fixed_worker_sandbox_allows_threads_but_no_process_or_path_or_network_authority(){
        let p=program(999).unwrap();let d=RET_ERRNO|libc::EPERM as u32;let mut a=[0u64;6];
        for nr in [libc::SYS_openat,libc::SYS_socket,libc::SYS_connect,libc::SYS_execveat,libc::SYS_setns,libc::SYS_ptrace,libc::SYS_pidfd_open,libc::SYS_io_uring_setup,libc::SYS_setuid]{
            assert_eq!(eval(&p,AUDIT_ARCH,nr as u32,a),d);
        }
        a[0]=ALLOWED as u64;assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_clone as u32,a),RET_ALLOW);
        a[0]=libc::SIGCHLD as u64;assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_clone as u32,a),d);
        a[0]=REQUIRED as u64|(1u64<<32);assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_clone as u32,a),d);
        assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_clone3 as u32,a),RET_ERRNO|libc::ENOSYS as u32);
        a[0]=libc::PR_SET_PDEATHSIG as u64;assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_prctl as u32,a),d);
        a[0]=1000;assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_tgkill as u32,a),d);a[0]=999;assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_tgkill as u32,a),RET_ALLOW);
        a[2]=1;assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_prlimit64 as u32,a),d);a[2]=0;assert_eq!(eval(&p,AUDIT_ARCH,libc::SYS_prlimit64 as u32,a),RET_ALLOW);
        assert_eq!(eval(&p,AUDIT_ARCH^1,libc::SYS_read as u32,[0;6]),RET_KILL);
    }
}
