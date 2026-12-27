// Whole renderer-side contract for GE-GIT-003 only. Native Git bytes/refs and
// packaged behavior are independently required; this cannot credit them.
import assert from "node:assert/strict";

const branch = "src/test/branch-switcher-start-point.test.tsx";
const hist = "src/test/history-search.test.tsx";
export const GIT003_CONTRACT_POLICY = Object.freeze([
  [
    branch,
    "shows detached HEAD as read-only and holds the branch menu until checkout identity is known",
  ],
  [branch, "refuses checkout from alternate actions without calling Git"],
  [
    branch,
    "clean branch selection dispatches only exact checkout and ref even offline",
  ],
  [
    branch,
    "dirty switch Cancel has no write and Bring refuses overlap without retry or implicit stash",
  ],
  [
    branch,
    "dirty Bring success sends exact branch checkout without staging or auto-stash",
  ],
  [
    branch,
    "dirty switch explicitly stashes and reapply flag stays bound to exact target",
  ],
  [
    hist,
    "History checkout names exact commit, Cancel writes nothing and confirm dispatches only that SHA",
  ],
]);
export function git003ContractPolicy(env) {
  return env?.caseId === "GE-GIT-003" &&
    env.level === "contract" &&
    env.platform === "linux"
    ? GIT003_CONTRACT_POLICY
    : null;
}
export function verifyGit003ContractCase(report, platform, id) {
  assert.equal(id, "GE-GIT-003");
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  const t = report.actualTests;
  assert.ok(
    Number.isSafeInteger(t.total) && t.total >= GIT003_CONTRACT_POLICY.length,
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
  assert.equal(c.assertions.length, GIT003_CONTRACT_POLICY.length);
  for (const [path, title] of GIT003_CONTRACT_POLICY) {
    const a = c.assertions.filter((r) => r.path === path && r.title === title);
    assert.equal(a.length, 1, "Missing/duplicate contract " + title);
    assert.equal(a[0].status, "passed");
    assert.ok(a[0].fullName?.endsWith(title));
  }
}
