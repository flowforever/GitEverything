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

Approval retains the actual verified registry file handle, its native
identity (Unix device/inode or Windows full file ID and volume) and SHA256.
The cross-process store lock serializes admission and each bounded local
state update with real persisted registry mutations. Atomic store replacement,
same-digest disable/re-enable, uninstall/reinstall, app update, changed package,
or any unrelated mutation conservatively invalidates old authority. On the
next exact observation/read the stale or unavailable registry retires the
local lease and clears retained data. The registry mutation itself does not
call this unwired host; there is no live provider subscription to stop.
There is no schema field or migration; ordinary registry calls do not hash
the whole file again. Native ID support failure closes admission.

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
isolation. Test-only admission is intentionally not a supported provider.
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
