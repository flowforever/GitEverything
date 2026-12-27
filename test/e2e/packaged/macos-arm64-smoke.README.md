# Optional ARM64 published-package smoke proposal

This directory contains a **non-triggering job sample** for GitHub's ARM64
`macos-15` standard hosted runner. It does not alter the existing native,
Intel packaged upgrade/rollback, baseline readiness, or physical matrix. Do
not add this optional job to canonical readiness dependencies or replace any
required job with it. Keep failure/cancellation visible.

The only product executable launched is the copied, unchanged universal DMG
from fork-v0.15.111:
- release commit `12e765ef63790bd41900bcd0164e088ae2a8b520`
- asset `GitDesktop-Flowforever-macos-universal.dmg`
- 54,890,104 bytes
- SHA256 `5051a476ff35929b09aca12c2ddecd91b7780d84319fb026abc2ded2fdef0d83`

The existing exact download and offline cryptographic verification uses the
published 0.15.110/0.15.111 pair so no new trust path or package rebuild is
required. The current DMG bytes, BUILD identity, trusted updater signature,
and both Darwin manifest slots are independently re-read by the smoke proof.
Only 0.15.111 is mounted and launched. The copied bundle is locally verified
with strict codesign; lipo establishes the universal file's slices, **not the
executing architecture**.

The tiny Swift observer is built on the runner (not the app). It launches the
exact copied executable, then requires actual AppKit
`NSRunningApplication.executableArchitecture == CPU_TYPE_ARM64` with the
same direct-child PID, exact executable/bundle path, launch date and visible
owned CoreGraphics main window. It requires the same window/process after a
bounded sustain period, captures that window by ID, and requests ordinary
AppKit termination. A signal, nonzero exit, forced cleanup, lingering app or
window is a failure. No TCC, Gatekeeper, signing, quarantine, or runner
permissions are modified. The data profile is synthetic and must not
preexist. No personal account or live remote Git operation is used; this is
not a macOS network-isolation guarantee.

## Evidence boundaries

- `macos-arm64-smoke-evidence.json` uses **optional-packaged-arm64-smoke**,
  not the canonical admission layer. It explicitly marks no admission,
  no physical machine, no updater installation, no Gatekeeper/notarization,
  and no full native regression verdict.
- Preserve separate artifact with source SHA/tree, run ID/attempt, download
  and signature report, copy digest, raw process/window/normal-exit evidence,
  screenshot, and logs. Require actual job success and matching artifact
  provenance before describing the smoke as passing.
- Official GitHub reference:
  https://docs.github.com/en/actions/reference/runners/github-hosted-runners
- Apple architecture property explicitly reports the executing architecture:
  https://developer.apple.com/documentation/appkit/nsrunningapplication/executablearchitecture

Local Linux validation covers only Bash/YAML/Python proof-guard tests, not
Swift AppKit compilation, hosted ARM capacity, actual app launch, screenshot,
or normal exit. ARM hosted prestart cancellations remain possible; no
runtime or scheduling estimate should be presented until a hosted trial.
