# Core executable-worker activation transaction (closed)

The standalone worker protocol and installed deployment checks are not an
OS launch, authorization or publication boundary. This module supplies
concrete Core-side transaction mechanics around that boundary. No Tauri
command, renderer API, general launcher, guest import, third-party provider,
registry schema change, executable install, worker packaging, or legacy
Codex/Claude behavior is added.

**Current Core entry**: `WorkerActivationHost::request_execution` takes the
actual native Store plus exact installed ID/digest/app version and returns only
`ActivationDenied` with the real existing readiness blockers. It never
creates a registry epoch/consent token, reads a source path or reveals a
worker/OS handle. An enabled declarative package cannot acquire runtime
authority. No production constructor exists for executable consent,
authenticated private launch or terminal cleanup; each independent authority
contains an uninhabited production seal. A kernel capability/diagnostic,
successful synthetic Landlock test, package manifest, environment request or
renderer flag cannot create one.

**Concrete transaction mechanics**: host-only staging consumes affine
immutable approval and independent private pipe binding with exact package
digest, installed registry epoch, app version, frozen target context,
unique opaque operation/run/generation, worker image digest and authenticated
deployment digest, deadline <=10 seconds, bounded component/context copies and
their digests. The production seals remain closed, so the current actual
registry can only exercise these mechanics in explicit native test fixtures.
The fixture is an installed **declarative** test package; its synthetic
component header and worker/deployment digest pins do not represent a real
executable package, installed executable or signed deployment.

The Core host codec emits exact GEWASM1Q frames and validates exact GEWASM1R
frames matching the independent worker's `plugin-host/src/protocol.rs`.
It verifies immutable component/context digests, strict header/order/length,
nonzero run/generation, exact expected identity, bounded allocations, worker
status whitelist, no supervisor-only status claim or output on a failure,
no trailing bytes. No runtime dependency on the worker crate or Wasmtime
is added. The wire output is untrusted bytes, not a validated UI action.
The test vector uses independently encoded SHA-256 and framing; actual
worker and host cross-process execution still requires real pipe transport.

Lifecycle is one-shot Prepared -> Awaiting -> Terminal -> Taken or Revoked.
Foreign operation/pipe/worker/deployment identities do not invalidate another
operation. A pre-dispatch or invalid frame from the owned pipe fails closed;
duplicate/late results never deliver twice. Old generation, exact target
context change, deadline, registry mutation/disable/re-enable or explicit
revocation clear retained output. Every transition is bounded synchronous
native state under the existing cross-process Store lock and exact epoch,
then local session mutex; no provider, external command or renderer
callback while holding either lock. A concurrent store-lock failure revokes
instead of implicitly reauthorizing.

There is deliberately no production output publisher or dispatch transport.
Returning a test-owned frame/terminal value is not asynchronous UI
publication authority. A future actual launcher must atomically bind
dispatch, private pipes, installed trust, current target resolver/epoch,
consent, and cancellation/termination before sending any data, independently
bound pipe read/write limits and cleanup. It must revalidate all of these
with the actual host delivery state at publication. Local revocation merely
invalidates retained state; it does not certify child termination or provider
cancellation. No private cleanup token can be obtained from a caller-asserted
Boolean, process exit code, or synthetic test result.

## Tests and actual limitations

Seven Rust tests cover:
- real installed Store deny-only request, stale identity and no epoch or
  registry mutation;
- independent binary request digest, malformed/truncated/extra/oversize,
  identity mutations and supervisor-only/failed-result status refusal;
- exact affine approval and worker/deployment/target/epoch binding;
- one-shot request, exact pipe, successful/failed worker status and
  foreign/old-generation replay refusal;
- pre-dispatch and malformed response latching closed;
- real registry disable/re-enable, context drift, deadline, cancellation and
  no late retained output;
- concurrent terminal consumption at most once and local revoke/clear.

No production-host authority is fabricated by tests. Synthetic component
header is never executed. The local Python frame vector and negative
cross-check are independently runnable; Rust compiler/toolchain is not
available locally. Hosted native compilation and test execution still
required.

Actual #152 Linux synthetic Landlock ABI8 + seccomp TSYNC with tiny syscall
allowlist, file/socket negatives and kill/reap is valuable **synthetic-only**
evidence, not a Wasmtime/CLI runtime. Production activation remains blocked
on real executable package storage/validated imports, user consent, trusted
installed deployment signer + actual package provenance, handle-bound
launcher and runtime dependencies, supported OS worker confinement and
hard resource/process ceilings (no platform is implied), real transport
deadlines/reap/late-output proof, and atomic host UI/publication integration.
Existing SDK/provider work remains separate, disabled-by-default, not a
reason to relax any of these gates.
