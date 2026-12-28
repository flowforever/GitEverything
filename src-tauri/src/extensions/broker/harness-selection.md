# External Harness selection and launch readiness

This native Core checkpoint follows the separately tested synthetic framed
Harness transport. A user's selected binary is neither a trusted provider nor
an executable permission. The ordinary Codex and Claude routes stay unchanged.

- Production readiness currently returns `NativeSelectionUnavailable` for
  OpenCode and Pi and `ExistingBuiltinUnaffected` for Codex/Claude.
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

### Native companion consent transaction (closed integration)

The signed profile verification now attaches an affine receipt to the exact
retained selection ID; equal executable bytes from another selection cannot
reuse it. The native approval slot consumes the selection and receipt, bounds
one exact request to current user consent (at most 120 seconds and no later
than the retained selection consent), and displays immutable host-owned
account, repository/checkout/revision/generation, instance, session, executable
and full package/descriptor/profile digests, catalog epoch and exact requested
capabilities. A nonempty canonical subset of the signed 3-capability vocabulary
is required. Displayed checkout/account labels must come from the authoritative
host resolver, never the renderer or plugin.

The only production decision entry uses a parented native Tauri dialog in
the focused main window. Its callback records a decision; it cannot connect,
read data, mint a bearer secret or grant execution. A private exact sequence
plus nonce and slot identifier prevents stale callback/replay/collision, even
if randomness repeats. Cancel/expiry/revocation removes the transaction;
window teardown must revoke its exact host-owned generation. Approval is
not yet an executable permission, and can still be revoked before consumption.

**Authoritative v2 registry contract:** the future native entry must resolve
an immutable descriptor/contribution snapshot, declared profile digest and
actual installed package identity, app version, Developer Mode, account,
repository/worktree/head and session/instance/window generation inside
ordinary→descriptor lock order; it must call this transaction directly under
that lock. It must not accept claimed context/booleans from a plugin or
renderer, or use v1 registry enablement as v2 authority. After the asynchronous
native dialog returns, resolve again under that same lock and consume the
exact fresh receipt. A changed epoch, contribution, descriptor/profile,
requested capabilities or any context binding invalidates consent. The
retained file and checkout are rechecked, including same-byte path replacement,
and both monotonic consent and signed wall validity are enforced. The fresh
receipt type remains uninhabited in production until the independently
verified profile/package binding and native context authority exist. It must never be cached or constructed by IPC; a future
actual connection must atomically consume approval with the authenticated
endpoint setup/publication under the reviewed lock/lifecycle contract.
Currently even the native prompt cannot be reached, because neither a
production signed catalog nor an authoritative v2 consent receipt exists.
The metadata resolver below is not a substitute for either. No actual
native dialog, third-party peer, endpoint or external process has been
exercised, and no connection or data permission is returned. The synthetic
native tests verify state and retained file identity, not native UX or
transport security.

### Actual v2 registry resolver and acyclic trust migration

The immutable v2 descriptor store now has a host-only locked observation API.
It acquires the ordinary v1 Store guard first, then the v2 descriptor Store
guard, and obtains any existing native epoch locks in that order. It checks
current Developer Mode, exact compatible installed package ID/publisher/version
and digest, no v1 collision, exact adapter ID/provider/version/protocol/transport,
declared raw profile SHA-256, and the requested canonical wire capability
subset against the actual manifest's camelCase declared capabilities. The
existing registry validator rechecks the raw snapshot and optional source
lock. No ordinary read creates an epoch, enables a descriptor, or opens a
native prompt. A read may report metadata without epochs but cannot revalidate
across a prompt unless both independently held epoch/file identities match.
No actual descriptor consent authority can be returned in this build.

A signed curated **V1** profile cannot be the authority for an installed
external **V2** descriptor. V1 signs the whole package digest and a reserved
curated ID, but V2 includes the raw profile digest in its manifest; treating
these as mutually pinned would create a circular SHA dependency. Do not
remove digest checking, look for a SHA fixed point, or substitute the reserved
host ID for an external publisher.

Future authoritative trust requires two independently verified detached
artifacts: (1) provider profile V2, signed under a trusted release/provider
key and domain, containing exact provider version, protocol, transport,
capabilities, executable identity, target OS/arch, app release and catalog
epoch/validity/revocation, **not** the complete package digest; (2) separately
trusted package authorization binding produced after the package snapshot,
covering exact publisher/ID/version/full immutable package digest, contribution
ID, raw signed profile digest, canonical descriptor projection digest, app
release and epoch/validity/revocation. The installed manifest references the
raw profile SHA, and the package authorization signs the resulting snapshot
SHA, never the reverse. A package publisher assertion or unsigned source lock
is not a trust root. Native selection and actual transport authentication
still need independent proof. No actual V2 signer or production trust
catalog is configured, so locked exact metadata resolution returns the
explicit profile-binding-unavailable denial before any prompt or transport.

The canonical descriptor projection is a domain-separated SHA-256 of the
strict parsed V2 manifest's semantic JSON with recursively sorted object
keys, preserved array order, compact encoding and only the adapter's
declaredProfileSha256 field removed. Frame the canonical UTF-8 bytes with
domain `GitEverything Harness Descriptor Projection V2\\0` and 8-byte BE
byte length. This is a projection (not full package hash); snapshot SHA still
covers exact original manifest bytes and docs. The test independently pins
an independently generated projection vector and proves changes to the referenced
profile alone do not change it, while changes to descriptor content do.
No V2 signature authority is represented by this projection or by an
observation; a future signed package-binding verifier is a separate gate.

Retired legacy descriptors retain exact immutable bytes only for disabled display and exact removal; new adapter selection, trust, enrollment and connection authority accept OpenCode/Pi only.
