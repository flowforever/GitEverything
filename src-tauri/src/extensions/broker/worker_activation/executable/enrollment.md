# Signed executable release enrollment (inactive only)

The native enrollment boundary joins three independently authenticated
identities, without granting invocation:

1. **Host trust configuration:** a pinned Ed25519 release-catalog key, a
   different independently authenticated owner-consent key, and a distinct
   pinned Worker deployment signer fingerprint. There is no default root,
   renderer key selector, environment override, or production owner issuer.
   Current production requests fail `TrustUnavailable`. Distribution,
   rotation, revocation and local owner enrollment require independently
   authenticated host configuration; do not substitute a test signer.
2. **Exact signed release record:** the detached release-catalog signature
   covers `GitEverything Executable Release Catalog V1\0`, a big-endian
   32-bit length, and the exact bounded JSON bytes. Strict typed JSON admits
   only purpose `inactive-zero-import-enrollment`, schema 1, an exact
   immutable plugin identity (ID, publisher, version, manifest+component
   package digest, component digest, exact source lock, source locator,
   resolved material, app source and bundle version) and the exact previously
   authenticated Worker identity (receipt digest, deployment signer key
   fingerprint, binary digest, app versions). Verify the existing held
   Worker and immutable plugin bytes again; never accept a caller assertion.
3. **Explicit owner action:** the trusted native issuer must show the exact
   identities and purpose and obtain an explicit owner decision. Its detached
   signature covers `GitEverything Owner Enrollment Consent V1\0`, exact
   length and the fresh host-created challenge bytes. This binds the catalog
   digest, plugin, Worker, registry instance, registry epoch and nonce. A
   catalog signature, UI boolean, enabled row or asserted consent is not
   accepted. Cancel by dropping the affine offer. Offer expiry is monotonic
   and at most 30 seconds; an issuer/policy change, other registry, duplicate,
   wrong source/version/digest, stale generation, altered held Worker, a
   different independently verified held candidate with identical release
   values (private native candidate nonce is not transferable), or
   dropped/consumed offer cannot be reused. Challenge receipt is native only
   and contains no user data or paths.

Only after the owner signature and rechecks does the existing registry
transaction consume the affine authority, under the registry lock, to admit
the snapshot **inactive**. The registry incarnation retains the catalog digest, exact Worker identity,
catalog and owner key fingerprints, and consent challenge digest; existing invocation
preparation rejects different Worker pins. A new epoch invalidates previous
registry observations. No disk installation, guest import, context capability, IPC,
provider access or executable lease is exposed. This is intentionally not
an installed signed release proof or OS confinement: trusted acquisition,
real signed app/Worker deployment, native consent UI/issuer enrollment,
revocation and rollback policy, verified launch and hard limits, and exact
operation-level context consent/publication are separate prerequisites.
Invocation continues to deny without the independent existing authorities.
The currently static-absent host policy has no runtime mutation race. A
future mutable policy service must bind current trust generation atomically
with registry installation and retirement before enabling enrollment. Held
byte rechecks establish observed continuity only; they are not atomic OS
launch or confinement proofs. No credentials, trust roots or private paths
are included.

## Separate single-operation consent (native contract; launch remains closed)

The inactive catalog/enrollment signatures do not grant invocation. Initial
candidate support is **Linux x86_64 only** (the verified static Worker + isolated
OCI reference lane); macOS, Windows and Linux aarch64 return UnsupportedPlatform
even for a valid signed inactive enrollment. The operation offer is a separate
opaque, non-clonable native value. A separate signature is mandatory:

```
ASCII("GitEverything Owner Execution Consent V1") || 0x00 ||
u32_be(raw_challenge_byte_length) || exact_raw_challenge_JSON_bytes
```

The host constructs the challenge, not the plugin or renderer. It binds
purpose, one random nonce, registry/epoch/incarnation, catalog/enrollment
challenge digest, exact publisher/package/Component/source-lock/origin/material
and app versions, authenticated Worker receipt/signer/binary identity,
repository/Worktree/MR/base/head/context-generation, exact input digest/length
and a monotonic lease of at most 10 seconds (whole milliseconds). The native
offer additionally retains the private held Worker identity (not serialized).
The enrollment owner, catalog and Worker signer pins must still equal the
independent current policy. The offer is consumed by approval, and the
approved intent is consumed at the prospective launcher handoff. Both stages
recheck current target, exact input bytes, current registry/incarnation, policy,
held Worker bytes/identity and expiry. There is no reusable owner signature,
fallback key, approved-input replacement, caller-supplied path, ambient
provider, trust-on-first-use or automatic grant. No operation is registered
or frame prepared by these APIs.

