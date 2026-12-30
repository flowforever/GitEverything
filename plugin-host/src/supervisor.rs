//! Separate OS process with bounded private stdio. This is not a complete OS
//! sandbox: a Wasmtime engine escape could still run with this worker's OS
//! identity. The app must not enable third-party packages until OS confinement
//! and signed/authenticated worker identity are independently verified.
use crate::{Request,Response,Status,read_response,write_request};
use crate::protocol::MAX_FRAME_RESPONSE;
use ring::digest::{Context,SHA256};
use std::{
    fs::{self,File},io::Read,path::{Path,PathBuf},
    process::{Child,Command,Stdio},
    sync::{atomic::{AtomicBool,AtomicU32,Ordering},mpsc},thread,time::{Duration,Instant},
};

const MAX_WORKER: u64=512*1024*1024;
const MAX_WALL:Duration=Duration::from_secs(10);
const PIPE_GRACE:Duration=Duration::from_millis(250);
pub struct WorkerIdentity {
    path:PathBuf,
    digest:[u8;32],
}
impl WorkerIdentity{
    // Core must supply its immutable installed executable path and reviewed
    // build digest; never use a package-provided binary or arbitrary path.
    // The foundation checks this exact path and bytes before spawning, but a
    // hostile same-user process replacing the binary between hash and exec is
    // outside this candidate's trust model. Native packaging must close it.
    pub fn trusted(path:PathBuf,digest:[u8;32])->Result<Self,Status>{
        let out=Self{path,digest};
        if !out.verify(){return Err(Status::WorkerFailed);}
        Ok(out)
    }
    fn verify(&self)->bool{
        let path=&self.path;
        if !path.is_absolute(){return false;}
        let Ok(canonical)=fs::canonicalize(path) else{return false};
        if canonical!=*path{return false;}
        let Ok(meta)=fs::symlink_metadata(path) else{return false};
        if !meta.is_file()||meta.file_type().is_symlink()||meta.len()>MAX_WORKER{return false;}
        file_digest(path).is_some_and(|d|d==self.digest)
    }
}
fn file_digest(path:&Path)->Option<[u8;32]>{
    let mut file=File::open(path).ok()?;
    let mut context=Context::new(&SHA256);
    let mut buffer=[0;65536];let mut total=0_u64;
    loop{
        let size=file.read(&mut buffer).ok()?;
        if size==0{break;}
        total=total.checked_add(size as u64)?;
        if total>MAX_WORKER{return None;}
        context.update(&buffer[..size]);
    }
    let mut digest=[0;32];digest.copy_from_slice(context.finish().as_ref());Some(digest)
}
fn terminate(child:&mut Child)->bool{
    let _=child.kill();
    child.wait().is_ok()
}
// A fresh worker per request. Cancellation is always checked before accepting
// a response, even if an OS exit races the cancellation signal. The expected
// identity binds the run, context generation, component and input bytes.
pub fn execute_worker(worker:&WorkerIdentity,request:Request,cancel:&AtomicBool,wall:Duration)->Response{
    execute_worker_with_spawn_signal(worker,request,cancel,wall,&AtomicU32::new(0))
}
// Monotonic diagnostic signal only, no arbitrary callback can block the
// supervisor. The actual OS child PID is written once after successful spawn.
pub fn execute_worker_with_spawn_signal(worker:&WorkerIdentity,request:Request,cancel:&AtomicBool,wall:Duration,spawned:&AtomicU32)->Response{
    let identity=request.identity();
    let fail=|status|Response::failure(identity,status);
    if cancel.load(Ordering::Acquire){return fail(Status::Cancelled);}
    if spawned.load(Ordering::Acquire)!=0||wall.is_zero()||wall>MAX_WALL{return fail(Status::InvalidRequest);}
    if !worker.verify(){return fail(Status::WorkerFailed);}
    if cancel.load(Ordering::Acquire){return fail(Status::Cancelled);}
    let start=Instant::now();
    let Some(parent)=worker.path.parent() else{return fail(Status::WorkerFailed)};
    let mut command=Command::new(&worker.path);
    command.arg("--worker-v1").current_dir(parent).env_clear()
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut child=match command.spawn(){Ok(child)=>child,Err(_)=>return fail(Status::WorkerFailed)};
    spawned.store(child.id(),Ordering::Release);
    let (Some(stdin),Some(stdout))=(child.stdin.take(),child.stdout.take())else{
        let _=terminate(&mut child);return fail(Status::WorkerFailed);
    };
    let (write_tx,write_rx)=mpsc::channel();
    let writer=thread::Builder::new().name("ge-plugin-worker-input".into()).spawn(move||{
        let result=write_request(stdin,&request);
        let _=write_tx.send(result.is_ok());
    });
    if writer.is_err(){let _=terminate(&mut child);return fail(Status::WorkerFailed);}
    let (read_tx,read_rx)=mpsc::channel();
    let reader=thread::Builder::new().name("ge-plugin-worker-output".into()).spawn(move||{
        let mut bytes=Vec::new();
        let result=stdout.take(MAX_FRAME_RESPONSE as u64+1).read_to_end(&mut bytes);
        let _=read_tx.send(if result.is_ok()&&bytes.len()<=MAX_FRAME_RESPONSE{Some(bytes)}else{None});
    });
    if reader.is_err(){let _=terminate(&mut child);return fail(Status::WorkerFailed);}
    let completed=loop{
        if cancel.load(Ordering::Acquire){
            return fail(if terminate(&mut child){Status::Cancelled}else{Status::WorkerFailed});
        }
        if start.elapsed()>=wall{
            return fail(if terminate(&mut child){Status::WorkerTimeout}else{Status::WorkerFailed});
        }
        match child.try_wait(){
            Ok(Some(status))=>break status.success(),
            Ok(None)=>thread::sleep(Duration::from_millis(5)),
            Err(_)=>{let _=terminate(&mut child);return fail(Status::WorkerFailed);}
        }
    };
    // The process has exited, so normal pipe threads complete. Keep the
    // grace itself bounded, never indefinitely await an inherited descriptor.
    if cancel.load(Ordering::Acquire){return fail(Status::Cancelled);}
    if !completed{return fail(Status::WorkerFailed);}
    let remaining=wall.saturating_sub(start.elapsed()).min(PIPE_GRACE);
    if remaining.is_zero(){return fail(Status::WorkerTimeout);}
    if !write_rx.recv_timeout(remaining).unwrap_or(false){return fail(Status::WorkerFailed);}
    let remaining=wall.saturating_sub(start.elapsed()).min(PIPE_GRACE);
    if remaining.is_zero(){return fail(Status::WorkerTimeout);}
    let bytes=match read_rx.recv_timeout(remaining){Ok(Some(bytes))=>bytes,_=>return fail(Status::InvalidResponse)};
    if cancel.load(Ordering::Acquire){return fail(Status::Cancelled);}
    if start.elapsed()>=wall{return fail(Status::WorkerTimeout);}
    let result=read_response(bytes.as_slice(),identity).unwrap_or_else(|_|fail(Status::InvalidResponse));
    if cancel.load(Ordering::Acquire){return fail(Status::Cancelled);}
    result
}
