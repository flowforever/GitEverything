# Pi RPC reference adapter (synthetic/offline)

This SDK export implements a deliberately restricted, version-pinned RPC
translation for Pi **v1.12.0**, release commit
`145f6b3a1f9239e82e587ad60a17290227ae1b55` (upstream release tag
resolved via Git). It is a reference for a future separately authorized
companion, **not an installed Pi client, provider adapter grant, or
interoperability certificate**. No actual Pi executable was launched;
no Pi user session, account, model, credentials, network request or
filesystem/tool operation were used.

Primary version-pinned protocol sources:
- [Pi v1.12.0 release](https://github.com/earendil-works/pi/releases/tag/v1.12.0)
- [RPC transport](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/rpc.md)
- [RPC commands](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/rpc-commands.md)
- [JSON event stream](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/json.md)
- [RPC type definitions](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/modes/rpc/rpc-types.ts)

## Executable developer demonstration

From the repository root, with Node installed, run the checked-in synthetic
fixture through its real process pipes:

```sh
node packages/plugin-sdk/pi-rpc-reference-demo.mjs cancel
node packages/plugin-sdk/pi-rpc-reference-demo.mjs complete
node packages/plugin-sdk/pi-rpc-reference-demo.mjs error
node --test packages/plugin-sdk/pi-rpc-reference.test.mjs
```

The demo spawns only the adjacent, fixed Node fixture script (absolute
Node executable; no shell or caller executable, empty environment, fresh
temporary working directory). It writes actual JSONL commands and reads
actual stdout; stderr is never interpreted as protocol. It uses a bounded
deadline, record/aggregate byte budget, exact child exit and EOF, and cleans
the temporary directory. The synthetic fixture implements only the explicit
replay scenarios, no provider API or tools. The resulting normalized
GitEverything Core frames retain synthetic context and distinct run identity,
with a real request/response correlation ledger and streaming events.

## Narrow correlation and capability boundary

The subpath `@giteverything/plugin-sdk/pi-rpc-reference` exports a pure
byte decoder and state machine. The constructor requires the exact release
version, commit, and `synthetic-pi-rpc-fixture-v1` scope. It never spawns a
process or confers permission. Any future production caller would require an
independently approved different route; switching a scope string cannot
create production authority.

Pi's RPC records use LF delimiters, optionally preceded by CR. The decoder
handles fragmented UTF-8 and Unicode line/paragraph separators inside JSON
without splitting records incorrectly, rejects duplicate/reserved members,
oversized, truncated/non-UTF-8 records, and closes permanently on a protocol
parse failure.

The initial correlated `get_state` must return the exact synthetic session ID,
idle, not compacting and no queued messages. This is **not a proof of a real
checkout, provider account, executable identity or session-owner authority**.
Pi's session events normally have no command ID. Consequently the reference
does not multiplex, attach to an existing external session, reconnect, or
create/switch sessions. The caller's synthetic account/repository/worktree/
generation/transport/run binding is immutable and assigned to one dedicated
fixture stream only.

Allowlisted operations are `subscribeEvents`, `sendMessage`, and optionally
`cancelRun`. The reference negotiates only a canonical requested subset
containing subscribe and send. Other 12 capabilities are explicitly
unsupported here, including Review, skills, usage and subagent attribution.
It does not infer usage from cumulative stream counters. The actual provider
release dossier continues to report all 15 capabilities as unverified.

For one simple text-only turn, the adapter correlates the prompt response by
request ID, accepts only disposition `started` and parses the low-level run,
user message, assistant message and text-block events. Prompt acceptance
produces a request receipt, not run completion. Text deltas are normalized
only within that bound run; final text must reconcile with the accumulated
text on both text-end and final message events. The narrow subset rejects
tools, extension requests, retries, compaction, steering/follow-up and
unsupported event/content shapes instead of guessing support or accidentally
executing a new command. In particular, actual aborted Pi streams that omit
a text-end or final-message proof are not covered by this reference and will
be denied, not misrepresented as a successful cancellation.

Explicit cancellation first sends `clear_queue` and requires both returned
queues empty (foreign queued work is denied). The pinned Pi v1.12.0
`rpc-commands.md` explicitly requires clear-before-abort for interactive Esc,
since abort may otherwise continue queued messages. The RPC handler returns
`session.clearQueue()` and awaits `session.abort()`. Any bounded nonempty
correlated response has already removed text; the reference quarantines it
exactly once via `takeRecoveredDrafts()` with the unchanged synthetic
binding and `unverified-unsent` status. It disconnects, does not issue abort
under uncertain queue authority, does not emit drafts in Core frames, and
never auto-replays. A production interactive adapter must first implement
host-owned approved queue identities and recovery UI before claiming that
capability. Only an empty correlated queue permits `abort`;
the response confirms handling but is insufficient for terminal status.
The low-level `agent_end` is also insufficient. Require the full
`agent_settled` evidence with the matching aborted/final-message outcome,
the correlated prompt and abort responses, and a fresh correlated idle
`get_state` for the same synthetic session. Only then emit normalized
terminal completed/failed/cancelled. Late, foreign, duplicate, malformed or
unreconciled events disconnect the reference. Actual provider error, queueing,
partial streams, authorized recovery/queue submission, session switch and process isolation require
independent version-specific protocol conformance.

The fixture's actual local command/stream tests cover both confirmation and
failure, including wrong session on final state, rejected queue disposition,
retry, late events, wrong abort outcome and foreign queued work. This proves
our deterministic translation against a synthetic implementation shaped
from documented protocol, **not actual Pi version/provider behavior**.
The trust profile, native consent, signed release pipeline, and existing
Codex/Claude/OpenCode behavior remain unchanged.

## Shared Core v1 conformance

The normal reference retains its previous subscribe/send/cancel declaration.
The dedicated test-only conformance mode adds a synthetic startSession
declaration only for the fixed newly spawned fixture process. It verifies its
exact session via get_state before producing the hello. That declaration is not
permission to launch a real Pi process and does not certify existing-session
discovery/read/reconnect. Core still owns independent host grant and
registration. See HARNESS-ADAPTER-CONFORMANCE.md.

## Exact Pi Agent tool lifecycle (same Core adapter)

Additional official source checked at the pinned **v1.12.0** release commit
[145f6b3a](https://github.com/earendil-works/pi/commit/145f6b3a1f9239e82e587ad60a17290227ae1b55):

- [RPC commands and session state](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/modes/rpc/rpc-types.ts)
- [Actual RPC dispatch](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/modes/rpc/rpc-mode.ts)
- [JSON event stream and tool event fields](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/json.md)
- [Agent loop with tool execution/result and subsequent turn](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/agent/src/agent-loop.ts)

The same adapter now handles bounded multi-turn (at most eight) runs: exact
assistant content-block and tool call declaration, argument delta reconciliation,
tool start/progress/end and exact tool-result message/turn reconciliation,
then the next assistant text response and authoritative agent settlement.
The existing Core SDK encoder emits only the established tool.start,
tool.progress and tool.end frames, with exact tool ID/category; a tool
failure emits a fixed sanitized code and does not imply run failure.
Raw argument, result and provider details are not forwarded to Core. No tool
is executed by the adapter; no editActivity, host command, filesystem, usage
or capability escalation is inferred.

For the opt-in fresh host-launched synthetic fixture, get_state must confirm
exact session, zero message count, absent session file and idle empty queue
before registration. Terminal get_state must confirm same session, exact
message count, absent session file and idle empty queue before settlement.
An actual trusted host must independently validate an installed Pi process,
executable and canonical checkout/cwd; RPC get_state does not contain a
checkout authority. This test fixture proves only fixed local subprocess.
Missing actual Pi executable/provider, real permissions, true native launch,
arbitrary tool execution, user accounts, partial/truncated tool calls,
thinking blocks, deferred responses, queued work, retries and reconnect
remain unavailable. Cancellation is demonstrated in the subsequent streaming
assistant turn after a settled tool result, not all possible provider/tool
interrupt races.

The same pinned handler wraps `switch_session` in outer success even when
`data.cancelled` is true. This exclusive reference never sends a switch
command: unsolicited successful responses with either cancelled outcome
disconnect without changing the bound session or issuing a new command.
This is a denied capability, not verified production switch support.
