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
