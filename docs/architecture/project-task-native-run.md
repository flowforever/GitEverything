# Native Project Task Run, first platform/profile

This additive candidate enables the actual native Run route for Linux with
explicitly selected and trusted npm 10/11, from a held registered local
checkout. The owner caches the native complete observation identity and exact
manifest digests; a new scan supersedes the old source before launch. The
renderer supplies only lease, observation revision, manifest path/digest and
exact script key. It does not send command strings, executable paths, cwd,
environment, process IDs, or native approvals. Every Run is a new explicit
click, newly prepared one-use plan and fresh exact source/manager/toolchain
verification; first exact task/config trust uses native confirmation, subsequent
unchanged clicks reuse that task approval only while its registered project,
toolchain and native built-in epoch remain valid. Different script, manifest
digest, manager evidence or replacement toolchain requires renewed approval.
The native owner always revalidates source and consumes the one-use grant
before launch; no replay or cached argv authority.

## Supervisor

Linux direct absolute selected Node executable + pinned manager JS + argv
run/exact script. No shell interpolation by the host; npm itself executes the
user's selected script using its ordinary script semantics. Minimal cleared
environment, explicit Node parent + system binary path, temporary private
HOME/cache/config directory, /dev/null npm user/global configs, no inherited
NODE_OPTIONS or NODE_PATH, project redirecting config denied by plan. This
initial profile deliberately excludes pnpm/Yarn execution (still discoverable
and toolchain-trustable) until their runtime manager redirect behavior is
qualified, and all other platforms (still usable for read-only discovery).
Manager metadata/version and Node file identity are prior user trust, not
vendor signatures or actual Node version qualification. Normal task code can
execute processes, read/write files/network under the user account. The launch
is not a sandbox, and it does not make arbitrary user scripts safe. Normal
project npm lifecycle behavior remains part of the user's explicit script
invocation; GitEverything doesn't automatically launch anything on discovery,
install, upgrade or enable. No automatic tool/version probe or install.

The task has one native run UUID, a plain-text stdout/stderr capture capped at
256 KiB total, explicit truncation, phase Preparing/Running/Succeeded/Failed/
Stopped/Unavailable and exit code. The polling status endpoint requires the
same live lease + exact run ID. Stop requests only target this native handle,
no external PID. An owned process group is established at spawn; on Linux
waitid(WNOWAIT) proves exact child ownership without reaping and the still-owned
group is cleaned before reaping, even when the leader completed normally. If
child identity cannot be proved, don't send a group signal. No unrelated process
search or kill. Child directly stops on hard parent death via Linux pdeathsig;
deliberately daemonized/escaped process groups are not guaranteed to be contained
or killed (user-level ownership, not system-level sandbox). Kernel
uninterruptible child cleanup is also not guaranteed. There is no interactive
terminal/PTY in this profile; output is read-only, stdin closed. No terminal
escape execution. Ordinary process output is local and ephemeral.

Window destroy, project selection/revocation, built-in disable or current
owner/epoch change stop the exact run. Monitor validates lease locally and
checks native owner/built-in epoch every 250 ms. Existing native checkout lease
expires after 5 minutes, and the supervisor has a 5-minute hard ceiling; whichever
comes first stops the task. This is not yet a long-running dev server manager.
There is one current run; new lease retires old. Actual npm Run/Stop UI must
use the thin native-project-run-api, only when native run availability and
exact current local task match; no fake enabled Run on unsupported platforms,
pnpm/Yarn, MR historical snapshots or missing trust. No source editor added.

## Remaining verification/implementation

Linux native Rust execution and synthetic test process-group isolation are
authored, not actually compiled/run in current environment. Hosted CI should
compile, run the synthetic process fixture and actual trusted npm version/profile
fixture, verify stop/group cleanup and output, stale manifest/config/toolchain
rejections and no auto execution. macOS needs an independently verified retained
child/process-group adapter; Windows requires suspended child creation and Job
Object ownership before resume, not after-spawn assignment or .cmd/bat. Keep
unsupported profile closed. Then integrate current Repo task rail and exact
manifest code lens click with shared run/output panel; first trust action shows
explicit native selection/confirmation, Rerun builds new exact plan, both entry
points use same native broker.
