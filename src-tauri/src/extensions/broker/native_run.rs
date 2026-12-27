//! Passive host-only run authority. No Tauri IPC, worker, executable, provider
//! sender or legacy cancel registry is connected. See native-run.md.
use super::{opaque_label, ContextId, InstanceId, VerifiedContext};
use ring::digest;
use std::{
    collections::HashMap,
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex, MutexGuard},
    time::{Duration, Instant},
};
use uuid::Uuid;

const MAX_RUNS: usize = 32;
const MAX_RUN_LIFETIME: Duration = Duration::from_secs(3600);
const MAX_ACTION_LIFETIME: Duration = Duration::from_secs(60);
const MAX_DRAFT: usize = 64 * 1024;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RunError { Denied, Stale, Invalid, Conflict, Limit, Internal }
type Result<T> = std::result::Result<T, RunError>;

/// Native-generated opaque token. No guest or wire parser. Sequence is never
/// recycled within its registry, even in the event of a random nonce collision.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) struct RunHandle { registry: Uuid, sequence: u64, nonce: Uuid }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Provider { Codex, Claude, OpenCode, Pi, Python }

/// Immutable trusted Core labels, NOT stable OS-file identity proof.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct RunBinding {
    instance: InstanceId,
    context: ContextId,
    scope: VerifiedContext,
    provider: Provider,
    connection: String,
    legacy_session: String,
    run_ref: String,
}
impl RunBinding {
    pub(crate) fn verified(instance: InstanceId, context: ContextId, scope: VerifiedContext,
        provider: Provider, connection: String, legacy_session: String, run_ref: String) -> Result<Self> {
        if scope.worktree().is_none() || !opaque_label(&connection) ||
            !opaque_label(&legacy_session) || !opaque_label(&run_ref) {
            return Err(RunError::Invalid);
        }
        Ok(Self { instance, context, scope, provider, connection, legacy_session, run_ref })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct Controls { pub(crate) cancel: bool, pub(crate) steer: bool }
struct Signal { cancel_requested: AtomicBool }
struct Entry { binding: RunBinding, controls: Controls, expires: Instant, signal: Arc<Signal>, turn: Option<String> }
struct State { sequence: u64, entries: HashMap<RunHandle, Entry> }

/// No alias map or tombstones keyed by reusable legacy session IDs.
pub(crate) struct RunRegistry { namespace: Uuid, state: Mutex<State> }

/// Native lifecycle lease; non-cloneable and never serialized.
pub(crate) struct Registration<'a> {
    registry: &'a RunRegistry, handle: RunHandle, binding: RunBinding, signal: Arc<Signal>,
}
impl Registration<'_> {
    pub(crate) fn handle(&self) -> RunHandle { self.handle }
    pub(crate) fn cancel_requested(&self) -> bool { self.signal.cancel_requested.load(Ordering::Acquire) }
}
impl Drop for Registration<'_> {
    fn drop(&mut self) { self.registry.remove_owned(self); }
}

#[derive(Debug, PartialEq, Eq)]
enum Action { Cancel, Steer { turn: String, draft: [u8; 32] } }
/// Affine host approval: private fields, no Clone/Deserialize, consumed by
/// value even on failure. Host consent UX remains a caller responsibility.
pub(crate) struct ActionApproval { handle: RunHandle, binding: RunBinding, action: Action, expires: Instant }
/// Contract lookup only; NOT sent, acknowledged, or delivered to provider.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct SteerLookup { handle: RunHandle, turn: String, draft: [u8; 32] }

fn draft_digest(draft: &str) -> Result<[u8; 32]> {
    if draft.trim().is_empty() || draft.len() > MAX_DRAFT { return Err(RunError::Invalid); }
    digest::digest(&digest::SHA256, draft.as_bytes()).as_ref().try_into().map_err(|_| RunError::Internal)
}

