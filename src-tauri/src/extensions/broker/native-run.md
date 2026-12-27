# Private native run-generation contract (not enabled)

This passive host-only module is separate from the legacy AppState cancel
registry, existing Codex turn registry, Tauri commands, extension guest
imports, and actual process/provider integration. Rust-only handles and affine
action approvals have no wire parser. The registry never starts a process or
sends a provider message. Optional frontend controls must remain disabled.

- Trusted Core binds the verified exact instance/context/generation,
  repository/worktree/revisions, connection, provider and session/run reference.
  Native-issued handle includes registry namespace, monotonic nonrepeating
  sequence and random nonce. Same legacy session ID does not alias generations;
  duplicate exact binding refuses. Active entries and lifetime are bounded.
- Noncloneable native lease owns exact handle and signal. Atomic lookup checks
  binding, deadline, capability and one-use host approval. Cancel signals only
  the exact live registration, leaves no tombstone, and is not completion.
  Completion/revoke remove exact registration, stale RAII cannot remove a
  successor, exact instance/context/generation revocation. Expiry revokes
  optional authority without automatically cancelling the ordinary user turn.
- Steering lookup verifies actual bound provider turn, SHA-256 of bounded
  approved draft bytes, live capability and deadline under lock. Result is a
  contract lookup only, no sender, queue, execution or acknowledgement. Late
  event lookup rejects cancelled, expired, terminal, revoked and foreign leases.

## Integration hard gates

VerifiedContext is a trusted label, not OS file identity. The actual native
spawn must bind stable checkout and common-directory device/inode or Windows
volume/file ID, reject path replacement, and prove live broker instance/context
authority. Host approval must be trusted Core consent, never a guest boolean.
Actual native registration must mint the opaque handle, retain it only in an
authenticated host channel and never translate it back to a legacy session ID.

Actual future control dispatch must be atomic with authority checks and bounded
non-reentrant operations on the exact registered native producer. Lookup here
cannot authorize a later async send. If a queue is used, consumption at the
provider must recheck live handle, generation, turn, digest, deadline and
revocation. Async event/result publication similarly requires exact live gate;
accept_event only checks identity. Worker registration, authenticated IPC,
provider ordering, OS isolation and actual process cancellation are not wired
or proven. No fallback to reusable-ID native cancel or provider-turn-only send.

## Tests

`cargo test --locked --manifest-path src-tauri/Cargo.toml --lib extensions::broker::native_run::tests`

Seven Rust tests cover duplicate binding/forced nonce collision; foreign/unknown
handles and no tombstone; turn/draft/capability and consent; expiry and stale
RAII; terminal/revoke and late events; 32 actual threaded cancel/complete races;
bounded capacity/counter exhaustion. Run on Linux, Windows and macOS against
exact integrated source. No Rust compiler is present locally; these tests
are authored, not executed. Source checks are not native/provider E2E.