The production host policy still returns None; the existing production
invocation entry remains deny-only. Even correctly signed synthetic intent
returns EnforcedWorkerUnavailable after exact recheck. The test fixture uses
non-runnable signed header bytes. No actual installed Worker, kernel process,
capability, renderer integration, package build or user/provider/credential
is accessed.

### Remaining requirements before an installed Linux launch

The isolated CI runtime establishes exact static Worker behavior on a
disposable OCI host, not an installed application's sandbox. It does not
authorize Docker on the desktop, use of sudo, host execution or enrollment
of a release signer. An actual production integration requires all of:

1. An authenticated release trust loader and revocation/downgrade policy,
   signed installer receipt and exact installed app/resource identity, plus
   independent current owner identity/approval issuer and native authoritative
   target/input resolver. No fixture key or CI signature can fill these roles.
2. A reviewed dedicated native launcher/service (no general renderer launch,
   no ambient Docker/socket/admin access) retaining the exact immutable
   static image via sealed memfd and existing strict ELF validator, then
   exact atomically created pidfd child. The dedicated launch boundary must
   provide process-wide fork/FD discipline, no inherited ambient environment,
   OS filesystem/network/IPC/process/syscall confinement before any input,
   hard memory/CPU/process limits and exact supported kernel checks. Proof
   must refer to the actual desktop launch and exact held image; fail closed
   on unsupported kernel/admin configuration, never change host policy.
3. A durable native supervisor registry owns all exact pidfd/transport pairs
   until actual waitid reap and independently enforced process-tree cleanup.
   Existing bounded private exchange and wire codec remain the only frame
   path; no generic process or numeric PID fallback. Recheck and honor
   immediate registry/context invalidation, owner cancellation and deadlines.
   No raw result before complete input, exact response/EOF, natural exit,
   reaping and confined descendant cleanup; no cancel acknowledgement from
   signal acceptance alone. No locks across I/O; retain pending cleanup
   ownership across retirement/window close/shutdown.
4. Only a real trusted launcher and supervisor can supply the independent
   still-uninhabited launch and cleanup authorities. Typed output validation
   and atomic current window/result publication are separate gates. No
   production invocation may be enabled before actual signed installed
   Linux native positive and denial/cancellation/cleanup tests pass.

Windows/macOS remain unsupported for execution until their own installed
native containment and launch proof; no substitution of Linux OCI evidence.

Actual reference #266: run 52420430348, job 162154711450, source
6e3632cf9a0ced1ba9cf6ab02e91ce8eb5ef3e69/tree
5b22d5c750b7ddd5cb4ecf799ab240447cf5e723, artifact 18102124204 archive SHA256
a1e22fdd16d7ed57b0fc8ea4c40284595b9abf26a2122ef9b25aaea3ef762a4e. Its
13 standalone OCI cases passed with actual isolated PID/namespace/FD/mount/
network and cleanup observations. The timeout and cancellation cases were
pre-input, not in-flight installed guest cancellation; supplementary groups
were not recorded. This evidence cannot issue application launch authority.

## Native inactive confirmation boundary (source only)

The broker's native-only inactive request acquires the actual app-installed
protected trust, retains the original native window generation and exact
quarantine Store and verifies the independently signed catalog before opening
the single shared physical confirmation slot. The native display is composed
from the authenticated immutable offer, never caller text. After an affirmative
answer, the affine native decision rechecks the exact owner, durable package,
registry epoch, held Worker, protected trust and deadline before it exposes
the existing exact owner challenge to the independent signer. Cancellation or
drop retires the prompt; no durable package enable occurs. The signature is
checked by the existing native approval/admission transaction, which retains
the original Store/window/trust and only admits the exact inactive in-memory
row. A retired prompt after admission drops that exact row. No renderer IPC,
new key, alternate policy, operation right, Worker launch or result path.

The real platform factory still denies before any modal. Release owners must
supply independently authenticated release/installer/owner/state public
anchors, a signed installed identity/deployment receipt, protected service
endpoint/peer identity and session key, durable anti-rollback CAS state and
a reviewed catalog distribution/owner signing service (the existing four-op
wire does not implement signing). No fixture or developer mode can supply
these prerequisites. Native modal/owner signing against a real installed
service remains unverified, and Linux-only staged HEAD remains nonlaunchable.
