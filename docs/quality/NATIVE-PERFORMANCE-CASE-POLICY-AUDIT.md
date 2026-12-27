# GE-NAT / GE-PERF exact evidence admission audit (proposal)

Inspected local exact source `7525d0a970239b0af17bf9d67bf14d42e331aa9f`
and actual #350 tenth hosted run `52039089033`. No case catalog, admitted
result, baseline manifest, shared admission module, product or remote state is
changed by this audit. No physical-platform result is inferred.

## Only supported package-layer policy

`scripts/e2e-native-package-policy.py` is an independent **unwired**
raw-archive validator for **GE-NAT-001 / packaged / windows**. It does not
admit any results or modify the shared policies.

The actual package producer performs:

* Fresh disposable profile, actual exact pinned NSIS installers 0.15.110 and
  0.15.111, no preexisting app, profile or registry entry.
* Registry asserts exactly one GitEverything.OpenFolder verb, display name
  `Open in GitEverything`, exact installed executable and quoted
  `--open-folder "%1\."`. Actual old app launch with the corresponding
  `--open-folder <fixture path>` and a real window; initially empty
  recentRepos must contain exactly that fixture checkout after launch.
* In-place upgrade, old executable rollback startup and profile preservation;
  actual NSIS uninstaller must remove binary and registry registration. Raw
  `uninstall-state.json` captures both absence checks after bounded wait.
* These package-layer checks do **not** click the native Explorer context
  menu; physical Explorer action is a different required cell. No Mac
  Finder or Linux native shell-entry credit is supported by this policy.

Raw prerequisites and exact producer identity are mandatory. The producer
currently checks registry command bytes through PowerShell assertions, rather
than recording those bytes in an independent JSON member. For this reason the
validator pins the reviewed exact four producer source-file SHA256 values at
the tested landed tree; a changed producer requires a fresh review. A later
producer may add raw positive registry label/command, exact profile path and
fixture identities for stronger structured verification, but none may be
fabricated for earlier archives.

### Actual raw verification performed

| Platform | Job | Artifact | Result and scope |
| --- | --- | --- | --- |
| Windows | 160903358543 | 17947203664 | actual package job success; raw archive validated; no landed/admitted result |
| macOS Intel | 160903358817 | 17946589895 | actual DMG copy/launch/rollback/local codesign, incomplete Cases |
| Linux | 160903358812 | 17947364574 | actual offline extracted AppRun portable launches/rollback, incomplete Cases |

Windows archive size 130965 bytes, SHA256
`23b1e7e59eb6616a2d9b91263a31ff69288ba0b53015b3057d0c0c217057246e`
verified against actual GitHub API artifact digest and raw job log. It carries
GitHub run ID and exact merge SHA
`650f579d626a0049ce6b9ba2acc116ee77645f32`, tree
`10fb0d338805a64d5b5187d58597b1a00715aebf`. The PR head is
`93306f74e9d56571bf7324cf2a66e1b2a594c2e9`. Raw archive verification
passed, but calling the landed-tree check against current different tenth-fix
local tree correctly failed. **No admission from this older run even though
the package job itself passed.** Exact final landed tree/rerun still required.

Required raw archive members, all verified from the digest-bound ZIP without
filesystem extraction:

* `download.json`: both fixed versions and exact package, signature sidecar,
  BUILD and manifest bytes/digests matched against immutable release pins.
* `source-identity.json`: exact baseline+tested source/tree and test-only
  equivalence with no non-test changes.
* `packaged-windows-evidence.json`: exact five named assertion groups, all
  passed, exact package version details, fixed scope disclaimer.
* `profile-preservation-{old,upgrade,rollback}.json`: exact fixture alias/pin,
  watch, review/draft uniqueness, unchanged transcript hash and repo HEAD.
  These are additional corroboration, not full GE-NAT-006 credit.
* `window-identity-<phase>.json`, `package-performance-<phase>.json`, and
  `installed-<phase>.png`, where labels are `0.15.110`, `0.15.111`,
  `rollback-0.15.110`: exact process birth identity, consistent monotonic
  timestamps and observation arithmetic, native screenshot PNG integrity.
  These observations corroborate actual runtime only, not GE-PERF coverage.
* `uninstall-state.json`: exact binary absence, no remaining verbs and
  timestamp.

A trusted caller must independently fetch GitHub run, attempt, job/steps,
artifact metadata and raw job log, validate repository ownership/workflow
identity, exact tested merge SHA/head/tree relationship and artifact archive
bytes, then invoke `verify_raw_windows_shell`. The policy binds API artifact
name/length/digest/ID, exact step success, checkout SHA and raw artifact log
binding. Arbitrary hand-written metadata or a copied report is not proof.
The raw function returns a diagnostic report with
`landedTreeVerified:false, physical:false, performance:false`.
`verify_landed_tree` separately checks exact local tree, baseline ancestry,
the existing shared test-only delta predicate and pinned producer bytes.
A caller must prove the landed commit is actually on remote master (not just
a private local commit) and match this same tree and run. The old failing
Linux job in the same workflow is a separate blocker; this policy does not
override all-gates completion.

