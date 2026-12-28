# Refactor Preview V4 — private promotion preparation (not a release)

This candidate is anchored to candidate #233 source (hosted result not asserted here)
`f1924b2b5791e9cf7c0064bea6fa8fa010a58808`, tree
`d6811420e199678d83cc76e1ac71d473010c33ad`. It is a new test-only
installation profile, not a stable release, update, or continuation of the
existing Preview data. The original product source remains unchanged outside
the reviewed identity/build detection and display-name delta. The new
native identity unit must actually compile/pass before packaging. A dedicated
manual-only V4 recipe is prepared, but has not been dispatched. Root review
must verify exact final source/tree and pass them as the two required V4
manual inputs before any V4 build. The previous prepared-source receipt is
historical; the final package script validates that identity plus all exact
reviewed recipe paths and current grouped test evidence.

## Install identity and rollback

| | Stable | Prior Preview (V3) | New Preview V4 |
|---|---|---|---|
| namespace | io.github.flowforever.gitdesktop | io.github.flowforever.giteverything.refactor-preview | io.github.flowforever.giteverything.refactor-preview-v4 |
| app | GitEverything | GitEverything Refactor Preview | GitEverything Refactor Preview V4 |
| executable | existing stable binary | giteverything-refactor-preview | giteverything-refactor-preview-v4 |

The V4 build sets both legacy Refactor Preview flags and new V4 flags:
`GITDESKTOP_REFACTOR_PREVIEW=1`, `VITE_GITDESKTOP_REFACTOR_PREVIEW=1`,
`GITDESKTOP_REFACTOR_PREVIEW_V4=1`, `VITE_GITDESKTOP_REFACTOR_PREVIEW_V4=1`.
Build and runtime reject conflicting identity; no stable signing keys, updater
endpoint, analytics keys, or external-registration permissions. The existing
Tauri path resolver and Rust APP_IDENTIFIER jointly isolate data/config/cache/
logs and secret service. Existing shared profile overrides are ignored, managed
browser/shell/PATH/MCP/hook registration and shared startup cleanup disabled.
Distinct identifiers are also the expected single-instance lock namespace;
actual coexistence still must prove this. No old data reads, copy-on-start,
import, migration or destructive uninstall of either older product. A new
extension schema is **not** downgrade-safe within one profile: never copy V4
plugin storage to V3 or stable. Rollback means quit V4, reopen existing V3 or
stable, and optionally remove only the V4 app. Preserve V4 profile unless
explicitly requesting deletion. V4 is not a repository or CLI-account sandbox;
use disposable local clones and synthetic accounts. No user security-setting,
Gatekeeper/TCC permission or managed system setting changes.

## What is in the promoted source

- Enabled declarative Repo/My Work dashboards, table search and sort,
  bounded progress, explicit closed built-in navigation buttons; lifecycle
  enable/disable/remove with exact immutable source identity, local directory
  and supported GitHub/npm acquisition with explicit preview/consent.
- Actual #233 source includes host-owned Repo changed/staged/unstaged counts,
  My Work current painted visible count, selected MR extension-review changed-file
  count only when exact current scope/installed identity is valid. Counts are
  rendered by Core only and never transmitted to plugin code.
- Actual declarative atomic upgrade path: explicit confirmation binds exact
  old immutable snapshot and exact new preview; update replaces only that
  snapshot, disables replacement, and requires explicit Enable. Failed or
  stale replacement must leave old persisted files/settings/enabled state intact;
  previously granted leases may be conservatively revoked and must never be
  restored automatically.
- Existing built-in host surfaces remain available; do not claim complete
  externally writable plugin UI or new capability grants.
- Dynamic ViewModel lease, typed Worktree status and executable acquisition/
  registry are trusted **fixture-only** boundaries; they do not start a
  production worker. The host-owned UI above reads existing Core screen data,
  not worker output. Do not include a
  worker binary or sidecar in the app.
- Pi Agent and OpenCode reference protocol/adapter conformance are not live
  provider transport, credentials, version certification, sessions or real AI
  execution. Existing Codex/Claude integration behavior remains. Python
  Harness retired; old native marked descriptors are inert/removable, no
  new installation/pairing. Prior protocol fixtures are historical only.
- The separately built first-party Rust plugin artifacts cannot enter the
  app without independent actual consumer parity, production authorization and
  installed/runtime isolation checks. No reference artifact is a user grant.

