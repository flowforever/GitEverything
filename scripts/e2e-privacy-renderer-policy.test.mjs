import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  PRIVACY_RENDERER_POLICY,
  sec002RendererPolicy,
  verifySec002RendererCase,
} from "./e2e-privacy-renderer-policy.mjs";
const expectedReport = () => ({
  platform: "linux",
  layer: "renderer-e2e",
  outcome: "subchecks-passed",
  errors: [],
  checks: PRIVACY_RENDERER_POLICY.map((r) => ({ ...r, result: "passed" })),
});
const key = (r) => JSON.stringify([r.id, r.suite, r.check, r.variant]);
test("fixed SEC002 18 exact rows match registered and independent Python policies", () => {
  const registry = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/renderer-assertions.json", import.meta.url),
      "utf8",
    ),
  ).checks.flatMap((r) => r.variants.map((variant) => ({ ...r, variant })));
  const exact = PRIVACY_RENDERER_POLICY.map(key).sort();
  assert.equal(exact.length, 18);
  assert.equal(new Set(exact).size, 18);
  assert.deepEqual(
    registry
      .filter((r) => r.id === "GE-SEC-002")
      .map(key)
      .sort(),
    PRIVACY_RENDERER_POLICY.filter((r) => r.id === "GE-SEC-002")
      .map(key)
      .sort(),
  );
  for (const row of PRIVACY_RENDERER_POLICY)
    assert.equal(registry.filter((r) => key(r) === key(row)).length, 1);
  const py = spawnSync(
    "python3",
    [
      "-B",
      "-c",
      `import importlib.util,sys,json\ns=importlib.util.spec_from_file_location('sec',sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);print(json.dumps([[i,suite,c,v] for suite,entries in m.POLICY.items() for i,c,v in entries]))`,
      fileURLToPath(
        new URL("./e2e-privacy-renderer-policy.py", import.meta.url),
      ),
    ],
    { encoding: "utf8" },
  );
  assert.equal(py.status, 0, py.stderr);
  assert.deepEqual(
    JSON.parse(py.stdout)
      .map((r) => JSON.stringify(r))
      .sort(),
    exact,
  );
});
test("SEC002 renderer exact raw-report marker scope fails closed", () => {
  const report = expectedReport();
  report.checks.push({
    id: "GE-MR-004",
    suite: "mr-actions",
    check: "lgtm-plain-comment-approval-refusal-rollback-approve-withdraw",
    variant: "split/light",
    result: "passed",
  });
  const verify = (r) => verifySec002RendererCase(r, "linux", "GE-SEC-002");
  verify(report);
  for (const mutate of [
    (r) => r.checks.shift(),
    (r) => r.checks.push(r.checks[0]),
    (r) => (r.checks[0].variant = "other"),
    (r) => (r.checks[0].suite = "other"),
    (r) => (r.checks[0].id = "foreign"),
    (r) => (r.checks[0].result = "failed"),
    (r) => r.checks.push({ ...r.checks[0], check: "not-reviewed" }),
    (r) => (r.outcome = "failed"),
    (r) => (r.errors = ["failed"]),
  ]) {
    const bad = structuredClone(report);
    mutate(bad);
    assert.throws(() => verify(bad));
  }
  assert.throws(() => verifySec002RendererCase(report, "win", "GE-SEC-002"));
  assert.throws(() => verifySec002RendererCase(report, "linux", "GE-SEC-001"));
  assert.equal(
    sec002RendererPolicy({
      caseId: "GE-SEC-002",
      level: "native",
      platform: "linux",
    }),
    null,
  );
});
