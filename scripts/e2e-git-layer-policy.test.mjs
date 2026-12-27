import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  GIT_LAYER_CONTRACT_POLICIES,
  GIT_LAYER_RENDERER_POLICIES,
  verifyGitLayerContractCase,
  verifyGitLayerRendererCase,
} from "./e2e-git-layer-policy.mjs";

test("new fixed policies exactly match registered real checks, not extra partial markers", () => {
  const registered = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/renderer-assertions.json", import.meta.url),
    ),
  );
  // Registry is checked for correspondence, not read by the admission policy.
  const entries = Object.values(registered).find(
    (v) => Array.isArray(v) && v.some((x) => x.check),
  );
  assert.ok(entries);
  for (const [id, expected] of Object.entries(GIT_LAYER_RENDERER_POLICIES)) {
    const cases = new Set(expected.map((e) => e.id));
    const actual = entries
      .filter((x) => cases.has(x.id))
      .flatMap((x) =>
        x.variants.map((variant) => ({
          id: x.id,
          suite: x.suite,
          check: x.check,
          variant,
        })),
      );
    const key = (x) => JSON.stringify([x.id, x.suite, x.check, x.variant]);
    assert.deepEqual(actual.map(key).sort(), expected.map(key).sort(), id);
  }
  const contract = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/assertions.json", import.meta.url),
    ),
  ).cases;
  for (const [id, expected] of Object.entries(GIT_LAYER_CONTRACT_POLICIES)) {
    const rows = contract
      .filter(
        (c) => c.id === id && c.platform === "linux" && c.level === "contract",
      )
      .flatMap((c) => c.assertions.map((a) => [a.path, a.title]));
    assert.deepEqual(
      rows.map(JSON.stringify).sort(),
      expected.map(JSON.stringify).sort(),
      id,
    );
  }
});

test("only reviewed whole layers are supportable, incomplete gaps remain closed", () => {
  assert.deepEqual(Object.keys(GIT_LAYER_RENDERER_POLICIES), [
    "GE-REP-002",
    "GE-GIT-005",
    "GE-WT-003",
  ]);
  assert.deepEqual(Object.keys(GIT_LAYER_CONTRACT_POLICIES), [
    "GE-REP-002",
    "GE-WT-002",
  ]);
  for (const id of [
    "GE-REP-001",
    "GE-GIT-002",
    "GE-GIT-003",
    "GE-GIT-004",
    "GE-WT-001",
    "GE-WT-004",
  ]) {
    assert.ok(!Object.hasOwn(GIT_LAYER_RENDERER_POLICIES, id));
    assert.ok(!Object.hasOwn(GIT_LAYER_CONTRACT_POLICIES, id));
  }
  assert.ok(!Object.hasOwn(GIT_LAYER_RENDERER_POLICIES, "GE-WT-002"));
  assert.ok(!Object.hasOwn(GIT_LAYER_CONTRACT_POLICIES, "GE-WT-003"));
  assert.ok(!Object.hasOwn(GIT_LAYER_CONTRACT_POLICIES, "GE-GIT-005"));
});

test("renderer whole-layer evidence rejects missing, wrong, failed, duplicate and unrelated substitutions", () => {
  for (const [id, expected] of Object.entries(GIT_LAYER_RENDERER_POLICIES)) {
    const valid = {
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: expected.map((x) => ({ ...x, result: "passed" })),
    };
    verifyGitLayerRendererCase(valid, "linux", id);
    verifyGitLayerRendererCase(
      {
        ...valid,
        checks: [
          ...valid.checks,
          {
            id: "GE-APP-001",
            suite: "unrelated",
            check: "some",
            variant: "v",
            result: "passed",
          },
        ],
      },
      "linux",
      id,
    );
    for (const mutate of [
      (r) => r.checks.shift(),
      (r) => r.checks.push(r.checks[0]),
      (r) => (r.checks[0].id = "GE-NOT-A-CASE"),
      (r) => (r.checks[0].suite = "wrong"),
      (r) => (r.checks[0].check = "different"),
      (r) => (r.checks[0].variant = "wrong"),
      (r) => (r.checks[0].result = "suite-failed"),
      (r) => r.checks.push({ ...r.checks[0], id, check: "invented" }),
      (r) => r.errors.push("suite-report error"),
      (r) => (r.outcome = "failed"),
      (r) => (r.layer = "native"),
      (r) => (r.platform = "macos"),
    ]) {
      const bad = structuredClone(valid);
      mutate(bad);
      assert.throws(() => verifyGitLayerRendererCase(bad, "linux", id), id);
    }
    assert.throws(() => verifyGitLayerRendererCase(valid, "windows", id));
  }
});

test("contract whole-layer evidence rejects missing, wrong, duplicate and unverified execution", () => {
  for (const [id, expected] of Object.entries(GIT_LAYER_CONTRACT_POLICIES)) {
    const valid = {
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
          platform: "linux",
          level: "contract",
          result: "subchecks-passed",
          assertions: expected.map(([path, title]) => ({
            path,
            title,
            fullName: "Suite " + title,
            status: "passed",
          })),
        },
      ],
    };
    verifyGitLayerContractCase(valid, "linux", id);
    for (const mutate of [
      (r) => r.cases.pop(),
      (r) => r.cases.push(r.cases[0]),
      (r) => r.cases[0].assertions.shift(),
      (r) => r.cases[0].assertions.push(r.cases[0].assertions[0]),
      (r) => (r.cases[0].assertions[0].path = "other"),
      (r) => (r.cases[0].assertions[0].title = "wrong"),
      (r) => (r.cases[0].assertions[0].fullName = "wrong"),
      (r) => (r.cases[0].assertions[0].status = "failed"),
      (r) => (r.cases[0].result = "partial"),
      (r) => (r.actualTests.pending = 1),
      (r) => (r.actualTests.failed = 1),
      (r) => {
        r.actualTests.passed = 1;
        r.actualTests.total = 1;
      },
      (r) => (r.profile = "fast"),
      (r) => (r.exitCode = 1),
      (r) => (r.reportSha256 = "not-a-digest"),
      (r) => (r.platform = "macos"),
      (r) => (r.outcome = "failed"),
    ]) {
      const bad = structuredClone(valid);
      mutate(bad);
      assert.throws(() => verifyGitLayerContractCase(bad, "linux", id), id);
    }
    assert.throws(() => verifyGitLayerContractCase(valid, "windows", id));
  }
});
