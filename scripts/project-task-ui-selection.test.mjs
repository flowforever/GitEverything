import assert from "node:assert/strict";
import test from "node:test";
import { taskRunSource } from "../src/features/project-tools/project-run-selection.ts";

const digest = "a".repeat(64);
const task = {
  id: "exact",
  providerId: "ge.project.node",
  status: "discovered",
  selector: { kind: "package-script", name: "build" },
  manifestPath: "package.json",
  manifestDigest: digest,
};
const manager = { status: "declared", manager: "npm", version: "10.1.2" };
const catalog = {
  complete: true,
  providerId: "ge.project.node",
  identity: { revision: "observed-id" },
  projects: [{ manager, tasks: [task] }],
};
const cap = {
  platformAvailable: true,
  available: true,
  manager: "npm",
  toolchainLabel: "npm 10.1.2",
};
test("only exact current catalog task exports native source selector, never command or cwd", () => {
  assert.deepEqual(taskRunSource(catalog, task, cap), {
    revision: "observed-id",
    manifestPath: "package.json",
    manifestDigest: digest,
    script: "build",
  });
  assert.equal(taskRunSource(catalog, { ...task }, cap), null);
  assert.equal(taskRunSource({ ...catalog, complete: false }, task, cap), null);
});
test("unavailable platform, untrusted manager, incompatible installed version and stale labels deny", () => {
  for (const change of [
    { platformAvailable: false },
    { available: false },
    { manager: null },
    { manager: "yarn" },
    { toolchainLabel: "npm 11.0.0" },
    { toolchainLabel: "pnpm 10.1.2" },
    { toolchainLabel: null },
  ])
    assert.equal(taskRunSource(catalog, task, { ...cap, ...change }), null);
});
test("ambiguous and unavailable metadata deny, detected version still requires exact manager", () => {
  const c = (manager) => ({
    ...catalog,
    projects: [{ manager, tasks: [task] }],
  });
  assert.equal(taskRunSource(c({ status: "ambiguous" }), task, cap), null);
  assert.equal(taskRunSource(c({ status: "unavailable" }), task, cap), null);
  assert.ok(
    taskRunSource(c({ status: "detected", manager: "npm" }), task, cap),
  );
  assert.equal(
    taskRunSource(c({ status: "detected", manager: "yarn" }), task, cap),
    null,
  );
});
