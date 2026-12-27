import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NAT_RENDERER_POLICIES,
  verifyNatRendererCase,
} from "./e2e-nat-renderer-policy.mjs";
test("fixed NAT renderer layers require every exact marker including prerequisite; reject missing, duplicate, extra, wrong scope", () => {
  for (const [id, entries] of Object.entries(NAT_RENDERER_POLICIES)) {
    const report = {
      platform: "linux",
      layer: "renderer-e2e",
      outcome: "subchecks-passed",
      errors: [],
      checks: entries.map((c) => ({ ...c, result: "passed" })),
    };
    report.checks.push({
      id: "GE-SEC-002",
      suite: "security-privacy",
      check: "markdown-preview-opted-out-explicit-handoff-only",
      variant: "renderer-body",
      result: "passed",
    });
    const verify = (r) => verifyNatRendererCase(r, "linux", id);
    verify(report);
    for (const edit of [
      (r) => r.checks.shift(),
      (r) => r.checks.push(r.checks[0]),
      (r) => (r.checks[0].variant = "other"),
      (r) => (r.checks[0].suite = "other"),
      (r) => (r.checks[0].result = "failed"),
      (r) => r.checks.push({ ...r.checks[0], check: "not-reviewed" }),
      (r) => (r.outcome = "failed"),
      (r) => (r.errors = ["error"]),
    ]) {
      const bad = structuredClone(report);
      edit(bad);
      assert.throws(() => verify(bad));
    }
    assert.throws(() => verifyNatRendererCase(report, "windows", id));
    assert.throws(() => verifyNatRendererCase(report, "linux", "GE-SEC-002"));
  }
});
