import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  SEC_RENDERER_POLICY,
  sec001RendererPolicy,
  verifySec001RendererCase,
} from "./e2e-sec-renderer-policy.mjs";
const expectedReport = () => ({
  platform: "linux",
  layer: "renderer-e2e",
  outcome: "subchecks-passed",
  errors: [],
  checks: SEC_RENDERER_POLICY.map((r) => ({ ...r, result: "passed" })),
});
const key = (r) => JSON.stringify([r.id, r.suite, r.check, r.variant]);
test("fixed SEC001 20 exact rows match registered and independent Python policies", () => {
  const registry = JSON.parse(
    readFileSync(
      new URL("../test/e2e/catalog/renderer-assertions.json", import.meta.url),
      "utf8",
    ),
  ).checks.flatMap((r) => r.variants.map((variant) => ({ ...r, variant })));
  const exact = SEC_RENDERER_POLICY.map(key).sort();
  assert.equal(exact.length, 20);
  assert.equal(new Set(exact).size, 20);
  assert.deepEqual(
    registry
      .filter((r) => r.id === "GE-SEC-001")
      .map(key)
      .sort(),
    SEC_RENDERER_POLICY.filter((r) => r.id === "GE-SEC-001")
      .map(key)
      .sort(),
  );
  for (const row of SEC_RENDERER_POLICY)
    assert.equal(registry.filter((r) => key(r) === key(row)).length, 1);
  const py = spawnSync(
    "python3",
    [
      "-B",
      "-c",
      `import importlib.util,sys,json\ns=importlib.util.spec_from_file_location('sec',sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);print(json.dumps([[i,suite,c,v] for suite,entries in m.POLICY.items() for i,c,v in entries]))`,
      fileURLToPath(new URL("./e2e-sec-renderer-policy.py", import.meta.url)),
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
test("SEC001 renderer exact raw-report marker scope fails closed", () => {
  const report = expectedReport();
  report.checks.push({
    id: "GE-MR-004",
    suite: "mr-actions",
    check: "lgtm-plain-comment-approval-refusal-rollback-approve-withdraw",
    variant: "split/light",
    result: "passed",
  });
  const verify = (r) => verifySec001RendererCase(r, "linux", "GE-SEC-001");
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
  assert.throws(() => verifySec001RendererCase(report, "win", "GE-SEC-001"));
  assert.throws(() => verifySec001RendererCase(report, "linux", "GE-SEC-002"));
  assert.equal(
    sec001RendererPolicy({
      caseId: "GE-SEC-001",
      level: "native",
      platform: "linux",
    }),
    null,
  );
});
