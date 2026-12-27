// Test-only alternative renderer runner and strict merge. No workflow wiring.
// All shards run fresh Chromium assertions. Fixture bundles may be reused only
// inside a shard, after a successful same-run build and exact byte inventory.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { evaluateRenderer } from "./e2e-renderer-evidence.mjs";
import { sourceIdentity } from "./e2e-source-identity.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const runner = "scripts/run-e2e-browser.mjs";
const registryPath = "test/e2e/catalog/renderer-assertions.json";
const catalogPath = "test/e2e/catalog/cases.json";
const lockPath = "pnpm-lock.yaml";
const MAX_LOG = 24 * 1024 * 1024;
const SHARDS = {
  core: [
    "modal",
    "desktop",
    "repo-performance",
    "repo",
    "review",
    "preferences",
  ],
  review: [
    "ai-review",
    "mr-chat",
    "mr-actions",
    "mr-sections",
    "accessibility-mr-search",
    "mr-metadata",
    "mr-refresh",
    "mr-entry",
  ],
  lifecycle: [
    "stable-updater",
    "updater-wake",
    "tray-popover",
    "profile-startup",
    "profile-relocate",
    "global-workspace",
    "accessibility",
  ],
  work: [
    "repo-forge",
    "mywork",
    "agent-activity",
    "tools-integrations",
    "clipboard-mr",
    "jira-review",
    "session-cost",
  ],
  diff: [
    "security-privacy",
    "navigation",
    "diff-concurrency",
    "repo-window",
    "diff-media",
    "diff-caret",
    "ai-review-post",
    "browser-handoff",
  ],
};
const COMMON = new Set(["desktop", "repo", "review", "preferences"]);
const PRE = ["renderer-evidence-contract", "chrome-version"];
const longSuites = new Set([
  "preferences",
  "profile-startup",
  "profile-relocate",
  "updater-wake",
  "diff-concurrency",
  "tray-popover",
  "repo-performance",
]);
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const hashFile = (p) => sha(readFileSync(p));
const json = (f) => JSON.parse(readFileSync(f, "utf8"));
const stringify = (x) => JSON.stringify(x, null, 2) + "\n";
const writeJson = (p, x) => writeFileSync(p, stringify(x));
const strictName = (s) =>
  typeof s === "string" && /^[a-z0-9][a-z0-9-]*$/.test(s);
const shaPattern = /^[a-f0-9]{40}$/;
const runPattern = /^[1-9][0-9]*$/;
function git(repo, ...args) {
  const r = spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}
