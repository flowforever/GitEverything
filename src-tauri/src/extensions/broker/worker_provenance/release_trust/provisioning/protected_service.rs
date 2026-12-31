//! Native protected service receipt protocol. This module does not provision
//! public keys, a privileged peer, durable storage, or any OS authority.
use super::*;

#[derive(Clone, PartialEq, Eq)]
struct InstallationObservation {
    installed: InstalledIdentity,
    device: [u8; 32],
    principal: [u8; 32],
    platform_verification: [u8; 32],
}
#[derive(Clone, PartialEq, Eq)]
struct OwnerObservation {
    principal: [u8; 32],
    generation: [u8; 32],
    public_key: [u8; 32],
    not_before: u64,
    expires: u64,
}
#[derive(Clone, Debug, PartialEq, Eq)]
struct DurableSnapshot {
    counter: u64,
    observed_time: u64,
    floor: Floor,
}
impl DurableSnapshot {
    fn valid(&self) -> bool {
        self.counter != 0 && self.observed_time != 0 && self.floor.valid()
            && (self.floor.clock_retired || self.observed_time >= self.floor.highest_time)
    }
}
// Role and observation shape cannot disagree: the owner case always carries
// the exact prior signed-state time and the emitted receipt expiration.
#[derive(Clone, Copy)]
enum ReceiptSigningContext<'a> {
    Installer,
    Owner { owner: &'a OwnerObservation, observed: u64, checked_at: u64, expires: u64 },
    State(&'a DurableSnapshot),
}
impl ReceiptSigningContext<'_> {
    fn domain(self) -> &'static [u8] {
        match self { Self::Installer => INSTALL_DOMAIN, Self::Owner { .. } => OWNER_DOMAIN, Self::State(_) => STATE_DOMAIN }
    }
    fn key(self, anchors: &PinnedAnchors) -> [u8; 32] {
        match self { Self::Installer => anchors.installer, Self::Owner { .. } => anchors.owner, Self::State(_) => anchors.state }
    }
    // The protected signer must call this within the atomic signing
    // transaction, using its actual current trusted clock, not checked_at.
    fn check_owner_time(self, now: u64) -> TrustResult<()> {
        if let Self::Owner { owner, observed, checked_at, expires } = self {
            if now < checked_at || now < observed || now.abs_diff(observed) > MAX_CLOCK_SKEW
                || owner.not_before == 0 || owner.not_before > observed
                || now >= owner.expires || now >= expires || expires > owner.expires
                || !fresh(observed, expires, now) {
                return Err(TrustError::Stale);
            }
        }
        Ok(())
    }
}

