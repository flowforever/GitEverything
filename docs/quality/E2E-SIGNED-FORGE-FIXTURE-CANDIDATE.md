# Signed-release My Work / MR Forge service (candidate, non-admitting)

Product pin: released 0.15.111, source 12e765ef63790bd41900bcd0164e088ae2a8b520,
tree bdaa0a50a89c8b4f76e02c0655bef056438c1043. Test source base:
b2a6be1cf1b495a7c156af8b8f8893f53fba989b, tree
090214a979472d9041f135bff4e88ebe3e944c11.

This independent fixture leaves the canonical E2E service, workflow, product,
catalog and admission untouched. It starts actual local Git fixtures and actual
loopback HTTP server, not a fake application bridge. The tests proved protocol
and real Git identities, not actual signed application, native or E2E acceptance.

## Actual exercised local protocol

`node --test scripts/e2e-signed-forge-fixture.test.mjs scripts/e2e-native-forge-fixture.test.mjs`
passed 9/9. The new fixture creates one real deterministic main checkout and
one linked branch for the synthetic MR !4. Real base/head object identity is
consistent across MR list, detail, changes, commits and exact raw file reads;
local staged/unstaged bytes remain separate and unchanged. Synthetic genuine
HTTP response roles, 260 paged distinct rows, GitHub same-provider role
search, account switch, captured/held A versus B, missing/invalid role,
participation changes, closed/merged/unavailable and recovery are observable.
The controller is not a network endpoint. Unauthorized host/token, arbitrary
writes and unknown identity are rejected. No network destination other than
loopback is contacted. Only a reviewed isolated caller may use TLS port 443.

## Future signed package external runner (not yet executed)

1. Shared external runner must validate exact immutable published asset,
   signature and real executable identity; no rebuilt Tauri binary, WebDriver
   DOM injection, IPC mock, hidden application state injection, certificate
   bypass, or real user profile. Start actual AppImage/AppRun (if extracted,
   record scope), macOS copied verified bundle, or signed Windows executable
   in distinct disposable profiles. Real signed installer and physical
   requirements stay separate.
2. Private network-none container/namespace must independently verify only
   loopback and no egress; synthetic `gitlab.e2e.test`,
   `github.e2e.test` only, standard 443, reviewed ephemeral CA with exact SAN
   and normal trust mechanism. No remapping public hostname or disabling TLS.
   Fixture TLS mode requires explicit isolated-runner confirmation and checks
   only-lo interfaces and absence of IPv4 default route. Caller must verify
   mount/network isolation and IPv6/no outside egress independently.
3. The **release** Accounts section uses genuine gh/glab CLI authentication;
   no alternative application API base URL setting. Install pinned verified
   CLI binaries in fixture environment. Use supported synthetic normal
   `glab auth login --hostname …` and gh enterprise auth flows. Existing
   canonical environment-token preflight does not prove saved login or
   Accounts UI; if actual CLI login requests additional routes, implement
   exact read-only synthetic auth protocol after observing them. Never use
   a real token/OS keychain or substitute a fake CLI. Visible exact synthetic
   account list required before an actual app journey. Any failure stops.
4. Use shared external driver (native X11/AX/UIA input, process/window
   identity checked; screenshot/accessible text through OS only). Register
   exact fixture checkout through normal application UI. Watch list and MR
   paths must be accessed through existing user-visible controls; no direct
   settings store writes. OS clipboard in disposable session only.

## Parallel candidate journeys once prerequisites are verified

- My Work: real My/Team/Mentioned/Todos exact scope/counts and GitHub opt-out;
  paging 100→200→260 distinct rows, no same-IID host/repo conflation; exact
  status/search/author/label/saved filters and persistence. Current fixture
  lacks a second GitLab authority, generic pending Todo route/mark-done,
  independent outage/cursor barriers; these must be added before whole
  MY001/002/003/007 native-equivalent signed journeys can pass.