## Build and verification handoff (not dispatched)

1. Confirm exact #233 aggregate and raw source/target platform results. If
   later product code changes, review its exact new source and rerun only
   impacted gates. No E2E admission by this package. Verify actual
   `app_identity::tests::preview_v4_profile_identity_never_accepts_v3_or_stable_and_wrong_flags_fail_closed`
   on the native build source and existing preview / IPC / TypeScript guards.
2. Prior V3 package receipt independently authenticated: run 52237470393 /
   attempt 1 / producer job 161539242656 success / artifact 18028591846
   (26,570,440 bytes, SHA-256
   d3092480cf64091826dc76a39ce0b3b31013c0eb623ebe7ad65e5a530825a3ac).
   Its DMG 26,774,665 bytes SHA-256
   a03bfec05add2756d45809c23fd84bb35d702fa78e1401f6be764278f7f2220b,
   exact packaging03bd5e32de82d734df70d76e333aa895b4e2e44a/tree
   db6ea5a577e1aa4a9e3c797dfa05e5daa04ab8ae, product source
   d53e41eec11f5bf8c4e94de082019c875d713cd4/tree
   cfd13e4842c8227976d1a3b320d182de91eb4282.
   Actual uploader SHA/ID, exact 3 ZIP members/CRC and DMG hash checked; raw
   manifest verifies ARM-only cross target with ad-hoc signature, worker and
   native fixture executable absent. Runtime installed UI remains false.
   Independently authenticate the prior V3 Intel-to-ARM producer receipt,
   source tree and toolchain; reuse its proven cross-build commands, not the
   old binary or old profile ID. Prior V3 3.44.1 ARM64 package was technically
   verified, not real ARM coexistence (canceled ARM test is not a pass).
3. Only after separate review, use the prepared existing `push-preview.yml`
   manual-only exact `experiment/plugin-refactor-preview-v4` branch. Legacy
   bundle/samples/guard jobs are explicitly excluded. Dispatch once with
   `refactor_samples_only=false`, `v4_expected_source=<reviewed final SHA>`
   and `v4_expected_tree=<reviewed final tree>`. Version 4.0.1 is isolated from
   V3/stable. Live current run is required to be attempt 1 and the only
   manual workflow run on this dedicated branch; any prior allocation or
   retry requires new explicit review, never an automatic rebuild.
   That final candidate must pin exact reviewed source tree + changed paths,
   workflow digest, version, Rust toolchain/Cargo lock and frontend lock. New
   prepared config helper refuses inherited stable/V3/credential flags and
   allows hosted macOS X64 only. The new V4 package script consumes the exact
   live #233 gate and reviewed source/tree dispatch inputs, checks no prior
   dedicated-branch dispatch, then emits V4 config only. It has not run.
4. First producer only macOS Intel cross-build ARM64:
   `macos-26-intel` runner and `uname -m == x86_64`, exact pinned
   Rust (the approved toolchain used by the build) + `aarch64-apple-darwin`,
   frozen pnpm dependencies, actual Tauri `--target aarch64-apple-darwin`
   and approved V4 overlay. Build app once, package DMG using the verified
   prior cross-build approach. Do not run ARM binary on Intel or infer runtime
   from architecture inspection. Actual verified V4 app/DMG must contain
   only V4 executable/bundle ID/title, ARM64 only, no updater artifacts,
   no NSServices/URL/document registrations, no worker/sidecar, no old
   executable. Check ad-hoc signature and read-only mounted DMG identity;
   bind SHA256/bytes of exact package and mounted executable, source/tree and
   target/toolchain, producer run/job/attempt/artifact upload. No global security
   bypass, signed stable keys, release publication or auto-updater. Report
   unsigned Windows/Linux as not built; prepare independent platforms only
   if requested. If inspection fails quarantine; never present as verified.
5. Use the exact produced signed/ad-hoc artifact for the **consumer-only**
   actual Apple Silicon test; no rebuild just for cases. On a disposable
   native system install pinned stable 0.15.111 and authenticated previous
   V3 package, launch both and capture actual visible windows, owned process
   paths/PIDs, profile dirs and exact sentinel hashes. Record pre/post stable
   and V3 executable bytes, profile files, cache/log/config sentinel hashes,
   browser native registrations, MCP/PATH/hooks and updater settings. Install
   V4 as a third separate app; all three windows/processes must survive.
   Confirm no stable/V3 registration or profile side effects, no updater
   request, V4 settings change persists after restart, exact own app-data/
   config/cache/log path and no previous-profile access or profile copy.
