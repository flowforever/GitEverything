import assert from "node:assert/strict";
import test from "node:test";
import {
  contractAssertions,
  rendererChecks,
  verifyInt004RawContract,
  verifyInt004RendererLogs,
  verifyInt004RendererMarkers,
} from "./e2e-integration-findings-candidate-policy.mjs";

const fixture = () => {
  const testResults = [...contractAssertions].map(([name, titles]) => ({
    name: "/fixture/repo/" + name,
    status: "passed",
    assertionResults: titles.map((title) => ({
      title,
      status: "passed",
      failureMessages: [],
    })),
  }));
  const total = testResults.flatMap((x) => x.assertionResults).length;
  return {
    success: true,
    numFailedTests: 0,
    numPendingTests: 0,
    numTodoTests: 0,
    numTotalTests: total,
    numPassedTests: total,
    testResults,
  };
};
test("all ten exact contract obligations are candidate-only", () => {
  assert.deepEqual(verifyInt004RawContract(fixture()), {
    caseId: "GE-INT-004",
    layer: "contract",
    requiredNamedAssertions: 10,
    rawTests: 10,
    candidateOnly: true,
    caseAdmitted: false,
  });
});
test("missing/duplicate/path/failed assertions cannot pass", () => {
  const x = fixture();
  x.testResults[3].assertionResults[0].title = "wrong";
  assert.throws(() => verifyInt004RawContract(x));
  const d = fixture();
  d.testResults[0].assertionResults[1].title =
    d.testResults[0].assertionResults[0].title;
  assert.throws(() => verifyInt004RawContract(d));
  const p = fixture();
  p.testResults[2].name = "/fixture/src/test/other.test.tsx";
  assert.throws(() => verifyInt004RawContract(p));
  const f = fixture();
  f.testResults[1].assertionResults[0].status = "failed";
  assert.throws(() => verifyInt004RawContract(f));
  for (const k of [
    "success",
    "numFailedTests",
    "numPendingTests",
    "numTodoTests",
  ]) {
    const b = fixture();
    b[k] = k === "success" ? false : 1;
    assert.throws(() => verifyInt004RawContract(b));
  }
});
test("original four marks never satisfy the fifth cross-provider check", () => {
  const rows = rendererChecks.map((check) => ({
    id: "GE-INT-004",
    check,
    variant: "light",
  }));
  assert.equal(verifyInt004RendererMarkers(rows).caseAdmitted, false);
  assert.throws(() => verifyInt004RendererMarkers(rows.slice(0, 4)));
  assert.throws(() =>
    verifyInt004RendererMarkers([...rows.slice(0, 4), rows[0]]),
  );
  assert.throws(() =>
    verifyInt004RendererMarkers([
      ...rows.slice(0, 4),
      { ...rows[4], variant: "dark" },
    ]),
  );
});
test("strict split producer logs reject failure and wrong suite", () => {
  const row = (check) =>
    "GE_RENDERER_CHECK " +
    JSON.stringify({ id: "GE-INT-004", check, variant: "light" });
  const s = {
    "tools-integrations": {
      conclusion: "passed",
      exitCode: 0,
      log: rendererChecks.slice(0, 4).map(row).join("\n"),
    },
    "findings-provider": {
      conclusion: "passed",
      exitCode: 0,
      log: row(rendererChecks[4]),
    },
  };
  assert.equal(verifyInt004RendererLogs(s).requiredMarkers, 5);
  assert.throws(() =>
    verifyInt004RendererLogs({
      ...s,
      "findings-provider": { ...s["findings-provider"], exitCode: 1 },
    }),
  );
  assert.throws(() =>
    verifyInt004RendererLogs({
      ...s,
      "findings-provider": {
        ...s["findings-provider"],
        conclusion: "failed",
        exitCode: 1,
      },
    }),
  );
  assert.throws(() =>
    verifyInt004RendererLogs({
      ...s,
      "findings-provider": {
        conclusion: "passed",
        exitCode: 0,
        log: row(rendererChecks[0]),
      },
    }),
  );
});
