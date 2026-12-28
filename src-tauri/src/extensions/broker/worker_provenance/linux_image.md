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
