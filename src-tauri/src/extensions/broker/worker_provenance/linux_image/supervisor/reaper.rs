//! Process-lifetime owner of the existing exact pidfd/private Exchange.
//! No launcher, arbitrary PID/FD adoption, privilege, provider or OS sandbox
//! issuer. A trusted future launcher must reserve BEFORE child creation,
//! then transfer the exact owned exchange, before any request is dispatched.
use super::{transport::{Exchange,Outcome,TransportError},Duration};
use std::{collections::BTreeMap,io,sync::{Arc,Condvar,Mutex,MutexGuard,atomic::{AtomicBool,Ordering}},thread};

const MAX_OWNED:usize=64;
const STEP_DELAY:Duration=Duration::from_millis(5);

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum ReserveError{Closed,Capacity,Exhausted}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum ArmError{Closed,State}
#[derive(Debug)]
pub(super) enum TicketOutcome{
    Pending,Unresolved,
    // Direct-child exact reap only. Still private untrusted frame bytes,
    // never process-tree cleanup, signed receipt or publication authority.
    ReapedResponse(Vec<u8>),ReapedFailure(TransportError),Taken,
}
enum Delivery{Pending,Unresolved,Ready(TicketOutcome),Taken}
enum Phase{Reserved,Owned(Exchange),Abandoned,Retired}
struct Slot{
    phase:Mutex<Phase>,delivery:Mutex<Delivery>,cancelled:AtomicBool,armed:AtomicBool,
    #[cfg(test)]
    last_dispatch_counters:Mutex<(usize,bool)>,
}
impl Slot{
    fn new()->Self{Self{phase:Mutex::new(Phase::Reserved),delivery:Mutex::new(Delivery::Pending),cancelled:AtomicBool::new(false),armed:AtomicBool::new(false),
        #[cfg(test)]
        last_dispatch_counters:Mutex::new((0,false)),
    }}
    fn phase(&self)->MutexGuard<'_,Phase>{
        self.phase.lock().unwrap_or_else(|p|{
            self.cancelled.store(true,Ordering::Release);p.into_inner()
        })
    }
    fn delivery(&self)->MutexGuard<'_,Delivery>{
        self.delivery.lock().unwrap_or_else(|p|{
            self.cancelled.store(true,Ordering::Release);
            let mut d=p.into_inner();
            if matches!(&*d,Delivery::Ready(TicketOutcome::ReapedResponse(_))){
                *d=Delivery::Ready(TicketOutcome::ReapedFailure(TransportError::Cancelled));
            }
            d
        })
    }
    fn cancel(&self){
        // Serialized against bounded scheduler IO turns; no hard scheduling
        // latency is promised. After this returns the same phase lock
        // prevents further dispatch. An already-started syscall cannot be
        // undone.
        let _phase=self.phase();self.cancel_locked();
    }
    fn cancel_locked(&self){
        // Linearize cancellation and result consumption through the same
        // delivery lock. An already-consumed result cannot be recalled,
        // but buffered response bytes are never returned after cancellation.
        let mut d=self.delivery();
        self.cancelled.store(true,Ordering::Release);
        if matches!(&*d,Delivery::Ready(TicketOutcome::ReapedResponse(_))){
            *d=Delivery::Ready(TicketOutcome::ReapedFailure(TransportError::Cancelled));
        }
    }
    fn finish(&self,value:TicketOutcome){
        let mut d=self.delivery();
        if matches!(&*d,Delivery::Taken|Delivery::Ready(_)){return;}
        let value=match value{
            TicketOutcome::ReapedResponse(_) if self.cancelled.load(Ordering::Acquire)=>
                TicketOutcome::ReapedFailure(TransportError::Cancelled),
            value=>value,
        };
        *d=Delivery::Ready(value);
    }
    fn unresolved(&self){
        let mut d=self.delivery();
        if matches!(&*d,Delivery::Pending){*d=Delivery::Unresolved;}
    }
}
struct State{
    slots:BTreeMap<u64,Arc<Slot>>,next:u64,closing:bool,unhealthy:bool,stopped:bool,
}
impl State{
    fn close_all(&mut self){
        self.closing=true;
        for slot in self.slots.values(){slot.cancel();}
    }
}
struct Shared{state:Mutex<State>,wake:Condvar}
impl Shared{
    fn lock(&self)->MutexGuard<'_,State>{
        self.state.lock().unwrap_or_else(|p|{
            // A poisoned registry may not accept another child. Retain all
            // owned entries and continue cleanup, never lose the pidfd.
            let mut s=p.into_inner();s.unhealthy=true;s.close_all();
            s
        })
    }
    fn close(&self){
        let mut state=self.lock();state.close_all();
        self.wake.notify_all();
    }
}
/// A process-owned reaper, independent of windows/operation lifetime. Dropping
/// a UI/operation ticket requests cancellation; dropping Registry closes the
/// admission side, but the thread retains the shared exact owners until
/// actual reap. A trusted host/service MUST wait for stopped before exiting;
/// a hard OS process termination is NOT a verified process-tree cleanup.
#[must_use="keep the native reaper alive and wait for its exact shutdown status"]
pub(super) struct Registry{shared:Arc<Shared>}
#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) struct ShutdownStatus{pub(super) pending:usize,pub(super) retained:usize,pub(super) unhealthy:bool,pub(super) stopped:bool}
impl Registry{
    pub(super) fn new()->io::Result<Self>{
        let shared=Arc::new(Shared{state:Mutex::new(State{slots:BTreeMap::new(),next:1,closing:false,unhealthy:false,stopped:false}),wake:Condvar::new()});
        let owned=shared.clone();
        // Start the owner before any reservation/child. The worker thread
        // holds its own Arc so no normal caller drop releases active owners.
        let _owner=thread::Builder::new().name("ge-private-worker-reaper".into()).spawn(move||run(owned))?;
        Ok(Self{shared})
    }
    pub(super) fn reserve(&self)->std::result::Result<Reservation,ReserveError>{
        let mut state=self.shared.lock();
        if state.closing||state.unhealthy||state.stopped{return Err(ReserveError::Closed);}
        if state.slots.len()>=MAX_OWNED{return Err(ReserveError::Capacity);}
        let id=state.next;
        let Some(next)=id.checked_add(1) else{
            // Exhaustion is a full shutdown event, not merely an admission
            // flag. Immediately retire all active/held/terminal slots under
            // the same lock before returning failure to the caller.
            state.close_all();self.shared.wake.notify_all();return Err(ReserveError::Exhausted);
        };
        let slot=Arc::new(Slot::new());
        state.slots.insert(id,slot.clone());state.next=next;
        Ok(Reservation{slot:Some(slot),shared:self.shared.clone()})
    }
    #[cfg(test)]
    pub(super) fn fixture_next(&self,next:u64){self.shared.lock().next=next;}
    pub(super) fn request_shutdown(&self)->ShutdownStatus{self.shared.close();self.status()}
    pub(super) fn status(&self)->ShutdownStatus{
        let s=self.shared.lock();
        let pending=s.slots.values().filter(|slot|!matches!(&*slot.phase(),Phase::Retired|Phase::Abandoned)).count();
        ShutdownStatus{pending,retained:s.slots.len(),unhealthy:s.unhealthy,stopped:s.stopped}
    }
}
impl Drop for Registry{fn drop(&mut self){self.shared.close();}}