- Watched: actual Add Watch/Cancel/remove, merged/closed semantics, restart
  and eligible outsider clipboard ask. Dynamic account/role state can be
  controlled by fixture only. Actual focus transition and OS clipboard event,
  bracketed exact account/detail reads, no auto/duplicate watch, stale A/B and
  confirmation account/role changes are required. Read-only fixture cannot
  assert app behavior itself. Native qualification uses exact
  `?with_labels_details=true`; current normal auth and OS run not done.
- MR detail: exact host/repo/IID and document dedup, source/target copy
  through actual clipboard, conversation metadata, unknown status, exact
  pinned comparison, real local branch staged/unstaged diff, no remote
  mixing. Richer image/discussion/approval/timeline, second ambiguous
  checkout and actual local branch switch required for complete MR scope.
- MR writes/Doc: explicit confirmation and exact synthetic request journal
  for comments/reply/edit/approve/withdraw/close/merge/create and Todo
  completion require future isolated stateful write endpoints; current
  service rejects every mutation. The real application must act, never
  emulate backend writes via fixture control.
- Refresh: controlled new revision with exact real objects and old draft/line
  anchor, automatic reconnect/focus, no replay on auth/network errors. Known
  MR005 viewport defect must not be upgraded by easier assertions.
- UI and native evidence must independently bind actual signed executable,
  asset hash, exact source/run/attempt, platform, OS input screenshots/text,
  service route/identity journal and real Git before/after state. Current
  signed fixture protocol success is not a whole layer or formal admission.

## External signed UI runner candidate

`scripts/e2e-packaged-forge-ui-candidate.py` uses the separate shared
`ExternalUIDriver` (native X11 exact foreground app PID/path/window,
screenshot and exact OCR). The driver must be integrated in the same reviewed
checkout by its owner. Invoke with explicit `watch` or `mywork`; the caller
must first verify signed package identity, genuine isolated Forge auth and the
appropriate visible My Work layout through real UI. No case is credited if
those preconditions cannot be established.

The Watch journey uses actual Add Watch preview, Cancel, explicit confirm,
merged selection, closed refusal and real context-menu remove. It independently
reads only exact owner-private synthetic settings file and compares watched URLs
after user actions (never writes settings; records SHA256 and watch list only).
No OCR absence is counted; positive empty-state text and actual persisted
Watch array are required. No restart persistence or clipboard qualification
claim yet. My Work journey uses actual My MRs, provider filter and exact
positive visible title count in the list (4→2→2→4). Exact individual identity,
route journal and broader queue/pagination assertions still have to be
independently verified; never count title matches as whole Case. A duplicate
OCR match, native popup with wrong window ID, missing target, or ambiguous
layout fails closed.

Local Python unit guards (3 tests) cover a read-only exact synthetic Watch
profile, rejection of duplicate/foreign URL and symlink alias, and refusal to
treat OCR absence/duplicate boxes as success. This is not a UI run; no
signed application payload is available locally. See shared external runner
for hosted execution and independent process/asset provenance.

## Genuine saved CLI authentication and signed external runner extension

The two reviewed official Linux-amd64 CLI DEBs were actually downloaded and
checked against existing public pins. Extracted executable SHA256 matched
`gh` 2.94.0 and `glab` 1.105.0 exactly. Actual pinned `--version` and
`auth login --help` ran locally without auth. Importantly the pinned glab
version differs from newer documentation: it saves configuration by default
and has `--use-keyring`, not `--insecure-storage`. The exact candidate uses
`--use-keyring=false` for synthetic-only glab config; gh uses its verified
`--insecure-storage` flag solely for the synthetic disposable test identity.
Both login via stdin, real public CLI binary, explicit synthetic hostname;
subsequent `api --hostname … user` reads have no token in environment/argv/stdin,
proving actual saved CLI auth if they succeed. Real accounts or host keychain
are never used. No CA installed globally. Child environment contains only
explicit private HOME/XDG/CLI dirs, private Git config, fixture CA path and
normal TLS verification, no inherited token/proxy/keychain. The synthetic
service supplies exact user/versions, narrow viewer query and required
OAuth scope header; unsupported negotiation remains an explicit failure.

