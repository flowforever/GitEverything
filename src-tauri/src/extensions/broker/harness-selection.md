# External Harness selection and launch readiness

This native Core checkpoint follows the separately tested synthetic framed
Harness transport. A user's selected binary is neither a trusted provider nor
an executable permission. The ordinary Codex and Claude routes stay unchanged.

- Production readiness currently returns `NativeSelectionUnavailable` for
  OpenCode, Pi and Python and `ExistingBuiltinUnaffected` for Codex/Claude.
  No native picker/consent mint is wired. Both private affine authority types
  contain an uninhabited production field, so a path setting, manifest,
  renderer, discovery result, or environment key cannot create them.
- In native test fixtures an exact selection opens a bounded nonempty regular
  single-link file read-only, uses a held nofollow canonical parent directory
  and stable filesystem file identity, hashes up to 256 MiB, and verifies
  checkout/common directory identity. These directories are host inputs;
  their Git relationship and frozen SHA must already be established by a
  future authoritative target resolver. No output paths, OS handles, file
  contents, binary digest or launch tokens are exported to guest/renderer.
- Approval is affine, tied to the one previewed selection ID, file digest,
  exact package/provider/context and expiry. A fresh file and held descriptor
  are independently hashed and filesystem identities compared on every
  readiness check. Replacements (even identical bytes), mutation, missing
  identity/expired consent and checkout replacement revoke the lease.
  Cross-scope requests are denied without granting or invalidating the
  valid owner's lease. Explicit revoke latches closed.
- The strongest successful fixture result is `VersionProfileUnverified`.
  Executable header/loader/runtime/ABI, signed provenance, provider version
  and account binding, installed-package revocation enforcement, argument
  and environment policy and OS confinement are **not** inferred from a
  file hash, path, executable bit or a consent. This read-only outcome cannot
  authorize any process launch or payload disclosure. No production caller or
  execution path exists. For an actual launch, Core must establish an
  authenticated immutable provider profile, exact installed package grant and
  version-specific adapter, use OS-handle-bound immutable execution (including
  loader/interpreter/dependencies), prove platform confinement, and
  atomically bind the generation-scoped request to the resulting authenticated
  transport. Unsupported providers/versions remain disabled. npm shell
  shims, symlinks, script interpreters and PATH lookup are not silently trusted.

The tests use opaque synthetic bytes, never execute them. Their purpose is
file/lease enforcement, not provider detection or OS executable validity.

### Curated signed profile (metadata only)

The retained native selection now has a closed profile authentication path.
It first rechecks the exact consent, checkout and retained executable identity,
never a renderer-provided path/version claim. The profile is a bounded detached
Ed25519 signature over a fixed domain plus raw byte length and exact bytes.
The host catalog must independently pin the signer key, descriptor digest,
catalog/minimum epoch, revocation, app release, platform, architecture and
provider version. The strict profile must also match the fixed host contribution
and exact package/version/digest, executable SHA-256, protocol version and
ordered limited capability vocabulary. Unknown/duplicate fields, stale epoch,
revoked/expired profile, foreign scope, and all mismatches deny. Signed metadata
does not prove the provider implements that protocol or supports the capabilities.

There is no configured production catalog/key, loader or activation authority.
The current host check therefore returns catalog unavailable, even for a valid
synthetic signature. The separate authenticated metadata value cannot execute,
grant capabilities, mutate the registry or serialize into a renderer token.
The current selection's public readiness and existing built-in paths remain
unchanged. Future release integration must establish independently reviewed
trust root rotation/revocation/rollback-resistant catalog state, exact app
release binding and a real installed provider profile, native picker/consent,
atomic identity-bound launch, constrained transport and OS enforcement. A
provider's own package lock is not an authority.

Tests use independently generated detached signatures and a synthetic public key
only; no private key is persisted. The fixture is test-only and cannot establish
production provenance. It exercises retained identity and consent, exact signed
metadata, valid signatures over disallowed policy fields, tamper, key mismatch,
expiry, revocation, rollback and no authority in the production catalog path.
