# Historical plugin experiment scope assertions

The refactor experiment used one changing reserved manual workflow. Its old
job topology is not the ordinary master CI topology, and squash integration
does not reconnect every experimental Git ancestor. These source scope
assertions must not be run against an unrelated live `HEAD` or interpreted
as a fresh historical or production pass.

The exact original 38 failing test declarations from PR #382 source
`cdc30bbe873618882fc6b1ab662c10cd0606edeb` (actual quality job
`163152957378`) are preserved in
`test/fixtures/plugin-historical-experiment-archive.json`, with original
full test/guard Git blob IDs, original line, exact historical predecessor and
its workflow blob ID. Of these, 33 describe historical experiment workflow
scope. Their unchanged scope validators, positive/negative synthetic tests,
receipt validators and evidence checks remain in ordinary source tests.
A separate ordinary test verifies the archive custody and current live
E2E/frontend/standalone Worker gates. It does **not** claim that those 33
historical workflow assertions ran again.

Five still meaningful compatibility/current tests are retained and corrected:
the descriptor LF/CRLF digest and old SDK downgrade checks read exact
offline immutable source snapshots, the user-approved future-Agent wording
checks the exact planned matrix and candidate-vs-verified boundary, and the
current first-party Worktree producer/consumer checks its actual fixed
reviewed pins. Relevant native companion credential/EOF and Windows-only
producer/ACL checks remain live separately. No ledger or production
authority is changed.

## Reproduce a historical branch-specific assertion

Obtain the actual original experiment successor SHA from its authenticated
run/commit record. This archive does not claim to identify that successor
for every test. Use a separate **clean, exact historical checkout**, with
the actual original predecessor and test objects available. Do not move
master, manufacture a fake Git history, or restore an obsolete workflow on
the current branch. For the selected archive entry, verify `git rev-parse
HEAD` equals the actual historical successor, `git rev-parse HEAD^`
equals `historicalParent`, `git rev-parse HEAD:<path>` equals
`originalBlob`, and `git rev-parse HEAD:<guardPath>` equals `guardBlob`.
Verify `git rev-parse <historicalParent>:.github/workflows/e2e-regression.yml`
equals `parentWorkflowBlob`. If any of these are unavailable or mismatched,
record reproduction as unavailable rather than guessing an object.

Then in that exact historical checkout, run only the original named Node
assertion using Node's `--test-name-pattern` and the original test path from
the archive. This is source verification only; it must not dispatch old
workflows or run new App/provider/packaging work. Do not attribute a result
to today's code or to the formal signed historical baseline.

Current source tests use verified exact offline input blobs in
`test/fixtures/plugin-historical-source-snapshots.json`. They check raw
byte count, SHA-256 and Git blob SHA-1 before use. These are historical
source fixtures; no private key, executable artifact, Git revision creation,
external provider or trust enrollment is included.
