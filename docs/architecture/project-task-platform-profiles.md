# Native project task platform/profile extension

This successor extends the prior native Run/Stop candidate, without changing
the user-facing launch payload or one-use plan. Windows stays unavailable.
The native capability query is now `project_tools_run_capability(leaseId)`:
platformAvailable, available, toolchainLabel and manager from the exact session
registration and native Built-in epoch, never from a claimed renderer manager.
Existing boolean API remains. A UI must match the current exact local task's
manager to the returned manager and require available, and treat an empty trust
as not runnable. Fresh verification at actual Run remains mandatory.

## POSIX owner

Linux and macOS source use the same retained child and process-group algorithm,
but Darwin uses the `siginfo_t.si_pid` field rather than Linux's accessor and
initializes siginfo before every waitid call. Apple's XNU source explicitly
implements P_PID exact-child matching, WNOWAIT leaving terminated children
unreaped and WNOHANG with unchanged siginfo on no state. The exact repository
locked Rust libc 0.2.191 has the Darwin ABI, constants and field. See
[Apple XNU kern_exit.c](https://raw.githubusercontent.com/apple-oss-distributions/xnu/main/bsd/kern/kern_exit.c)
and [Rust libc 0.2.191 Apple definitions](https://raw.githubusercontent.com/rust-lang/libc/0.2.191/src/unix/bsd/apple/mod.rs).
Only Linux uses PR_SET_PDEATHSIG; macOS has no such guarantee in this candidate.
An owned unreaped child is required before signaling its group; unexpected or
missing ownership denies the signal. Normal exit/Stop cleans the group before
reap. Deliberately escaped descendants, uninterruptible system calls and hard
parent death on macOS are not OS confinement or guaranteed cleanup. Native
Darwin compilation/real tests are still needed; source/API semantics verified,
not native application proof. Same 5-minute lease/runtime ceiling remains.

## Manager profiles

The exact preselected genuine distribution metadata and known JS entry are
unchanged: npm 10/11, pnpm 10, Yarn 1 and Yarn 4 @yarnpkg/cli-dist. Source
candidates for pnpm/Yarn are added, not runtime-verified. Direct absolute
Node argv only. Yarn classic receives its fixed no-default-rc and offline
options. Both Yarn families ignore yarnPath; Yarn 4 disables manager network
and telemetry. No environment files are injected from the selected project.
No nontrivial Yarn rc is permitted; actual PnP loader/dependency execution is
part of the explicit task (not code editing), and a particular installed PnP
project can fail if its state/dependencies do not exist. See
[Yarn classic CLI v1.22.22](https://raw.githubusercontent.com/yarnpkg/yarn/v1.22.22/src/cli/index.js),
[Yarn 4.5.0 configuration](https://raw.githubusercontent.com/yarnpkg/berry/%40yarnpkg/cli/4.5.0/packages/yarnpkg-core/sources/Configuration.ts)
and [Yarn 4.5.0 run](https://raw.githubusercontent.com/yarnpkg/berry/%40yarnpkg/cli/4.5.0/packages/plugin-essentials/sources/commands/run.ts).

pnpm 10 package-manager auto-switch and dependency verification/auto-install
are disabled, exact manager-version requirement enabled, manager offline flag
set; both npm_config and pnpm_config guard namespaces where relevant. Native
strict workspace YAML supports only package path patterns, rejects runtime
download and other config, manifest executionEnv/devEngines/pnpm/configDependencies
and engines.runtime are unavailable in initial execution profiles. No pnpmfile
hooks, arbitrary npm/Yarn rc or .env.yarn. Conservatively refuse checkout nested
inside external package/workspace/rc ancestor (metadata presence only; no reading
unrelated contents) before prepare/consume and recheck final cwd. See
[pnpm 10 settings](https://pnpm.io/10.x/settings),
[pnpm v10.26.0 CLI](https://raw.githubusercontent.com/pnpm/pnpm/v10.26.0/pnpm/src/main.ts)
and [pnpm v10.26.0 configuration](https://raw.githubusercontent.com/pnpm/pnpm/v10.26.0/config/config/src/index.ts).
The host does not install, auto-run, probe versions, use shims/Corepack or
fallback to PATH. Explicit user script is ordinary user code and can itself
read/write/run/download; these guards are manager launch controls, not an OS
sandbox. An installed manager distribution or configuration outside these
bounded profiles is unavailable.

## Actual local test and caveats

An isolated synthetic npm 11.21.3 run via the locally installed absolute Node
and npm-cli.js found a real issue in the previous environment: pointing both
npm user and global config to /dev/null is rejected by npm as duplicate config
loading. This successor creates two distinct private empty config files; the
same direct argv/minimal environment passed and printed GE_ACTIVE_TASK_OK.
No install, no network request, no live user repo/script. A separate synthetic
Linux C primitive probe passed nohang/retained waitable leader/isolated sibling
(no Rust application execution). JS/TS tests include opt-in installed npm
fixture using explicit local known executable paths, not automatic discovery.
The only installed pnpm here is 11.25.0 (not supported v10), Yarn is absent, and
macOS/Windows native execution is unavailable; no false runtime proof. Hosted
CI must exercise actual installed v10 pnpm, classic and modern Yarn/PnP,
positive/mismatch/redirect/stop cases and both macOS architectures before
product release. Windows needs a separate suspended exact process + Job Object
and inherited-handle-list adapter; existing repository's native local-user
Pi child implementation provides a relevant starting point, but its authority
and transport must not be reused as a generic task process.
