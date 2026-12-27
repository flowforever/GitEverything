import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  AI_INTEGRATION_CONTRACT_POLICIES,
  AI_INTEGRATION_RENDERER_POLICIES,
  verifyAiIntegrationContractCase,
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

test("policies name only demonstrably covered renderer and reviewed contract layers; incomplete/native cases stay closed", () => {
  assert.deepEqual(Object.keys(AI_INTEGRATION_RENDERER_POLICIES), completeIds);
  assert.deepEqual(Object.keys(AI_INTEGRATION_CONTRACT_POLICIES), [
    "GE-AI-001",
    "GE-AI-006",
    "GE-INT-001",
    "GE-AI-002",
    "GE-AI-004",
    "GE-INT-002",
    "GE-INT-003",
  ]);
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

test("AI and Jira exact contracts require every fixed named assertion and reject counterfeit success", () => {
  for (const id of Object.keys(AI_INTEGRATION_CONTRACT_POLICIES)) {
    const expected = AI_INTEGRATION_CONTRACT_POLICIES[id];
    const report = {
      platform: "linux",
      profile: "all-contract",
      outcome: "passed",
      exitCode: 0,
      reportSha256: "a".repeat(64),
      actualTests: {
        total: expected.length,
        passed: expected.length,
        failed: 0,
        pending: 0,
      },
      cases: [
        {
          id,
          level: "contract",
          platform: "linux",
          coverage: "partial-subchecks",
          result: "subchecks-passed",
          assertions: expected.map(([path, title]) => ({
            path,
            title,
            status: "passed",
            fullName: "review Quick Run " + title,
          })),
        },
      ],
    };
    assert.equal(verifyAiIntegrationContractCase(report, "linux", id), true);
    assert.throws(() => verifyAiIntegrationContractCase(report, "windows", id));
    for (const unsupported of [
      "GE-AG-005",
      "GE-AI-003",
      "__proto__",
      "constructor",
    ])
      assert.throws(() =>
        verifyAiIntegrationContractCase(report, "linux", unsupported),
      );
    for (let i = 0; i < expected.length; i++) {
      for (const mutate of [
        (r) => r.cases[0].assertions.splice(i, 1),
        (r) => r.cases[0].assertions.push(r.cases[0].assertions[i]),
        (r) => (r.cases[0].assertions[i].path += "fake"),
        (r) => (r.cases[0].assertions[i].title += "fake"),
        (r) => (r.cases[0].assertions[i].status = "skipped"),
        (r) => (r.cases[0].assertions[i].fullName = "unrelated"),
        (r) => (r.cases[0].coverage = "complete"),
        (r) => (r.actualTests.failed = 1),
        (r) => (r.actualTests.pending = 1),
        (r) => (r.reportSha256 = "fake"),
        (r) => (r.outcome = "failed"),
        (r) => r.cases.push(r.cases[0]),
      ]) {
        const bad = structuredClone(report);
        mutate(bad);
        assert.throws(() => verifyAiIntegrationContractCase(bad, "linux", id));
      }
    }
  }
});
test("catalog keeps all fixed contract assertions as named partial subchecks", () => {
  const registry = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/assertions.json", import.meta.url),
      "utf8",
    ),
  );
  for (const id of Object.keys(AI_INTEGRATION_CONTRACT_POLICIES)) {
    const actual = registry.cases.filter((c) => c.id === id);
    assert.equal(actual.length, 1);
    assert.equal(actual[0].coverage, "partial-subchecks");
    assert.equal(actual[0].level, "contract");
    assert.equal(actual[0].platform, "linux");
    assert.deepEqual(
      actual[0].assertions.map((a) => [a.path, a.title]),
      AI_INTEGRATION_CONTRACT_POLICIES[id],
    );
  }
});
