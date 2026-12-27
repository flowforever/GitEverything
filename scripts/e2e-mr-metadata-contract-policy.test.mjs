import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MR_METADATA_CONTRACT_POLICIES,
  verifyMrMetadataContractCase,
} from "./e2e-mr-metadata-contract-policy.mjs";

function report(id) {
  const list = MR_METADATA_CONTRACT_POLICIES[id].map(([path, title]) => ({
    path,
    title,
    status: "passed",
    fullName: "fixture " + title,
  }));
  return {
    platform: "linux",
    profile: "all-contract",
    outcome: "passed",
    exitCode: 0,
    reportSha256: "a".repeat(64),
    actualTests: {
      total: list.length,
      passed: list.length,
      failed: 0,
      pending: 0,
    },
    cases: [
      {
        id,
        level: "contract",
        platform: "linux",
        result: "subchecks-passed",
        assertions: list,
      },
    ],
  };
}
test("exact contract cases require every named entry/metadata assertion; no aggregate promotion", () => {
  for (const id of Object.keys(MR_METADATA_CONTRACT_POLICIES)) {
    verifyMrMetadataContractCase(report(id), "linux", id);
    for (const mutate of [
      (r) => r.cases[0].assertions.pop(),
      (r) => r.cases[0].assertions.push(r.cases[0].assertions[0]),
      (r) => (r.cases[0].assertions[0].path = "wrong"),
      (r) => (r.cases[0].assertions[0].status = "failed"),
      (r) => (r.cases[0].assertions[0].fullName = "wrong"),
      (r) => (r.actualTests.pending = 1),
      (r) => r.actualTests.passed--,
      (r) => (r.reportSha256 = "wrong"),
    ]) {
      const r = report(id);
      mutate(r);
      assert.throws(() => verifyMrMetadataContractCase(r, "linux", id));
    }
    assert.throws(() =>
      verifyMrMetadataContractCase(report(id), "windows", id),
    );
  }
  assert.throws(() =>
    verifyMrMetadataContractCase(report("GE-MR-001"), "linux", "GE-MR-005"),
  );
});
