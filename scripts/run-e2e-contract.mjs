// Actual Vitest execution + exact named subcheck evidence.
// A passing subset is never promoted to a complete E2E Case.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { sourceIdentity } from "./e2e-source-identity.mjs";
const SHA = /^[a-f0-9]{40}$/;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export function validateAssertions(registry, cases, fileExists = () => true) {
  assert.equal(registry.schema_version, 1);
  const byId = new Map(cases.map((c) => [c.id, c]));
  const seenCases = new Set();
  for (const entry of registry.cases) {
    assert.ok(byId.has(entry.id) && !seenCases.has(entry.id), "Unknown/duplicate case " + entry.id);
    seenCases.add(entry.id);
    const c = byId.get(entry.id);
    assert.ok(c.required_matrix.some((m) => m.level === entry.level && m.platform === entry.platform));
    assert.equal(entry.coverage, "partial-subchecks", "Subchecks must not claim complete coverage");
    assert.equal(entry.level, "contract");
    assert.ok(entry.assertions.length);
    const seen = new Set();
    for (const a of entry.assertions) {
      assert.match(a.path, /^src\/test\/[a-zA-Z0-9_-]+\.test\.tsx?$/);
      assert.ok(c.candidate_evidence.includes(a.path) && fileExists(a.path), "Unregistered/missing assertion path: " + entry.id + " " + a.path);
      assert.ok(a.title.trim() && !seen.has(a.path + "\0" + a.title), "Duplicate/empty assertion");
      seen.add(a.path + "\0" + a.title);
    }
  }
}
export function evaluateContract(registry, report, repoRoot, platform) {
  const byKey = new Map();
  for (const file of report.testResults ?? []) {
    const rel = path.relative(repoRoot, path.resolve(repoRoot, file.name)).split(path.sep).join("/");
    for (const a of file.assertionResults ?? []) {
      const key = rel + "\0" + a.title;
      const actual = byKey.get(key) ?? [];
      actual.push({ status: a.status, fullName: a.fullName ?? a.title, durationMs: a.duration ?? null });
      byKey.set(key, actual);
    }
  }
  return registry.cases.filter((c) => c.platform === platform).map((c) => {
    const assertions = c.assertions.map((a) => {
      const actual = byKey.get(a.path + "\0" + a.title) ?? [];
      const status = actual.length === 1 ? actual[0].status : actual.length ? "ambiguous" : "missing";
      return { ...a, status, fullName: actual.length === 1 ? actual[0].fullName : null, durationMs: actual.length === 1 ? actual[0].durationMs : null };
    });
    return { id: c.id, level: c.level, platform: c.platform, coverage: c.coverage,
      result: assertions.every((a) => a.status === "passed") ? "subchecks-passed" : "subchecks-not-passed",
      assertions };
  });
}

function git(args) {
  const r = spawnSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 4 * 1024 * 1024 });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
function main() {
  const registry = JSON.parse(readFileSync(path.join(root, "test/e2e/catalog/assertions.json"), "utf8"));
  const catalog = JSON.parse(readFileSync(path.join(root, "test/e2e/catalog/cases.json"), "utf8"));
  validateAssertions(registry, catalog.cases, (p) => existsSync(path.join(root, p)));
  const platform = { linux: "linux", win32: "windows", darwin: "macos" }[process.platform];
  assert.ok(platform);
  const sourceSha = git(["rev-parse", "HEAD"]), sourceTree = git(["rev-parse", "HEAD^{tree}"]);
  assert.match(sourceSha, SHA); assert.match(sourceTree, SHA);
  const dirty = git(["status", "--porcelain", "--untracked-files=no"]);
  assert.equal(dirty, "", "Commit tracked test/implementation changes before creating source evidence.");
  const out = process.env.GE_E2E_OUTPUT_DIR ? path.resolve(process.env.GE_E2E_OUTPUT_DIR) : mkdtempSync(path.join(os.tmpdir(), "ge-e2e-contract-"));
  mkdirSync(out, { recursive: true });
  const reportPath = path.join(out, "vitest-report.json");
  assert.ok(!existsSync(reportPath), "Refuse stale report; choose a fresh evidence directory");
  const profiles = registry.cases.filter((c) => c.platform === platform);
  assert.ok(profiles.length, "No mapped contract subchecks for this platform");
  const files = [...new Set(profiles.flatMap((c) => c.assertions.map((a) => a.path)))].sort();
  const mappedOnly = process.argv.includes("--mapped-only");
  const args = ["node_modules/vitest/vitest.mjs", "run", "--maxWorkers=2", "--reporter=json", "--outputFile=" + reportPath, ...(mappedOnly ? files : [])];
  const run = spawnSync(process.execPath, args, { cwd: root, env: { ...process.env, CI: "true" }, encoding: "utf8", timeout: 45 * 60 * 1000, maxBuffer: 32 * 1024 * 1024 });
  writeFileSync(path.join(out, "vitest-run.log"), (run.stdout ?? "") + (run.stderr ?? "") + (run.error ? String(run.error.code ?? run.error.name) : ""));
  const bytes = existsSync(reportPath) ? readFileSync(reportPath) : null;
  const raw = bytes ? JSON.parse(bytes) : { testResults: [] };
  const evaluated = evaluateContract(registry, raw, root, platform);
  const success = run.status === 0 && !run.signal && !run.error && evaluated.length === profiles.length && evaluated.every((c) => c.result === "subchecks-passed");
  const report = { schemaVersion: 1, sourceSha, sourceTree, sourceIdentity: sourceIdentity(root, process.env.GE_E2E_LOCAL_EQUIVALENT ?? null), platform, profile: mappedOnly ? "mapped-contract-only" : "all-contract",
    githubRunId: process.env.GITHUB_RUN_ID ?? null, completedAt: new Date().toISOString(),
    outcome: success ? "passed" : "failed", exitCode: run.status, reportSha256: bytes ? createHash("sha256").update(bytes).digest("hex") : null,
    actualTests: { total: raw.numTotalTests ?? null, passed: raw.numPassedTests ?? null, failed: raw.numFailedTests ?? null, pending: raw.numPendingTests ?? null },
    coverage: "Named contract subchecks only; no completed end-to-end Case, platform matrix, or official release baseline claim.", cases: evaluated };
  writeFileSync(path.join(out, "contract-case-evidence.json"), JSON.stringify(report, null, 2) + "\n");
  const all = evaluated.flatMap((c) => c.assertions);
  console.log("Contract evidence " + report.outcome + ": " + all.filter((a) => a.status === "passed").length + "/" + all.length + " named subchecks, " + evaluated.length + " Cases partially mapped. " + out);
  if (!success) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
