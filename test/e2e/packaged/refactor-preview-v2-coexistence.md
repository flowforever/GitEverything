# Independent preview V2 delivery check template (not ready; no build)
The dedicated manual daily workflow on test/e2e-refactor-preview-v2-coexistence
consumes already built exact unsigned V2 installers and the independently
signature-verified stable 0.15.111. Never merge this branch into master/#351.
No old preview installer, prior case result, success receipt or build is reused.

**Wait for final corrected product source and actual producer:** both
refactor-preview-v2-expectation.json and refactor-coexistence-pins.json are
intentionally unset. Review final corrected source/tree/direct parent/tree,
actual GitHub compare exact direct and cumulative changed paths, both actual native rosters and exact reviewed scope metadata.
Commit the exact source expectation (schemaVersion 1, status reviewed-exact-v2-source,
source/tree/parentSource/parentTree/baseSource/baseTree, sorted changedPaths and
cumulativeChangedPaths, nativeTestRoster and productScope with complete actual producer fields). The cancelled/replaced old bf1 source is
explicitly refused. After actual successful current same-run quality guard
and both retained native extension guard jobs (36 Linux / 33 Windows exact names,
no skipped/ignored) and each installer job, independently obtain artifact ID/name/ZIP size and
SHA256, exact raw ZIP inventory and member manifest/installer SHA256/size.
Commit schemaVersion 2 status pinned-exact-v2-platforms, exact producer
source/tree/run/attempt/runNumber/version and each ready platform row with
jobId/artifactId/archiveSha256/archiveBytes/installerName/installerSha256/
installerBytes/manifestSha256, extensionProbe false by default. GuardReceipts
requires frontendJobId and native rows for both platforms, with jobId, artifactId,
archiveSha256/archiveBytes and raw native logSha256/logBytes independently verified. Version is
derived from actual workflow runNumber/attempt (not a selected arbitrary value).
Only actual ready Linux and/or Windows matrix rows can execute; Mac is absent.

Each consumer authenticates the exact GitHub repository/workflow/ref/run/
attempt/source/tree, successful same-run SDK/Extensions/Harness guard, both native quality jobs
and exact raw native guard roster/log receipts, and producer job; exact raw ZIP
upload receipt and digest verifies the current
V2 scope and actual worker absence inspection, and independently verifies
the unchanged stable updater signatures. The actual producer package is
unsigned; this consumer is evidence, not signature trust. Each old proven
coexistence path remains: fresh isolated synthetic repo/profile, actual owned
stable/preview windows, distinct processes and installation identities, stable
settings and extension registry hashes/registrations unchanged while preview
runs, actual preview theme mutation/restart, preview removal, stable survival.
Windows uses exact authenticated manifest version for independent NSIS
registry identity (no hardcoded old version). Linux is offline AppImage
extraction/removal, not physical/FUSE. No old successful package claim transfers.

Optional independent Linux local extension journey (extensionProbe:true only
when Linux pinned): one extra fresh isolated matrix job, not a prerequisite
for or substitute for the base coexistence lane. Real read-only AT-SPI exact
controls and real X11 input, exact owned native GTK chooser, inert fixture
manifest from the approved examples with pinned bytes; actual developer mode,
install disabled, enable, and after actual restart verify visible Disable action
and exact persisted local package snapshot digest, version, permissions-free
manifest, no remote origin and stable registry absent. No source acquisition
network, inference, provider invocation or executable worker. If AT-SPI
switch/dialog ownership/visual exactness is unavailable, fail and preserve
raw evidence, never use DOM/IPC or synthetic registry mutation. This optional
lane has not run; do not call it proof. Windows local plugin UI remains untested
until an independently verified owned UIA picker/switch route exists.

Current source template builds nothing and downloads nothing. Unit tests use
in-memory fake metadata exclusively to reject false proof. Both exact
expectation and artifact pins must be populated with actual authenticated
evidence before any hosted run; do not rerun old packages blindly.
