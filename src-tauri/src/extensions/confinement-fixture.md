# Trusted synthetic Linux confinement fixture (test-only)

This is a small **libtest-only** next-stage proof. It is not wired to Core,
a worker, an extension, the renderer, selected real repositories, arbitrary
commands, or user data. No production permission or launch is added. No
outside network connection is attempted and no third-party executable is
used. Production confinement and external execution remain closed.

On x86_64/aarch64 Linux, a parent creates one owned unique 0700 temporary
root in /tmp, with separate 0700 allowed and outside subdirectories and
synthetic regular single-link files. It starts its own exact compiled
libtest binary with one exact test name, a scrubbed environment limited to
mode/root/identity, and owned pipes only. The child validates canonical
temporary paths, uid, mode, no symlinks, parent directory dev/inode and
single-link files. It observes Landlock ABI >=8; otherwise an explicit
unavailable receipt or SIGSYS denies proof. Before reading fixture content
it closes all descriptors >=3 via close_range, confirms stdio are pipes,
opens the exact allowed directory O_PATH/no-follow, allocates ABI6
Landlock ruleset, and gives read/write/truncate existing-file rights only
under that directory. No execute/create/delete/refer/device rights are
granted. It sets no-new-privileges, applies the ruleset with mandatory ABI8 LANDLOCK_RESTRICT_SELF_TSYNC
(return must be exactly zero), closes directory
and ruleset handles, and checks fd3 is gone.

A fixed architecture-checked classic BPF seccomp filter is installed with
mandatory SECCOMP_FILTER_FLAG_TSYNC (return must be exactly zero, a positive
unsynchronized sibling TID is failure). Although libtest may spawn a sibling
thread, both policy operations synchronize within the exact disposable child.
No thread-only downgrade. This fixture is a fresh trusted process with
identical inherited security domain; no untrusted sibling or policy override
is permitted. The tiny filter then allows only
openat/read/write/close/exit/exit_group. Everything else returns EPERM;
foreign architecture kills. The child uses fixed byte buffers, raw syscalls
and _exit (no runtime or allocator after the filter). It checks allowed
input bytes and allowed output write; attempts outside synthetic sentinel
read/write and observes EACCES; attempts TCP/UDP/IPv6/Unix socket and Unix
socketpair creation and sees EPERM. No socket is connected. Nonexistent
fixture exec and no-op unshare must be EPERM; no external process can be
executed. The parent independently checks input/output/sentinel bytes,
and then repeats in a fresh child held on its owned stdin pipe after the
same actual checks. It checks every thread of that exact held subprocess
has no-new-privileges, seccomp filter mode and no child process in procfs.
It keeps that exact child alive until receipt, kills
and reaps it, verifies exact SIGKILL, and independently checks the three
files again. No clone/fork syscall is allowed under the tiny filter.

The positive receipt is explicitly scoped:

    GE_CONFINEMENT_FIXTURE_APPLIED ... enforcement=synthetic-only; all_threads_nnp_seccomp_no_children=true; exact_child_killed_reaped=true; production_sandbox=false

A missing ABI, denied syscall, ruleset or filter setup, or SIGSYS returns
an explicit unavailable marker and no synthetic proof. A wrong allowed
operation, unexpected access, wrong receipt, timeout, or missing kill/reap
fails the test. A hosted acceptance gate must require the exact positive
receipt, not a generic libtest success/blocked marker.

## Local verification and limits

The previous actual hosted #147 Linux probe observed ABI8 and accepted
an empty candidate ruleset without enforcement. The available local
executor still reports Landlock ENOSYS; full Rust child was not run and
no Landlock confinement is claimed locally. Rust toolchain is unavailable.
Independent small trusted C test applied the same exact BPF allowlist
to itself and observed TCP/UDP socket and no-op unshare EPERM while
stdout/exit worked; no file read/write or network connection was attempted.
A second exact trusted C process with two threads independently installed
the same filter via SECCOMP_FILTER_FLAG_TSYNC and observed TCP/UDP/no-op
unshare EPERM in both threads. Local actual Landlock TSYNC remains unavailable.
Local UAPI header confirmed packed path rule size 12 and classic BPF data
layout. A separate pure evaluator checked 2048 syscall numbers across
both architecture constants plus wrong-architecture/x32 negatives.
This is not Rust compile, hosted proof, or production policy acceptance.

This fixture permits only tiny fixed file operations, not the syscall
needs of any real Wasmtime or external Harness runtime. Metadata through
O_PATH, dynamic loader, interpreter, JIT, descendant process support,
real immutable app/provider identity, policy-specific cancellation,
resource ceilings, native OS signing, input/output framing and worker
publication generation remain separate gates. A successful synthetic
proof is not a generic filesystem or network sandbox proof, cannot be
reused as a production launch grant, and does not imply Windows/macOS
support. No dependencies added.

References:
- [Linux Landlock ABI](https://docs.kernel.org/6.18/userspace-api/landlock.html)
- [Landlock thread synchronization](https://www.man7.org/linux/man-pages/man2/landlock_restrict_self.2.html)
- [Linux seccomp filter](https://docs.kernel.org/userspace-api/seccomp_filter.html)
- [Linux seccomp(2)](https://man7.org/linux/man-pages/man2/seccomp.2.html)