impl RunRegistry {
    pub(crate) fn new() -> Self {
        Self { namespace: Uuid::new_v4(), state: Mutex::new(State { sequence: 0, entries: HashMap::new() }) }
    }
    fn lock(&self) -> Result<MutexGuard<'_, State>> { self.state.lock().map_err(|_| RunError::Internal) }
    pub(crate) fn register(&self, binding: RunBinding, controls: Controls, lifetime: Duration,
        consent: bool) -> Result<Registration<'_>> {
        self.register_with_nonce(binding, controls, lifetime, consent, Uuid::new_v4())
    }
    /// Host-only passive generation. No native control may be approved.
    pub(super) fn register_passive(&self,binding:RunBinding,lifetime:Duration,consent:bool)->Result<Registration<'_>>{
        self.register_inner(binding,Controls{cancel:false,steer:false},lifetime,consent,Uuid::new_v4(),true)
    }
    // Private nonce parameter permits deterministic forced collision tests.
    fn register_with_nonce(&self, binding: RunBinding, controls: Controls, lifetime: Duration,
        consent: bool, nonce: Uuid) -> Result<Registration<'_>> {
        self.register_inner(binding,controls,lifetime,consent,nonce,false)
    }
    fn register_inner(&self,binding:RunBinding,controls:Controls,lifetime:Duration,consent:bool,nonce:Uuid,passive:bool)->Result<Registration<'_>>{
        if !consent { return Err(RunError::Denied); }
        if lifetime.is_zero() || lifetime > MAX_RUN_LIFETIME ||
            (passive && (controls.cancel || controls.steer)) ||
            (!passive && ((!controls.cancel && !controls.steer) || !matches!(binding.provider,Provider::Codex|Provider::Claude))) ||
            (controls.steer && binding.provider != Provider::Codex) { return Err(RunError::Invalid); }
        let mut state = self.lock()?;
        let now = Instant::now();
        let expires = now.checked_add(lifetime).ok_or(RunError::Invalid)?;
        // Expiry revokes optional authority without killing the ordinary run.
        state.entries.retain(|_, entry| entry.expires > now);
        if state.entries.values().any(|entry| entry.binding == binding) { return Err(RunError::Conflict); }
        if state.entries.len() >= MAX_RUNS { return Err(RunError::Limit); }
        state.sequence = state.sequence.checked_add(1).ok_or(RunError::Limit)?;
        let handle = RunHandle { registry: self.namespace, sequence: state.sequence, nonce };
        if state.entries.contains_key(&handle) { return Err(RunError::Conflict); }
        let signal = Arc::new(Signal { cancel_requested: AtomicBool::new(false) });
        state.entries.insert(handle, Entry { binding: binding.clone(), controls, expires,
            signal: Arc::clone(&signal), turn: None });
        Ok(Registration { registry: self, handle, binding, signal })
    }
    fn exact<'a>(&self, state: &'a mut State, handle: RunHandle, binding: &RunBinding) -> Result<&'a mut Entry> {
        if handle.registry != self.namespace { return Err(RunError::Denied); }
        let entry = state.entries.get_mut(&handle).ok_or(RunError::Stale)?;
        if &entry.binding != binding { return Err(RunError::Denied); }
        if entry.expires <= Instant::now() { return Err(RunError::Stale); }
        Ok(entry)
    }
    fn owned<'a>(&self, state: &'a mut State, lease: &Registration<'_>) -> Result<&'a mut Entry> {
        if !std::ptr::eq(self, lease.registry) { return Err(RunError::Denied); }
        let entry = self.exact(state, lease.handle, &lease.binding)?;
        if !Arc::ptr_eq(&entry.signal, &lease.signal) { return Err(RunError::Denied); }
        Ok(entry)
    }
    fn active(entry: &Entry) -> Result<()> {
        if entry.signal.cancel_requested.load(Ordering::Acquire) { Err(RunError::Stale) } else { Ok(()) }
    }
    pub(crate) fn bind_turn(&self, lease: &Registration<'_>, turn: &str) -> Result<()> {
        if !opaque_label(turn) { return Err(RunError::Invalid); }
        let mut state = self.lock()?;
        let entry = self.owned(&mut state, lease)?;
        Self::active(entry)?;
        if !entry.controls.steer { return Err(RunError::Denied); }
        match &entry.turn {
            Some(existing) if existing != turn => Err(RunError::Conflict),
            Some(_) => Ok(()),
            None => { entry.turn = Some(turn.to_owned()); Ok(()) }
        }
    }
    fn allowed(entry: &Entry, action: &Action) -> Result<()> {
        Self::active(entry)?;
        match action {
            Action::Cancel if entry.controls.cancel => Ok(()),
            Action::Steer { turn, .. } if entry.controls.steer && entry.turn.as_deref() == Some(turn.as_str()) => Ok(()),
            _ => Err(RunError::Denied),
        }
    }
    fn approve(&self, handle: RunHandle, binding: &RunBinding, action: Action,
        lifetime: Duration, consent: bool) -> Result<ActionApproval> {
        if !consent { return Err(RunError::Denied); }
        if lifetime.is_zero() || lifetime > MAX_ACTION_LIFETIME { return Err(RunError::Invalid); }
        let mut state = self.lock()?;
        let entry = self.exact(&mut state, handle, binding)?;
        Self::allowed(entry, &action)?;
        let expires = Instant::now().checked_add(lifetime).ok_or(RunError::Invalid)?.min(entry.expires);
        Ok(ActionApproval { handle, binding: entry.binding.clone(), action, expires })
    }
    pub(crate) fn approve_cancel(&self, handle: RunHandle, binding: &RunBinding,
        lifetime: Duration, consent: bool) -> Result<ActionApproval> {
        self.approve(handle, binding, Action::Cancel, lifetime, consent)
    }
    pub(crate) fn approve_steer(&self, handle: RunHandle, binding: &RunBinding, expected_turn: &str,
        draft: &str, lifetime: Duration, consent: bool) -> Result<ActionApproval> {
        if !opaque_label(expected_turn) { return Err(RunError::Invalid); }
        self.approve(handle, binding, Action::Steer { turn: expected_turn.to_owned(), draft: draft_digest(draft)? },
            lifetime, consent)
    }
    /// Exact atomic signal. No tombstone or legacy lookup. Signal is not native completion.
    pub(crate) fn cancel(&self, approval: ActionApproval) -> Result<()> {
        let mut state = self.lock()?;
        let entry = self.exact(&mut state, approval.handle, &approval.binding)?;
        if approval.expires <= Instant::now() { return Err(RunError::Stale); }
        if approval.action != Action::Cancel { return Err(RunError::Denied); }
        Self::allowed(entry, &approval.action)?;
        entry.signal.cancel_requested.store(true, Ordering::Release);
        Ok(())
    }
    /// Exact atomic lookup only. No sender, queue or actual provider authority;
    /// future delivery must be checked atomically at its real native boundary.
    pub(crate) fn steer_lookup(&self, approval: ActionApproval, draft: &str) -> Result<SteerLookup> {
        let presented = draft_digest(draft)?;
        let mut state = self.lock()?;
        let entry = self.exact(&mut state, approval.handle, &approval.binding)?;
        if approval.expires <= Instant::now() { return Err(RunError::Stale); }
        Self::allowed(entry, &approval.action)?;
        match approval.action {
            Action::Steer { turn, draft } if draft == presented => Ok(SteerLookup { handle: approval.handle, turn, draft }),
            _ => Err(RunError::Denied),
        }
    }
    /// Late event gate only, not an asynchronous publication authorization.
    pub(crate) fn accept_event(&self, lease: &Registration<'_>, expected_turn: Option<&str>) -> Result<()> {
        let mut state = self.lock()?;
        let entry = self.owned(&mut state, lease)?;
        Self::active(entry)?;
        if entry.turn.as_deref() != expected_turn { return Err(RunError::Denied); }
        Ok(())
    }
    pub(crate) fn complete(&self, lease: &Registration<'_>) -> Result<()> {
        let mut state = self.lock()?;
        self.owned(&mut state, lease)?;
        state.entries.remove(&lease.handle);
        Ok(())
    }
    pub(crate) fn revoke(&self, handle: RunHandle, binding: &RunBinding) -> Result<()> {
        let mut state = self.lock()?;
        self.exact(&mut state, handle, binding)?;
        state.entries.remove(&handle);
        Ok(())
    }
    pub(crate) fn revoke_context(&self, instance: InstanceId, context: ContextId, generation: u64) -> Result<()> {
        let mut state = self.lock()?;
        state.entries.retain(|_, entry| entry.binding.instance != instance ||
            entry.binding.context != context || entry.binding.scope.generation() != generation);
        Ok(())
    }
    fn remove_owned(&self, lease: &Registration<'_>) {
        // Poisoned registry fails closed. Never recover it for publication.
        if let Ok(mut state) = self.lock() {
            if state.entries.get(&lease.handle).is_some_and(|entry|
                entry.binding == lease.binding && Arc::ptr_eq(&entry.signal, &lease.signal)) {
                state.entries.remove(&lease.handle);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{sync::Barrier, thread};
    const LIVE: Duration = Duration::from_secs(30);
    const BOTH: Controls = Controls { cancel: true, steer: true };
    fn binding(instance: InstanceId, context: ContextId, generation: u64, run: &str) -> RunBinding {
        RunBinding::verified(instance, context, VerifiedContext::verified("repo-A".into(),
            Some("worktree-A".into()), None, "a".repeat(40), "b".repeat(40), generation).unwrap(),
            Provider::Codex, "connection-A".into(), "shared-legacy-session".into(), run.into()).unwrap()
    }
    fn fixture(generation: u64, run: &str) -> RunBinding {
        binding(InstanceId::mint(), ContextId::mint(), generation, run)
    }
    fn cancel_approval(registry: &RunRegistry, lease: &Registration<'_>) -> ActionApproval {
        registry.approve_cancel(lease.handle(), &lease.binding, LIVE, true).unwrap()
    }

    #[test]
    fn passive_generation_grants_no_native_control_and_never_crosses_provider(){
        let registry=RunRegistry::new();
        let scope=VerifiedContext::verified("repo".into(),Some("checkout".into()),None,
            "a".repeat(40),"b".repeat(40),1).unwrap();
        for provider in [Provider::OpenCode,Provider::Pi,Provider::Python]{
            let binding=RunBinding::verified(InstanceId::mint(),ContextId::mint(),scope.clone(),
                provider,"connection".into(),"session".into(),"run".into()).unwrap();
            assert!(registry.register(binding.clone(),BOTH,LIVE,true).is_err());
            assert!(registry.register_passive(binding.clone(),LIVE,false).is_err());
            let lease=registry.register_passive(binding.clone(),LIVE,true).unwrap();
            assert!(registry.accept_event(&lease,None).is_ok());
            assert!(registry.approve_cancel(lease.handle(),&binding,LIVE,true).is_err());
            assert!(registry.bind_turn(&lease,"turn").is_err());
            assert!(registry.approve_steer(lease.handle(),&binding,"turn","draft",LIVE,true).is_err());
            registry.complete(&lease).unwrap();
            assert!(registry.accept_event(&lease,None).is_err());
        }
    }
    #[test]
    fn nonce_collision_and_duplicate_session_never_alias_native_generation() {
        let r = RunRegistry::new();
        let a = fixture(1, "run-A");
        let b = binding(a.instance, a.context, 2, "run-B");
        let nonce = Uuid::nil();
        let old = r.register_with_nonce(a.clone(), BOTH, LIVE, true, nonce).unwrap();
        assert_eq!(r.register_with_nonce(a, BOTH, LIVE, true, nonce).err(), Some(RunError::Conflict));
        let next = r.register_with_nonce(b, BOTH, LIVE, true, nonce).unwrap();
        assert_eq!(old.handle.nonce, next.handle.nonce);
        assert_ne!(old.handle(), next.handle());
        assert_eq!(old.binding.legacy_session, next.binding.legacy_session);
        assert_ne!(old.binding.scope.generation(), next.binding.scope.generation());
        r.cancel(cancel_approval(&r, &old)).unwrap();
        assert!(old.cancel_requested());
        assert!(!next.cancel_requested());
        assert_eq!(r.accept_event(&old, None), Err(RunError::Stale));
        assert_eq!(r.accept_event(&next, None), Ok(()));
    }

    #[test]
    fn unknown_foreign_wrong_scope_never_create_tombstones() {
        let r = RunRegistry::new();
        let alien = RunRegistry::new();
        let a = fixture(1, "run-A");
        let old = r.register(a.clone(), BOTH, LIVE, true).unwrap();
        let foreign = alien.register(a.clone(), BOTH, LIVE, true).unwrap();
        let unknown = RunHandle { registry: r.namespace, sequence: 0, nonce: Uuid::nil() };
        assert_eq!(r.approve_cancel(unknown, &a, LIVE, true).err(), Some(RunError::Stale));
        assert_eq!(r.approve_cancel(foreign.handle(), &a, LIVE, true).err(), Some(RunError::Denied));
        for wrong in [binding(InstanceId::mint(), a.context, 1, "run-A"),
            binding(a.instance, ContextId::mint(), 1, "run-A"),
            binding(a.instance, a.context, 2, "run-A"),
            binding(a.instance, a.context, 1, "foreign-run")] {
            assert_eq!(r.approve_cancel(old.handle(), &wrong, LIVE, true).err(), Some(RunError::Denied));
            assert_eq!(r.revoke(old.handle(), &wrong), Err(RunError::Denied));
        }
        assert_eq!(r.cancel(cancel_approval(&alien, &foreign)), Err(RunError::Denied));
        assert_eq!(r.accept_event(&foreign, None), Err(RunError::Denied));
        assert_eq!(r.lock().unwrap().entries.len(), 1);
        assert!(!old.cancel_requested());
        assert!(!foreign.cancel_requested());
    }

    #[test]
    fn steer_checks_exact_turn_capability_consent_and_draft() {
        let r = RunRegistry::new();
        let a = fixture(1, "run-A");
        let lease = r.register(a.clone(), BOTH, LIVE, true).unwrap();
        let approve = |turn: &str, draft: &str| r.approve_steer(lease.handle(), &a, turn, draft, LIVE, true);
        assert_eq!(approve("turn-A", "draft").err(), Some(RunError::Denied));
        r.bind_turn(&lease, "turn-A").unwrap();
        assert_eq!(r.bind_turn(&lease, "turn-B"), Err(RunError::Conflict));
        assert_eq!(r.accept_event(&lease, Some("turn-B")), Err(RunError::Denied));
        assert_eq!(r.accept_event(&lease, Some("turn-A")), Ok(()));
        assert_eq!(approve("turn-B", "draft").err(), Some(RunError::Denied));
        assert_eq!(r.approve_steer(lease.handle(), &a, "turn-A", "draft", LIVE, false).err(), Some(RunError::Denied));
        assert_eq!(approve("turn-A", " ").err(), Some(RunError::Invalid));
        assert_eq!(approve("turn-A", &"x".repeat(MAX_DRAFT+1)).err(), Some(RunError::Invalid));
        assert_eq!(r.steer_lookup(approve("turn-A", "draft").unwrap(), "other"), Err(RunError::Denied));
        assert_eq!(r.steer_lookup(cancel_approval(&r, &lease), "draft"), Err(RunError::Denied));
        assert_eq!(r.cancel(approve("turn-A", "draft").unwrap()), Err(RunError::Denied));
        let lookup = r.steer_lookup(approve("turn-A", "draft").unwrap(), "draft").unwrap();
        assert_eq!(lookup.handle, lease.handle());
        assert_eq!(lookup.turn, "turn-A");
        assert_eq!(lookup.draft, draft_digest("draft").unwrap());
        let late = approve("turn-A", "later").unwrap();
        r.cancel(cancel_approval(&r, &lease)).unwrap();
        assert_eq!(r.steer_lookup(late, "later"), Err(RunError::Stale));
        assert_eq!(r.accept_event(&lease, Some("turn-A")), Err(RunError::Stale));
        r.complete(&lease).unwrap();
    }

    #[test]
    fn expiry_and_capability_rechecked_at_use_and_event_boundary() {
        let r = RunRegistry::new();
        let mut a = fixture(1, "run-A"); a.provider = Provider::Claude;
        assert_eq!(r.register(a.clone(), BOTH, LIVE, true).err(), Some(RunError::Invalid));
        assert_eq!(r.register(a.clone(), BOTH, LIVE, false).err(), Some(RunError::Denied));
        let only_cancel = Controls { cancel: true, steer: false };
        let old = r.register(a.clone(), only_cancel, LIVE, true).unwrap();
        assert_eq!(r.bind_turn(&old, "turn"), Err(RunError::Denied));
        let mut expired = cancel_approval(&r, &old); expired.expires = Instant::now();
        assert_eq!(r.cancel(expired), Err(RunError::Stale));
        let fresh = cancel_approval(&r, &old);
        // Deterministic deadline crossing, no sleeps.
        r.lock().unwrap().entries.get_mut(&old.handle()).unwrap().expires = Instant::now();
        assert_eq!(r.cancel(fresh), Err(RunError::Stale));
        assert_eq!(r.accept_event(&old, None), Err(RunError::Stale));
        assert!(!old.cancel_requested());
        let next = r.register(a, only_cancel, LIVE, true).unwrap();
        assert_ne!(old.handle(), next.handle());
        drop(old);
        assert_eq!(r.accept_event(&next, None), Ok(()));
    }

    #[test]
    fn terminal_revoke_and_old_raii_cannot_remove_successor() {
        let r = RunRegistry::new();
        let a = fixture(1, "run-A");
        let old = r.register(a.clone(), BOTH, LIVE, true).unwrap();
        let late = cancel_approval(&r, &old);
        r.bind_turn(&old, "old-turn").unwrap();
        r.complete(&old).unwrap();
        let next = r.register(binding(a.instance, a.context, 2, "run-B"), BOTH, LIVE, true).unwrap();
        assert_eq!(r.cancel(late), Err(RunError::Stale));
        assert_eq!(r.accept_event(&old, Some("old-turn")), Err(RunError::Stale));
        assert_eq!(r.complete(&old), Err(RunError::Stale));
        drop(old);
        assert_eq!(r.accept_event(&next, None), Ok(()));
        let later = cancel_approval(&r, &next);
        r.revoke_context(a.instance, a.context, 1).unwrap();
        assert_eq!(r.accept_event(&next, None), Ok(()));
        r.revoke_context(a.instance, a.context, 2).unwrap();
        assert_eq!(r.cancel(later), Err(RunError::Stale));
        assert_eq!(r.accept_event(&next, None), Err(RunError::Stale));
        assert!(!next.cancel_requested());
        assert_eq!(r.lock().unwrap().entries.len(), 0);
        let another = r.register(a.clone(), BOTH, LIVE, true).unwrap();
        r.revoke(another.handle(), &a).unwrap();
        assert_eq!(r.accept_event(&another, None), Err(RunError::Stale));
    }

    #[test]
    fn threaded_cancel_completion_linearize_without_cross_generation_signal() {
        let r = RunRegistry::new();
        for i in 1..=32 {
            let a = fixture(i, "run-A");
            let old = r.register(a.clone(), BOTH, LIVE, true).unwrap();
            let approval = cancel_approval(&r, &old);
            let barrier = Barrier::new(2);
            let (cancelled, completed) = thread::scope(|scope| {
                let start = &barrier;
                let registry = &r;
                let cancel = scope.spawn(move || { start.wait(); registry.cancel(approval) });
                let complete = scope.spawn(|| { barrier.wait(); r.complete(&old) });
                (cancel.join().unwrap(), complete.join().unwrap())
            });
            assert_eq!(completed, Ok(()));
            assert!(matches!(cancelled, Ok(()) | Err(RunError::Stale)));
            assert_eq!(old.cancel_requested(), cancelled.is_ok());
            let next = r.register(binding(a.instance, a.context, i+1, "run-B"), BOTH, LIVE, true).unwrap();
            assert_eq!(r.accept_event(&old, None), Err(RunError::Stale));
            drop(old);
            assert_eq!(r.accept_event(&next, None), Ok(()));
            assert!(!next.cancel_requested());
            r.complete(&next).unwrap();
        }
        assert_eq!(r.lock().unwrap().entries.len(), 0);
    }

    #[test]
    fn entries_and_counter_bounded_fail_closed() {
        let r = RunRegistry::new();
        let leases: Vec<_> = (0..MAX_RUNS).map(|i|
            r.register(fixture((i+1) as u64, "run-A"), BOTH, LIVE, true).unwrap()).collect();
        assert_eq!(r.register(fixture(1, "overflow"), BOTH, LIVE, true).err(), Some(RunError::Limit));
        drop(leases);
        assert_eq!(r.lock().unwrap().entries.len(), 0);
        r.lock().unwrap().sequence = u64::MAX;
        assert_eq!(r.register(fixture(1, "counter"), BOTH, LIVE, true).err(), Some(RunError::Limit));
        assert_eq!(r.lock().unwrap().entries.len(), 0);
    }
}
