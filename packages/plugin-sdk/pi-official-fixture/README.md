# Actual official Pi Agent idle RPC conformance (developer test only)

Linux only. This opt-in test installs the official exact
`@earendil-works/pi-coding-agent@1.12.0` into a fresh disposable directory.
It is not a GitEverything plugin worker, installer, provider login, or
production launch path. No package lifecycle scripts run.

Primary source: [Pi v1.12.0](https://github.com/earendil-works/pi/tree/145f6b3a1f9239e82e587ad60a17290227ae1b55),
[package manifest](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/package.json),
[RPC commands](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/rpc-commands.md),
[RPC implementation](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/modes/rpc/rpc-mode.ts),
[CLI options](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/cli/args.ts).
npm registry exact 1.12.0 metadata reports tarball
`https://registry.npmjs.org/@earendil-works/pi-coding-agent/-/pi-coding-agent-1.12.0.tgz`
with SHA512 SRI:
`sha512-DI7YaoRnLoudJD1Foj+eN1aqTuXowMkM8Biix+IAstlSNPOMSdcESqQO8/YGLenf/JZOBzt5Cgc4FZs+ZANtXQ==`.
The registry's published SLSA attestation payload names the same SHA512,
tag, official repository, exact commit and build-binaries.yml invocation
51829085386/attempts/1. This is an observed registry payload, not independent
verification of its Sigstore signature or reproducible equivalence to source.
The package root lock has 121 exact registry tarball entries with SHA512;
lock SHA256 ecdd9650ce2537e3fb54e2b1f0896e303468bc38210c32707e8c5079a7f9ca56.
`npm ci --ignore-scripts` enforces those integrity values and never runs
lifecycle scripts. No global/user npm configuration or credentials are read.

Run with Node v24.24.0, npm, Linux util-linux, Git and an environment allowing
unprivileged user/network/mount/PID namespaces and chroot:

    bash packages/plugin-sdk/pi-official-fixture/run.sh > actual-pi-idle-rpc.json

A network-enabled acquisition step obtains only locked registry packages;
the executable executes **after** a fresh network namespace with loopback
only and no routing table entries, a separate PID namespace, a chroot with
read-only system/runtime/installed package and checked-in SDK files, no
original HOME, no ambient credentials, private Git checkout, and cleared
environment. The fixture uses explicit `--agent-dir`, `--session-dir`,
`--no-session`, `--no-tools`, `--no-extensions`, `--no-mcp`, `--no-skills`,
`--no-prompt-templates`, `--no-themes`, `--no-context-files`. It never starts a
model or sends a prompt, never loads an extension or executes tools. It drops
capability bounds and sets no-new-privileges. This is test isolation, **not**
a production sandbox qualification. Any missing namespace capability fails.

Required actual observations: executable reports 1.12.0; fresh get_state
yields no model, no messages, no queued work, no session file; clear_queue
returns exact empty steering/followUp and an exact unsolicited empty
queue_update precedes the reply; abort acknowledges while idle; get_state
still has the same exact generated session ID, no messages, no queued work;
normal process exit, no terminal/run events or provider execution. The
actual wire uses the existing SDK decoder and shared idle/empty-queue
oracles. Raw stdout/stderr bytes, executable and manifest digests, exact
commands and source lock digest are retained; Git fixture is unchanged.
No successful run receipt is fabricated from the idle abort response.

A live external model, nonempty interactive queue, cancelled switch
extension handler, arbitrary tool execution, production launch/permissions,
and existing-session attach/reconnect are **not** covered. They require
independent actual-provider capability and authority; the closed synthetic
adapter tests remain separate. The official Pi docs state switch_session
may return outer success with data.cancelled=true; no switch command is
issued here because it is outside the test's supported authority. The
runtime observed real idle queue_update shape; the existing adapter now
permits only that exact empty shape in idle protocol phases without
granting, issuing a receipt, or emitting a Core run event.


## Actual Pi streaming on a deterministic private endpoint

Run all four independent real Pi processes with **one** exact dependency
install (or `stream` for only the three active cases):

    bash packages/plugin-sdk/pi-official-fixture/run.sh all > actual-pi-stream.json
    node packages/plugin-sdk/pi-official-fixture/core-replay.mjs actual-pi-stream.json

The pinned primary [models documentation](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/models.md)
documents literal-dummy-key `models.json` for a local compatible endpoint;
the pinned [CLI](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/cli.md)
documents exact `--tools read` allowlisting, and the
[JSON events](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/json.md)
document actual stream events. A tiny test-only C helper activates only
`lo` in each already fresh user/network namespace. There is still no external
interface or route. Inside each chroot the controlled Node SSE server binds
127.0.0.1 only, configures one private model with a literal dummy key, and
accepts exactly two authorized local requests (both must declare read only).
No downloaded model, external inference, real account, shell tool, or
provider credential is used.

- Complete: real Pi accepts a private prompt, consumes deliberately split
  multibyte Chinese SSE bytes with literal U+2028, executes its built-in
  read-only tool once on the exact synthetic fixture file, and returns exact
  bytes to the local endpoint. Stable toolCallId, args, result content and
  final assistant stream reconcile; terminal completed is after actual
  agent_settled and exact idle same-session state.
- Cancel: same read first turn, hold the second SSE stream open after the
  exact second-turn text delta. Existing reference sends clear_queue then
  abort; the actual HTTP socket closes **before** test cleanup; exact
  queue_update/clear response are empty, actual settlement is aborted,
  cancel receipt remains distinct from terminal cancelled; no third request
  or replay.
- Denied: the local endpoint attempts non-allowlisted write (no command);
  actual Pi emits Tool write not found, matching error event without any
  written file, then its second controlled response completes. This is a
  tool denial, not a failed whole run. Exact read/write tool event identity
  and actual raw errors are preserved without leaking raw data into Core.
- Idle stays independently covered by its previous no-model route.

All case profiles, sessions and synthetic Git checkouts are independent;
Git HEAD, tracked contents and clean status are unchanged and no session
files are left. The existing SDK decoder/adapter directly drive actual Pi.
The actual system prelude and single text block user message shapes are
reconciled with exact start/end and terminal digest (never emitted as Core
content). The same original Core parser/ledger independently replays the
raw bytes and exact normalized events, rejects foreign identities,
distinguishes cancel receipt from settlement, rejects stale/late and
revoked events, and preserves no real authority. Actual external provider
model quality/credential handling, real production permission dispatch,
nonempty queued behavior, switch/resume, interrupted tool execution, and
arbitrary third-party tool safety are outside this closed demonstration.

## Actual private session switch/resume and nonempty queue (separate opt-in)

These two independent developer fixtures run only the pinned official Pi
1.12.0 executable and existing locked installation. They do not attach to any
user's account, session history or repository, expose new product capabilities,
or revise the four earlier proof cases. Run only these new cases:

    bash packages/plugin-sdk/pi-official-fixture/run.sh session > actual-session.json
    bash packages/plugin-sdk/pi-official-fixture/run.sh queue > actual-queue.json
    node packages/plugin-sdk/pi-official-fixture/lifecycle-replay.mjs actual-session.json actual-queue.json

The same disposable namespace, chroot, cleared environment, no external route,
npm integrity and no-lifecycle-script checks remain in place. The session case
does not activate loopback or run a model. It writes two fixed exclusive 0600
synthetic JSONL v3 session files into the fixture's fresh private directory,
with different known IDs and one synthetic user history entry each. Official
Pi returns switch success with `cancelled:false`, exact A→B→A state and history;
a separate fresh process explicitly resumes A. The original raw file prefix,
exact history, entry IDs, current leaf, no extra files and unchanged synthetic
Git are checked. **Resume is not read-only:** Pi opens a persisted session
manager even after `--no-session` startup. In the first strict test attempt
it appended a thinking-level record, rejecting the byte-equality assertion.
The revised fixture validates only bounded append-only metadata of that exact
type, off level, unique ID, exact previous parent, valid timestamp and no
unknown fields, then retains both original and final file digests. Any changed
history or other record fails. This is not authority to open a real session
file. Primary implementation: [runtime switchSession](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/core/agent-session-runtime.ts)
and [session format](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/src/core/session-manager.ts).

The queue case uses a single deterministic private SSE response (read-only
tool allowlist, no tool call) held open at a known text delta. The test driver
explicitly sends one steering and one follow-up draft; actual Pi reports
both queued and pending count two. Only then it sends clear_queue, verifies
both exact returned drafts and an actual empty queue update, sends abort,
waits for actual settlement and HTTP socket closure before fixture cleanup,
and verifies the same session idle and neither draft in session messages.
One request only; no replay or other execution. The prior no-tools diagnostic
was rejected by the existing strict adapter at a system message omitting
`toolsAdded`; it is not a positive queue proof. The fixture instead uses the
previously verified read-only configuration, without broadening that parser.
See [official RPC queue commands](https://github.com/earendil-works/pi/blob/145f6b3a1f9239e82e587ad60a17290227ae1b55/packages/coding-agent/docs/rpc-commands.md).

The current closed SDK reference intentionally cannot issue steering, own
a nonempty queue or switch an existing session. At the actual first nonempty
queue event it disconnects and revokes; it emits no successful Core cancel
receipt or terminal event. Subsequent queue cleanup belongs only to the fixed
fixture driver. The offline replay independently decodes raw transcripts,
reconciles exact prefix/session/command identity, validates the existing Core
parser and ledger, and proves the old adapter cannot silently rebind or create
a receipt: unsolicited successful or cancelled switch forms are rejected; the
actual queue's four prior frames contain no cancel/terminal, and the working
ledger is revoked. A real `cancelled:true` switch requires an extension hook;
none is loaded, so actual cancelled-switch behavior remains unverified rather
than simulated as a provider success. Existing-session authority and
interactive queue/steering/cancel ownership require a separately reviewed
host capability and fresh generation/transport binding before implementation.
No external inference, production authority, native application or build.
