// Whole renderer-side contract for GE-WT-001 only. Native Git bytes/refs and
// packaged behavior are independently required; this cannot credit them.
import assert from "node:assert/strict";

export const WT001_CONTRACT_POLICY = Object.freeze([
  [
    "src/test/pr-worktree-checkout.test.tsx",
    "renders both halves, and the plain half checks out once",
  ],
  [
    "src/test/pr-worktree-checkout.test.tsx",
    "the menu item opens the popover prefilled with the PR's in-repo folder",
  ],
  [
    "src/test/pr-worktree-checkout.test.tsx",
    "an existing worktree flips the popover to Open and Update",
  ],
  [
    "src/test/pr-worktree-checkout.test.tsx",
    "a cancelled confirm runs nothing and lands on the caret",
  ],
  [
    "src/test/worktrees-dialog-browse.test.tsx",
    "from a linked checkout the default sits under the main worktree",
  ],
  [
    "src/test/worktrees-dialog-browse.test.tsx",
    "holds Create while the worktree list hasn't named the main checkout",
  ],
  [
    "src/test/worktrees-dialog-browse.test.tsx",
    "Create Cancel and refusal retain the form without inventing a linked row; retry dispatches exact branch and path",
  ],
  [
    "src/test/worktrees-dialog-browse.test.tsx",
    "same branch creation in two independent repositories keeps command owner and linked paths distinct",
  ],
  [
    "src/test/recent-worktrees-panel.test.tsx",
    "opens same-name branch rows across repositories by their exact linked checkout rather than branch name",
  ],
]);
export function wt001ContractPolicy(env) {
  return env?.caseId === "GE-WT-001" &&
    env.level === "contract" &&
    env.platform === "linux"
    ? WT001_CONTRACT_POLICY
    : null;
}
export function verifyWt001ContractCase(report, platform, id) {
  assert.equal(id, "GE-WT-001");
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  const t = report.actualTests;
  assert.ok(
    Number.isSafeInteger(t.total) && t.total >= WT001_CONTRACT_POLICY.length,
  );
  assert.equal(t.passed, t.total);
  assert.equal(t.failed, 0);
  assert.equal(t.pending, 0);
  const cases = report.cases.filter((c) => c.id === id);
  assert.equal(cases.length, 1);
  const c = cases[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.assertions.length, WT001_CONTRACT_POLICY.length);
  for (const [path, title] of WT001_CONTRACT_POLICY) {
    const a = c.assertions.filter((r) => r.path === path && r.title === title);
    assert.equal(a.length, 1, "Missing/duplicate contract " + title);
    assert.equal(a[0].status, "passed");
    assert.ok(a[0].fullName?.endsWith(title));
  }
}
