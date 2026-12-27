# Detached worker deployment authentication (closed)

The unsigned staged worker and outer package-link evidence described in
`plugin-host/ci/preview-worker-package.md` are not authenticated deployment
data. The next independent native primitive verifies a detached Ed25519
outer deployment receipt using the already pinned application
[ring 0.17.14 Ed25519 verifier](https://docs.rs/ring/0.17.14/ring/signature/struct.UnparsedPublicKey.html).
The receipt is outside the installer, so recording the final installer SHA
does not cause a circular self-hash of embedded resources.

The protocol signs exactly:

```
ASCII("GitEverything Worker Deployment Receipt V1") || 0x00 ||
u32_be(raw_json_byte_length) || exact_raw_receipt_JSON_bytes
```

The native verifier uses one host-pinned 32-byte Ed25519 public key and
strict detached 64-byte signature. Key identity is an exact private native
pin, not an untrusted receipt-selected key/URL, from a real future trust
loader. Receipt JSON is bounded to 16 KiB; verify signature before parsing
and use the original bytes, no reserialized or caller-asserted digest.
Unknown/duplicate fields, wrong signer, schema or algorithm/domain all fail
closed. The signed source commit and tree, app identifier, source and bundle
version, app-identity document SHA, final installer SHA and independent
installer-inspector SHA are bound to exact host-controlled pins. The
signed worker manifest/digest/lock, worker version, native target, binary
SHA/size, ABI and protocol magic must match the independent, existing exact
manifest and held byte/layout checks.

Cross-release, cross-package, cross-target or different installer/inspector
replay is denied even when re-signed by the synthetic fixture signer.
Reusing the same authenticated immutable deployment is not a one-time
operation. Real trust-root distribution/revocation, release rollback policy,
authenticity of installed app metadata, and production signer lifecycle
remain unspecified and therefore disabled. There is no real production
trust anchor, key or signing API, no new IPC, provider, arbitrary worker
input, executable launch, resource bundle or OS signature bypass.
`require_installed_worker_provenance` still always denies.

The five native tests are test-only: real cryptographic verification with
a deliberately synthetic public fixture seed, exact independently produced
domain vector, wrong signer/damaged or missing signature/altered raw bytes,
valid signature on wrong installed context or injected schema, and existing
held worker byte mismatch. The fixture header bytes are not executable.
Local independent Python Ed25519 verification used the exact domain and
length framing and rejected wrong-domain/tampered content; it is not proof
of the Rust ring tests or actual code signing. Native CI must compile and
run all five. No real signing credential is needed or permitted for these.

## Next actual OS confinement gates (architecture, not enabled)

1. **Trust and install verification**: authorize a production release key
   architecture and pinned public anchor, independent signed installer
   receipt, actual installer extraction/worker inclusion and platform
   signature/ownership. On Windows require exact pinned publisher
   Authenticode; macOS require actual covered nested helper code,
   designated requirement and Team ID; Linux require the trusted release
   chain and installed byte identity. An outer signature alone does not
   prove an installed executable or OS confinement. The verified candidate
   exposes no runnable handle.
2. **Linux candidate**: a future dedicated, trusted launcher can copy exact
   authenticated worker bytes to a sealed executable file object and launch
   that exact object within a verified restricted process boundary; evaluate
   [memfd_create](https://www.man7.org/linux/man-pages/man2/memfd_create.2.html)
   and handle-based exec without substituting a pathname. This alone does
   not secure dynamic loader/libs or confer sandboxing. Require OS
   filesystem/process/network confinement with explicit static system-runtime
   allowance, no inherited user environment/descriptors, no-new-privileges,
   supported namespace or [Landlock](https://docs.kernel.org/userspace-api/landlock.html)
   and syscall restrictions, hard CPU/RSS/process limits, exact pipe/kill/reap
   behavior. The prior hosted namespace preflight was unavailable; do not
   bypass it or launch arbitrary code.
3. **Windows candidate**: authenticate the exact signed installed worker
   and establish immutable launch identity, then create a capability-empty
   [AppContainer](https://learn.microsoft.com/windows/win32/secauthz/implementing-an-appcontainer)
   with only required read-only runtime files and host-owned bounded pipe
   handles. A [Job Object](https://learn.microsoft.com/windows/win32/procthread/job-objects)
   supplies hard resource/process limits and lifecycle supervision, not by
   itself filesystem/network confinement. Establish the sandbox/limits
   before any untrusted Component or data is sent; unsupported worker image
   binding, token, job or containment fails closed. Do not elevate.
4. **macOS candidate**: a separately signed nested helper/XPC boundary
   with its own minimal sandbox and hardened runtime, actual designated
   identity and no network/user file entitlements. An ordinary subprocess
   can inherit a host's sandbox capabilities, so do not infer narrower
   authority from a separate process alone. See Apple's
   [App Sandbox components guidance](https://developer.apple.com/documentation/security/discovering-and-diagnosing-app-sandbox-violations)
   and [Hardened Runtime](https://developer.apple.com/documentation/Security/hardened-runtime).
   Wasmtime JIT requirements must be reconciled with actual reviewed helper
   entitlements, not permissions on the full host. Native child identity,
   hard resource limits, exact pipe cleanup and actual rejection of
   forbidden OS operations must be demonstrated with signed synthetic
   fixtures on the supported OS.
5. **Only then** integrate current installed package digest/manifest,
   permission broker and transactional epoch. The exact host grant/run
   identity must remain valid at dequeue and publication; cancellation,
   revoke, stale/duplicate/late output and process exit are separately
   verified. No arbitrary execution, OS sandbox or runtime activation is
   claimed by this authenticated receipt primitive.
