# Private neutral lifecycle correlation contract (not v1 or a grant)

This internal developer reference implements a bounded typed state machine for
a future authoritative adapter. It is not exported by package.json, installed
as a plugin, registered in Core, accepted on the existing v1 wire, or connected
to a real provider. Neither the module nor its test grant DTO proves approval,
native identity, queue ownership or sandboxing. Existing Codex/OpenCode/Pi
capabilities and runtime policy remain exactly unchanged.

## Session switch/resume

A native host must independently resolve and authorize the exact current
account/repository/worktree/session, connection, transport, generation and
retained history digest first. An explicit one-shot session target must bind
the operation, retained history digest and exact next session, a fresh
generation **and** fresh transport identity. A switch changes session ID;
same-session resume changes generation/transport without changing session ID.
The source must be idle and no current run is permitted. The new DTO does not
accept a raw path. After a successful typed host observation the old ledger is
retired, never rebound, and the successor receives no permissions from it.
A separately authorized successor ledger is required. A cancelled switch may
preserve the prior idle binding only when the normalized observation verifies
that exact prior identity and digest; one-shot authorization is still consumed.
Unsolicited, malformed, foreign or late responses fail closed.

Pi Agent 1.12.0's actual isolated fixture demonstrates that a successful
switch can append thinking-level metadata even after --no-session startup.
Thus a retained-history digest denotes the immutable **approved history
snapshot**, not a promise that the target file will be byte-identical after
opening. A real host must attest exact path/file identity and permitted
append-only history before/after, and verify that the outgoing runtime is
quiescent before the successor generation is published. Pi events have no
session/command correlation IDs; raw responses neither prove transport
quiescence nor independently identify the active file. A cancelled switch
requires an extension hook, which has not been authorized or actually tested.
Do not fabricate that capability.

## Queue, cancellation and terminal

The host must supply a fixed owned queue roster at a known revision, with
host-minted draft IDs, kinds and SHA-256 of exact immutable draft bytes. Raw
draft text is never accepted or exposed by this ledger. Explicit readQueue,
clearQueue, and cancelRun are independent private operations, not grants
inferred from v1 declarations. Read must confirm the exact whole ordered roster;
clear requires that verified revision plus an exact removal receipt, next
revision, empty queue and no replay permission. Unknown, missing, duplicate,
extra, reordered, altered or oversized records are rejected. A read or clear
observation cannot manufacture terminal/cancel receipt.

This correlation ledger cannot make a nonconditional provider RPC atomic.
Actual Pi queue_update has text entries, not host-minted immutable draft IDs,
and clear_queue does not accept an expected revision. A native bridge needs
an exclusive authenticated transport, sole host-owned enqueue authority,
non-ambiguous request-to-draft mapping and atomic serialization of observation,
clear and abort. External/ambient queue changes or an inability to prove
ownership must deny; post-hoc mismatch cannot undo a clear. No unattended
or generic provider queue clearing is authorized by this module.

After a verified empty queue and separately approved cancel request, the
acknowledgement remains a nonterminal receipt. The actual Pi test recorded
agent_settled before abort acknowledgement; the ledger also accepts the
opposite observation order, buffers exact settlement only for an outstanding
authorized cancel, then publishes no terminal until both correlated facts
and a separate exact same-session/transport/generation idle and empty-queue
observation at the expected revision. An authoritative completed or failed
outcome in a cancellation race is not overwritten as cancelled. Replay,
wrong generation/session/run, timeout, decreasing trusted clock, revocation
or malformed observation retire the authority. No late draft is reissued.

The current production Core and Pi v1 adapter deliberately reject these
unsupported lifecycle surfaces. No native RPC handler or provider is changed
here; the independent actual fixture and Core replay remain separate evidence.

## Local targeted checks

    node --test packages/plugin-sdk/harness-lifecycle-reference.test.mjs

Type-only DTO compile (uses the existing repository compiler, with the
appropriate config override for its version):

    node_modules/.bin/tsc --ignoreConfig --noEmit --strict --skipLibCheck false --lib ES2022 --module nodenext --moduleResolution nodenext --target ES2022 packages/plugin-sdk/harness-lifecycle-reference.type-test.mts

No existing SDK/package export, manifest, v1 protocol, product build,
production credential, provider network, native authority or user session
is necessary.
