# Isolated WASM Component host foundation (private, not app-integrated)

This independent Rust crate implements a narrow versioned WIT transform ABI
and one-request/one-response Component worker. It does not modify the preview
installer or GitEverything's main app, resolve plugins, confer capability
grants, read repository files, or execute installed third-party plugins.

## ABI and security boundary

`wit/isolated-transform.wit` defines Component API 1.0.0, exporting only
`abi-version()` and `run(list<u8>) -> list<u8>`. The input must be a
Core-authorized immutable copy of context. The output is untrusted data;
Core must validate its own typed result, exact revision and permissions
before consuming it. **No imports** are linked, including WASI filesystem,
environment, clocks, random, socket/network, processes or forged broker
interfaces. The host verifies the exact export names and typed signatures.
This foundation supports a pure transform, not live broker callbacks or
provider/session/automation execution.

Wasmtime is pinned to 52.0.1, a stable security release dated 2026-12-22.
Only std/runtime/component-model/Cranelift features are selected, no
default features, WASI, async, threads, GC, cache, profiling or debugger.
Only binary Component headers are allowed; no native/precompiled object
deserialization, arbitrary paths, ambient preopened directories or runtime
package loading.

Resource limits: 1 MiB component input, 64 KiB context input and 64 KiB
response, one 16 MiB linear memory, two tables with at most 4096 entries
each, eight core instances, 512 KiB guest stack, 10M fuel and 1s epoch
interruption. Wasmtime's per-memory limiter and one-memory limit bound
guest linear memory, not all compiler/host RSS. The outer process hard
wall deadline (1 ms–10 s) includes process launch, compilation, instantiation
and execution after separately verifying the worker binary.
The worker never emits arbitrary guest errors, just fixed status and valid
bounded response bytes.

The supervisor launches only its host-supplied verified worker binary and
uses a cleared environment, fixed private pipes and one process per request. The supervisor exposes an optional
atomic child-start signal used by synthetic cancellation tests to prove an
actual worker was spawned before cancellation/timeout; no guest callbacks.
The frames include nonzero run ID, immutable context generation, component
SHA-256, input SHA-256, length bounds and exact EOF. Late/mismatched frames,
stale generations, cancellation and timeouts cannot be accepted as a
successful response. No request can specify a path, host command, token,
or capability handle. A canceled worker is killed/reaped; a later run starts
a fresh process. The worker is not exposed through application IPC.

**A separate process and Wasmtime sandbox are not an OS sandbox.** The
worker's executable identity check is a foundation only; it assumes the
Core's installed worker path cannot be swapped between verification and
execution. Before allowing third-party code, verify signed worker packaging,
process launch identity/TOCTOU, actual OS filesystem/network/process
confinement and hard OS memory/CPU limits. Compilation may consume more
host memory than the guest limiter. A malicious engine escape would be
outside this worker's current OS trust model. Do not enable it in a user-facing
plugin registry until those gates pass.

## Verification

```bash
cargo +1.98.0 generate-lockfile --manifest-path plugin-host/Cargo.toml
cargo +1.98.0 test --locked --manifest-path plugin-host/Cargo.toml --jobs 2
```

The source contains synthetic WAT-only tests for real Component invocation,
ABI rejection, forbidden imports, memory/fuel/epoch and response limits,
framing/digest/late result rejection, real child cancellation and subsequent
fresh execution. WAT is a dev dependency only. No repository data, credentials,
third-party plugin, network calls or application binary is used in the tests.

This environment lacks Rust/Cargo; **the tests are authored, not executed or
compiled here**, and Cargo.lock is intentionally not invented. The independent
`ci/compile-test.yml` is a non-active workflow proposal: generate one exact
lock candidate, verify the same digest on Linux/Windows/macOS, run only this
crate's compile and tests, and retain the lock for dependency/security review.
After reviewing the generated lock and proving compile/test, commit that lock
before any packaged integration. The root app's separate lock and release
workflow remain unchanged.

Primary reference:
- [Wasmtime 52.0.1 release](https://github.com/bytecodealliance/wasmtime/releases/tag/v52.0.1)
- [Pinned dependency feature declarations](https://github.com/bytecodealliance/wasmtime/blob/v52.0.1/crates/wasmtime/Cargo.toml)
- [Pinned typed Component calling semantics](https://github.com/bytecodealliance/wasmtime/blob/v52.0.1/crates/wasmtime/src/runtime/component/func/typed.rs)
- [Wasmtime Store limits](https://docs.wasmtime.dev/api/wasmtime/struct.StoreLimitsBuilder.html)

The G3 runtime gate from the implementation specification remains open: only
this pure WASM transform is defined. In particular, permitted Host I/O stall
cancellation is a future separate test, not inferred from the guest CPU loop.
Native adapter OS authority and all cross-platform sandbox claims remain
separate mandatory gates.
