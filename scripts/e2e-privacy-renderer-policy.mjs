// Fixed renderer-only SEC002 proof. Native, filesystem and physical proof stay separate.
import assert from "node:assert/strict";
const caseId = "GE-SEC-002";
const rows = (id, suite, checks, variants) =>
  checks.flatMap((check) =>
    variants.map((variant) => Object.freeze({ id, suite, check, variant })),
  );
export const PRIVACY_RENDERER_POLICY = Object.freeze([
  ...rows(
    "GE-SEC-002",
    "security-privacy",
    ["diagnostic-failure-private-error-and-explicit-copy-save"],
    ["light", "dark"],
  ),
  ...rows(
    "GE-SEC-002",
    "security-privacy",
    ["markdown-preview-opted-out-explicit-handoff-only"],
    ["renderer-body"],
  ),
  ...rows(
    "GE-SEC-002",
    "security-privacy",
    [
      "actual-secret-artifact-detail-ignores-extra-private-fields-and-scheme-refusal",
      "actual-forbidden-artifact-not-clean-no-secret-action",
      "actual-github-secret-metadata-no-location-fetch-or-secret-exposure",
    ],
    ["light", "dark"],
  ),
  ...rows(
    "GE-NAT-007",
    "security-privacy",
    [
      "diagnostic-range-two-hours-day-custom-exact-invalid-no-read",
      "diagnostic-retention-and-future-ranges-refuse-without-export",
    ],
    ["light", "dark"],
  ),
  ...rows(
    "GE-AI-005",
    "mr-chat",
    ["tracked-suggestions-and-explicit-attachment-exclusion-refuse-leak"],
    ["dark"],
  ),
  ...rows(
    "GE-INT-002",
    "browser-handoff",
    [
      "extension-canonical-dedupe-unknown-invalid-and-disabled-host-rejected",
      "real-host-revoke-and-automatic-disable-block-new-tabs",
    ],
    ["chrome/light", "edge/dark"],
  ),
]);
export const sec002RendererPolicy = (env) =>
  env.caseId === caseId &&
  env.level === "renderer-e2e" &&
  env.platform === "linux"
    ? PRIVACY_RENDERER_POLICY
    : null;
export function verifySec002RendererCase(report, platform, id) {
  assert.ok(
    sec002RendererPolicy({ caseId: id, level: "renderer-e2e", platform }),
    "Unsupported SEC renderer Case",
  );
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  assert.ok(Array.isArray(report.checks));
  const prerequisites = new Set(
    PRIVACY_RENDERER_POLICY.filter((x) => x.id !== caseId).map((x) =>
      JSON.stringify([x.id, x.check]),
    ),
  );
  const found = report.checks.filter(
    (x) =>
      x.id === caseId || prerequisites.has(JSON.stringify([x.id, x.check])),
  );
  assert.equal(
    found.length,
    PRIVACY_RENDERER_POLICY.length,
    "Missing/extra SEC002 renderer markers",
  );
  for (const row of PRIVACY_RENDERER_POLICY) {
    const hits = found.filter((x) =>
      Object.entries(row).every(([k, v]) => x[k] === v),
    );
    assert.equal(hits.length, 1, "Wrong/duplicate exact SEC002 marker");
    assert.equal(hits[0].result, "passed");
  }
  return true;
}
