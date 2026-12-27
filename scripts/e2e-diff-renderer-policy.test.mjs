import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  DIFF_RENDERER_POLICIES,
  verifyDiffRendererCase,
} from "./e2e-diff-renderer-policy.mjs";
import { isTestOnlyDelta } from "./e2e-source-identity.mjs";

const id = "GE-DIF-008";
const report = () => ({
  platform: "linux",
  layer: "renderer-e2e",
  outcome: "subchecks-passed",
  errors: [],
  checks: DIFF_RENDERER_POLICIES[id].map((c) => ({ ...c, result: "passed" })),
});
test("GE-DIF-008 fixed renderer policy independently requires all legacy 5 and six exact immutable clipboard/Unicode/CRLF markers", () => {
  const r = report();
  assert.equal(r.checks.length, 11);
  assert.equal(r.checks.filter((c) => c.suite === "preferences").length, 5);
  assert.equal(r.checks.filter((c) => c.suite === "diff-caret").length, 6);
  verifyDiffRendererCase(r, "linux", id);
  for (const row of r.checks) {
    const missing = report();
    missing.checks = missing.checks.filter(
      (c) =>
        !(
          c.suite === row.suite &&
          c.check === row.check &&
          c.variant === row.variant
        ),
    );
    assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
    const dup = structuredClone(missing);
    dup.checks.push({ ...dup.checks[0] });
    assert.throws(() => verifyDiffRendererCase(dup, "linux", id));
  }
});
test("GE-DIF-008 renderer policy rejects extra, substituted suite/variant, native-only and nonpassing evidence", () => {
  for (const mutate of [
    (r) => r.checks.push({ ...r.checks[0], check: "invented" }),
    (r) => (r.checks[0].suite = "invented"),
    (r) => (r.checks[0].variant = "split/dark"),
    (r) => (r.checks[0].result = "skipped"),
    (r) => (r.errors = ["failure"]),
    (r) => (r.outcome = "failed"),
    (r) => (r.layer = "native"),
    (r) => (r.platform = "windows"),
  ]) {
    const r = report();
    mutate(r);
    assert.throws(() => verifyDiffRendererCase(r, "linux", id));
  }
  assert.throws(() => verifyDiffRendererCase(report(), "windows", id));
  assert.throws(() => verifyDiffRendererCase(report(), "linux", "GE-DIF-999"));
});
test("independent Python artifact-policy markers exactly match JS", () => {
  const result = spawnSync(
    "python3",
    [
      "-c",
      `
import importlib.util,json
spec=importlib.util.spec_from_file_location("policy","scripts/e2e-diff-renderer-policy.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
print(json.dumps(sorted([suite,cid,check,variant] for case in m.DIFF_RENDERER_POLICY.values() for suite, rows in case.items() for cid,check,variant in rows)))
`,
    ],
    { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } },
  );
  assert.equal(result.status, 0, result.stderr);
  const js = Object.values(DIFF_RENDERER_POLICIES)
    .flat()
    .map((c) => [c.suite, c.id, c.check, c.variant])
    .sort();
  assert.deepEqual(JSON.parse(result.stdout), js);
});

test("canonical renderer registration contains exactly the fixed policy rows and test-only paths, without fabricating evidence", () => {
  const registry = JSON.parse(
    readFileSync("test/e2e/catalog/renderer-assertions.json", "utf8"),
  );
  const registered = registry.checks
    .filter((c) => c.id === id)
    .flatMap((c) =>
      c.variants.map((variant) => ({
        id: c.id,
        suite: c.suite,
        check: c.check,
        variant,
      })),
    );
  const sort = (arr) =>
    arr.map((c) => [c.suite, c.id, c.check, c.variant]).sort();
  assert.deepEqual(sort(registered), sort(DIFF_RENDERER_POLICIES[id]));
  const catalog = JSON.parse(
    readFileSync("test/e2e/catalog/cases.json", "utf8"),
  );
  assert.ok(
    catalog.cases
      .find((c) => c.id === id)
      .candidate_evidence.includes(
        "test/apple-review-browser/diff-caret/check.mjs",
      ),
  );
  const runner = readFileSync("scripts/run-e2e-browser.mjs", "utf8");
  assert.match(
    runner,
    /\"diff-caret\", \"test\/apple-review-browser\/diff-caret\/check\.mjs\"/,
  );
  assert.ok(
    isTestOnlyDelta([
      "test/apple-review-browser/diff-caret/check.mjs",
      "test/apple-review-browser/diff-caret/fixture.tsx",
      "test/apple-review-browser/diff-caret/fixture.html",
      "scripts/e2e-diff-renderer-policy.mjs",
      "scripts/e2e-diff-renderer-policy.py",
      "scripts/e2e-diff-renderer-policy.test.mjs",
      "scripts/e2e-diff-renderer-policy.test.py",
      "scripts/e2e-case-admission.mjs",
      "scripts/e2e-audit-admissions.py",
      "test/e2e/catalog/renderer-assertions.json",
      "test/e2e/catalog/cases.json",
      "scripts/run-e2e-browser.mjs",
      ".github/workflows/e2e-catalog.yml",
    ]),
  );
  assert.equal(
    isTestOnlyDelta([
      "test/apple-review-browser/diff-caret/check.mjs",
      "src/features/diff/rendered-text-caret.tsx",
    ]),
    false,
  );
});

