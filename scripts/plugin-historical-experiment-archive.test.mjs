import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readHistoricalFixture, verifyHistoricalFixtures } from "./plugin-historical-fixtures.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const sha = (s) => createHash("sha256").update(s).digest("hex");

test("historical experiment assertions retained as exact source archive, not fresh execution", () => {
  const raw = read("test/fixtures/plugin-historical-experiment-archive.json");
  assert.equal(sha(raw), "5af2c73510520b67c492cfe6cf413eb5acaaf519ccf3a0967e0d0fe16a2ef29a");
  const archive = JSON.parse(raw);
  assert.equal(archive.schemaVersion, 1);
  assert.equal(archive.sourceCommit, "cdc30bbe873618882fc6b1ab662c10cd0606edeb");
  assert.equal(archive.qualityJob, 163152957378);
  assert.equal(archive.historicalSuccessorIdentified, false);
  assert.equal(archive.entries.length, 38);
  assert.equal(new Set(archive.entries.map(e => e.path + ":" + e.name)).size, 38);
  assert.equal(archive.entries.filter(e => e.kind === "historical-experiment-workflow").length, 33);
  assert.equal(archive.entries.filter(e => e.kind === "persistent-frozen-or-current").length, 5);
  for (const e of archive.entries) {
    for (const key of ["originalBlob", "guardBlob", "historicalParent", "parentWorkflowBlob"]) assert.match(e[key], /^[a-f0-9]{40}$/);
    assert.equal(sha(e.originalBody), e.originalBodySha256);
    assert.equal(typeof e.name, "string");
    assert.ok(e.originalBody.startsWith("test("));
    assert.ok(e.originalBody.includes(JSON.stringify(e.name)));
    assert.ok(read(e.path).length > 0);
    if (e.kind === "historical-experiment-workflow") assert.ok(!read(e.path).includes(e.originalBody), "historical branch-only assertion must not be reported as live CI");
  }
  assert.equal(verifyHistoricalFixtures(), 19);
  assert.throws(() => readHistoricalFixture("unknown", "packages/plugin-sdk/index.mjs"));
  assert.throws(() => readHistoricalFixture("13bedd07b5dfa2904723c43c7471a360d889797e", "../other"));
});

function jobs(workflow) {
  const body = workflow.split("\njobs:\n");
  assert.equal(body.length, 2);
  const names = [...body[1].matchAll(/^  ([a-zA-Z0-9_-]+):\s*$/gm)].map(m => m[1]);
  assert.equal(names.length, new Set(names).size);
  return names;
}
function requireJobs(workflow, expected) {
  const names = jobs(workflow);
  for (const name of expected) assert.ok(names.includes(name), "missing ordinary job: " + name);
  assert.ok(names.every(name => !name.startsWith("plugin-platform-")));
  assert.doesNotMatch(workflow, /test\/plugin-platform-v1\.1-compile|plugin-platform-forward|plugin-platform-compile-gate|validation_scope/);
}

test("live ordinary E2E, required frontend and standalone Worker remain active without historical experiment lanes", () => {
  const e2e = read(".github/workflows/e2e-regression.yml");
  const frontend = read(".github/workflows/frontend.yml");
  const worker = read(".github/workflows/plugin-worker-tests.yml");
  requireJobs(e2e, ["successor_retention", "proof_scope", "contract", "renderer", "native-linux", "native-windows", "native-macos", "packaged-linux", "packaged-windows", "packaged-macos", "baseline-readiness"]);
  for (const token of ["pull_request:", "workflow_dispatch:", "schedule:", "profile:"]) assert.ok(e2e.includes(token), token);
  requireJobs(frontend, ["pr380_frontend_retention", "checks", "vitest", "build"]);
  for (const token of ["pull_request:", "workflow_call:", "GD_EXPECT_DEPS: \"1\"", "scripts/plugin-capability-services.test.mjs", "scripts/plugin-capability-types.test.mjs", "tsc -p tsconfig.test.json", "packages/plugin-cli/*.test.mjs", "packages/plugin-sdk/*.test.mjs"]) assert.ok(frontend.includes(token), token);
  requireJobs(worker, ["worker"]);
  assert.match(worker, /permissions:\s*\n  contents: read/);
  for (const token of ["pull_request:", "branches: [master]", "plugin-host/**", "ubuntu-24.04", "macos-26-intel", "windows-2025", "test --locked --manifest-path plugin-host/Cargo.toml", "tree --locked --manifest-path plugin-host/Cargo.toml", "wasmtime-wasi"]) assert.ok(worker.includes(token), token);
  assert.doesNotMatch(worker, /tauri (?:build|bundle)|src-tauri\/Cargo\.toml|actions: write|GH_TOKEN:/);
});
