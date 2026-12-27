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
  GE_REPO_PERF_OUTPUT: path.join(output, "renderer-repo-performance-baseline.json"),
  GE_REVIEW_PERF_OUTPUT: path.join(output, "renderer-performance-baseline.json"),
  GE_SECURITY_SCREENSHOT_DIR: path.join(output, "security-privacy"),
  GE_UPDATER_SCREENSHOT_DIR: path.join(output, "stable-updater"),
  GE_AI_REVIEW_FAILURE_SCREENSHOT: path.join(output, "ai-review-failure.png"),
};
function step(name, command, args, timeout, extraEnv = {}) {
  const started = Date.now();
  const result = spawnSync(command, args, { cwd: root, env: { ...env, ...extraEnv }, encoding: "utf8", maxBuffer: 24 * 1024 * 1024, timeout });
  const log = (result.stdout ?? "") + (result.stderr ?? "") +
    (result.error ? String(result.error.code ?? result.error.name) : "") +
    (result.signal ? "\nChild process signal: " + result.signal + "\n" : "");
  writeFileSync(path.join(output, name + ".log"), log);
  const passed = result.status === 0 && !result.error && !result.signal;
  run.steps.push({ name, conclusion: passed ? "passed" : "failed", exitCode: result.status, signal: result.signal ?? null, durationMs: Date.now() - started, timedOut: result.error?.code === "ETIMEDOUT" });
  console.log(name + ": " + (passed ? "passed" : "failed"));
  if (!passed) console.error(log.slice(-12000));
  return passed;
}
step("renderer-evidence-contract", process.execPath, ["--test", "scripts/e2e-renderer-evidence.test.mjs"], 20000);
const browserAvailable = step("chrome-version", chrome, ["--version"], 20000);
const fixtures = [
  ["modal", "test/modal-layout-browser/check.mjs"],
  ["desktop", "test/desktop-layout-browser/check.mjs"],
  ["repo-performance", "test/desktop-layout-browser/repo-performance-check.mjs"],
  ["repo", "test/apple-repo-browser/check.mjs"],
  ["review", "test/apple-review-browser/check.mjs"],
  ["preferences", "test/apple-review-browser/check-preferences.mjs"],
  ["security-privacy", "test/e2e/security-privacy-browser/check.mjs"],
  ["navigation", "test/apple-review-browser/navigation/check.mjs"],
  ["stable-updater", "test/e2e/stable-updater-browser/check.mjs"],
  ["updater-wake", "test/e2e/updater-wake-browser/check.mjs"],
  ["tray-popover", "test/e2e/tray-popover-browser/check.mjs"],
  ["ai-review", "test/apple-review-browser/ai-journey-check.mjs"],
  ["mr-chat", "test/apple-review-browser/chat-journey-check.mjs"],
  ["mr-actions", "test/apple-review-browser/mr-actions/check.mjs"],
  ["mr-sections", "test/apple-review-browser/mr-sections/check.mjs"],
  ["repo-forge", "test/apple-review-browser/repo-forge/check.mjs"],
  ["diff-concurrency", "test/apple-review-browser/diff-concurrency/check.mjs"],
  ["mywork", "test/e2e/mywork-browser/check.mjs"],
  ["global-workspace", "test/e2e/global-workspace-browser/check.mjs"],
  ["accessibility", "test/e2e/accessibility-browser/check.mjs"],
  ["accessibility-mr-search", "test/e2e/accessibility-browser/check-mr-search.mjs"],
  ["agent-activity", "test/apple-repo-browser/agent-activity-journey-check.mjs"],
  ["tools-integrations", "test/apple-repo-browser/tools-integrations-journey-check.mjs"],
  ["clipboard-mr", "test/e2e/clipboard-mr-browser/check.mjs"],
  ["jira-review", "test/apple-review-browser/jira-journey-check.mjs"],
  ["mr-refresh", "test/apple-review-browser/mr-refresh/check.mjs"],
  ["repo-window", "test/e2e/repo-window-browser/check.mjs"],
  ["diff-media", "test/apple-review-browser/diff-media/check.mjs"],
  ["diff-caret", "test/apple-review-browser/diff-caret/check.mjs"],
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
    const builtGlobal = path.join(output, "global-fixture");
    const builtMrSections = path.join(output, "mr-sections-fixture");
    const passed = (name) => run.steps.some((s) => s.name === name && s.conclusion === "passed");
    for (const [name, script] of fixtures.slice(1)) {
      // A11y drives a fresh browser/profile, sharing ONLY a successfully
      // built same-source Vite bundle from this run; no test proof is reused.
      const extra = name === "global-workspace"
        ? { GE_GLOBAL_DIST: builtGlobal, GE_GLOBAL_REUSE: "0" }
        : name === "mr-sections"
          ? { GE_MR_SECTIONS_FIXTURE_DIST: builtMrSections, GE_MR_SECTIONS_REUSE: "0" }
          : name === "accessibility"
            ? { GE_A11Y_DIST: passed("global-workspace") ? builtGlobal : path.join(output, "a11y-fixture"), GE_A11Y_REUSE: passed("global-workspace") ? "1" : "0" }
            : name === "accessibility-mr-search"
              ? { GE_A11Y_MR_DIST: passed("mr-sections") ? builtMrSections : path.join(output, "a11y-mr-fixture"), GE_A11Y_MR_REUSE: passed("mr-sections") ? "1" : "0" }
              : {};
      step(name, process.execPath, [script], ["preferences", "profile-startup", "profile-relocate", "updater-wake", "diff-concurrency", "tray-popover", "repo-performance"].includes(name) ? 360000 : 240000, extra);
    }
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
  scope: "Real Chromium with production app source and synthetic service boundaries; profile-startup/profile-relocate/updater-wake/diff-concurrency/tray-popover use Vite development compilation, other fixtures use production builds; partial subchecks only.",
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
