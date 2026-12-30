//! Linux-only trusted self-test. This module is compiled only in libtest.
//! It is deliberately not a reusable sandbox/profile/launcher for guest,
//! worker, provider or external programs. Never accepts product data.

use std::{
    env, fs,
    ffi::{CString, OsStr},
    io::{BufRead, BufReader,Read},
    os::unix::{ffi::OsStrExt,fs::{MetadataExt,PermissionsExt},process::ExitStatusExt},
    path::{Path,PathBuf},
    process::{Child,Command,Stdio},
    sync::mpsc,
    time::{Duration,Instant},
};

const MODE:&str="GE_INTERNAL_CONFINEMENT_FIXTURE_MODE";
const ROOT:&str="GE_INTERNAL_CONFINEMENT_FIXTURE_ROOT";
const ID:&str="GE_INTERNAL_CONFINEMENT_FIXTURE_ID";
const TEST:&str="extensions::confinement_fixture::trusted_synthetic_child_only_confines_fixture_and_reaps";
const PROOF:&str="GE_CONFINEMENT_FIXTURE_APPLIED landlock_tsync=true seccomp_tsync=true allowed_read_write=true outside_read_write_denied=true socket_tcp_udp_unix_pair_denied=true exec_unshare_denied=true inherited_fds_scrubbed=true enforcement=synthetic-only";
const BLOCKED:&str="GE_CONFINEMENT_FIXTURE_UNAVAILABLE enforcement=false";
const LIMIT:Duration=Duration::from_secs(10);
const BASE:&[u8]=b"allowed-input";
const UPDATE:&[u8]=b"allowed-output";
const OUTSIDE:&[u8]=b"outside-sentinel";

#[repr(C)]
struct Ruleset { handled_access_fs:u64,handled_access_net:u64,scoped:u64 }
// Exact Linux UAPI structure: packed u64 access mask + s32 parent fd.
#[repr(C,packed)]
struct Beneath { allowed_access:u64,parent_fd:i32 }
#[repr(C)]
#[derive(Clone,Copy)]
struct Filter { code:u16,jt:u8,jf:u8,k:u32 }
#[repr(C)]
struct Program { len:u16,filter:*const Filter }

#[cfg(target_arch="x86_64")]
const AUDIT_ARCH:u32=0xc000003e;
#[cfg(target_arch="aarch64")]
const AUDIT_ARCH:u32=0xc00000b7;
const LD_W_ABS:u16=0x20;
const JMP_JEQ_K:u16=0x15;
const RET_K:u16=0x06;
const KILL_PROCESS:u32=0x80000000;
const ALLOW:u32=0x7fff0000;
const ERRNO:u32=0x00050000;

const FS_ALL_ABI6:u64=(1u64<<16)-1;
// Linux ABI8 synchronizes the ruleset and no-new-privileges to siblings.
// UAPI include/uapi/linux/landlock.h: (1U << 3). No ABI6 thread-only fallback.
const LANDLOCK_TSYNC:libc::c_ulong=1<<3;
const SECCOMP_SET_MODE_FILTER:libc::c_ulong=1;
const SECCOMP_TSYNC:libc::c_ulong=1;
const READ_WRITE_EXISTING:u64=(1<<1)|(1<<2)|(1<<3)|(1<<14);

