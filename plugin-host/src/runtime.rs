//! Wasmtime Component execution. No WASI linker, no imports at all in the
//! first isolated transform ABI. All host data is a previously-authorized
//! exact copy, not a broker handle or host reference.
use crate::{Request,Response,Status,MAX_OUTPUT};
use std::{sync::{Arc,atomic::{AtomicBool,Ordering},mpsc},thread,time::Duration};
use wasmtime::{Config,Engine,Store,StoreContextMut,StoreLimits,StoreLimitsBuilder,Trap};
mod authorized_snapshot;
mod snapshot_transport;
pub(crate) mod user_mode_host;
use authorized_snapshot::{SnapshotGrant,SnapshotState,IMPORT_NAME};
use wasmtime::component::{Component,Linker};

const MAX_MEMORY:usize=16*1024*1024;
const MAX_FUEL:u64=10_000_000;
const MAX_STACK:usize=512*1024;
const EPOCH_TIMEOUT:Duration=Duration::from_millis(1000);
const ABI_VERSION:u32=1;
struct GuestState {limits:StoreLimits,snapshot:Option<SnapshotState>}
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
    run_mode(request,fuel,guest_timeout,None)
}
// Intentionally absent from the public worker codec/main. Only a separate
// authenticated native issuer could ever construct this non-Clone grant.
#[allow(dead_code)]
pub(crate) fn execute_component_with_snapshot(request:&Request,grant:SnapshotGrant)->Response{
    let identity=request.identity();
    match grant.consume(request,std::time::Instant::now()){
        Ok(snapshot)=>run_mode(request,MAX_FUEL,EPOCH_TIMEOUT,Some(snapshot)),
        Err(status)=>Response::failure(identity,status),
    }
}
fn run_mode(request:&Request,fuel:u64,guest_timeout:Duration,snapshot:Option<SnapshotState>)->Response{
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
    let imports=component_type.imports(&engine).map(|(name,_)|name).collect::<Vec<_>>();
    let authorized=snapshot.is_some();
    if if authorized{imports.as_slice()!=[IMPORT_NAME]}else{!imports.is_empty()}{return fail(Status::ImportDenied);}
    let exports=component_type.exports(&engine).map(|(name,_)|name).collect::<Vec<_>>();
    if exports.len()!=2||!exports.contains(&"abi-version")||!exports.contains(&"run"){
        return fail(Status::IncompatibleAbi);
    }
    let mut linker=Linker::<GuestState>::new(&engine);
    if authorized{
        let linked=linker.instance(IMPORT_NAME).and_then(|mut interface|
            interface.func_wrap("read",|mut store:StoreContextMut<'_,GuestState>,():()|->wasmtime::Result<(Vec<u8>,)>{
                let state=store.data_mut().snapshot.as_mut().ok_or(Trap::UnreachableCodeReached)?;
                state.read(std::time::Instant::now()).map(|bytes|(bytes,)).map_err(|_|Trap::UnreachableCodeReached.into())
            }));
        if linked.is_err(){return fail(Status::ImportDenied);}
    }
    let limits=StoreLimitsBuilder::new()
        // Memory limit is per linear memory; one memory makes the bound total
        // guest linear memory. Table and instance counts are also bounded.
        .memory_size(MAX_MEMORY).memories(1).tables(2).table_elements(4096)
        .instances(8).trap_on_grow_failure(true).build();
    let mut store=Store::new(&engine,GuestState{limits,snapshot});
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
        let (output,)=if authorized{
            // ABI2 has no guest input-lowering phase: args are an explicitly
            // empty request input, the immutable authorized snapshot is the
            // only host-supplied input. Core start and abi-version cannot read.
            if version!=2{return Err(Status::IncompatibleAbi);}
            let run=instance.get_typed_func::<(),(Vec<u8>,)>(&mut store,"run")
                .map_err(|_|Status::IncompatibleAbi)?;
            store.data_mut().snapshot.as_mut().ok_or(Status::ImportDenied)?
                .begin(std::time::Instant::now())?;
            run.call(&mut store,()).map_err(classify)?
        }else{
            if version!=ABI_VERSION{return Err(Status::IncompatibleAbi);}
            let run=instance.get_typed_func::<(Vec<u8>,),(Vec<u8>,)>(&mut store,"run")
                .map_err(|_|Status::IncompatibleAbi)?;
            run.call(&mut store,(request.input().to_vec(),)).map_err(classify)?
        };
        // Wasmtime 52.0.1 typed call performs canonical post-return itself.
        // The one bounded guest memory limits canonical list lift allocation;
        // a separate 64 KiB IPC/result cap rejects large valid guest output.
        if output.len()>MAX_OUTPUT{return Err(Status::ResponseTooLarge);}
        Ok(output)
    })();
    let _=done_tx.send(());
    if timer.join().is_err(){return fail(Status::GuestTrap);}
    if elapsed.load(Ordering::Acquire){return fail(Status::GuestTimeout);}
    if let Some(state)=store.data_mut().snapshot.as_mut(){
        // Even if a guest somehow masks a denied host call, violation or
        // missing read can never publish bytes. A real outer process lease
        // remains mandatory for compilation and hard host RSS/CPU limits.
        if let Some(status)=state.violation(){return fail(status);}
        if output.is_ok(){if let Err(status)=state.finish(std::time::Instant::now()){return fail(status);}}
    }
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
    fn snapshot_request(source:&str)->Request{request(source,vec![])}
    fn snapshot_grant(req:&Request,bytes:Vec<u8>)->SnapshotGrant{
        SnapshotGrant::fixture(req.identity(),digest(&bytes),bytes,std::time::Instant::now()+Duration::from_secs(10))
    }
    fn assert_snapshot_status(source:&str,expected:Status){
        let req=snapshot_request(source);
        let result=execute_component_with_snapshot(&req,snapshot_grant(&req,b"actual synthetic snapshot".to_vec()));
        assert_eq!(result.identity,req.identity());assert_eq!(result.status,expected);assert!(result.output.is_empty());
    }
    #[test]
    fn actual_private_abi2_read_and_abi1_default_import_denial(){
        let req=snapshot_request(include_str!("../tests/fixtures/authorized-snapshot.wat"));
        let bytes=b"fixed authorized immutable snapshot".to_vec();
        let denied=execute_component(&req);assert_eq!(denied.identity,req.identity());assert_eq!(denied.status,Status::ImportDenied);assert!(denied.output.is_empty());
        let granted=execute_component_with_snapshot(&req,snapshot_grant(&req,bytes.clone()));
        assert_eq!(granted.identity,req.identity());assert_eq!(granted.status,Status::Ok);assert_eq!(granted.output,bytes);
        let ordinary=request(include_str!("../tests/fixtures/echo.wat"),b"existing pure ABI1".to_vec());
        let old=execute_component(&ordinary);assert_eq!(old.status,Status::Ok);assert_eq!(old.output,b"existing pure ABI1");
    }
    #[test]
    fn actual_private_abi2_wrong_or_additional_import_and_wrong_version_fail_closed(){
        let src=include_str!("../tests/fixtures/authorized-snapshot.wat");
        assert_snapshot_status(&replace_once(src,IMPORT_NAME,"wasi:filesystem/types@0.2.0"),Status::ImportDenied);
        assert_snapshot_status(&replace_once(src,"(component","(component (type $forbidden (instance)) (import \"wasi:filesystem/types@0.2.0\" (instance (type $forbidden)))"),Status::ImportDenied);
        assert_snapshot_status(&replace_once(src,"(func (export \"abi\") (result i32) i32.const 2)","(func (export \"abi\") (result i32) i32.const 1)"),Status::IncompatibleAbi);
        assert_snapshot_status(include_str!("../tests/fixtures/echo.wat"),Status::ImportDenied);
    }
    #[test]
    fn actual_private_abi2_only_one_read_during_typed_run(){
        let src=include_str!("../tests/fixtures/authorized-snapshot.wat");
        assert_snapshot_status(&replace_once(src,"(func (export \"abi\") (result i32) i32.const 2)","(func (export \"abi\") (result i32) i32.const 0 call $read i32.const 2)"),Status::ImportDenied);
        assert_snapshot_status(&replace_once(src,"(func (export \"abi\") (result i32) i32.const 2)","(func $startup i32.const 0 call $read) (start $startup) (func (export \"abi\") (result i32) i32.const 2)"),Status::ImportDenied);
        assert_snapshot_status(&replace_once(src,"      call $read\n      i32.const 0","      call $read\n      i32.const 0\n      call $read\n      i32.const 0"),Status::ImportDenied);
        assert_snapshot_status(&replace_once(src,"      i32.const 0\n      call $read\n      i32.const 0","      i32.const 0"),Status::ImportDenied);
    }
    #[test]
    fn actual_private_abi2_keeps_independent_fuel_and_epoch_limits(){
        let source=replace_once(include_str!("../tests/fixtures/authorized-snapshot.wat"),
            "      call $read\n      i32.const 0","      call $read\n      (loop $again (br $again)) unreachable");
        let req=snapshot_request(&source);
        let fuel=snapshot_grant(&req,vec![1]).consume(&req,std::time::Instant::now()).unwrap();
        let result=run_mode(&req,1000,Duration::from_secs(2),Some(fuel));assert_eq!(result.status,Status::FuelExhausted);assert!(result.output.is_empty());
        let epoch=snapshot_grant(&req,vec![1]).consume(&req,std::time::Instant::now()).unwrap();
        let result=run_mode(&req,u64::MAX,Duration::from_millis(20),Some(epoch));assert_eq!(result.status,Status::GuestTimeout);assert!(result.output.is_empty());
    }
}
