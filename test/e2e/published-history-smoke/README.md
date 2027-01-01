# Proposed post-release Linux History verification (#408 only)

**Public 0.15.114 verified; this History workflow is staged, not dispatched.**
Root independently verified public release ID 506091922, tag fork-v0.15.114,
exact source e7b6dfd24c77337a849c967b13f4526ad66dcae6 and tree
0476e948c0ac13e502f037bdab42c18a9a880438, run 53060361693, all eight
public assets and three detached updater signatures. Preserved exact
`release-pins.json` SHA-256
06139e86d3112402db3edd63bb393075966b05a8b8222a34c446348a112a7f3e.
This check independently re-verifies exact published release API metadata,
Linux asset/manifest/sig bytes, detached signature and BUILD provenance.
No mutable latest resolution, candidate or Preview package. No change to
#342, #409, #411 or StageB.

## Scope and real entry point

Exact #408 change record (blob f386439f02c65aff4f0e565045ab94e7c3b5364b):
remote-only MR close, retained visited MR Changes, and bounded History /
Commit Details independent scrolling. Existing unit/Renderer proofs have
mocked stores/IPC and cannot stand in for signed-package verification.

Linux: create one private actual Git repo with 120 linear commits and a latest
commit adding 240 flat files (first/last have 160 real diff-line markers).
No remotes or credentials. Seed normal recentRepo/prefs only as in the
successfully qualified signed 0.15.112 smoke. One real AppRun window and UI
entry: Repositories -> exact FixtureRepo -> default pinned View history ->
actual latest commit -> Open commit changes -> actual changed file rail ->
actual diff scroll -> Back to commit details. No direct DOM/CDP/IPC/worker
invocation, application build, fake MR data, or permission changes.

Five narrow subchecks: (1) History reaches oldest row while overview first
file remains at the same visible native AX position; (2) overview reaches
last file while latest History row remains fixed; (3) commit Changes file
rail reaches file240 while first diff marker stays fixed; (4) last file's
actual long diff reaches its final marker while selected rail row stays
fixed; (5) return to details and unchanged actual Git state. Every asserted
anchor is a real visible owned AX row/marker, bounded within the actual
AppRun client with actual pointer hit verified, not a DOM metric or merely
a fixture expected value. A wheel moves only at the freshly verified actual
row's center. The test stops on missing/ambiguous native controls or text,
stores a screenshot and bounded AX roster, and reports blocked-or-failed.
Do not convert unavailable text/geometry into pass. No full layout matrix,
physical display, timing or historical admission implied.

The two MR scenarios are explicitly unavailable without an authorized
configured disposable forge/account and actual MR responses. Exact source:
`useBrowserMrHandoff.ts` (2318fdb603fb4611e99a9890bea47ce1cd800ad7) and
`useClipboardMergeRequest.ts` (524574cfdf93d01edb511cbf1a8f2a24481ac484)
require `gitlabResolveMergeRequest`; native `gitlab_work_watch_mr`
validates configured host and invokes the real GitLab API before creating
the work document. The #408 remote close tests explicitly mock repo
connection and construct documents in store; warm diff tests use mocked
Renderer data. Local commit Changes is not sufficient to claim either
MR result. macOS and Windows native controls still unqualified; no
speculative driver or physical platform claims.

## Reuse and post-publication integration

Use the V13 successful .112 workflow's Fedora runtime, unprivileged uid/gid,
read-only source/input binds, private output mode 0700 and network none,
Xvfb/D-Bus session and normal extracted AppRun launch, no new general
framework or product build. Mount the exact previously proven
`scripts/e2e-published-plugin-linux.py` from smoke head
`f0bd6e060997e0a54d721667a915a72a110a4695` (file SHA-256
555588b2826aa0714bfbf82f668235f4727b9a06d9992e2981994902d233919d)
read-only. The new driver imports only that exact implementation and calls
existing owner/XID/navigation methods; no plugin setup or consent paths.

After root review, create only the new branch
`test/e2e-published-history-smoke-015114` from the exact public stable
source, with exactly the eight test-only additions listed in the dedicated
workflow. Its push starts one hosted Linux job; no master/PR/release
mutation, no manual rerun or other refs. The job checks ancestry, tree,
all source paths and the exact #408 record; fetches exact prior verifier
and V13 AX/Dockerfile source pins; runs local fixture guards; downloads
only the exact public Linux AppImage + BUILD/updater/signature; verifies
release ID, source, published state, immutable bytes and signature before
runtime. The previously proven Fedora container is built only for desktop
dependencies, not application code. The launcher generates an owned
private `/tmp/ge-published-plugin.*` fixture, copies the exact AppImage
from read-only inputs, and launches the ordinary extracted AppRun once
with UID/GID matched to hosted runner and network none; actual process
IDs, X11, native AX tree and input read-only mounts checked. The output
contains exact receipts, actual screenshots, verified Git before/after
and explicit MR unavailable records, without historical admission.
Failure stops and retains actual evidence; no fallback claims or blind retry.

## Staged source evidence

Exact source under #408: HistoryPanel 7db69ac9288303fb84f87258fca3c5b93e4805d8
(`button` with commit subject and short SHA, virtualized); HistoryCommitOverview
ed93c100220a528b78fe8ec94722fdbf922fd4c8 (named Commit details, file buttons,
Open commit changes); HistoryWorkspaceDetail
a307ccfef7203ec717c10e7ca2cf5f5460bb14d7 (Back to commit details);
CommitDetailView 4e16f181eed65b84bf7a44db28bb2d9059115377;
RepoWorkbenchTabs c1b6f640ba061cd5545053a58946fc71f770c888 (View history).
The geometry/role mapping still requires actual new signed-package native
qualification on the first run, not assumed successful by source.

Local deterministic guard: `python -B test_history_fixture.py -v` verifies sealed
release identity, strict public metadata and hosted-scope negative cases; constructs
and proves actual Git fixture, rejects invalid/unsafe roots, root UID,
mutation, non-private directories and repeated seeding, verifies geometry
limits and explicit unavailable MR receipts. This does not launch any
App or test its GUI.
