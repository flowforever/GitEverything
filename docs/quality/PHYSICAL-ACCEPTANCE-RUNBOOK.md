# GitEverything 物理设备验收 Runbook (L5)

本手册只覆盖 `test/e2e/catalog/cases.json` 中 8 个现有 physical
验收单元。它是执行说明和空白证据清单，不是测试结果，不修改验收矩阵，
不降低完整 E2E / Refactor 准入条件。没有真实设备、独立测试账户、
实际操作人或可审核证据时，登记 blocked/partial，不得写 passed。

> Mac ARM / Windows x64 操作人先阅读 [快速执行与证据校验](PHYSICAL-OPERATOR-QUICKSTART.md)。Helper 不产生 physical pass。

## 1. 固定版本、设备、隐私

本轮只验收已发布的 GitEverything **0.15.111**：

- Tag: `fork-v0.15.111`
- Product source SHA: `12e765ef63790bd41900bcd0164e088ae2a8b520`
- Product source tree: `bdaa0a50a89c8b4f76e02c0655bef056438c1043`
- [Canonical public release](https://github.com/flowforever/GitEverything/releases/tag/fork-v0.15.111)
- Immutable asset names, sizes, SHA256: [test/e2e/packaged/releases.json](../../test/e2e/packaged/releases.json)
- Exact release pins are independent from the test-only source revision; record
  the actual checked-out runbook/helper SHA separately. Do not call a newer app
  or test-instrumented bundle the 0.15.111 release.

| Physical platform | Required real device/operator |
|---|---|
| macOS | Physical Mac with working multitouch trackpad, Finder, menu bar and VoiceOver; record macOS version, architecture and built-in vs external trackpad. |
| Windows | Physical Windows desktop/laptop with Explorer, notification-area icon and installed NVDA. Record Windows version/architecture and taskbar placement. |
| Linux | Physical desktop/laptop with supported desktop session, actual installed AppImage runtime and Orca. Record distribution/version, architecture, desktop/session and Orca version. |

Use only an **approved, disposable lab machine or isolated OS test account** with
a generic test username and no private workspaces. Before starting, confirm no
other GitEverything instance, profile, installation, shell action, Codex Home,
saved Forge sessions or personal content is in scope. Where machine-wide
install/uninstall, OS Services, accessibility permissions or notifications would
affect an existing install or another account, stop and mark blocked; never
override the existing owner or OS controls to obtain a green result. A physical
device has to be offered by its operator, not inferred from an available cloud
browser or generic desktop API. Do not request credentials, actual private repo
links, real AI subscriptions, device serial numbers, screenshots of the
operator's desktop or screen-reader output containing personal data.

Prepare the actual installer, its matching .sig, BUILD.json and
fork-stable.json through the canonical release. Check their names, lengths and
hashes before opening each asset:

```bash
# Run in the reviewed test checkout, not in a production user's repo.
python3 test/e2e/physical/fixture.py verify-asset --file "/path/to/exact/release/asset"
```

On Windows use `py -3` instead of `python3`; run all paths quoted. The helper
prints the pinned bytes and digest, not a signature-verified claim. Review the
release's signed build verification independently, and record the OS installer
identity/version after installation. Never disable Gatekeeper, notarization
checks, execution policy or security software. If exact release execution is
denied by normal platform policy, record the precise non-sensitive reason and
stop. AppImage extraction and an embedded WebDriver dev/test binary are not
physical packaged launch evidence.

Start the installed app using its normal launcher; confirm Settings → About
shows 0.15.111. Set UI language to English for the control names below (record
actual language if using Chinese), disable analytics/replay and automatic
updates/fetches where the product exposes them; keep the exact release unchanged.
Do not sign in to any personal Forge. Use the application's normal UI and verify
each visible outcome. Run shell uninstall checks **last** on macOS/Windows.

## 2. Synthetic fixture and evidence setup

Prerequisites: Python 3.9+ and Git supporting `git init -b`. The helper creates
a new disposable directory under the system temporary directory; it never opens
the app, changes the OS settings, connects to a Forge, invokes an AI agent or
installs a hook. It isolates Git config and allows only local file protocols.

```bash
python3 test/e2e/physical/fixture.py create
# Copy the exact printed disposable root. Example only:
python3 test/e2e/physical/fixture.py snapshot --root "/tmp/giteverything-physical-..."
```

The printed root contains:

| Role | Folder relative to the root | Expected branch and evidence |
|---|---|---|
| Alpha primary | repos/alpha/Fixture Repo 中文 | main, distinct Alpha HEAD, four real unstaged trackpad file edits |
| Beta primary | repos/beta/Fixture Repo 中文 | main, distinct Beta HEAD, same repo name as Alpha |
| Alpha linked | worktrees/Alpha Active 中文 | e2e/physical-active, Alpha HEAD, clean until deliberate tray edit |
| Beta linked | worktrees/Beta Recent 中文 | e2e/physical-recent, Beta HEAD, clean until deliberate tray edit |
| Outside control | Outside Git/Not A Repo/child | No Git directory, non-repository negative case |
| Any checkout inner folder | Nested Folder 中文 | Contains one tracked synthetic marker |

The fixture includes `00-previous.txt`, `10-long.txt` (720 changed lines),
`20-next.txt` and `30-short.txt` (3 changed lines), `identity.txt` and
`tray-edit.txt`. Exact checkout/branch/HEAD roster is in fixture-manifest.json;
`evidence/before.json` contains actual initial Git status/index entries and
SHA256 of synthetic files. Only these directories may be opened/modified. Do not
open an existing app profile or other repo. Add both primary checkouts to
Repositories using real UI. See user manual for linked Worktrees navigation.

For reports, copy [evidence-template.json](../../test/e2e/physical/evidence-template.json)
into a lab-run evidence directory (the helper seeds a copy). Fill each execution
individually; retain the original template. Before **each** physical cell,
run the read-only snapshot command and save its JSON to that cell's evidence
directory. After the cell (before uninstall) take another snapshot, compare
exact path/branch/HEAD/index/staged entries and file SHA256. Only a deliberate
tray edit may change its selected known file; any other unexpected difference
is a failure. The helper rejects unrelated roots, symlinked Git checkout targets,
remotes, unexpected changed HEAD/branch and non-fixture files. A refused
snapshot is a test failure/blocker, not an excuse to omit Git evidence.

The helper also prepares synthetic hook inputs for the two linked checkouts.
They contain only synthetic paths/session identifiers and patch text; no live
AI task, real account, credentials or token. Follow the tray instructions below
only in the dedicated lab profile.

## 3. Physical cases, actions, expected results, and proof

### GE-DIF-013 · macOS physical trackpad (one cell)

Use Alpha primary, actual Changes UI (shared with review), no fake wheel events.
Select **Single file**, then **Diff**, and click 10-long.txt. Record the real
trackpad type, current path and file mode. A physical camera clip or recording
plus operator statement of actual fingers/gesture is required to distinguish
inertial coasting from a synthetic wheel. Do not record the operator's face or
unrelated desktop. Repeat top and bottom directions at least three times each;
report individual attempts.

| Step ID | Real action and expected result |
|---|---|
| coast-bottom-and-top-hold-current | From the middle of 10-long.txt, fast two-finger fling towards bottom; release and allow inertia to finish. Viewer stops at bottom of the same file, neither next-file cue nor unintended switch. Repeat towards top after moving back to middle. Record path before/during/after. |
| early-release-and-reversal-return | At bottom after a brief pause, make a small new outward push until adjacent file preview appears, release before **Release to switch**; spring back, same file/edge. New push until armed, reverse direction before lifting fingers; spring back, same file. Repeat at top towards previous file. |
| armed-release-one-neighbor-and-boundary | At bottom, new deliberate outward push until **Release to switch**, lift once; opens 20-next.txt at its top, exactly one step, even if movement continues/coasts. Go back and repeat the top direction: 00-previous.txt opens at its bottom. From first and last file, pushing beyond the end of the list cannot wrap or open an unrelated path. |
| short-file-no-scrollbar-and-toolbar | Select 30-short.txt, verify its code surface has no internal scrollbar. Deliberate upward/outward push over code/blank area (not toolbar) may select previous at correct edge; early release remains on short file. Pushing over toolbar must not accidentally switch. |
| continuous-and-full-file-regression | Switch Full File, repeat bottom fling, early release, arm-and-release and reversed gesture on long file; still only deliberate armed release switches. Switch Continuous files and verify ordinary scrolling with file headings; no single-file spring handoff. Revisit Single file; preference remains selected. |

Evidence: clips for all gestures/directions (visible current filename and
release cue), screenshots of each boundary state, before/after Git snapshots
showing unchanged index and files, actual app About/version. A CDP-generated
WheelEvent, line-mode mouse or emulated pixel scrolling is not a physical
trackpad result. If the product exposes only a subset of this mode in local
Changes or actual MR data is needed for an MR-specific regression, record the
missed scope separately and do not claim that MR-specific behavior was exercised.

### GE-NAT-001 · Finder / Explorer (two cells, macOS and Windows)

Use actual native folder context menus, not command-line `--open-folder`,
browser link, Tauri IPC, or fake menu. On macOS: Finder → select one folder →
right-click → Services → **Open in GitEverything**. If missing, review
System Settings → Keyboard → Keyboard Shortcuts → Services in the isolated
account. On Windows: File Explorer right-click folder → **Open in GitEverything**;
on Windows 11 inspect **Show more options** if not visible initially.

| Step ID | Real action and expected result |
|---|---|
| native-menu-present | Inspect actual Finder/Explorer menu with Alpha primary selected. Capture selection, native context menu entry and ordinary platform entry (e.g. Properties/Get Info) for later uninstall comparison. |
| cold-open-primary-and-nested | Quit using app UI. Invoke its actual menu action on Alpha primary. Wait for app and exact Alpha checkout; verify branch main and identity marker/absolute fixture path. Repeat menu action on its Nested Folder 中文; it opens containing checkout, not a new Git repo or unrelated root. |
| warm-open-exact-linked-and-same-name | While app is running and Beta is selected, invoke actual menu on Alpha linked's nested folder; must focus/route exactly Alpha linked branch e2e/physical-active (not Alpha main, not Beta). Invoke Beta primary then its linked directory, verify paths/branches and identity markers; repeated action reuses correct checkout without branch switch, duplication or scanning. |
| non-repo-rejected-no-changes | Invoke on Outside Git/Not A Repo/child; expect clear non-repository error, no repo initialized, no other workspace selected/opened or recursive scan. Confirm both synthetic checkouts unchanged. |
| own-menu-removed-unrelated-preserved | After all other cells: quit, uninstall exact test installation using normal OS uninstall (Windows Apps/Installed apps; macOS remove only the verified test .app from Applications using normal Finder operation). Refresh Finder/Explorer context menu via normal OS behavior, if necessary log out/in of the dedicated lab account. Its own service/menu entry should be gone and ordinary OS action still present. On Windows the installer-owned verb must not remain or point to a missing executable; on Mac a stale launch-service cache is not a pass until verified resolved. Do not manually delete registry keys, clear all services, force OS cache edits, or touch another installation. |

Evidence: screenshots showing actual menu and selected fixture folder for
cold/warm/negative/uninstalled operations, visible app identity/branch/marker,
before/after snapshots, native uninstall result. Uninstall blocked/unsafe means
the full physical cell is blocked/partial even if menu opening succeeded.

### GE-NAT-002 · native tray/menu bar (two cells, macOS and Windows)

Real physical notification area/menu bar with default top macOS bar and
bottom Windows taskbar. If OS/user arrangement differs, record arrangement and
run the intended normal configuration only in the lab account. Do not alter
an existing operator's taskbar, permissions or notification policy.

**Synthetic local activity preparation; never install hooks in a real agent
profile.** In Settings → Agent integrations, opt in only Alpha/Beta fixture
repos. If a Codex connection is required, use the empty **codex-home** directory
inside the fixture root as custom Codex Home, inspect/confirm only the application's
generated hook, and do not launch a real AI session. No login is needed for
synthetic stdin events; no live agent is invoked. No direct database/preferences
event injection and no editing timestamps/OS clock. If the app cannot set up
that disposable scope without credentials, mark blocked and do not use a
personal Codex Home.

Use the exact installed app executable named in its verified app bundle/installer
(legitimate binary from the pinned release), not a PATH lookup of unknown source.
The hook receiver is the production `agent-progress codex
giteverything-agent-progress-v1` entry. Trigger only the fixed fixture payloads
through the real receiver. For macOS terminal, set the two absolute paths
from the verified installation and fixture manifest before running:

```bash
# The operator substitutes the verified disposable paths, never a real home.
APP="/Applications/GitEverything.app/Contents/MacOS/gitdesktop-flowforever"
ROOT="/exact/giteverything-physical-..."
# Create a real completed edit for Beta Recent.
"$APP" agent-progress codex giteverything-agent-progress-v1 < "$ROOT/hook-input/recent-pre.json"
python3 test/e2e/physical/fixture.py tray-edit --root "$ROOT" --worktree recent
"$APP" agent-progress codex giteverything-agent-progress-v1 < "$ROOT/hook-input/recent-post.json"
"$APP" agent-progress codex giteverything-agent-progress-v1 < "$ROOT/hook-input/recent-end.json"
# Alpha active starts; leave pending until the popover checks have run.
"$APP" agent-progress codex giteverything-agent-progress-v1 < "$ROOT/hook-input/active-pre.json"
```

On Windows use PowerShell's `Start-Process -FilePath $App` with
`-ArgumentList @('agent-progress','codex','giteverything-agent-progress-v1')`,
`-RedirectStandardInput (Join-Path $Root 'hook-input\recent-pre.json') -Wait`
(and analogous recent-post/end, active-pre/post/end paths). Use exact known
exe and root; no unverified shell snippets, network or AI calls. Run the
fixture edit with `py -3 ... tray-edit --root $Root --worktree recent`.
Native receiver may fail silently by design, so **its exit code is not
evidence**; wait for real activity to appear. Active pending expires after
120 seconds; prepare a new clean fixture run if it expired rather than
altering timestamps. After checks, `tray-edit --worktree active`, send
active-post and active-end through the same receiver. Capture real observed
activity count/arrival and actual Git state. Only two fixture scopes are enabled.

| Step ID | Real action and expected result |
|---|---|
| native-tray-placement-and-dismiss | Click real status/menu-bar icon on macOS: anchor under icon, popover opens downward, fits visible work area. Click real Windows notification-area icon: popover opens upward from icon, not app-centered. Capture native icon and full popover together. Esc and outside click dismiss/reopen; right click retains native fallback. |
| active-first-recent-ordered | Open while Alpha pre-call pending and Beta completed; wait for real updates. Active Worktrees first regardless of filters; exact Alpha linked branch, reported file count and active marking. Recent Worktrees includes completed Beta linked entry, newer recorded activity first; no duplicate same worktree, no synthetic extra rows. Include at least two recent entries with distinguishable real timestamps for ordering (prepare second clean synthetic edit wave in a distinct fixture worktree or rerun with reviewed expanded fixture roster). Evidence from only one recent row is partial for ordering. |
| worktree-time-filters-and-mr-filter-independent | Exercise actual Worktree 1h / 4h / Today / 3 days and MR 24h / 3 days / 1 week selectors. Active Alpha stays visible in every range; changing either selector does not move or reset the other. To verify inclusions/exclusions, retain only real synthetic edit waves with timestamps in each required boundary (e.g. one >1h but <4h, one earlier than Today but <3 days) while the app observes them, using actual elapsed time/local midnight, not changing host clock or injecting stored summary rows. If no timed cohorts exist, range behavior remains partial. |
| row-opens-exact-linked-changes-and-notification | Select Beta Recent entry; actual app foregrounds and opens Beta linked branch e2e/physical-recent, Changes shows only tray-edit.txt. Repeat Alpha active row, exact linked checkout, not same-name primary. Observe one continuous edit-wave notification when allowed by lab global/repo notification settings; do not enable notifications beyond lab scope or confuse any tooltip with notification. |
| activity-stops-and-native-menu-fallback | Complete Alpha real fixture edit and send post/end through receiver. Confirm active/recent state settles and pulse/dot returns idle after closely observed activity window; recent history remains. Right-click fallback shows actual menu, Open GitEverything focuses app. Quit remains subject to normal safeguards; do not force close unrelated processes. |

MR queue filtering with populated rows requires an independently reviewed local
fake Forge/CLI adapter with synthetic open/closed/My/Team MRs matching different
time windows and no real account. No approved fake populated Forge is supplied
by this fixture. Empty MR selectors can prove independent UI states only; they
cannot prove actual MR results. If a populated test is not possible, preserve
the other physical evidence and report this subcheck partial/blocked. Hosted
component/native fixture filter tests remain separate proof; neither they nor
artificial history timestamps establish real physical results.

Evidence: native icon placement/video and dismissal/reopening; active/recent
rows with timestamps/branch/count; both selectors across states; exact
destination after real row click; notification/settling screenshots and actual
Git snapshots. Record the synthetic-only hook inputs used, not app/agent raw
logs or other data. Clean up only the dedicated fixture opt-in/connection using
the application's Disconnect action after verification and retain the fixture
evidence. Never manipulate another user's global hooks.

### GE-NAT-008 · native screen readers (three cells, macOS/Windows/Linux)

Use actual installed native accessibility technology: VoiceOver on Mac, NVDA on
Windows, Orca on Linux. Start it using the lab OS's accessibility settings; allow
only normal lab prerequisites. Record reader name/version, locale, verbosity,
OS/session, app version, keyboard type and any OS-specific shortcut/setting.
A browser Accessibility Tree, jsdom role test, screenshots without speech,
simulated speech transcripts, or a virtual desktop alone are not screen-reader
physical proof. During the flow, prefer normal keyboard navigation and actual
spoken feedback. Capture a sanitized speech viewer/history or operator's
timestamped transcript matching visible screen/video; do not record unrelated
OS alerts or personal content. Every spoken item must be traceable to an actual
action and focus. Exact wording varies by reader/locale, but the action name,
role/state and focus target cannot be missing/misleading.

| Step ID | Real action and expected result |
|---|---|
| speech-workspace-and-navigation | Launch, Tab/Shift+Tab through workspace nav to My Work/Repositories and Settings; open Alpha by focused real row/Enter, verify app announces exact row name/workspace, selected/active tab, visible branch/Changes. Open compact/expanded nav and use keyboard to switch; no silent or duplicated actionable labels. Verify Ctrl/Cmd+P Quick Open or feature's configured key selects focus and Esc restores it. |
| speech-readonly-diff-file-and-keyboard | In Alpha Changes select 10-long.txt, navigate previous/next file using configured arrow keys, actual focused file name and changed status announced; focus code, verify searchable/selectable text and read-only character/line feedback on both Split Diff sides. Space/Shift+Space moves among changes without accidental write; typing in a real search field should type instead of stealing focus. |
| speech-confirmation-and-cancel-focus | Use only a synthetic dirty file (e.g. 30-short.txt), invoke Discard from actual UI. Reader announces confirmation dialog, target/impact and focused safe controls; Tab/Shift+Tab remain within modal. Cancel/Esc returns focus to invoking action and preserves every file/index hash. Never confirm or delete unrelated content. Also open/close native Open repository folder picker: reader announces actual dialog, Esc returns to originating control. |
| zoom-layout-and-dialog-focus | Use configured app keyboard zoom in/out/reset, not OS/browser pinch zoom; verify focused controls/labels remain audible and visible, no title/rail navigation lost. Switch Vertical/Compact/Horizontal with native reader; after popup, focus returns coherently; no inaccessible trapped focus, clipping hiding required controls or silent dialog title. |
| light-dark-and-no-silent-controls | Repeat key menu/search/confirmation sample under Light and Dark using actual Settings. Confirm states (selected, expanded/collapsed, disabled, current) distinguish meaning beyond color, buttons have names, and focus/speech does not jump while switching tabs. Record all observed labels, roles, states and any missing announcement; missing names on essential controls are failures. |

Evidence: actual reader running (non-sensitive version and speech output),
timestamp-aligned transcript or video showing focus and real spoken output,
both theme/layout samples, keyboard/zoom/dialog cancellation and Git snapshots.
A test on one reader cannot be copied to another OS's cell.

## 4. Evidence packaging and review

Each cell in the JSON template is separate (platform + ID + physical level).
Leave unexecuted steps `not-run`. Record result per step and cell using
`passed`, `failed`, `partial`, `blocked`, or `not-run`; observed outcomes and
why. A `passed` cell requires all listed subchecks actually passed with
independent evidence. Future product changes must rerun affected cases against
their exact released candidate. Do not write into the catalog to mark a cell
passed from this runbook alone.

For each executed cell:

1. Confirm exact baseline SHA/tree, package basename, size/SHA256, installed
   version/normal OS launch. Save `verify-asset` output and actual app About
   screenshot, copied reviewed fixture manifest and pre/post snapshots.
2. Record UTC start/end, unique lab-run ID, operator pseudonym (no personal
   identifiers), physical device type, actual OS/architecture, relevant input,
   screen reader and versions. For timed tests also record local timezone,
   clock timestamp and real elapsed windows; no host-clock changes.
3. Each step links to the raw evidence (relative paths inside cell directory,
   start/end or clip timestamp, screenshot/recording name, explicit observed
   result). Preserve failures and skipped steps, never edit raw evidence to
   remove a regression. Retain unredacted synthetic-only source within the lab;
   if privacy redaction is necessary, label it as redacted and preserve enough
   observable fixture identity. Do not publish actual company names/repos,
   personal machine paths, taskbar notifications or private data.
4. Build `artifactIndex`: relative file name, byte size and SHA256 for every
   included raw evidence file. Use Python's hashlib or OS file hash command
   locally; do not send to third-party services. Exclude evidence.json itself
   from its own hash list and preserve final evidence.json plus archive/hash in
   the approved evidence storage. The card/template has no default passing
   value. A raw photograph alone without specific assertions is insufficient.
5. A separate reviewer checks exact asset provenance, device and operator
   method, every step against screenshot/video/transcript, actual fixture
   HEAD/branch/index/file invariants, and archive/file checksums. Fill reviewer
   identity/pseudonym, date/decision/reason only after review. Existing
   catalog/source/admission guards still govern verified results; this document,
   local fixture unit tests and operator self-reports are not automatic matrix
   admission.

Missing hardware or physical operator: report `blocked` and list the affected
Case/platform IDs from the template. Continue other independent automated and
hosted work; do not relabel virtual evidence as physical or change the gate.
When a suitable approved physical device becomes available, run that lab
bundle and review it; no real operator credentials, accounts or private data
are needed. Preserve actual results separately for each device and reader.