/// Affine reservation allocated before actual child creation. Until transfer,
/// the registry sees it as pending and cannot report stopped or reuse capacity.
/// A trusted launcher must durably hand off the exact exchange immediately
/// after creation; dropping an unadopted reservation is only legal when no
/// child was created. The current production launcher remains uninhabited.
#[must_use="reserve before launch, transfer exact owned exchange before dispatch"]
pub(super) struct Reservation{slot:Option<Arc<Slot>>,shared:Arc<Shared>}
impl Reservation{
    // No arbitrary descriptor, numeric PID or process constructor. The
    // existing private exchange ownership is consumed, never cloned.
    // Closing the registry during launch does NOT reject/drop the owner:
    // the reserved slot still accepts it and the thread cancels it.
    pub(super) fn adopt(mut self,exchange:Exchange)->Ticket{
        let slot=self.slot.take().expect("affine reservation");
        {
            let mut phase=slot.phase();
            // Only this non-clonable reservation can transition Reserved.
            // Scheduler never removes or changes a reserved slot.
            *phase=Phase::Owned(exchange);
        }
        self.shared.wake.notify_all();
        Ticket{slot,shared:self.shared.clone()}
    }
}
impl Drop for Reservation{
    fn drop(&mut self){
        if let Some(slot)=self.slot.take(){
            let mut phase=slot.phase();
            if matches!(&*phase,Phase::Reserved){*phase=Phase::Abandoned;}
            self.shared.wake.notify_all();
        }
    }
}
/// No raw PID/fd or process authority. Dropping the opaque ticket discards any
/// buffered result and requests cleanup; actual owner stays with the registry.
#[must_use="retain or cancel native worker ticket; normal Drop requests cancellation"]
pub(super) struct Ticket{slot:Arc<Slot>,shared:Arc<Shared>}
impl Ticket{
    pub(super) fn cancel(&self){self.slot.cancel();self.shared.wake.notify_all();}
    /// Separate private dispatch latch, not a consent issuer. A future
    /// launcher must revalidate real current owner/context/lease/sandbox
    /// AFTER adopting the held child and BEFORE this one-shot transition.
    pub(super) fn arm(&self)->std::result::Result<(),ArmError>{
        let state=self.shared.lock();
        if state.closing||state.unhealthy{return Err(ArmError::Closed);}
        let phase=self.slot.phase();
        if !matches!(&*phase,Phase::Owned(_))||self.slot.cancelled.load(Ordering::Acquire)||
            self.slot.armed.swap(true,Ordering::AcqRel){return Err(ArmError::State);}
        self.shared.wake.notify_all();Ok(())
    }
    #[cfg(test)]
    pub(super) fn fixture_buffered_cancelled(&self)->bool{
        matches!(&*self.slot.delivery(),Delivery::Ready(TicketOutcome::ReapedFailure(TransportError::Cancelled)))
    }
    #[cfg(test)]
    pub(super) fn fixture_dispatch_counters(&self)->Option<(usize,bool)>{
        let phase=self.slot.phase();
        match &*phase{Phase::Owned(exchange)=>Some(exchange.fixture_dispatch_counters()),_=>None}
    }
    pub(super) fn take(&self)->TicketOutcome{
        // Registry shutdown may happen after direct reap removed the slot
        // but before a ticket consumed buffered bytes. Keep shutdown and
        // taking linearized under the same registry lock as closing.
        let state=self.shared.lock();
        if state.closing||state.unhealthy||self.slot.cancelled.load(Ordering::Acquire){self.slot.cancel();}
        let mut d=self.slot.delivery();
        match &*d{
            Delivery::Pending=>TicketOutcome::Pending,
            Delivery::Unresolved=>TicketOutcome::Unresolved,
            Delivery::Taken=>TicketOutcome::Taken,
            Delivery::Ready(_)=>{
                let value=match std::mem::replace(&mut *d,Delivery::Taken){
                    Delivery::Ready(value)=>value,_=>TicketOutcome::Taken,
                };
                self.shared.wake.notify_all();value
            }
        }
    }
}
impl Drop for Ticket{fn drop(&mut self){self.cancel();}}

