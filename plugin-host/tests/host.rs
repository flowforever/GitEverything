use ge_plugin_host::{digest,execute_component,execute_worker,execute_worker_with_spawn_signal,read_request,read_response,
    write_request,write_response,Request,Response,Status,WorkerIdentity,MAX_COMPONENT,MAX_INPUT,MAX_OUTPUT};
use std::{fs,path::PathBuf,sync::atomic::{AtomicBool,AtomicU32,Ordering},thread,time::{Duration,Instant}};

const ECHO:&str=include_str!("fixtures/echo.wat");
const LOOP:&str=include_str!("fixtures/loop.wat");
const FORBIDDEN:&str=include_str!("fixtures/forbidden-import.wat");
fn request(source:&str,input:Vec<u8>)->Request{
    let component=wat::parse_str(source).expect("valid synthetic WAT component");
    Request::new([1;16],[2;16],digest(&component),component,input).unwrap()
}
fn worker()->WorkerIdentity{
    let executable=fs::canonicalize(PathBuf::from(env!("CARGO_BIN_EXE_ge-plugin-host"))).unwrap();
    let bytes=fs::read(&executable).unwrap();
    WorkerIdentity::trusted(executable,digest(&bytes)).unwrap()
}
#[test]
fn real_component_echo_executes_exact_input_and_abi(){
    let input=b"immutable synthetic snapshot".to_vec();
    let req=request(ECHO,input.clone());
    let response=execute_component(&req);
    assert_eq!(response.identity,req.identity());
    assert_eq!(response.status,Status::Ok);
    assert_eq!(response.output,input);
    let wrong=ECHO.replace("(result i32) i32.const 1)","(result i32) i32.const 2)");
    assert_eq!(execute_component(&request(&wrong,vec![])).status,Status::IncompatibleAbi);
}
#[test]
fn all_wasi_and_arbitrary_broker_imports_are_denied(){
    for name in ["wasi:filesystem/types@0.2.0","wasi:sockets/tcp@0.2.0",
        "wasi:http/outgoing-handler@0.2.0","wasi:cli/environment@0.2.0",
        "giteverything:plugin/forged-host@1.0.0"]{
        let wat=FORBIDDEN.replace("wasi:filesystem/types@0.2.0",name);
        let response=execute_component(&request(&wat,vec![]));
        assert_eq!(response.status,Status::ImportDenied,"{}",name);
        assert!(response.output.is_empty());
    }
}
// Git's Windows checkout may use CRLF for WAT. Test mutations must never
// silently run the original valid guest because a multiline match failed.
fn replace_fixture_once(source:&str,from:&str,to:&str)->String{
    let normalized=source.replace("\r\n","\n");
    assert_eq!(normalized.matches(from).count(),1,"expected exactly one synthetic WAT mutation: {from}");
    normalized.replacen(from,to,1)
}
fn growing_fixture(source:&str)->String{
    let expanded=replace_fixture_once(source,"2 2)","2)");
    let growing=replace_fixture_once(&expanded,"i32.const 0\n      local.get $ptr",
        "i32.const 300\n      memory.grow\n      drop\n      i32.const 0\n      local.get $ptr");
    assert_eq!(growing.matches("memory.grow").count(),1);
    growing
}
#[test]
fn real_guest_memory_limit_and_oversized_response_fail_closed(){
    let too_much_memory=replace_fixture_once(ECHO,"2 2)","257 257)");
    let response=execute_component(&request(&too_much_memory,vec![]));
    assert_eq!(response.status,Status::GuestTrap);
    let lf=ECHO.replace("\r\n","\n");
    let crlf=lf.replace("\n","\r\n");
    let growing=growing_fixture(ECHO);
    assert_eq!(growing,growing_fixture(&lf));
    assert_eq!(growing,growing_fixture(&crlf));
    assert_eq!(execute_component(&request(&growing,vec![])).status,Status::GuestTrap);
    let oversize=replace_fixture_once(ECHO,"local.get $len","i32.const 65537");
    let response=execute_component(&request(&oversize,vec![]));
    assert_eq!(response.status,Status::ResponseTooLarge);
    assert!(response.output.is_empty());
}
#[test]
fn protocol_bounds_digest_and_late_identity(){
    let bytes=wat::parse_str(ECHO).unwrap();
    assert_eq!(Request::new([1;16],[2;16],[0;32],bytes.clone(),vec![]).unwrap_err(),Status::InvalidRequest);
    assert_eq!(Request::new([1;16],[2;16],digest(&bytes),bytes.clone(),vec![0;MAX_INPUT+1]).unwrap_err(),Status::InvalidRequest);
    assert_eq!(Request::new([0;16],[2;16],digest(&bytes),bytes.clone(),vec![]).unwrap_err(),Status::InvalidRequest);
    let mut huge=bytes.clone();huge.resize(MAX_COMPONENT+1,0);
    assert_eq!(Request::new([1;16],[2;16],digest(&huge),huge,vec![]).unwrap_err(),Status::InvalidRequest);
    let invalid=wat::parse_str("(module)").unwrap();
    assert_eq!(Request::new([1;16],[2;16],digest(&invalid),invalid,vec![]).unwrap_err(),Status::InvalidRequest);
    let req=request(ECHO,b"snapshot".to_vec());
    let mut frame=vec![];write_request(&mut frame,&req).unwrap();
    assert_eq!(read_request(frame.as_slice()).unwrap().identity(),req.identity());
    let mut changed=frame.clone();let last=changed.len()-1;changed[last]^=1;
    assert!(read_request(changed.as_slice()).is_err());
    let mut oversized=frame.clone();oversized[104..108].copy_from_slice(&u32::MAX.to_be_bytes());
    assert!(read_request(oversized.as_slice()).is_err());
    frame.push(0);assert!(read_request(frame.as_slice()).is_err());
    let output=execute_component(&req);
    let mut response=vec![];write_response(&mut response,&output).unwrap();
    assert_eq!(read_response(response.as_slice(),req.identity()).unwrap(),output);
    let mut stale=req.identity();stale.generation=[3;16];
    assert!(read_response(response.as_slice(),stale).is_err());
    response.push(0);assert!(read_response(response.as_slice(),req.identity()).is_err());
    let too_big=Response{identity:req.identity(),status:Status::Ok,output:vec![0;MAX_OUTPUT+1]};
    assert!(write_response(vec![],&too_big).is_err());
}
#[test]
fn separate_process_success_and_identity_bound_worker(){
    let worker=worker();
    let req=request(ECHO,b"actual child echo".to_vec());
    let id=req.identity();
    let response=execute_worker(&worker,req,&AtomicBool::new(false),Duration::from_secs(10));
    assert_eq!(response.status,Status::Ok);
    assert_eq!(response.identity,id);
    assert_eq!(response.output,b"actual child echo");
    let executable=fs::canonicalize(PathBuf::from(env!("CARGO_BIN_EXE_ge-plugin-host"))).unwrap();
    assert!(WorkerIdentity::trusted(executable,[0;32]).is_err());
}
#[test]
fn cancelled_and_timed_out_workers_never_accept_late_result(){
    let worker=worker();
    let pre=execute_worker(&worker,request(ECHO,vec![]),&AtomicBool::new(true),Duration::from_secs(10));
    assert_eq!(pre.status,Status::Cancelled);assert!(pre.output.is_empty());
    let cancel=AtomicBool::new(false);
    let spawned=AtomicU32::new(0);
    let result=thread::scope(|scope|{
        scope.spawn(||{
            let limit=Instant::now()+Duration::from_secs(5);
            while spawned.load(Ordering::Acquire)==0&&Instant::now()<limit {
                thread::sleep(Duration::from_millis(1));
            }
            assert_ne!(spawned.load(Ordering::Acquire),0,"actual child not launched");
            cancel.store(true,Ordering::Release);
        });
        execute_worker_with_spawn_signal(&worker,request(LOOP,vec![]),&cancel,Duration::from_secs(10),&spawned)
    });
    assert_eq!(result.status,Status::Cancelled);assert!(result.output.is_empty());
    let start=Instant::now();
    let timeout_spawned=AtomicU32::new(0);
    let timed=execute_worker_with_spawn_signal(&worker,request(LOOP,vec![]),&AtomicBool::new(false),Duration::from_millis(1),&timeout_spawned);
    assert_ne!(timeout_spawned.load(Ordering::Acquire),0,"actual timed-out child not launched");
    assert_eq!(timed.status,Status::WorkerTimeout);assert!(timed.output.is_empty());
    assert!(start.elapsed()<Duration::from_secs(3),"bounded worker did not return");
    // Separate follow-on process remains usable, not a reused poisoned store.
    assert_eq!(execute_worker(&worker,request(ECHO,vec![]),&AtomicBool::new(false),Duration::from_secs(10)).status,Status::Ok);
}

#[test]
fn deterministic_ipc_negative_mutation_corpus(){
    let request=request(ECHO,b"snapshot".to_vec());
    let mut frame=Vec::new();write_request(&mut frame,&request).unwrap();
    // Every truncation and every bit flip in magic, pinned digests, length
    // or payload is invalid. Run/generation are caller-held opaque IDs and
    // checked in the response against the exact original identity.
    for end in 0..frame.len(){assert!(read_request(&frame[..end]).is_err());}
    for i in (0..8).chain(40..frame.len()){
        for bit in 0..8{
            let mut corrupt=frame.clone();corrupt[i]^=1<<bit;
            assert!(read_request(corrupt.as_slice()).is_err(),"mutated byte {i} bit {bit}");
        }
    }
    let mut response=Vec::new();write_response(&mut response,&execute_component(&request)).unwrap();
    for end in 0..response.len(){assert!(read_response(&response[..end],request.identity()).is_err());}
}
