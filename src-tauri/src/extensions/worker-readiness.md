# Executable plugin worker readiness (closed)

The next-generation native extension broker and separate Wasmtime Component
worker are independent foundations. This change connects **readiness
diagnostics**, not execution, to the authoritative installed extension
snapshot. It adds no renderer command, environment variable, developer-mode
override, runtime activation, process launch, worker discovery, generic host
call, executable manifest or permission grant.

`Store::inspect_worker_readiness` reads the validated immutable registry,
checks the exact installed ID, package digest and app version, verifies
manifest/compatibility and the persisted enable decision, then returns typed
blockers. It never reads package source paths or returns a lease. Neither the
diagnostic nor its contents are an authorization: concurrent disable,
uninstall, revocation or app update must be handled by the future runtime
under its own atomic broker operation. An enabled declarative package remains
non-executable. A malicious worker path or bytes cannot be submitted because
the API has no such argument. No behavior of Codex, existing review, dashboard,
plugin installation or preview enable/disable is changed.

Actual worker protocol: Component API 1.0.0, binary Component only, GEWASM1Q/R
framing, maximum Component 1 MiB and input/output 64 KiB, and supervisor
wall-clock deadline at most 10 seconds. These are protocol declarations, not
evidence of an installed trusted worker or an OS sandbox. Standalone Wasmtime
tests from the prior independent compile workflow do not grant this authority.

## Mandatory boundary before changing the closed readiness type

1. **Immutable executable snapshot**: a separately reviewed manifest version
   accepts exactly one Component blob, with source lock/package digest and
   component digest established together. No live directory, native binary or
   caller-path execution. Current manifest/registry intentionally reject it.
2. **Trusted installed worker**: package the pinned independent worker and
   reviewed Cargo.lock with the signed application. Verify platform signature
   and executable hash against application-controlled installation metadata,
   not plugin input or UI. Check launch identity on the actual opened executable
   object, not a path hash followed by a swappable path launch.
3. **Native confinement**: attest OS filesystem/network/process denial and hard
   CPU/RSS/process limits before sending any real plugin bytes or context.
   Wasmtime no-import guest and memory/fuel/epoch limits are necessary but
   independently insufficient for engine/worker escape or compilation RSS.
   Unsupported platform/process sandbox remains disabled. Process-tree kill,
   reap, pipe closure, bounded stderr, actual post-death result isolation and
   no inherited environment/handles require real per-platform tests.
4. **Scoped authorization**: Core resolves exact immutable repo/worktree/MR
   context and generation, checks manifest declarations, requests explicit
   per-operation user consent, and mints a broker instance/grant/ticket under
   authenticated installed identity. Snapshot or Diff read is separate from
   execution permission. Pass only the approved immutable typed copy as bounded
   data; no paths, credentials, host handles, arbitrary imports or live callbacks.
5. **Transactional lifecycle**: store enable/revoke/uninstall and broker
   activation must share a lifecycle generation with checked atomic begin,
   cancellation, result publication and teardown. A source update never
   inherits a prior digest grant. A registry read-only readiness report cannot
   activate anything. A stale worker frame or old native session cancellation
   token cannot terminate or publish into a new run. Revalidate the exact
   installed generation and broker ticket before publishing typed, validated
   output once. An enqueue/cancel request is not a terminal receipt.
6. **Acceptance**: actual signed packaged worker provenance, platform sandbox,
   escape/permission negatives, immutable fixture input, cancellation,
   timeout, duplicate/late result, disable during work, app-version change,
   cross-window revocation and failure cleanup. Only after these gates may a
   narrow pure-transform route be enabled. No AI process, live broker callback,
   generic IPC or network execution is implied.

The current report has only blocker variants; there is deliberately no
"ready" constructor, renderer override or simulated capability success.
