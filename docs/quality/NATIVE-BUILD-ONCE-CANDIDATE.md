# Linux native E2E build-once candidate (plan only)

Reviewed source: eighth #351 head `98f7ad6631e0597021174794486fbadbe1ea31a3`.
Do not activate an altered gate while the exact serial/renderer shadow parity
is unproved or any currently required native run is failing. This is a
test-infrastructure proposal, not native evidence and not a release build.

## Observed cost and critical path

Current `e2e-regression.yml` runs native-linux-expanded in three waves
(max-parallel 4; 10 scenarios: preferences, profile-restart, clone, diff,
agent, diagnostics, global-worktrees, stash-refusal, cross-repo-create,
sync-failure). Every job installs native-driver dependencies, runs its
guards, executes `scripts/e2e-native-linux.sh`, and repeats an identical
instrumented-purpose Tauri build (Linux has no source instrumentation overlay;
only test Tauri configuration). Core Linux and Forge GUI are separate gates.
The latter has extra setup; do not migrate either in this initial pilot.

Prior actual seventh run 52051244859 timestamps (UTC) from raw job logs:
| scenario (job) | script start | binary built | artifact upload start |
|---|---|---|---|
| preferences (160942563129) | 03:37:33 | 03:46:26 | 03:46:48 |
| profile-restart (160942563044) | 03:36:51 | 03:45:39 | 03:46:04 |
| clone (160942563194) | 03:38:53 | 03:50:24 | 03:50:51 |
| diff (160942563035) | 03:37:07 | 03:46:07 | 03:46:50 |
| global-worktrees (160942562919) | 03:48:44 | 04:00:11 | 04:01:03 |

These are repeated build timings, ~8m48s–11m31s per sampled scenario;
the tested GUI usually follows for tens of seconds, not minutes of
compilation. Some jobs FAILED and this is timing only, not evidence.
Even if build-once eliminated nine of ten repeated builds, new consumers
still require exact source checkout, Linux runtime/driver installation,
guard tests, verified artifact download and isolated GUI run. The total
wall-time improvement depends on allocation and wave overhead, not 9×
the compile duration. Measure actual first build start → final consumer
completion on the same exact revision. A two-wave reduction to roughly
one build plus a few minutes of parallel consumers is a hypothesis only;
the full workflow is still bounded by Mac/native/package/other gates.

## Shadow then promotion, not fallback

1. Keep existing required Linux matrix untouched. Separate exact same-repo
   #351 shadow pilot only, with one new named build job and ten shadow
   consumer matrix jobs, fail-fast false, max-parallel 4 (measure queue
   contention). Explicitly bind to same run attempt and exact source.
   Aggregate/auditor requires all ten passes, all original named details
   and raw artifacts, including the same-source canonical ten. Missing,
   failing, skipped, cancelled, mismatched, stale or extra jobs/artifacts
   fail. Compare semantic checks and details excluding per-fixture random
   IDs/paths/times only by explicit documented normalization; no hidden
   test output or metrics suppression. The pilot is not admissible E2E
   evidence and must not dispatch at daily/weekly/master indefinitely.
2. Only after passed hosted comparison plus independent audit on the exact
   tested revision, propose controlled transition. Preserve canonical
   `native-linux-expanded (<scenario>)` check and canonical artifact names,
   `baseline-readiness.needs.native-linux-expanded.result`, fail-fast false,
   same profile/schedule/PR/fork and completion rules. The build job is an
   additional mandatory dependency; if failed/skipped, the gate is not
   successful. No automatic fall-back to old/pre-existing binary or
   serial test following a failure. Explicit rollback returns the previous
   full independent-build jobs, with a new run/attempt.

## Exact build & manifest

Factor only immutable build stage out of the existing shell script; leave
fresh `mktemp` native fixture and execution path unchanged. Build job is
Ubuntu 24.04 x64, toolchain and lock-pinned install matching consumers.
Assert checkout HEAD/source tree against exact workflow run SHA, including
synthetic PR merge parent/head association and landed identity rules.
Record `sourceIdentity()` actual baseline relation, but require actual
product-equivalent identity only for baseline admission (ordinary feature
CI can test changed product source). Fail if tracked source differs
before/after build; record declared exact test config bytes and SHA256:

    {"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e","bundle":{"active":false},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}

Use existing `VITE_GITDESKTOP_FORK_STABLE=1 pnpm tauri build --no-bundle --config ...`.
No product edits, new capabilities, fixture state, signing keys, release
credentials, production endpoints or packaged-release artifact. The build
does not read GE_NATIVE_SCENARIO in product source/config. Preserve any
existing necessary synthetic analytics-disable environment. The build
manifest includes fixed schema, repository/workflow, exact run/attempt,
builder job ID/name, source SHA/tree, product identity and build config
digest, lockfile and build-entry digests, rustc/cargo/pnpm/node versions,
runner image/OS/arch, native ABI library package inventory and exact binary
SHA256, size, executable mode, and driver version/sha if distributing the
already existing locked tauri-driver 2.1.0 from the same builder.
The builder must use a fresh source/build output; do not upload a stale
target binary or cross-run application artifact. Dependency cache may be
used only under existing trusted build rules; never an input substitute.

