# Windows native project task owner

Separate successor to the native POSIX and manager-profile stage. Existing
projectRunCapability API is unchanged; its native platform flag now includes
Windows in the source candidate. All Run payloads remain exact native active
lease + complete observation revision + manifest path/digest + exact script,
with the existing first-task native approval and one-use revalidation. No
renderer executable, command, arbitrary args, environment, PID or cwd.

The Windows adapter is independent of Agent/Pi transport and authority. It
uses the same repository-proven native primitives as the local-user Pi
suspended child pattern: exact Node PE executable and known JavaScript manager
entry, Windows CRT argument quoting, explicit CreateProcessW application name,
mutable Unicode command line, private cleared Unicode environment, native
verified local profile and exact checkout. It never launches cmd/powershell,
Corepack or a .cmd/.bat manager by host fallback. The manager can execute the
user's explicit normal Windows package script using its OS script semantics
(COMSPEC points to the verified system cmd.exe); this is ordinary user code,
not host arbitrary-shell authority. Node proof now requires MZ, bounded
e_lfanew, PE signature, recognized COFF machine and executable-not-DLL flag
in addition to existing exact file identity/digest, known filename, regular
non-reparse and single-link constraints. Actual image/owner is checked while
the child is still suspended; this is not vendor signature or malicious
same-user loaded-section proof.

The adapter creates a new private per-run directory in the native local
profile, verifies the account-owner ACL of root/subdirectories, establishes
private home/appdata/scratch and separate empty npm user/global rc files.
Native system directory functions establish SystemRoot, system binary path,
COMSPEC; PATH includes exact selected Node parent plus known system dirs only
for normal manager/project scripts. No ambient user credentials, NODE_OPTIONS,
NODE_PATH, arbitrary renderer environment or PATH lookup for selected Node.
Manager profile restrictions and fixed guards remain exactly as the prior
Linux/macOS task candidate. Unverified/private-profile ACL, invalid executable,
manager or incompatible configuration denies launch rather than a less-safe
fallback.

A fresh unnamed Job Object is configured and read back for kill-on-close
with no breakaway flags. CreateProcessW is called CREATE_SUSPENDED and with
an explicit handle list of only NUL stdin and bounded stdout/stderr pipe
child copies. Parent pipe ends never inheritable. Exact process job membership
and same native owner/reported image are verified, current cwd and private
env rechecked, selected Node and JS entry rechecked, native live lease/Run
handle still current, only then ResumeThread. A failure before resume
terminates the exact suspended child and closes its job; no late assignment
race. Stop, scope retirement, normal exit and host close target only the
owned Job Object. Query job accounting and terminate any remaining members
before terminal status; a failed or pending cleanup is unavailable, not a
success claim. Dedicated sole-reader output uses PeekNamedPipe and only
available bytes in bounded chunks. Previous 256 KiB text output limit,
5-minute lease/runtime ceiling, native status/run UUID and no interactive
PTY remain. This is user-level process ownership, not OS sandboxing;
intentionally external service-created/escaped programs are outside the
owned job model. Never search or terminate unrelated processes.

Primary API references:
- [Microsoft process creation flags](https://learn.microsoft.com/en-us/windows/win32/procthread/process-creation-flags)
- [Microsoft Job Objects](https://learn.microsoft.com/en-us/windows/win32/procthread/job-objects)
- [Microsoft explicit inherited handle list](https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-updateprocthreadattribute)
- [Microsoft PeekNamedPipe](https://learn.microsoft.com/en-us/windows/win32/api/namedpipeapi/nf-namedpipeapi-peeknamedpipe)

Windows Rust synthetic tests authored: exact CRT quote, case-insensitive
unique env/double NUL, fresh job accounting, current test-only Rust child
created suspended, assigned then resumed, exact Job stopped while unrelated
sibling survives. These are not compiled/executed on this Linux environment
(no Windows/Rust compiler). Source checks ran; no actual Windows, actual
macOS or pnpm10/Yarn runtime claim until hosted native tests qualify these
candidates. User's actual repo and tasks are never executed here.
