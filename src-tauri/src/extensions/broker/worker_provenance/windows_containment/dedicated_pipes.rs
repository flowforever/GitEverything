//! Read-only Windows stdio endpoint qualification and bounded affine exchange
//! bookkeeping. No pipe creation, name lookup, ACL change, process launch,
//! ResumeThread, or live overlapped I/O backend in production.
//!
//! Win32 GetNamedPipeInfo reports endpoint side/type/buffers/instance limit,
//! NOT access rights, connected peer authenticity or whether two handles are
//! the ends of the same connection. A future trusted installed provisioner
//! must prove those facts, an exclusive local connection, exact direction and
//! the parent overlapped handles, then retain every pending OVERLAPPED/buffer
//! until its exact completion (including after CancelIoEx). Neither a raw
//! handle nor these read-only observations constructs such an authority.
use super::*;
use std::{sync::Arc,time::Instant};
#[cfg(test)] use std::time::Duration;
use crate::extensions::worker_readiness::MAX_OUTPUT_BYTES;
#[cfg(test)] use crate::extensions::worker_readiness::{MAX_COMPONENT_BYTES,MAX_CONTEXT_BYTES,MAX_WALL_MILLIS};
use windows_sys::Win32::{
    Foundation::CompareObjectHandles,
    Storage::FileSystem::{GetFileType,FILE_TYPE_PIPE},
    System::Pipes::GetNamedPipeInfo,
};

// Exact existing standalone Worker request/response envelope, same bounds as
// Linux supervisor transport. Stderr is not a second protocol or output path.
#[cfg(test)] const MAX_REQUEST:usize=8+16+16+32+32+4+4+MAX_COMPONENT_BYTES+MAX_CONTEXT_BYTES;
const MAX_RESPONSE:usize=8+16+16+32+32+1+4+MAX_OUTPUT_BYTES;
const MAX_IO_STEP:usize=16*1024;
const PIPE_SERVER_END:u32=1; // winbase.h, byte type=0
const MAX_PIPE_BUFFER:u32=64*1024;

enum MissingDedicatedPipeAuthority{}
/// Six unique owned handles, ordered stdin/stdout/stderr. Only child copies
/// are inheritable; all long-lived parent endpoints are non-inheritable.
/// A private installed issuer must supply exact matching connection/direction
/// and overlapped I/O proof before this uninhabited authority changes.
#[must_use="keep every exact pipe end owned until explicit terminal settlement"]
pub(super) struct DedicatedPipeSet {
    parent:[OwnedHandle;3],child:[OwnedHandle;3],
    _issuer:MissingDedicatedPipeAuthority,
}
#[derive(Clone,Copy,PartialEq,Eq,Debug)]
struct Shape{server:bool,in_buffer:u32,out_buffer:u32}
fn shape(handle:HANDLE,child:bool)->Result<Shape>{
    if handle.is_null()||unsafe{GetFileType(handle)}!=FILE_TYPE_PIPE||inheritable(handle)?!=child{return Err(Error::Identity);}
    let(mut flags,mut out_buffer,mut in_buffer,mut instances)=(0,0,0,0);
    if unsafe{GetNamedPipeInfo(handle,&mut flags,&mut out_buffer,&mut in_buffer,&mut instances)}==0{return Err(Error::Kernel);}
    // No message type, extra flags, unlimited instances or unbounded buffer.
    if flags&!PIPE_SERVER_END!=0||instances!=1||in_buffer>MAX_PIPE_BUFFER||out_buffer>MAX_PIPE_BUFFER{return Err(Error::Identity);}
    Ok(Shape{server:flags==PIPE_SERVER_END,in_buffer,out_buffer})
}
fn qualify_handles(parent:[HANDLE;3],child:[HANDLE;3])->Result<()>{
    let handles=[parent[0],parent[1],parent[2],child[0],child[1],child[2]];
    let shapes=[shape(parent[0],false)?,shape(parent[1],false)?,shape(parent[2],false)?,
        shape(child[0],true)?,shape(child[1],true)?,shape(child[2],true)?];
    for (i,h) in handles.iter().enumerate(){
        if handles[..i].iter().any(|other|h==other||unsafe{CompareObjectHandles(*h,*other)}!=0){return Err(Error::Identity);}
    }
    for i in 0..3{
        if shapes[i].server==shapes[i+3].server||shapes[i].in_buffer!=shapes[i+3].in_buffer||shapes[i].out_buffer!=shapes[i+3].out_buffer{return Err(Error::Identity);}
    }
    Ok(())
}
impl DedicatedPipeSet{
    pub(super) fn child_handles(&self)->Result<[HANDLE;3]>{
        let parent=self.parent.each_ref().map(AsRawHandle::as_raw_handle);
        let child=self.child.each_ref().map(AsRawHandle::as_raw_handle);
        qualify_handles(parent,child)?;Ok(child)
    }
}

