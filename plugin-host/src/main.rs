#![deny(unsafe_code)]
#[cfg(target_os="linux")]
#[allow(unsafe_code)]
mod linux_bootstrap;
// Private binary protocol worker. No CLI for executing a path, no install or
// plugin host integration, no commands inherited from component input.
use ge_plugin_host::{execute_component,read_request,write_response};
use std::{env,io,process::ExitCode};
fn main()->ExitCode{
    let mut args=env::args_os();let _=args.next();
    let mode=args.next();
    if args.next().is_some(){return ExitCode::from(2);}
    if mode.as_deref()==Some(std::ffi::OsStr::new("--worker-user-mode-host-v1")){
        // Separate user-mode protocol, never the protected grant or ABI1.
        if env::vars_os().next().is_some(){return ExitCode::from(2);}
        return match ge_plugin_host::run_user_mode_host(io::stdin(),io::stdout()){
            Ok(())=>ExitCode::SUCCESS,Err(_)=>ExitCode::from(2),
        };
    }
    if mode.as_deref()!=Some(std::ffi::OsStr::new("--worker-v1")){return ExitCode::from(2);}
    // This environment marker merely enables additional kernel restrictions;
    // it cannot install a plugin or confer authority. Production Core holds
    // the exact private pipe and will not send input unless readiness is
    // independently checked. Standalone reviewed fixture use remains distinct.
    if let Some(ready)=env::var_os("GE_WORKER_READY_FD"){
        if ready!=std::ffi::OsStr::new("3")||env::vars_os().count()!=1{return ExitCode::from(2);}
        #[cfg(target_os="linux")]
        if linux_bootstrap::seal_and_ack().is_err(){return ExitCode::from(2);}
        #[cfg(not(target_os="linux"))]
        return ExitCode::from(2);
    }
    let request=match read_request(io::stdin().lock()){Ok(r)=>r,Err(_)=>return ExitCode::from(2)};
    let response=execute_component(&request);
    match write_response(io::stdout().lock(),&response){
        Ok(())=>ExitCode::SUCCESS,Err(_)=>ExitCode::from(2),
    }
}
