import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GIT003_CONTRACT_POLICY,
  git003ContractPolicy,
  verifyGit003ContractCase,
} from "./e2e-git-003-contract-policy.mjs";

const packet = () => ({
  platform: "linux",
  profile: "all-contract",
  outcome: "passed",
  exitCode: 0,
  reportSha256: "a".repeat(64),
  actualTests: { total: 7, passed: 7, failed: 0, pending: 0 },
  cases: [
    {
      id: "GE-GIT-003",
      level: "contract",
      platform: "linux",
      result: "subchecks-passed",
      assertions: GIT003_CONTRACT_POLICY.map(([path, title]) => ({
        path,
        title,
        fullName: "suite " + title,
        status: "passed",
      })),
    },
  ],
});
test("exact Linux contract scope and fixed actual named assertions", () => {
  assert.equal(
    git003ContractPolicy({
      caseId: "GE-GIT-003",
      level: "contract",
      platform: "linux",
    }),
    GIT003_CONTRACT_POLICY,
  );
  for (const env of [
    { caseId: "GE-GIT-003", level: "native", platform: "linux" },
    { caseId: "GE-GIT-003", level: "contract", platform: "windows" },
    { caseId: "GE-GIT-004", level: "contract", platform: "linux" },
  ])
    assert.equal(git003ContractPolicy(env), null);
  verifyGit003ContractCase(packet(), "linux", "GE-GIT-003");
});
test("refuses failed, missing, duplicate, wrong path, partial and pending assertions", () => {
  for (const mutate of [
    (r) => (r.outcome = "failed"),
    (r) => r.cases[0].assertions.pop(),
    (r) => (r.cases[0].assertions[0] = r.cases[0].assertions[1]),
    (r) => (r.cases[0].assertions[0].path = "src/test/fake.test.ts"),
    (r) => (r.cases[0].assertions[0].status = "pending"),
    (r) => (r.actualTests.failed = 1),
    (r) => (r.actualTests.pending = 1),
    (r) => r.cases.push(r.cases[0]),
  ]) {
    const r = packet();
    mutate(r);
    assert.throws(() => verifyGit003ContractCase(r, "linux", "GE-GIT-003"));
  }
});
