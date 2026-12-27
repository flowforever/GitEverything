# Agent Harness preview contract

This opt-in, **non-default** module is the frontend interpretation/validation layer of the proposed Agent Harness Protocol v1. It is not an authenticated native runtime, sandbox, executable launcher, permission broker, or full external-agent implementation. Third-party code must not be given direct access to these trusted Host entrypoints.

- `HarnessJsonlReader` accepts bounded UTF-8 LF-separated frames, rejecting malformed input, duplicate keys, unknown fields, unknown capabilities, and unsafe path labels. The transport must be independently authenticated by the native Host before delivering frames.
- `HarnessPreviewConnection` is a Host-owned in-memory ledger. Host approval, connection identity and scope are separate from the adapter's declared capabilities. Existing sessions must be independently verified by the Host before registering a ledger entry; this does not start an external session. Scope includes adapter/connection/account/repository/worktree/generation/session identity. Out-of-order gaps require explicit resynchronization; late/duplicate frames do not mutate unrelated sessions. Delivery and cancellation receipts do not mark a run complete. Message intents require an exact Host-approved draft SHA-256; cancellation cannot carry a draft. Event deduplication retains exact bounded data (4 MiB aggregate UTF-16 estimate per connection); memory exhaustion disconnects and requires deliberate new generation, not silent dedupe pruning. Only bounded reported edit metadata is exposed; no Git-confirmed claim. Usage is retained per request/attempt/agent/source without inventing costs, token fields, or subagent attribution. The Host still owns actual side effects and authorization.
- `readBuiltinHookSnapshot` is an explicit-consent read-only route to the **existing** Codex/Claude Hook metadata IPC. It resolves the actual Git common directory before/after the scoped read. The Host supplies the canonical registered checkout, current generation and approval; no unverified provider account identity is claimed. Event paths are relative metadata labels, not filesystem access. Pending is a reported signal, not authoritative external session control. Follow Latest requires independently confirmed Git diff.
- `BuiltinTurnPreview` can passively observe a single explicitly approved existing host `ReviewEvent` callback/settled native return; it does not launch a provider or receive real external session authority. It mirrors only native session identifier evidence, lifecycle/steering signal, reported cost or unknown, not raw prompts/text, token attribution or sequence guarantees unavailable in the old API.
- Codex and Claude preview availability is currently read-only Hook metadata, not full Codex parity. Actual native session opening, external send/resume/cancel, usage and real provider integration are not implemented by this preview. OpenCode, Pi, Python and custom harness versions are not certified. Existing legacy features keep their own unchanged default paths.
- `agent-harness-reference.py --fixture-jsonl` emits deterministic **synthetic** JSONL for protocol conformance; it cannot run any external agent, network operation or user files.

Focused checks: `pnpm exec vitest run src/test/agent-harness-preview.test.ts`. Regenerate the reference trace using `python3 -B src/lib/extensions/agent-harness-reference.py --fixture-jsonl` and compare against the tracked JSONL. Native isolation and exact versions of real adapter integration remain separate release gates.

## Executable fixed reference transport

The development-only script `scripts/agent-harness-stdio-reference.mjs` starts **only** the reviewed synthetic Python fixture, under an explicit launch approval for profile A or B. There is no desktop startup integration, generic executable picker, shell command, filesystem scope expansion, model provider, or real user message. A/B are synthetic account/repository/worktree identities; the fixed reply is not model output.

On a compatible Linux x64 host (glibc system Python, unshare and bubblewrap with user/network/PID namespaces available):

```bash
node scripts/agent-harness-stdio-reference.mjs --approve-fixed-fixture A
node scripts/agent-harness-stdio-reference.mjs --approve-fixed-fixture B
GE_RUN_FIXED_HARNESS_REFERENCE=1 node --test scripts/agent-harness-stdio-reference.test.mjs
```

