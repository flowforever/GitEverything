import assert from "node:assert/strict";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { verifyCaseAdmission } from "./e2e-case-admission.mjs";

const ID = /^GE-[A-Z]+-\d+$/;
const SHA = /^[a-f0-9]{40}$/;
const LEVELS = new Set(["contract", "renderer-e2e", "native", "packaged", "physical", "performance"]);
const PLATFORMS = new Set(["linux", "windows", "macos"]);
const STATUS = new Set(["planned", "candidate-mapped", "implemented", "verified", "failing", "flaky", "blocked", "quarantined", "retired"]);
const matrixKey = (value) => `${value.level}:${value.platform}`;

export function parsePlanCases(plan) {
  const matches = [...plan.matchAll(/^\| (GE-[A-Z]+-\d+) \| (P[012]) \| /gm)];
  assert.ok(matches.length > 0, "No case rows in E2E plan");
  const map = new Map();
  for (const [, id, priority] of matches) {
    assert.ok(!map.has(id), `Duplicate plan Case ID: ${id}`);
    map.set(id, priority);
  }
  return map;
}

function safeRepoPath(root, relative) {
  assert.equal(typeof relative, "string");
  assert.ok(relative && !relative.includes("\\") && !relative.includes("\0") &&
    !path.posix.isAbsolute(relative) && relative.split("/").every((p) => p !== ".." && p !== "." && p !== ""),
  `Unsafe evidence path: ${relative}`);
  const abs = path.resolve(root, relative);
  assert.ok(existsSync(abs), `Evidence path does not exist: ${relative}`);
  const resolved = realpathSync(abs);
  assert.ok(resolved.startsWith(realpathSync(root) + path.sep), `Evidence path escapes repository: ${relative}`);
}

function validateMatrix(matrix, id) {
  assert.ok(Array.isArray(matrix) && matrix.length > 0, `No required matrix for ${id}`);
  const seen = new Set();
  for (const entry of matrix) {
    assert.ok(LEVELS.has(entry.level) && PLATFORMS.has(entry.platform), `Invalid matrix for ${id}`);
    const key = matrixKey(entry);
    assert.ok(!seen.has(key), `Duplicate matrix entry ${id} ${key}`);
    seen.add(key);
  }
  return seen;
}

/** A candidate file is not a verified per-case result. Only recorded exact-SHA
 * evidence can satisfy a required matrix. */
export function validateCatalog(catalog, plan, root) {
  assert.equal(catalog.schema_version, 1);
  assert.ok(SHA.test(catalog.baseline?.merged_sha) && SHA.test(catalog.baseline?.tree), "Invalid baseline identity");
  const expected = parsePlanCases(plan);
  const rows = new Map();
  assert.ok(Array.isArray(catalog.cases), "Missing cases");
  for (const c of catalog.cases) {
    assert.ok(ID.test(c.id) && !rows.has(c.id), `Invalid or duplicate case ${c.id}`);
    assert.equal(c.priority, expected.get(c.id), `Plan mismatch ${c.id}`);
    assert.ok(c.journey?.trim() && c.area?.trim() && c.owner_area?.trim() && STATUS.has(c.status), `Invalid case metadata ${c.id}`);
    assert.ok(["existing-product", "future-plugin"].includes(c.scope), `Invalid scope ${c.id}`);
    const matrix = validateMatrix(c.required_matrix, c.id);
    assert.ok(Array.isArray(c.required_levels) && c.required_levels.every((level) => LEVELS.has(level)), `Invalid required levels for ${c.id}`);
    assert.ok(c.required_levels.every((level) => c.required_matrix.some((entry) => entry.level === level)), `Missing level matrix for ${c.id}`);
    assert.ok(Array.isArray(c.candidate_evidence), `Missing candidate evidence ${c.id}`);
    for (const candidate of c.candidate_evidence) safeRepoPath(root, candidate);
    assert.ok(Array.isArray(c.verified_results), `Missing verified results ${c.id}`);
    const records = new Set();
    const admitted = [];
    for (const result of c.verified_results) {
      const key = matrixKey(result);
      assert.ok(matrix.has(key) && !records.has(key), `Unexpected/duplicate result ${c.id} ${key}`);
      assert.ok(SHA.test(result.source_sha), `Unverified source SHA ${c.id}`);
      assert.ok(/^https:\/\/github\.com\/flowforever\/GitEverything\/actions\/runs\/\d+(?:\/[^\s]+)?$/.test(result.run_url) ||
        (result.level === "physical" && typeof result.evidence_id === "string" && result.evidence_id.trim()), `Missing run/evidence ${c.id}`);
      assert.ok(["passed", "failed", "flaky", "blocked", "skipped"].includes(result.conclusion), `Invalid result ${c.id}`);
      records.add(key);
      if (result.conclusion === "passed") {
        // A raw pass flag, SHA, and public run URL do not establish coverage.
        // Admission independently checks exact Case assertions and durable proof.
        safeRepoPath(root, result.evidence_file);
        verifyCaseAdmission(c, result, catalog.baseline, root);
        admitted.push({ ...result, admitted: true });
      } else admitted.push({ ...result, admitted: false });
    }
    if (c.status === "verified")
      assert.ok(c.verified_results.length === matrix.size &&
        admitted.every((r) => r.admitted && r.conclusion === "passed" && r.source_sha === catalog.baseline.merged_sha), `False verified status ${c.id}`);
    rows.set(c.id, { ...c, verified_results: admitted });
  }
  assert.equal(rows.size, expected.size, "Case catalog and plan have different case counts");
  for (const id of expected.keys()) assert.ok(rows.has(id), `Missing case ${id}`);
  return rows;
}