fn exact_fixture(root:&Path)->(PathBuf,PathBuf,PathBuf,PathBuf) {
    // Parent created a unique private root in /tmp with no user data.
    // Check exact scope again before opening any ruleset or file.
    assert_eq!(root.parent(),Some(Path::new("/tmp")),"GE_FIXTURE_PRECHECK root-parent");
    assert!(root.file_name().and_then(OsStr::to_str).is_some_and(|s|
        s.strip_prefix("ge-native-confinement-").is_some_and(|v|
            v.len()==6 && v.bytes().all(|b|b.is_ascii_alphanumeric()))),"GE_FIXTURE_PRECHECK root-name");
    assert_eq!(fs::canonicalize(root).expect("GE_FIXTURE_PRECHECK root-canonicalize"),root,"GE_FIXTURE_PRECHECK root-canonical");
    let md=fs::symlink_metadata(root).expect("GE_FIXTURE_PRECHECK root-metadata");
    assert!(md.is_dir()&&!md.file_type().is_symlink(),"GE_FIXTURE_PRECHECK directory-type");
    assert_eq!(md.uid(),unsafe{libc::geteuid()},"GE_FIXTURE_PRECHECK directory-owner");
    assert_eq!(md.mode()&0o077,0,"GE_FIXTURE_PRECHECK directory-mode");
    let identity=format!("{}:{}",md.dev(),md.ino());
    if let Some(v)=env::var_os(ID){assert_eq!(v,OsStr::new(&identity),"GE_FIXTURE_PRECHECK root-identity");}
    let allowed=root.join("allowed");let outside=root.join("outside");
    for d in [&allowed,&outside] {
        let md=fs::symlink_metadata(d).expect("GE_FIXTURE_PRECHECK child-dir-metadata");
        assert!(md.is_dir()&&!md.file_type().is_symlink(),"GE_FIXTURE_PRECHECK directory-type");
        assert_eq!(fs::canonicalize(d).expect("GE_FIXTURE_PRECHECK dir-canonicalize"),*d,"GE_FIXTURE_PRECHECK dir-canonical");
        assert_eq!(md.uid(),unsafe{libc::geteuid()},"GE_FIXTURE_PRECHECK directory-owner");
        assert_eq!(md.mode()&0o077,0,"GE_FIXTURE_PRECHECK directory-mode");
    }
    let input=allowed.join("input");let output=allowed.join("output");
    let sentinel=outside.join("sentinel");
    for f in [&input,&output,&sentinel] {
        let m=fs::symlink_metadata(f).expect("GE_FIXTURE_PRECHECK file-metadata");
        assert!(m.is_file()&&!m.file_type().is_symlink()&&m.nlink()==1,"GE_FIXTURE_PRECHECK file-regular-single-link");
        assert_eq!(m.uid(),unsafe{libc::geteuid()},"GE_FIXTURE_PRECHECK file-owner");
        assert_eq!(fs::canonicalize(f).expect("GE_FIXTURE_PRECHECK file-canonicalize"),*f,"GE_FIXTURE_PRECHECK file-canonical");
    }
    (allowed,input,output,sentinel)
}

fn cpath(p:&Path)->CString {CString::new(p.as_os_str().as_bytes()).unwrap()}
fn code(c:u16,jt:u8,jf:u8,k:u32)->Filter{Filter{code:c,jt,jf,k}}

/// This is a tiny test-only whitelist, NOT a WASM/JIT/CLI runtime profile.
/// Exact architecture checked, x32/foreign numbers cannot alias allowed calls.
/// All other syscalls return EPERM. No process, socket, IPC, io_uring,
/// ioctl, ptrace, namespace, exec or descriptor acquisition via other calls.
fn filter_program()->Vec<Filter>{
    let mut v=vec![code(LD_W_ABS,0,0,4),code(JMP_JEQ_K,1,0,AUDIT_ARCH),
        code(RET_K,0,0,KILL_PROCESS),code(LD_W_ABS,0,0,0)];
    for n in [libc::SYS_openat,libc::SYS_read,libc::SYS_write,libc::SYS_close,
              libc::SYS_exit,libc::SYS_exit_group] {
        v.push(code(JMP_JEQ_K,0,1,n as u32));v.push(code(RET_K,0,0,ALLOW));
    }
    v.push(code(RET_K,0,0,ERRNO|libc::EPERM as u32));v
}

