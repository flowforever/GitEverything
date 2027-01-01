//! Actual Preview main-window ownership and a closed native session resolver.
//! No frontend IDs, selected tab strings, or caller flags confer authority.
use super::{ExactScope,LaunchReadiness};
use std::{sync::{Arc,Mutex,atomic::{AtomicU64,Ordering}},time::Instant};
use uuid::Uuid;
use tauri::{WebviewWindow,WindowEvent};
use tokio::sync::{watch,Mutex as AsyncMutex,OwnedMutexGuard,Semaphore,OwnedSemaphorePermit};
pub(crate) mod live_target;
pub(crate) mod pi_selection;
pub(crate) mod user_local;
pub(crate) mod settings_surface;
/// Exact owned Preview native window generation for the operation consent callback.
/// Host app controller, not a renderer-supplied label or boolean.
pub(super) fn verify_adapter_operation_window(window:&WebviewWindow,expected:Uuid,focus:bool)->bool{
    !expected.is_nil()&&live_target::owner(window,focus).is_ok_and(|(_,generation)|generation.nonce==expected)
}

/// Actual user-local owner is a separate canonical build/channel policy;
/// the signed/Preview-only operation owner above is unchanged.
pub(super) fn user_local_available(window:&WebviewWindow)->bool{live_target::owner_local(window,false).is_ok()}
pub(super) fn verify_user_local_operation_window(window:&WebviewWindow,expected:Uuid,focus:bool)->bool{
    !expected.is_nil()&&live_target::owner_local(window,focus).is_ok_and(|(_,generation)|generation.nonce==expected)
}

/// Commit only a bounded native controller transition with actual window
/// retirement. Never execute provider I/O, dialogs, or await under this lock.
pub(super) fn with_adapter_operation_window<T>(window:&WebviewWindow,expected:Uuid,action:impl FnOnce()->T)->Option<T>{
    let(host,generation)=live_target::owner(window,false).ok()?;
    if expected.is_nil()||generation.nonce!=expected{return None}
    host.with_window_generation(generation,action)
}