fn drive(state:&mut State){
    let closing=state.closing;
    let mut unhealthy=state.unhealthy;
    state.slots.retain(|_,slot|{
        let mut phase=slot.phase();
        match &mut *phase{
            Phase::Reserved=>true,
            Phase::Abandoned=>false,
            // Keep unconsumed completed tickets inside the same capacity
            // bound; otherwise arbitrarily many response buffers could be
            // retained by callers while capacity is repeatedly recycled.
            Phase::Retired=>!slot.cancelled.load(Ordering::Acquire)&&!matches!(&*slot.delivery(),Delivery::Taken),
            Phase::Owned(exchange)=>{
                // Existing native exchange is nonblocking and bounded per
                // scheduler turn. No callback or externally supplied code.
                let result=if closing||unhealthy||slot.cancelled.load(Ordering::Acquire){exchange.cancel()}
                    else if slot.armed.load(Ordering::Acquire){exchange.step()}
                    else{exchange.hold_before_dispatch()};
                #[cfg(test)]
                {*slot.last_dispatch_counters.lock().unwrap()=exchange.fixture_dispatch_counters();}
                match result{
                    Outcome::Pending=>true,
                    Outcome::Unresolved(_)|Outcome::Taken=>{
                        // No trustworthy reap receipt. Keep the actual
                        // exchange and exact pidfd, refuse new admissions.
                        unhealthy=true;slot.cancel_locked();slot.unresolved();true
                    }
                    Outcome::Response(bytes)=>{
                        slot.finish(TicketOutcome::ReapedResponse(bytes));*phase=Phase::Retired;true
                    }
                    Outcome::Failed(reason)=>{
                        slot.finish(TicketOutcome::ReapedFailure(reason));*phase=Phase::Retired;true
                    }
                }
            }
        }
    });
    if unhealthy{
        state.unhealthy=true;state.close_all();
    }
}
fn run(shared:Arc<Shared>){
    // Catch an unexpected scheduler panic around a bounded turn. The mutex
    // poison path retires the registry on reentry and retains the actual
    // slot-owned exchanges. No failure is converted to a cleanup receipt.
    loop{
        let turn=std::panic::catch_unwind(std::panic::AssertUnwindSafe(||{
            let mut state=shared.lock();drive(&mut state);
            if state.closing&&state.slots.is_empty(){state.stopped=true;return true;}
            let _guard=shared.wake.wait_timeout(state,STEP_DELAY).unwrap_or_else(|p|p.into_inner());
            false
        }));
        match turn{
            Ok(true)=>return,Ok(false)=>{},Err(_)=>{shared.close();thread::sleep(STEP_DELAY);}
        }
    }
}

