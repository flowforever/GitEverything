# Read-only Node ecosystem resolver groundwork

This is pure metadata/VFS infrastructure for the future shared
`ge.ecosystem.node` service behind optional built-ins `ge.project.node`,
`ge.toolchain.npm`, `ge.toolchain.pnpm` and `ge.toolchain.yarn`. It is not a
registered production capability, and the existing TS Worker/UI has not yet
been switched to this resolver. Built-in lifecycle and scoped host adapter
must land separately. It is not an IDE or LSP implementation.

## Implemented in this stage

- npm package-lock v2/v3 `packages` locations: exact issuer **directory**
  relative to the lock root, nested Node ancestor lookup rather than scanning
  all same-named dependencies, local lock link target and alias identity.
- pnpm v9 **decoded** lock data: importer or exact snapshot identity, exact
  peer-context suffixes, direct/alias/transitive edges and local importer
  links. A version alone is not sufficient. Never guess the on-disk
  virtual-store path (different linker/store settings can change it).
- Yarn Classic v1: use the exact requested range/descriptor from the
  issuer's manifest or previously verified dependency edge. Does not
  claim installed hoist layout, and rejects duplicate/unsupported descriptors.
- Yarn Berry PnP: parse data-only `.pnp.data.json` package registry and
  dependency edges. Preserve exact virtual locators and distinguish logical
  peer contexts with identical physical ZIPs. Resolve an exact issuer
  locator or unique longest logical location; ambiguity stays unavailable.
  Explicitly do not execute, import or require `.pnp.cjs`, or evaluate
  project-specific ignore expressions, fallback loaders or Yarn plugins.
- ZIP VFS: one exact canonical package-relative path, in-memory stored or
  raw-deflate bytes from a host-supplied authorized archive, central/local
  identity checks, CRC32, size/entry count/filename/deflate bounds and
  cancellation. Reject path traversal, duplicate names, symlinks/nonregular
  selected entries, encryption, unsupported compression, ZIP64/multidisk,
  invalid UTF-8 and suspicious metadata. No extraction or filesystem writes.
  The split helper does not authorize or read a ZIP.

## Host authority and correctness boundaries

The resolver does not inspect a checkout, find a project root, evaluate
trust, authorize a file, invoke a provider, launch a process, install a
dependency, call a registry, write a cache, or change a Git branch/worktree.
Separate user-clicked task execution remains separate from navigation.
Inputs must be delivered from one host-verified exact revision/source
scope, issuer and lock identity. A dirty worktree requires a generation and
file identity check; an MR requires canonical comparison/side/OID. Do not
reuse another workspace or switch to current working copy on failure.

All resolved values have explicit evidence `lock-metadata-only`. A returned
URL or integrity string is unverified metadata and grants no network/read
authority. CRC32 protects a ZIP entry against corruption, not artifact
provenance. A physical location is a root-relative candidate, not a
canonical trusted OS path. The host must enforce realpath/ownership and
allowlist/read boundaries (including Windows path semantics), verify actual
package manifests and artifact identities, and preserve exact virtual
locator identity even when physical ZIP bytes are shared. A package version,
tarball hash or matching repository URL/tag alone is not proof of Git source
commit. Do not label unresolved/ambiguous/unsupported/capped as a confirmed
definition. Never substitute a different source repository or revision.

Limits: metadata string 8 Mi characters, 100,000 records, bounded paths,
ZIP archive 64 MiB, 16,384 entries, one compressed/raw entry 4 MiB. ZIP
deflate uses built-in DecompressionStream; unsupported runtime fails closed.
Overall worker timeout/cancellation, package graph/session/cache memory
budget must also be enforced by the host, not inferred from these local
limits.

## Deliberately remaining work

1. Add direct safe YAML decoder dependency (existing project's cached
   transitive yaml package is not a declared direct API). Strict versioned
   pnpm raw YAML decode, duplicate/alias/tag protections; **this stage does
   not decode raw YAML or resolve pnpm v6**, and its tests use decoded
   v9 fixture objects. Project discovery/workspace YAML is a separate host
   model. Add actual generated package-manager fixtures and test optional/link
   and peer cases before switching the existing engine.
2. Map actual installed npm/pnpm package root and approved cache stores by
   realpath and exact lock locator; resolve package aliases, external
   paths, file/git/patch protocols only when separately proved. This stage
   conservatively declines several formats/protocols. Expand Classic
   transitive descriptor graph and Berry fallback/workspace handling without
   executing loaders. External/global PnP archive locations currently decline.
3. Host-mediated source reads, lock/registry/integrity verification and
   package-artifact versus original-source proof (including source/declaration
   maps). No package fetching or declaration/implementation mapping in
   this stage.
4. Integrate with existing bounded TS language-service worker and typed
   plugin lifecycle; use exact issuer/side/request/provenance, preserve
   relative and project-source fallback, cancel stale requests on disable
   or revision change, expose truthful incomplete coverage and typed errors.
   Do not replace the existing resolver blindly. Add UI/semantic tests and
   actual three-platform packaged verification. Existing built-in provider
   remains intact while this module is not yet consumed.

Tests: `node --test scripts/node-project-resolution.test.mjs` exercises
actual pure resolver and ZIP read code with deterministic fixtures,
including two simultaneous versions, pnpm virtual peer variants, Classic
descriptor conflicts, PnP opaque references and malformed metadata, and
malformed/oversized/cancelled ZIPs. They are neither native E2E evidence nor
proof of full production package-manager support.
