# Private authorized-snapshot Component ABI2 (not app-integrated)

The existing 52.0.1 Wasmtime worker remains a pure ABI1 transform. Its public
GEWASM1Q/R stdio route still rejects every import; the default worker cannot
select this ABI2. No package, renderer, environment, input frame or developer
metadata can mint the new capability. A future independently authenticated
native issuer must prove signed executable installation identity, actual OS
containment and hard resources, exact owner consent, one-time issuance,
current context and immutable material before launching/invoking a worker.

This private source defines an actual Component execution entry accepting one
non-Clone affine SnapshotGrant (uninhabited outside tests until the real
native issuer exists). It binds the exact run UUID, generation UUID,
component digest, input digest and independent authorized-snapshot digest,
bounded bytes and a short monotonic deadline. ABI2 deliberately accepts only
empty request input; the snapshot contains the exact host-approved immutable
payload. Its exported run takes no parameters, avoiding a guest input
canonical realloc phase before permission is enabled.

Only the single exact versioned Component import
`giteverything:extension/authorized-snapshot@1.0.0` is linked and its one typed
function `read() -> list<u8>` copies out the held snapshot once. No WASI
filesystem, clocks, environment, network, process, random, credential,
package loader, repository handle, asynchronous callback or arbitrary host
command is registered. No actual Host I/O occurs. The reservation is enabled
after actual ABI version 2 and exact typed no-input run lookup, never during
core start or abi-version. A pre-run read, second read, omitted read or expiry
poisons output; a trap/timeout never publishes bytes. The exact typed result
is still untrusted and must be validated by the existing Core-side output
publication path before any user-visible use.

Memory, table/instance, stack, fuel, epoch and maximum output remain the same
as ABI1. The host read consumes at most one copied snapshot of at most 64 KiB.
Actual OS hardened worker process identity, compilation/host RSS/CPU limits,
outer hard deadline, cancellation/reap and authenticated transport delivery
remain mandatory; no new production route is registered.

The synthetic WAT component exercises the actual Component linker lowering
and one authorized read. Added Rust tests cover immutable grant identity/
digest/expiry/bounds and state consumption, default ABI1 rejects import,
ABI2 exact read, forbidden/additional import, ABI mismatch, denial during
core start/ABI, replay/omission and actual fuel/epoch limits. These tests are
authored, not compiled or executed in this local environment (no Rust,
Cargo, Wasmtime or WAT compiler). They must run in the existing independent
worker crate CI, without app packaging or authentic external plugins.

Reference: Wasmtime 52.0.1 Component Linker and typed LinkerInstance
func_wrap documentation; WebAssembly Component Model canonical ABI. No new
dependency or lockfile change.
