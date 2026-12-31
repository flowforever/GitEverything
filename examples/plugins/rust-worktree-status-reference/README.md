# Rust authoring reference: read-only Worktree status

One capability, two execution forms. The host supplies an immutable, typed
Worktree status snapshot; neither extension reads Git, the filesystem, an
account, a provider, or a network. This **first-party synthetic reference**
does not register/enable a production plugin or authorize a native process.

## Same authoring contract

The `contract` crate defines the fixed versioned input and result:

| Host snapshot (exact bytes) | Meaning |
| --- | --- |
| opaque call ID, generation | native correlation, **not authority** |
| object ID length + exact HEAD | 20-byte SHA-1 or 32-byte SHA-256, no branch guessing |
| staged/unstaged/untracked/conflicted | bounded counts (total <= 4096) |
| result | exact same snapshot + Clean / Dirty / Conflicted |

The input has 81 bytes and the result 82 bytes, no paths, URL, opaque handles,
code, commands or token. Both Rust implementations use the exact same
dependency-free pure function in `contract/src/lib.rs`:

```rust
let snapshot = Snapshot::decode(&host_supplied_snapshot)?;
let summary = compute(snapshot, &mut Budget::new(COMPUTE_STEPS))?;
let exact_result = summary.encode()?;
```

The independent host validates output against its own exact request and state
derivation (not the guest's claimed scope). The example's deterministic
synthetic data has 2 staged, 1 unstaged, 3 untracked and 0 conflicted files,
with synthetic HEAD; its result is Dirty. No private or real user data is read.
In the future Core materializes this snapshot from the current authorized
repository/Worktree and actual immutable Git identity. That host permission
boundary is separate; neither WIT nor a native process is a grant.

## How the two Rust implementations differ

- **WASM Component**: `guest/src/lib.rs` compiles for
  `wasm32-unknown-unknown` with no WASI or imports. The fixed componentizer
  `plugin-host/examples/worktree-status-component.rs` uses the exact
  `isolated-transform@1.0.0` WIT byte ABI and existing pinned wasm-tools
  dependencies from the independently verified #222 Rust worker candidate.
  The real worker validates types/imports, frame identity, memory/fuel/epoch
  and output before Core can use the data. One exact produced Component
  digest is reused unchanged across Linux/Windows/macOS consumers. Do not
  rebuild separate platform-specific WASM artifacts and claim identical bytes.
- **Rust native Sidecar**: `sidecar/src/main.rs` implements the same typed
  contract via fixed stdin/stdout binary request/result, native executable
  built and pinned independently for every OS and architecture. No arbitrary
  CLI commands, cwd, Git operation, network or credentials. The reference
  binary includes explicit synthetic panic/stall fault modes for tests only;
  it is not a shipping companion or trusted installed worker.

The developer-facing example does not change GitEverything's SDK/WIT,
production registry or existing behavior. `host/src/lib.rs` demonstrates a
**synthetic** native-owned context generation/registry epoch, one-shot call
lease and result acceptance; real Core implementation uses its own immutable
verified identity, exact installation epoch and private launcher receipt.

## Exact test recipe (reviewed private hosted pipeline, not enabled here)

```sh
rustup toolchain install 1.98.0 --profile minimal
rustup target add --toolchain 1.98.0 wasm32-unknown-unknown
# Default members exclude the wasm-only crate.
cargo +1.98.0 test --locked --manifest-path examples/plugins/rust-worktree-status-reference/Cargo.toml
# Linux producer: compile the first-party core module once with exact pins.
CARGO_TARGET_DIR="$RUNNER_TEMP/ge-worktree-reference-guest" \
CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUSTFLAGS="-C link-arg=--export-memory -C link-arg=--max-memory=16777216" \
cargo +1.98.0 build --locked --release --manifest-path examples/plugins/rust-worktree-status-reference/Cargo.toml \
  -p ge-worktree-status-guest --target wasm32-unknown-unknown
# Build the fixed standalone worker + encoder once; requires #222's exact
# existing dev dependencies. No application or installer build.
cargo +1.98.0 build --locked --manifest-path plugin-host/Cargo.toml \
  --bin ge-plugin-host --example worktree-status-component
# Hosted exact producer binds the actual core SHA and records output.
GE_FIXED_WORKTREE_CORE_SHA256="$(sha256sum "$RUNNER_TEMP/ge-worktree-reference-guest/wasm32-unknown-unknown/release/ge_worktree_status_guest.wasm" | cut -d' ' -f1)" \
  plugin-host/target/debug/examples/worktree-status-component > guest.component.wasm
python3 -B examples/plugins/rust-worktree-status-reference/reference-proof.test.py
```

On each real native OS/architecture, build only the Sidecar and synthetic host
fixture exporter from the same locked source, using an explicit native target
(`x86_64-unknown-linux-gnu`, `aarch64-unknown-linux-gnu`,
`x86_64-pc-windows-msvc`, `aarch64-pc-windows-msvc`,
`x86_64-apple-darwin`, or `aarch64-apple-darwin`); never cross-name a
binary and infer native execution. The actual producer must separately record
exact checked-out source/tree, Rust host/target, Cargo lock SHA, raw Component,
native binary SHA/size and verified ELF/PE/Mach-O architecture. Authenticate
actual CI run/job/attempt/upload digest and raw archive before creating
immutable consumer pins. A manifest or a user-supplied digest is not authority.

`reference-runner.py` contains the fixed first-party parity consumer with
bounded child I/O and strict raw wire verification. Its immutable reviewed
producer map is intentionally empty until actual producer artifacts are
independently authenticated; it cannot run arbitrary binaries using caller
provided environment flags. A future scoped job stages only the four exact
pinned inputs into the fresh hosted private directory and records actual raw
same-byte typed output on each platform. The Linux OCI reference is a separate
actual confinement fixture; native Sidecar tests do not establish its sandbox.

## Independent failure semantics

| Scenario | Scope of proof |
| --- | --- |
| Pure function compute budget exhaustion | fixed deterministic authoring budget test; not Wasmtime fuel |
| Wasmtime CPU fuel exhaustion | separately actual #222 fixed worker loop proof; never interpreted as host I/O timeout |
| Stalled host snapshot API | synthetic native response channel with real monotonic deadline; late reply has no consumer |
| Cancel / registry or context revoke | synthetic host generation lease retires, exact old result never accepted, newer result accepted once |
| Native Sidecar panic | actual fixed Rust reference child abnormal exit, host survives and next trusted child succeeds |
| Native Sidecar stall | actual fixed child deadline, exact kill/reap, no output accepted; next child fresh |
| WASM and Sidecar typed result parity | exact actual compiled authoring outputs needed; local Python raw verifier tests are synthetic only |

There are 2 shared Rust contract tests, 3 host fixture tests, 3 actual native
reference Sidecar tests, and 2 independent Python verifier tests. This
snapshot has no local Rust compiler, so native Rust and WASM compile/run are
authored, not executed. The existing #222 actual Rust XOR guest and OCI
worker evidence is not evidence of this new Worktree status guest parity.
The actual Sidecar sandbox, authenticated deployment/installed identity,
atomic launch, process-tree containment, real repo scope/API permissions and
typed Core publication remain separate gates. No production authority is
conferred by this authoring reference.