Archive a minimal strict allowlist (regular files only: binary, fixed test
config, manifest, source identity and build log; driver optional).
No profile, checkout, runtime/dbus data, fixture repos, credential material
or random temporary root. Name `e2e-native-linux-build-shadow-<run>-attempt-<attempt>`;
upload only on actual build success using pinned current artifact action.
Record actual binary hash after build and before upload.

## Each consumer independently authenticates before launching

Do not trust actions/download-artifact or ZIP contents alone. With scoped
read-only API permissions outside the test network namespace, independently
fetch repository/workflow/run/attempt, actual builder job success and exact
source relation plus unique expected artifact list/detail ID/name/size/digest.
Require matching run and same attempt; reject duplicate names, expired
artifact or missing digest. Download raw ZIP, hash against API SHA256 and
strictly unpack bounded exact allowlist (no symlink/traversal/duplicate,
compression bomb, path shadow, executable extraction until verified).
Verify manifest and raw binary and config hashes, expected fixed config
bytes, source/tree/locks/toolchain/runner ABI identity. Require executable
ELF x86-64 after authentication; record actual linked / installed native
libraries, verify compatibility explicitly. Ignore no mismatch. API token
never reaches the GUI or report; don't print signed URLs/headers. Repeat
from a fresh read-only immutable build artifact for each consumer.
Fork permissions unavailable: fail closed or explicitly schedule original
serial before starting the run; do not quietly skip native proof.

Then create the same unique disposable profile/home/repo/launch wrapper,
copy verified binary under that consumer's own GE_NATIVE_DIR, rehash it
before launch, retain actual process identity (PID, /proc/PID/exe path and
hash, exact owner/profile, compare before/after where feasible).
Never share process state, Xvfb/DBus, Git checkout/index/config/credentials,
or profile bytes (profile-restart remains a deliberate within-scenario
restart). Retain exact OS runtime and driver setup, every existing
fixture guard, synthetic Git init, explicit loopback-only mount/network
namespace wrapper, scrubbed auth, real GTK picker and WebKit, actual
scenario actions and existing cleanup. `GE_NATIVE_SCENARIO` must remain an
enumerated exact input. Tests write the original canonical report/log
/screenshot artifacts and new independent provenance metadata containing
raw ZIP SHA, build artifact ID/run/job/attempt, binary SHA before/after
and actual runtime process evidence. A manifest alone proves nothing;
successful original GUI/assertions and cleanup are required.

The final independent audit downloads raw canonical per-scenario
archives plus the unique builder raw ZIP through the API, validates raw
SHA/IDs/run/source, compares each declared and observed binary digest and
actual process evidence, config/ABI/fixture isolation, and checks every
original named result. No mixing attempts/sources, no trusting aggregator
inventories; no weakening package signatures or physical evidence.
Keep 14-day raw provenance. Require end-to-end negative validator tests
for earlier run/retry, wrong SHA/tree/config/lock/arch, missing or duplicate
artifact/job/scenario, wrong binary bytes/manifest, altered ZIP, wrong
runtime paths/PID/digest, missing original proof, nonzero cleanup or
namespace failure. Require actual hosted success before claiming savings.

## macOS separately

Current single native-macos job runs macos-26-intel because two ARM64
allocations were cancelled. Seventh raw job 160942562887 built from
03:35:42 to 03:57:50 (~22m08s); artifact upload then failed DNS
(ENOTFOUND 04:00:06 after 46 files prepared). Other prior runs may be
longer. This isn't a 50-minute measured run or successful native receipt.
No 10-job duplicate-build opportunity in current Mac; sharing a binary
across new jobs is not a critical-path optimization. The Mac test-only
embedded WebDriver overlay is guarded by `e2e-prepare-embedded.py`;
its source tree and exact instrumentation must remain verified before/
after build. Mac config currently bakes an absolute fixture
appDirectoriesOverride path; runtime WKWebView store ID is random.
Do not move/cross-reuse this binary as if it were path-independent.
Signed packaged Mac release/physical ARM64 proof are entirely separate.

First measure dependency installation/fetch vs Rust compile/link from
actual jobs, plus runner allocation and temporary artifact service errors.
Only optimize the measured bottleneck: consider one separately measured
same-architecture faster Intel hosted runner if available/approved or
safe dependency-only cache with pinned lock/toolchain/target/overlay
digests, excluding the actual app output and stale generated assets,
always forcing a fresh actual app compile/link and verifying source,
overlay and binary. Current cache explicitly does not retain targets/bins;
do not silently loosen it. A stable target-dir dependency cache is a
candidate requiring proof of Cargo fingerprints/clean app package and
guarded overlay correctness across source changes. Do not swap Intel
for ARM proof, use Web browser in place of WKWebView, skip generated
app rebuild, or reuse signed package as embedded-driver fixture.
If Linux acceleration leaves Mac as max instead of sum critical path,
optimize only proven Mac bottlenecks without changing acceptance.

This proposal intentionally makes no workflow, production, registry, or
admission-data edits. Actual measured same-source shadow/serial parity,
approved transition and complete new hosted evidence remain required.