export function parseSuiteInventory(text) {
  // Deliberately parse only the runner's literal fixture inventory. Any change
  // in syntax or suite membership fails closed; do not evaluate executable JS.
  const m = text.match(/\bconst fixtures = (\[\n[\s\S]*?\n\]);/);
  assert.ok(m, "Monolithic runner fixture inventory missing or changed");
  const pairs = JSON.parse(m[1].replace(/,\s*\]$/, "\n]"));
  assert.ok(Array.isArray(pairs) && pairs.length > 0);
  for (const p of pairs) {
    assert.ok(
      Array.isArray(p) &&
        p.length === 2 &&
        strictName(p[0]) &&
        /^test\/[a-zA-Z0-9_./-]+\.mjs$/.test(p[1]) &&
        !p[1].split("/").includes(".."),
    );
  }
  assert.equal(
    new Set(pairs.map((p) => p[0])).size,
    pairs.length,
    "duplicate monolithic suite",
  );
  return pairs;
}
export function buildPlan({
  pairs,
  registry,
  identity,
  sourceRun,
  runAttempt,
  profile,
  inputs,
  shards = SHARDS,
}) {
  assert.match(identity.sourceSha, shaPattern);
  assert.match(identity.sourceTree, shaPattern);
  assert.match(sourceRun, runPattern);
  assert.match(runAttempt, runPattern);
  assert.ok(typeof profile === "string" && profile.length > 0);
  assert.equal(registry.schema_version, 1);
  const names = pairs.map((p) => p[0]),
    declared = Object.values(shards).flat();
  assert.ok(
    Object.keys(shards).length > 1 && Object.keys(shards).every(strictName),
  );
  assert.equal(
    new Set(declared).size,
    declared.length,
    "duplicate suite assignment",
  );
  assert.deepEqual(
    [...declared].sort(),
    [...names].sort(),
    "shard plan does not exactly cover current runner",
  );
  const registered = new Set(registry.checks.map((c) => c.suite));
  assert.ok(
    [...registered].every((n) => names.includes(n)),
    "registry contains unknown suite",
  );
  // Currently modal is a mandatory non-marker suite. No other markerless suite
  // may quietly run under a typo or newly unregistered check.
  assert.deepEqual(
    names.filter((n) => !registered.has(n)),
    ["modal"],
  );
  for (const [producer, consumer] of [
    ["global-workspace", "accessibility"],
    ["mr-sections", "accessibility-mr-search"],
  ]) {
    const group = Object.values(shards).find((items) =>
      items.includes(producer),
    );
    assert.ok(
      group?.includes(consumer),
      "same-source fixture dependency split across shards",
    );
    assert.ok(
      names.indexOf(producer) < names.indexOf(consumer),
      "producer must precede consumer",
    );
  }
  const descriptor = {
    schemaVersion: 1,
    sourceSha: identity.sourceSha,
    sourceTree: identity.sourceTree,
    sourceIdentity: identity,
    sourceRun,
    runAttempt,
    profile,
    platform: "linux",
    inputs,
    suites: pairs.map(([name, script]) => ({ name, script })),
    shards: Object.fromEntries(
      Object.entries(shards).map(([name, items]) => [
        name,
        names.filter((n) => items.includes(n)),
      ]),
    ),
  };
  return { ...descriptor, planSha256: sha(stringify(descriptor)) };
}
export function checkoutPlan(repo = root, env = process.env) {
  assert.equal(
    env.GITHUB_ACTIONS,
    "true",
    "hosted CI only, no implicit local result provenance",
  );
  assert.equal(env.RUNNER_OS, "Linux");
  assert.equal(process.platform, "linux");
  assert.match(env.GITHUB_RUN_ID ?? "", runPattern);
  assert.match(env.GITHUB_RUN_ATTEMPT ?? "", runPattern);
  assert.equal(
    git(repo, "status", "--porcelain", "--untracked-files=normal"),
    "",
    "tracked source edits forbidden",
  );
  const identity = sourceIdentity(repo, env.GE_E2E_LOCAL_EQUIVALENT ?? null);
  assert.equal(identity.sourceSha, env.GITHUB_SHA);
  for (const p of [runner, registryPath, catalogPath, lockPath]) {
    assert.equal(git(repo, "ls-files", "--error-unmatch", p), p);
  }
  const inputs = Object.fromEntries(
    [runner, registryPath, catalogPath, lockPath].map((p) => [
      p,
      hashFile(path.join(repo, p)),
    ]),
  );
  return buildPlan({
    pairs: parseSuiteInventory(readFileSync(path.join(repo, runner), "utf8")),
    registry: json(path.join(repo, registryPath)),
    identity,
    sourceRun: env.GITHUB_RUN_ID,
    runAttempt: env.GITHUB_RUN_ATTEMPT,
    profile: env.GE_E2E_PROFILE ?? "browser-regression",
    inputs,
  });
}
const validRel = (p) =>
  typeof p === "string" &&
  p.length > 0 &&
  !p.startsWith("/") &&
  !p.includes("\\") &&
  p.split("/").every((x) => x && x !== ".." && x !== ".");
export function inventory(dir, exclude = []) {
  const out = [];
  function walk(rel = "") {
    const base = path.join(dir, rel);
    for (const name of readdirSync(base).sort()) {
      const p = rel ? rel + "/" + name : name;
      assert.ok(validRel(p), "invalid artifact path");
      if (exclude.includes(p)) continue;
      const file = path.join(dir, p),
        s = lstatSync(file);
      assert.ok(!s.isSymbolicLink(), "artifact symlink forbidden: " + p);
      if (s.isDirectory()) walk(p);
      else {
        assert.ok(s.isFile(), "artifact nonregular file forbidden: " + p);
        out.push({ path: p, bytes: s.size, sha256: hashFile(file) });
      }
    }
  }
  assert.ok(lstatSync(dir).isDirectory() && !lstatSync(dir).isSymbolicLink());
  walk();
  return out.sort((a, b) => a.path.localeCompare(b.path, "en"));
}
const stepPassed = (s) =>
  s.conclusion === "passed" &&
  s.exitCode === 0 &&
  s.signal === null &&
  s.timedOut === false &&
  s.error === null;
