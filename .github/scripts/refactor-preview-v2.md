# Declarative plugin preview v2 (candidate; not a release)
This exact preview-only correction is a direct child of bf1ed480 and
retains the cumulative reviewed source scope against fe76c77. Verified #117
source 98571fd is restored byte-for-byte for registry, broker module, native
run and Git identity. The exact #119 corrected GitRead tests are retained.
The inactive passive-session/held-registry-stamp and worker-provenance modules
and their design notes are absent from the preview source, not just skipped
tests. Neither was wired to any active UI, IPC, Harness or worker. The two
#119 Windows held-handle failures remain open in the separate full runtime
branch; no such implementation or security claim is included in v2. The
manifest excludes changed AI agent/provider transport, external Harness
adapters, executable worker crate, launch wiring and compile-only workflows.
Existing built-in provider execution remains unchanged; remaining internal
broker/readiness modules are included only as registry dependencies, without
IPC or execution authority. The only added
source IPC is explicit main-window, Developer Mode, consent-gated public
declarative acquisition from GitHub/npm, with expiring single-use preview
receipts, immutable source lock and install-disabled default. A local folder
remains supported. The built-in Review adapter retains existing prompts/opt-in;
extension Review templates are editable text routed to the original provider
only by an explicit user action. Repo dashboards are declarative, not executable.

**Not yet authorized to package**: inspect the exact scoped candidate and run
new scoped checks. Manual branch-only workflow_dispatch on
experiment/plugin-refactor-preview builds only Linux AppImage and Windows NSIS,
after the exact scope, SDK, renderer and TypeScript checks and **both** fresh
parallel native guard jobs pass every retained named test (36 Linux / 33
Windows, zero failures/ignored). #119 logs establish the roster only, not
results for this new source. All still-compiled extension tests run with the
unfiltered extensions:: selector and current exact source; no native test
skip filter or continue-on-error. The old excluded lifecycle/provenance
tests require their own fix and proof before full runtime promotion.
No Mac rebuild; do not re-run old jobs or publish stable. Existing sample-only
input still produces only data examples. Stable generic workflow behavior is
unchanged. Artifact inspector verifies the independent app name, identifier,
binary, no stable executable, no worker, updater disabled; artifacts are
unsigned. Each newly built artifact contains original source/installer hash and
additional scope metadata, not an executed coexistence result.

**Before delivering/installing v2**: authenticate exact GitHub producer ref,
source/tree, upload digest/size and the two raw ZIP members; independently
verify the installer SHA and exact manifest against producer execution.
Inspect/extract actual package and run separate stable+preview coexistence
checks (distinct app processes/profile/config/cache/log, persisted preview
preferences, stable bytes unchanged through restart/removal, no global hook
or registry writes, no worker). Old 3.28/3.32 proof does not transfer. Use only
disposable checkout/account in preview, do not connect a real account or
execute arbitrary third-party code. This candidate is not OS process
confinement or a package authenticity/signing solution.
