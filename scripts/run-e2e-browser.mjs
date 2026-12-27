import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sourceIdentity } from "./e2e-source-identity.mjs";
import { evaluateRenderer } from "./e2e-renderer-evidence.mjs";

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
  evidenceScope: "suite-level renderer fixtures with explicit partial Case subchecks; no complete Case, native or physical evidence",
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
  GE_REVIEW_PERF_OUTPUT: path.join(output, "renderer-performance-baseline.json"),
  GE_SECURITY_SCREENSHOT_DIR: path.join(output, "security-privacy"),
  GE_UPDATER_SCREENSHOT_DIR: path.join(output, "stable-updater"),
  GE_AI_REVIEW_FAILURE_SCREENSHOT: path.join(output, "ai-review-failure.png"),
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
step("renderer-evidence-contract", process.execPath, ["--test", "scripts/e2e-renderer-evidence.test.mjs"], 20000);
const browserAvailable = step("chrome-version", chrome, ["--version"], 20000);
const fixtures = [
  ["modal", "test/modal-layout-browser/check.mjs"],
  ["desktop", "test/desktop-layout-browser/check.mjs"],
  ["repo", "test/apple-repo-browser/check.mjs"],
  ["review", "test/apple-review-browser/check.mjs"],
  ["preferences", "test/apple-review-browser/check-preferences.mjs"],
  ["security-privacy", "test/e2e/security-privacy-browser/check.mjs"],
  ["navigation", "test/apple-review-browser/navigation/check.mjs"],
  ["stable-updater", "test/e2e/stable-updater-browser/check.mjs"],
  ["updater-wake", "test/e2e/updater-wake-browser/check.mjs"],
  ["ai-review", "test/apple-review-browser/ai-journey-check.mjs"],
  ["mr-chat", "test/apple-review-browser/chat-journey-check.mjs"],
  ["mr-actions", "test/apple-review-browser/mr-actions/check.mjs"],
  ["mr-sections", "test/apple-review-browser/mr-sections/check.mjs"],
  ["mywork", "test/e2e/mywork-browser/check.mjs"],
  ["global-workspace", "test/e2e/global-workspace-browser/check.mjs"],
  ["agent-activity", "test/apple-repo-browser/agent-activity-journey-check.mjs"],
  ["clipboard-mr", "test/e2e/clipboard-mr-browser/check.mjs"],
  ["jira-review", "test/apple-review-browser/jira-journey-check.mjs"],
  ["mr-refresh", "test/apple-review-browser/mr-refresh/check.mjs"],
  ["repo-window", "test/e2e/repo-window-browser/check.mjs"],
  ["diff-media", "test/apple-review-browser/diff-media/check.mjs"],
  ["mr-entry", "test/e2e/mr-entry-browser/check.mjs"],
  ["ai-review-post", "test/apple-review-browser/ai-post-journey-check.mjs"],
  ["browser-handoff", "test/e2e/browser-handoff-browser/check.mjs"],
  ["profile-startup", "test/e2e/profile-startup-browser/check.mjs"],
  ["mr-metadata", "test/apple-review-browser/mr-metadata/check.mjs"],
  ["session-cost", "test/apple-repo-browser/session-cost-journey-check.mjs"],
  ["profile-relocate", "test/e2e/profile-relocate-browser/check.mjs"],
];
if (browserAvailable) {
  step("modal", process.execPath, [fixtures[0][1]], 180000);
  if (step("build-fixtures", process.execPath, ["test/desktop-layout-browser/build-all.mjs"], 300000)) {
    for (const [name, script] of fixtures.slice(1)) step(name, process.execPath, [script], ["preferences", "profile-startup", "profile-relocate", "updater-wake"].includes(name) ? 360000 : 240000);
  } else for (const [name] of fixtures.slice(1)) run.steps.push({ name, conclusion: "blocked", reason: "fixture build failed" });
} else {
  for (const [name] of fixtures) run.steps.push({ name, conclusion: "blocked", reason: "Chrome preflight failed" });
}
assert.equal(process.platform, "linux", "Current Case evidence registry is Linux renderer only");
const registry = JSON.parse(readFileSync(path.join(root, "test/e2e/catalog/renderer-assertions.json"), "utf8"));
const catalog = JSON.parse(readFileSync(path.join(root, "test/e2e/catalog/cases.json"), "utf8"));
const suites = Object.fromEntries(fixtures.map(([name]) => {
  const conclusion = run.steps.find((s) => s.name === name)?.conclusion ?? "missing";
  let log = "";
  try { log = readFileSync(path.join(output, name + ".log"), "utf8"); } catch { /* missing markers fail */ }
  return [name, { log, conclusion }];
}));
const evidence = evaluateRenderer(registry, catalog.cases, suites);
writeFileSync(path.join(output, "renderer-case-evidence.json"), JSON.stringify({
  schemaVersion: 1, platform: "linux", layer: "renderer-e2e", sourceSha, sourceTree: run.sourceTree,
  sourceIdentity: run.sourceIdentity, githubRunId: run.sourceRun, completedAt: new Date().toISOString(),
  scope: "Real Chromium with production app source and synthetic service boundaries; profile-startup/profile-relocate/updater-wake use Vite development compilation, other fixtures use production builds; partial subchecks only.",
  ...evidence,
}, null, 2) + "\n");
run.steps.push({ name: "renderer-case-evidence", conclusion: evidence.outcome === "subchecks-passed" ? "passed" : "failed" });
console.log("Renderer named checks: " + evidence.checks.filter((c) => c.result === "passed").length + "/" + evidence.checks.length);
run.completedAt = new Date().toISOString();
run.conclusion = run.steps.every((s) => s.conclusion === "passed") && fixtures.every(([name]) =>
  run.steps.some((s) => s.name === name && s.conclusion === "passed")) ? "passed" : "failed";
writeFileSync(path.join(output, "browser-suite-result.json"), JSON.stringify(run, null, 2) + "\n");
console.log("Evidence directory: " + output);
if (run.conclusion !== "passed") process.exitCode = 1;
