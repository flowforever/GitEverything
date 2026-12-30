# Linux isolated Component worker reference (private, synthetic only)

The existing locked `plugin-host` already executes a binary Component with
exactly two exports, no imports at all, immutable byte input and output, 16 MiB
guest memory, fuel/epoch limits and framed identities. It is not yet wired to
the application: Core's `component_snapshot`, `worker_provenance`,
`worker_activation` and readiness/consent are intentionally closed. A plain
child process isn't an installed native OS sandbox.

This separately scoped Linux-x64 hosted check builds ONLY the existing locked
standalone worker plus one fixed synthetic fixture exporter (no app build).
It imports a minimal private rootfs with the actual built worker and exact
dynamic dependencies from the disposable runner, all content SHA-256 recorded.
No image registry, external guest, precompiled untrusted WASM, plugin install,
repository, credential or provider input. Alongside existing WAT negatives, the first-party dependency-free no-std Rust
guest under `examples/rust-transform-guest/` is compiled twice into
`wasm32-unknown-unknown` by exact Rust 1.98.0 and compared byte-for-byte.
The fixture-only encoder uses the existing locked wasm-tools 0.264.0 crate
versions to verify zero core imports and embed the actual checked-in WIT,
then validate a Component with the real ABI. The worker itself independently
rejects imports and checks its typed exports. A non-echo XOR byte transform
has an independent exact output oracle, including zero and high bytes. No WASI,
Cargo script or external component generator is installed. The guest's
dependency-free lock and standalone worker lock are checked by the hosted
`--locked` builds; no new resolved package/version, only existing direct
fixture dev-dependency references. Nothing in the worker/app calls this helper.

The runner creates one immutable-rootfs container per fixed echo, forbidden
import, CPU-loop, actual Rust-produced Component, and cancellation case. It requires actual Docker default
seccomp, network none, IPC none, private cgroup namespace, read-only rootfs,
no binds/devices/ports or added capabilities, drop ALL, no-new-privileges,
UID/GID 65532, no inherited host environment, 512 MiB memory/swap limit,
one CPU, 64 PID/thread limit, bounded file handles and no core dump. The
controller independently checks actual container inspect state/limits before
start and actual process exit, then validates raw exact wire request and
response identities, status and bounded bytes. A fifth worker must actually
start, then be killed with no result accepted; all exact owned containers
are removed and checked absent on successful proof or ordinary negative/timeout. A daemon-side create/import that completes after a client failure can outlive a bounded cleanup attempt; such exceptional daemon/runner failure yields no positive proof and the disposable runner is discarded. The exact local socket and unique owned name/tag are always checked before removal. Outer wall/time and
output caps apply to echo/import/loop/Rust transform; guest import denial/fuel/epoch are actual
worker outcomes, not merely configuration. A container kill is distinct from
a guest cooperatively acknowledging cancellation.

Hosted invocation (dedicated private validation branch only; exact immutable source scope gate):

```sh
rustup toolchain install 1.98.0 --profile minimal
rustup target add --toolchain 1.98.0 wasm32-unknown-unknown
python3 -B plugin-host/ci/confined_worker.test.py
python3 -B plugin-host/ci/confined_worker.py > "$RUNNER_TEMP/confined-worker-result.json"
```

This is **not** a proof of a secure native installed-worker sandbox. Docker's
actual inspected configuration is not the same as a native kernel exploit
containment test, and configured cgroup limits are not necessarily individually
stress-tested. The helper requires a real disposable GitHub-hosted Linux
runner with Docker. Local Python tests use synthetic metadata/frames only;
local cloud has no Rust/Docker, so actual compilation/container execution must
be verified by separately scoped CI. Do not enable external execution from
the app based on this receipt.

## Remaining Core integration (concrete boundaries)

1. Keep independently authenticated actual package source and immutable
   executable Component snapshot (one blob, exact hash, parser actual types)
   in a separate executable registry schema. Existing declarative v1 cannot
   grant execution and descriptor metadata cannot become authority. Tie
   install consent to package + source lock + app compatibility and a native
   user-selected exact target; no raw renderer program path.
2. Ship an exact host-owned platform/architecture worker only when build
   provenance and independent installer inspector prove it is included.
   Authenticated release/deployment manifest key must be independently
   provisioned, platform signing and actual installed file identity verified;
   no mutable PATH/name/claim fallback and no arbitrary command from guest.
3. Implement platform-specific atomic launch from retained exact executable
   identity, OS confinement (Linux actual restrictive filesystem/network/IPC
   and process policy, Windows restricted token/job/ACL, macOS supported
   sandbox), hard CPU/RSS/process limits, no inherited resource handles.
   Verify actual worker process/token and cancellation of its tree; do not
   promote this hosted OCI reference to native sandbox success.
4. Join that private launch receipt with Core's existing affine
   `worker_activation` approval, exact registry epoch, context generation,
   package/worker/deployment digest and private pipe; dispatch only immutable
   authorized bytes. On revoke, timeout, cancel, app/window close or stale
   context terminate the exact process, require cleanup and ignore late or
   foreign results; no registry locks across guest execution.
5. Validate typed output into a strictly scoped, capability-free host
   contribution from the current target, never a command or URI. Structured
   My Work/Repo UI actions remain host-owned declarative actions (no dynamic
   callback). Future capability-bearing WASM interfaces need individually
   brokered scoped permissions and independent host-I/O stall cancellation,
   not just the pure transform's guest timeout.

Production authority remains false until these actual cross-platform gates
pass; existing app routes and stable package are untouched.