#[derive(Debug,Clone,Copy,PartialEq,Eq)]
pub(super) enum Error{Denied,Stale,Conflict,Internal}
type Result<T>=std::result::Result<T,Error>;
#[derive(Clone,Copy,PartialEq,Eq)]
pub(super) struct WindowGeneration{owner:Uuid,sequence:u64,nonce:Uuid}
#[derive(Clone,Copy,PartialEq,Eq)]
struct SessionGeneration{window:WindowGeneration,sequence:u64,nonce:Uuid}
/// Future actual native account/checkout/session owner must mint this.
/// Legacy agent cancel IDs and frontend tab state are not sufficient.
#[derive(PartialEq,Eq)]
struct NativeSessionSeed{
    scope:ExactScope,selection:Uuid,instance:Uuid,connection:Uuid,account:Uuid,session:Uuid,
    #[cfg(not(any(test,feature="native-companion-fixture")))]
    _absent_authority:std::convert::Infallible,
}
struct Session{generation:SessionGeneration,seed:NativeSessionSeed}
struct State{sequence:u64,window:Option<WindowGeneration>,session:Option<Session>,live:live_target::LiveState,observations:pi_selection::ObservationSlots,settings:settings_surface::SettingsSurfaceState}
#[derive(Clone)]
pub(crate) struct HostContexts{owner:Uuid,state:Arc<Mutex<State>>,window_generation:watch::Sender<Option<Uuid>>,local_profile_transition:Arc<AsyncMutex<()>>,local_profile_io:Arc<Semaphore>,core_read_epoch:Arc<AtomicU64>}
impl Default for HostContexts{
    fn default()->Self{let(window_generation,_)=watch::channel(None);Self{owner:Uuid::new_v4(),state:Arc::new(Mutex::new(State{sequence:0,window:None,session:None,live:live_target::LiveState::default(),observations:pi_selection::ObservationSlots::default(),settings:settings_surface::SettingsSurfaceState::default()})),window_generation,local_profile_transition:Arc::new(AsyncMutex::new(())),local_profile_io:Arc::new(Semaphore::new(1)),core_read_epoch:Arc::new(AtomicU64::new(1))}}
}
impl HostContexts{
    fn next(s:&mut State)->Result<u64>{s.sequence=s.sequence.checked_add(1).ok_or(Error::Internal)?;Ok(s.sequence)}
    fn open_window(&self)->Result<WindowGeneration>{
        let mut s=self.state.lock().map_err(|_|Error::Internal)?;
        if s.window.is_some(){return Err(Error::Conflict)}
        let id=WindowGeneration{owner:self.owner,sequence:Self::next(&mut s)?,nonce:Uuid::new_v4()};
        s.window=Some(id);let _=self.window_generation.send_replace(Some(id.nonce));Ok(id)
    }
    /// Called only from genuine native setup, not an IPC route. Each
    /// per-window event closure captures its own generation.
    pub(crate) fn attach_main_window(&self,window:&WebviewWindow){
        if window.label()!="main"{return}
        let Ok(id)=self.open_window()else{return};
        let state=self.clone();
        window.on_window_event(move|event|{
            if matches!(event,WindowEvent::Destroyed){let _=state.retire_window(id);}
        });
    }
    #[cfg(test)]
    pub(super) fn fixture_open_window(&self)->WindowGeneration{self.open_window().unwrap()}
    pub(super) fn current_window(&self)->Option<WindowGeneration>{self.state.lock().ok()?.window}
    /// Native observer only. A coalesced watch value is sufficient because
    /// an actor must reconcile against the current generation, never replay
    /// stale Destroyed events or trust a renderer-supplied window ID.
    pub(super) fn watch_window_generation(&self)->watch::Receiver<Option<Uuid>>{self.window_generation.subscribe()}
    /// Orders the actual native Developer Mode mutation and metadata receipt
    /// commits. Never hold this gate across a picker, Git or profile file scan.
    pub(crate) async fn lock_local_profile_transition(&self)->OwnedMutexGuard<()>{Arc::clone(&self.local_profile_transition).lock_owned().await}
    /// One blocking profile scan per host. A timed-out OS read retains this
    /// slot until the worker actually returns; repeated UI requests cannot
    /// spawn unlimited orphaned reads or create authority.
    pub(super) fn try_local_profile_io(&self)->Option<OwnedSemaphorePermit>{Arc::clone(&self.local_profile_io).try_acquire_owned().ok()}
    /// Actual Store Developer Mode transitions retire all in-flight Core
    /// metadata decisions even if the mode later returns to enabled.
    pub(crate) fn retire_core_reads(&self){
        let mut current=self.core_read_epoch.load(Ordering::Acquire);
        while let Some(next)=current.checked_add(1){
            match self.core_read_epoch.compare_exchange_weak(current,next,Ordering::AcqRel,Ordering::Acquire){
                Ok(_)=>return,
                Err(observed)=>current=observed,
            }
        }
    }
    pub(super) fn core_read_epoch(&self)->Option<u64>{
        let v=self.core_read_epoch.load(Ordering::Acquire);(v!=u64::MAX).then_some(v)
    }
    /// Owner-first lock ordering for bounded native commit work. No nested
    /// host lookup, UI, provider I/O or async operation inside action.
    pub(super) fn with_window_generation<T>(&self,expected:WindowGeneration,action:impl FnOnce()->T)->Option<T>{
        let state=self.state.lock().ok()?;
        if state.window!=Some(expected){return None}
        let result=action();drop(state);Some(result)
    }
    fn retire_window(&self,id:WindowGeneration)->Result<()>{
        let mut s=self.state.lock().map_err(|_|Error::Internal)?;
        if s.window!=Some(id){return Err(Error::Stale)}
        s.session=None;s.window=None;s.live=live_target::LiveState::default();s.observations=pi_selection::ObservationSlots::default();s.settings=settings_surface::SettingsSurfaceState::default();
        let _=self.window_generation.send_replace(None);Ok(())
    }
    fn verify_seed(seed:&NativeSessionSeed,lease:&mut LaunchReadiness,now:Instant)->Result<()>{
        if !seed.scope.valid()||seed.scope.context.worktree().is_none()||
            [seed.selection,seed.instance,seed.connection,seed.account,seed.session].iter().any(Uuid::is_nil)||
            seed.selection!=lease.selected.id{return Err(Error::Denied)}
        // Accept only the existing read-only selection checkpoint. This
        // is not provider verification; a future readiness variant must
        // not silently widen native session authority.
        match lease.check(&seed.scope,now){
            Ok(super::ExternalReadiness::VersionProfileUnverified)=>Ok(()),
            Ok(_)=>Err(Error::Denied),
            Err(_)=>Err(Error::Stale),
        }
    }
    fn begin(&self,window:WindowGeneration,seed:NativeSessionSeed,lease:&mut LaunchReadiness,now:Instant)->Result<SessionGeneration>{
        Self::verify_seed(&seed,lease,now)?;
        let mut s=self.state.lock().map_err(|_|Error::Internal)?;
        if s.window!=Some(window){return Err(Error::Stale)}
        if s.session.is_some(){return Err(Error::Conflict)}
        let generation=SessionGeneration{window,sequence:Self::next(&mut s)?,nonce:Uuid::new_v4()};
        s.session=Some(Session{generation,seed});Ok(generation)
    }
    // Metadata verification only, no action authorization or callback.
    fn current(&self,generation:SessionGeneration,expected:&NativeSessionSeed,lease:&mut LaunchReadiness,now:Instant)->Result<()>{
        Self::verify_seed(expected,lease,now)?;
        let s=self.state.lock().map_err(|_|Error::Internal)?;
        if s.window!=Some(generation.window){return Err(Error::Stale)}
        let active=s.session.as_ref().filter(|v|v.generation==generation).ok_or(Error::Stale)?;
        if &active.seed!=expected{return Err(Error::Denied)}
        Ok(())
    }
    fn retire_session(&self,generation:SessionGeneration)->Result<()>{
        let mut s=self.state.lock().map_err(|_|Error::Internal)?;
        if s.session.as_ref().is_none_or(|v|v.generation!=generation){return Err(Error::Stale)}
        s.session=None;Ok(())
    }
}
#[cfg(test)]
mod tests{
    #[test]
    fn native_owner_first_claim_refuses_retired_generation_without_callback(){
        let host=HostContexts::default();let old=host.open_window().unwrap();
        assert_eq!(host.with_window_generation(old,||11),Some(11));
        host.retire_window(old).unwrap();let new=host.open_window().unwrap();
        assert_eq!(host.with_window_generation(old,||panic!("retired owner cannot claim")),None::<()>);
        assert_eq!(host.with_window_generation(new,||22),Some(22));
    }

