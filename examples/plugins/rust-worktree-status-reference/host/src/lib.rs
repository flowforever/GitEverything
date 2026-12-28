//! Synthetic host-only authoring reference. Scope/epoch are stamped by this
//! host, not accepted as capability from a guest. No actual Git/provider I/O.
#![forbid(unsafe_code)]
use ge_worktree_status_contract::{Snapshot,Summary,Error as PayloadError};
use std::{sync::{Mutex,Arc,atomic::{AtomicBool,Ordering},mpsc},time::{Duration,Instant}};
#[derive(Clone,Copy,Debug,PartialEq,Eq)]
pub struct Scope{pub context_generation:u64,pub registry_epoch:u64}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub enum HostError{Deadline,Stale,Invalid,Busy,Poisoned}
#[derive(Clone)]
pub struct Lease{call:[u8;16],scope:Scope,cancel:Arc<AtomicBool>}
impl Lease{
    pub fn cancelled(&self)->bool{self.cancel.load(Ordering::Acquire)}
    pub fn call_id(&self)->[u8;16]{self.call}
}
enum Phase{AwaitingSnapshot,AwaitingResult(Snapshot)}
struct Active{lease:Lease,phase:Phase}
struct State{scope:Scope,next:u128,active:Option<Active>}
pub struct FixtureHost{state:Mutex<State>}
impl FixtureHost{
    pub fn new(scope:Scope)->Result<Self,HostError>{
        if scope.context_generation==0||scope.registry_epoch==0{return Err(HostError::Invalid);}
        Ok(Self{state:Mutex::new(State{scope,next:0,active:None})})
    }
    pub fn begin(&self)->Result<Lease,HostError>{
        let mut s=self.state.lock().map_err(|_|HostError::Poisoned)?;
        if s.active.is_some(){return Err(HostError::Busy);}
        s.next=s.next.checked_add(1).ok_or(HostError::Invalid)?;
        let l=Lease{call:s.next.to_be_bytes(),scope:s.scope,cancel:Arc::new(AtomicBool::new(false))};
        s.active=Some(Active{lease:l.clone(),phase:Phase::AwaitingSnapshot});Ok(l)
    }
    fn owns(s:&State,l:&Lease)->bool{
        s.scope==l.scope&&!l.cancelled()&&s.active.as_ref().is_some_and(|a|a.lease.call==l.call&&a.lease.scope==l.scope&&Arc::ptr_eq(&a.lease.cancel,&l.cancel))
    }
    fn retire(s:&mut State){if let Some(a)=s.active.take(){a.lease.cancel.store(true,Ordering::Release);}}
    pub fn revoke(&self,next:Scope)->Result<(),HostError>{
        let mut s=self.state.lock().map_err(|_|HostError::Poisoned)?;
        // Monotonic fixture epochs only. Production Core uses opaque native
        // generation and its exact executable registry, not these numeric IDs.
        if next.context_generation<s.scope.context_generation||next.registry_epoch<s.scope.registry_epoch||next==s.scope{return Err(HostError::Invalid);}
        Self::retire(&mut s);s.scope=next;Ok(())
    }
    pub fn cancel(&self,l:&Lease)->Result<(),HostError>{
        let mut s=self.state.lock().map_err(|_|HostError::Poisoned)?;
        if !Self::owns(&s,l){return Err(HostError::Stale);}
        Self::retire(&mut s);Ok(())
    }
    /// Actual bounded synthetic host-response wait, independent of guest
    /// computation or Wasmtime fuel. No mutex held during the wait.
    pub fn await_snapshot(&self,l:&Lease,rx:mpsc::Receiver<Snapshot>,deadline:Instant)->Result<Snapshot,HostError>{
        self.await_snapshot_inner(l,rx,deadline,None)
    }
    fn await_snapshot_inner(&self,l:&Lease,rx:mpsc::Receiver<Snapshot>,deadline:Instant,entered:Option<&AtomicBool>)->Result<Snapshot,HostError>{
        {
            let s=self.state.lock().map_err(|_|HostError::Poisoned)?;
            if !Self::owns(&s,l)||!matches!(s.active.as_ref().map(|a|&a.phase),Some(Phase::AwaitingSnapshot)){return Err(HostError::Stale);}
        }
        if let Some(entered)=entered{entered.store(true,Ordering::Release);}
        loop {
            if l.cancelled(){return Err(HostError::Stale);}
            let remaining=deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero(){self.cancel(l)?;return Err(HostError::Deadline);}
            match rx.recv_timeout(remaining.min(Duration::from_millis(5))){
                Ok(snapshot)=>{
                    let mut s=self.state.lock().map_err(|_|HostError::Poisoned)?;
                    if !Self::owns(&s,l)||!matches!(s.active.as_ref().map(|a|&a.phase),Some(Phase::AwaitingSnapshot)){return Err(HostError::Stale);}
                    if Instant::now()>=deadline{Self::retire(&mut s);return Err(HostError::Deadline);}
                    if snapshot.call!=l.call||snapshot.generation!=l.scope.context_generation||snapshot.validate().is_err(){Self::retire(&mut s);return Err(HostError::Invalid);}
                    s.active.as_mut().expect("owner").phase=Phase::AwaitingResult(snapshot);
                    return Ok(snapshot)
                },
                Err(mpsc::RecvTimeoutError::Timeout)=>continue,
                Err(mpsc::RecvTimeoutError::Disconnected)=>{let _=self.cancel(l);return Err(HostError::Invalid);}
            }
        }
    }
    /// Exact immutable snapshot output validation + current generation check
    /// in one host state transaction; consume once. No renderer event or raw
    /// guest publication, only a typed result in this synthetic demo.
    pub fn accept_result(&self,l:&Lease,raw:&[u8])->Result<Summary,HostError>{
        let mut s=self.state.lock().map_err(|_|HostError::Poisoned)?;
        if !Self::owns(&s,l){return Err(HostError::Stale);}
        let expected=match s.active.as_ref().map(|a|&a.phase){Some(Phase::AwaitingResult(x))=>*x,_=>return Err(HostError::Invalid)};
        let result=Summary::verify(raw,&expected).map_err(|_:PayloadError|HostError::Invalid);
        Self::retire(&mut s);result
    }
}
#[cfg(test)]
mod tests{
    use super::*;use ge_worktree_status_contract::{synthetic_snapshot,transform,Budget,COMPUTE_STEPS,Error};
    fn scope()->Scope{Scope{context_generation:1,registry_epoch:1}}
    fn fixed(l:&Lease)->Snapshot{Snapshot{call:l.call_id(),generation:l.scope.context_generation,..synthetic_snapshot()}}
    fn request(h:&FixtureHost,l:&Lease)->Snapshot{
        let(tx,rx)=mpsc::channel();tx.send(fixed(l)).unwrap();
        h.await_snapshot(l,rx,Instant::now()+Duration::from_secs(1)).unwrap()
    }
    #[test]fn actual_host_stall_deadline_is_not_guest_compute_budget(){
        let h=FixtureHost::new(scope()).unwrap();let l=h.begin().unwrap();let(tx,rx)=mpsc::channel();
        // Synthetic provider deliberately never returns within the deadline.
        let start=Instant::now();assert_eq!(h.await_snapshot(&l,rx,start+Duration::from_millis(30)),Err(HostError::Deadline));
        assert!(l.cancelled());assert!(start.elapsed()>=Duration::from_millis(30)&&start.elapsed()<Duration::from_secs(2));
        assert!(tx.send(fixed(&l)).is_err(),"late provider response must have no consumer");
        let newer=h.begin().unwrap();let snapshot=request(&h,&newer);
        assert_eq!(transform(&snapshot.encode().unwrap(),&mut Budget::new(COMPUTE_STEPS-1)),Err(Error::ComputeBudget));
        let output=transform(&snapshot.encode().unwrap(),&mut Budget::new(COMPUTE_STEPS)).unwrap();
        assert!(h.accept_result(&newer,&output).is_ok());
    }
    #[test]fn cancellation_revoke_and_new_scope_reject_late_result_once(){
        let h=FixtureHost::new(scope()).unwrap();let old=h.begin().unwrap();let snapshot=request(&h,&old);
        let old_output=transform(&snapshot.encode().unwrap(),&mut Budget::new(COMPUTE_STEPS)).unwrap();
        h.revoke(Scope{context_generation:2,registry_epoch:2}).unwrap();assert!(old.cancelled());
        let l=h.begin().unwrap();let x=request(&h,&l);assert_eq!(h.accept_result(&old,&old_output),Err(HostError::Stale));
        assert_eq!(h.accept_result(&l,&old_output),Err(HostError::Invalid));assert!(l.cancelled());
        let l=h.begin().unwrap();let x2=request(&h,&l);assert_ne!(x.call,x2.call);
        let output=transform(&x2.encode().unwrap(),&mut Budget::new(COMPUTE_STEPS)).unwrap();
        assert!(h.accept_result(&l,&output).is_ok());assert_eq!(h.accept_result(&l,&output),Err(HostError::Stale));
        let l=h.begin().unwrap();h.cancel(&l).unwrap();assert!(l.cancelled());
    }
    #[test]fn actual_cancel_during_pending_host_call_retires_before_late_reply(){
        let h=FixtureHost::new(scope()).unwrap();let l=h.begin().unwrap();let(tx,rx)=mpsc::channel();
        let entered=AtomicBool::new(false);
        std::thread::scope(|threads|{
            let t=threads.spawn(||h.await_snapshot_inner(&l,rx,Instant::now()+Duration::from_secs(2),Some(&entered)));
            let deadline=Instant::now()+Duration::from_secs(1);
            while !entered.load(Ordering::Acquire)&&Instant::now()<deadline{std::thread::yield_now();}
            assert!(entered.load(Ordering::Acquire),"actual host wait entered before cancellation");
            h.cancel(&l).unwrap();assert_eq!(t.join().unwrap(),Err(HostError::Stale));
            assert!(tx.send(fixed(&l)).is_err());
        });
        assert!(h.begin().is_ok());
    }
}