6. Install exact declarative structured sample into **V4 only** via actual
   Settings → Extensions → Developer mode → Install from folder → Install
   disabled → Enable. On a disposable Repo, open Repo Extensions tab,
   search/sort table, observe 50% example progress, click History (fresh exact
   native list); disabled Worktrees action never fires. Open My Work static/
   structured view alongside unchanged work queues; disable/uninstall removes
   contribution. Verify V4 restart retains only V4 settings, no V3/stable
   mutation; manually uninstall **V4 only**, verify stable and V3 still launch,
   data registrations unchanged. Validate atomic upgrade using a disposable
   copy of the declarative sample, same ID/publisher and explicitly increased
   version, inert content only; hold a stale confirmation, replace through a
   supported native path, confirm it does not affect new snapshot. Then
   explicitly enable only exact new digest. V4-local state only. Validate
   host-context counts after real local Git status and My Work filter changes;
   MR profile scope only with independently isolated synthetic comparison
   (no live provider or arbitrary worker). An unavailable ARM runner remains
   unverified; neither a CI skip nor cross-build claims actual native pass.
7. Only deliver a V4 app once the exact package is authenticated and the
   actual Apple Silicon coexistence result is known. If an early technically
   inspected build is explicitly requested, label native coexistence pending
   and never advise disabling OS protections. Uninstall rollback instructions
   remain separate. The existing V3 download is not superseded automatically.

## Sample ZIP preparation

The sample-only helper checks exact SHA-256 and closed directory layout for
four known samples, including `structured-dashboard` and `mywork-dashboard`.
Each manifest is verified by the real SDK CLI at source API version 0.14.0
(not the artificial installer version). It accepts no scripts or executable
files, symlinks, hard links, extra entries, runtime entry, permissions, or
new unreviewed bytes. It creates a data-only ZIP with exact entry digests
and independent reopen/readback, not an app package. Its local tests verify
actual ZIP and tampered/extra/link rejection. Publish the sample ZIP only in
the explicitly approved V4 artifacts scope after exact package validation;
sample-only work never rebuilds an app.


### Separate actual Apple Silicon coexistence receipt

Do not run this consumer during cross packaging. It consumes three independently
pinned installer artifacts after authenticating actual V4 producer run/attempt,
job upload, outer ZIP SHA and mounted binary SHA. Stable is a separately pinned
published signed release, not the V4 source and not a rebuilt candidate. Bind
V3 to the independently verified 3.44.1 receipt above, and V4 to 4.0.1. Refuse
any replacement artifact, unexpected package identity, or native host without
ARM64 execution (`uname -m` arm64, real executable process architecture arm64,
no Rosetta substitution). No real user machine or account, no global security
changes, no bypass of Gatekeeper, and no native driver injection into
production apps.

Required report is a distinct consumer artifact with exact run/job/source/tree,
artifact IDs and exact SHA-256/bytes for all three installers and app executables,
host architecture and OS/runtime, three independent canonical application
paths, Info.plist bundle IDs, owned running process IDs/executable paths,
three visible windows evidence, canonical separate profile/config/cache/log
paths, pre/post sentinel file digest inventory, and pre/post shared-registration
inventory (browser host, MCP, PATH, Hooks, updater/profile). Require actual
Stable and V3 running before V4 installation; all three simultaneously owned
and visible after. Actual V4-only UI install/enable/update/disable/uninstall,
settings persistence/restart and V4-only removal; then actual Stable/V3
relaunch with unchanged bytes/profile/shared registrations. Save screenshots,
actual OS/automation interaction logs, positive V4 state transitions and
negative no-cross-profile/no-updater/no-registration observations. The UI
screenshots or digest inventory alone are not whole proof.

This is a later independent package-consumer validation specification, not a
claim that an ARM runner, automation driver, signed app launch or all three
artifact inputs are currently available. A canceled/unallocated job or
accessibility/OS permission block leaves the relevant result unavailable;
report it without rebuilding or repeatedly dispatching the same unavailable
runner. Actual ARM validation is required before claiming three-version
coexistence. Do not treat the Intel cross build, code signing alone, previous
canceled ARM allocation, or static manifest receipt as runtime proof.
