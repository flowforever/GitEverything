import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  APP_LAYER_CONTRACT_POLICIES,
  APP_LAYER_RENDERER_POLICIES,
  verifyAppLayerContractCase,
  verifyAppLayerRendererCase,
} from "./e2e-app-layer-policy.mjs";

test("fixed App renderer sets are the exact registered executable markers", () => {
  // Test the correspondence, never use the mutable registry to admit.
  const registry = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/renderer-assertions.json", import.meta.url),
    ),
  );
  for (const [id, expected] of Object.entries(APP_LAYER_RENDERER_POLICIES)) {
    const actual = registry.checks
      .filter((x) => x.id === id)
      .flatMap((x) =>
        x.variants.map((variant) => ({
          id: x.id,
          suite: x.suite,
          check: x.check,
          variant,
        })),
      );
    assert.deepEqual(
      actual.map(JSON.stringify).sort(),
      expected.map(JSON.stringify).sort(),
    );
  }
});
test("fixed App and Repo contract sets exactly equal registered executable assertions", () => {
  const registry = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/assertions.json", import.meta.url),
    ),
  );
  for (const [id, expected] of Object.entries(APP_LAYER_CONTRACT_POLICIES)) {
    const rows = registry.cases.filter(
      (c) => c.id === id && c.level === "contract" && c.platform === "linux",
    );
    assert.equal(rows.length, 1, id);
    assert.deepEqual(
      rows[0].assertions
        .map(({ path, title }) => JSON.stringify([path, title]))
        .sort(),
      expected.map(JSON.stringify).sort(),
      id,
    );
  }
});
test("renderer and contract admit only the explicitly reviewed App layers", () => {
  assert.deepEqual(Object.keys(APP_LAYER_RENDERER_POLICIES), [
    "GE-APP-001",
    "GE-APP-002",
    "GE-APP-003",
    "GE-APP-004",
    "GE-APP-005",
    "GE-APP-006",
    "GE-APP-007",
    "GE-APP-009",
    "GE-APP-010",
    "GE-NAT-003",
    "GE-NAT-004",
    "GE-NAT-005",
    "GE-REP-001",
  ]);
  assert.deepEqual(Object.keys(APP_LAYER_CONTRACT_POLICIES), [
    "GE-APP-001",
    "GE-APP-002",
    "GE-APP-003",
    "GE-APP-004",
    "GE-APP-005",
    "GE-APP-006",
    "GE-APP-007",
    "GE-APP-009",
    "GE-APP-010",
    "GE-NAT-003",
    "GE-NAT-005",
    "GE-NAT-006",
    "GE-REP-001",
  ]);
  for (const id of [
    "GE-APP-004",
    "GE-APP-005",
    "GE-APP-006",
    "GE-APP-007",
    "GE-APP-008",
    "GE-APP-009",
    "GE-APP-010",
    "GE-SEC-001",
    "GE-SEC-002",
    "GE-SEC-003",
  ]) {
    assert.equal(
      Object.hasOwn(APP_LAYER_RENDERER_POLICIES, id),
      id === "GE-APP-004" ||
        id === "GE-APP-005" ||
        id === "GE-APP-006" ||
        id === "GE-APP-007" ||
        id === "GE-APP-009" ||
        id === "GE-APP-010",
    );
    assert.equal(
      Object.hasOwn(APP_LAYER_CONTRACT_POLICIES, id),
      [
        "GE-APP-004",
        "GE-APP-005",
        "GE-APP-006",
        "GE-APP-007",
        "GE-APP-009",
        "GE-APP-010",
      ].includes(id),
    );
  }
});
test("renderer denies missing, duplicate, failed, invented, wrong variant/suite and non-renderer proof", () => {
  for (const [id, expected] of Object.entries(APP_LAYER_RENDERER_POLICIES)) {
    const r = {
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: expected.map((x) => ({ ...x, result: "passed" })),
    };
    verifyAppLayerRendererCase(r, "linux", id);
    verifyAppLayerRendererCase(
      {
        ...r,
        checks: [
          ...r.checks,
          {
            id: "GE-SEC-003",
            suite: "global-workspace",
            check: "untargeted",
            variant: "light",
            result: "passed",
          },
        ],
      },
      "linux",
      id,
    );
    assert.throws(() => verifyAppLayerRendererCase(r, "windows", id));
    for (const mutate of [
      (r) => r.checks.pop(),
      (r) => r.checks.push(r.checks[0]),
      (r) => (r.checks[0].id = "GE-SEC-003"),
      (r) => (r.checks[0].suite = "wrong"),
      (r) => (r.checks[0].variant = "wrong"),
      (r) => (r.checks[0].result = "suite-failed"),
      (r) => r.checks.push({ ...r.checks[0], check: "invented" }),
      (r) => r.errors.push("bad raw marker"),
      (r) => (r.outcome = "failed"),
      (r) => (r.layer = "native"),
      (r) => (r.platform = "macos"),
    ]) {
      const bad = structuredClone(r);
      mutate(bad);
      assert.throws(() => verifyAppLayerRendererCase(bad, "linux", id));
    }
  }
});
test("contract requires all exact state/path assertions and no pending or failed actual tests", () => {
  for (const [id, rows] of Object.entries(APP_LAYER_CONTRACT_POLICIES)) {
    const r = {
      platform: "linux",
      profile: "all-contract",
      outcome: "passed",
      exitCode: 0,
      reportSha256: "a".repeat(64),
      actualTests: {
        total: rows.length,
        passed: rows.length,
        failed: 0,
        pending: 0,
      },
      cases: [
        {
          id,
          platform: "linux",
          level: "contract",
          result: "subchecks-passed",
          assertions: rows.map(([path, title]) => ({
            path,
            title,
            fullName: "Suite " + title,
            status: "passed",
          })),
        },
      ],
    };
    verifyAppLayerContractCase(r, "linux", id);
    for (const mutate of [
      (r) => r.cases[0].assertions.pop(),
      (r) =>
        r.cases[0].assertions.push({
          ...r.cases[0].assertions[0],
          title: "invented",
        }),
      (r) => (r.platform = "windows"),
      (r) => r.cases[0].assertions.push(r.cases[0].assertions[0]),
      (r) => (r.cases[0].assertions[0].path = "wrong.tsx"),
      (r) => (r.cases[0].assertions[0].status = "failed"),
      (r) => (r.cases[0].assertions[0].fullName = "wrong"),
      (r) => (r.actualTests.pending = 1),
      (r) => (r.actualTests.total = 1),
      (r) => (r.actualTests.failed = 1),
      (r) => (r.profile = "smoke"),
      (r) => (r.exitCode = 1),
      (r) => (r.reportSha256 = "not-a-digest"),
    ]) {
      const bad = structuredClone(r);
      mutate(bad);
      assert.throws(() => verifyAppLayerContractCase(bad, "linux", id));
    }
  }
});
