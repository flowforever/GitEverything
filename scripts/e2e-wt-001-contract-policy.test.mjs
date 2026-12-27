import assert from "node:assert/strict";
import { test } from "node:test";
import {
  verifyWt001ContractCase,
  WT001_CONTRACT_POLICY,
  wt001ContractPolicy,
} from "./e2e-wt-001-contract-policy.mjs";

const packet = () => ({
  platform: "linux",
  profile: "all-contract",
  outcome: "passed",
  exitCode: 0,
  reportSha256: "a".repeat(64),
  actualTests: { total: 9, passed: 9, failed: 0, pending: 0 },
  cases: [
    {
      id: "GE-WT-001",
      level: "contract",
      platform: "linux",
      result: "subchecks-passed",
      assertions: WT001_CONTRACT_POLICY.map(([path, title]) => ({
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
    wt001ContractPolicy({
      caseId: "GE-WT-001",
      level: "contract",
      platform: "linux",
    }),
    WT001_CONTRACT_POLICY,
  );
  for (const env of [
    { caseId: "GE-WT-001", level: "native", platform: "linux" },
    { caseId: "GE-WT-001", level: "contract", platform: "windows" },
    { caseId: "GE-WT-002", level: "contract", platform: "linux" },
  ])
    assert.equal(wt001ContractPolicy(env), null);
  verifyWt001ContractCase(packet(), "linux", "GE-WT-001");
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
    assert.throws(() => verifyWt001ContractCase(r, "linux", "GE-WT-001"));
  }
});
