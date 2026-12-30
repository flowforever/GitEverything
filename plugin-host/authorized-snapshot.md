# Private authorized-snapshot Component ABI2 (not app-integrated)

The existing 52.0.1 Wasmtime worker's public GEWASM1Q/R stdio route remains a pure ABI1 transform that rejects every import; the default worker cannot select this private ABI2. No package, renderer, environment, input frame or developer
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

## Private ABI2 transport and owner completion prerequisites

The Core and worker contain byte-identical, separately compiled GEWASM2Q/R
codecs with independently calculated golden frame SHA-256 fixtures. They bind
native run, window generation and one-time transport lease nonce, component
digest, empty-input digest and immutable snapshot digest. Request and response
lengths are bounded before allocation, exact magic/digests/EOF and worker
status are checked, failure responses carry no bytes. No raw byte Debug,
serde, path, token or authority is exposed. The frame's opaque identity is
not a capability and no untrusted frame can select the worker's ABI2 entry.

The private worker wire entry requires a separate independently held affine
WireSnapshotGrant with exact same frame identity and held immutable snapshot
copy; it rejects wrong lease, generation, digest or malformed frame before
calling the existing privately authorized Wasmtime ABI2 entry. The runtime
rechecks the original grant again. The production signer/issuer is still
uninhabited and no stdio/IPC/main switch, deployment or guest-controlled host
call is added.

Core's private OwnedSnapshotTransport uses the actual immutable executable
registry bytes and existing registry lock/active capacity/revocation signal.
It requires a distinct ABI2 native approval (not reusable ABI1 grant), exact
worker pins, current owner/context/stamp/window generation/lease and separate
private launch receipt. It allows one dispatch and one bounded terminal raw
take only after an exact private pipe cleanup receipt. Stale generation/epoch,
expiry, cancellation, foreign pipe/owner, malformed response and replay cannot
publish data. Cancellation remains cleanup-needed until the exact reaped
receipt, never a fake completion. Raw output is native-only and still needs
the existing typed PublicationGate validation and actual owner-bound send;
no UI or process launch route is installed. The current ABI1-only manifest
registry and signed deployment policy are unchanged; actual ABI2 installation
requires an explicit future compatible signed package schema and issuer,
not a test flag.

Additional shared codec, private worker wire roundtrip and Core transport
tests are authored, not compiled or executed locally; the two golden frame
digests were independently calculated with Python. Compile both existing
crates and run their focused native suites after exact source review.