Actual local auth could not be executed safely: a new distinct user/net/mount
namespace was created, but its netlink loopback activation was denied and
private sysfs mount denied ("Mount too revealing"). No bypass attempted.
Only hosted isolated Linux runner with actual loopback and verified read-only
fixture hosts bind is eligible. Caller must supply exact outer namespace IDs,
fresh owner-private root with `forge-hosts` file bind-mounted read-only over
`/etc/hosts`, and reviewed extracted pinned CLI directory. Example hosted
environment contract (no arbitrary real host values):

- `GE_PACKAGED_CONTAINER=offline-fixture`, `GE_FORGE_LANE=watch` or `mywork`
- `GE_FORGE_ROOT`: new canonical private root with exact mounted hosts;
  `GE_FORGE_PARENT_NETNS`, `GE_FORGE_PARENT_MOUNTNS`: actual outer identities
  captured before entering private namespaces.
- `GE_FORGE_BIN_DIR`: canonical directory containing exactly hash-verified
  executables; installed CLI flags checked again. `/packages/0.15.111` and
  `/evidence` must already have validated published package bytes + signature
  evidence from the shared packaged workflow. No real traffic after entry.
- `node scripts/e2e-signed-forge-external-runner.mjs` launches independent
  `e2e-packaged-forge-pilot.sh` only after normal saved synthetic CLI auth.
  Shared `e2e-packaged-ui-driver.py` must exist beside candidate scripts.

The independent shell runner validates exact released AppImage bytes against
existing signed package proof, executes extracted AppRun without changing
payload, binds exact foreground native window and executable, and calls OS
input/OCR candidate. It seeds safety/locale settings only, not watched URLs,
accounts, repositories, navigation or review state. Candidate first verifies
actual Accounts screen synthetic GitLab host and two distinct visible account
login boxes, then enters My Work via production Ctrl+Shift+M. Watch or
MyWork observations must have actual app-attributed pinned CLI child requests
in the private namespace, exact package/window proof, original screenshots
and actual Git snapshot unchanged. Synthetic process traces exclude argv,
tokens, profile contents and real user files. No DOM or test IPC. A missing
UI/CLI/identity proof cannot pass. Actual package execution still pending.

An explicit **opt-in, test-only** stateful service now supports exact synthetic
Todo completion scoped to the current fixture account; fixed MR4 note post/
owned edit, formal approval/withdrawal, close/reopen, and merge with only
the exact real local source HEAD, rejecting stale SHA or wrong state. It
journals only fixture action/target metadata and preserves real local Git.
Default signed Watch/MyWork pilot remains read-only; arbitrary write fields,
unknown routes, wrong hosts/tokens and other MR/Issue mutations rejected.
No actual signed application writes executed yet.

Local repeated Node suite 15/15 (including canonical 5, real HTTP+Git fixture
and new guard tests), Python guards 3/3, shell syntax check pass. These are
candidate service/runner observations only, not signed UI/native or formal
Case admission.

### Branch-local hosted execution

Dedicated manual ref `test/e2e-signed-forge-pilot`, existing default-registered
workflow path `.github/workflows/e2e-regression.yml`, exact `daily` profile
only. Linux signed-package producer is retained with authenticated same-run raw
transfer and independent consumer signature verification; separate Watch and
MyWork jobs run in parallel. No upgrade jobs, no compiling product source, no
admissions, no scheduled or pull-request triggers.

Before container startup, fetch only official pinned gh/glab package URLs and
verify package bytes and executable bytes before execution. The container has
only its own loopback interface and disposable root; the two synthetic host
names are supplied by a read-only exact-inode hosts bind. No host credential
mount, Docker socket, public network, global CA modification or token variables
are passed to the container. Auth uses the fixture-generated process-local
CA and genuine saved-login CLI commands. Signature and app-window evidence
remain separate from protocol and UI assertions. Hosted auth/GUI remains
unexecuted until the dedicated manual run supplies its own evidence.
