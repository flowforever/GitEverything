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


## Held checkout/common-directory identity hardening (private)

The broker captures an opened checkout and Git common-directory handle before
initial repository/object verification; retained handles prevent original
identity recycling. Every fixed Git command is bracketed by fresh identity
checks, and the same pair is verified again after serialization before broker
publication. On Unix the held and freshly opened directory device/inode must
match; the reviewed single-component openat/O_NOFOLLOW directory walk rejects
redirected ancestors. On Windows the existing windows-sys 0.61.2 dependency
enables its FileSystem API; GetDriveTypeW rejects mapped remote, unknown and
optical drive roots before directory inspection, directory opens use backup
semantics and reparse point refusal, opened final paths are checked through GetFinalPathNameByHandleW,
and full FileIdInfo volume+128-bit identifier must match. Unknown/zero/unsupported
identity fails closed with no 64-bit or path-only fallback. Windows read/write/
delete share mode avoids holding a delete-deny lock on the ordinary Worktree.
See [Microsoft FILE_ID_INFO](https://learn.microsoft.com/en-us/windows/desktop/api/winbase/ns-winbase-file_id_info)
and [windows-sys exact API](https://docs.rs/windows-sys/0.61.2/windows_sys/Win32/Storage/FileSystem/fn.GetFileInformationByHandleEx.html).
Windows share/flags and handle path verification follow the documented
[CreateFileW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew),
[GetFinalPathNameByHandleW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-getfinalpathnamebyhandlew),
and [GetDriveTypeW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-getdrivetypew)
contracts; no privilege elevation or ACL changes. Retained File owners close
their handles on context drop, including cancellation/error during opening.

The private runner now uses only the already cached absolute Git path from the
trusted ordinary application's successful Git discovery. A cold cache refuses
instead of running the existing login-shell fallback on behalf of the broker.
Normal Git discovery, ordinary commands, and global resolver are unchanged.
This does not certify the local Git binary, credentials, or OS sandbox.
No new Git network transport is added; Unix mount locality/backing storage is
not attested here (a trusted host pathname may be a mounted network filesystem).

Limits: identity checks detect persistent replacement at operation boundaries,
not an adversarial swap-and-restore entirely between checks; Git still receives
a pathname as cwd, not a held OS handle. Windows prefix walking is not an atomic
relative-handle traversal. Raw object hash validation continues independently.
A future hostile-filesystem/worker integration must pin the actual child cwd/
object-storage identity and authorize publication atomically before enabling
guest access. No worker/IPC activation is added. The held handle pertains to
directory identity, not a complete contents snapshot or live worktree diff.

New focused tests exercise same-path directory replacement, Unix intermediate
symlink alias, actual same-object clone replacement and common-dir replacement,
cancellation of a pending future (drop/late-result refusal, not native process
tree termination), isolated cold/relative Git cache refusal, and Windows drive-type policy. Run these on
Linux/Windows/macOS with the full broker suite; Rust/Cargo unavailable locally,
so tests are authored, not executed. No native acceptance claim.
