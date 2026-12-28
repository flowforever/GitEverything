//! Wasmtime Component execution. No WASI linker, no imports at all in the
//! first isolated transform ABI. All host data is a previously-authorized
//! exact copy, not a broker handle or host reference.
use crate::{Request,Response,Status,MAX_OUTPUT};
use std::{sync::{Arc,atomic::{AtomicBool,Ordering},mpsc},thread,time::Duration};
use wasmtime::{Config,Engine,Store,StoreLimits,StoreLimitsBuilder,Trap};
use wasmtime::component::{Component,Linker};

const MAX_MEMORY:usize=16*1024*1024;
const MAX_FUEL:u64=10_000_000;
const MAX_STACK:usize=512*1024;
const EPOCH_TIMEOUT:Duration=Duration::from_millis(1000);
const ABI_VERSION:u32=1;
struct GuestState {limits:StoreLimits}
fn classify(error:wasmtime::Error)->Status{
    match error.downcast::<Trap>(){
        Ok(Trap::OutOfFuel)=>Status::FuelExhausted,
        Ok(Trap::Interrupt)=>Status::GuestTimeout,
        _=>Status::GuestTrap,
    }
}

// Called only inside the single-run worker, not in the Tauri/Core process.
// Compilation is also covered by the outer supervisor's wall deadline.
pub fn execute_component(request:&Request)->Response{
    run(request,MAX_FUEL,EPOCH_TIMEOUT)
}
fn run(request:&Request,fuel:u64,guest_timeout:Duration)->Response{
    let identity=request.identity();
    let fail=|status|Response::failure(identity,status);
    let mut config=Config::new();
    config.wasm_component_model(true).consume_fuel(true).epoch_interruption(true).max_wasm_stack(MAX_STACK);
    let engine=match Engine::new(&config){Ok(e)=>e,Err(_)=>return fail(Status::GuestTrap)};
    // Only actual binary Component bytes are accepted by Request. No WAT,
    // native artifact deserialization, filesystem reads or compilation cache.
    let component=match Component::from_binary(&engine,request.component()){
        Ok(c)=>c,Err(_)=>return fail(Status::IncompatibleAbi),
    };
    let component_type=component.component_type();
    if component_type.imports(&engine).len()!=0{return fail(Status::ImportDenied);}
    let exports=component_type.exports(&engine).map(|(name,_)|name).collect::<Vec<_>>();
    if exports.len()!=2||!exports.contains(&"abi-version")||!exports.contains(&"run"){
        return fail(Status::IncompatibleAbi);
    }
    let linker=Linker::<GuestState>::new(&engine);
    let limits=StoreLimitsBuilder::new()
        // Memory limit is per linear memory; one memory makes the bound total
        // guest linear memory. Table and instance counts are also bounded.
        .memory_size(MAX_MEMORY).memories(1).tables(2).table_elements(4096)
        .instances(8).trap_on_grow_failure(true).build();
    let mut store=Store::new(&engine,GuestState{limits});
    store.limiter(|state|&mut state.limits);
    if store.set_fuel(fuel).is_err(){return fail(Status::GuestTrap);}
    store.set_epoch_deadline(1);
    let (done_tx,done_rx)=mpsc::channel::<()>();
    let elapsed=Arc::new(AtomicBool::new(false));
    let timer_elapsed=Arc::clone(&elapsed);
    let timer_engine=engine.clone();
    let timer=thread::Builder::new().name("ge-plugin-epoch".into()).spawn(move||{
        if done_rx.recv_timeout(guest_timeout)==Err(mpsc::RecvTimeoutError::Timeout){
            timer_elapsed.store(true,Ordering::Release);
            timer_engine.increment_epoch();
        }
    });
    let timer=match timer{Ok(t)=>t,Err(_)=>return fail(Status::GuestTrap)};
    let output=(||{
        let instance=linker.instantiate(&mut store,&component).map_err(classify)?;
        let abi=instance.get_typed_func::<(),(u32,)>(&mut store,"abi-version")
            .map_err(|_|Status::IncompatibleAbi)?;
        let (version,)=abi.call(&mut store,()).map_err(classify)?;
        if version!=ABI_VERSION{return Err(Status::IncompatibleAbi);}
        let run=instance.get_typed_func::<(Vec<u8>,),(Vec<u8>,)>(&mut store,"run")
            .map_err(|_|Status::IncompatibleAbi)?;
        // Wasmtime 52.0.1 typed call performs canonical post-return itself.
        // The one bounded guest memory limits canonical list lift allocation;
        // a separate 64 KiB IPC/result cap rejects large valid guest output.
        let (output,)=run.call(&mut store,(request.input().to_vec(),)).map_err(classify)?;
        if output.len()>MAX_OUTPUT{return Err(Status::ResponseTooLarge);}
        Ok(output)
    })();
    let _=done_tx.send(());
    if timer.join().is_err(){return fail(Status::GuestTrap);}
    if elapsed.load(Ordering::Acquire){return fail(Status::GuestTimeout);}
    match output{
        Ok(output)=>Response{identity,status:Status::Ok,output},
        Err(status)=>fail(status),
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    use crate::digest;
    fn request(wat:&str,input:Vec<u8>)->Request{
        let component=wat::parse_str(wat).expect("valid synthetic component fixture");
        Request::new([1;16],[2;16],digest(&component),component,input).unwrap()
    }
    fn replace_once(source:&str,from:&str,to:&str)->String{
        let normalized=source.replace("\r\n","\n");
        assert_eq!(normalized.matches(from).count(),1,"exact synthetic WAT mutation");
        normalized.replacen(from,to,1)
    }
    fn startup_loop(source:&str)->String{
        replace_once(source,"(core module $m","(core module $m (func $startup (loop $again (br $again))) (start $startup)")
    }
    fn expect_both_limits(req:&Request){
        let fuel=run(req,1000,Duration::from_secs(5));
        assert_eq!(fuel.identity,req.identity());
        assert_eq!(fuel.status,Status::FuelExhausted);
        assert!(fuel.output.is_empty());
        let epoch=run(req,u64::MAX,Duration::from_millis(50));
        assert_eq!(epoch.identity,req.identity());
        assert_eq!(epoch.status,Status::GuestTimeout);
        assert!(epoch.output.is_empty());
    }
    #[test]
    fn actual_core_start_loop_is_bounded_before_any_export_runs(){
        let wat=startup_loop(include_str!("../tests/fixtures/echo.wat"));
        assert_eq!(wat.matches("(start $startup)").count(),1);
        let req=request(&wat,b"fixed synthetic start input".to_vec());
        expect_both_limits(&req);
    }
    #[test]
    fn actual_canonical_realloc_loop_is_bounded_during_input_lowering(){
        let wat=replace_once(include_str!("../tests/fixtures/echo.wat"),"i32.const 16)",
            "(loop $again (br $again)) unreachable)");
        assert_eq!(wat.matches("(loop $again").count(),1);
        // Nonempty list input requires a canonical realloc; the malicious
        // fixed fixture never reaches its otherwise valid exported run.
        let req=request(&wat,b"fixed nonempty synthetic input".to_vec());
        expect_both_limits(&req);
    }
    #[test]
    fn actual_forbidden_import_precedes_unbounded_core_start(){
        let wat=startup_loop(include_str!("../tests/fixtures/forbidden-import.wat"));
        assert_eq!(wat.matches("(start $startup)").count(),1);
        let req=request(&wat,vec![]);
        let denied=run(&req,1,Duration::from_millis(1));
        assert_eq!(denied.identity,req.identity());
        assert_eq!(denied.status,Status::ImportDenied);
        assert!(denied.output.is_empty());
    }
    #[test]
    fn actual_canonical_result_pointer_outside_linear_memory_never_publishes_bytes(){
        let wat=replace_once(include_str!("../tests/fixtures/echo.wat"),"i32.const 0)","i32.const 131072)");
        // Echo's fixed two-page memory ends exactly at 131072. Returning
        // this address as the pair pointer must fail canonical result lifting.
        let req=request(&wat,b"fixed synthetic pointer input".to_vec());
        let trapped=run(&req,MAX_FUEL,EPOCH_TIMEOUT);
        assert_eq!(trapped.identity,req.identity());
        assert_eq!(trapped.status,Status::GuestTrap);
        assert!(trapped.output.is_empty());
    }
    #[test]
    fn actual_guest_fuel_and_epoch_have_independent_budgets(){
        let req=request(include_str!("../tests/fixtures/loop.wat"),vec![]);
        assert_eq!(run(&req,1000,Duration::from_secs(2)).status,Status::FuelExhausted);
        // A loop that cannot consume u64::MAX fuel in 20ms must be interrupted
        // by epoch, not mistaken for a normal completion.
        assert_eq!(run(&req,u64::MAX,Duration::from_millis(20)).status,Status::GuestTimeout);
    }
}
