// Candidate-only exact raw assertion roster; outer proof policy must bind actual
// source, artifact, run/job/workflow before any admission. No native/signed claim.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
export const contractAssertions = new Map([
  [
    "src/test/actions-panel-workflows.test.tsx",
    [
      "each row names its latest facet-free run, or that none is loaded",
      "a never-loaded facet-free read leaves every row unloaded",
      "100 workflows offer Show all (100)",
    ],
  ],
  [
    "src/test/actions-panel-filters.test.tsx",
    [
      "picking Status Failed calls the hook with { status: 'failure' }",
      "a detached HEAD under a pressed This branch sends no branch",
    ],
  ],
  [
    "src/test/findings-provider-provenance.test.tsx",
    [
      "routes only the exact active provider and never paints a late same-name GitHub response into Bitbucket or GitLab",
      "retains exact failed-scan annotation severity and identity through a failed page growth, then explicit retry",
      "opens the exact immutable GitLab artifact finding and pipeline, never checkout branch or a second provider read",
    ],
  ],
  [
    "src/test/tools-source-read-contract.test.tsx",
    [
      "scans only explicit markers on the exact checkout, retains failed refresh rows, and keeps blame and disk fallback distinct",
      "pins CI page filters and retains loaded runs on next-page failure, then reads only the exact expanded provider job log",
    ],
  ],
]);
export const rendererChecks = [
  "gitlab-artifact-findings-fallback-failed-source-partial-forbidden-expired-exact-blob",
  "findings-pagination-grows-single-pipeline-limit-and-refresh-failure-keeps-loaded-rows",
  "code-todo-marker-scopes-native-read-exact-blame-and-degraded-rescan",
  "ci-pipeline-pagination-dedup-running-job-no-log-read-exact-archived-job-id-retry",
  "findings-cross-provider-late-response-exact-scope-and-unknown-severity",
];
export function verifyInt004RawContract(raw) {
  assert.equal(raw.success, true);
  assert.equal(raw.numFailedTests, 0);
  assert.equal(raw.numPendingTests, 0);
  assert.equal(raw.numTodoTests, 0);
  assert.equal(raw.numTotalTests, raw.numPassedTests);
  const all = raw.testResults.flatMap((r) => r.assertionResults);
  assert.equal(all.length, raw.numTotalTests);
  assert.ok(
    all.every((a) => a.status === "passed" && a.failureMessages.length === 0),
  );
  let count = 0;
  for (const [path, titles] of contractAssertions) {
    const suites = raw.testResults.filter((r) => {
      const n = r.name.replaceAll("\\", "/");
      return n === path || n.endsWith("/" + path);
    });
    assert.equal(suites.length, 1, "missing or ambiguous suite " + path);
    assert.equal(suites[0].status, "passed");
    for (const title of titles) {
      const rows = suites[0].assertionResults.filter((a) => a.title === title);
      assert.equal(rows.length, 1, "missing or ambiguous title " + title);
      assert.equal(rows[0].status, "passed");
      assert.deepEqual(rows[0].failureMessages, []);
      count++;
    }
  }
  return {
    caseId: "GE-INT-004",
    layer: "contract",
    requiredNamedAssertions: count,
    rawTests: raw.numPassedTests,
    candidateOnly: true,
    caseAdmitted: false,
  };
}
export function verifyInt004RendererMarkers(rows) {
  const found = rows.filter((r) => r.id === "GE-INT-004");
  assert.equal(found.length, rendererChecks.length);
  for (const check of rendererChecks)
    assert.equal(
      found.filter((r) => r.check === check && r.variant === "light").length,
      1,
      "missing or ambiguous marker " + check,
    );
  return {
    caseId: "GE-INT-004",
    layer: "renderer-e2e",
    requiredMarkers: rendererChecks.length,
    candidateOnly: true,
    caseAdmitted: false,
  };
}
export function verifyInt004RendererLogs(suites) {
  assert.deepEqual(Object.keys(suites).sort(), [
    "findings-provider",
    "tools-integrations",
  ]);
  const records = [];
  for (const [suite, result] of Object.entries(suites)) {
    assert.equal(
      result.conclusion,
      "passed",
      "actual browser suite failed " + suite,
    );
    assert.equal(result.exitCode, 0, "wrong actual browser process exit");
    assert.equal(typeof result.log, "string");
    for (const line of result.log.split(/\r?\n/)) {
      if (!line.startsWith("GE_RENDERER_CHECK ")) continue;
      const marker = JSON.parse(line.slice("GE_RENDERER_CHECK ".length));
      assert.deepEqual(Object.keys(marker).sort(), ["check", "id", "variant"]);
      if (marker.id !== "GE-INT-004") continue;
      assert.ok(
        (suite === "findings-provider"
          ? [rendererChecks[4]]
          : rendererChecks.slice(0, 4)
        ).includes(marker.check),
        "wrong suite producer",
      );
      records.push(marker);
    }
  }
  return verifyInt004RendererMarkers(records);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  assert.equal(process.argv.length, 3);
  console.log(
    JSON.stringify(
      verifyInt004RawContract(
        JSON.parse(readFileSync(process.argv[2], "utf8")),
      ),
    ),
  );
}