export function expectedSteps(plan, shard) {
  const names = plan.shards[shard];
  assert.ok(names);
  // Preserve ordinary preflight and the one shared build only for its consumers.
  return [
    ...PRE,
    ...(names.includes("modal") ? ["modal"] : []),
    ...(names.some((n) => COMMON.has(n)) ? ["build-fixtures"] : []),
    ...names.filter((n) => n !== "modal"),
  ];
}
function validateStep(s) {
  assert.ok(
    strictName(s.name) &&
      ["passed", "failed", "blocked"].includes(s.conclusion),
  );
  assert.ok(Number.isFinite(s.durationMs) && s.durationMs >= 0);
  assert.ok(s.exitCode === null || Number.isInteger(s.exitCode));
  assert.ok(s.signal === null || typeof s.signal === "string");
  assert.equal(typeof s.timedOut, "boolean");
  assert.ok(s.error === null || typeof s.error === "string");
  assert.equal(
    stepPassed(s),
    s.conclusion === "passed",
    "inconsistent actual step exit/status",
  );
}
export function fixtureProof(plan, shard, producer, dir) {
  const contents = inventory(dir);
  assert.ok(contents.length > 0, "empty fixture");
  return {
    producer,
    shard,
    sourceSha: plan.sourceSha,
    sourceTree: plan.sourceTree,
    sourceRun: plan.sourceRun,
    runAttempt: plan.runAttempt,
    planSha256: plan.planSha256,
    lockHash: plan.inputs[lockPath],
    viteForkStable: "1",
    contents,
  };
}
export function verifyFixture(plan, shard, producer, dir, proof) {
  assert.deepEqual(
    fixtureProof(plan, shard, producer, dir),
    proof,
    "same-run fixture timestamp/identity/content mismatch",
  );
}
function proofPath(producer) {
  return "fixture-proof-" + producer + ".json";
}
const fixtureDirs = {
  "build-fixtures": "fixtures",
  "global-workspace": "global-fixture",
  "mr-sections": "mr-sections-fixture",
};
function reusedBy(producer, shardNames) {
  return producer === "build-fixtures"
    ? shardNames.some((n) => COMMON.has(n))
    : producer === "global-workspace"
      ? shardNames.includes("accessibility")
      : shardNames.includes("accessibility-mr-search");
}
export function sealShard(plan, shard, dir, steps, startedAt) {
  assert.deepEqual(
    steps.map((s) => s.name),
    expectedSteps(plan, shard),
    "exact shard step inventory/order",
  );
  for (const s of steps) validateStep(s);
  const artifact = {
    schemaVersion: 1,
    shard,
    planSha256: plan.planSha256,
    sourceSha: plan.sourceSha,
    sourceTree: plan.sourceTree,
    sourceIdentity: plan.sourceIdentity,
    sourceRun: plan.sourceRun,
    runAttempt: plan.runAttempt,
    profile: plan.profile,
    platform: "linux",
    startedAt,
    completedAt: new Date().toISOString(),
    steps,
    conclusion: steps.every(stepPassed) ? "passed" : "failed",
    files: inventory(dir, ["shard-result.json"]),
  };
  writeJson(path.join(dir, "shard-result.json"), artifact);
  return artifact;
}
export function verifyShard(plan, shard, dir) {
  const manifest = path.join(dir, "shard-result.json");
  assert.ok(
    lstatSync(manifest).isFile() && !lstatSync(manifest).isSymbolicLink(),
    "invalid shard manifest",
  );
  const report = json(manifest);
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.shard, shard);
  for (const k of [
    "planSha256",
    "sourceSha",
    "sourceTree",
    "sourceRun",
    "runAttempt",
    "profile",
    "platform",
    "sourceIdentity",
  ])
    assert.deepEqual(report[k], plan[k], "mismatched shard " + k);
  assert.equal(typeof report.startedAt, "string");
  assert.equal(typeof report.completedAt, "string");
  assert.ok(
    Number.isFinite(Date.parse(report.startedAt)) &&
      Date.parse(report.completedAt) >= Date.parse(report.startedAt),
  );
  assert.deepEqual(
    report.steps.map((s) => s.name),
    expectedSteps(plan, shard),
    "missing/duplicate/unexpected shard step",
  );
  report.steps.forEach(validateStep);
  assert.equal(
    report.conclusion,
    report.steps.every(stepPassed) ? "passed" : "failed",
    "mismatched shard conclusion",
  );
  assert.deepEqual(
    report.files,
    inventory(dir, ["shard-result.json"]),
    "artifact inventory or bytes mismatch",
  );
  const files = new Map(report.files.map((x) => [x.path, x]));
  for (const s of report.steps) {
    const f = files.get(s.name + ".log");
    assert.ok(
      f && f.bytes <= MAX_LOG,
      "missing/oversize exact raw step log " + s.name,
    );
  }
  for (const p of files.keys())
    if (!p.includes("/") && p.endsWith(".log"))
      assert.ok(
        report.steps.some((s) => p === s.name + ".log"),
        "unexpected root log " + p,
      );
  for (const [producer, folder] of Object.entries(fixtureDirs)) {
    const consumers = reusedBy(producer, plan.shards[shard]);
    const passed = report.steps.some(
      (s) => s.name === producer && stepPassed(s),
    );
    if (consumers && passed) {
      assert.ok(files.has(proofPath(producer)), "missing same-run build proof");
      verifyFixture(
        plan,
        shard,
        producer,
        path.join(dir, folder),
        json(path.join(dir, proofPath(producer))),
      );
    }
  }
  return report;
}
function freshDir(dir) {
  if (existsSync(dir)) {
    assert.ok(
      lstatSync(dir).isDirectory() &&
        !lstatSync(dir).isSymbolicLink() &&
        readdirSync(dir).length === 0,
      "output must be fresh",
    );
  } else mkdirSync(dir, { recursive: true });
}
export function mergeShards({ plan, registry, catalog, input, output }) {
  const shardIds = Object.keys(plan.shards);
  assert.ok(
    lstatSync(input).isDirectory() && !lstatSync(input).isSymbolicLink(),
  );
  const inputReal = realpathSync(input),
    outputAbs = path.resolve(output);
  assert.ok(
    outputAbs !== inputReal && !outputAbs.startsWith(inputReal + path.sep),
    "aggregate must not be inside input",
  );
  assert.deepEqual(
    readdirSync(input).sort(),
    [...shardIds].sort(),
    "missing/duplicate/unexpected shard artifacts",
  );
  const results = Object.fromEntries(
    shardIds.map((id) => [id, verifyShard(plan, id, path.join(input, id))]),
  );
  freshDir(output);
  // Preserve every original artifact byte (including screenshots, raw logs and
  // builds) under shard-specific paths, and promote existing audit filenames.
  mkdirSync(path.join(output, "shards"));
  for (const id of shardIds)
    cpSync(path.join(input, id), path.join(output, "shards", id), {
      recursive: true,
      errorOnExist: true,
      force: false,
    });
  const steps = [],
    suiteResults = {};
  for (const { name } of plan.suites) {
    const shard = shardIds.find((id) => plan.shards[id].includes(name));
    const s = results[shard].steps.find((x) => x.name === name);
    const logPath = path.join(input, shard, name + ".log"),
      bytes = readFileSync(logPath);
    writeFileSync(path.join(output, name + ".log"), bytes);
    suiteResults[name] = {
      log: new TextDecoder("utf-8", { fatal: true }).decode(bytes),
      conclusion: s.conclusion,
    };
    steps.push({ ...s, shard });
  }
  for (const id of shardIds) {
    for (const s of results[id].steps.filter(
      (x) => !plan.shards[id].includes(x.name),
    )) {
      const name = id + "-" + s.name;
      steps.push({ ...s, name, shard: id });
      writeFileSync(
        path.join(output, name + ".log"),
        readFileSync(path.join(input, id, s.name + ".log")),
      );
    }
    for (const name of [
      "renderer-performance-baseline.json",
      "renderer-repo-performance-baseline.json",
    ]) {
      const p = path.join(input, id, name);
      if (existsSync(p)) {
        assert.ok(
          !existsSync(path.join(output, name)),
          "duplicated performance report",
        );
        cpSync(p, path.join(output, name));
      }
    }
  }
  const evidence = evaluateRenderer(registry, catalog.cases, suiteResults);
  const completedAt = new Date().toISOString();
  writeJson(path.join(output, "renderer-case-evidence.json"), {
    schemaVersion: 1,
    platform: "linux",
    layer: "renderer-e2e",
    sourceSha: plan.sourceSha,
    sourceTree: plan.sourceTree,
    sourceIdentity: plan.sourceIdentity,
    githubRunId: plan.sourceRun,
    completedAt,
    scope:
      "Real Chromium production renderer and design-matched Vite development fixtures; synthetic service boundaries; partial subchecks; fresh assertions in every shard.",
    ...evidence,
  });
  steps.push({
    name: "renderer-case-evidence",
    conclusion: evidence.outcome === "subchecks-passed" ? "passed" : "failed",
  });
  const result = {
    schemaVersion: 1,
    sourceSha: plan.sourceSha,
    sourceTree: plan.sourceTree,
    sourceIdentity: plan.sourceIdentity,
    profile: plan.profile,
    startedAt: Object.values(results)
      .map((r) => r.startedAt)
      .sort()[0],
    completedAt,
    platform: "linux",
    sourceRun: plan.sourceRun,
    runAttempt: plan.runAttempt,
    planSha256: plan.planSha256,
    evidenceScope:
      "suite-level renderer fixtures with explicit partial Case subchecks; no complete Case, native or physical evidence",
    steps,
    conclusion:
      Object.values(results).every((r) => r.conclusion === "passed") &&
      evidence.outcome === "subchecks-passed"
        ? "passed"
        : "failed",
  };
  writeJson(path.join(output, "renderer-shard-plan.json"), plan);
  writeJson(path.join(output, "browser-suite-result.json"), result);
  return result;
}

