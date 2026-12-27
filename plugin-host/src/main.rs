#![forbid(unsafe_code)]
// Private binary protocol worker. No CLI for executing a path, no install or
// plugin host integration, no commands inherited from component input.
use ge_plugin_host::{execute_component,read_request,write_response};
use std::{env,io,process::ExitCode};
fn main()->ExitCode{
    let mut args=env::args_os();let _=args.next();
    if args.next().as_deref()!=Some(std::ffi::OsStr::new("--worker-v1"))||args.next().is_some(){
        return ExitCode::from(2);
    }
    let request=match read_request(io::stdin().lock()){Ok(r)=>r,Err(_)=>return ExitCode::from(2)};
    let response=execute_component(&request);
    match write_response(io::stdout().lock(),&response){
        Ok(())=>ExitCode::SUCCESS,Err(_)=>ExitCode::from(2),
    }
}
