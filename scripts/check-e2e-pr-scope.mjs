// Every product-changing PR documents which stable E2E cases protect its delta.
// This verifies registration and changed assertions, never claims execution.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const AUDIT = /^test\/e2e\/changes\/[a-z0-9][a-z0-9-]*\.json$/;
const FRAGMENT = /^changelog\.d\/(added|changed|fixed|removed|security|deprecated)-[^/]+\.md$/;
const production = (p) =>
  /^src\/(?!test\/)|^src-tauri\/(?!tests?\/)/.test(p) &&
  !/\.(?:test|spec)\.[^.]+$/.test(p);
const testPath = (p) =>
  /^(?:test\/|src\/test\/|src-tauri\/tests\/|scripts\/).*\.(?:mjs|js|ts|tsx|rs)$/.test(p) &&
  !AUDIT.test(p);
const isUpkeep = (p) =>
  p === "test/e2e/catalog/cases.json" ||
  p === "docs/quality/E2E-MASTER-TEST-PLAN.md";

export function checkScope(changes, notes, cases) {
  const active = changes.filter((c) => c.status !== "D");
  const changed = new Set(active.map((c) => c.path));
  const product = changes.some((c) => production(c.path));
  const fragments = active.filter((c) => FRAGMENT.test(c.path));
  const oldProductCases = new Map(cases.map((c) => [c.id, c]));
  if (!product && !fragments.length) return { required: false, registered: [] };
  assert.ok(notes.length, "Product or changelog change needs an E2E scope record under test/e2e/changes/");
  const covered = new Set();
  const registered = new Set();
  for (const { path: notePath, data } of notes) {
    assert.ok(AUDIT.test(notePath) && changed.has(notePath), "Scope record must be added or updated in this PR");
    assert.ok(typeof data.rationale === "string" && data.rationale.trim().length >= 24, "Explain the changed behavior or internal-only scope");
    assert.ok(["feature", "fix", "internal"].includes(data.kind), "Invalid change kind");
    assert.ok(Array.isArray(data.fragments) && data.fragments.every((p) => changed.has(p) && FRAGMENT.test(p)), "Invalid changelog link");
    for (const p of data.fragments) {
      assert.ok(!p.startsWith("changelog.d/added-") || data.kind === "feature",
        "Added feature must be registered as a feature: " + p);
      covered.add(p);
    }
    assert.ok(Array.isArray(data.cases) && data.cases.every((id) => oldProductCases.has(id)), "Unknown or missing Case IDs");
    assert.ok(Array.isArray(data.assertions) && data.assertions.every((p) => testPath(p) && changed.has(p)), "Assertion path must be an actual changed test file");
    if (data.kind === "internal") {
      assert.equal(data.fragments.length, 0, "User-facing changelog cannot be an internal exemption");
      assert.ok(data.cases.length || data.internal_no_behavior_change === true, "Internal refactor must map impacted cases or explicitly explain no behavior change");
    } else {
      assert.ok(data.cases.length && data.assertions.length, "Feature/fix needs Case IDs and changed executable regression assertions");
      if (data.kind === "feature")
        assert.ok([...changed].some(isUpkeep), "New features must update the E2E catalog or master plan");
      for (const id of data.cases) {
        const c = oldProductCases.get(id);
        assert.ok(c.status !== "retired", "Cannot use a retired Case: " + id);
        assert.ok(c.candidate_evidence?.some((p) => data.assertions.includes(p)),
          "Changed regression test is not registered to Case " + id);
        registered.add(id);
      }
    }
  }
  for (const { path: fragment } of fragments)
    assert.ok(covered.has(fragment), "Unmapped user-facing changelog: " + fragment);
  return { required: true, registered: [...registered].sort() };
}

function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const base = process.env.GE_E2E_PR_BASE;
  assert.match(base ?? "", /^[a-f0-9]{40}$/, "Provide the exact PR base commit SHA");
  const diff = spawnSync("git", ["diff", "--name-status", "-z", "--no-renames", base + "...HEAD"], { cwd: root, encoding: "utf8" });
  assert.equal(diff.status, 0, diff.stderr);
  const fields = diff.stdout.split("\0").filter(Boolean);
  assert.equal(fields.length % 2, 0, "Invalid git diff");
  const changes = [];
  for (let i = 0; i < fields.length; i += 2) changes.push({ status: fields[i], path: fields[i + 1] });
  const notes = changes.filter((c) => c.status !== "D" && AUDIT.test(c.path)).map((c) => ({ path: c.path, data: JSON.parse(readFileSync(path.join(root, c.path), "utf8")) }));
  const catalog = JSON.parse(readFileSync(path.join(root, "test/e2e/catalog/cases.json"), "utf8"));
  const result = checkScope(changes, notes, catalog.cases);
  console.log(result.required ? "E2E change registration: " + result.registered.join(", ") + " (execution separately required)" : "No product-affecting delta; existing E2E catalog still checked.");
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
