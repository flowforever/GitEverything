# OpenCode V2 reference adapter

This typed SDK adapter maps a reviewed subset of the public OpenCode V2
protocol to GitEverything's existing Harness v1 event and receipt encoder.
The reference pins OpenCode **2.3.2**, release commit
[c0ad18b4](https://github.com/anomalyco/opencode/commit/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1).
It is not an authenticated production OpenCode server, installer, launcher or
runtime authorization. The only executed HTTP server is the fixed synthetic
loopback fixture in the test. No dependencies, actual provider, API key,
account, existing server, repository files, tool execution, or Internet
traffic is needed.

## Protocol and supported boundary

This is the V2 native API, **not** the deprecated V1 /session/prompt_async or
message.part.delta surface. Source references at the exact release commit:

- [Session routes](https://github.com/anomalyco/opencode/blob/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1/packages/protocol/src/groups/session.ts):
  create with host-chosen session ID and location; POST prompt returns the
  admitted inbox item; interrupt returns whether active execution was
  interrupted; read session/active/inbox/message for terminal verification.
- [Event stream routes](https://github.com/anomalyco/opencode/blob/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1/packages/protocol/src/groups/event.ts):
  filtered SSE, volatile during disconnection; no replay assumption.
- [Session event schemas](https://github.com/anomalyco/opencode/blob/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1/packages/schema/src/session-event.ts)
  and [envelope](https://github.com/anomalyco/opencode/blob/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1/packages/schema/src/event.ts):
  durable ID/aggregate/sequence/version; execution start/success/failure/
  interruption; text start/delta/end and tool input/call/success/failure.
- [Session info](https://github.com/anomalyco/opencode/blob/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1/packages/schema/src/session.ts),
  [inbox](https://github.com/anomalyco/opencode/blob/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1/packages/schema/src/session-inbox.ts),
  [assistant content](https://github.com/anomalyco/opencode/blob/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1/packages/schema/src/session-message.ts),
  and [prompt](https://github.com/anomalyco/opencode/blob/c0ad18b402eb2827fc1ee71c171b1177b3fc02d1/packages/schema/src/prompt.ts).
  These are schema sources, not recordings of a real provider session.

A host-bound synthetic session starts at an exact synthetic Worktree location
under /ge-fixture, with immutable repo/worktree/generation/account/connection/
session/run IDs. The adapter emits local request descriptors; only the test
controller sends those over its own preselected loopback connection. The
reference insists on fresh session registration, no active run/no pending inbox
before prompting, exact admitted user message/delivery, scoped event identities,
a single assistant message/text ordinal, reconciled text fragments, exact
terminal session busy/idle readback, and no remaining active run/inbox. Success
also requires persisted assistant text and tool state to match the stream.
Prompt admission is not completion; interrupt=true is a receipt, not terminal.
An interrupted event with reason=user plus accepted cancellation and idle
readback is required for the normalized cancelled outcome. Failed execution
emits only a fixed error code, never provider error payloads.

Tool status observations carry the same immutable host binding and exact
assistant/tool identity, plus bounded name and status. They are intentionally
**not** Core Harness v1 event frames (the SDK's current reference encoder
has no tool status mapping; Core has separate tool lifecycle events without
this provider-specific status field), permission
grants, tool execution requests, command arguments, output or repository
mutations. No external callback is introduced.

The public execution event schema at this pinned version does not include a
run ID; the API's interruption is session-scoped, not independently targeted
at a run. Consequently this narrow reference supports **one fresh exclusive
session and one run**, no reconnect, existing-session attach, second run,
multiplexing, arbitrary directory, queue or steering. A filtered SSE sequence
may skip excluded events, so monotonicity is enforced without guessing that
all durable numbers are contiguous. Explicitly unsupported capabilities
include discovery/reconnect, edit activity, review, skills, usage/subagent
usage, queued/steering follow-ups, and tool execution. Unknown/foreign/replayed
or stale frames disconnect rather than invent success. Multi-step, multiple
text ordinals, raw provider metadata/attachments, replay and real external
interoperability are not demonstrated. The full provider can validly emit
additional data that this conservative fixture-only subset rejects.

## Execute the actual offline tests

```sh
node --test packages/plugin-sdk/opencode-v2-reference.test.mjs
```

The local test starts a temporary HTTP server bound only to 127.0.0.1,
performs actual requests and consumes actual SSE bytes. It observes exact
create/admission/stream/tool/terminal readback, separate interrupt and terminal,
failure/redaction, and negative foreign location, duplicate event, mismatched
stream/readback, still-active terminal, false interrupt acknowledgement.
Malformed/oversized/duplicate/truncated/invalid-UTF8 SSE also fails closed.
Each fixture uses a bounded absolute deadline and owns its sockets.
This is a protocol implementation against simulated OpenCode responses, not
proof that a released binary behaves identically.

Production requires a reviewed authenticated/confidential server identity,
exact installed OpenCode version and capability contract, independently
resolved Git checkout, actual provider compatibility, lifecycle ownership,
exclusive execution or an independently verified run-scoped stop protocol,
explicit permission and revocation, no untrusted tool invocation or arbitrary
URL, and cross-platform process/network isolation where applicable. Keep
existing Codex adapter behavior unchanged. Neither installing OpenCode nor
activating the reference SDK path confers any such authority.
