# Explicit pnpm folder grant for hardlinked source

Supersedes the initial single-link limitation only for exact resolved pnpm
installed package directories. Every new pnpm artifact grant requires a native
folder picker and explicit native warning approval for the exact resolved
package folder (local or external virtual-store target). It is not permission
to the underlying store, its ancestors, other packages or arbitrary paths.
The native importer lock descriptor and exact simple non-peer snapshot, actual
directory/one link target, package name/version, checkout/observation/epoch
and native user scope are revalidated as before. The selected folder must
equal the native resolved package directory. No arbitrary renderer absolute
path. The file read policy is still regular file + no-follow/no-reparse exact
held parent and same-volume, bounded source-only path inventory and original
file-ID/hash/manifest/lock/lease revalidation. Explicit pnpm grant admits
regular file link count greater than one, typical in pnpm content-addressable
storage. It does not resolve other link names or broaden file reads.
All other existing collector, Node executable, package metadata, npm and ZIP
file stamp paths keep the original single-link requirement.

The user-level threat model does not assert OS isolation against a malicious
same-user hardlink creator. The user explicitly authorizes inspection of source
paths in this selected installed package folder, including regular hardlinks
to shared local storage. Reparse points, directory symlinks, path traversal,
non-source files, other package roots and changed file IDs/bytes are denied.
Peer-hashed pnpm virtual-store locator proof, aliases and fallback cases remain
unavailable rather than selecting a same-version wrong peer artifact. Package
directory snapshot fingerprint and individual file hashes bind source-map reads.

Five actual source/decoder contract tests ran, and independent local Linux
synthetic Node hardlink fixture demonstrated same device/inode/link count and
content SHA change through other local link. This is not native Rust/product
proof. Native synthetic hardlinked pnpm folder grant/reject changed source and
wrong folder, plus npm still denied, authored but uncompiled/unrun here.
