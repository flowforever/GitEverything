# Offline review of signed Worker and ABI2 deployment material

This maintainer-only tool produces a **review report, not an installation,
trust configuration, activation token, owner receipt, or execution approval.**
It never reads private signing keys, generates keys, launches the Worker or
component, contacts a service, writes a file, or installs resources. Real native
installation, owner, protected state, platform containment and component
type-checking are explicitly still unverified.

Run with Node 24 (standard library only):

```sh
node scripts/worker-offline-review.mjs /path/to/explicit-review-directory
node --test scripts/worker-offline-review.test.mjs
```

A nonzero exit means missing, unsigned, mismatched, expired, revoked, malformed
or unreadable input. The successful stdout JSON always has
`kind: "offline-artifact-review-only"` and `activationAuthorized: false`.
It is not a GitEverything-consumable receipt. This does not replace the native
Rust verifiers. This tool intentionally supports the current Preview release
identity and ABI2 compatibility catalog only; not stable deployment, additional
platforms, or ABI1 execution approval.

## Prepare an explicit offline review directory

Copy exact, independently selected artifact bytes to these fixed local names.
Do not include private keys, provider credentials, account/session records, or
native owner signing material. Do not install this directory into the app.

| File | Exact input |
| --- | --- |
| review-pins.json | Independently reviewed public keys, SHA-256 pins, expected source and target (below) |
| release-policy.json / release-policy.sig | Raw native release policy JSON / detached 64-byte Ed25519 signature |
| deployment-receipt.json / deployment-receipt.sig | Raw native Worker deployment receipt / detached signature |
| abi2-catalog.json / abi2-catalog.sig | Raw native ABI2 compatibility catalog / detached signature |
| app-identity.json | Exact emitted Preview app identity metadata |
| worker-manifest.json | Exact packaged Worker manifest byte-for-byte |
| worker-Cargo.lock | Exact Worker dependency lock |
| worker.bin | Exact packaged Worker binary, copied without execution |
| installer.bin | Exact installer artifact, hashed by streaming |
| installer-inspector.json | Exact externally produced installer inspector bytes; digest checked, its conclusions not authenticated |
| manifest.json / component.wasm / source-lock.json | Exact ABI2 plugin materials, schema 3 manifest/source lock |

The file renaming is only for offline review. The Worker manifest still has to
name the exact native platform/architecture resource path, and no installed
app trust directory is created. Every record and key must come from a source
the maintainer independently trusts. Do **not** construct the independent pins
by simply copying values from a received signed JSON record. The report pins
the review-pin document itself for out-of-band audit; it cannot authenticate
where the reviewer obtained those inputs.

Review-pins.json exact fields (placeholder strings below deliberately fail):

```json
{
  "appIdentifier": "io.github.flowforever.giteverything.refactor-preview",
  "sourceVersion": "<reviewed source version>",
  "bundleVersion": "<reviewed bundle version>",
  "sourceCommit": "<exact commit>",
  "sourceTree": "<exact tree>",
  "platform": "linux",
  "arch": "x86_64",
  "workerSignerId": "<reviewed signer identifier>",
  "workerSignerPublicKey": "<raw 32-byte Ed25519 public key, lowerhex>",
  "releaseRootPublicKey": "<independent raw public key>",
  "installerRootPublicKey": "<independent raw public key>",
  "ownerRootPublicKey": "<independent raw public key>",
  "stateRootPublicKey": "<independent raw public key>",
  "abi1CatalogPublicKey": "<independent raw public key>",
  "abi2CatalogPublicKey": "<independent raw public key>",
  "ownerConsentPublicKey": "<independent raw public key>",
  "expectedPolicySha256": "<independently reviewed raw hash>",
  "expectedReceiptSha256": "<independently reviewed raw hash>",
  "expectedCatalogSha256": "<independently reviewed raw hash>",
  "appIdentitySha256": "<raw hash>",
  "workerManifestSha256": "<raw hash>",
  "workerLockSha256": "<raw hash>",
  "workerBinarySha256": "<raw hash>",
  "installerSha256": "<raw hash>",
  "installerInspectorSha256": "<raw hash>",
  "pluginManifestSha256": "<raw hash>",
  "pluginComponentSha256": "<raw hash>",
  "pluginSourceLockSha256": "<raw hash>"
}
```