The Host verifies the reviewed fixture SHA-256, passes its bytes through a dedicated pipe to a read-only sandbox file, mounts only fixed system Python/runtime libraries, creates separate user/network/PID/mount namespaces, disables further user namespaces, drops all Linux capabilities, requires no-new-privileges and clears the environment. The fixture sees only its own process namespace, synthetic source and temporary/system runtime paths, no user profile or repository directory, and no usable external route. Sandbox proof is validated before connection; unsupported hosts or any isolation/transport/protocol failure stop execution, with no unsandboxed fallback. This fixed reference is not a general malicious-native-plugin sandbox certification. Windows and macOS native transport are not implemented.

The real child exchanges a versioned connect request, hello, exact session/run events, approved fixed-message digest and delivery receipts over bounded JSONL. A cancel receipt leaves the ledger working until the fixture emits its terminal cancelled event; process exit is separately observed. The intentionally fixed `fixture-release-cancel` latch demonstrates this distinction in tests. Unexpected exit/disconnect is not cancellation success. The original deterministic `--fixture-jsonl` trace remains byte-for-byte unchanged.

## External provider interface mapping

`documentedHarnessMapping` lists candidate and unavailable operations for OpenCode and Pi against their published documentation (checked 2026-12-27). Its actual supported set is **empty** until a specific installed version, authenticated/sandboxed native transport, exact session/checkout identity and integration tests verify the capability. It does not call endpoints or run either CLI.

- [OpenCode API](https://opencode.ai/docs/build/api), [SDK](https://opencode.ai/docs/build/sdk/): server-scoped session/location identity, prompt queue receipt, execution event/wait, interrupt, and experimental durable log are distinct. Reconnect an existing verified server-side session, never silently create one.
- [Pi RPC mode](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md), [commands](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc-commands.md): host-owned child session state, prompt/steer/follow-up disposition, abort and session-wide usage require version-specific correlation. Session-file switching does not establish control of an original external process; aggregate usage is not main/subagent attribution.

The design deliberately downlevels unsupported session reopening, event recovery, actual Review integration and usage attribution instead of manufacturing parity.

## Native built-in host-turn opt-in route

`NativeBuiltinHarnessRoute` can be attached by a trusted Core caller to the
existing `runAgentReview` or `runAgentSession` call through the optional
`harnessObservation` property. There is no additional provider invocation.
The pre-existing user's Review/Chat action still owns its native permission
profile, model, checkout and execution. Without the optional property the
normal code path and native arguments are unchanged. The route does not
serialize itself, an approval callback, or raw provider prompts to a plugin.

The host-approved provider, mode, exact legacy request ID, checkout path,
common Git directory plus native worktree toplevel, and opaque generation/session/ref are bound before the
actual existing native invocation, using one private deep-copied transport DTO
before the first async identity read. Identity is re-read before metadata reads; stale/revoked routes cannot be reused, and metadata observer
errors do not suppress the existing user's event delivery. The route sees
only the existing native channel/settled return. Native session IDs and reported
cost are available as bounded evidence; exact original external session
control, real provider account identity, subagent usage and ordered external
event recovery remain unverified.

Cancellation and steering through the optional observation route are **disabled**.
The existing native cancel command accepts a reusable request/session ID and can
seed a cancellation tombstone consumed by a following turn. Native steering
accepts a provider turn ID, not a Core-owned generation handle. A renderer-only
approval cannot establish atomic native run authority. Do not re-enable either
control until a native registry mints an opaque run handle, binds it to the
verified checkout and Core generation at registration, checks it atomically at
control dispatch, and removes only its own registration. Existing user-initiated
legacy controls remain unchanged. The native return still supplies cancellation
completion evidence to the passive observer. Unsupported queue/follow-up/start
or external session-open capabilities remain unavailable through this route.

`src/test/agent-harness-native-route.test.ts` exercises the actual frontend
Review/Session call path at the mocked native IPC boundary. It is not actual
Codex/Claude provider execution or native GUI evidence. The optional route
is not enabled by default; the existing Hook and fixed synthetic reference
remain separate capability sources. User-facing permission UX, fully verified
native worker packaging, external transport version tests and real provider
parity are still separate integration/release gates.
