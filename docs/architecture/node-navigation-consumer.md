# Read-only Node dependency source navigation (phase 2)
The existing TypeScript definition worker remains the semantic engine. Local/tracked
workspace and source-mapping results are evaluated first. When the actual selected
snapshot produces an unresolved package import, the host resolves the package at the
importing file's nearest lock root from the original snapshot inventory, not a global
same-name cache. The Node Built-in must be enabled, and a new native registry identity
(id, digest, version, epoch) must agree at route/read/landing boundaries.

Lock and issuer manifest bytes are read only through local `git_code_snapshot_file` for
the selected revision. No MR hydration, network metadata, installer, checkout,
plugin loader or task execution is added by this navigation path. Lock reads share
the existing request file/character and cancellation budget. Immutable Git object
revisions support exact npm v2/v3 importer paths. Only an exact selected npm Git
pin can automatically open an already-registered local matching repository with an
existing immutable commit and unique matching package manifest; its virtual location
preserves the importer-specific node_modules path. Manual user-selected registered
source remains possible, with explicit unverified metadata hint; it is not proof
that the actual published artifact and selected source are equivalent.

Raw pnpm v9 importer/peer graph, Yarn Classic issuer descriptors and Yarn Berry
data-only PnP locators are available for source selection. A .pnp.cjs/.pnp.js loader
is never read/evaluated; executable-only PnP remains unsupported. Ambiguous lock
roots, alias/link source identity, unknown lock versions and absent bytes fail
closed. Worktree/index bytes are live and lack a native generation seal, so they
never provide automatic source or version-tag targets. Existing unbuilt workspace
config navigation retains bounded local private tag inference only when exactly one
actual declaring read JSON config is found and its exact npm lock row resolves; this
inferred config source marks results partial, and is not published artifact proof.
Cross-project references and complex JSONC/config issuer cases with missing
dependency source are partial, never a globally guessed flat package mapping.

Known remaining work: native local snapshot object cap is 192000 bytes (large locks
can therefore remain unavailable); native held filesystem/ZIP artifact grant and
exact URI/source-map provenance are not yet wired, so pnpm/PnP resolved lock metadata
does not assert installed artifact or definition availability. Package artifacts vs
source and declaration-map identity must be verified by a future broker, including
MR snapshot and worktree generation invalidation. Browser component tests are not
native platform/package proof. No historical E2E admission.
