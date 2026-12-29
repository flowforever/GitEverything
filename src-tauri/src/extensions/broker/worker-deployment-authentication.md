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

## Signed release trust policy and revocation (closed native loader)

A separate private `worker_provenance/release_trust.rs` adds the bounded
native trust-policy verifier and in-process rollback/revocation tracker.
Production acquisition of the root, installed identity and independent local
owner identity remains unavailable (fail closed). The signature domain is:

```
ASCII("GitEverything Installed Worker Trust Policy V1") || 0x00 ||
u32_be(raw_policy_JSON_byte_length) || exact_raw_policy_JSON_bytes
```

A host-pinned, separately authenticated policy-root Ed25519 key must verify
the exact raw bounded record before parsing. Strict duplicate/unknown field
rejection; no algorithm, root-key selector, plugin path, network endpoint,
renderer flag, configuration fallback, updater-key reuse, or owner key in
the release record. The policy binds an independently observed exact
installed app identifier, source/bundle version, source commit/tree, app
identity, installer and independent installer inspection, Worker manifest
and lock hashes, native OS/architecture. It selects only distinct Worker
deployment and catalog signer public keys and a single exact deployment
receipt SHA256. Root, catalog and Worker keys cannot be reused for a local
owner. Zero role keys are rejected. A policy is metadata, not OS signature, installer verification,
runtime isolation or authority to execute.

Signed sequence is strictly monotonic in one tracker. Identical sequence
and exact raw digest can be replayed without extending the monotonic lease;
same sequence with changed bytes, lower sequence, or removal of a prior
revoked key digest fails closed. Signed disabled status retires all existing
leases; revoked signer digests accumulate (bounded, sorted, unique), cannot
be named by an enabled record and cannot be removed. Policy is usable only
within its signed UTC not-before/expiry interval (maximum 24h) and a native
monotonic deadline. A backwards observed wall clock permanently retires
this in-process tracker. The tracker retains a sticky bounded history of
all authenticated current/retired catalog and Worker signer digests and all
explicitly revoked digests, including across disabled/rotated records.
Owner keys must never match any of these. No identity eviction/pruning is
permitted; if a valid newer record would exceed the 128-entry history, the
entire in-process tracker is permanently retired and old leases denied.
Every lease binds exact policy sequence and raw
digest plus signer/receipt identity. The existing detached signature +
manifest + held-file verifier is the only deployment authentication path;
the new policy joins those exact pins and its exact receipt digest. A
second check rejects stale policy, expired/retired lease, changed held
image or mismatched receipt signer. This does not broaden the existing
static image or launch gates.

The independent native-owner binding carries an independently enrolled
public key and opaque generation; it is not a field of release policy,
not inferred from OS login/environment, and cannot reuse policy-root,
catalog or Worker signing keys. Recheck compares exact current owner
generation/key and current release lease. No production owner issuer exists
and there is no conversion to enrollment/operation consent or launch
authority. A future trusted native owner identity must feed the already
implemented exact per-operation consent challenge; release/owner policy
generation must be part of that challenge and rechecked at approval,
dispatch and publication.

Seven focused actual-native test definitions use ephemeral policy/catalog
and owner keys, existing signed **non-runnable** Worker fixture, real
signature and immutable held file checks, policy/root/installed identity
substitution, unknown/duplicate fields, exact receipt mismatch, monotonic
sequence and sticky revocation, time rollback/expiry, independent owner
rotation, former/explicitly revoked signer reuse as owner, zero signer keys
and bounded-history retirement. Local cryptographic vector checks are separate; no installed
application/Worker execution, signing service, production key issuance,
provider or application build.

### Required production acquisition before any authority

- Trust root: deliberate approved distribution in a verified application
  release or platform-protected trust service (never plugin, environment,
  mutable configuration or fixture). Root transition/revocation needs its
  own explicitly reviewed trust-chain policy; the loader rejects an attempt
  to revoke its root within a record.
- Installed identity: native immutable installer provenance and signed
  exact resources, real platform package/code signature/ownership, exact
  app source and Worker artifact closure. The resource root is supplied
  only by the native trusted installation resolver; the private verifier
  has no renderer/user-provided path and cannot substitute a receipt for
  this resolver.
- Rollback: the tracker is intentionally **in-memory only**. The actual
  loader must initialize from a protected durable high-water sequence/raw
  digest, accumulated revocations, complete current/retired release-role
  signer digest history, permanent history-retired state and clock/reboot
  trust state, atomically
  persist an authenticated new policy before exposing it, and fail closed
  on lost/corrupt state or an unprovisioned owner. No reset-to-empty on
  restart, filesystem rollback, owner rotation or revocation. A trusted
  native time source must feed the wall-time checks; the current private
  tracker checks elapsed monotonic lifetime but cannot authenticate the
  system clock. No offline claim of timely server-side revocation beyond
  the signed validity interval.
- Separate local owner enrollment/reauthentication and revocation in a
  platform-protected identity/approval service. Current enrollment/intent
  APIs remain default-deny; do not wire fixture keys or mutable local
  owner paths into those APIs. No user/provider account is required here.
- Installed Linux-x86_64 Worker sandbox with sealed static file, dedicated
  trusted launcher, pre-input real syscall/filesystem/network/IPC/process
  confinement and hard limits, exclusive FDs, atomic pidfd supervision,
  actual in-flight cancellation, durable process-tree cleanup and typed
  publication. #266 standalone OCI proof and this trust-policy verifier
  cannot substitute for any installed launcher requirement. Other
  platforms remain unsupported until their own native evidence.