// The receipt state machine can only be instantiated by fixed synthetic
// fixtures today. Production awaits the held exact pipe/overlapped owner,
// which must independently bind all issuance/completion to the actual native
// handle and pinned OVERLAPPED address. No byte publication method here.
enum MissingIoAuthority{}
enum IoAuthority{Production(MissingIoAuthority),#[cfg(test)] FixedSynthetic}
#[derive(Clone,Copy,PartialEq,Eq,Debug)]
enum Lane{Input=0,Output=1,Error=2}
#[derive(Clone,Copy,PartialEq,Eq,Debug)]
enum IoError{Bound,Identity,EarlyOutput,UnexpectedStderr,Timeout,Cancelled,Unsettled,Retired}
#[derive(Clone,Copy,PartialEq,Eq,Debug)]
struct Key{binding:uuid::Uuid,sequence:u64,lane:Lane,requested:usize}
/// An affine, per-issue token. A caller cannot copy or reuse a successful
/// operation. Kernel adapters must additionally retain the native memory.
#[must_use="retain issue ticket through exact terminal completion"]
struct Ticket{key:Key,instance:Arc<()>}
#[derive(Clone,Copy,PartialEq,Eq,Debug)]
enum Completion{Progress(usize),Eof,Aborted,Failed}
#[derive(Clone,Copy,PartialEq,Eq,Debug)]
enum Phase{Live,Retired(IoError),Taken}
#[must_use="retain pending operation owner until all exact completions settle"]
struct ExchangeState{
    binding:uuid::Uuid,instance:Arc<()>,deadline:Instant,phase:Phase,next:u64,
    pending:[Option<Key>;3],request:usize,sent:usize,received:usize,
    input_closed:bool,output_eof:bool,error_eof:bool,
}
impl ExchangeState{
    #[cfg(not(test))]
    fn new(authority:IoAuthority,_binding:uuid::Uuid,_request:usize,_now:Instant,_deadline:Instant)->std::result::Result<Self,IoError>{
        // Production has no issuer; the impossible authority cannot reach any state construction.
        match authority{IoAuthority::Production(x)=>match x{}}
    }
    #[cfg(test)]
    fn new(authority:IoAuthority,binding:uuid::Uuid,request:usize,now:Instant,deadline:Instant)->std::result::Result<Self,IoError>{
        match authority{IoAuthority::Production(x)=>match x{},IoAuthority::FixedSynthetic=>{}}
        if binding.get_version_num()!=4||binding.get_variant()!=uuid::Variant::RFC4122||request==0||request>MAX_REQUEST||deadline<=now||deadline.duration_since(now)>Duration::from_millis(MAX_WALL_MILLIS){return Err(IoError::Bound);}
        Ok(Self{binding,instance:Arc::new(()),deadline,phase:Phase::Live,next:0,pending:[None;3],request,sent:0,received:0,input_closed:false,output_eof:false,error_eof:false})
    }
    fn retire(&mut self,error:IoError)->IoError{
        if self.phase==Phase::Live{self.phase=Phase::Retired(error);}
        // Any buffered output must be discarded by the future native owner.
        self.received=0;error
    }
    fn live(&mut self,now:Instant)->std::result::Result<(),IoError>{
        if self.phase!=Phase::Live{return Err(IoError::Retired);}
        if now>=self.deadline{return Err(self.retire(IoError::Timeout));}Ok(())
    }
    fn issue(&mut self,lane:Lane,requested:usize,now:Instant)->std::result::Result<Ticket,IoError>{
        self.live(now)?;
        let index=lane as usize;
        if self.pending[index].is_some(){return Err(self.retire(IoError::Identity));}
        // +1 permits a bounded overflow observation at the exact output limit.
        let remaining=match lane{
            Lane::Input if !self.input_closed=>self.request-self.sent,
            Lane::Output if !self.output_eof=>MAX_RESPONSE-self.received+1,
            Lane::Error if !self.error_eof=>1,
            _=>0,
        };
        if requested==0||requested>MAX_IO_STEP||requested>remaining{return Err(self.retire(IoError::Bound));}
        self.next=self.next.checked_add(1).ok_or_else(||self.retire(IoError::Bound))?;
        let key=Key{binding:self.binding,sequence:self.next,lane,requested};self.pending[index]=Some(key);Ok(Ticket{key,instance:Arc::clone(&self.instance)})
    }
    fn complete(&mut self,ticket:Ticket,outcome:Completion,now:Instant)->std::result::Result<(),IoError>{
        let key=ticket.key;let index=key.lane as usize;
        // Wrong/foreign completions never settle the outstanding exact issue.
        if !Arc::ptr_eq(&self.instance,&ticket.instance)||self.pending[index]!=Some(key){return Err(self.retire(IoError::Identity));}
        self.pending[index]=None; // terminal completion, no outstanding memory
        if self.phase!=Phase::Live{return Err(IoError::Retired);} // late completion discarded
        self.live(now)?;
        match outcome{
            Completion::Progress(n) if n==0||n>key.requested=>Err(self.retire(IoError::Bound)),
            Completion::Progress(n)=>match key.lane{
                Lane::Input=>{self.sent+=n;Ok(())},
                Lane::Output if !self.input_closed=>Err(self.retire(IoError::EarlyOutput)),
                Lane::Output if n>MAX_RESPONSE-self.received=>Err(self.retire(IoError::Bound)),
                Lane::Output=>{self.received+=n;Ok(())},
                Lane::Error=>Err(self.retire(IoError::UnexpectedStderr)),
            },
            Completion::Eof=>match key.lane{
                Lane::Input=>Err(self.retire(IoError::Identity)),
                Lane::Output if !self.input_closed=>Err(self.retire(IoError::EarlyOutput)),
                Lane::Output=>{self.output_eof=true;Ok(())},
                Lane::Error=>{self.error_eof=true;Ok(())},
            },
            Completion::Aborted=>Err(self.retire(IoError::Cancelled)),
            Completion::Failed=>Err(self.retire(IoError::Identity)),
        }
    }
    /// The future actual owner must first close its exact stdin handle after
    /// all parent-held inherited child copies have already been closed.
    fn input_close_observed(&mut self,now:Instant)->std::result::Result<(),IoError>{
        self.live(now)?;
        if self.input_closed||self.pending[Lane::Input as usize].is_some()||self.sent!=self.request{return Err(self.retire(IoError::Identity));}
        self.input_closed=true;Ok(())
    }
    fn cancel(&mut self){self.retire(IoError::Cancelled);}
    fn expire(&mut self,now:Instant)->std::result::Result<(),IoError>{self.live(now)}
    fn all_settled(&self)->bool{self.pending.iter().all(Option::is_none)}
    /// An exact process/job terminal observation is needed in addition to
    /// I/O. This is a synthetic assertion only, never a process exit receipt.
    fn take_shape(&mut self,now:Instant,zero_exit:bool,job_active:u32)->std::result::Result<usize,IoError>{
        self.live(now)?;
        if !self.all_settled(){return Err(IoError::Unsettled);}
        if !self.input_closed||!self.output_eof||!self.error_eof||self.received==0||!zero_exit||job_active!=0{return Err(self.retire(IoError::Identity));}
        self.phase=Phase::Taken;Ok(self.received)
    }
}

#[cfg(test)]
mod tests{
    use super::*;
    fn fresh(request:usize)->(ExchangeState,Instant){let now=Instant::now();(ExchangeState::new(IoAuthority::FixedSynthetic,uuid::Uuid::new_v4(),request,now,now+Duration::from_secs(1)).unwrap(),now)}
    fn submit(s:&mut ExchangeState,lane:Lane,n:usize,out:Completion,now:Instant)->std::result::Result<(),IoError>{let ticket=s.issue(lane,n,now)?;s.complete(ticket,out,now)}
    #[test]
    fn windows_pipe_shape_exact_input_output_eofs_and_one_terminal_take(){
        let(mut s,t)=fresh(9);
        let read=s.issue(Lane::Output,20,t).unwrap();
        let err=s.issue(Lane::Error,1,t).unwrap();
        submit(&mut s,Lane::Input,9,Completion::Progress(4),t).unwrap();
        submit(&mut s,Lane::Input,5,Completion::Progress(5),t).unwrap();
        s.input_close_observed(t).unwrap();
        s.complete(read,Completion::Progress(17),t).unwrap();
        s.complete(err,Completion::Eof,t).unwrap();
        submit(&mut s,Lane::Output,1,Completion::Eof,t).unwrap();
        assert_eq!(s.take_shape(t,true,0),Ok(17));
        assert_eq!(s.take_shape(t,true,0),Err(IoError::Retired));
    }
    #[test]
    fn windows_pipe_shape_rejects_early_output_partial_close_and_stderr(){
        let(mut s,t)=fresh(3);assert_eq!(submit(&mut s,Lane::Output,1,Completion::Progress(1),t),Err(IoError::EarlyOutput));
        let(mut s,t)=fresh(3);assert_eq!(s.input_close_observed(t),Err(IoError::Identity));
        let(mut s,t)=fresh(3);assert_eq!(submit(&mut s,Lane::Error,1,Completion::Progress(1),t),Err(IoError::UnexpectedStderr));
        assert_eq!(s.received,0);
    }
    #[test]
    fn windows_pipe_shape_bounded_request_steps_response_and_completion(){
        let t=Instant::now();let deadline=t+Duration::from_secs(1);let id=uuid::Uuid::new_v4();
        for request in [0,MAX_REQUEST+1]{assert!(matches!(ExchangeState::new(IoAuthority::FixedSynthetic,id,request,t,deadline),Err(IoError::Bound)));}
        assert!(matches!(ExchangeState::new(IoAuthority::FixedSynthetic,id,1,t,t+Duration::from_millis(MAX_WALL_MILLIS+1)),Err(IoError::Bound)));
        let(mut s,t)=fresh(MAX_REQUEST);assert!(matches!(s.issue(Lane::Input,MAX_IO_STEP+1,t),Err(IoError::Bound)));
        let(mut s,t)=fresh(1);assert_eq!(submit(&mut s,Lane::Input,1,Completion::Progress(2),t),Err(IoError::Bound));
        let(mut s,t)=fresh(1);submit(&mut s,Lane::Input,1,Completion::Progress(1),t).unwrap();s.input_close_observed(t).unwrap();
        let mut left=MAX_RESPONSE;while left>0{let n=left.min(MAX_IO_STEP);submit(&mut s,Lane::Output,n,Completion::Progress(n),t).unwrap();left-=n;}
        assert_eq!(submit(&mut s,Lane::Output,1,Completion::Progress(1),t),Err(IoError::Bound));assert_eq!(s.received,0);
    }
    #[test]
    fn windows_pipe_shape_cancellation_and_timeout_retain_exact_outstanding_until_completion(){
        let(mut s,t)=fresh(2);let a=s.issue(Lane::Input,2,t).unwrap();let b=s.issue(Lane::Output,3,t).unwrap();
        s.cancel();assert!(!s.all_settled());assert_eq!(s.complete(a,Completion::Aborted,t),Err(IoError::Retired));assert!(!s.all_settled());
        assert_eq!(s.complete(b,Completion::Progress(2),t),Err(IoError::Retired));assert!(s.all_settled());assert_eq!(s.received,0);
        let(mut s,t)=fresh(2);let a=s.issue(Lane::Input,2,t).unwrap();let d=s.deadline;assert_eq!(s.expire(d),Err(IoError::Timeout));assert!(!s.all_settled());
        assert_eq!(s.complete(a,Completion::Aborted,d),Err(IoError::Retired));assert!(s.all_settled());
    }
    #[test]
    fn windows_pipe_shape_foreign_completion_duplicate_issue_and_job_exit_refused(){
        let(mut s,t)=fresh(2);let a=s.issue(Lane::Input,2,t).unwrap();
        // Even same externally repeated operation UUID/deadline/sequence/role
        // and byte count cannot impersonate this exact private state instance.
        let mut foreign=ExchangeState::new(IoAuthority::FixedSynthetic,s.binding,2,t,s.deadline).unwrap();
        let b=foreign.issue(Lane::Input,2,t).unwrap();assert_eq!(a.key,b.key);
        assert_eq!(s.complete(b,Completion::Progress(2),t),Err(IoError::Identity));assert!(!s.all_settled());assert!(!foreign.all_settled());
        assert_eq!(s.complete(a,Completion::Aborted,t),Err(IoError::Retired));assert!(s.all_settled());
        let(mut s,t)=fresh(2);let a=s.issue(Lane::Input,2,t).unwrap();assert!(matches!(s.issue(Lane::Input,2,t),Err(IoError::Identity)));assert_eq!(s.complete(a,Completion::Aborted,t),Err(IoError::Retired));
        let(mut s,t)=fresh(1);submit(&mut s,Lane::Input,1,Completion::Progress(1),t).unwrap();s.input_close_observed(t).unwrap();submit(&mut s,Lane::Output,1,Completion::Progress(1),t).unwrap();submit(&mut s,Lane::Output,1,Completion::Eof,t).unwrap();submit(&mut s,Lane::Error,1,Completion::Eof,t).unwrap();assert_eq!(s.take_shape(t,true,1),Err(IoError::Identity));
    }
    #[test]
    fn windows_pipe_kernel_shape_refuses_inert_nonpipe_handle(){
        use windows_sys::Win32::System::Threading::CreateEventW;
        let event=own(unsafe{CreateEventW(null(),0,0,null())}).unwrap();
        assert_eq!(shape(event.as_raw_handle(),false),Err(Error::Identity));
        assert_eq!(shape(null_mut(),false),Err(Error::Identity));
    }
    #[test]
    fn windows_pipe_kernel_shape_qualifies_only_fixed_private_byte_pipes(){
        use windows_sys::Win32::{Foundation::SetHandleInformation,Security::SECURITY_ATTRIBUTES,System::Pipes::CreatePipe};
        let sec=SECURITY_ATTRIBUTES{nLength:size_of::<SECURITY_ATTRIBUTES>() as u32,lpSecurityDescriptor:null_mut(),bInheritHandle:1};
        fn pair(sec:&SECURITY_ATTRIBUTES)->(OwnedHandle,OwnedHandle){
            let(mut read,mut write)=(null_mut(),null_mut());
            assert_ne!(unsafe{CreatePipe(&mut read,&mut write,sec,4096)},0);
            (own(read).unwrap(),own(write).unwrap())
        }
        // Own three ordinary anonymous pipe pairs; no writes, launch, or ACL
        // mutation. This tests read-only kernel shape, not a production
        // overlapped pipe or proof of LPAC communication/peer authority.
        let (ci,pi)=pair(&sec);let (po,co)=pair(&sec);let (pe,ce)=pair(&sec);
        let parent=[pi,po,pe];let child=[ci,co,ce];
        for h in &parent{assert_ne!(unsafe{SetHandleInformation(h.as_raw_handle(),HANDLE_FLAG_INHERIT,0)},0);}
        let p=parent.each_ref().map(AsRawHandle::as_raw_handle);let c=child.each_ref().map(AsRawHandle::as_raw_handle);
        qualify_handles(p,c).expect("exact private pipe type, role, side and instance bound");
        assert_eq!(qualify_handles(p,[c[0],c[0],c[2]]),Err(Error::Identity));
        assert_eq!(qualify_handles(c,p),Err(Error::Identity));
    }

}
