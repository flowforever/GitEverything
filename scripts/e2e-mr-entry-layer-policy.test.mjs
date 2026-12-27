import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MR_ENTRY_RENDERER_POLICIES,
  verifyMrEntryRendererCase,
} from "./e2e-mr-entry-layer-policy.mjs";

const id = "GE-MR-001";
function report() {
  return {
    platform: "linux",
    layer: "renderer-e2e",
    outcome: "subchecks-passed",
    errors: [],
    checks: MR_ENTRY_RENDERER_POLICIES[id].map((r) => ({
      ...r,
      result: "passed",
    })),
  };
}
test("MR entry renderer exact required nine markers including Repo list route", () => {
  verifyMrEntryRendererCase(report(), "linux", id);
  for (const mutation of [
    (r) => r.checks.pop(),
    (r) => r.checks.push({ ...r.checks[0] }),
    (r) => (r.checks.at(-1).suite = "mr-entry"),
    (r) => (r.checks[0].variant = "other"),
    (r) => (r.checks[1].result = "failed"),
    (r) => r.errors.push("bad"),
    (r) => (r.outcome = "failed"),
  ]) {
    const r = report();
    mutation(r);
    assert.throws(() => verifyMrEntryRendererCase(r, "linux", id));
  }
  assert.throws(() => verifyMrEntryRendererCase(report(), "windows", id));
  assert.throws(() =>
    verifyMrEntryRendererCase(report(), "linux", "GE-MR-010"),
  );
});
