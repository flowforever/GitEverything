# Continuous per-platform updater signature evidence

This test-only CLI reuses the exact two package downloads already obtained by
`scripts/e2e-packaged-download.mjs` in each disposable GitHub-hosted package
job. No duplicate downloads. The public key is the same exact observed
fork-only key extracted from the two actual successful stable release validate
jobs 160544966133 and 160627566126 (runs 51920428300 and 51945923364). Its public
envelope file is `test/e2e/packaged/fork-updater-public-key.b64`, SHA-256
`804874b40a7e36035f442a28f355f5a8bd7e5fc1c14083b5c40bfc40232a4d91`; decoded
binary key fingerprint
`d243761b9259d575c5bfb13216f8692ed79430f7b954c02fb7cd53e0e07cf207`.
No private signing key, secret, or other account data is needed. Changes to
release/key pins require independent review. See the existing offline proof
document for precise actual key provenance and prior six-asset proof.

## Integration (not enabled by this commit)

After the current `download.json` and `source-identity.json` are written,
before any extraction, installer invocation, mount, copy or runtime:

```sh
python3 -B scripts/e2e-packaged-signature-proof.test.py
python3 -B scripts/e2e-offline-updater-signatures.test.py
python3 -B scripts/e2e-packaged-signature-proof.py linux
```

Use `macos` on macOS; use Python 3.12 `python -B ... windows` on Windows
PowerShell and explicitly fail on nonzero `$LASTEXITCODE` before proceeding.
The wrapper relies on the existing `GE_PACKAGED_DIR` (exact
`RUNNER_TEMP/ge-packaged-input`) and `GE_E2E_OUTPUT_DIR` (exact
`RUNNER_TEMP/ge-packaged-PLATFORM-evidence`). Actual runner/source/run/attempt
identity is required. Python cryptography's Ed25519 implementation is a hard
dependency; no fallback. Use a controlled pinned dependency setup for every
platform (the previously verified implementation was cryptography 50.0.0 /
OpenSSL 4.0.1), before package verification; missing dependency fails closed.
This commit deliberately does not change workflow or dependency installation.

The output is exactly `updater-signature-verification.json` within the existing
per-platform uploaded evidence directory. Both asset payload bytes and
sidecars are independently re-read and digest matched to locked release pins;
both actual versioned Ed25519 signatures (payload and signed trusted comment)
must pass. The BUILD and feed/sidecar identity must match. The signed new
version must be strictly newer than the old one. No overwrite or reuse of
stale proof. Report includes exact source/tree/run/attempt, download and
source identity digests, public key, release pin and asset/sidecar digests,
both signed version proofs and verifier version.

This evidence proves cryptographic updater signature validity for the two
pinned released installers only. It proves neither OS signing/notarization,
actual updater behavior or installation, nor physical behavior or complete
GE-NAT-004/005. It does not admit anything. Existing actual six-asset offline
proof remains distinct; no duplicate downloads or real installs were run
while developing the wrapper. Local tests use in-memory synthetic signing
keys and small payloads with explicit patched fixture-only pins, covering all
three platform metadata branches using real cryptography and negative
modified/missing/malformed/mismatched/version rollback cases. Actual hosted
platform proof is necessary after integration.