### Future integration instructions (not applied here)

1. Independently review the GE-NAT-001 packaged Windows case-layer scope and
   exact producer source at the final landed tree. If scope requires a
   click in a physical Explorer context menu, **do not use this policy**;
   that requires its separate physical result.
2. Add only this exact triple to shared local admission/remote audit after
   retaining the raw archive and job log/step proof. Do not generalize to
   GE-NAT-001 other platforms or GE-NAT-004/006. Existing envelope schema
   has only one report text; packaged report lacks embedded sourceTree/
   sourceIdentity, so add an explicitly checked multi-member envelope, not
   fabricated fields or silently relaxed source checks.
3. In remote audit, use original API ZIP ZIP bytes, actual job logs and
   steps, original release pins/manifest, and actual remote commit/merge
   proof. Invoke raw and landed checks. Retain original member bytes and
   digests (including screenshots) with durable evidence; do not depend on
   14-day artifact availability for already-accepted results.
4. All remaining layers retain existing incomplete/candidate-mapped/blocked
   state until their own case-specific proof and policy are complete.

## Explicit non-admission decisions

| Case | Present evidence | Why no additional policy yet |
|---|---|---|
| GE-NAT-001 | Windows packaged registration, exact target and uninstall; shell bridge contract | Mac Finder service lifecycle, Linux native behavior (catalog still requires it), real desktop menu click and independent renderer proof are missing/incomplete. |
| GE-NAT-002 | renderer/contract partial Tray navigation and pulse; physical runbook | No native tray placement/filter/actual OS click on required platforms. Physical macOS/Windows entries remain blocked. |
| GE-NAT-003 | updater wake/foreground/offline contract and next renderer synthetic behavior | No actual native OS sleep/resume/background+offline with real session dedup and bounded polling, all three platforms. |
| GE-NAT-004 | three actual released asset launches with exact pinned bytes/BUILD and synthetic profile; Win install/uninstall; Mac copy/replace/local codesign; Linux portable extraction | SHA256 and downloaded .sig sidecars are not independent cryptographic verification; Mac codesign is not Gatekeeper/notarization; Linux extraction is not FUSE install/uninstall; actual required startup/version/data/signing checks must be joined to exact release proof for every platform. Native runtime fixtures are not installed packages. |
| GE-NAT-005 | renderer updater UX with synthetic service in next branch, contract partial | Real updater success/no-update/error/cancel/incorrect signature, old binary preserved and exact manifest validation still need native/packaged proof. No physical or signed install inference. |
| GE-NAT-006 | real package rollback launches and exact synthetic disk preservation for Repo, Review, Watch, Session and selected prefs; next renderer relocation | Neither stored Tab state nor concurrent windows/no duplicate writes across actual upgrade/rollback are proven; disk retention ≠ UI load/true migration. |
| GE-NAT-007 | actual renderer diagnostic UI local copy/save/range error privacy; Rust/contract candidates | Native save/range/export/retention and sensitive data filtering not fully covered across three native platforms. |
| GE-NAT-008 | renderer accessibility labels/dialog/zoom, native runbook | Actual VoiceOver/NVDA/Orca and OS focus/keyboard/zoom proof not present. Eight physical matrix entries remain unclaimed (see physical runbook). |
| GE-PERF-001 | actual 20 x 3 renderer sample harness; cold/warm package main process runtime observations | Real benchmark must join same-runner exact baseline/candidate with OS-cold or defined cold-start state, renderer-ready startup + full process-tree CPU/RSS, idle, 100+ repos and files load/scroll, P50/P95 ≥20 samples and fixed budgets. Existing package observations are one phase/sample and omit WebView children. Existing paired renderer comparison is Chromium-only and no actual post-refactor candidate comparison yet. |
| GE-PERF-002 | renderer large-file virtualization, stale response/contract partial | Need actual multi-window + MR + Repo + Agent concurrent scenarios, exact no-duplicate/no-stale checks, CPU/RSS/retained memory across cycles and same-runner baseline/candidate. No single-layout scroll or contract substitutes. |

Existing `e2e-compare-renderer-performance.mjs` has reasonable P50/P95
fixed ratio/floor checks and recomputes raw sample summaries for exact
same-runner, 20-sample distinct-source Chromium reports; its own declared
scope is renderer only. Do not automatically admit either full performance
cell even if that comparison succeeds. Native package observation
does not count as benchmarking all child process CPU/RSS. Require actual
population of all case conditions, raw timing/process identity and fixed
budgets; never fill missing samples or reinterpret a null/zero timeout as pass.

## Local validation

Synthetic unit tests cover exact triple dispatch; invalid outcome, marker,
asset digest, source, profile preservation, process identity, screenshots,
uninstall, missing members, archive digest, job steps, run/head mismatch and
wrong landed tree rejection. Actual archived Windows case raw prerequisites
also passed independently as described above. No real physical devices or
current full native/performance acceptance are added.
