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

## Reference release build dossier

The SDK export `@giteverything/plugin-sdk/harness-release` prepares and verifies
an **offline, separately signed build provenance dossier** for the exact dual
trust artifact pair described above. The builder role fingerprint is included in the signed body and must have a different
signer ID and public key from both the provider and package authorities.
Provide exact executable artifact bytes, independently selected Git commit and
tree, dependency lock SHA-256, raw build recipe bytes, and reference transcript
bytes. The executable hash must match the signed provider profile. It binds
the signed raw bodies, package digest, provider/version/platform/app release,
all source/build inputs, requested wire capability subset, and exact transcript. The signing message uses the
separate domain `GitEverything External Harness Build Provenance V1\0`,
u32 big-endian body length and exact UTF-8 body. Sign externally with the
builder's separately managed Ed25519 key; never put private keys into a
descriptor, npm package, logs, SDK process, plugin store or companion channel.
Re-verify the full dossier before distributing any claims. This extra artifact
is detached and does not change either existing native trust schema.

The current conformance profile is deliberately **synthetic-reference-only**.
The fixed Python reference executes locally, emits the JSONL transcript, and
independently verifies its exact bytes against the JavaScript reference; the
SDK checks the known vector digest, start/delta/request receipt/terminal
sequence by exact transcript identity. The three local-companion wire
capabilities are subscribe_events, send_message and cancel_run. A send
receipt is not completion; a cancellation receipt is not a terminal event.
No provider support, native transport or launch permission is inferred from
the vector. The builder signature authenticates the claims with the supplied
pin, not the truth of build execution, source ownership or provider behavior.
The independently selected pins remain caller inputs and not trust roots.

Actual OpenCode/Pi/Python release candidates must still provide a reviewed
version-specific adapter implementation, pinned executable artifact (not the
interpreter hash or script name), permitted endpoint and peer authentication,
actual provider version and session identity, exact operation/terminal trace,
unsupported capability trace, cancellation/revocation/late-event isolation,
fresh native user consent, and trustworthy build and publisher identity. All
15 capabilities are returned as `unverified` for each actual provider version
until an independently reviewed conformance route exists; the tool always
returns `releaseEligible: false`, including for synthetic signed examples.
Unsupported/unknown capabilities must not be advertised. Existing built-in
Codex/Claude/OpenCode behavior is outside this dossier and unchanged.

Use the SDK's actual package export, not a private native trust entry. This
tool never opens a socket, launches or installs a process, accepts credentials,
or grants permissions. In particular, copying a fixture signer key or passing
a dossier to native authority would not make it trustworthy.

### Developer CLI: prepare, sign externally, verify

In a checkout of this SDK use `node packages/plugin-sdk/harness-release-cli.mjs`
(the package also declares the `ge-harness-release` binary). No install,
network, process launch, or credential access is done by this CLI.

Check the exact provider version without pretending that it is supported:

```sh
node packages/plugin-sdk/harness-release-cli.mjs status opencode 1.2.3
node packages/plugin-sdk/harness-release-cli.mjs status pi 1.2.3
node packages/plugin-sdk/harness-release-cli.mjs status python 1.2.3
```

These version numbers are illustrative only, not tested actual provider
versions. The commands return an explicit status for all 15 capabilities;
none become verified from a declaration alone.

Prepare a dedicated, canonical local directory with exactly the following
inputs (ordinary regular single-link files; no links, private keys or extra
files). Use independently supplied profile/provider and binding/publisher
pins per the earlier trust contract, then create a different builder key.
Do not claim a production executable profile from a script/interpreter hash:

```text
dossier/
  input.json            independently chosen public pins and source context
  profile.json          exact existing provider-profile V2 bytes
  profile.sig           detached raw 64-byte Ed25519 signature
  binding.json          exact existing package-binding V1 bytes
  binding.sig           detached raw 64-byte Ed25519 signature
  executable.bin        exact candidate artifact bytes (never executed here)
  build-recipe.txt      exact reviewed recipe bytes (never executed here)
  reference.jsonl       actual fixed reference transcript bytes
  package/
    manifest.json      exact immutable descriptor
    README.md          optional, if included in signed package digest
    LICENSE            optional, if included in signed package digest
    LICENSE.txt        optional, if included in signed package digest
```

`input.json` has exactly these six fields: `appVersion`, `source`
(`commit`, `tree`, `dependencyLockSha256`), `expected` (profileId,
publisher, provider, providerVersion, appRelease, os, arch,
executableSha256, requestedCapabilities), `providerPin`, `packagePin`
(each publicKey, bodySha256, signer, epoch, minimumEpoch, revoked), and
`builder` (signer, publicKey). Public keys are 64 lowercase hex characters
(raw Ed25519 32-byte public key); body SHA-256 and executable SHA-256 are
also lowercase hex. Supply actual source Git commit/tree and lock digest
from the independent build record. Current wall-clock validity is checked
at both CLI stages. The CLI cannot attest the source of the supplied pins.

Generate the synthetic reference transcript from the fixed SDK, not a real
user session:

```sh
python3 packages/plugin-sdk/harness-reference.py --emit-fixture > dossier/reference.jsonl
python3 packages/plugin-sdk/harness-reference.py --verify-fixture < dossier/reference.jsonl
node packages/plugin-sdk/harness-release-cli.mjs prepare dossier > release-request.json
```

The request includes an exact `body`, `bodySha256` and
`signingMessageBase64` (domain-framed bytes). Keep it outside the dossier.
The following local conversion writes the body and message without any
re-serialization; it refuses overwriting existing files.

```sh
node --input-type=module -e 'import {readFileSync,writeFileSync} from "node:fs"; const r=JSON.parse(readFileSync("release-request.json","utf8")); writeFileSync("dossier/build.json",r.body,{flag:"wx"}); writeFileSync("release-signing-message.bin",Buffer.from(r.signingMessageBase64,"base64"),{flag:"wx"})'
```

Have the independently managed builder signing authority sign
`release-signing-message.bin` with its Ed25519 private key. Return precisely
the raw 64-byte detached signature as `dossier/build.sig`. Never include
the signing key in the dossier. The SDK does not request or read private
keys. Then run:

```sh
node packages/plugin-sdk/harness-release-cli.mjs verify dossier
```

The verifier independently reconstructs the exact expected body from the
same pinned local inputs and verifies the original detached signature. A
changed descriptor, source or recipe, profile, artifact, requested scope,
reference trace or signature fails closed. Both CLI modes reject missing
or extra files, oversized input, symlink/hardlink file substitutions,
duplicate JSON keys and mismatched bytes. Successful output is only
metadata/signature consistency for `synthetic-reference-only`; it is not
a production provider release or independently verified build execution.

The automated CLI test uses a real copied Python reference adapter script
and fixed transcript emitted/verified by the actual subprocess, exact
script bytes, and three ephemeral independent Ed25519 keypairs. This is
a synthetic script artifact, **not** a kernel-authenticated native
executable or interpreter-based trust proof. The production selected
companion image must separately satisfy native identity/approval rules.
