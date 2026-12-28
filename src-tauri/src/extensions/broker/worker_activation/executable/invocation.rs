//! Native-owned invocation orchestration for an immutable, zero-import Component.
//! No IPC/renderer adapter, process creation, disk installation, or grant issuer.
use super::*;

/// This is a native request, not an executable path, argv, or guest capability.
/// The context and bounded input must ultimately be supplied by the authoritative
/// native target resolver, not a renderer or guest.
struct Intent {
    stamp: Stamp,
    scope: VerifiedContext,
    input: Box<[u8]>,
    session: Uuid,
    deadline: Instant,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::extensions::broker) enum InvocationDenied {
    InstalledIdentityUnavailable,
    InvalidInput,
    NativeConsentUnavailable,
    EnforcedWorkerUnavailable,
    Stale,
    State,
}
/// Affine grants are issued only by the future authoritative native consent
/// path. Neither a registry row nor a satisfied diagnostic can mint this grant.
struct ExactGrant {
    stamp: Stamp,
    scope: VerifiedContext,
    input_digest: [u8; 32],
    session: Uuid,
    deadline: Instant,
    consent: Consent,
}
/// Independent OS enforcement and authenticated worker launch receipt. No
/// production constructor; in particular no "is sandboxed" flag, executable
/// path, environment, PID, or platform feature probe is accepted.
struct EnforcedWorker {
    pins: WorkerPins,
    authority: PrivateLaunch,
}
fn observe(
    registry: &ExecutableRegistry,
    identity: &InstalledComponentIdentity,
    scope: VerifiedContext,
    input: &[u8],
    lifetime: Duration,
) -> std::result::Result<Intent, InvocationDenied> {
    if input.len() > MAX_CONTEXT_BYTES || lifetime.is_zero() || lifetime > MAX_LIFETIME {
        return Err(InvocationDenied::InvalidInput);
    }
    let stamp = registry.observe(identity).map_err(|_| InvocationDenied::InstalledIdentityUnavailable)?;
    let deadline = Instant::now().checked_add(lifetime).ok_or(InvocationDenied::InvalidInput)?;
    Ok(Intent { stamp, scope, input: input.into(), session: Uuid::new_v4(), deadline })
}

/// Production-facing preflight: performs exact installed-snapshot observation
/// and input validation, but MUST NOT infer consent or launch authority.
/// Until real native authorities exist it returns a denial on every OS,
/// including Linux with a successful reference OCI/runtime proof.
pub(in crate::extensions::broker) fn request_invocation(
    registry: &ExecutableRegistry,
    identity: &InstalledComponentIdentity,
    scope: VerifiedContext,
    input: &[u8],
    lifetime: Duration,
) -> InvocationDenied {
    match observe(registry, identity, scope, input, lifetime) {
        Err(denied) => denied,
        Ok(intent) => match begin(registry, intent, None, None) {
            Err(denied) => denied,
            // No grant issuer exists here; even an impossible success cannot
            // expose a frame, handle, or launch capability through preflight.
            Ok(_) => InvocationDenied::State,
        },
    }
}

