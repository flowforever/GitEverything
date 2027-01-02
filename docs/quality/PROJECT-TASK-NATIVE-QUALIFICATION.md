# Installed project tool native qualification (non-admitting)

The opt-in source-native tests execute the actual installed proof, immutable
manifest plan and native process ownership implementation. They are **not**
a signed installer, actual Renderer/UI, or historical E2E matrix admission.
No production grant, IPC, environment switch, or alternate task runner is
added. The tests are compiled only under `cfg(all(test, target_os="linux"))`,
and ignored by default. The existing native picker, account, project scope,
dialog consent and runtime registry remain authoritative in the product.

## What is exercised

One isolated synthetic project per profile, no real repo, external program
dependencies, credentials, installs, wrapper scripts or external networking.
The test creates exact disposable fixture source and uses actual previously
installed trusted toolchain bytes, not a fake shell program or mock executor.
The Node manager tests use the genuine `InstalledProof` with `Some` proof and
production `Plans::prepare` / `consume` / supervisor. A private test-only
`NativeClick` and one-use `NativeRunGrant` cover the exact observed manifest,
task, synthetic identity and epoch; they cannot be called in an installed app.
The direct profile tests use actual `collect_scoped`, `DirectTool`,
`DirectReady::prepare`, `run_direct`, and `RunHandle`. The separate actual
RunBook unit test rejects mismatched lease/scope/run IDs before Stop.
Do not interpret those internal test seams as a signed native UI grant.

| Profile | Native fixture |
| --- | --- |
| npm 10/11, pnpm 10, Yarn 1, Yarn 4 | Genuine manager runs two fixed local JS scripts with stdout/stderr witnesses; wrong one-use grant/epoch/digest, wrong manager metadata, inert project-owned tool rejection, post-consume changed manifest refusal; owned Stop with late-marker negative; new native run ID and real rerun. |
| Cargo + matching actual rustc/rustdoc | Dependency-free tiny Cargo package: test success, post-plan manifest change refusal, separate held test creating a marker and sleeping, owned Stop/no late marker, fresh exact observation for rerun. Cargo check/build are not exhaustively verified by this fixture. |
| Go actual root/bin/go | Dependency-free standard library Go module and test, no toolchain download, changed manifest, owned Stop/no late marker, rerun. Go build is not separately qualified. |
| Python actual native executable | Dependency-free unittest discovery, real stdout + terminal success, changed manifest, owned Stop/no late marker, rerun. |
| Maven 3.9.x + JDK17/21 | Dependency-free POM packaging and validate (no lifecycle plugin downloads), changed POM, actual JVM Stop while Running and rerun; if it exits too soon the Stop check fails rather than fabricating cancellation. Other lifecycle phases are not qualified without their own approved installed/plugin fixtures. |
| Gradle 8.14.x + JDK17/21 | No repositories/plugins/external dependencies. Actual successful `tasks --all` report and conservative parser must name both exact registered fixture tasks. Changed source refusal, actual rediscovery, selected task success, Stop/no late marker, rerun. Native Webview/RunBook discovery consent is separately required for signed QA. |

Each success witness requires actual terminal `Succeeded`, exit code 0, no
truncation and the expected output from the installed tool/fixture. Stop
requires a terminal `Stopped`; marker tests observe the running user task
and then require its delayed side effect not to occur. No forced sleep-based
success. Reruns obtain fresh plans and distinct native run IDs. The task
supervisor maintains the existing user-level process ownership, not a
general OS sandbox. Direct profile runs can normally access the user's
network with consent; these test instances deliberately cannot.

## Hosted Linux setup and manual execution

Use only an owner-approved, reviewed test-only branch commit containing the
qualification delta, as a separate source-native job. The existing native CI
toolchain and Tauri system dependencies must already be prepared (same locked
Cargo graph). Prepare explicit official, trusted installed tool distributions
before this job; no installer or package-manager/version/profile downloads
occur in the fixture/script. Record the provenance/version of each chosen
distribution and verify its actual bytes before running. A missing tool,
symlink/shim/hardlink/unsupported distribution rejected by the native proof,
unsupported version, absent dependency cache, or failed isolated runner
is **UNAVAILABLE/FAILED**, never inferred pass or alternate tool. Never
substitute another manager or modify a user's real installation.