The eight keys must be distinct. Installer/owner/state public pins are reviewed
for role separation only: there is no signature from those protected actors
in this offline directory, no attestation or protected anti-rollback state
is verified here. The existing release policy must name the ABI1 catalog
signer; ABI2 is a separately signed compatibility record with its own key.
The current Worker manifest remains GEWASM1Q/R ABI1; ABI2 compatibility
explicitly binds the same exact authenticated binary and receipt to GEWASM2Q/R.
This is not proof the component's executable types or imports are valid at
runtime; the separate Worker runtime must validate them.

## Offline maintainer signing order

No signing command or private key is included. Independent authorized offline
signers must sign **exact original bytes**, not reserialized JSON. Native
framing for each is domain UTF-8 (including final NUL) + unsigned 32-bit
big-endian byte count + exact raw artifact bytes. Raw detached signature is
64 bytes, raw public key 32 bytes, Ed25519 only. Code exports
`signingMessage(kind, rawBytes)` for the already authorized offline signer
integration to construct framing without touching private keys.

1. Worker deployment receipt: `GitEverything Worker Deployment Receipt V1\0`.
   Bind actual independently inspected installer SHA, inspector digest, app
   source and target, exact Worker manifest/lock/binary/byte count.
2. Release policy: `GitEverything Installed Worker Trust Policy V1\0`.
   Bind installed target and raw receipt digest, distinct release/Worker/catalog
   roles, sequence, short validity interval (at most 24h), sorted revocations.
3. ABI2 catalog: `GitEverything executable ABI2 compatibility catalog v1\0`.
   Bind actual package/manifest/component/source-lock identity and exact Worker
   receipt/signer/binary, app identity and ABI2 world/import/wire. The package
   hash is SHA-256 of native domain `GitEverything executable component package v3\0`,
   then ordered manifest.json and component.wasm, each name length (u64 BE),
   name bytes, content length (u64 BE), exact content bytes.
4. Separately curated Harness catalog/provider profiling is a different trust
   track, not accepted by this reviewer. Existing native domains:
   `GitEverything External Adapter Release Catalog V1\0`,
   `GitEverything External Harness Provider Profile V2\0`,
   `GitEverything External Harness Package Binding V1\0`. Provider profile and
   package binding are acyclic, independent signer roles; profile first, then
   its exact raw hash in package binding, and both exact artifact digests in
   the separately signed release catalog. Do not reuse the Worker/ABI2 signing
   roots or claim native provider identity from this detached metadata.
5. ABI1 executable catalog and native owner consent are distinct domains and
   not accepted as ABI2. Native owners must be enrolled/authenticated through
   protected service and physical consent; no offline consent template or
   receipt fabrication is provided.

## Remaining legitimate deployment requirements

- Four release/installer/native-owner/protected-state public role anchors and
  independently authenticated OS peer/backend with durable monotonic
  high-water CAS, current time and revocation. Real keys remain in the authorized
  service. Native app-side verifier and exact physical dialog already exist.
- Stable distribution needs a separately reviewed signed installation channel,
  actual artifact provenance and Worker resource package. Current Worker
  resource reader explicitly restricts Preview; don't delete that check.
- Linux: independently authenticated installed static Worker, sealed image,
  pre-input hard OS confinement and delegated hard resource limits, exact
  private FDs and supervision/reaping. Windows: trusted signed held image,
  provisioned scoped LPAC Job and dedicated pipes, suspended-token proof.
  macOS: separately signed nested sandboxed XPC Worker helper, exact Team
  and code ID, entitlements and native peer ownership. Native primitives exist;
  actual signed deployment and owner-bound launch authority still missing.
- Local Developer Mode pure WASM-only can be a future separately reviewed
  ephemeral opt-in path with no reusable persistent executable approval, but
  still requires authenticated shipped Worker and actual sandbox. It does not
  authorize arbitrary processes, network, filesystem, account credentials or
  ambient Host API access. No in-process or plain child fallback.