export function coverageReport(rows, exactSha) {
  assert.ok(SHA.test(exactSha), "Coverage requires a full source SHA");
  const existing = [...rows.values()].filter((c) => c.scope === "existing-product");
  const future = [...rows.values()].filter((c) => c.scope === "future-plugin");
  const layerLabels = {
    contract: "Contract / unit or integration",
    "renderer-e2e": "Renderer integration (fixed or mocked backend)",
    native: "Native WebDriver functional E2E",
    packaged: "Historical package-layer catalog",
    physical: "Physical device acceptance",
    performance: "Performance acceptance",
  };
  const totals = () => ({ required: 0, verified: 0, missing: 0 });
  const layerProgress = Object.fromEntries([...LEVELS].map((level) => [level, {
    label: layerLabels[level], ...totals(),
    byPlatform: Object.fromEntries([...PLATFORMS].map((platform) => [platform, totals()])),
  }]));
  const missing = [];
  for (const c of existing) {
    const passed = new Set(c.verified_results.filter((r) => r.admitted === true && r.conclusion === "passed" &&
      r.source_sha === exactSha).map(matrixKey));
    for (const cell of c.required_matrix) {
      const layer = layerProgress[cell.level];
      const platform = layer.byPlatform[cell.platform];
      const verified = passed.has(matrixKey(cell));
      for (const summary of [layer, platform]) {
        summary.required++;
        summary[verified ? "verified" : "missing"]++;
      }
      if (!verified) missing.push({ id: c.id, priority: c.priority, ...cell });
    }
  }
  const required = Object.values(layerProgress).reduce((total, layer) => total + layer.required, 0);
  const verified = Object.values(layerProgress).reduce((total, layer) => total + layer.verified, 0);
  assert.equal(required - verified, missing.length);
  return {
    exactSourceSha: exactSha,
    existingCases: existing.length,
    futureCases: future.length,
    candidateMapped: existing.filter((c) => c.candidate_evidence.length > 0).length,
    missingRequiredCells: missing.length,
    complete: missing.length === 0,
    layerProgress,
    historicalCrossLayerAdmission: {
      required, verified, missing: missing.length,
      scope: "Cross-layer admission only; not an E2E pass rate",
    },
    missing,
  };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const catalog = JSON.parse(readFileSync(path.join(root, "test/e2e/catalog/cases.json"), "utf8"));
  const plan = readFileSync(path.join(root, catalog.plan), "utf8");
  const rows = validateCatalog(catalog, plan, root);
  const exactSha = process.env.GE_E2E_BASELINE_SHA ?? catalog.baseline.merged_sha;
  const report = coverageReport(rows, exactSha);
  if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`Coverage inventory (not an E2E pass rate): ${report.existingCases} existing cases, ${report.futureCases} future, ${report.candidateMapped} candidate-mapped.`);
    for (const layer of Object.values(report.layerProgress)) {
      console.log(`- ${layer.label}: ${layer.verified}/${layer.required} exact admitted cells`);
    }
    const historical = report.historicalCrossLayerAdmission;
    console.log(`Historical cross-layer admission: ${historical.verified}/${historical.required}; ${historical.missing} missing exact-SHA evidence.`);
  }
  if (process.argv.includes("--require-complete") && !report.complete) {
    console.error("E2E baseline is NOT ready; catalog validity is not regression coverage.");
    process.exitCode = 1;
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
