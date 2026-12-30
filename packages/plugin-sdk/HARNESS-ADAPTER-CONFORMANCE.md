# Harness adapter conformance and registration

GitEverything already has one normalized Harness Protocol v1 contract:
`harness-reference.mjs` encodes the limited SDK reference surface, and Core's
`agent-harness-contract.ts` and `HarnessPreviewConnection` parse, validate,
negotiate, register and correlate normalized frames. Do not add a parallel
runtime broker or register arbitrary provider executables through SDK data.

| Source | Current verified boundary |
| --- | --- |
| Codex / Claude | Existing application-native Review/Session paths; optional passive metadata mirror, no fabricated external session or event sequence. Existing behavior remains unchanged. |
| Pi (1.12.0 reference) | Actual fixed synthetic RPC child; opt-in newly host-launched fixture registration, stream/settle and cancel; real installed provider not verified. |
| OpenCode (2.3.2 reference) | Actual fixed synthetic loopback V2 HTTP/SSE service; fresh fixture session registration, stream, cancel, terminal readback; real installed provider not verified. |

The common fixture registration descriptor is a developer test shape only.
It declares existing Core capability names with explicit unsupported values,
`nativeAuthority=false`, `providerInteropVerified=false` and
`releaseEligible=false`. The fixed conformance helper accepts only Pi and
OpenCode; nothing else launches or registers. It uses the existing
provider-specific projections and actual local fixtures, not a new provider
client. Both can supply normalized start/send/subscribe/cancel frames to the
same Core parser. Pi's default reference remains unchanged; for the dedicated
fresh owned synthetic child, an opt-in startSession declaration enables the
existing Core host-launched registration gate. No discovery or original
external session capability is inferred.

## Host registration/intent contract

1. A host must independently authenticate the exact provider/source, establish
   transport, account, repository, Worktree, generation/session and run identity,
   and require explicit permission. A provider-supplied hello is never the
   source of authority.
2. Core intersects its host capability grant with the declared hello and
   registers the independently confirmed host-launched/verified external
   session. No supported declaration can expand a grant. Neither fixture is
   evidence of real provider availability or external session ownership.
3. Events and receipts must bind exact identity. Provider-specified raw
   sequencing is not blindly accepted: normalized Core sequence is independent.
   Receipt/acknowledgment never creates terminal state, and cancel must have an
   exact separate terminal event. Late/foreign events, mismatched receipts,
   duplicate sequence, unknown payload and revoked scope fail closed.
4. The existing preview `authorizeIntent` requires an active run. This
   conformance test authorizes receipt correlation after the normalized start
   event for an already executed synthetic fixture. It does **not** demonstrate
   a pre-dispatch production grant for real session start/prompt. A future
   production host must bind the exact approved draft and session before
   sending any request, then register/correlate the approved intent with the
   actual started run; no new permission is implied by this test.
5. Pi and the pinned OpenCode V2 variant do not provide independently verified
   run-scoped reconnect/cancellation across concurrent executions. The
   respective fixtures deliberately use one exclusive run, no real network
   provider or account, and no arbitrary launch or command. Unsupported
   discovery/reconnect/review/usage/steering/queue stays explicit.

Run the fixed test helper via Node (no real agent):
```sh
node packages/plugin-sdk/harness-reference-conformance.mjs pi cancelled
node packages/plugin-sdk/harness-reference-conformance.mjs opencode completed
```
Then the actual Core parser/ledger regression:
```sh
pnpm exec vitest run src/test/agent-harness-adapter-conformance.test.ts
```
It exercises both provider-shaped real local fixtures for success,
cancellation and failure, exact host capability intersection, scoped receipt
and terminal, late/replayed/foreign events, revoked host, unsupported
registration, and the existing Codex passive callback mirror without changing
any Core application/provider code. Actual installed provider and native
integration remain separate acceptance requirements.
