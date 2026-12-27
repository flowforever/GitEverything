import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DIFF_LAYER_CONTRACT_POLICIES,
  verifyDiffLayerContractCase,
} from "./e2e-diff-layer-policy.mjs";

// Synthetic validator data only. Never a catalog evidence report.
const report = (id) => {
  const exact = DIFF_LAYER_CONTRACT_POLICIES[id];
  return {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: { total: 99, passed: 99, failed: 0, pending: 0 },
    cases: [
      {
        id,
        platform: "linux",
        level: "contract",
        result: "subchecks-passed",
        assertions: exact.map(([path, title]) => ({
          path,
          title,
          fullName: title,
          status: "passed",
        })),
      },
    ],
  };
};

test("only complete definition and edge gesture contract layers have a fixed policy", () => {
  assert.deepEqual(Object.keys(DIFF_LAYER_CONTRACT_POLICIES), [
    "GE-DIF-011",
    "GE-DIF-013",
  ]);
  for (const [id, count] of [
    ["GE-DIF-011", 17],
    ["GE-DIF-013", 14],
  ]) {
    const exact = DIFF_LAYER_CONTRACT_POLICIES[id];
    assert.equal(exact.length, count);
    assert.equal(new Set(exact.map((a) => JSON.stringify(a))).size, count);
    verifyDiffLayerContractCase(report(id), "linux", id);
    assert.throws(() =>
      verifyDiffLayerContractCase(report(id), "linux", "GE-DIF-012"),
    );
    assert.throws(() => verifyDiffLayerContractCase(report(id), "macos", id));
  }
});
test("reject missing direction/definition, integration, duplicate, skipped, unrelated and incomplete reports", () => {
  for (const id of Object.keys(DIFF_LAYER_CONTRACT_POLICIES))
    for (const mutate of [
      (r) => r.cases[0].assertions.shift(),
      (r) => r.cases[0].assertions.pop(),
      (r) => (r.cases[0].assertions[1] = r.cases[0].assertions[0]),
      (r) => (r.cases[0].assertions[0].path = "src/test/unrelated.test.ts"),
      (r) => (r.cases[0].assertions[0].title = "generic test"),
      (r) => (r.cases[0].assertions[0].fullName = "generic test"),
      (r) => (r.cases[0].assertions[0].status = "pending"),
      (r) => r.cases.push(r.cases[0]),
      (r) => (r.cases[0].result = "candidate-mapped"),
      (r) => (r.cases[0].level = "renderer-e2e"),
      (r) => (r.actualTests.pending = 1),
      (r) => (r.actualTests.passed = 98),
      (r) => (r.actualTests.total = 1),
      (r) => (r.exitCode = 1),
      (r) => (r.reportSha256 = "not-a-digest"),
      (r) => (r.profile = "fast"),
    ]) {
      const r = report(id);
      mutate(r);
      assert.throws(() => verifyDiffLayerContractCase(r, "linux", id));
    }
});
