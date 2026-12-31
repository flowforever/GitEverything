//! User-mode typed host ABI, isolated from strict protected ABI2 and ABI1.
//! No WASI. Guest requests are data only; Core owns every capability decision.
//! The private pipe has no independent privileged deployment assurance.
use super::{classify,EPOCH_TIMEOUT,MAX_FUEL,MAX_MEMORY,MAX_STACK};
use crate::{read_request,write_response,Request,Response,Status,MAX_OUTPUT,
    user_mode_wire::{read_user_mode_frame,write_user_mode_frame,UserModeFrame,UserModeFrameKind,USER_MODE_MAX_CALLS,USER_MODE_MAX_REQUEST}};
use std::{io::{self,Read,Write},sync::{Arc,Mutex,atomic::{AtomicBool,Ordering},mpsc},thread,time::{Duration,Instant}};
use wasmtime::{Config,Engine,Store,StoreContextMut,StoreLimits,StoreLimitsBuilder,Trap};
use wasmtime::component::{Component,Linker};
const IMPORT:&str="giteverything:extension/host-operations@1.0.0";
const ABI:u32=3;

// Only time between a validated native call write/read is paused. Guest
// execution, start, ABI and canonical lowering/lifting share one cumulative
// epoch budget; the native outer wall deadline always keeps running.
struct GuestClock{accumulated:Duration,active_since:Option<Instant>,budget:Duration}
impl GuestClock{
    fn new(now:Instant,budget:Duration)->Self{Self{accumulated:Duration::ZERO,active_since:Some(now),budget}}
    fn elapsed(&self,now:Instant)->Duration{self.accumulated.saturating_add(self.active_since.map_or(Duration::ZERO,|start|now.saturating_duration_since(start)))}
    fn exhausted(&self,now:Instant)->bool{self.elapsed(now)>=self.budget}
    fn pause(&mut self,now:Instant)->bool{
        if self.active_since.is_none()||self.exhausted(now){return false}
        self.accumulated=self.elapsed(now);self.active_since=None;true
    }
    fn resume(&mut self,now:Instant)->bool{
        if self.active_since.is_some()||self.exhausted(now){return false}
        self.active_since=Some(now);true
    }
}
struct HostPipe<R,W>{
    input:R,output:W,run:[u8;16],sequence:u32,running:bool,poisoned:bool,expires:Instant,clock:Option<Arc<Mutex<GuestClock>>>,
}
impl<R:Read,W:Write> HostPipe<R,W>{
    fn call(&mut self,payload:Vec<u8>)->wasmtime::Result<(Vec<u8>,)>{
        if self.poisoned||!self.running||Instant::now()>=self.expires||payload.is_empty()||
            payload.len()>USER_MODE_MAX_REQUEST||self.sequence>=USER_MODE_MAX_CALLS{
            self.poisoned=true;return Err(Trap::UnreachableCodeReached.into())
        }
        let Some(clock)=self.clock.as_ref().cloned()else{self.poisoned=true;return Err(Trap::UnreachableCodeReached.into())};
        if !clock.lock().is_ok_and(|mut c|c.pause(Instant::now())){self.poisoned=true;return Err(Trap::UnreachableCodeReached.into())}
        let result=(||{
            self.sequence+=1;
            write_user_mode_frame(&mut self.output,&UserModeFrame{kind:UserModeFrameKind::Call,run:self.run,sequence:self.sequence,payload})
                .map_err(|_|Trap::UnreachableCodeReached)?;
            let reply=read_user_mode_frame(&mut self.input).map_err(|_|Trap::UnreachableCodeReached)?;
            if Instant::now()>=self.expires||reply.kind!=UserModeFrameKind::Reply||reply.run!=self.run||
                reply.sequence!=self.sequence||reply.payload.first()!=Some(&0)||reply.payload.len()<2{
                return Err(Trap::UnreachableCodeReached.into())
            }
            Ok((reply.payload[1..].to_vec(),))
        })();
        if !clock.lock().is_ok_and(|mut c|c.resume(Instant::now())){self.poisoned=true;return Err(Trap::UnreachableCodeReached.into())}
        if result.is_err(){self.poisoned=true}result
    }
}
struct Guest<R,W>{limits:StoreLimits,pipe:HostPipe<R,W>}
fn run<R:Read+Send+'static,W:Write+Send+'static>(
    request:&Request,pipe:HostPipe<R,W>,fuel:u64,guest_timeout:Duration
)->(Response,HostPipe<R,W>){
    let identity=request.identity();let fail=|status|Response::failure(identity,status);
    if !request.input().is_empty(){return(fail(Status::InvalidRequest),pipe)}
    let mut config=Config::new();
    config.wasm_component_model(true).consume_fuel(true).epoch_interruption(true).max_wasm_stack(MAX_STACK);
    let engine=match Engine::new(&config){Ok(v)=>v,Err(_)=>return(fail(Status::GuestTrap),pipe)};
    let component=match Component::from_binary(&engine,request.component()){Ok(v)=>v,Err(_)=>return(fail(Status::IncompatibleAbi),pipe)};
    let component_type=component.component_type();
    let imports=component_type.imports(&engine).map(|(name,_)|name).collect::<Vec<_>>();
    if imports.as_slice()!=[IMPORT]{return(fail(Status::ImportDenied),pipe)}
    let exports=component_type.exports(&engine).map(|(name,_)|name).collect::<Vec<_>>();
    if exports.len()!=2||!exports.contains(&"abi-version")||!exports.contains(&"run"){return(fail(Status::IncompatibleAbi),pipe)}
    let mut linker=Linker::<Guest<R,W>>::new(&engine);
    if linker.instance(IMPORT).and_then(|mut interface|interface.func_wrap("call",|mut store:StoreContextMut<'_,Guest<R,W>>,(payload,):(Vec<u8>,)|{
        store.data_mut().pipe.call(payload)
    })).is_err(){return(fail(Status::ImportDenied),pipe)}
    let limits=StoreLimitsBuilder::new().memory_size(MAX_MEMORY).memories(1).tables(2).table_elements(4096)
        .instances(8).trap_on_grow_failure(true).build();
    let mut store=Store::new(&engine,Guest{limits,pipe});store.limiter(|v|&mut v.limits);
    if store.set_fuel(fuel).is_err(){return(fail(Status::GuestTrap),store.into_data().pipe)}
    store.set_epoch_deadline(1);
    let clock=Arc::new(Mutex::new(GuestClock::new(Instant::now(),guest_timeout)));
    store.data_mut().pipe.clock=Some(Arc::clone(&clock));
    let timer_clock=Arc::clone(&clock);let expires=store.data().pipe.expires;
    let (done_tx,done_rx)=mpsc::channel::<()>();let elapsed=Arc::new(AtomicBool::new(false));let timer_elapsed=Arc::clone(&elapsed);let timer_engine=engine.clone();
    let timer=match thread::Builder::new().name("ge-user-mode-epoch".into()).spawn(move||{
        loop{
            match done_rx.recv_timeout(Duration::from_millis(5)){
                Ok(())|Err(mpsc::RecvTimeoutError::Disconnected)=>break,
                Err(mpsc::RecvTimeoutError::Timeout)=>{
                    let now=Instant::now();
                    if now>=expires||timer_clock.lock().map_or(true,|c|c.exhausted(now)){
                        timer_elapsed.store(true,Ordering::Release);timer_engine.increment_epoch();break
                    }
                }
            }
        }
    }){Ok(v)=>v,Err(_)=>return(fail(Status::GuestTrap),store.into_data().pipe)};
    let result=(||{
        let instance=linker.instantiate(&mut store,&component).map_err(classify)?;
        let abi=instance.get_typed_func::<(),(u32,)>(&mut store,"abi-version").map_err(|_|Status::IncompatibleAbi)?;
        let (version,)=abi.call(&mut store,()).map_err(classify)?;
        if version!=ABI||store.data().pipe.poisoned{return Err(Status::IncompatibleAbi)}
        let func=instance.get_typed_func::<(),(Vec<u8>,)>(&mut store,"run").map_err(|_|Status::IncompatibleAbi)?;
        store.data_mut().pipe.running=true;
        let (value,)=func.call(&mut store,()).map_err(classify)?;
        store.data_mut().pipe.running=false;
        if store.data().pipe.poisoned{return Err(Status::ImportDenied)}
        if value.len()>MAX_OUTPUT{return Err(Status::ResponseTooLarge)}
        Ok(value)
    })();
    let guest_budget_ok=clock.lock().is_ok_and(|mut c|c.pause(Instant::now()));
    let _=done_tx.send(());let timer_ok=timer.join().is_ok();let pipe=store.into_data().pipe;
    let response=if !timer_ok{fail(Status::GuestTrap)}else if !guest_budget_ok||elapsed.load(Ordering::Acquire)||Instant::now()>=pipe.expires{fail(Status::GuestTimeout)}
        else if pipe.poisoned{fail(Status::ImportDenied)}
        else{match result{Ok(value)=>Response{identity,status:Status::Ok,output:value},Err(status)=>fail(status)}};
    (response,pipe)
}
/// Native supervisor retains outer wall timeout and child cleanup. Blocking
/// pipe reads are permitted only inside this private worker; no OS timeout
/// or process-containment guarantee is inferred from Wasmtime.
pub fn run_user_mode_host<R:Read+Send+'static,W:Write+Send+'static>(mut input:R,output:W)->io::Result<()>{
    let frame=read_user_mode_frame(&mut input)?;
    if frame.kind!=UserModeFrameKind::Initial||frame.sequence!=0{return Err(io::ErrorKind::InvalidData.into())}
    let request=read_request(frame.payload.as_slice())?;
    if frame.run!=request.identity().run_id||!request.input().is_empty(){return Err(io::ErrorKind::InvalidData.into())}
    let expires=Instant::now().checked_add(Duration::from_secs(10)).ok_or(io::ErrorKind::InvalidData)?;
    let pipe=HostPipe{input,output,run:frame.run,sequence:0,running:false,poisoned:false,expires,clock:None};
    let(response,mut pipe)=run(&request,pipe,MAX_FUEL,EPOCH_TIMEOUT);
    let mut payload=Vec::new();write_response(&mut payload,&response)?;
    write_user_mode_frame(&mut pipe.output,&UserModeFrame{kind:UserModeFrameKind::Final,run:pipe.run,sequence:pipe.sequence,payload})
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::digest;
    use std::io::Cursor;
    #[test] fn user_mode_pipe_wrong_reply_and_pre_run_poison_without_extra_calls(){
        let mut response=Vec::new();write_user_mode_frame(&mut response,&UserModeFrame{kind:UserModeFrameKind::Reply,run:[2;16],sequence:1,payload:vec![0,123,125]}).unwrap();
        let mut p=HostPipe{input:Cursor::new(response),output:Vec::new(),run:[1;16],sequence:0,running:true,poisoned:false,expires:Instant::now()+Duration::from_secs(2),clock:Some(Arc::new(Mutex::new(GuestClock::new(Instant::now(),Duration::from_secs(1)))))};
        assert!(p.call(b"{}".to_vec()).is_err());assert!(p.poisoned);let emitted=p.output.len();
        assert!(p.call(b"{}".to_vec()).is_err());assert_eq!(p.output.len(),emitted);
        let mut pre=HostPipe{input:Cursor::new(Vec::<u8>::new()),output:Vec::new(),run:[1;16],sequence:0,running:false,poisoned:false,expires:Instant::now()+Duration::from_secs(2),clock:Some(Arc::new(Mutex::new(GuestClock::new(Instant::now(),Duration::from_secs(1)))))};
        assert!(pre.call(b"{}".to_vec()).is_err()&&pre.output.is_empty()&&pre.poisoned);
    }
    #[test] fn guest_compute_budget_is_cumulative_across_bounded_host_waits(){
        let t=Instant::now();let mut c=GuestClock::new(t,Duration::from_secs(1));
        assert!(c.pause(t+Duration::from_millis(400)));assert!(!c.exhausted(t+Duration::from_secs(5)));
        assert!(c.resume(t+Duration::from_secs(5)));assert!(c.pause(t+Duration::from_millis(5500)));
        assert!(c.resume(t+Duration::from_secs(6)));
        assert!(!c.exhausted(t+Duration::from_millis(6099)));assert!(c.exhausted(t+Duration::from_millis(6100)));
        assert!(!c.pause(t+Duration::from_millis(6100)));
        let mut p=HostPipe{input:Cursor::new(Vec::<u8>::new()),output:Vec::new(),run:[1;16],sequence:0,running:true,poisoned:false,expires:t,clock:None};
        assert!(p.call(b"{}".to_vec()).is_err()&&p.output.is_empty());
    }
    #[test] fn user_mode_real_component_import_and_exact_reply(){
        let component=wat::parse_str(include_str!("../../tests/fixtures/user-mode-host.wat")).unwrap();
        let request=Request::new([1;16],[2;16],digest(&component),component,vec![]).unwrap();
        let mut reply=Vec::new();write_user_mode_frame(&mut reply,&UserModeFrame{kind:UserModeFrameKind::Reply,run:[1;16],sequence:1,payload:vec![0,123,125]}).unwrap();
        let pipe=HostPipe{input:Cursor::new(reply),output:Vec::new(),run:[1;16],sequence:0,running:false,poisoned:false,expires:Instant::now()+Duration::from_secs(2),clock:Some(Arc::new(Mutex::new(GuestClock::new(Instant::now(),Duration::from_secs(1)))))};
        let(response,pipe)=run(&request,pipe,MAX_FUEL,EPOCH_TIMEOUT);
        assert_eq!(response.status,Status::Ok);assert_eq!(response.output,b"{}");
        let call=read_user_mode_frame(pipe.output.as_slice()).unwrap();
        assert_eq!(call,UserModeFrame{kind:UserModeFrameKind::Call,run:[1;16],sequence:1,payload:b"{\"op\":\"context\"}".to_vec()});
        assert_eq!(super::super::execute_component(&request).status,Status::ImportDenied);
    }
}