test("GE-DIF-011 immutable symbol renderer requires six fixed independent named assertions", () => {
  const id = "GE-DIF-011";
  const checks = DIFF_RENDERER_POLICIES[id].map((c) => ({
    ...c,
    result: "passed",
  }));
  const report = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  assert.equal(checks.length, 6);
  verifyDiffRendererCase(report, "linux", id);
  for (let i = 0; i < checks.length; i++) {
    const missing = structuredClone(report);
    missing.checks.splice(i, 1);
    assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
    missing.checks.push({ ...missing.checks[0] });
    assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
  }
  for (const [key, value] of [
    ["suite", "preferences"],
    ["variant", "split/dark"],
    ["result", "skipped"],
  ]) {
    const bad = structuredClone(report);
    bad.checks[0][key] = value;
    assert.throws(() => verifyDiffRendererCase(bad, "linux", id));
  }
  const registered = JSON.parse(
    readFileSync("test/e2e/catalog/renderer-assertions.json", "utf8"),
  )
    .checks.filter((c) => c.id === id)
    .flatMap((c) =>
      c.variants.map((variant) => ({
        id: c.id,
        suite: c.suite,
        check: c.check,
        variant,
      })),
    );
  const sort = (arr) =>
    arr.map((c) => [c.suite, c.id, c.check, c.variant]).sort();
  assert.deepEqual(sort(registered), sort(checks));
});

test("GE-DIF-012 immutable partial reference renderer requires three fixed independent named assertions", () => {
  const id = "GE-DIF-012";
  const checks = DIFF_RENDERER_POLICIES[id].map((c) => ({
    ...c,
    result: "passed",
  }));
  const report = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  assert.equal(checks.length, 3);
  verifyDiffRendererCase(report, "linux", id);
  for (let i = 0; i < checks.length; i++) {
    const missing = structuredClone(report);
    missing.checks.splice(i, 1);
    assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
    missing.checks.push({ ...missing.checks[0] });
    assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
  }
  for (const [key, value] of [
    ["suite", "preferences"],
    ["variant", "split/dark"],
    ["result", "skipped"],
  ]) {
    const bad = structuredClone(report);
    bad.checks[0][key] = value;
    assert.throws(() => verifyDiffRendererCase(bad, "linux", id));
  }
  const registered = JSON.parse(
    readFileSync("test/e2e/catalog/renderer-assertions.json", "utf8"),
  )
    .checks.filter((c) => c.id === id)
    .flatMap((c) =>
      c.variants.map((variant) => ({
        id: c.id,
        suite: c.suite,
        check: c.check,
        variant,
      })),
    );
  const sort = (arr) =>
    arr.map((c) => [c.suite, c.id, c.check, c.variant]).sort();
  assert.deepEqual(sort(registered), sort(checks));
});

test("GE-DIF-014 exact navigation and toolbar renderer requires three fixed independent named assertions", () => {
  const id = "GE-DIF-014";
  const checks = DIFF_RENDERER_POLICIES[id].map((c) => ({
    ...c,
    result: "passed",
  }));
  const report = {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks,
  };
  assert.equal(checks.length, 3);
  verifyDiffRendererCase(report, "linux", id);
  for (let i = 0; i < checks.length; i++) {
    const missing = structuredClone(report);
    missing.checks.splice(i, 1);
    assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
    missing.checks.push({ ...missing.checks[0] });
    assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
  }
  for (const [key, value] of [
    ["suite", "preferences"],
    ["variant", "split/dark"],
    ["result", "skipped"],
  ]) {
    const bad = structuredClone(report);
    bad.checks[0][key] = value;
    assert.throws(() => verifyDiffRendererCase(bad, "linux", id));
  }
  const registered = JSON.parse(
    readFileSync("test/e2e/catalog/renderer-assertions.json", "utf8"),
  )
    .checks.filter((c) => c.id === id)
    .flatMap((c) =>
      c.variants.map((variant) => ({
        id: c.id,
        suite: c.suite,
        check: c.check,
        variant,
      })),
    );
  const sort = (arr) =>
    arr.map((c) => [c.suite, c.id, c.check, c.variant]).sort();
  assert.deepEqual(sort(registered), sort(checks));
});

test("GE-DIF-001/002/004/005/006/010/013/015 exact renderer policies guard real scope, every marker and raw registration", () => {
  const registry = JSON.parse(
    readFileSync("test/e2e/catalog/renderer-assertions.json", "utf8"),
  ).checks;
  for (const [id, count] of [
    ["GE-DIF-001", 4],
    ["GE-DIF-004", 6],
    ["GE-DIF-002", 5],
    ["GE-DIF-003", 9],
    ["GE-DIF-005", 4],
    ["GE-DIF-006", 4],
    ["GE-DIF-010", 7],
    ["GE-DIF-015", 4],
    ["GE-DIF-013", 3],
  ]) {
    const expected = DIFF_RENDERER_POLICIES[id];
    assert.equal(expected.length, count);
    const mapped = registry
      .filter((c) => c.id === id)
      .flatMap((c) =>
        c.variants.map((variant) => ({
          id,
          suite: c.suite,
          check: c.check,
          variant,
        })),
      );
    const key = (c) => [c.id, c.suite, c.check, c.variant].join("|");
    assert.deepEqual(mapped.map(key).sort(), expected.map(key).sort());
    const actual = {
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: expected.map((c) => ({ ...c, result: "passed" })),
    };
    verifyDiffRendererCase(actual, "linux", id);
    for (let i = 0; i < count; i++) {
      const missing = structuredClone(actual);
      missing.checks.splice(i, 1);
      assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
      missing.checks.push({ ...missing.checks[0] });
      assert.throws(() => verifyDiffRendererCase(missing, "linux", id));
      for (const [field, value] of [
        ["suite", "invented"],
        ["variant", "invented"],
        ["result", "pending"],
      ]) {
        const wrong = structuredClone(actual);
        wrong.checks[i][field] = value;
        assert.throws(() => verifyDiffRendererCase(wrong, "linux", id));
      }
    }
    assert.throws(() => verifyDiffRendererCase(actual, "macos", id));
  }
});
