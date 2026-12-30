# Private Pi exclusive-transport queue correlation reference

This offline developer reference is a continuation of the private neutral
lifecycle ledger. It introduces no v1 frame, package export, product grant,
native invocation, process launch, provider login, external inference,
installed session access or generic command writer. It has no actual transport.
The actual official Pi 1.12.0 private fixture recorded two queued commands and
the subsequent clear/abort. That direct fixture cleanup is **not** authorization
for this reference to clear or abort a real queue.

## Ownership and command correlation

Only a declared freshly created private child may enter this reference, never
an external/ordinary host-launched existing session or an ambient queue. A
future native host must independently prove the exact process/image and
exclusive private write endpoint, no inherited/other writers, no ambient queue
sources or extension hooks, fresh session with zero messages and no session
file, and the current independently registered same-session run with an empty
queue. The DTOs here are deliberately offline: booleans declared by a caller
are not evidence of kernel pipe/process ownership. The known official Pi
1.12.0 CLI digest is pinned but is not a complete signed dependency closure.
A real host must enforce all those requirements before calling this API.

The immutable host grant binds child, transport, adapter, connection, account,
repository, worktree, generation, session, run and executable digest. Every
enqueue requires its separate one-use approved request and approval ID,
capability, exact draft SHA-256 and matching bounded text. No arbitrary raw
command, existing-session discovery, slash command, execution or replay is
accepted. All draft approval slots are finite and validated at admission;
neither a renderer nor a provider may supply them in a future bridge.

One logical writer may be claimed exactly once, one command can be pending,
and that writer may consume only one immutable UTF-8 JSON line for it. The
packet goes to the private writer only, not the neutral ledger or any
observation/receipt. A real private pipe must enforce this logical restriction
at the OS boundary: a JavaScript closure cannot stop another process or a
caller who obtains the actual FD from independently writing or duplicating
bytes. Never expose the writer or raw queue events to the UI or plugin code.

An enqueue is minted as an owned immutable draft identity only after both
the exact request-correlated Pi response with disposition queued and the
exact full ordered current queue_update roster have arrived on the same
private channel. Their arrival order is independent. Missing response or
observation remains uncommitted; duplicate, stale, foreign, malformed,
unknown, reordered or unexpectedly altered queue state permanently revokes.
Pi's separate steering/follow-up arrays are kept in their exact order.
Repeated text/digest across different requested drafts is ambiguous on the
Pi wire and is rejected, not assigned guessed ownership. All snapshots expose
only minted IDs, category, digest and observed revision, never raw draft text.
Private string references are dropped on revocation; this is not a guaranteed
cryptographic memory erase or isolation from same-process introspection.

An explicit readQueue permission can obtain only an already correlated owned
snapshot, using the prior neutral read contract internally and immediately
retiring it. It is not a fresh Pi read or authorization to mutate the queue;
Pi get_state exposes a count, not authoritative draft ownership. Receipts
cannot guarantee a draft has not already been consumed, and no detached
read/queue authority is returned.

## Why this Pi profile denies clear/cancel

Primary pinned upstream [RPC commands](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/rpc-commands.md)
and [RPC event format](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/json.md)
show that queue updates contain complete text arrays, not immutable
host-minted draft identities; clear_queue has no expected revision/CAS
parameter. Even with exclusive external write ownership, the Pi agent may
autonomously dequeue accepted work between an observation and clear. No
post-hoc receipt mismatch can undo an already performed clear. Therefore
this profile cannot grant clearQueue or cancelRun, even after an exact owned
read or currently empty snapshot. No destructive command or abort packet is
returned, and a request for one revokes this reference. A previously existing
v1 empty-run cancellation route is unchanged. Do not use that old route as a
fallback to clear this new queue.

A future real provider contract can enable a compare-and-clear only when it
actually exposes the required atomic semantics, or when an independently
reviewed native+provider mechanism establishes a real quiescent barrier.
It must bind the current session and exact queue revision at dispatch, retain
draft ownership and confirm actual settlement and final same-session idle
separately from cancellation acknowledgement. A controlled local SSE server
holding a stream open is an isolated test condition, not a production barrier.
The present Pi profile provides no such unconditional production capability.

## Focused offline tests and prior raw replay

    node --test packages/plugin-sdk/harness-exclusive-pi-queue-reference.test.mjs

Type validation with the existing repository compiler:

    node_modules/.bin/tsc --ignoreConfig --noEmit --strict --skipLibCheck false --lib ES2022 --module nodenext --moduleResolution nodenext --target ES2022 packages/plugin-sdk/harness-exclusive-pi-queue-reference.type-test.mts

The independent replay takes the previously authenticated raw queue JSON
receipt from the official private fixture (no new Pi execution):

    node packages/plugin-sdk/harness-exclusive-pi-queue-replay.mjs actual-queue.json

It checks the actual raw byte digest, parses the exact captured records,
matches both original outgoing commands, matches the observed queue-update/
response ordering, mints the two digest-only drafts and denies the prior
fixture's direct cleanup update as unsolicited. Declared offline proof
identities are not actual native exclusive writer evidence; all production
authority, external inference and destructive-operation flags remain false.
