import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { coverageReport, parsePlanCases, validateCatalog } from "./check-e2e-catalog.mjs";

const sha = "a".repeat(40);
const otherSha = "b".repeat(40);
const plan = "| GE-APP-001 | P0 | Open |\n| GE-SEC-003 | P0 | Future |";
const matrix = [{ level: "renderer-e2e", platform: "linux" }];
function fixture() {
  return {
    schema_version: 1, baseline: { merged_sha: sha, tree: otherSha },
    cases: [
      { id: "GE-APP-001", priority: "P0", area: "app", owner_area: "app", journey: "Open app", scope: "existing-product", status: "candidate-mapped", required_levels: ["renderer-e2e"], required_matrix: matrix, candidate_evidence: ["test/example.mjs"], verified_results: [] },
      { id: "GE-SEC-003", priority: "P0", area: "sec", owner_area: "sec", journey: "Future plugin", scope: "future-plugin", status: "planned", required_levels: ["renderer-e2e"], required_matrix: matrix, candidate_evidence: [], verified_results: [] },
    ],
  };
}
function withRoot(fn) {
  const root = mkdtempSync(path.join(os.tmpdir(), "ge-e2e-catalog-"));
  try {
    mkdirSync(path.join(root, "test"));
    writeFileSync(path.join(root, "test/example.mjs"), "// candidate only");
    return fn(root);
  } finally { rmSync(root, { recursive: true, force: true }); }
}
test("plan identities are stable and duplicate IDs fail", () => {
  assert.equal(parsePlanCases(plan).size, 2);
  assert.throws(() => parsePlanCases(plan + "\n| GE-APP-001 | P1 | duplicate |"), /Duplicate/);
});
test("a candidate mapping is never a pass; future features do not block the old-product baseline", () => withRoot((root) => {
  const report = coverageReport(validateCatalog(fixture(), plan, root), sha);
  assert.equal(report.existingCases, 1);
  assert.equal(report.futureCases, 1);
  assert.equal(report.candidateMapped, 1);
  assert.equal(report.missingRequiredCells, 1);
  assert.equal(report.complete, false);
}));
test("exact SHA and actual run outcome are required to satisfy a matrix", () => withRoot((root) => {
  const c = fixture();
  c.cases[0].verified_results = [{ level: "renderer-e2e", platform: "linux", source_sha: otherSha, run_url: "https://github.com/flowforever/GitEverything/actions/runs/123", conclusion: "passed" }];
  assert.equal(coverageReport(validateCatalog(c, plan, root), sha).complete, false);
  c.cases[0].verified_results[0].source_sha = sha;
  c.cases[0].verified_results[0].conclusion = "flaky";
  assert.equal(coverageReport(validateCatalog(c, plan, root), sha).complete, false);
  c.cases[0].verified_results[0].conclusion = "passed";
  assert.equal(coverageReport(validateCatalog(c, plan, root), sha).complete, true);
}));
test("false verified status, missing/duplicate cases, unsafe evidence and incorrect source SHA fail", () => withRoot((root) => {
  const falseVerified = fixture(); falseVerified.cases[0].status = "verified";
  assert.throws(() => validateCatalog(falseVerified, plan, root), /False verified/);
  const missing = fixture(); missing.cases.pop();
  assert.throws(() => validateCatalog(missing, plan, root), /different case counts/);
  const duplicate = fixture(); duplicate.cases.push(duplicate.cases[0]);
  assert.throws(() => validateCatalog(duplicate, plan, root), /duplicate case/);
  const unsafe = fixture(); unsafe.cases[0].candidate_evidence = ["../outside"];
  assert.throws(() => validateCatalog(unsafe, plan, root), /Unsafe/);
}));