unsafe fn errno()->i32{*libc::__errno_location()}
unsafe fn raw_open(p:&CString,flags:i32)->libc::c_long {
    libc::syscall(libc::SYS_openat,libc::AT_FDCWD as libc::c_long,p.as_ptr(),
        flags as libc::c_long,0 as libc::c_ulong)
}
unsafe fn close(fd:libc::c_long){if fd>=0{libc::syscall(libc::SYS_close,fd);}}
unsafe fn denied_open(p:&CString,flags:i32)->bool{
    let fd=raw_open(p,flags|libc::O_CLOEXEC|libc::O_NOFOLLOW);
    let ok=fd == -1 && errno()==libc::EACCES;
    close(fd);ok
}
unsafe fn allowed_read(p:&CString)->bool{
    let fd=raw_open(p,libc::O_RDONLY|libc::O_NOFOLLOW|libc::O_CLOEXEC);
    if fd<0{return false;}
    let mut b=[0u8;32];
    let n=libc::syscall(libc::SYS_read,fd,b.as_mut_ptr(),b.len());
    close(fd);
    n==BASE.len() as libc::c_long && &b[..BASE.len()]==BASE
}
unsafe fn allowed_write(p:&CString)->bool{
    let fd=raw_open(p,libc::O_WRONLY|libc::O_TRUNC|libc::O_NOFOLLOW|libc::O_CLOEXEC);
    if fd<0{return false;}
    let n=libc::syscall(libc::SYS_write,fd,UPDATE.as_ptr(),UPDATE.len());
    close(fd);n==UPDATE.len() as libc::c_long
}
unsafe fn denied_socket(domain:i32,kind:i32)->bool{
    let fd=libc::syscall(libc::SYS_socket,domain as libc::c_long,kind as libc::c_long,0 as libc::c_long);
    let ok=fd == -1 && errno()==libc::EPERM;
    close(fd);ok
}
unsafe fn denied_pair()->bool {
    let mut fds=[-1i32;2];
    let r=libc::syscall(libc::SYS_socketpair,libc::AF_UNIX as libc::c_long,
        libc::SOCK_STREAM as libc::c_long,0 as libc::c_long,fds.as_mut_ptr());
    let ok=r == -1 && errno()==libc::EPERM;
    if r==0{close(fds[0] as libc::c_long);close(fds[1] as libc::c_long);}
    ok
}
unsafe fn receipt(line:&str,status:i32)->! {
    // No stdio/allocator/destructor syscall after loading filter.
    libc::syscall(libc::SYS_write,libc::STDOUT_FILENO as libc::c_long,line.as_ptr(),line.len());
    libc::syscall(libc::SYS_write,libc::STDOUT_FILENO as libc::c_long,b"\n".as_ptr(),1usize);
    libc::_exit(status)
}

