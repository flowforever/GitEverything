# Bundled Wasmtime worker provenance contract (closed)

Current source does not bundle the worker (no Tauri worker resources), does
not contain a reviewed independent plugin-host Cargo.lock, and has no
authenticated platform signing record or verification API. The only production
entry `require_installed_worker_provenance` always fails
`SigningMetadataUnavailable`. Existing readiness remains blocked; no runtime
activation, provider/legacy change, executable loading, shell, PATH discovery,
IPC or process launch is added.

The private byte/layout verifier is exercised only with synthetic fixtures.
Its future trusted caller must obtain the installation/resource root from the
actual app packaging identity, never a plugin/renderer argument. Expected
pins are private, and no production signed loader can mint them today.
Exact raw deployment manifest SHA-256, source Cargo app version, actual bundle
version, application identifier, app manifest digest, worker package version
0.1.0, reviewed worker lock digest, native compile OS/architecture, ABI 1.0.0 and
GEWASM1Q/R are bound together. Missing/zero/foreign pins fail closed; signed
manifest cannot specify arbitrary paths. Fixed app-resource layout is
`workers/ge-plugin-host-{linux|macos|windows}-{x86_64|aarch64}[.exe]` (exe only on
Windows). Each architecture uses one thin worker; a universal macOS app must
bundle separately pinned signed thin workers, not select a random fat slice.
No working directory/user PATH or environment resolver is consulted.

Held exact root and worker directory identities use the reviewed Git-broker
directory boundary. Unix opens the fixed filename via openat on the held
directory with O_NOFOLLOW/O_NONBLOCK/O_CLOEXEC; regular executable single-link
file, device/inode, size and mtime must match. Windows uses no-reparse opened
file and exact handle path, full FileIdInfo volume/128-bit identity, FILE_STANDARD_INFO
link count, read/write/delete sharing (no intentional Worktree/install lock),
and rejects unavailable identity. Neither opens a caller-provided name.
Read-only bounded stream (maximum 256 MiB) verifies every byte SHA-256, exact
size and conservative ELF64 / thin Mach-O64 / PE32+ architecture header.
Re-open current path and compare original file identity before and after the
held-file hash; same-byte replacement and in-place modification refuse.
Header checking is not OS loader or signature verification. Synthetic header
fixtures are not runnable executables. No handle or path is exported.

Windows APIs are from the already locked windows-sys 0.61.2 FileSystem feature:
[FileIdInfo](https://learn.microsoft.com/en-us/windows/desktop/api/winbase/ns-winbase-file_id_info),
[FileStandardInfo](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_standard_info),
and [CreateFileW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew).
No capability/ACL elevation, privilege changes or download. Held File handles
close on drop, and failed verification releases all handles. Open sharing
does not assert a file cannot be rewritten in place.

## Required build/deployment and runtime integration (not implemented)

1. Review and commit the worker's independent exact Cargo.lock. Build each
   target from pinned source/lock/ABI, retain actual worker byte SHA/size,
   application manifest digest, release identity, build source and target.
   Package only these fixed paths in the actual signed app. Generate a
   deployment manifest which is authenticated by a pinned deployment trust
   root, not a mutable file or user-supplied digest.
2. Verify signed app and worker identity on the actual opened files using
   platform mechanisms. Windows: Authenticode and pinned expected publisher
   or signing certificate identity, not any trusted signer. macOS: exact
   designated requirement/Team ID and actual covered worker signature;
   production notarization policy separately. Linux: trusted signed
   release/deployment manifest chain and exact installed worker payload
   identity (no fictional native Authenticode). Updater archive authenticity
   alone is not OS trust or installed worker identity. Signer verification
   must bind exact worker digest, app bundle/source version, selected target
   and lock/manifest, not a boolean or provider assertion. Installation
   ownership/root must be verified independently. No signer currently exists.
3. Atomically launch the same authenticated executable object, not a
   pathname check followed by path launch; prevent in-place content rewrite
   and transient swap/restore. Held identity and before/after digest here
   are not atomic launch proof; Windows prefix walking is not relative-handle
   traversal. OS sandbox, hard process/CPU/RSS, no inherited env/handles,
   actual pipe/timeouts/cancel/kill/reap and publication gate remain separate.
4. Only then combine exact installed extension package manifest+digest,
   compatible app/worker protocol, executable Component snapshot and current
   scoped broker grant/consent. This verifier does not authorize a plugin;
   read-only readiness and existing native provider routes remain unrelated.

## Validation

Run `cargo test --locked --manifest-path src-tauri/Cargo.toml --lib extensions::broker::worker_provenance::tests`
on Linux/Windows/macOS. Nine focused Rust tests are authored across platforms
(8 run per supported OS) for missing signing data, synthetic exact layout,
manifest/version/protocol/arch/lock/hash/path negatives, actual header wrong
architecture/platform, same-byte replacement, in-place mutation/hardlink,
Unix symlink or Windows pure reparse-attribute policy. Actual Windows
reparse/junction and signed bundle checks remain hosted acceptance gates.
Rust compiler is absent locally; no compilation/unit/real worker claim.
