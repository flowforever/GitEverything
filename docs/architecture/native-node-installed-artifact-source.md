# Native installed Node artifact source

This separate native source candidate provides three packaged-main commands
project_tools_open_artifact / read_artifact / close_artifact. It uses the current
exact native Project Tools lease, enabled Built-in epoch, registered checkout/
account/worktree, complete native observation revision and native user intent.
No renderer absolute artifact path. The request contains revision, actual
visible issuer path+SHA256, nearest manifest path+SHA256, nearest lock path+
SHA256, package name, exact locator and concrete version. The native owner
independently re-resolves the importer and verifies lock metadata against actual
read-only local bytes. On each source read it rechecks these bytes/identities,
the current native lease/epoch/revision and exact grant. The UI must use its
current exact native activation/observation, not conflate historical MR source
with actual installed package code. A stale or unmatched lock/source is
unavailable, no fallback to a similar package.

## Initial native resolvers

- npm package-lock v2/v3 or authoritative npm-shrinkwrap precedence: nearest
  importer and dependency descriptor, exact lock package location and version,
  no alias/workspace-link substitution. Local regular nonredirected package
  directory and exact installed package.json name/version.
- pnpm v9 lock with bounded safe serde-saphyr, duplicate keys/merge keys/aliases
  denied: unique importer edge and specifier, exact non-peer snapshot/name/
  version. Single real importer node_modules package link only, checked
  against the exact non-peer virtual-store suffix and installed package root;
  revalidate link and lock before read. Explicit external package directory
  selection if an exact resolved link target is outside the checkout. No
  arbitrary symlink walks, guessed hashed peer suffixes or alias substitution.
  Regular copy/clone package source is admitted; hardlinked package source
  fails closed in this initial stage because existing native no-follow stamp
  requires single link. Default hardlink-import installs and peer variants need
  explicit additional proof/qualification rather than wrong-source navigation.
- Yarn Berry data-only .pnp.data.json: exact native packageRegistryData issuer
  edge/reference, workspace tie resolved only with exact actual named workspace,
  physical virtual prefix normalization, exact ZIP path and node_modules/<name>
  member prefix. Require actual yarn.lock bytes as additional identity.
  Non-inlined data must already exist; no .pnp.cjs/.pnp.js loader evaluation,
  Yarn Classic installed hoist proof, external portable absolute-location
  format, unsupported alias/protocol or fallback policy. PnP relative external
  cache ZIP only by explicit native file picker matching exact lexical path and
  user consent; no arbitrary archive search or path supplied by renderer.
  Package version from exact npm: or virtual:#npm: reference, checked against
  package.json entry; archive filename or lock metadata alone is not proof.

## Artifact bytes

Local directory captures bounded 4,096 recognized source/config/map members,
512 directories, 64 MiB total, 4 MiB/member, 15-second verification budget.
Held no-follow regular root/file identities and per-file SHA256 inventory.
Package root identity + sorted member hashes establish one artifact fingerprint;
each read verifies original member stamp/hash and exact manifest identity.
Only listed UTF-8 TS/JS-family, package.json and source-map files; no dotfiles,
nested node_modules, arbitrary document/files, nonregular links or traversal.
This is actual local installed bytes, not proof of vendor authenticity or a
historical source commit.

PnP uses a bounded no-follow ZIP file identity and full SHA256, 64 MiB archive,
16,384 members, 4 MiB selected file, only stored/deflate. Native parser checks
central/local names, flags, lengths, compression and CRC32; bounded inflation in
memory, no disk extraction, duplicate/escaping/legacy ambiguous names, symlink
entries, encrypted/Zip64 unsupported. Package manifest and member prefix exact,
each read hashes same held archive before returning selected allowed text.
No package loader, manager process, remote fetch, download, install, checkout,
or project write. Explicit native consent required for exact out-of-root
selection; user can cancel. Four ephemeral grants max per observation;
close/re-scan/retire/remove/disable/window closure invalidates scope.
No same-user malicious filesystem atomicity or authenticated vendor-source claim.

## UI contract/qualification

native-project-artifact-api.ts strict per-lease open/read/close plus exact
identity/files and digest validation; read requires original grant and same
identity, frontend rehashes returned UTF-8 text. Identity aligns with existing
artifact source-map routing. Definition viewer must use actual authorized
package manifest exports/type/main and exact source/map paths, not fabricate
module location. This stage does not wire actual Definition UI yet. Native
Rust tests authored for npm directory, pnpm actual link, local/external PnP ZIP,
stale source, ZIP CRC/traversal; Rust compiler absent, uncompiled/unrun.
Four JS/TS source and decoder checks run; no actual native/product E2E credit.