    use super::*;
    use super::super::{Provider,SelectedExecutable,tests::{fixture,consent}};
    fn selection()->(tempfile::TempDir,LaunchReadiness,NativeSessionSeed){
        let (tmp,picker)=fixture(Provider::OpenCode);let scope=picker.scope.clone();
        let selected=SelectedExecutable::capture(picker).unwrap();let now=Instant::now();
        let seed=NativeSessionSeed{scope,selection:selected.id,instance:Uuid::new_v4(),
            connection:Uuid::new_v4(),account:Uuid::new_v4(),session:Uuid::new_v4()};
        let approval=consent(&selected,now);let lease=selected.approve(approval,now).unwrap();
        (tmp,lease,seed)
    }
    fn copy(s:&NativeSessionSeed)->NativeSessionSeed{NativeSessionSeed{scope:s.scope.clone(),selection:s.selection,
        instance:s.instance,connection:s.connection,account:s.account,session:s.session}}
    #[test]
    fn native_core_read_epoch_irrevocably_invalidates_pending_developer_mode_decisions(){
        let host=HostContexts::default();
        let first=host.core_read_epoch().unwrap();
        host.retire_core_reads();
        let next=host.core_read_epoch().unwrap();
        assert_ne!(first,next);
        host.retire_core_reads();
        assert_ne!(next,host.core_read_epoch().unwrap());
        host.core_read_epoch.store(u64::MAX,Ordering::Release);
        host.retire_core_reads();assert!(host.core_read_epoch().is_none());
    }
    #[test]
    fn native_host_context_window_destroyed_stale_and_foreign_generation_denied(){
        let h=HostContexts::default();let first=h.open_window().unwrap();
        assert!(matches!(h.open_window(),Err(Error::Conflict)));
        let foreign=HostContexts::default().open_window().unwrap();
        assert_eq!(h.retire_window(foreign),Err(Error::Stale));
        h.retire_window(first).unwrap();let next=h.open_window().unwrap();
        assert!(first!=next);assert_eq!(h.retire_window(first),Err(Error::Stale));
        h.retire_window(next).unwrap();
    }
    #[tokio::test]
    async fn native_window_watch_tracks_only_current_exact_generation(){
        let host=HostContexts::default();let mut observer=host.watch_window_generation();
        assert_eq!(*observer.borrow_and_update(),None);
        let first=host.open_window().unwrap();observer.changed().await.unwrap();
        assert_eq!(*observer.borrow_and_update(),Some(first.nonce));
        let foreign=HostContexts::default().open_window().unwrap();
        assert_eq!(host.retire_window(foreign),Err(Error::Stale));assert!(!observer.has_changed().unwrap());
        host.retire_window(first).unwrap();let next=host.open_window().unwrap();
        observer.changed().await.unwrap();assert_eq!(*observer.borrow_and_update(),Some(next.nonce));
        assert_eq!(host.retire_window(first),Err(Error::Stale));assert!(!observer.has_changed().unwrap());
        host.retire_window(next).unwrap();observer.changed().await.unwrap();assert_eq!(*observer.borrow_and_update(),None);
    }
    #[test]
    fn native_host_context_session_requires_exact_selection_and_retirement(){
        let h=HostContexts::default();let w=h.open_window().unwrap();
        let (_tmp,mut lease,seed)=selection();let now=Instant::now();
        let g=h.begin(w,copy(&seed),&mut lease,now).unwrap();
        assert!(h.current(g,&seed,&mut lease,now).is_ok());
        let mut foreign=copy(&seed);foreign.account=Uuid::new_v4();
        assert_eq!(h.current(g,&foreign,&mut lease,now),Err(Error::Denied));
        assert!(matches!(h.begin(w,copy(&seed),&mut lease,now),Err(Error::Conflict)));
        let (_other,mut other_lease,_)=selection();
        assert_eq!(h.current(g,&seed,&mut other_lease,now),Err(Error::Denied));
        h.retire_session(g).unwrap();let successor=h.begin(w,copy(&seed),&mut lease,now).unwrap();
        assert!(g!=successor);assert_eq!(h.retire_session(g),Err(Error::Stale));
        assert_eq!(h.current(g,&seed,&mut lease,now),Err(Error::Stale));
        h.retire_window(w).unwrap();assert_eq!(h.current(successor,&seed,&mut lease,now),Err(Error::Stale));
    }
}