/// Implemented only by a real independently authenticated service host.
/// observe must reauthenticate the held client peer and independently
/// inspect its installed image, never trust fields from a wire request.
/// owner must independently read current enrollment with its protected validity
/// interval for that observation, not synthesize a prior enrollment time.
/// Sign must atomically recheck the same held peer/installation and, for owner
/// receipts, the exact current enrollment generation and validity interval.
/// Within that same signing transaction, call context.check_owner_time using
/// the actual protected clock at signing; do not reuse the earlier observation.
/// State receipts must be tied to the exact committed snapshot.
/// The clock is trusted durable high-water time; rollback must retire it.
/// Storage must use protected device/scope-bound durable atomic CAS: verify
/// the *entire expected snapshot*, commit next/counter+1 and return the
/// committed result. A time advance is allowed in the next read, not this
/// CAS receipt: the client requires the exact time of the prior signed read.
/// Before committing, the implementation must revalidate trusted peer and
/// installation, protected clock and storage authority transactionally.
/// Lost/partial commit results are errors, never retried by this protocol.
/// Signing uses separately provisioned role keys, never caller-supplied keys.
trait ProtectedServicePlatform: Send {
    fn observe(&mut self) -> TrustResult<InstallationObservation>;
    fn owner(&mut self, observation: &InstallationObservation) -> TrustResult<OwnerObservation>;
    fn trusted_time(&mut self) -> TrustResult<u64>;
    fn read(&mut self, scope: [u8; 32]) -> TrustResult<DurableSnapshot>;
    fn compare_exchange(&mut self, scope: [u8; 32], expected: &DurableSnapshot, next: &Floor)
        -> TrustResult<DurableSnapshot>;
    fn sign(&mut self, context: ReceiptSigningContext<'_>, observation: &InstallationObservation, framed: &[u8]) -> TrustResult<Vec<u8>>;
}

struct ProtectedReceiptIssuer<P> {
    platform: P,
    anchors: PinnedAnchors,
    expected: InstallationObservation,
    scope: [u8; 32],
    last_time: u64,
    last_read: Option<DurableSnapshot>,
    retired: bool,
}
impl<P: ProtectedServicePlatform> ProtectedReceiptIssuer<P> {
    // A deployed service may construct this only from its authenticated OS
    // peer and independently installed role pins. No production issuer exists.
    #[cfg(test)]
    fn fixture(platform: P, anchors: PinnedAnchors, expected: InstallationObservation) -> TrustResult<Self> {
        Self::bind(platform, anchors, expected)
    }
    #[cfg(test)]
    fn bind(platform: P, anchors: PinnedAnchors, expected: InstallationObservation) -> TrustResult<Self> {
        if !anchors.valid() || !expected.installed.valid()
            || [expected.device, expected.principal, expected.platform_verification].contains(&[0; 32]) {
            return Err(TrustError::Unavailable);
        }
        let scope = installation_scope(&anchors, &Self::record(&expected, [1; 32], 1)?)?;
        Ok(Self { platform, anchors, expected, scope, last_time: 0, last_read: None, retired: false })
    }
    fn record(o: &InstallationObservation, nonce: [u8; 32], now: u64) -> TrustResult<InstallationRecord> {
        let expires = now.checked_add(30).ok_or(TrustError::Expired)?;
        Ok(InstallationRecord { schema_version: 1, challenge: hex(&nonce), installed: o.installed.clone(),
            device_sha256: hex(&o.device), principal_sha256: hex(&o.principal),
            platform_verification_sha256: hex(&o.platform_verification), not_before: now, expires })
    }
    fn current(&mut self, nonce: [u8; 32], scope: Option<[u8; 32]>) -> TrustResult<(InstallationObservation, u64)> {
        if self.retired || nonce == [0; 32] || scope.is_some_and(|s| s != self.scope) {
            return Err(TrustError::Stale);
        }
        let o = self.platform.observe()?;
        let x = &self.expected;
        if o.installed != x.installed || o.device != x.device || o.principal != x.principal
            || o.platform_verification != x.platform_verification {
            return Err(TrustError::InstalledMismatch);
        }
        let now = self.platform.trusted_time()?;
        if now == 0 || now < self.last_time { return Err(TrustError::Rollback); }
        self.last_time = now;
        Ok((o, now))
    }
    fn signed<T: Serialize>(&mut self, context: ReceiptSigningContext<'_>, value: &T) -> TrustResult<SignedBytes> {
        let raw = serde_json::to_vec(value).map_err(|_| TrustError::Invalid)?;
        let bytes = framed(context.domain(), &raw)?;
        let signature = self.platform.sign(context, &self.expected, &bytes)?;
        let key = context.key(&self.anchors);
        // Never forward a signature from an incorrectly provisioned role.
        if signature.len() != 64 { return Err(TrustError::Signature); }
        ring::signature::UnparsedPublicKey::new(&ring::signature::ED25519, key)
            .verify(&bytes, &signature).map_err(|_| TrustError::Signature)?;
        Ok(SignedBytes { raw, signature })
    }
    fn state_receipt(&mut self, nonce: [u8; 32], row: &DurableSnapshot) -> TrustResult<SignedBytes> {
        self.signed(ReceiptSigningContext::State(row), &StateReceipt {
            schema_version: 1, scope_sha256: hex(&self.scope), challenge: hex(&nonce),
            counter: row.counter, observed_time: row.observed_time, state: row.floor.clone(),
        })
    }
    fn installation_inner(&mut self, nonce: [u8; 32]) -> TrustResult<SignedBytes> {
        let (o, now) = self.current(nonce, None)?;
        self.signed(ReceiptSigningContext::Installer, &Self::record(&o, nonce, now)?)
    }
    fn owner_inner(&mut self, scope: [u8; 32], nonce: [u8; 32]) -> TrustResult<SignedBytes> {
        let (o, now) = self.current(nonce, Some(scope))?;
        let observed = self.last_read.as_ref().ok_or(TrustError::Stale)?.observed_time;
        let owner = self.platform.owner(&o)?;
        // Bind the exact previous signed state time. Only independently
        // observed continuous enrollment validity can authorize that earlier
        // time; a newly created/replaced enrollment must not be backdated.
        if observed > now || now.abs_diff(observed) > MAX_CLOCK_SKEW
            || owner.not_before == 0 || owner.not_before > observed || now >= owner.expires {
            return Err(TrustError::Stale);
        }
        if owner.principal != o.principal || owner.generation == [0; 32] || owner.public_key == [0; 32]
            || self.anchors.includes(owner.public_key) { return Err(TrustError::Stale); }
        let expires = owner.expires.min(observed.checked_add(30).ok_or(TrustError::Expired)?);
        let context = ReceiptSigningContext::Owner { owner: &owner, observed, checked_at: now, expires };
        context.check_owner_time(now)?;
        let installed = serde_json::to_vec(&o.installed).map_err(|_| TrustError::Invalid)?;
        self.signed(context, &OwnerRecord {
            schema_version: 1, challenge: hex(&nonce), installation_scope_sha256: hex(&scope),
            installed_identity_sha256: hex(&sha(&installed)), device_sha256: hex(&o.device),
            principal_sha256: hex(&o.principal), owner_public_key: hex(&owner.public_key),
            owner_generation: hex(&owner.generation), not_before: observed, expires,
        })
    }
    fn read_inner(&mut self, scope: [u8; 32], nonce: [u8; 32]) -> TrustResult<SignedBytes> {
        let (_, now) = self.current(nonce, Some(scope))?;
        let row = self.platform.read(scope)?;
        if !row.valid() || row.observed_time < now || row.observed_time.abs_diff(now) > MAX_CLOCK_SKEW
            || self.last_read.as_ref().is_some_and(|old| row.counter < old.counter
                || row.observed_time < old.observed_time || !row.floor.extends(&old.floor)
                || (row.counter == old.counter && row.floor != old.floor)) {
            return Err(TrustError::Rollback);
        }
        let signed = self.state_receipt(nonce, &row)?;
        self.last_time = row.observed_time;
        self.last_read = Some(row);
        Ok(signed)
    }
    fn cas_inner(&mut self, scope: [u8; 32], counter: u64, prior: [u8; 32], next: &Floor, nonce: [u8; 32])
        -> TrustResult<SignedBytes> {
        let (_, now) = self.current(nonce, Some(scope))?;
        let old = self.last_read.take().ok_or(TrustError::Rollback)?;
        if old.counter != counter || old.floor.digest()? != prior || !next.extends(&old.floor)
            || *next == old.floor || now.abs_diff(old.observed_time) > MAX_CLOCK_SKEW
            || next.highest_time > old.observed_time {
            return Err(TrustError::Rollback);
        }
        let committed = self.platform.compare_exchange(scope, &old, next)?;
        if !committed.valid() || committed.counter != counter.checked_add(1).ok_or(TrustError::Rollback)?
            || committed.floor != *next || committed.observed_time != old.observed_time {
            return Err(TrustError::Rollback);
        }
        let signed = self.state_receipt(nonce, &committed)?;
        self.last_read = Some(committed);
        Ok(signed)
    }
    fn finish(&mut self, result: TrustResult<SignedBytes>) -> TrustResult<SignedBytes> {
        if result.is_err() { self.retired = true; self.last_read = None; }
        result
    }
}
impl<P: ProtectedServicePlatform> NativeProtectedBackend for ProtectedReceiptIssuer<P> {
    fn installation(&mut self, nonce: [u8; 32]) -> TrustResult<SignedBytes> {
        let result = self.installation_inner(nonce); self.finish(result)
    }
    fn owner(&mut self, scope: [u8; 32], nonce: [u8; 32]) -> TrustResult<SignedBytes> {
        let result = self.owner_inner(scope, nonce); self.finish(result)
    }
    fn read_state(&mut self, scope: [u8; 32], nonce: [u8; 32]) -> TrustResult<SignedBytes> {
        let result = self.read_inner(scope, nonce); self.finish(result)
    }
    fn compare_exchange(&mut self, scope: [u8; 32], counter: u64, prior: [u8; 32], next: &Floor, nonce: [u8; 32])
        -> TrustResult<SignedBytes> {
        let result = self.cas_inner(scope, counter, prior, next, nonce); self.finish(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use std::sync::{Arc, Mutex};
    fn signer(n: u8) -> Ed25519KeyPair { Ed25519KeyPair::from_seed_unchecked(&[n; 32]).unwrap() }
    fn public(n: u8) -> [u8; 32] { signer(n).public_key().as_ref().try_into().unwrap() }
    fn anchors() -> PinnedAnchors {
        PinnedAnchors { release: public(1), installer: public(2), owner: public(3), state: public(4) }
    }
    fn observation() -> InstallationObservation {
        let target = Target::current().unwrap();
        InstallationObservation {
            installed: InstalledIdentity {
                app_identifier: "fixture.app".into(), source_version: env!("CARGO_PKG_VERSION").into(),
                bundle_version: "1.0.0".into(), source_commit: "1".repeat(40), source_tree: "2".repeat(40),
                app_identity_sha256: hex(&[3; 32]), installer_sha256: hex(&[4; 32]),
                installer_inspector_sha256: hex(&[5; 32]), worker_manifest_sha256: hex(&[6; 32]),
                worker_lock_sha256: hex(&[7; 32]), platform: target.platform, arch: target.arch,
            }, device: [8; 32], principal: [9; 32], platform_verification: [10; 32],
        }
    }
    fn floor() -> Floor {
        Floor { sequence: 0, policy_sha256: None, highest_time: 100, clock_retired: false,
            history_retired: false, revoked: BTreeSet::new(), roles: BTreeSet::new() }
    }
    struct FixtureState {
        observation: InstallationObservation, owner: OwnerObservation, now: u64,
        scope: [u8; 32], row: DurableSnapshot, wrong_role: bool, bad_commit: bool, commits: usize,
        owner_sign_delay: u64,
    }
    #[derive(Clone)]
    struct FixturePlatform(Arc<Mutex<FixtureState>>);
    impl ProtectedServicePlatform for FixturePlatform {
        fn observe(&mut self) -> TrustResult<InstallationObservation> { Ok(self.0.lock().unwrap().observation.clone()) }
        fn owner(&mut self, _: &InstallationObservation) -> TrustResult<OwnerObservation> { Ok(self.0.lock().unwrap().owner.clone()) }
        fn trusted_time(&mut self) -> TrustResult<u64> { Ok(self.0.lock().unwrap().now) }
        fn read(&mut self, scope: [u8; 32]) -> TrustResult<DurableSnapshot> {
            let mut s = self.0.lock().unwrap();
            if scope != s.scope || s.now < s.row.observed_time { return Err(TrustError::Rollback); }
            s.row.observed_time = s.now;
            Ok(s.row.clone())
        }
        fn compare_exchange(&mut self, scope: [u8; 32], expected: &DurableSnapshot, next: &Floor)
            -> TrustResult<DurableSnapshot> {
            let mut s = self.0.lock().unwrap();
            if scope != s.scope || s.row != *expected || !next.extends(&expected.floor) {
                return Err(TrustError::Rollback);
            }
            if s.bad_commit { return Ok(s.row.clone()); }
            s.row = DurableSnapshot { counter: expected.counter.checked_add(1).ok_or(TrustError::Rollback)?,
                observed_time: expected.observed_time, floor: next.clone() };
            s.commits += 1;
            Ok(s.row.clone())
        }
        fn sign(&mut self, context: ReceiptSigningContext<'_>, observation: &InstallationObservation,
            bytes: &[u8]) -> TrustResult<Vec<u8>> {
            let mut s = self.0.lock().unwrap();
            if *observation != s.observation { return Err(TrustError::Stale); }
            let role_key = match context {
                ReceiptSigningContext::Installer => 2,
                ReceiptSigningContext::Owner { owner, .. } => {
                    if *owner != s.owner { return Err(TrustError::Stale); }
                    // Deterministic delay inside the actual synthetic signing
                    // transaction, after the issuer's earlier time check.
                    s.now = s.now.checked_add(s.owner_sign_delay).ok_or(TrustError::Expired)?;
                    context.check_owner_time(s.now)?;
                    3
                }
                ReceiptSigningContext::State(row) => {
                    if *row != s.row { return Err(TrustError::Stale); }
                    4
                }
            };
            let n = if s.wrong_role { 1 } else { role_key };
            Ok(signer(n).sign(bytes).as_ref().to_vec())
        }
    }
    fn fixture() -> (FixturePlatform, ProtectedReceiptIssuer<FixturePlatform>) {
        let o = observation();
        let scope = installation_scope(&anchors(), &ProtectedReceiptIssuer::<FixturePlatform>::record(&o, [1;32], 100).unwrap()).unwrap();
        let platform = FixturePlatform(Arc::new(Mutex::new(FixtureState {
            observation: o.clone(), owner: OwnerObservation { principal: o.principal, generation: [11; 32], public_key: public(7), not_before: 100, expires: 140 },
            now: 101, scope, row: DurableSnapshot { counter: 1, observed_time: 100, floor: floor() },
            wrong_role: false, bad_commit: false, commits: 0, owner_sign_delay: 0,
        })));
        let issuer = ProtectedReceiptIssuer::fixture(platform.clone(), anchors(), o).unwrap();
        (platform, issuer)
    }
    #[test]
    fn protected_service_canonical_signed_receipts_roundtrip_and_committed_cas() {
        let (platform, issuer) = fixture();
        let scope = issuer.scope;
        let mut client = protected_wire::fixture_backend(issuer).unwrap();
        let installed: InstallationRecord = verify(public(2), INSTALL_DOMAIN, client.installation([1;32]).unwrap()).unwrap();
        assert_eq!(installed.installed, observation().installed);
        assert_eq!(installed.challenge, hex(&[1;32]));
        let state: StateReceipt = verify(public(4), STATE_DOMAIN, client.read_state(scope, [2;32]).unwrap()).unwrap();
        let owner: OwnerRecord = verify(public(3), OWNER_DOMAIN, client.owner(scope, [3;32]).unwrap()).unwrap();
        assert_eq!(owner.owner_public_key, hex(&public(7)));
        assert_eq!(owner.installation_scope_sha256, hex(&scope));
        let mut next = state.state.clone();
        next.highest_time = state.observed_time;
        let committed: StateReceipt = verify(public(4), STATE_DOMAIN,
            client.compare_exchange(scope, state.counter, state.state.digest().unwrap(), &next, [4;32]).unwrap()).unwrap();
        assert_eq!(committed.counter, 2);
        assert_eq!(committed.state, next);
        assert_eq!(committed.observed_time, state.observed_time);
        assert_eq!(platform.0.lock().unwrap().commits, 1);
        assert!(client.read_state(scope, [4;32]).is_err()); // canonical wire replay
        assert!(client.read_state(scope, [5;32]).is_err());
    }
    #[test]
    fn protected_service_denies_foreign_principal_installation_scope_owner_and_signer() {
        for mode in 0..4 {
            let (platform, mut issuer) = fixture();
            let scope = issuer.scope;
            {
                let mut s = platform.0.lock().unwrap();
                match mode {
                    0 => s.observation.principal = [0x88;32],
                    1 => s.owner.principal = [0x88;32],
                    2 => s.wrong_role = true,
                    _ => {},
                }
            }
            if mode == 1 { assert!(issuer.read_state(scope, [9;32]).is_ok()); }
            let result = match mode {
                0 | 2 => issuer.installation([1;32]),
                1 => issuer.owner(scope, [1;32]),
                _ => issuer.read_state([0x88;32], [1;32]),
            };
            assert!(result.is_err());
            assert!(issuer.installation([2;32]).is_err());
            assert_eq!(platform.0.lock().unwrap().commits, 0);
        }
    }
    #[test]
    fn protected_service_owner_uses_exact_prior_state_time_without_backdating_new_enrollment() {
        for mode in 0..6 {
            let (platform, mut issuer) = fixture();
            let scope = issuer.scope;
            let prior: StateReceipt = verify(public(4), STATE_DOMAIN, issuer.read_state(scope, [1;32]).unwrap()).unwrap();
            {
                let mut s = platform.0.lock().unwrap();
                s.now = 102;
                match mode {
                    1 => s.owner.not_before = 102, // not proven at prior state time
                    2 => s.owner.expires = 102, // no longer current
                    3 => s.now = 107, // old state beyond allowed skew
                    4 => { s.owner.expires = 103; s.owner_sign_delay = 1; }, // expires during signing
                    5 => s.owner_sign_delay = 5, // crosses skew during signing
                    _ => s.owner_sign_delay = 1, // bounded real sign-time advance
                }
            }
            let result = issuer.owner(scope, [2;32]);
            if mode == 0 {
                let record: OwnerRecord = verify(public(3), OWNER_DOMAIN, result.unwrap()).unwrap();
                assert!(fresh(record.not_before, record.expires, prior.observed_time));
                assert_eq!(record.not_before, prior.observed_time);
            } else {
                assert!(result.is_err());
                assert!(issuer.owner(scope, [3;32]).is_err());
            }
        }
    }
    #[test]
    fn protected_service_denies_stale_rollback_and_uncommitted_cas() {
        for mode in 0..5 {
            let (platform, mut issuer) = fixture();
            let scope = issuer.scope;
            let state: StateReceipt = verify(public(4), STATE_DOMAIN, issuer.read_state(scope, [1;32]).unwrap()).unwrap();
            let mut next = state.state.clone();
            next.highest_time = 101;
            let mut counter = state.counter;
            {
                let mut s = platform.0.lock().unwrap();
                match mode {
                    0 => counter += 1,
                    1 => next.highest_time = 99,
                    2 => s.row.counter += 1, // exact durable CAS race
                    3 => s.bad_commit = true, // returned proposed/uncommitted result is denied
                    _ => s.now = 99, // trusted clock rollback
                }
            }
            assert!(issuer.compare_exchange(scope, counter, state.state.digest().unwrap(), &next, [2;32]).is_err());
            assert!(issuer.read_state(scope, [3;32]).is_err());
            assert_eq!(platform.0.lock().unwrap().commits, 0);
        }
    }
}
