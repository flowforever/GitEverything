// Whole-layer evidence requirements reviewed against the released-product Case
// criteria. Fixed independently of the mutable candidate registry. These
// policies admit neither native/packaged execution nor the whole Case.
import assert from "node:assert/strict";

const variants = ["vertical/light", "compact/dark"];
const rows = (id, suite, names) =>
  names.flatMap((check) =>
    variants.map((variant) => ({ id, suite, check, variant })),
  );
const titles = (path, names) => names.map((title) => [path, title]);

export const GIT_LAYER_RENDERER_POLICIES = Object.freeze({
  // Renderer owns selection, validation, dedup, refusal/retry and persistence;
  // the native lane must still prove filesystem scans and main-worktree filtering.
  "GE-REP-002": rows("GE-REP-002", "desktop", [
    "real-auto-scan-cancel-identity-dedup-and-partial-warning",
    "real-auto-scan-same-name-selected-batch-retry-exact-store",
    "real-auto-scan-reload-dedup-and-no-new-tabs-or-clone",
  ]),
  // Read-only branch list/path selection is exercised by the actual Compare
  // popup as well as History, Tags and Blame. All exact revision/copy/paging
  // assertions must succeed; selecting a target must never write Git.
  "GE-GIT-005": rows("GE-GIT-005", "repo", [
    "real-history-prefix-search-select-copy-and-exact-diff",
    "real-history-load-more-then-local-filter",
    "real-tags-filter-exact-commit-target-retains-selection",
    "real-historical-file-blame-exact-revision-and-return",
    "real-local-branch-compare-exact-refs-no-write",
  ]),
  // The named GE-WT-004 marker is a prerequisite, not proof of its entire
  // Case: it proves before/report events with no Git evidence do not follow.
  "GE-WT-003": [
    ...rows("GE-WT-004", "repo", [
      "real-edit-pulse-clears-without-inventing-git-change",
    ]),
    ...rows("GE-WT-003", "repo", [
      "real-two-file-follow-requires-git-evidence-keeps-focus",
      "real-disable-retains-selection-reenable-only-new-events",
    ]),
  ],
});

