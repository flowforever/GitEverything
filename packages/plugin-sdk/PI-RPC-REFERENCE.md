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
queues empty (foreign queued work is denied). Only then issue `abort`;
the response confirms handling but is insufficient for terminal status.
The low-level `agent_end` is also insufficient. Require the full
`agent_settled` evidence with the matching aborted/final-message outcome,
the correlated prompt and abort responses, and a fresh correlated idle
`get_state` for the same synthetic session. Only then emit normalized
terminal completed/failed/cancelled. Late, foreign, duplicate, malformed or
unreconciled events disconnect the reference. Actual provider error, queueing,
partial streams, recovery, session switch and process isolation require
independent version-specific protocol conformance.

The fixture's actual local command/stream tests cover both confirmation and
failure, including wrong session on final state, rejected queue disposition,
retry, late events, wrong abort outcome and foreign queued work. This proves
our deterministic translation against a synthetic implementation shaped
from documented protocol, **not actual Pi version/provider behavior**.
The trust profile, native consent, signed release pipeline, and existing
Codex/Claude/OpenCode behavior remain unchanged.
