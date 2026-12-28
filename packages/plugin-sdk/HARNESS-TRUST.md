# External Harness trust artifacts (preview wire contract)

This is a detached metadata contract for a user-started local companion. It is
not a plugin manifest field, installer, key provisioning mechanism, process
launcher, pairing token, sandbox proof, or capability grant. Curated profile V1
and existing Codex/Claude/OpenCode behavior remain unchanged. Native host policy
must deny activation when no authoritative release catalog or publisher
authorization exists. The test fixture keys are synthetic never trusted by the
application.

## Constructing an acyclic package

1. The provider/release authority creates a **provider profile V2** for an exact
   interoperable companion executable and platform. Sign its exact UTF-8 JSON
   body with Ed25519 under the provider-profile domain. This body does not depend
   on the package ID/version/digest or anything derived from the installed
   package. An exact provider release can support more than one package without
   automatically authorizing any of them.
2. Insert the SHA-256 of the profile **body bytes**, lower-case hex, into the
   descriptor manifest's `declaredProfileSha256`. Package the descriptor with
   ordinary allowed immutable documentation files. Compute the exact existing
   Core package digest over length-framed file names and bytes, manifest first
   and other names lexicographically sorted. Do not normalize whitespace/EOL.
3. Compute the descriptor projection digest from the validated semantic
   manifest (default absent reviewProfiles/views arrays to empty). Omit only the
   one `declaredProfileSha256` field. Recursively sort object keys, retain array
   ordering, serialize compact UTF-8 JSON with no trailing newline. Hash
   domain `GitEverything Harness Descriptor Projection V2\0` followed by u64
   big-endian length followed by the encoded JSON bytes. This projection is not
   a replacement for the package byte digest.
4. A separate trusted package/publisher authority creates **package binding
   V1**, after the complete immutable snapshot is known. Sign the binding under
   the separate package-binding domain. Store the profile body/signature and
   binding body/signature *outside* the descriptor package as detached catalog
   artifacts. Including a binding inside the package whose digest it signs
   would recreate the digest cycle.
5. The host obtains both independent pins from a reviewed release-owned catalog
   and publisher authorization policy, not from the manifest, plugin store,
   renderer, untrusted companion, environment, selected path, source URL or an
   arbitrary certificate embedded in the package. An acquisition/source lock
   proves selected bytes, not identity or authorization.

## Wire format and exact verification

Every artifact body is one strict JSON object, raw UTF-8, maximum 4096 bytes;
unknown/duplicate members, absent fields, inconsistent enums, noncanonical
lower-case SHA-256 values or invalid numeric ranges deny. Detached signature is
64 raw bytes; public key is exactly 32 raw bytes. Signed message is ASCII
domain including the final NUL, u32 big-endian body-byte length, then body
bytes. Never reconstruct JSON to verify a signature. Distinct roles require
distinct independently pinned keys; neither role can authorize the other.
Verify both signatures and exact independently pinned raw body digests.
Trust input, version/epoch minima, revocation, expiry and display identity come
from the native host's independent policy. There is no production configured
catalog in this preview.

A positive dual verification proves only matching signed metadata and exact
snapshot bytes. It must not permit opening a socket, emitting a bearer token,
starting a process, subscribing, sending or cancellation. Consent requires
fresh retained executable identity, exact account/repo/worktree/revision,
session/instance/window generation and native dialog. Re-resolve the native
Store under ordinary→descriptor lock order; independently revalidate both source
epochs, profile/package policy, wall-clock validity, and retained file before
consuming one-use consent. Peer identity and a fresh authenticated handshake
must be bound to this same native grant before any transport becomes
available. Endpoint authentication, revocation, timeout, replay/late-event
isolation remain independent from signature validation. Never infer session
support or usage data from an advertised capability alone.

The requested canonical capability subset must be nonempty and present in both
the independently signed provider profile and exact installed descriptor. A
provider profile can therefore serve a narrower descriptor, but that different
package must have its own signed binding. Unsupported declared capabilities
remain inert. If signatures are valid but this intersection, provider,
version, release, target OS/architecture, exact package identity, profile body
SHA or descriptor projection do not match, deny. If a trusted release key is
missing/revoked, role keys coincide, either epoch rolls back, signed wall time
moves backwards or either expiry is reached, deny. No fallback to curated V1
or built-in permissions. Existing approved built-in paths stay unchanged.

The conformance vectors are independent synthetic detached signatures created
with two ephemeral test-only Ed25519 keys. No private key is retained. Native
tests must use the actual raw fixture bytes, not reconstruct the signature
body or grant authority from the public vector file.

## Offline SDK publisher tooling

`@giteverything/plugin-sdk/harness-trust` provides
`inspectHarnessTrustInputs({profileBody, files, appVersion})` to calculate the
exact immutable validated descriptor fields required by the package binding
after creating the profile. `files` contains exact Node Buffers for allowed
package files; the existing SDK package validator/digest calculation is reused.
The helper does not sign, contact a catalog, read an executable, write a
registry, or provide authority. Preserve the original Buffer bytes.

`inspectHarnessTrustArtifactPair` checks detached signatures and matching byte
and context pins supplied explicitly by the caller. It verifies consistency
with those supplied pins, **not their trustworthiness**. It returns only
`metadataConsistent: true, authority: false, enableEligible: false,
connectionAuthorized: false` plus digests and the intersection validity
interval. Native policy must obtain its own independent release trust roots and
perform actual locked/identity-bound checks. Never copy a caller-supplied pin
into a native grant.

See `harness-trust.schema.json` for the two strict object shapes. JSON Schema
does not verify signature bytes, reject duplicate JSON keys after parsing,
enforce time ordering/bounds or validate matching artifacts; the strict raw
parser and native verifier do so. SDK conformance uses 18 independently
signed positive pairs across three providers and six OS/architecture targets,
plus 60 validly signed negative policy bodies. These are synthetic data, not
provider interoperability, real consent, native process confinement, or launch
proof.
