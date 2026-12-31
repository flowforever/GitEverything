//! Private native overlapped named-pipe I/O. This does not authorize the
//! current connection-origin observer as a per-message sender. An actual
//! signed native no-transfer/owner issuer is still absent.
use super::*;
use std::{io::{self,Write},sync::{Mutex,MutexGuard,OnceLock}};
use windows_sys::Win32::{
    Foundation::{ERROR_IO_PENDING,ERROR_IO_INCOMPLETE,ERROR_OPERATION_ABORTED,ERROR_BROKEN_PIPE,
        ERROR_PIPE_NOT_CONNECTED,ERROR_MORE_DATA,ERROR_NO_DATA,WAIT_OBJECT_0},
    Storage::FileSystem::{ReadFile,WriteFile,FILE_FLAG_OVERLAPPED},
    System::{IO::{CancelIoEx,GetOverlappedResult,OVERLAPPED},Pipes::PIPE_WAIT,Threading::CreateEventW},
};
const MAX_NATIVE_WAIT:Duration=Duration::from_secs(120);
const MESSAGE:usize=4096;
fn remaining(deadline:Instant)->io::Result<u32>{
    let left=deadline.saturating_duration_since(Instant::now());
    if left.is_zero()||left>MAX_NATIVE_WAIT{return Err(io::ErrorKind::TimedOut.into())}
    Ok(left.as_millis().max(1) as u32)
}
fn denied()->io::Error{io::ErrorKind::PermissionDenied.into()}
struct KernelOperation{
    raw:*mut OVERLAPPED,event:OwnedHandle,buffer:*mut [u8;MESSAGE],
    // Independently captured byte address after transferring Box ownership.
    bytes:*mut u8,
    #[cfg(test)] drops:Option<std::sync::Arc<std::sync::atomic::AtomicUsize>>,
}
// SAFETY: the kernel may hold addresses of the stable heap OVERLAPPED and
// buffer; Box ownership is converted to raw once before dispatch, and only raw
// pointer values and the owned event move. No Rust reference to either
// allocation is created until verified completion. All users are serialized
// by the native reaper mutex. No buffer access/free while I/O is pending;
// the only subsequent consumer queries completion on the exact held handle.
unsafe impl Send for KernelOperation{}
impl KernelOperation{
    fn new(input:Option<&[u8]>)->io::Result<Self>{
        let event=handle(unsafe{CreateEventW(ptr::null(),1,0,ptr::null())}).map_err(|_|denied())?;
        let mut raw:Box<OVERLAPPED>=Box::new(unsafe{std::mem::zeroed()});raw.hEvent=event.as_raw_handle();
        let mut buffer=Box::new([0u8;MESSAGE]);
        if let Some(input)=input{
            if input.is_empty()||input.len()>MESSAGE{return Err(io::ErrorKind::InvalidInput.into())}
            buffer[..input.len()].copy_from_slice(input);
        }
        let buffer=Box::into_raw(buffer);
        let bytes=buffer.cast::<u8>();
        Ok(Self{raw:Box::into_raw(raw),event,buffer,bytes,
            #[cfg(test)] drops:None})
    }
    // Only called on a Completed operation after the kernel stop is proven.
    fn completed_bytes(&self,count:usize)->&[u8]{
        assert!(count<=MESSAGE);
        // SAFETY: ownership remains here and the kernel has completed.
        unsafe{std::slice::from_raw_parts(self.bytes,count)}
    }
}
impl Drop for KernelOperation{
    fn drop(&mut self){
        // SAFETY: lease/reaper owns this operation and drops it only before
        // dispatch or after verified completion. Each raw allocation came
        // from exactly one Box::into_raw, and is reconstructed exactly once.
        unsafe{
            drop(Box::from_raw(self.raw));
            let mut buffer=Box::from_raw(self.buffer);
            zeroize::Zeroize::zeroize(&mut *buffer);
            drop(buffer);
        }
        #[cfg(test)] if let Some(drops)=&self.drops{drops.fetch_add(1,std::sync::atomic::Ordering::SeqCst);}
    }
}
enum Completion{Complete(u32),Rejected,Pending}
fn completion(pipe:&OwnedHandle,op:&KernelOperation)->Completion{
    let mut bytes=0;
    let ok=unsafe{GetOverlappedResult(pipe.as_raw_handle(),op.raw,&mut bytes,0)};
    if ok!=0{return Completion::Complete(bytes)}
    match unsafe{GetLastError()}{
        ERROR_OPERATION_ABORTED|ERROR_BROKEN_PIPE|ERROR_PIPE_NOT_CONNECTED|ERROR_MORE_DATA|ERROR_NO_DATA=>Completion::Rejected,
        ERROR_IO_INCOMPLETE|ERROR_IO_PENDING=>Completion::Pending,
        // Unknown API failure is not proof kernel stopped using our buffers.
        _=>Completion::Pending
    }
}
struct RetiredKernelIo{pipe:OwnedHandle,operation:KernelOperation}
fn reaper()->&'static Mutex<Option<RetiredKernelIo>>{
    static REAPER:OnceLock<Mutex<Option<RetiredKernelIo>>>=OnceLock::new();
    REAPER.get_or_init(||Mutex::new(None))
}
fn reap(guard:&mut Option<RetiredKernelIo>)->bool{
    if let Some(retired)=guard.as_ref(){
        if matches!(completion(&retired.pipe,&retired.operation),Completion::Pending){return false}
        // Verified completion, including cancellation completion. Only now
        // may the exact kernel buffer, event and pipe handles be released.
        guard.take();
    }
    true
}
/// One global bounded native pending slot. Try-lock avoids waiting behind
/// a hung/uncertain peer. Holding this *private* operation mutex never
/// holds host/registry/UI locks. Cancellation request alone is not a
/// completion; Drop moves still-pending kernel-owned objects into the
/// exact retained reaper rather than dropping, leaking or reusing them.
struct KernelLease{
    guard:MutexGuard<'static,Option<RetiredKernelIo>>,pipe:Option<OwnedHandle>,
    operation:Option<KernelOperation>,pending:bool,cancel_requested:bool,
}
impl KernelLease{
    fn acquire(pipe:OwnedHandle,input:Option<&[u8]>)->io::Result<Self>{
        let mut guard=match reaper().try_lock(){
            Ok(guard)=>guard,
            Err(std::sync::TryLockError::Poisoned(guard))=>guard.into_inner(),
            Err(std::sync::TryLockError::WouldBlock)=>return Err(io::ErrorKind::WouldBlock.into()),
        };
        if !reap(&mut guard){return Err(io::ErrorKind::WouldBlock.into())}
        Ok(Self{guard,pipe:Some(pipe),operation:Some(KernelOperation::new(input)?),pending:false,cancel_requested:false})
    }
    fn cancel(&mut self){
        if !self.pending{return}
        let pipe=self.pipe.as_ref().expect("owned pending pipe");
        let op=self.operation.as_ref().expect("owned pending kernel buffer");
        // SAFETY: exact owned handle and stable OVERLAPPED; cancellation
        // may complete asynchronously and is never treated as confirmation.
        if !self.cancel_requested{
            self.cancel_requested=true;
            unsafe{CancelIoEx(pipe.as_raw_handle(),op.raw);}
        }
        if !matches!(completion(pipe,op),Completion::Pending){self.pending=false;}
    }
    fn retain_pending(&mut self){
        debug_assert!(self.pending&&self.guard.is_none());
        let retired=RetiredKernelIo{pipe:self.pipe.take().expect("pending owned pipe"),operation:self.operation.take().expect("pending owned buffer")};
        *self.guard=Some(retired);
        self.pending=false; // now owned by the serialized reaper, not this lease
    }
    fn finish(&mut self)->io::Result<(OwnedHandle,KernelOperation)>{
        if self.pending{return Err(io::ErrorKind::WouldBlock.into())}
        Ok((self.pipe.take().ok_or_else(denied)?,self.operation.take().ok_or_else(denied)?))
    }
    fn perform(mut self,kind:Operation,deadline:Instant)->io::Result<Completed>{
        remaining(deadline)?;
        self.pending=true; // before syscall, Drop is now the quarantine guard
        let pipe=self.pipe.as_ref().expect("owned pipe");let op=self.operation.as_ref().expect("owned kernel buffer");
        let raw=op.raw;
        // SAFETY: exact held local overlapped pipe; event, OVERLAPPED and
        // buffer addresses remain stable and are retained through completion.
        let result=unsafe{match kind{
            Operation::Connect=>ConnectNamedPipe(pipe.as_raw_handle(),raw),
            Operation::Read=>ReadFile(pipe.as_raw_handle(),op.bytes,MESSAGE as u32,ptr::null_mut(),raw),
            Operation::Write(len)=>WriteFile(pipe.as_raw_handle(),op.bytes.cast_const(),len as u32,ptr::null_mut(),raw),
        }};
        if result==0{
            let error=unsafe{GetLastError()};
            if matches!(kind,Operation::Connect)&&error==ERROR_PIPE_CONNECTED{
                self.pending=false;remaining(deadline)?;
                let(pipe,operation)=self.finish()?;return Ok(Completed{pipe,operation,count:0})
            }
            if error!=ERROR_IO_PENDING{
                // Win32 immediate failure, no outstanding operation.
                self.pending=false;return Err(io::Error::from_raw_os_error(error as i32))
            }
        }
        loop{
            let state=completion(self.pipe.as_ref().expect("owned pipe"),self.operation.as_ref().expect("owned buffer"));
            match state{
                Completion::Complete(bytes)=>{
                    self.pending=false;remaining(deadline)?;
                    let(pipe,operation)=self.finish()?;return Ok(Completed{pipe,operation,count:bytes as usize});
                },
                Completion::Rejected=>{self.pending=false;return Err(io::ErrorKind::BrokenPipe.into())},
                Completion::Pending=>{},
            }
            let timeout=match remaining(deadline){Ok(ms)=>ms,Err(e)=>{self.cancel();return Err(e)}};
            let state=unsafe{WaitForSingleObject(self.operation.as_ref().expect("owned event").event.as_raw_handle(),timeout)};
            if state==WAIT_TIMEOUT{self.cancel();return Err(io::ErrorKind::TimedOut.into())}
            if state!=WAIT_OBJECT_0{self.cancel();return Err(denied())}
            // Event notification cannot independently prove completion.
            // On a spuriously signalled event, bound polling to the same
            // absolute deadline without spinning.
            if matches!(completion(self.pipe.as_ref().expect("owned pipe"),self.operation.as_ref().expect("owned buffer")),Completion::Pending){
                std::thread::sleep(Duration::from_millis(1));
            }
        }
    }
}
impl Drop for KernelLease{
    fn drop(&mut self){
        if self.pending{
            self.cancel();
            if self.pending{
                // The guard was acquired only with an empty reaper; no
                // other caller can put a retained operation there. Both
                // options remain Some until verified completion/finish.
                self.retain_pending();
            }
        }
    }
}
#[derive(Clone,Copy)]
enum Operation{Connect,Read,Write(usize)}
struct Completed{pipe:OwnedHandle,operation:KernelOperation,count:usize}
/// Actual local-only overlapped pipe factory. Production remains closed
/// through EndpointAuthority; never reuse a PIPE_NOWAIT observation.
struct OverlappedEndpoint{pipe:Option<OwnedHandle>,name:String,host:Principal}
impl OverlappedEndpoint{
    fn create(_authority:EndpointAuthority)->Result<Self>{
        let host=principal(unsafe{GetCurrentProcess()})?;
        let prefix=if cfg!(test){"GitEverythingSyntheticPeer-"}else{"GitEverythingNativePeer-"};
        let name=format!(r"\\.\pipe\{prefix}{}",Uuid::new_v4());
        let name_w=wide(&name)?;let sd=private_sd(&host)?;
        let attrs=SECURITY_ATTRIBUTES{nLength:size_of::<SECURITY_ATTRIBUTES>() as u32,lpSecurityDescriptor:sd.0,bInheritHandle:0};
        let pipe=handle(unsafe{CreateNamedPipeW(name_w.as_ptr(),PIPE_ACCESS_DUPLEX|FILE_FLAG_FIRST_PIPE_INSTANCE|FILE_FLAG_OVERLAPPED,
            PIPE_TYPE_MESSAGE|PIPE_READMODE_MESSAGE|PIPE_WAIT|PIPE_REJECT_REMOTE_CLIENTS,1,MESSAGE as u32,MESSAGE as u32,1000,&attrs)})?;
        verify_acl(pipe.as_raw_handle(),&host)?;Ok(Self{pipe:Some(pipe),name,host})
    }
    fn connect(mut self,process:ExpectedProcess,image:ExpectedImage,deadline:Instant)->io::Result<OverlappedPeer>{
        process.verify_live().map_err(|_|denied())?;
        let pipe=self.pipe.take().ok_or_else(denied)?;verify_acl(pipe.as_raw_handle(),&self.host).map_err(|_|denied())?;
        let completed=KernelLease::acquire(pipe,None)?.perform(Operation::Connect,deadline)?;
        self.pipe=Some(completed.pipe);
        let mut peer=OverlappedPeer{endpoint:self,process,image};
        peer.recheck().map_err(|_|denied())?;remaining(deadline)?;Ok(peer)
    }
}
struct OverlappedPeer{endpoint:OverlappedEndpoint,process:ExpectedProcess,image:ExpectedImage}
impl OverlappedPeer{
    fn recheck(&mut self)->Result<()>{
        self.process.verify_live()?;
        let pipe=self.endpoint.pipe.as_ref().ok_or(Error::Closed)?.as_raw_handle();
        verify_acl(pipe,&self.endpoint.host)?;
        let mut pid=0;let mut session=0;
        if unsafe{GetNamedPipeClientProcessId(pipe,&mut pid)}==0||pid!=self.process.pid||
            unsafe{GetNamedPipeClientSessionId(pipe,&mut session)}==0||session!=self.process.principal.session||
            self.process.principal!=self.endpoint.host{return Err(Error::IdentityChanged)}
        let path=image_path(self.process.handle.as_raw_handle())?;self.image.verify_reported_path(&path)?;
        self.process.verify_live()?;let mut fresh=0;
        if unsafe{GetNamedPipeClientProcessId(pipe,&mut fresh)}==0||fresh!=pid{return Err(Error::IdentityChanged)}
        Ok(())
    }
}
/// Separate native policy must establish that the actual authenticated
/// companion cannot transfer the connected handle. Named pipe connection
/// origin alone does not establish per-message sender equivalence.
struct WindowsNoTransferAuthority{_missing_signed_native_owner_issuer:std::convert::Infallible}
pub(in crate::extensions::broker) struct NativeWindowsPeerIo{
    peer:OverlappedPeer,deadline:Instant,buffer:zeroize::Zeroizing<Vec<u8>>,cursor:usize,closed:bool,
}
impl NativeWindowsPeerIo{
    fn from_peer(peer:OverlappedPeer,deadline:Instant,_authority:WindowsNoTransferAuthority)->io::Result<Self>{
        let mut result=Self{peer,deadline,buffer:zeroize::Zeroizing::new(Vec::new()),cursor:0,closed:false};
        result.verify_current()?;Ok(result)
    }
    pub(in crate::extensions::broker) fn absolute_deadline(&self)->Instant{self.deadline}
    fn close(&mut self){
        self.closed=true;zeroize::Zeroize::zeroize(&mut *self.buffer);self.buffer.clear();self.cursor=0;self.peer.endpoint.pipe.take();
    }
    pub(in crate::extensions::broker) fn verify_current(&mut self)->io::Result<()>{
        if self.closed{return Err(io::ErrorKind::BrokenPipe.into())}
        let result=(||{remaining(self.deadline)?;self.peer.recheck().map_err(|_|denied())?;remaining(self.deadline)?;Ok(())})();
        if result.is_err(){self.close()}result
    }
    fn operate(&mut self,kind:Operation,input:Option<&[u8]>)->io::Result<(KernelOperation,usize)>{
        self.verify_current()?;
        let pipe=self.peer.endpoint.pipe.take().ok_or_else(denied)?;
        let completed=KernelLease::acquire(pipe,input)?.perform(kind,self.deadline)?;
        self.peer.endpoint.pipe=Some(completed.pipe);
        self.verify_current()?;Ok((completed.operation,completed.count))
    }
    fn read_one(&mut self,output:&mut[u8])->io::Result<usize>{
        self.verify_current()?;
        if self.cursor==self.buffer.len(){
            let(op,count)=self.operate(Operation::Read,None)?;
            if count==0||count>MESSAGE{return Err(io::ErrorKind::InvalidData.into())}
            self.buffer.extend_from_slice(op.completed_bytes(count));self.cursor=0;
        }
        self.verify_current()?;let count=output.len().min(self.buffer.len()-self.cursor);
        let end=self.cursor+count;output[..count].copy_from_slice(&self.buffer[self.cursor..end]);
        zeroize::Zeroize::zeroize(&mut self.buffer[self.cursor..end]);self.cursor=end;
        if self.cursor==self.buffer.len(){self.buffer.clear();self.cursor=0}Ok(count)
    }
}
impl Drop for NativeWindowsPeerIo{fn drop(&mut self){self.close();}}
impl Read for NativeWindowsPeerIo{
    fn read(&mut self,output:&mut[u8])->io::Result<usize>{
        if output.is_empty(){return Ok(0)}
        let result=self.read_one(output);if result.is_err(){self.close()}result
    }
}
impl Write for NativeWindowsPeerIo{
    fn write(&mut self,input:&[u8])->io::Result<usize>{
        if input.is_empty(){return Ok(0)}
        let bound=input.len().min(MESSAGE);
        let result=(||{let(_,count)=self.operate(Operation::Write(bound),Some(&input[..bound]))?;
            if count!=bound{return Err(io::ErrorKind::WriteZero.into())}Ok(count)})();
        if result.is_err(){self.close()}result
    }
    // FlushFileBuffers can wait indefinitely for a peer to consume data.
    // Each overlapped WriteFile completion already proves its operation.
    fn flush(&mut self)->io::Result<()>{self.verify_current()}
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test]
    fn native_windows_overlapped_deadline_bounds_and_busy_slot_refuse(){
        assert!(remaining(Instant::now()+Duration::from_secs(1)).is_ok());
        assert!(remaining(Instant::now()).is_err());
        assert!(remaining(Instant::now()+Duration::from_secs(121)).is_err());
        let local:Mutex<Option<RetiredKernelIo>>=Mutex::new(None);let mut lock=local.lock().unwrap();assert!(reap(&mut lock));
        assert!(matches!(local.try_lock(),Err(std::sync::TryLockError::WouldBlock)));
    }
    #[test]
    fn native_windows_overlapped_actual_fixed_peer_cancel_and_reap(){
        use std::process::{Command,Stdio};
        struct Child(std::process::Child);impl Drop for Child{fn drop(&mut self){let _=self.0.kill();let _=self.0.wait();}}
        fn fixed_peer(root:&Path)->(OverlappedPeer,Child){
        let endpoint=OverlappedEndpoint::create(EndpointAuthority{}).unwrap();
        let exe=std::fs::canonicalize(std::env::current_exe().unwrap()).unwrap();
        let mut file=open_exact(&exe).unwrap();let st=stamp(&file).unwrap();let sha=file_hash(&mut file,st).unwrap();drop(file);
        let image=ExpectedImage::capture(&exe,sha).unwrap();
        let mut command=Command::new(&exe);
        command.args(["--exact","extensions::broker::windows_companion_identity::tests::windows_companion_fixed_fixture_child","--nocapture","--test-threads=1"])
            .current_dir(root).env_clear().env("GE_TEST_WINDOWS_COMPANION_ORIGIN",&endpoint.name)
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        for var in ["SYSTEMROOT","WINDIR"]{if let Some(v)=std::env::var_os(var).filter(|v|Path::new(v).is_absolute()){command.env(var,v);}}
        let child=Child(command.spawn().unwrap());let process=ExpectedProcess::capture(child.0.id(),&endpoint.host).unwrap();
        let peer=endpoint.connect(process,image,Instant::now()+WALL).unwrap();
        (peer,child)
        }
        let root=tempfile::tempdir().unwrap();
        let(mut peer,mut child)=fixed_peer(root.path());
        peer.recheck().unwrap();let pipe=peer.endpoint.pipe.take().unwrap();
        let result=KernelLease::acquire(pipe,None).unwrap().perform(Operation::Read,Instant::now()+Duration::from_millis(200));
        assert!(matches!(result,Err(ref e)if e.kind()==io::ErrorKind::TimedOut));
        child.0.kill().unwrap();child.0.wait().unwrap();
        let end=Instant::now()+Duration::from_secs(5);
        loop{
            let mut guard=reaper().lock().unwrap();if reap(&mut guard){break}
            drop(guard);assert!(Instant::now()<end,"actual overlapped completion not reaped");std::thread::sleep(Duration::from_millis(10));
        }
        // Deterministic retention probe: independently issue one actual read
        // on a second fixed, silent peer. Transfer the pending allocation into
        // the bounded slot before cancel, prove no drop or free, then request
        // cancel and wait for the actual terminal kernel result.
        use std::sync::{Arc,atomic::{AtomicUsize,Ordering}};
        let(mut peer,mut child)=fixed_peer(root.path());
        let drops=Arc::new(AtomicUsize::new(0));
        let mut lease=KernelLease::acquire(peer.endpoint.pipe.take().unwrap(),None).unwrap();
        lease.operation.as_mut().unwrap().drops=Some(drops.clone());
        let(pipe,raw,bytes)={
            let op=lease.operation.as_ref().unwrap();
            (lease.pipe.as_ref().unwrap().as_raw_handle(),op.raw,op.bytes)
        };
        lease.pending=true;
        let begin=unsafe{ReadFile(pipe,bytes,MESSAGE as u32,ptr::null_mut(),raw)};
        // No panic/free on an unexpectedly immediate result: retain ownership
        // in the normal Drop path until the exact actual status is known.
        assert_eq!(begin,0);
        assert_eq!(unsafe{GetLastError()},ERROR_IO_PENDING);
        lease.retain_pending();drop(lease);
        {
            let mut guard=reaper().lock().unwrap();
            assert!(!reap(&mut guard),"silent actual peer read unexpectedly completed");
            let retired=guard.as_ref().unwrap();
            assert_eq!(retired.operation.raw,raw);assert_eq!(retired.operation.bytes,bytes);
            assert_eq!(drops.load(Ordering::SeqCst),0);
            assert!(reaper().try_lock().is_err());
            unsafe{CancelIoEx(retired.pipe.as_raw_handle(),retired.operation.raw);}
        }
        child.0.kill().unwrap();child.0.wait().unwrap();
        let end=Instant::now()+Duration::from_secs(5);
        loop{
            let mut guard=reaper().lock().unwrap();
            if reap(&mut guard){break}
            assert_eq!(drops.load(Ordering::SeqCst),0);
            drop(guard);assert!(Instant::now()<end,"retained operation not completed");
            std::thread::sleep(Duration::from_millis(10));
        }
        assert_eq!(drops.load(Ordering::SeqCst),1);
    }
}
