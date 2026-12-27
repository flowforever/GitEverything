# Native broker immutable selected-file read service (private integration)

This Core-only service binds a verified local checkout and Git common directory
to full base/head object IDs, distinct broker context ID and generation, and
an explicitly approved set of at most 16 relative file paths. No Tauri command,
guest import, script launcher, installed third-party activation, external
provider account or native worker packaging is added here. Core must still
mint the instance from the trusted package identity, declared capability, and
explicit scope grant; current registry activation policy remains unchanged.

- Native Git execution accepts only a fixed internal enum (top-level, common
  directory, object format, exact-ID `cat-file --batch`). It clears environment
  (except fixed Windows OS loader variables), ignores global/system config,
  disables replacement objects, lazy fetch and every Git transport, and has
  bounded output/diagnostics and timeout. The process group/job guard remains
  armed on overflow, timeout and cancellation. The existing ordinary Git
  runner remains unchanged.
- Every raw commit, tree and blob frame has its exact ID, kind, length,
  framing and Git SHA-1/SHA-256 object digest checked before use. Walking the
  raw tree path by exact bytes avoids pathspec syntax, host filesystem file
  lookup and symlink traversal. Regular files only. Snapshot bytes come from
  the immutable revision, never staged or unstaged bytes; an absent entry is
  explicit. A diff supplies exact base/head blob pairs, modes, add/delete and
  changed flag. It is **not a rendered patch**, remote MR authorization, or a
  live worktree diff. At most 64 KiB per blob, 128 KiB per tree and 64 KiB per
  commit; broker applies its existing result limit again.
- Context identity and approved path allowlist are private host values.
  Equal revision labels do not confer authority across distinct context IDs.
  Checkout/common-dir are verified before and after work. In-flight
  cancellation is polled during each native read and drops the native child.
  Only the broker's synchronous completion sink can publish a result; revoked,
  canceled, expired, mismatched or stale tickets do not deliver data.
- This is an internal native service, not a worker process packaging/OS sandbox
  certification. Arbitrary installed WASM and native adapters remain disabled.
  A local repository can have shared object storage, but every delivered
  object's exact content hash and ancestry in the approved tree are checked.
  No external Git fetch or network is used.

## Validation boundary

Focused native tests under `extensions::broker::git_read::tests` construct real
synthetic Git commits and a linked checkout with staged/unstaged changes,
exercise replacement refs, snapshot/diff sides, mode-only changes, addition,
deletion, rejected unapproved/symlink/oversized paths, same-label distinct
contexts, cancellation, and strict frame/hash/path negatives. Run actual
`cargo test --locked --manifest-path src-tauri/Cargo.toml --lib extensions::broker::git_read::tests`
on Linux, Windows and macOS against the exact integrated source. Rust/Cargo is
not installed on the development cloud here; the native Rust tests are
authored, not executed. The separate actual local Git command/object replay
only confirms Git protocol/fixture shapes, not Rust compilation or OS
integration. No native app bundle or release claim.
