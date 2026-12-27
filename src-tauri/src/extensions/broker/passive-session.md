# Closed native passive Harness session lifecycle

This host-only contract does not activate an installed plugin, connect a
provider, execute code, send messages, invoke native controls, expose Tauri
IPC, or retain any real user session. It is split between a real private
native state machine and a test-only admission seam.

## Exact immutable lifecycle

The production approval has no mint method and its installed-capability
variant is explicitly denied. Existing manifests enable only declarative
packages with no permissions, and existing BackgroundEvents broker service
is unsupported. Merely installing, enabling, or claiming a capability is
not approval. `approve_fixture` exists exclusively under Rust's test cfg:
it checks explicit fixture consent, exact app version, real installed
synthetic declarative manifest/digest, verified package identity and
host-owned synthetic context. This does not pretend that the fixture has a
real executable or background-events capability.

Approval binds the exact verified registry file's native identity
(Unix device/inode or Windows full file ID and volume), raw SHA256 and
separate host-owned transaction epoch. It does **not** retain a registry
file descriptor after the transaction. The previous handle-retention
design blocked Windows' actual registry rename during disable/app update
(#119 Windows job 44/46; both failures at the existing tempfile persist).
The locked tempfile 3.27.0 [Windows persist source](https://github.com/Stebalien/tempfile/blob/v3.27.0/src/file/imp/windows.rs)
uses MoveFileExW, which has platform sharing restrictions. Registry persistence
is unchanged; no new Windows replacement API or weaker digest fallback.

The existing cross-process Store lock serializes each admission, bounded
local state update and registry mutation. A fixed private `passive-epoch-v1`
record is created only for explicit verified passive admission, not ordinary
registry reads/enable/mutations. Its bounded magic + UUIDv4 bytes are held
under a short nonblocking OS file lock inside the same Store lock
([Rust File::try_lock](https://doc.rust-lang.org/std/fs/struct.File.html#method.try_lock);
flock/LockFileEx; available since Rust 1.89). No long-lived registry or epoch
handle is held by a lease. The epoch lock guard explicitly unlocks on
transaction exit (including errors) before closing its descriptor. On Unix
flock attaches to an open file description; a duplicate descriptor or child
inherited just before exec can otherwise retain the lock after the original
descriptor closes. A deterministic Unix duplicate-descriptor regression
checks both contention during the transaction and fresh acquisition after
drop with the duplicate still live. #120 Linux/macOS rejected one bounded
fixture event, Windows passed. Descriptor retention is a reproduced plausible
mechanism, not a confirmed cause of those exact earlier failures; test-only
fixed denial reasons and the exact rejected sequence now distinguish any
remaining failure. No production denial text, limits or authority are relaxed.
Symlink, reparse, hardlink, wrong file identity,
missing/malformed epoch, busy or unavailable lock all fail closed.

With an epoch present, **every** cooperating successful mutation including
no-op enable, unrelated install and same-digest disable/re-enable/uninstall/
reinstall durably pre-invalidates the old UUID via bounded in-place write,
flush and sync before the original registry persist. A failed epoch update
prevents registry persist. A crash or persist failure after pre-invalidation
conservatively revokes old authority even if exact registry bytes and file
ID never changed. No new registry JSON field or migration: older schema
readers can still read the registry and ignore the sidecar. Ordinary
no-sidecar registry persistence remains unchanged. Missing epoch is never
re-created by an existing observer; a separate explicit admission creates
a fresh token if absent. A corrupt record is not silently reset.

The fresh epoch, raw digest and native FileID are all checked at each
observation/read. Stale or unavailable authority retires the local lease and
clears retained data on that check. The registry mutation itself does not
call this unwired host; there is no live provider subscription to stop.
Native ID support or lock failure closes admission. The epoch OS lock also
rejects a same-source contender after an existing advisory Store lock
eviction while the epoch is held. Concurrent older binaries that do not
pre-invalidate the epoch, first-admission overlap with an evicted no-epoch
writer, or adversarial direct filesystem writes bypassing these locks are
not proven safe. Real production admission requires exclusive supported
app lifecycle/native authority, which remains unimplemented. No persistent
consent or active sessions survive downgrade or restart.

An affine approval is consumed when attaching. The host mints distinct
opaque instance/context/session/run identities; the native generation
registry supplies an independent passive lease with no cancel/steer capability.
Frames are typed host observations, not raw provider payloads, and only exact
native identity/sequence/event ID may update this bounded in-memory session.
Duplicate byte-equal observations are idempotent; changed duplicate, gap,
unknown run, other session and late events fail closed. Terminal outcomes
are explicit observed results, not inbox acknowledgements, idle or cancel
requests. Local observer revocation clears the retained data and retires
the passive generation, never cancelling a real provider. State and terminal
completion are serialized under the session mutex; no renderer callbacks,
IPC queue or actual provider senders execute under the locks.

The fixture tests exercise the real Registry install/enable/disable/reinstall
path, native generation registration, message/terminal sequence, exact
digest/identity, consent and expiry, update and identical-byte replacement,
bounded total bytes/event count, concurrent terminal races and foreign run
isolation. Additional registry tests cover exact old JSON shape/no-sidecar
behavior, no-op and unrelated mutations, pre-invalidation interruption and
persist failure, injected torn epoch write, locked/missing/hardlinked epoch,
and concurrent observation/mutation through both real locks. Test-only admission is intentionally not a supported provider.
No actual OS-level transport, signed worker, native execution or release
admission follows from these tests.

## Remaining bridge

A real installed capability must first be supported by the reviewed manifest
and permission broker. The native application resolves a vetted provider
version, stable checkout/process/account/session/run identity and explicit
per-operation user consent, then constructs an affine approved grant. The
actual host transport normalizes documented OpenCode/Pi/Python/Codex events,
including exact native process or server identity, into the typed contract.
The existing offline TypeScript provider projection is not a source of
native authority; raw provider parsing, exact host event correlation and
real integration tests remain absent. A future publication consumer must
reauthorize at dequeue/display against the same generation and registry
stamp; this synchronous fixture does not authorize asynchronous delivery.
No arbitrary executable/OS sandbox or generic plugin launch is introduced.
