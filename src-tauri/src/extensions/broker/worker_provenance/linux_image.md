# Immutable Linux worker image staging (not a launcher)

The authenticated deployment verifier already retains the exact worker file and
source directories; a hash of a pathname followed by a normal path-based spawn
does not make that spawn immutable. The new private Linux stage consumes the
existing authenticated candidate, rechecks the original, copies only its exact
bounded held bytes to an anonymous memfd, verifies the signed digest, rechecks the
source, sets owner-only mode, applies mandatory immutable kernel seals, then
independently rehashes the sealed image. CLOEXEC, single anonymous inode, exact
owner/mode/size and six seals are required. It returns no path or public fd. A
failed recheck permanently retires the object. All paths own their fd with RAII.

The executable staging kind explicitly requests MFD_EXEC; a kernel/admin denial
is a denial, never a reason to change vm.memfd_noexec, use legacy flags, a
filesystem executable, or an alternate launch mechanism. The standalone
capability diagnostic uses MFD_NOEXEC_SEAL with fixed non-runnable synthetic
bytes only. Actual negative checks exercise pwrite, grow/shrink, execute-bit
chmod, shared writable mmap and the exact digest; tests retain and then close the
owned fd. A test-only signed header is not runnable ELF. Neither path executes
any image, launches a process, or changes host privileges, namespaces or policy.

Primary Linux API contracts:
https://docs.kernel.org/6.14/userspace-api/mfd_noexec.html
https://man7.org/linux/man-pages/man2/F_ADD_SEALS.2const.html

## Required native enforcement before any installed invocation

The existing worker transaction must acquire separate, affine native approval
and actual installed deployment/launch authority. A diagnostic, signed
synthetic header, or sealed bytes alone cannot satisfy them.

- Linux: verified signed installed resource root plus exact authenticated
  loader/dependency closure (or reviewed static image); policy-approved
  immutable exec of the held image, private pipes and no ambient inherited
  descriptors/environment; enforce architecture-specific filesystem,
  all network/IPC and syscall policy on the actual Wasmtime process before
  untrusted input; prove memory/CPU/process/wall limits and pidfd-owned
  cancellation/reap including descendants. Landlock capability observations,
  narrow TSYNC fixture and isolated OCI reference are not this desktop proof.
- Windows: actual signed non-reparse immutable executable and trusted loader
  identity; restricted token/AppContainer or equivalent reviewed access policy,
  explicit inherited handle allowlist, process created suspended then assigned to
  a non-breakaway kill-on-close Job Object with hard limits before resume;
  test all network/filesystem/IPC denial and tree termination. Existing
  peer named-pipe identity is not a sandbox.
- macOS: authoritative signed bundled executable and loaded dependency policy,
  reviewed supported hardened sandbox configuration (not relying on obsolete
  sandbox-exec or inferred app entitlement), exact private transport,
  hard limits, denied filesystem/network/IPC and process-tree cleanup tests.
  Existing synthetic peer identity is not this runtime proof.

No OS has a complete installed-worker launch proof. The production provenance
and host invocation denial paths remain unchanged, and the new stage is not
wired into an installed process. No third-party execution or permission broadening.

## Conservative initial loader-independent shape

A separate rechecked sealed-image profile now allows only bounded little-endian
ELF64 ET_EXEC program-header layout on its exact native architecture; it excludes
PT_INTERP, PT_DYNAMIC, every unknown program header, overlapping host-page-rounded
virtual or file load intervals, excessive image span,
W+X segments, executable/duplicate/missing stack header, and non-file-backed
entry. An unsupported/invalid shape retires the staged candidate. This is not an
ELF loader or proof that static code cannot acquire runtime dependencies; actual
OS policy remains mandatory. Static PIE, dynamic loader/dependency sets and
other native formats are closed in this profile and need independent implementation.

The independently restored #223 Linux worker from artifact18042610012 (archive
SHA256 50d25d1c0c1733b8b9c80455f7ae857b6f48e0187e92a4dd69cd1f1e5bbef8b7)
has SHA256 2b7cd491ce0de92dfbd10952548337ac533cd65da9be1497d5c76a5f524ab338.
Direct ELF parsing, without loading it, established type ET_DYN, x86_64, 12
program headers, PT_INTERP /lib64/ld-linux-x86-64.so.2, PT_DYNAMIC 464
bytes and DT_NEEDED libgcc_s.so.1, libc.so.6, ld-linux-x86-64.so.2. It is
explicitly denied by this profile; a future actual static Wasmtime build or
authenticated immutable loader/dependency closure is required. No new build was
performed for that artifact.

## Owned direct-child lifecycle

A separate private Linux supervisor accepts only an affine atomic child
receipt. No post-hoc PID API or launch is provided. Future trusted process
creation must use CLONE_PIDFD or an independently reviewed equivalent that
obtains the pidfd atomically, holds exact child-reaping ownership, and transfers
it to a durable supervisor registry before dispatch. The fixed libtest helper
alone may open a pidfd for its own freshly-created unreaped test child, with no
competing waiter.

Cancellation requests SIGKILL only through pidfd_send_signal. Accepted signal
or fd readiness is not death. The supervisor first observes WNOWAIT and reaps
the same terminal status via waitid(P_PIDFD,WEXITED|WNOHANG), validating exact
identity/status; ECHILD or mismatch retires ownership without a success receipt.
Natural exit, cancel and monotonic timeout are distinct, including completion
races. Pending bounded settlement retains the same owner. No numeric signal
or wait fallback exists in the supervisor; setup failure cleanup of the fixed
test child releases its pipe and waits only to avoid leaving a fixture zombie,
without granting positive proof.

Primary API semantics:
https://man7.org/linux/man-pages/man2/pidfd_send_signal.2.html
https://www.man7.org/linux/man-pages/man2/waitid.2.html
https://www.man7.org/linux/man-pages/man2/clone3.2.html

Do not convert direct-child reap to existing TerminalCleanup authority:
descendants, private transport EOF, typed response validation and absence of
post-death output still need independent enforcement. A bounded cancellation
may remain pending (e.g. a kernel task in uninterruptible sleep); a future
long-lived reaper must retain that exact owner even across cancellation, host
window retirement, timeout and shutdown. Rust Drop only closes the fd and is
not death/reap. No production construction until this ownership and process
tree limit are actually supplied. Windows/macOS remain unsupported by this
Linux-only implementation; the separate platform requirements above still
apply. Neither the static layout gate nor this lifecycle constitutes OS
confinement or an installed worker launch.