export const GIT_LAYER_CONTRACT_POLICIES = Object.freeze({
  "GE-REP-002": titles("src/test/repository-auto-scan.test.tsx", [
    "hides existing checkouts and adds only the selected checkout, not its same-name sibling",
    "hides only the saved checkout and its filesystem alias, not case-distinct or linked checkouts",
    "adds all eligible results on one click and selects only failed items for retry",
    "does not scan if the native folder picker is cancelled",
    "distinguishes empty results from an incomplete scan and failure",
  ]),
  // Exact read-only History and tag selection, Compare refs, historical blame,
  // and actual immutable Commit Detail paints; native mutation is not implied.
  "GE-GIT-005": [
    ...titles("src/test/history-search.test.tsx", [
      "finds a commit beyond the loaded pages by an uppercase, padded prefix",
      "accepts a full 64-char id",
      "lists every on-branch match of an ambiguous prefix, in wire order",
      "copies the exact full searched SHA rather than the abbreviated row label or another matching commit",
      "loads the next exact history page once, locally filters its unique commit and retains exact selection without a search-all read",
    ]),
    ...titles("src/test/repo-tag-table.test.tsx", [
      "displays fetched commit information and keeps row selection and filtering",
      "filters by tag name, exposes the exact full target SHA and preserves selection on clearing without checkout",
    ]),
    ...titles("src/test/compare-remote-picker.test.tsx", [
      "stores a local pick bare and never fetches",
      "selects the exact slashed local compare ref, reads exact repo and pair, and replaces old commits without fetching or adding a remote",
    ]),
    ...titles("src/test/blame-dialog-rev.test.tsx", [
      "reads the exact repository path and full historical revision, never substituting working-tree blame on revision failure",
    ]),
    ...titles("src/test/repo-commit-diff-exact.test.tsx", [
      "paints modified Commit Detail with exact parent and commit path counts hunk rows",
      "paints added Commit Detail with exact parent and commit path counts hunk rows",
      "paints deleted Commit Detail with exact parent and commit path counts hunk rows",
      "paints renamed Commit Detail with exact parent and commit path counts hunk rows",
    ]),
  ],
  // Contract owns linked-only view, exact navigation/refresh, protections,
  // preview cancellation and clean/dirty removal confirmation. Actual Git
  // deletion and real UI all-worktrees removal still need independent layers.
  "GE-WT-002": [
    ...titles("src/test/recent-worktrees-panel.test.tsx", [
      "lists all unique local worktrees across repositories by HEAD commit, excluding main checkouts and internal sessions",
      "uses linked-only passive reads, filters by repository, branch and path, and sorts known HEAD times",
      "filters status across unloaded rows, protects current and locked checkouts, and previews dirty removal",
      "opens the exact selected checkout and refreshes the inventory",
    ]),
    ...titles("src/test/delete-worktree-preview.test.tsx", [
      "shows both statuses of a renamed file and untracked files, then explicitly forces removal",
      "requires a new confirmation when a new path appears",
      "does not force a clean worktree",
      "prevents removal if the status read fails",
      "keeps locked worktrees protected even with a known list",
    ]),
  ],
  // Actual ChangesPanel and DiffViewer share the real agent/Git reads; the
  // contract also requires user control, queue interruption and exact isolation.
  "GE-WT-003": [
    ...titles("src/test/agent-file-progress.test.tsx", [
      "follows only a fresh unambiguous event verified by a subsequent Git read",
      "opts into automatic tracking once and restores manual selections when turned off",
      "shows a shell-observed Git change without claiming confirmed authorship",
      "loads worktree activity in automatic mode with no manual selections",
      "can pause Follow latest and opens only diff-confirmed history rows",
      "shows each confirmed file in a batch, waits before switching, and stops on manual scroll",
    ]),
    ...titles("src/test/agent-progress-work-tabs.test.tsx", [
      "counts distinct editing files only on their checkout and keeps compact tabs dot-only",
    ]),
    ...titles("src/test/e2e-worktree-follow-contract.test.tsx", [
      "actual Changes follows each independently Git-confirmed file in order without moving user focus or following a foreign checkout",
      "actual Follow latest switch retains manual selection while off, does not replay old reports after re-enable and follows only a new Git-confirmed report",
      "actual Changes keeps selection on a stale failed Git read and follows the exact reported path only after a successful new Git status",
      "actual Changes stops activity and automatic file selection when the checkout observation scope is disabled despite later confirmed Git changes",
    ]),
  ],
});

export function verifyGitLayerRendererCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  assert.ok(
    Object.hasOwn(GIT_LAYER_RENDERER_POLICIES, id),
    "No complete renderer policy",
  );
  const expected = GIT_LAYER_RENDERER_POLICIES[id];
  const prerequisite = (c) =>
    expected.some((e) => e.id === c.id && e.suite === c.suite);
  const matches = report.checks.filter((c) => c.id === id || prerequisite(c));
  assert.equal(matches.length, expected.length, "Missing/extra Case markers");
  for (const row of expected) {
    const found = matches.filter((c) =>
      Object.entries(row).every(([k, v]) => c[k] === v),
    );
    assert.equal(
      found.length,
      1,
      "Missing/duplicate marker " + JSON.stringify(row),
    );
    assert.equal(found[0].result, "passed");
  }
}

export function verifyGitLayerContractCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  assert.ok(
    Object.hasOwn(GIT_LAYER_CONTRACT_POLICIES, id),
    "No complete contract policy",
  );
  const expected = GIT_LAYER_CONTRACT_POLICIES[id];
  const tests = report.actualTests;
  assert.ok(
    Number.isSafeInteger(tests?.total) && tests.total >= expected.length,
  );
  assert.equal(tests.passed, tests.total);
  assert.equal(tests.failed, 0);
  assert.equal(tests.pending, 0);
  const cases = report.cases.filter((c) => c.id === id);
  assert.equal(cases.length, 1, "Missing/duplicate Case");
  const c = cases[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.assertions.length, expected.length);
  for (const [path, title] of expected) {
    const actual = c.assertions.filter(
      (a) => a.path === path && a.title === title,
    );
    assert.equal(actual.length, 1, "Missing/duplicate contract " + title);
    assert.equal(actual[0].status, "passed");
    assert.ok(actual[0].fullName?.endsWith(title));
  }
}
