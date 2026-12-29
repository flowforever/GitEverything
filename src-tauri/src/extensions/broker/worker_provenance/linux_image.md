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
receipt. No post-hoc PID API or executable launch is provided. A private
CLONE_PIDFD creator obtains the exact descriptor atomically, using fixed
clone3 fields and no namespace/elevation, generic caller flags, shared
descriptor table, or numeric fallback. Its production authority remains
uninhabited; only a fixed syscall-only synthetic child can exercise it. The
earlier direct-child helper alone may still open a pidfd for its own freshly
created unreaped test child, with no competing waiter. A future trusted
launcher must transfer exact ownership to a durable supervisor registry
before dispatch, and may not allocate/lock or run application code after
clone in the child before exec/_exit.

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

## Prepared private transport and bounded exact child exchange

The sealed-source path now checks the static shape before opening a fresh
anonymous AF_UNIX socketpair with atomic SOCK_CLOEXEC. It rechecks the exact
held signed candidate after allocation and retains both the sealed image and
the pair in one private preparation owner. No pathname, raw handle, launch
or dispatch authority is exported; the actual dynamic worker still fails the
static gate. A future authorized atomic launcher must retain this exact
prepared owner, recheck immediately before process creation, and install only
the child half in the reviewed stdin/stdout allowlist while closing its
parent copy and every ambient child descriptor. CLOEXEC only closes on
exec, not on fork: a concurrent fork can transiently inherit another
socket descriptor before its own close_range. Before dispatching actual
plugin/context bytes, a production design must establish process-wide
fork discipline or a dedicated trusted launcher with no competing
inheritor, and independently prove descriptor isolation. A pair's creation,
CLOEXEC flag or direct child close_range alone never proves exclusivity.

The native exchange uses the existing exact pidfd supervisor, nonblocking
per-call MSG_DONTWAIT and MSG_NOSIGNAL, 16 KiB maximum syscall chunks, and
SHUT_WR (worker stdin EOF) once the entire bounded request was sent. A raw
response can be taken exactly once only after all input, peer EOF (including
a one-byte oversize probe at the response bound), actual natural zero exit
and exact direct-child reap. Nonblocking one-byte peeks before each send
and before host SHUT_WR reject response data or EOF already observable at
those boundaries; the receive path rejects bytes/EOF observed while the
request half remains open. A tiny prewritten-response fixture proves this
negative even when the whole request fits one send. An AF_UNIX stream does
not attest the instant a concurrent peer wrote a byte; a write between peek
and shutdown may only be observed afterward. This is an observed-before-
half-close check, not a race-free proof of response chronology or identity.
Core must still validate the exact request/event digest and response identity
through the private authenticated wire handshake. Oversize, observed premature
data/EOF, nonzero exit, cancel, deadline and kernel errors discard buffered
bytes and close the host socket. An unresolved wait retains its owned
supervisor; socket EOF or a reaped direct child alone is not proof of
process-tree cleanup. No production issuer, executable launch,
OS-confinement proof or publication grant.

The new fixed synthetic tests exercise actual atomic CLONE_PIDFD creation,
child close_range (only exact peer fd0 remains), socketpair IO and exact
reaping (not an installed worker). The child performs fixed raw syscalls
until _exit, never launches code or accesses a filesystem. They check full
bounded input/output, prewritten response observed before first send (both
large and tiny request), oversize response, nonzero exit, timeout, cancel,
EOF without reap, reap without EOF and shutdown-peer SIGPIPE denial. The
synthetic signed structural ELF test ensures preparation
is refused before socket allocation for a header-only image and permanently
retires a held candidate after source mutation. It never executes the fixture.
Actual installed worker launch, production signer, trusted dependency closure,
process tree confinement, durable reaper ownership, reviewed typed invocation
wire identity/registry checks and publication still remain required.

## Process-lifetime exact cleanup registry (private, no launch issuer)

The new native Linux process-lifetime owner is separate from a window,
renderer or operation handle. A trusted future launch path starts the
scheduler before child creation, reserves an affine slot (bounded 64),
and transfers the existing exact owned pidfd + private Exchange into
that slot before sending any request. A reserved slot cannot disappear
while launch is in progress. Closing admission during child creation
still accepts the affine handoff and cancels it; no rejected-child drop.
Dropping an unadopted reservation is legal only if no child was created.
A trusted atomic launcher must transfer ownership immediately without
unwinding/allocating or yielding an unowned intermediate process. This
prototype cannot enforce that across a launcher that does not yet exist.

An adopted exchange begins **held, no socket IO**. While held, the native
scheduler performs only exact pidfd lifecycle observation and deadline
enforcement; a vanished/terminated child is not a successful response.
A separate single-use private arm transition enables the existing bounded
Exchange. It must be called only after actual native consent, current
target/registry/lease, installed provenance, and the real pre-input OS
containment receipt are checked. No new authority issuer, executable
path, arbitrary process/PID/fd adoption, public IPC, privilege change,
shell, Docker or sudo. No provider or user credentials are used.

The scheduler's own Arc holds the exact private owners. Ticket cancellation
or Drop clears buffered response, requests exact owned pidfd cancellation,
and leaves the owner in the registry until existing actual waitid-reap
and transport terminal checks complete. Cancellation is linearized against
the bounded scheduler IO turn; an already-started syscall cannot be
recalled. A completed but unconsumed response also occupies capacity until
taken or cancelled, preventing unbounded retained buffers. Shutdown closes
admission, cancels all existing and in-flight reserved slots, and rejects
unconsumed output even after successful direct reap. Shutdown status
distinguishes pending owners, all retained slots and stopped state.

If a kernel ownership failure or otherwise unresolved result occurs the
actual exchange stays retained, no output is delivered, admission is
retired and subsequent cleanup attempts do not guess a PID or release an
unresolved owner. The first unresolved/taken anomaly also cancels every
later exchange within that same deterministic scheduler sweep, before it
can dispatch. Ticket sequence exhaustion is a full atomic close/cancel of
all slots (including completed buffered results), not a reusable counter
or admission-only flag. The scheduler keeps its own Arc even after the Registry
handle is dropped, and attempts fail-closed recovery from an unexpected
scheduler panic. No Rust Drop, signal acceptance, pipe EOF, timeout or
direct-child reaping is a process-tree cleanup receipt. A dedicated
trusted process service must ensure actual process-lifetime ownership and
must not exit while a slot is unresolved; hard process death, OOM abort,
foreign reapers, process-tree confinement and boot/crash recovery need a
separate reviewed enforcement architecture. The current application has
no such production service/launcher wired and no production authority.

Eight new focused actual-native tests use the existing fixed syscall-only
CLONE_PIDFD synthetic child (no Worker or guest executable), checking
natural direct reap and one-shot response, dropped-ticket cancellation,
shutdown during reserved launch/late handoff, rejection of buffered result
after exact direct reap, reserved capacity, held no-dispatch timeout, deterministic first-failure same-sweep
denial of later armed dispatch, and near-exhausted ticket sequence immediate
shutdown of buffered and reserved slots.
Tests retain a duplicate exact fixture pidfd only for independent readiness
and waitid ECHILD observation **after the registry's exact reap**. No
numeric PID adoption or external process termination. Native compilation
and execution are required on the reviewed kernel; unsupported clone3,
pidfd or containment capabilities remain denied, not replaced by fallback.
#266 OCI is a separate reference proof, not Linux desktop confinement.
