//! Fixed first-party native Sidecar reference. No filesystem/Git, environment,
//! account, provider, shell, arbitrary command or production IPC. Stdio only.
#![deny(unsafe_code)]
#[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
#[allow(unsafe_code)]
mod linux_confined;
use ge_worktree_status_contract::{transform,Budget,COMPUTE_STEPS,REQUEST_SIZE};
use std::{io::{self,Read,Write},process::ExitCode};
fn main()->ExitCode{
    let args:Vec<_>=std::env::args_os().collect();
    #[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))]
    if args.len()==2&&args[1]=="--worktree-status-confined-v1"{linux_confined::run();}
    // Deliberate fixed fault modes exist only in this reference binary; no
    // external executable launch, no OS sandbox or production registration.
    if args.len()==2&&args[1]=="--synthetic-crash"{panic!("fixed synthetic sidecar panic");}
    if args.len()==2&&args[1]=="--synthetic-stall"{std::thread::sleep(std::time::Duration::from_secs(30));return ExitCode::from(74);}
    if args.len()!=2||args[1]!="--worktree-status-v1"{return ExitCode::from(2);}
    let mut input=[0u8;REQUEST_SIZE];let mut stdin=io::stdin().lock();
    if stdin.read_exact(&mut input).is_err(){return ExitCode::from(2);}
    let mut extra=[0];if stdin.read(&mut extra).ok()!=Some(0){return ExitCode::from(2);}
    let Ok(result)=transform(&input,&mut Budget::new(COMPUTE_STEPS)) else{return ExitCode::from(2)};
    match io::stdout().lock().write_all(&result){Ok(())=>ExitCode::SUCCESS,Err(_)=>ExitCode::from(2)}
}
