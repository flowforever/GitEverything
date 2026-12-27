# Exact stable + Refactor Preview coexistence (non-admission)

This branch-local workflow uses the default-registered `e2e-regression.yml`
manual input `profile=daily` **only** on `test/e2e-refactor-preview-coexistence`.
It never packages/builds the app or publishes releases. The existing signed
stable 0.15.111 package is independently authenticated against trusted prior
producer raw bytes + updater signatures. The preview is unsigned (Mac ad-hoc),
not promoted to the stable release channel.

Before dispatch, populate `refactor-coexistence-pins.json` from actual successful
preview run 52121200063 / source 9897fa824f0afb02d04f68c771cbe2fdaab40495 / tree
990ffc29eb2594bcbea3e626192eef27d605132e. Do not use another source or attempt.
Set `status` to `pinned-exact-ready-platforms`, set `preview.runNumber` and
`preview.version` from the actual build metadata; each actual ready platform (linux/windows/macos)
must have `jobId`, `artifactId`, `archiveSha256`, `archiveBytes`, `installerName`,
`installerSha256`, `installerBytes`, `manifestSha256`. Use exact actual GitHub
Actions API metadata and raw independently verified ZIP bytes, not a guessed
name or an unverified manifest. The consumer re-verifies all job/artifact/detail
and upload-log provenance, guard success, exact raw ZIP digest and manifest
before executing. A platform whose package is not available is omitted from the exact ready matrix and explicitly reported as not ready/not tested. An empty matrix, missing/expired requested artifact, failed/foreign job or
conflicting manifest fails closed; no automatic rebuild or latest fallback.

Runtime lanes start stable and preview in the same hosted desktop, under the
same profile parent with different real app IDs. Fresh synthetic profile data
contains distinct repo and sentinel, not real user data. Preview actually
changes its Appearance theme via external native UI controls, verifies unchanged
stable settings bytes and a distinct durable preview value, restarts preview,
then removes/uninstalls it while stable remains running. Linux uses an offline
Docker/Xvfb desktop and real extracted AppRun; Mac uses DMG read-only mount/actual
copied .app and native AX, Windows uses actual NSIS installers/uninstaller and
UIA. Stable executable hash, native window/process identity, known shared
registration file/registry snapshots and synthetic profile hashes are retained.
Mac/Windows proxies and empty CLI auth dirs isolate test accounts but do not
constitute total OS network isolation. No TCC/security grants are changed.
Missing actual AX capability or a changed profile is a visible red failure, not
an inferred pass. A Mac copied-app removal and Linux AppImage extraction removal
are not system uninstall, and no hosted check proves physical devices, notarization,
actual user data migration, all possible plugin behavior or stable admission.
