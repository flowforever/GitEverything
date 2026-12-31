//! Actual first-party native fixture child, never a production launcher.
use ge_worktree_status_contract::{synthetic_snapshot,transform,Summary,Budget,COMPUTE_STEPS,RESPONSE_SIZE};
use std::{fs,io::{Read,Write},path::PathBuf,process::{Child,Command,Stdio},time::{Duration,Instant}};
fn binary()->PathBuf{fs::canonicalize(env!("CARGO_BIN_EXE_ge-worktree-status-sidecar")).unwrap()}
fn child(mode:&str)->Child{
    let p=binary();assert!(p.is_file());
    assert!(matches!(mode,"--worktree-status-v1"|"--synthetic-crash"|"--synthetic-stall"|"--worktree-status-confined-v1"));
    Command::new(p).arg(mode).env_clear().stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().unwrap()
}
fn wait(child:&mut Child,limit:Duration)->Option<std::process::ExitStatus>{
    let end=Instant::now()+limit;
    loop{if let Some(s)=child.try_wait().unwrap(){return Some(s);}if Instant::now()>=end{child.kill().expect("terminate exact stalled fixture");let status=child.wait().expect("reap exact stalled fixture");assert!(!status.success());return None;}std::thread::sleep(Duration::from_millis(5));}
}
fn normal()->Vec<u8>{
    let mut c=child("--worktree-status-v1");let req=synthetic_snapshot().encode().unwrap();
    let mut input=c.stdin.take().unwrap();input.write_all(&req).unwrap();drop(input);
    let status=wait(&mut c,Duration::from_secs(5)).expect("fixed fixture child deadline");assert!(status.success());
    let mut bytes=Vec::new();c.stdout.take().unwrap().take(RESPONSE_SIZE as u64+1).read_to_end(&mut bytes).unwrap();
    assert_eq!(bytes.len(),RESPONSE_SIZE);bytes
}
#[test]fn actual_native_sidecar_matches_shared_typed_transform(){
    let snapshot=synthetic_snapshot();let expected=transform(&snapshot.encode().unwrap(),&mut Budget::new(COMPUTE_STEPS)).unwrap();
    let actual=normal();assert_eq!(actual,expected);assert!(Summary::verify(&actual,&snapshot).is_ok());
}
#[test]fn actual_sidecar_crash_does_not_kill_host_or_next_child(){
    let before=fs::read(binary()).unwrap();let mut c=child("--synthetic-crash");drop(c.stdin.take());
    let exit=wait(&mut c,Duration::from_secs(5)).expect("actual crash fixture terminal");assert!(!exit.success(),"actual fixed Rust panic/abnormal exit");
    let mut out=Vec::new();c.stdout.take().unwrap().take(1).read_to_end(&mut out).unwrap();assert!(out.is_empty());
    assert_eq!(fs::read(binary()).unwrap(),before);
    assert!(Summary::verify(&normal(),&synthetic_snapshot()).is_ok());
}
#[test]fn actual_stalled_sidecar_deadline_kills_reaps_no_result_then_fresh_child(){
    let mut c=child("--synthetic-stall");let actual_pid=c.id();assert!(actual_pid>0);
    drop(c.stdin.take());let start=Instant::now();assert!(wait(&mut c,Duration::from_millis(75)).is_none());
    assert!(start.elapsed()>=Duration::from_millis(75)&&start.elapsed()<Duration::from_secs(5));
    assert!(c.try_wait().unwrap().is_some(),"exact child must be reaped");
    let mut out=Vec::new();c.stdout.take().unwrap().take(1).read_to_end(&mut out).unwrap();assert!(out.is_empty());
    assert!(Summary::verify(&normal(),&synthetic_snapshot()).is_ok());
}

#[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
#[test]fn actual_confined_sidecar_ready_kernel_and_typed_result(){
    let mut c=child("--worktree-status-confined-v1");
    let pid=c.id();
    let snapshot=synthetic_snapshot();let req=snapshot.encode().unwrap();
    let mut input=c.stdin.take().unwrap();let mut output=c.stdout.take().unwrap();
    let exchange=std::thread::spawn(move||{
        let mut ready=[0;8];output.read_exact(&mut ready).unwrap();
        assert_eq!(&ready,b"GEWTSBX1");
        let status=fs::read_to_string(format!("/proc/{pid}/status")).unwrap();
        for property in ["NoNewPrivs:\t1","Seccomp:\t2","Threads:\t1"]{
            assert!(status.lines().any(|line|line==property),"actual kernel status {property}");
        }
        assert!(status.lines().find_map(|line|line.strip_prefix("Seccomp_filters:"))
            .and_then(|line|line.trim().parse::<u32>().ok()).is_some_and(|n|n>0));
        input.write_all(&req).unwrap();drop(input);
        let mut bytes=Vec::new();output.take(RESPONSE_SIZE as u64+1).read_to_end(&mut bytes).unwrap();
        bytes
    });
    let status=wait(&mut c,Duration::from_secs(5)).expect("exact confined child deadline");
    assert!(status.success());let bytes=exchange.join().unwrap();assert_eq!(bytes.len(),RESPONSE_SIZE);
    assert_eq!(bytes,transform(&req,&mut Budget::new(COMPUTE_STEPS)).unwrap());
    assert!(Summary::verify(&bytes,&snapshot).is_ok());
}