function executeShard(plan, shard, output, repo = root) {
  freshDir(output);
  const startedAt = new Date().toISOString(),
    steps = [];
  const chrome = process.env.CHROME_BIN ?? "google-chrome",
    dist = path.join(output, "fixtures");
  // Do not inherit caller-selected fixture reuse/production override. All
  // envs controlling reuse and output are explicitly assigned by this runner.
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([k]) => !k.startsWith("GE_") && !k.startsWith("APPLE_REPO_"),
      ),
    ),
    CHROME_BIN: chrome,
    VITE_GITDESKTOP_FORK_STABLE: "1",
    GE_VISUAL_FIXTURE_DIST: dist,
    GE_DESKTOP_FIXTURE_DIST: dist,
    GE_DESKTOP_REUSE: "1",
    APPLE_REPO_FIXTURE_DIST: dist,
    APPLE_REPO_REUSE: "1",
    GE_REVIEW_FIXTURE_DIST: dist,
    GE_REVIEW_REUSE: "1",
    GE_REPO_PERF_REUSE: "0",
    GE_DESKTOP_CAPTURE_DIR: path.join(output, "desktop"),
    APPLE_REPO_SCREENSHOT_DIR: path.join(output, "repo"),
    GE_REVIEW_SCREENSHOT_DIR: path.join(output, "review"),
    GE_REVIEW_PREFS_SCREENSHOT_DIR: path.join(output, "preferences"),
    GE_REPO_PERF_OUTPUT: path.join(
      output,
      "renderer-repo-performance-baseline.json",
    ),
    GE_REVIEW_PERF_OUTPUT: path.join(
      output,
      "renderer-performance-baseline.json",
    ),
    GE_SECURITY_SCREENSHOT_DIR: path.join(output, "security-privacy"),
    GE_UPDATER_SCREENSHOT_DIR: path.join(output, "stable-updater"),
    GE_AI_REVIEW_FAILURE_SCREENSHOT: path.join(output, "ai-review-failure.png"),
    GE_GLOBAL_REUSE: "0",
    GE_MR_SECTIONS_REUSE: "0",
    GE_MR_SECTIONS_DEV: "0",
    GE_A11Y_REUSE: "0",
    GE_A11Y_MR_REUSE: "0",
  };
  const pass = (n) => steps.some((s) => s.name === n && stepPassed(s));
  function run(name, command, args, timeout, extraEnv = {}) {
    const start = Date.now();
    const r = spawnSync(command, args, {
      cwd: repo,
      env: { ...env, ...extraEnv },
      encoding: "utf8",
      maxBuffer: MAX_LOG,
      timeout,
    });
    const log =
      (r.stdout ?? "") +
      (r.stderr ?? "") +
      (r.error ? String(r.error.code ?? r.error.name) : "") +
      (r.signal ? "\nChild process signal: " + r.signal + "\n" : "");
    // Never truncate an otherwise successful log to produce evidence. If two
    // buffers together exceed the audit limit, fail instead and retain raw logs.
    const size = Buffer.byteLength(log);
    writeFileSync(path.join(output, name + ".log"), log);
    const error = r.error
      ? String(r.error.code ?? r.error.name)
      : size > MAX_LOG
        ? "RAW_LOG_LIMIT"
        : null;
    const s = {
      name,
      conclusion: r.status === 0 && !error && !r.signal ? "passed" : "failed",
      exitCode: r.status,
      signal: r.signal ?? null,
      error,
      durationMs: Date.now() - start,
      timedOut: r.error?.code === "ETIMEDOUT",
    };
    steps.push(s);
    console.log(shard + "/" + name + ": " + s.conclusion);
    return stepPassed(s);
  }
  function block(name, reason) {
    writeFileSync(
      path.join(output, name + ".log"),
      "Blocked before execution: " + reason + "\n",
    );
    steps.push({
      name,
      conclusion: "blocked",
      durationMs: 0,
      exitCode: null,
      signal: null,
      error: reason,
      timedOut: false,
    });
  }
  run(
    PRE[0],
    process.execPath,
    ["--test", "scripts/e2e-renderer-evidence.test.mjs"],
    20000,
  );
  const available = run(PRE[1], chrome, ["--version"], 20000);
  for (const name of expectedSteps(plan, shard).slice(2)) {
    if (!available) {
      block(name, "Chrome preflight failed");
      continue;
    }
    if (name === "build-fixtures") {
      if (
        run(
          name,
          process.execPath,
          ["test/desktop-layout-browser/build-all.mjs"],
          300000,
        )
      )
        writeJson(
          path.join(output, proofPath(name)),
          fixtureProof(plan, shard, name, dist),
        );
      continue;
    }
    if (COMMON.has(name)) {
      if (!pass("build-fixtures")) {
        block(name, "same-run build failed");
        continue;
      }
      verifyFixture(
        plan,
        shard,
        "build-fixtures",
        dist,
        json(path.join(output, proofPath("build-fixtures"))),
      );
    }
    const extra = {};
    if (name === "global-workspace")
      Object.assign(extra, {
        GE_GLOBAL_DIST: path.join(output, fixtureDirs[name]),
        GE_GLOBAL_REUSE: "0",
      });
    if (name === "mr-sections")
      Object.assign(extra, {
        GE_MR_SECTIONS_FIXTURE_DIST: path.join(output, fixtureDirs[name]),
        GE_MR_SECTIONS_REUSE: "0",
      });
    for (const [consumer, producer, key] of [
      ["accessibility", "global-workspace", "GE_A11Y"],
      ["accessibility-mr-search", "mr-sections", "GE_A11Y_MR"],
    ]) {
      if (name !== consumer) continue;
      if (pass(producer)) {
        const folder = path.join(output, fixtureDirs[producer]);
        verifyFixture(
          plan,
          shard,
          producer,
          folder,
          json(path.join(output, proofPath(producer))),
        );
        extra[key + "_DIST"] = folder;
        extra[key + "_REUSE"] = "1";
      } else {
        extra[key + "_DIST"] = path.join(output, consumer + "-fixture");
        extra[key + "_REUSE"] = "0";
      }
    }
    const passed = run(
      name,
      process.execPath,
      [plan.suites.find((s) => s.name === name).script],
      name === "modal" ? 180000 : longSuites.has(name) ? 360000 : 240000,
      extra,
    );
    if (passed && fixtureDirs[name] && reusedBy(name, plan.shards[shard]))
      writeJson(
        path.join(output, proofPath(name)),
        fixtureProof(plan, shard, name, path.join(output, fixtureDirs[name])),
      );
  }
  // Detect any changed tracked source at end as well; this is not a sandbox
  // for malicious code, but prevents unintentional source drift.
  assert.deepEqual(checkoutPlan(repo), plan);
  return sealShard(plan, shard, output, steps, startedAt);
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
) {
  const plan = checkoutPlan();
  const [mode, arg1, arg2] = process.argv.slice(2);
  if (mode === "plan") {
    assert.ok(arg1);
    writeJson(arg1, plan);
  } else if (mode === "run") {
    assert.ok(plan.shards[arg1] && arg2);
    const r = executeShard(plan, arg1, path.resolve(arg2));
    if (r.conclusion !== "passed") process.exitCode = 1;
  } else if (mode === "merge") {
    assert.ok(arg1 && arg2);
    const r = mergeShards({
      plan,
      registry: json(path.join(root, registryPath)),
      catalog: json(path.join(root, catalogPath)),
      input: path.resolve(arg1),
      output: path.resolve(arg2),
    });
    if (r.conclusion !== "passed") process.exitCode = 1;
  } else
    throw Error(
      "Usage: e2e-renderer-shards.mjs plan FILE | run SHARD OUT | merge SHARD_DIR OUT",
    );
}