/// Test-only deterministic single sweep. The first exchange was independently
/// actually reaped and already consumed by its fixture (Taken). Injecting
/// that impossible-in-production state proves the fail-closed scheduler
/// transition without abandoning a running first child. The later exchange
/// is a real owned, never-dispatched fixture child. Settle it before assertions.
#[cfg(test)]
pub(super) fn fixture_unhealthy_sweep(first:Exchange,later:Exchange)->(bool,(usize,bool),bool){
    let earlier=Arc::new(Slot::new());let following=Arc::new(Slot::new());
    *earlier.phase()=Phase::Owned(first);earlier.armed.store(true,Ordering::Release);
    *following.phase()=Phase::Owned(later);following.armed.store(true,Ordering::Release);
    let mut state=State{slots:BTreeMap::from([(1,earlier.clone()),(2,following.clone())]),next:3,closing:false,unhealthy:false,stopped:false};
    drive(&mut state);
    let fail_closed=state.unhealthy&&state.closing&&state.slots.contains_key(&1);
    let counters=*following.last_dispatch_counters.lock().unwrap();
    // Only this fixture has prior independent real direct-child reap proof
    // for the intentionally injected Taken state; production drive retains it.
    state.slots.remove(&1);*earlier.phase()=Phase::Retired;
    let until=std::time::Instant::now()+Duration::from_secs(5);
    while state.slots.contains_key(&2)&&std::time::Instant::now()<until{
        drive(&mut state);thread::sleep(STEP_DELAY);
    }
    let settled=!state.slots.contains_key(&2);
    if !settled{
        // Preserve exact owner even on unexpected fixture kernel failure.
        // Never drop the unresolved actual exchange merely to avoid a test
        // timeout. Retain process-lifetime owner; fail test below.
        let shared=Arc::new(Shared{state:Mutex::new(state),wake:Condvar::new()});
        let owned=shared.clone();
        if thread::Builder::new().name("ge-fixture-reaper-recovery".into()).spawn(move||run(owned)).is_err(){
            // Even on failure to start a recovery thread, keep exact
            // ownership for this dying test process rather than detach.
            std::mem::forget(shared);
        }
    }
    (fail_closed,counters,settled)
}