The base script builds only the library test executable once with
`cargo test --locked --offline --lib --no-run --message-format=json`; it
does not package the application or use a release workflow. For a hosted
runner with an existing compiled native test cache, reuse that target
directory. Source commit and binary SHA-256 appear in the job log. Separate
profile test processes use fresh network namespaces in bounded parallel
groups (default two; configurable one to four). The runner requires Linux
`sudo -n`, `unshare`, `ip`, `setpriv` and a non-root account. A fixed
loopback-only namespace permits local Gradle IPC, no external interfaces;
the test itself refuses root or any non-loopback interface. The test
binary runs after dropping privilege and clearing the ambient environment.
Only whitelisted selected installation paths and fixed test variables enter.
No GitHub token, provider login, proxy, home, real repo or host credential
is passed to the fixture; actual supervisor constructs its own private home.

Explicit paths are actual canonical files/directories, not commands, aliases,
Corepack, npm shims or project-owned wrappers:

- `GE_QUAL_NODE`: installed native Node executable named `node`.
- `GE_QUAL_NPM_ROOT`, `GE_QUAL_NPM_VERSION`: npm package root containing
  `package.json` and `bin/npm-cli.js`, exact 10.x/11.x stable version.
- `GE_QUAL_PNPM_ROOT`, `GE_QUAL_PNPM_VERSION`: pnpm 10.x full installed
  package distribution containing declared `bin/pnpm.cjs`.
- `GE_QUAL_YARN1_ROOT`, `GE_QUAL_YARN1_VERSION`: Yarn classic 1.x full
  package with actual `bin/yarn.js`.
- `GE_QUAL_YARN4_ROOT`, `GE_QUAL_YARN4_VERSION`: official installed
  `@yarnpkg/cli-dist` 4.x package with actual declared `bin/yarn.js`.
  If this current product profile cannot execute the dependency-free
  fixture without install state, report failed/unavailable; do not synthesize
  a lock/install state or invoke an install automatically.
- `GE_QUAL_CARGO`: actual installed Cargo binary (not rustup proxy), with
  actual matching sibling `rustc` and `rustdoc`. Select toolchain directory
  installation, not a shell or proxy.
- `GE_QUAL_GO`: canonical native Go executable under its actual GOROOT
  `bin/go`, with `src` and `pkg/tool` present.
- `GE_QUAL_PYTHON`: actual native Python executable, not a wrapper.
- `GE_QUAL_JDK`: real JDK17/21 root, selected `bin/java`, `javac`, release,
  modules and JVM library are proven by native code.
- `GE_QUAL_MAVEN_ROOT`, `GE_QUAL_GRADLE_ROOT`: complete exact official
  binary distribution roots (Maven 3.9.x, Gradle 8.14.x). No wrappers,
  Gradle auto-download, external plugins, package caches or credential copies.

Set `GE_QUAL_EXPECT_COMMIT` to the reviewed exact qualification commit.
Provide only the paths for selected profiles. Example invocation after
those variables are set by approved host setup:

```sh
GE_QUAL_JOBS=2 bash scripts/project-task-native-qualification.sh npm pnpm yarn1 yarn4 cargo go python maven gradle
```

For first partial coverage, specify only actual prepared profiles (e.g.
`npm python`), report all omitted profiles as not run. Script verifies
one real executed named native test per selected profile, not a zero-test
filter exit, and requires unique success marker. It separately runs the
exact native owned-run receipt unit once. Any failed or unavailable profile
makes the script fail while allowing other independent profiles to finish.
Retain raw log including source/tool fingerprint and per-profile results;
no product release or formal E2E admission based on this job.

## Platform continuation and signed-package verification

The first source-native harness deliberately targets Linux where the
namespace fence is independently enforceable. Do not run or claim the
same tests on macOS/Windows by weakening the network fence. Next provide
a separate isolated disposable VM/runner with externally blocked outbound
network, controlled local loopback, no credentials, actual native process
supervisor and exact installed toolchains. macOS needs native process-group
proof; Windows requires its actual suspended Job Object adapter. Qualify
the same profile witness and stopped descendant, not Linux emulation.

Formal product E2E uses the already published signed App package and
reuses it; never rebuild it just for test evidence. On each platform with
a genuine fixture checkout/tool, use actual Repository file rail and
exact config file gutter to select the displayed task, verify explicit
native selection/trust/consent (deny first), genuine stdout/status, Stop
and Rerun. Verify wrong checkout/provider/scope/run receipt, stale
manifest or changed installed bits refuse; close/switch/disable revokes
appropriately. Gradle discovery must run only on explicit click, and only
a current exact discovered task is runnable. Verify code remains read-only,
no WorkspaceEdit or refactor capability. No real account or credential is
used. A signed package on a different commit or profile does not validate
this candidate. Record separately from this source-native qualification.
