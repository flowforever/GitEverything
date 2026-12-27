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
test("a raw pass flag, SHA and run URL are not admitted Case evidence", () => withRoot((root) => {
  const c = fixture();
  c.cases[0].verified_results = [{ level: "renderer-e2e", platform: "linux", source_sha: sha, run_url: "https://github.com/flowforever/GitEverything/actions/runs/123", conclusion: "passed" }];
  assert.throws(() => validateCatalog(c, plan, root));
  c.cases[0].verified_results[0].conclusion = "flaky";
  assert.equal(coverageReport(validateCatalog(c, plan, root), sha).complete, false);
  // Trying to supply the derived admitted flag directly cannot make it valid.
  c.cases[0].verified_results[0].admitted = true;
  assert.equal(coverageReport(validateCatalog(c, plan, root), sha).complete, false);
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

test("report separates unit, integration, native, packaged, physical and performance evidence", () => {
  const required_matrix = [
    { level: "contract", platform: "linux" },
    { level: "renderer-e2e", platform: "linux" },
    { level: "native", platform: "linux" },
    { level: "native", platform: "windows" },
    { level: "packaged", platform: "macos" },
    { level: "physical", platform: "macos" },
    { level: "performance", platform: "linux" },
  ];
  const verified_results = [
    {...required_matrix[0], admitted:true, conclusion:"passed", source_sha:sha},
    {...required_matrix[1], admitted:true, conclusion:"passed", source_sha:otherSha},
    {...required_matrix[2], admitted:true, conclusion:"passed", source_sha:sha},
    {...required_matrix[3], admitted:false, conclusion:"passed", source_sha:sha},
    {...required_matrix[4], admitted:true, conclusion:"failed", source_sha:sha},
  ];
  const existing = {id:"GE-APP-001", priority:"P0", scope:"existing-product", required_matrix, verified_results, candidate_evidence:[]};
  const future = {...existing, id:"GE-SEC-003", scope:"future-plugin"};
  const report = coverageReport(new Map([[existing.id,existing],[future.id,future]]), sha);
  assert.deepEqual(report.historicalCrossLayerAdmission, {required:7,verified:2,missing:5,scope:"Cross-layer admission only; not an E2E pass rate"});
  assert.equal(report.layerProgress.contract.verified, 1);
  assert.equal(report.layerProgress["renderer-e2e"].verified, 0);
  assert.deepEqual(report.layerProgress.native.byPlatform.linux,{required:1,verified:1,missing:0});
  assert.deepEqual(report.layerProgress.native.byPlatform.windows,{required:1,verified:0,missing:1});
  assert.equal(report.layerProgress.packaged.verified,0);
  assert.equal(report.layerProgress.physical.missing,1);
  assert.equal(report.layerProgress.performance.missing,1);
  assert.equal(report.complete,false);
});