#[cfg(feature="native-companion-fixture")]
pub(super) struct FixtureSession{
    host:HostContexts,generation:SessionGeneration,seed:NativeSessionSeed,
}
#[cfg(feature="native-companion-fixture")]
impl FixtureSession{
    // Actual host-owned fixture scope, no caller/renderer IDs. Only the
    // dedicated binary can create this, after captured exact fixed ELF.
    pub(super) fn begin(host:&HostContexts,lease:&mut LaunchReadiness,now:Instant)->Result<Self>{
        let window=host.current_window().ok_or(Error::Stale)?;
        let seed=NativeSessionSeed{scope:lease.selected.scope.clone(),selection:lease.selected.id,
            instance:Uuid::new_v4(),connection:Uuid::new_v4(),account:Uuid::new_v4(),session:Uuid::new_v4()};
        let copy=NativeSessionSeed{scope:seed.scope.clone(),selection:seed.selection,instance:seed.instance,
            connection:seed.connection,account:seed.account,session:seed.session};
        let generation=host.begin(window,copy,lease,now)?;
        Ok(Self{host:host.clone(),generation,seed})
    }
    pub(super) fn current_context(&self,requested:Vec<String>)->Result<super::native_approval::external_slot::NativeContext>{
        let s=self.host.state.lock().map_err(|_|Error::Internal)?;
        if s.window!=Some(self.generation.window)||s.session.as_ref().is_none_or(|a|a.generation!=self.generation||a.seed!=self.seed){
            return Err(Error::Stale)
        }
        Ok(super::native_approval::external_slot::NativeContext::native_fixture(
            self.seed.scope.clone(),self.seed.instance,self.seed.connection,self.seed.account,self.seed.session,
            self.generation.window.nonce,requested))
    }
}
#[cfg(feature="native-companion-fixture")]
impl Drop for FixtureSession{fn drop(&mut self){let _=self.host.retire_session(self.generation);}}