/// Join the independent affine native grants before constructing the existing
/// bounded worker transaction; no parallel protocol or transport is introduced.
/// The immutable registry is checked again during prepare, atomically with
/// operation registration. Any later invalidation is signalled by the existing
/// OperationSignal. Only a future actual OS supervisor may take its frame.
fn begin<'a>(
    registry: &'a ExecutableRegistry,
    intent: Intent,
    grant: Option<ExactGrant>,
    worker: Option<EnforcedWorker>,
) -> std::result::Result<ExecutableOperation<'a>, InvocationDenied> {
    let grant = grant.ok_or(InvocationDenied::NativeConsentUnavailable)?;
    if !grant.consent.fixture_allowed() || grant.stamp != intent.stamp ||
        grant.scope != intent.scope || grant.session != intent.session ||
        grant.input_digest != sha(&intent.input) || grant.deadline != intent.deadline {
        return Err(InvocationDenied::NativeConsentUnavailable);
    }
    if Instant::now() >= intent.deadline {
        return Err(InvocationDenied::Stale);
    }
    let worker = worker.ok_or(InvocationDenied::EnforcedWorkerUnavailable)?;
    if !worker.authority.fixture_allowed() || !worker.pins.valid() {
        return Err(InvocationDenied::EnforcedWorkerUnavailable);
    }
    let key = SessionKey {
        session: intent.session,
        run: OperationKey {
            nonce: Uuid::new_v4(),
            wire: WireIdentity {
                run: *Uuid::new_v4().as_bytes(),
                generation: *Uuid::new_v4().as_bytes(),
                component: intent.stamp.identity.component_digest,
                input: grant.input_digest,
            },
        },
    };
    let approved = ApprovedOperation {
        stamp: intent.stamp.clone(),
        scope: intent.scope.clone(),
        key,
        input: intent.input,
        expires: intent.deadline,
        worker: worker.pins,
        consent: grant.consent,
    };
    let launch = ExecutableLaunch {
        key,
        stamp: intent.stamp,
        scope: intent.scope,
        pipe: Uuid::new_v4(),
        worker: worker.pins,
        authority: worker.authority,
    };
    prepare(registry, approved, launch).map_err(|error| match error {
        Error::Stale => InvocationDenied::Stale,
        Error::Denied if Instant::now() >= grant.deadline => InvocationDenied::Stale,
        _ => InvocationDenied::State,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::extensions::broker::component_snapshot::verified_executable_fixture;

    fn install(r: &ExecutableRegistry) -> Stamp {
        r.install(ApprovedInstall { snapshot: verified_executable_fixture(1, COMPONENT_MAGIC.to_vec()), authority: InstallAuthority::Fixture }).unwrap()
    }
    fn context(generation: u64) -> VerifiedContext {
        VerifiedContext::verified("repo-fixture".into(), Some("worktree-fixture".into()), None, "a".repeat(40), "b".repeat(40), generation).unwrap()
    }
    fn intent(r: &ExecutableRegistry, s: &Stamp) -> Intent {
        observe(r, &s.identity, context(1), b"fixed synthetic input", Duration::from_secs(5)).unwrap()
    }
    fn grant(i: &Intent) -> ExactGrant {
        ExactGrant { stamp: i.stamp.clone(), scope: i.scope.clone(), input_digest: sha(&i.input), session: i.session, deadline: i.deadline, consent: Consent::SyntheticFixture }
    }
    fn worker() -> EnforcedWorker {
        EnforcedWorker { pins: WorkerPins { worker_digest: sha(b"fixture worker"), deployment_digest: sha(b"fixture deployment") }, authority: PrivateLaunch::SyntheticFixture }
    }
    fn complete(o: &ExecutableOperation<'_>, output: &[u8]) -> ExecutableCompletion {
        let mut raw = Vec::from(RESPONSE_MAGIC.as_slice());
        o.key.run.wire.write(&mut raw);
        raw.push(0);
        raw.extend((output.len() as u32).to_be_bytes());
        raw.extend(output);
        ExecutableCompletion { key:o.key, pipe:o.pipe, worker:o.worker, raw, cleanup:TerminalCleanup::SyntheticReapedPrivatePipe }
    }

    #[test]
    fn invocation_production_preflight_never_grants_installed_fixture() {
        let r=ExecutableRegistry::new();
        let s=install(&r);
        assert_eq!(request_invocation(&r,&s.identity,context(1),b"input",Duration::from_secs(1)),InvocationDenied::NativeConsentUnavailable);
        assert_eq!(request_invocation(&r,&s.identity,context(1),&vec![0; MAX_CONTEXT_BYTES+1],Duration::from_secs(1)),InvocationDenied::InvalidInput);
        assert_eq!(request_invocation(&r,&s.identity,context(1),b"",Duration::ZERO),InvocationDenied::InvalidInput);
        let mut foreign=s.identity.clone(); foreign.source_lock_digest[0]^=1;
        assert_eq!(request_invocation(&r,&foreign,context(1),b"",Duration::from_secs(1)),InvocationDenied::InstalledIdentityUnavailable);
        assert!(r.state.lock().unwrap().active.is_empty());
    }

    #[test]
    fn invocation_requires_independent_consent_and_enforcement_no_dispatch() {
        let r=ExecutableRegistry::new();let s=install(&r);
        assert_eq!(begin(&r,intent(&r,&s),None,Some(worker())).err(),Some(InvocationDenied::NativeConsentUnavailable));
        let i=intent(&r,&s);let g=grant(&i);
        assert_eq!(begin(&r,i,Some(g),None).err(),Some(InvocationDenied::EnforcedWorkerUnavailable));
        assert!(r.state.lock().unwrap().active.is_empty());
    }

    #[test]
    fn invocation_grant_cannot_cross_session_input_context_or_registry() {
        let r=ExecutableRegistry::new();let s=install(&r);
        let i=intent(&r,&s);let g=grant(&i);
        assert_eq!(begin(&r,intent(&r,&s),Some(g),Some(worker())).err(),Some(InvocationDenied::NativeConsentUnavailable));
        let mut i=intent(&r,&s);let g=grant(&i);i.input=Box::from(b"changed".as_slice());
        assert_eq!(begin(&r,i,Some(g),Some(worker())).err(),Some(InvocationDenied::NativeConsentUnavailable));
        let mut i=intent(&r,&s);let g=grant(&i);i.scope=context(2);
        assert_eq!(begin(&r,i,Some(g),Some(worker())).err(),Some(InvocationDenied::NativeConsentUnavailable));
        let other=ExecutableRegistry::new();let t=install(&other);
        let i=intent(&other,&t);let g=grant(&i);
        assert_eq!(begin(&r,i,Some(g),Some(worker())).err(),Some(InvocationDenied::Stale));
        assert!(r.state.lock().unwrap().active.is_empty());
    }

    #[test]
    fn invocation_identical_reinstall_and_expiry_retire_prepared_authority() {
        let r=ExecutableRegistry::new();let s=install(&r);
        let i=intent(&r,&s);let g=grant(&i);r.remove(&s).unwrap();let replacement=install(&r);
        assert_eq!(s.identity,replacement.identity);
        assert_eq!(begin(&r,i,Some(g),Some(worker())).err(),Some(InvocationDenied::Stale));
        let mut i=intent(&r,&replacement);i.deadline=Instant::now();let g=grant(&i);
        assert_eq!(begin(&r,i,Some(g),Some(worker())).err(),Some(InvocationDenied::Stale));
        assert!(r.state.lock().unwrap().active.is_empty());
    }

    #[test]
    fn invocation_fixture_uses_existing_exact_frame_and_rejects_late_completion() {
        let r=ExecutableRegistry::new();let s=install(&r);let i=intent(&r,&s);let g=grant(&i);
        let o=begin(&r,i,Some(g),Some(worker())).unwrap();
        let frame=o.dispatch(o.key,&context(1)).unwrap();
        assert_eq!(&frame[..8],REQUEST_MAGIC);
        assert_eq!(&frame[40..72],&s.identity.component_digest);
        assert_eq!(&frame[72..104],&sha(b"fixed synthetic input"));
        assert_eq!(o.cancel(o.key),Ok(()));
        assert!(o.cancel_requested());
        assert_eq!(o.complete(o.key,&context(1),complete(&o,b"late")),Err(Error::Stale));
        assert!(o.take_result(o.key,&context(1)).is_err());
    }

    #[test]
    fn invocation_fixture_exact_completion_isolated_from_other_run() {
        let r=ExecutableRegistry::new();let s=install(&r);
        let make=||{let i=intent(&r,&s);let g=grant(&i);begin(&r,i,Some(g),Some(worker())).unwrap()};
        let a=make();let b=make();
        a.dispatch(a.key,&context(1)).unwrap();b.dispatch(b.key,&context(1)).unwrap();
        assert_eq!(a.complete(a.key,&context(1),complete(&b,b"foreign")),Err(Error::Denied));
        a.complete(a.key,&context(1),complete(&a,b"exact")).unwrap();
        assert_eq!(a.take_result(a.key,&context(1)).unwrap().result.output,b"exact");
        assert!(a.take_result(a.key,&context(1)).is_err());
        r.remove(&s).unwrap();
        assert!(b.cancel_requested());
        assert_eq!(b.complete(b.key,&context(1),complete(&b,b"old")),Err(Error::Stale));
    }
}
