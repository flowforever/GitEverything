# Closed Windows/macOS companion-origin observation

These are separate native platform building blocks, not a common production
transport, session grant, plugin activation, or process launcher. Their
endpoint constructor has an uninhabited production authority, and their
production readiness functions return false. There is no IPC, arbitrary
path/PID/port discovery, secret, external provider call, or data delivery.

## Windows

The private endpoint uses one random local named-pipe instance with
`FILE_FLAG_FIRST_PIPE_INSTANCE`, maximum instances 1, a protected DACL with
one exact logon-SID generic read/write ACE, the actual user SID owner, and
`PIPE_REJECT_REMOTE_CLIENTS`. The owner and DACL are reread from the actual
server handle, structurally checked, and must match the current process
token. The server uses a bounded nonblocking connection observation only;
it is not a production overlapped I/O channel.

The already-selected process's retained handle carries only query and
synchronize rights. Compare kernel `GetNamedPipeClientProcessId` and
`GetNamedPipeClientSessionId` against it, live wait status, process creation
time, exact user/logon SID and token session. The kernel-reported Win32 image
path must match the retained approved file (local non-reparse directory and
file, file ID/volume, link count, size and SHA-256, bounded and rechecked).
Same bytes on another path cannot suffice. Recheck process and exact pipe
origin/ACL before returning observation. No debug privilege or
impersonation is requested.

Limitations: the named-pipe opener PID is not a per-message sender identity
if another process receives/duplicates that handle. QueryFullProcessImageName
plus current retained file identity does not attest the exact mapped PE
section at process startup. Same-user/logon processes are not isolated by
this DACL; the owner can change security, and generic write includes the
create-instance bit (the first-instance/max-one boundary matters). Do not
grant production transport or host data on this observation. A reviewed
loaded-image and transferable-handle-safe per-message/session authority
remains required; no TCP/loopback fallback.

Primary references: Microsoft Learn
[Named pipe security and access rights](https://learn.microsoft.com/en-us/windows/win32/ipc/named-pipe-security-and-access-rights),
[CreateNamedPipeW](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-createnamedpipew),
[GetNamedPipeClientProcessId](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getnamedpipeclientprocessid),
[GetSecurityInfo](https://learn.microsoft.com/en-us/windows/win32/api/aclapi/nf-aclapi-getsecurityinfo),
[GetProcessTimes](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes),
[QueryFullProcessImageNameW](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-queryfullprocessimagenamew).

## macOS

Use a short exact local Unix socket inside an already host-owned mode-0700
directory; bind only an absent name and verify the resulting owned mode-0600
socket/device/inode. Read `getpeereid`, `LOCAL_PEERPID`, and kernel
`LOCAL_PEERTOKEN` audit token; require all of them. No PID-only fallback.
Check exact expected process UID/GID and stable native process start marker
with proc_pidinfo before and after the observation.

Require public Security.framework `SecCodeCopyGuestWithAttributes` keyed
by that kernel audit token (not kSecGuestAttributePid), then
`SecCodeCheckValidity` for dynamic validity. Compare the actual static
origin of the validated dynamic code, exact signed code identifier, exact
approved regular file/path identity, and retained file SHA-256. Static code
alone is insufficient; live dynamic validity and peer credentials are
rechecked. The candidate only recognizes exact single-file executable
origins; no bundle/interpreter/path alias fallbacks. Ad-hoc fixture
signatures are not production publisher trust or notarization.

Limitations: connected Unix socket peer token binds the origin, not
per-message sender after SCM_RIGHTS/descriptor transfer. Production requires
an independently reviewed per-message audit-token channel (e.g. authorized
Mach/XPC message authority), actual publisher/approved signed profile pins,
and current session/account/target/instance consent. Never substitute path,
UID, PID or loopback-only trust.

Primary references: Apple
[SecCodeCopyGuestWithAttributes](https://developer.apple.com/documentation/security/seccodecopyguestwithattributes(_:_:_:_:)),
[SecCodeCheckValidity](https://developer.apple.com/documentation/security/seccodecheckvalidity(_:_:_:)),
[SecCodeCopyStaticCode](https://developer.apple.com/documentation/security/seccodecopystaticcode(_:_:_:)),
[kSecCodeInfoUnique](https://developer.apple.com/documentation/security/kseccodeinfounique),
[SecStaticCodeCheckValidity](https://developer.apple.com/documentation/security/secstaticcodecheckvalidity(_:_:_:)).

## Exact hosted test scope (not yet executed)

Win and macOS each have two substantive named tests and one fixed-child test
entry. Run the outer tests on their actual OS separately, serially, with
bounded runner timeout. The child test entry is invoked by the outer
fixture; a top-level marker-absent child no-op is not a substantive pass.
Windows checks real named-pipe PID/session/ACL/retained process and exit,
then correct real client PID but another byte-identical file path denial.
macOS checks real local socket audit token, dynamic signed guest and exit,
then correct PID but another byte-identical signed path / wrong code ID
denial. macOS signs only a disposable copy of the fixed Rust test binary
with the system ad-hoc signer; no real signing certificate/private key or
production binary is touched. Each child is the fixed exact test helper,
bounded and owned/reaped; no actual user-started third-party process is
launched. These are connection-origin proofs only, not production authority.

Local Linux environment has no Windows/macOS kernel, no Rust toolchain.
Only static source/API review is available locally. No native compilation,
signature validation, ACL/peer observation, or platform success is claimed
until the exact hosted jobs execute. If a required kernel/Security API or
private fixture setup is unavailable, fail closed and report it; do not
accept weaker evidence.