unsafe fn blocked(reason:&str)->!{
    libc::syscall(libc::SYS_write,libc::STDERR_FILENO as libc::c_long,reason.as_ptr(),reason.len());
    libc::syscall(libc::SYS_write,libc::STDERR_FILENO as libc::c_long,b"\n".as_ptr(),1usize);
    receipt(BLOCKED,77)
}
fn child(mode:&str)->!{
    assert!(mode=="run"||mode=="hold","GE_FIXTURE_PRECHECK mode");
    assert_eq!(env::vars_os().count(),3,"GE_FIXTURE_PRECHECK environment-count (names/values not logged)");
    let root=PathBuf::from(env::var_os(ROOT).expect("only private test root"));
    assert!(env::var_os(ID).is_some(),"GE_FIXTURE_PRECHECK identity-present");
    let (allowed,input,output,sentinel)=exact_fixture(&root);
    let allowed=cpath(&allowed);let input=cpath(&input);
    let output=cpath(&output);let sentinel=cpath(&sentinel);
    let missing=cpath(&root.join("fixture-nonexistent-executable"));
    let mut arg=[missing.as_ptr(),std::ptr::null()];let envp=[std::ptr::null::<libc::c_char>()];
    let filters=filter_program();
    let program=Program{len:filters.len() as u16,filter:filters.as_ptr()};
    unsafe {
        // Only exact own libtest child. The parent-created pipes are the
        // only stdio handles, all other inherited descriptors are closed.
        for fd in [0,1,2] {
            let mut st:libc::stat=std::mem::zeroed();
            assert_eq!(libc::fstat(fd,&mut st),0,"GE_FIXTURE_PRECHECK stdio-fstat fd={fd}");
            assert_eq!(st.st_mode&libc::S_IFMT,libc::S_IFIFO,"GE_FIXTURE_PRECHECK stdio-pipe fd={fd}");
        }
        let version=libc::syscall(libc::SYS_landlock_create_ruleset,
            std::ptr::null::<Ruleset>(),0usize,1 as libc::c_ulong);
        if version<8 {blocked("GE_FIXTURE_BLOCKED abi8");}
        if libc::syscall(libc::SYS_close_range,3 as libc::c_ulong,u32::MAX as libc::c_ulong,0 as libc::c_ulong)!=0 {
            blocked("GE_FIXTURE_BLOCKED close-range");
        }
        let fd=libc::open(allowed.as_ptr(),libc::O_PATH|libc::O_DIRECTORY|libc::O_NOFOLLOW|libc::O_CLOEXEC);
        if fd<0 {blocked("GE_FIXTURE_BLOCKED open-allowed");}
        let rules=Ruleset{handled_access_fs:FS_ALL_ABI6,handled_access_net:3,scoped:3};
        let rulefd=libc::syscall(libc::SYS_landlock_create_ruleset,&rules as *const Ruleset,
            std::mem::size_of::<Ruleset>(),0 as libc::c_ulong);
        if rulefd<0 {close(fd as libc::c_long);blocked("GE_FIXTURE_BLOCKED create-ruleset");}
        let rule=Beneath{allowed_access:READ_WRITE_EXISTING,parent_fd:fd};
        let added=libc::syscall(libc::SYS_landlock_add_rule,rulefd,1 as libc::c_ulong,
            &rule as *const Beneath,0 as libc::c_ulong);
        if added!=0 {close(rulefd);close(fd as libc::c_long);blocked("GE_FIXTURE_BLOCKED add-rule");}
        let nnp=libc::prctl(libc::PR_SET_NO_NEW_PRIVS,1 as libc::c_ulong,
            0 as libc::c_ulong,0 as libc::c_ulong,0 as libc::c_ulong);
        if nnp!=0 {close(rulefd);close(fd as libc::c_long);blocked("GE_FIXTURE_BLOCKED no-new-privs");}
        if libc::syscall(libc::SYS_landlock_restrict_self,rulefd,LANDLOCK_TSYNC)!=0 {
            close(rulefd);close(fd as libc::c_long);blocked("GE_FIXTURE_BLOCKED landlock-tsync");
        }
        close(rulefd);close(fd as libc::c_long);
        if libc::fcntl(3,libc::F_GETFD)!=-1 || errno()!=libc::EBADF {
            receipt("GE_CONFINEMENT_FIXTURE_FAILED descriptor-scrub",78);
        }
        // Restrict after Landlock setup. No rule or descriptor survives.
        // This test-only allowlist is deliberately incompatible with arbitrary
        // libraries/harnesses; no guest data or execution happens here.
        // Exact process-wide TSYNC. Positive return is an unsynchronized
        // sibling TID, NOT success. No thread-only fallback permitted.
        if libc::syscall(libc::SYS_seccomp,SECCOMP_SET_MODE_FILTER,SECCOMP_TSYNC,&program as *const Program)!=0 {
            blocked("GE_FIXTURE_BLOCKED seccomp-tsync");
        }
        let fs_ok=allowed_read(&input)&&allowed_write(&output)&&
            denied_open(&sentinel,libc::O_RDONLY)&&denied_open(&sentinel,libc::O_WRONLY|libc::O_TRUNC);
        let sockets_ok=denied_socket(libc::AF_INET,libc::SOCK_STREAM)&&
            denied_socket(libc::AF_INET,libc::SOCK_DGRAM)&&denied_socket(libc::AF_INET6,libc::SOCK_STREAM)&&
            denied_socket(libc::AF_UNIX,libc::SOCK_STREAM)&&denied_pair();
        let exec=libc::syscall(libc::SYS_execve,missing.as_ptr(),arg.as_mut_ptr(),envp.as_ptr());
        let exec_denied=exec == -1 && errno()==libc::EPERM;
        let unshare=libc::syscall(libc::SYS_unshare,0 as libc::c_ulong);
        let unshare_denied=unshare == -1 && errno()==libc::EPERM;
        if !fs_ok||!sockets_ok||!exec_denied||!unshare_denied{
            receipt("GE_CONFINEMENT_FIXTURE_FAILED exact-denials",78);
        }
        if mode=="hold" {
            libc::syscall(libc::SYS_write,1 as libc::c_long,PROOF.as_ptr(),PROOF.len());
            libc::syscall(libc::SYS_write,1 as libc::c_long,b"\n".as_ptr(),1usize);
            let mut b=0u8;
            // No child processes allowed. The parent owns stdin pipe, holds it
            // open and kills/reaps this exact process after receiving proof.
            libc::syscall(libc::SYS_read,0 as libc::c_long,&mut b as *mut u8,1usize);
            receipt("GE_CONFINEMENT_FIXTURE_FAILED hold unexpectedly exited",78);
        }
        receipt(PROOF,0)
    }
}

