# Native OS confinement capability diagnostics (closed)

This host-only module does **not** launch an external harness, execute a
Component, or authorize an installation. Existing Codex/Claude and declarative
extensions are unchanged. No renderer command, filesystem path, OS handle,
credential, guest bytes, environment-based override, or permit is accepted.
Even positive capability observations yield exactly nine mandatory blockers
and a typed denial. A diagnostic is not a security boundary or runtime lease.

## Linux candidate

On supported 64-bit x86_64/aarch64 Linux, the stable kernel UAPI
`landlock_create_ruleset(NULL, 0, LANDLOCK_CREATE_RULESET_VERSION)` queries
the ABI without creating or applying a ruleset. An unavailable syscall,
disabled LSM, permission restriction, or unsupported ABI is reported explicitly.
ABI 6 is the minimum for the *candidate* mask defined here: filesystem rights
through device ioctl (ABI 5), TCP bind/connect (ABI 4), abstract Unix socket
and signal scoping (ABI 6). If the ABI is sufficient, allocate an empty
ruleset, verify the kernel returned a close-on-exec descriptor, and close it
immediately. No allow rule, `restrict_self`, seccomp filter or process is
created. Current thread `PR_GET_NO_NEW_PRIVS` and `PR_GET_SECCOMP` are
observations only; inherited mode does not establish child policy.

Official references:
- [Kernel Landlock ABI and scopes](https://docs.kernel.org/6.18/userspace-api/landlock.html)
- [landlock_create_ruleset(2)](https://www.man7.org/linux/man-pages/man2/landlock_create_ruleset.2.html)
- [locked libc syscall constant](https://docs.rs/libc/0.2.191/libc/constant.SYS_landlock_create_ruleset.html)

This mask is not an all-network sandbox. UDP/raw sockets, pathname IPC,
inherited descriptors, namespace/process escape, dynamic loader and dependencies,
access to open file handles, kernel restrictions and hard resource limits need
separate enforcement. The candidate must never be silently downgraded to older
ABI masks or used to infer permission to launch.

## Windows / macOS

Explicit `NotImplemented` capability results, not a fabricated capability.
Windows requires an authenticated immutable installed worker/provider launch
identity, capability-empty AppContainer with exact required runtime and selected
scope access, bounded explicitly inherited handles, Job Object process-tree
supervision/hard limits, and actual filesystem/network denial. macOS requires
a signed designated helper with separately reviewed sandbox entitlements and
hardened runtime; ordinary child processes are not a sandbox. Both require
actual negative acceptance tests from the real packaged launcher. Do not
elevate, loosen system settings, or infer native capability from a path hash.

## Actual local limitation

In the available x86_64 Linux 6.18.64 executor, the read-only Landlock ABI
query returned `-1, ENOSYS (38)`; current thread no-new-privileges was 1
and seccomp filter mode was 2. No ruleset was allocated and no synthetic
untrusted fixture was executed. This environment cannot establish the missing
OS confinement. Independently replaying only the fixed read-only kernel query
verifies the observation, not the Rust compile or actual platform sandbox.
The Rust tests independently check denial on unsupported and idealized
capabilities, ABI threshold, and an actual Linux query in our exact trusted
compiled libtest subprocess, with a scrubbed environment, bounded wait and
reap. A seccomp SIGSYS is an explicit denied observation; other abnormal exit
or timeout fails the test. The main test and product processes are not probed. Hosted compilation and all-platform enforcement
remain unverified. No dependency changes.

## Required future actual launch evidence

Authenticate the immutable selected worker/provider, bind the exact OS opened
executable (including supported loader/interpreter) to current installed
manifest/digest/grant and generation. Before any untrusted bytes or repo
context are sent, verify deny outside exact selected scope, deny all network
and unapproved IPC and inherited handles, scrub environment, cap CPU/RSS and
process count, ensure process tree cannot detach, and independently verify
kill/reap/pipe closure and late-output rejection. The actual isolation and
negative tests must precede enabling any optional route. Do not expose a
production success constructor until every production authority is wired.
