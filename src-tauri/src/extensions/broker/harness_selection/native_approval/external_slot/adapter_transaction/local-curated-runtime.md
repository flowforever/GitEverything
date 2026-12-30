# Native curated Harness event loop

The process-wide native host loop owns the single LocalCuratedHost and its
single SessionManager plus the single ProjectionSubscriptions registry.
The bounded native command channel accepts only typed native commands and
opaque native context/consent/peer/action receipts. There is no renderer
IPC, arbitrary process/HTTP command, argument, URL, account, credential or
provider payload supplied by a plugin.

Owner-generation watch and earliest pending deadline are selected before
queued work. The loop rereads the actual native owner before each dispatch
and after each bounded operation; coalesced close/open events retire stale
actors and observer slots. It does not interrupt an in-flight protocol
transaction midway: the already authenticated OS peer owns its absolute
I/O deadline and the operation rechecks native owner/descriptor before and
after each I/O. A vanished native reply retires only its orphaned exact
attached/started actor, and abandoned subscription replies release only
the observer.

Projection delivery is the selected **native inbox**, not a global Tauri
event or a renderer acknowledgment. An affine NativeInboxDelivery retains
the exact native owner and normalized frame. Only acceptance by the same
current native window/owner produces NativeInboxAck, and only then may
the native loop acknowledge the manager mailbox. Failed send or dropped
delivery leaves the original frame (including verified terminal) retained.
No raw provider payload, process path or credential is delivered. Actual
renderer-specific presentation requires its independently authenticated
current native view owner; do not advertise a live subscription before
that application route exists.

Fresh continuation uses only the already verified prior own session,
drained terminal projection, explicit native decision, fresh separately
authenticated peer and consent, same native owner/current store, and
existing manager resume. No automatic switch or new session, queue replay
or reused transport. Pi locally launched `--no-session` mode cannot be
silently resumed. OpenCode V2 is attach-only; the existing legacy
permission-bypassing CLI is not an isolated new server implementation.

Current Pi 1.12.0 and OpenCode 2.3.2 native provider protocol source handles
attach, send, cancel, normalized text/tool observations, independently
verified terminal/idle readback, provider-reported model/usage, owner
projection, and exact prior-own resume. These are not production capability
advertisements: the actual native context/peer/deadline issuer, exact
protected account/profile/installed executable trust, and genuine OS
transport/launcher remain unavailable; the optional local Pi launcher
permit is uninhabited. Global session discovery, arbitrary session file
switching, steering/follow-up, skill/review parity, and subagent usage
attribution remain unverified and deliberately unsupported. No actual
provider/model credentials are needed for the source/fixture checks.
