import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sourceIdentity } from "./e2e-source-identity.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = process.env.GE_E2E_OUTPUT_DIR
  ? path.resolve(process.env.GE_E2E_OUTPUT_DIR)
  : mkdtempSync(path.join(os.tmpdir(), "ge-e2e-report-"));
mkdirSync(output, { recursive: true });
const head = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" });
assert.equal(head.status, 0);
const sourceSha = head.stdout.trim();
const tree = spawnSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" });
assert.equal(tree.status, 0);
const chrome = process.env.CHROME_BIN ?? "google-chrome";
const run = {
  schemaVersion: 1, sourceSha, sourceTree: tree.stdout.trim(),
  sourceIdentity: sourceIdentity(root, process.env.GE_E2E_LOCAL_EQUIVALENT ?? null),
  profile: process.env.GE_E2E_PROFILE ?? "browser-regression",
  startedAt: new Date().toISOString(),
  platform: process.platform,
  sourceRun: process.env.GITHUB_RUN_ID ?? null,
  evidenceScope: "suite-level renderer fixtures; not individual Case, native or physical evidence",
  steps: [],
};
const env = { ...process.env, CHROME_BIN: chrome,
  VITE_GITDESKTOP_FORK_STABLE: "1",
  GE_VISUAL_FIXTURE_DIST: path.join(output, "fixtures"),
  GE_DESKTOP_FIXTURE_DIST: path.join(output, "fixtures"),
  GE_DESKTOP_REUSE: "1",
  APPLE_REPO_FIXTURE_DIST: path.join(output, "fixtures"),
  APPLE_REPO_REUSE: "1",
  GE_REVIEW_FIXTURE_DIST: path.join(output, "fixtures"),
  GE_REVIEW_REUSE: "1",
  GE_DESKTOP_CAPTURE_DIR: path.join(output, "desktop"),
  APPLE_REPO_SCREENSHOT_DIR: path.join(output, "repo"),
  GE_REVIEW_SCREENSHOT_DIR: path.join(output, "review"),
  GE_REVIEW_PREFS_SCREENSHOT_DIR: path.join(output, "preferences"),
};
function step(name, command, args, timeout) {
  const started = Date.now();
  const result = spawnSync(command, args, { cwd: root, env, encoding: "utf8", maxBuffer: 24 * 1024 * 1024, timeout });
  const log = (result.stdout ?? "") + (result.stderr ?? "") +
    (result.error ? String(result.error.code ?? result.error.name) : "");
  writeFileSync(path.join(output, name + ".log"), log);
  const passed = result.status === 0 && !result.error && !result.signal;
  run.steps.push({ name, conclusion: passed ? "passed" : "failed", exitCode: result.status, durationMs: Date.now() - started, timedOut: result.error?.code === "ETIMEDOUT" });
  console.log(name + ": " + (passed ? "passed" : "failed"));
  if (!passed) console.error(log.slice(-12000));
  return passed;
}
const browserAvailable = step("chrome-version", chrome, ["--version"], 20000);
const fixtures = [
  ["modal", "test/modal-layout-browser/check.mjs"],
  ["desktop", "test/desktop-layout-browser/check.mjs"],
  ["repo", "test/apple-repo-browser/check.mjs"],
  ["review", "test/apple-review-browser/check.mjs"],
  ["preferences", "test/apple-review-browser/check-preferences.mjs"],
];
if (browserAvailable) {
  step("modal", process.execPath, [fixtures[0][1]], 180000);
  if (step("build-fixtures", process.execPath, ["test/desktop-layout-browser/build-all.mjs"], 300000)) {
    for (const [name, script] of fixtures.slice(1)) step(name, process.execPath, [script], 240000);
  } else for (const [name] of fixtures.slice(1)) run.steps.push({ name, conclusion: "blocked", reason: "fixture build failed" });
} else {
  for (const [name] of fixtures) run.steps.push({ name, conclusion: "blocked", reason: "Chrome preflight failed" });
}
run.completedAt = new Date().toISOString();
run.conclusion = run.steps.every((s) => s.conclusion === "passed") && fixtures.every(([name]) =>
  run.steps.some((s) => s.name === name && s.conclusion === "passed")) ? "passed" : "failed";
writeFileSync(path.join(output, "browser-suite-result.json"), JSON.stringify(run, null, 2) + "\n");
console.log("Evidence directory: " + output);
if (run.conclusion !== "passed") process.exitCode = 1;