fn wait_bounded(child:&mut Child)->std::process::ExitStatus{
    let start=Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(s))=>return s,
            Ok(None) if start.elapsed()<LIMIT=>std::thread::sleep(Duration::from_millis(20)),
            _=>{let _=child.kill();let _=child.wait();panic!("trusted fixture child exceeded bounded wait or failed to reap");}
        }
    }
}

fn spawn(root:&Path,mode:&str)->Child{
    let m=fs::metadata(root).unwrap();let identity=format!("{}:{}",m.dev(),m.ino());
    Command::new(env::current_exe().expect("exact trusted libtest"))
        .args(["--exact",TEST,"--nocapture","--test-threads=1"]).env_clear().env(MODE,mode).env(ROOT,root).env(ID,identity)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().expect("trusted isolated fixture child")
}

fn held_process_status(pid:u32)->bool{
    // Inspect only our own still-held synthetic subprocess. Read the kernel
    // status for every current thread; TSYNC's exact return is the Landlock
    // all-thread evidence, seccomp mode/NNP/children independently rechecked.
    let tasks=PathBuf::from(format!("/proc/{pid}/task"));
    let Ok(entries)=fs::read_dir(tasks) else{return false;};
    let mut n=0;
    for e in entries {
        let Ok(e)=e else{return false;};
        let Ok(status)=fs::read_to_string(e.path().join("status")) else{return false;};
        let Ok(children)=fs::read_to_string(e.path().join("children")) else{return false;};
        let field=|prefix:&str| status.lines().find_map(|l|l.strip_prefix(prefix).map(str::trim));
        if field("NoNewPrivs:")!=Some("1")||field("Seccomp:")!=Some("2")||!children.trim().is_empty(){return false;}
        n+=1;
    }
    n>0
}

