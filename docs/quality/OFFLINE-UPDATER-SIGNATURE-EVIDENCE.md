# Independent offline signature proof, stable 0.15.110 → 0.15.111

**Scope:** exact published updater bytes, detached Tauri Minisign signature,
authenticated trusted comment, signed release version and manifest/BUILD
consistency. This does not prove operating-system trust, live updater
installation, restart, native error UI, cancellation, rollback behavior,
physical-device behavior, or completion of GE-NAT-004/005. No admission or
registry change is made.

## Trusted source and public key provenance

Both release commits contain the same independently executed Rust verifier in
`.github/test-fixtures/preview-signature`: `minisign-verify = 0.3.0` checks
the payload and trusted signed version. The release validation stage calls
it using the fork-only public key before publishing. The reviewed release
source file hashes are identical at both exact commits:

- `.github/test-fixtures/preview-signature/src/main.rs` SHA256
  `24479e927acb5facd2ff74dad6efec6c4222e1e3b4b66fd4d8fc78e10f3b4d15`
- `.github/test-fixtures/preview-signature/Cargo.toml` SHA256
  `6706598c6a04cb3a7337c034a750dab2f53e2bd6ab5f84b845ad016de11838ad`
- `.github/scripts/fork-stable-release.mjs` SHA256
  `226f148adf376f5b6a4f6311bf3e37af2d8baa9216779c35ce7a0e49993a16a7`

The same public key was independently read from the actual authenticated
successful validation job logs:

| Release | Exact release SHA | Run | validate job | publish job |
|---|---|---|---|---|
| 0.15.110 | 0bb96913c5fab7bff92aeb100b486742067f3d68 | 51920428300 | 160544966133 | 160545193859 |
| 0.15.111 | 12e765ef63790bd41900bcd0164e088ae2a8b520 | 51945923364 | 160627566126 | 160627786253 |

Only the public `GITDESKTOP_FORK_STABLE_UPDATER_PUBKEY` value was extracted;
no private configuration or signing secret was requested/read. Both jobs'
same canonical base64 value decoded to an exact 42-byte Minisign Ed25519
public key (algorithm, key ID, public key bytes). Key ID
`87998856a7efef64`; binary public key SHA256
`d243761b9259d575c5bfb13216f8692ed79430f7b954c02fb7cd53e0e07cf207`.
This differs from the upstream key in the repository; the script rejects
that key and any other fingerprint. The repository's immutable reviewed
two-release pin document SHA256 is
`7d92e035ca406d38587de02d375469ff1fd4447b26e3b37e6820a9cfa98058c7`.

The baseline manifest's approved 0.15.111 digest list, release SHA and tag
are cross-checked. Downloads are not trusted merely because of their
filename. The actual Windows installer pairs came from authenticated release
build archives 17901428522 (old) and 17912576353 (new); their archive digests
were independently checked and actual installer/sidecar bytes match the
published size and SHA256 pins exactly. Linux, macOS, BUILD/manifest assets
and signature sidecars were obtained through ordinary public exact-version
release URLs, with bounded downloads and exact pinned digests. No package
was installed or executed by this audit.

## Independent verification method

