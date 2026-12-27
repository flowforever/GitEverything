import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  AI_INTEGRATION_CONTRACT_POLICIES,
  AI_INTEGRATION_RENDERER_POLICIES,
  verifyAiIntegrationRendererCase,
} from "./e2e-ai-integration-layer-policy.mjs";

const completeIds = [
  "GE-AI-001",
  "GE-AI-002",
  "GE-AI-004",
  "GE-AI-006",
  "GE-INT-001",
  "GE-INT-002",
];

const reportFor = (id) => ({
  schemaVersion: 1,
  platform: "linux",
  layer: "renderer-e2e",
  coverage: "partial-subchecks",
  outcome: "subchecks-passed",
  errors: [],
  checks: AI_INTEGRATION_RENDERER_POLICIES[id].map((row) => ({
    ...row,
    result: "passed",
  })),
});

test("policies name only demonstrably covered renderer layers; contract and incomplete/native cases stay closed", () => {
  assert.deepEqual(Object.keys(AI_INTEGRATION_RENDERER_POLICIES), completeIds);
  assert.deepEqual(Object.keys(AI_INTEGRATION_CONTRACT_POLICIES), []);
  for (const id of [
    "GE-AI-003",
    "GE-AI-005",
    "GE-AG-001",
    "GE-AG-002",
    "GE-AG-003",
    "GE-AG-004",
    "GE-AG-005",
    "GE-AG-006",
    "GE-INT-003",
    "GE-INT-004",
    "__proto__",
    "constructor",
  ]) {
    assert.throws(() =>
      verifyAiIntegrationRendererCase(reportFor("GE-AI-001"), "linux", id),
    );
  }
  assert.ok(Object.isFrozen(AI_INTEGRATION_RENDERER_POLICIES));
  for (const rows of Object.values(AI_INTEGRATION_RENDERER_POLICIES)) {
    assert.ok(Object.isFrozen(rows));
    assert.ok(rows.every(Object.isFrozen));
  }
});

test("fixed policies match reviewed executable registrations; registry is verification input, not policy generator", () => {
  const catalog = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/cases.json", import.meta.url),
      "utf8",
    ),
  );
  const registry = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/renderer-assertions.json", import.meta.url),
      "utf8",
    ),
  );
  for (const [id, expected] of Object.entries(
    AI_INTEGRATION_RENDERER_POLICIES,
  )) {
    const c = catalog.cases.find((c) => c.id === id);
    assert.ok(c && c.scope === "existing-product");
    assert.ok(
      c.required_matrix.some(
        (m) => m.level === "renderer-e2e" && m.platform === "linux",
      ),
    );
    const registered = registry.checks.flatMap(
      ({ id, suite, check, variants }) =>
        variants.map((variant) => ({ id, suite, check, variant })),
    );
    const exactOwn = registered.filter((e) => e.id === id);
    assert.equal(exactOwn.length, expected.filter((e) => e.id === id).length);
    for (const row of expected) {
      assert.equal(
        registered.filter((candidate) =>
          Object.entries(row).every(([key, value]) => candidate[key] === value),
        ).length,
        1,
        "Missing/duplicate named registry check: " + JSON.stringify(row),
      );
    }
  }
});

test("each required assertion, suite, variant and outcome is mandatory; duplicate/extra/failed reports reject", () => {
  for (const id of completeIds) {
    const r = reportFor(id);
    assert.equal(verifyAiIntegrationRendererCase(r, "linux", id), true);
    assert.throws(() => verifyAiIntegrationRendererCase(r, "windows", id));
    for (let n = 0; n < r.checks.length; n++) {
      for (const mutate of [
        (x) => x.checks.splice(n, 1),
        (x) => x.checks.push(x.checks[n]),
        (x) => (x.checks[n].id = "GE-AI-999"),
        (x) => (x.checks[n].check += "-wrong"),
        (x) => (x.checks[n].variant = "wrong"),
        (x) => (x.checks[n].suite = "wrong"),
        (x) => (x.checks[n].result = "suite-failed"),
        (x) => (x.checks[n].result = "missing"),
      ]) {
        const bad = structuredClone(r);
        mutate(bad);
        assert.throws(
          () => verifyAiIntegrationRendererCase(bad, "linux", id),
          JSON.stringify(bad),
        );
      }
    }
    for (const mutate of [
      (x) => (x.schemaVersion = 2),
      (x) => (x.platform = "macos"),
      (x) => (x.layer = "native"),
      (x) => (x.coverage = "complete"),
      (x) => (x.outcome = "failed"),
      (x) => x.errors.push("unexpected marker"),
      (x) =>
        x.checks.push({
          id,
          suite: "unreviewed",
          check: "invented",
          variant: "light",
          result: "passed",
        }),
      (x) =>
        x.checks.push({
          id: "GE-AG-004",
          suite: "session-cost",
          check: "unrelated",
          variant: "light",
          result: "failed",
        }),
    ]) {
      const bad = structuredClone(r);
      mutate(bad);
      assert.throws(() => verifyAiIntegrationRendererCase(bad, "linux", id));
    }
  }
});

test("current Review reload is a required prerequisite but not AI-003 admission", () => {
  const r = reportFor("GE-AI-002");
  assert.equal(r.checks.filter((x) => x.id === "GE-AI-003").length, 1);
  const partialOther = {
    id: "GE-AI-003",
    suite: "ai-review",
    check: "actual-inline-recheck-private-receipt-exact-comparison",
    variant: "light",
    result: "passed",
  };
  // Full CI reports also contain unrelated successful markers.
  r.checks.push(partialOther);
  assert.equal(verifyAiIntegrationRendererCase(r, "linux", "GE-AI-002"), true);
  assert.throws(() => verifyAiIntegrationRendererCase(r, "linux", "GE-AI-003"));
  const bad = structuredClone(r);
  bad.checks = bad.checks.filter(
    (x) => x.check !== "reloaded-current-finding-opens-exact-changes-head-line",
  );
  assert.throws(() =>
    verifyAiIntegrationRendererCase(bad, "linux", "GE-AI-002"),
  );
  const extra = structuredClone(r);
  extra.checks.push({
    ...extra.checks.find(
      (x) => x.id === "GE-AI-003" && x.check.includes("reloaded"),
    ),
    variant: "dark",
  });
  assert.throws(() =>
    verifyAiIntegrationRendererCase(extra, "linux", "GE-AI-002"),
  );
});