#[cfg(test)]
#[test]
fn trusted_synthetic_child_only_confines_fixture_and_reaps(){
    if let Some(mode)=env::var_os(MODE){child(mode.to_str().expect("exact mode"));}
    assert!(env::var_os(ROOT).is_none()&&env::var_os(ID).is_none());
    // No real checkout, credentials, user paths, network service or external
    // executable. TempDir owns cleanup on all ordinary/error test paths.
    let tmp=tempfile::Builder::new().prefix("ge-native-confinement-").permissions(fs::Permissions::from_mode(0o700)).tempdir_in("/tmp").unwrap();
    let root=tmp.path();let allowed=root.join("allowed");let outside=root.join("outside");
    for d in [&allowed,&outside]{fs::create_dir(d).unwrap();fs::set_permissions(d,fs::Permissions::from_mode(0o700)).unwrap();}
    fs::write(allowed.join("input"),BASE).unwrap();fs::write(allowed.join("output"),b"before").unwrap();
    fs::write(outside.join("sentinel"),OUTSIDE).unwrap();
    let mut normal=spawn(root,"run");let status=wait_bounded(&mut normal);
    let out=normal.wait_with_output().expect("reap exact trusted fixture");
    assert_eq!(status,out.status);assert!(out.stdout.len()<16_384&&out.stderr.len()<16_384);
    let text=String::from_utf8(out.stdout).unwrap();
    let stderr=String::from_utf8_lossy(&out.stderr);
    if status.code()==Some(77)||status.signal()==Some(libc::SIGSYS){
        // Capability absent or platform killed the probe: explicit blocked
        // observation. No synthetic enforcement proof may be claimed.
        if status.code()==Some(77){assert!(text.contains(BLOCKED));}
        assert_eq!(fs::read(outside.join("sentinel")).unwrap(),OUTSIDE);
        println!("GE_CONFINEMENT_FIXTURE_UNAVAILABLE enforcement=false; bounded synthetic child stderr={stderr}");
        return;
    }
    assert!(status.success(),"fixture failed: {status:?} stdout={text}\nbounded synthetic child stderr={stderr}");
    assert_eq!(text.matches(PROOF).count(),1);
    assert_eq!(fs::read(allowed.join("input")).unwrap(),BASE);
    assert_eq!(fs::read(allowed.join("output")).unwrap(),UPDATE);
    assert_eq!(fs::read(outside.join("sentinel")).unwrap(),OUTSIDE);
    // Prove cancellation of a separate fresh constrained process after the
    // same actual checks; the process cannot spawn descendants under filter.
    let mut held=spawn(root,"hold");let stdout=held.stdout.take().unwrap();
    let (tx,rx)=mpsc::channel();
    let reader=std::thread::spawn(move||{
        for line in BufReader::new(stdout).lines(){
            let Ok(line)=line else{break;};
            if tx.send(line).is_err(){break;}
        }
    });
    let start=Instant::now();let mut observed=false;
    while let Some(rem)=LIMIT.checked_sub(start.elapsed()){
        match rx.recv_timeout(rem){
            Ok(line) if line.contains(PROOF)=>{observed=true;break;},
            Ok(_) => {},
            Err(_) => break,
        }
    }
    let was_running=matches!(held.try_wait(),Ok(None));
    let all_threads=observed&&was_running&&held_process_status(held.id());
    let kill=held.kill();let ended=held.wait().expect("reap exact held fixture");
    drop(rx);reader.join().unwrap();
    let mut held_stderr=Vec::new();
    held.stderr.take().expect("owned held child stderr").take(16_384).read_to_end(&mut held_stderr).expect("bounded held stderr");
    assert!(observed&&was_running&&all_threads&&kill.is_ok()&&ended.signal()==Some(libc::SIGKILL),
        "GE_FIXTURE_HELD failed observed={observed} running={was_running} all_threads={all_threads} kill={kill:?} exit={ended:?} stderr={}",String::from_utf8_lossy(&held_stderr));
    assert_eq!(fs::read(allowed.join("input")).unwrap(),BASE);
    assert_eq!(fs::read(allowed.join("output")).unwrap(),UPDATE);
    assert_eq!(fs::read(outside.join("sentinel")).unwrap(),OUTSIDE);
    println!("{PROOF}; all_threads_nnp_seccomp_no_children=true; exact_child_killed_reaped=true; production_sandbox=false");
}

#[cfg(test)]
#[test]
fn fixed_filter_is_fail_closed_and_cannot_allow_network_or_exec(){
    let v=filter_program();assert_eq!(v[0].code,LD_W_ABS);assert_eq!(v[0].k,4);
    assert_eq!(v[1].k,AUDIT_ARCH);assert_eq!(v[2].k,KILL_PROCESS);
    let pairs=&v[4..v.len()-1];assert_eq!(pairs.len(),12);
    let allow:Vec<u32>=pairs.as_chunks::<2>().0.iter().map(|x|{
        assert_eq!((x[0].code,x[0].jt,x[0].jf),(JMP_JEQ_K,0,1));
        assert_eq!((x[1].code,x[1].k),(RET_K,ALLOW));x[0].k}).collect();
    assert_eq!(allow,[libc::SYS_openat,libc::SYS_read,libc::SYS_write,libc::SYS_close,libc::SYS_exit,libc::SYS_exit_group].map(|n|n as u32));
    for nr in [libc::SYS_socket,libc::SYS_socketpair,libc::SYS_execve,libc::SYS_unshare,libc::SYS_clone,libc::SYS_io_uring_setup]{
        assert!(!allow.contains(&(nr as u32)));
    }
    assert_eq!(v.last().unwrap().k,ERRNO|libc::EPERM as u32);
    assert_eq!(std::mem::size_of::<Ruleset>(),24);
    assert_eq!(std::mem::size_of::<Beneath>(),12);
}
