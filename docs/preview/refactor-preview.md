# GitEverything Refactor Preview (independent experimental installation)

Only `experiment/plugin-refactor-preview` may use the refactor packaging lane of
`push-preview` (manual dispatch). This is not a stable release, and never updates
or replaces the stable version. Automatic updater, browser native-host/Finder/
Explorer registration, managed MCP/PATH/agent-hook installation and removal are
disabled. Install/replace the preview manually. Preview packaging is unsigned on
Windows/Linux; macOS uses ad-hoc signing and is not notarized. Do not disable
system-wide security protections to run it.

Download **GitEverything-Refactor-Preview-<version>-<platform>** from the exact
successful Actions run's Artifacts area. Extract GitHub's artifact ZIP, compare
the installer's SHA-256 and size with `gitdesktop-preview-build.json`, and check
`channel`, `commit` and `identifier` before proceeding. Ignore artifacts prefixed
`UNVERIFIED-` (quarantined failed inspection evidence). There is no Release asset.

- macOS (universal Intel/ARM): open the DMG, drag **GitEverything Refactor
  Preview.app** into Applications, never replace GitEverything.app. Only open
  the exact downloaded app after reviewing the warning; do not globally disable
  Gatekeeper. Remove only the preview app to uninstall.
- Windows x64: run the Refactor Preview NSIS installer in its separate current-
  user location. Confirm distinct product/executable (`giteverything-refactor-
  preview.exe`), not the stable app. If SmartScreen/administrator policy prevents
  installing unsigned test software, stop rather than changing system policy.
  Uninstall the distinct Preview entry only.
- Linux x64: mark the distinct AppImage executable and launch it as your user;
  remove only that AppImage to uninstall. Do not replace the stable AppImage.

Separate Tauri/native profile namespace: `io.github.flowforever.giteverything.refactor-preview`.
Tauri app data/config/cache/logs and Rust app-owned storage/credential namespace
use this ID, not the stable `io.github.flowforever.gitdesktop` or upstream ID.
Inherited shared headless profile overrides are refused/ignored. Stable updater
private keys, endpoint, signed assets and release publication are not involved.

This is **not a sandbox for your repositories or external accounts**. Git, gh,
glab and explicit agent tools act on real files and available CLI accounts. Use
a separate clone, disposable test repositories/accounts and explicit test data.
Do not point experimental plugins at valuable production repositories. Preview
will start with an independent profile (do not copy the stable profile wholesale).

## Example plugins

Download the separate Example Plugins artifact, extract both outer GitHub ZIP
and the example ZIP. In Refactor Preview Settings → Extensions, enable Developer mode,
choose Install from folder, and choose `review-skill-pack` or
`repo-dashboard` (each contains only `manifest.json`). This is declarative data,
not executable code. The examples have no permissions or automatic activation. Inspect the exact
manifest and digest, select Install disabled, then explicitly Enable. The
Extensions detail shows the static dashboard content or full review prompt; this
does not run a review or add a live dashboard tab. Disabling Developer mode
disables local extensions. Uninstall removes only the stored snapshot, not the
original folder. GitHub/npm acquisition, executable WASM/JS/native adapters,
permission grants, external Harness processes, live contributions and migration
of built-in features are not delivered in this first preview.
A sample-only manual dispatch on this exact branch skips all app builds.

## Required side-by-side acceptance before promoting test downloads

Hosted package inspection checks exact executable, product and manifest identity;
macOS additionally checks actual DMG Info.plist and universal slices. This is
not actual install coexistence proof. On a disposable desktop with pinned stable
0.15.111, record stable package/process path and hashes, installed app bundle or
registry identity, profile sentinel hashes, existing browser/agent/MCP/PATH and
shell registration snapshots; install and launch preview alongside stable.
Require two owned visible windows, independent process IDs/path, preview-only
settings change surviving restart, unchanged stable sentinels and registrations,
no updater requests, and no stable process termination. Explicitly verify
preview uninstall leaves stable binary, profile and registrations intact. Repeat
on macOS, Windows and Linux; preserve exact evidence and report platform gaps.