`scripts/e2e-offline-updater-signatures.py` is read-only and offline. It uses
Python cryptography 50.0.0 backed by OpenSSL 4.0.1, with SHA256 and streaming
BLAKE2b-512 over the **same** exact payload bytes. Following the official
[Minisign verification format](https://github.com/jedisct1/rust-minisign-verify)
and [Tauri updater documentation](https://v2.tauri.app/plugin/updater/), it
requires canonical Tauri base64 envelopes and the pinned fork public key,
checks exact ED (prehashed) signature algorithm and matching key ID, verifies
the Ed25519 signature over the BLAKE2b-512 payload digest, and independently
verifies the Ed25519 global signature over the payload signature plus the
trusted comment. Only then is its unique signed version parsed and matched
to the release/manifest, with an anti-rollback check for the 0.15.111 update
relative to 0.15.110. All actual artifacts use ED, so legacy Ed is rejected
by this deliberately narrow verifier. It is **not** a substitute for Tauri's
native runtime updater and does not make arbitrary signature formats pass.

Exact verified BUILD and manifest JSON must match the pinned release/asset
identities, all expected platform alias keys, immutable legacy release URLs
(the published fork intentionally retains legacy GitDesktop paths), and each
verified asset's sidecar signature. Tampered payload, trusted comment or
global signature is rejected cryptographically. Wrong/unavailable public key,
missing/duplicate version, manifest mismatch, unpinned payload, malformed
envelope and same/older announced update are rejected as well.

## Actual independent results

| Version | Platform | Payload bytes | Payload SHA256 | Signature SHA256 |
|---|---|---:|---|---|
|0.15.110|Linux|106195448|12398605649866dd8615175a862f1e152cb31c2656e3d1110315ade56616cc5c|5a6cc61f06d67688ab008c5497ff2c746cfc4e542453d268a83f78097b2afe12|
|0.15.110|Windows|20479137|6906db29209d4360c168ce91c17e5cd26e60b83803714d914f2fc8015d428e13|90eb624cd20f34ac7ebc26490b7c93bb5295cc67971c397ad748bb46005a0869|
|0.15.110|macOS|54466359|f17e2788554a9faf67b81c363326300d683f9fc9334c981226f359057ade525c|fca78f9dd3b02cb4e5b7092a61b498104a67abe73debec03dd7ff8b3e9c66eeb|
|0.15.111|Linux|106289656|cd753db0ce7559fb946c6303879393cff7d07d8753cb72d8143d688f8ecc3ef2|cf6850fb560314c9fff2af8b94bf66f33938469fb6746c2b171c5f8a7c4b0f0f|
|0.15.111|Windows|20805855|c2a39084d1592c0a514ec2c2b710b895c1e2caebdc625547d8ee2e2bde3325ea|9b1d66612625faa2424b065d4bb4cfe8ede7c10f086f4fc18dedf4a4c2608719|
|0.15.111|macOS|54890104|5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83|0f3714a9b6b5871f3930148d3800e79395333f583cdd61c6b400c35e6f6d026c|

All six exact payload signatures and global trusted-comment signatures
verified, including all platform manifest aliases. Both versions' signed
version strings matched. The official public Tauri versioned test vector and
synthetic keys also verified. Six tests passed (one actual read-only test
contains multiple negative scenarios): actual 0.15.111 modified installer
byte, modified signed comment, old signed bytes claimed as newer, rollback
or same version rejected. Modified actual payload was held in memory only,
never executed or written over the original.

Run with exact downloaded files laid out in separate 0.15.110 and 0.15.111
directories and authenticated public key file:

```sh
python3 scripts/e2e-offline-updater-signatures.py \
  --assets-root /path/to/exact-public-assets \
  --public-key /path/to/trusted-fork-public-key.b64 \
  --pins test/e2e/packaged/releases.json \
  --baseline-manifest docs/quality/baseline/manifest.json
```

Omitting platform selection requires all three; selecting a subset reports
only that subset. Any missing/invalid file fails nonzero, without a partial
success report. Run tests with actual files explicitly supplied:

```sh
GE_SIGNATURE_TEST_ASSET_ROOT=/path/to/exact-public-assets \
GE_SIGNATURE_TEST_PUBKEY=/path/to/trusted-fork-public-key.b64 \
python3 scripts/e2e-offline-updater-signatures.test.py
```

Without actual file paths, the actual test is skipped, never marked passed.

## Remaining Case gap

The release docs explicitly declare macOS ad hoc signing/no notarization and
Windows no Authenticode. This actual cryptographic **Tauri updater signature
proof** does not confer OS signing trust. GE-NAT-004 still requires the
reviewed full per-platform install/start/upgrade/uninstall/version/config
scope and documented OS trust limitation; GE-NAT-005 still needs actual
updater no-update/success/download failure/cancel/incorrect signature
rejection/old installed app retention UI/runtime. Offline negative crypto
results are not equivalent to actual updater error behavior. No full cell
has been admitted by this helper.

The exact non-admission result is preserved as
[offline-updater-signatures-015110-015111.json](baseline/supplemental/offline-updater-signatures-015110-015111.json),
SHA256 `0026e76e47191ba8557e6b7df3d4747fc6c5ca6b0dae208cbcfc77661babd0c2`.
It contains public release identity, exact payload digests, signature checks
and explicit false values for OS signing, updater installation, physical
verification and Case admission. This is not an entry in the formal evidence
admission directory.
