// Fixed renderer-only SEC001 proof. Native, filesystem and physical proof stay separate.
import assert from "node:assert/strict";
const caseId = "GE-SEC-001";
const rows = (id, suite, checks, variants) =>
  checks.flatMap((check) =>
    variants.map((variant) => Object.freeze({ id, suite, check, variant })),
  );
export const SEC_RENDERER_POLICY = Object.freeze([
  ...rows(
    caseId,
    "security-privacy",
    ["malicious-markdown-script-form-ref-and-authority-inert"],
    ["renderer-body"],
  ),
  ...rows(
    caseId,
    "mr-chat",
    [
      "actual-mr-description-and-title-hostile-text-inert",
      "actual-mr-chat-traversal-and-outside-checkout-refused-no-read",
    ],
    ["light"],
  ),
  ...rows(
    caseId,
    "desktop",
    ["actual-hostile-repo-alias-text-exact-checkout-open"],
    ["vertical/light"],
  ),
  ...rows(
    caseId,
    "repo-forge",
    ["actual-worktree-preview-link-refusal-no-content-retry-or-write"],
    ["light"],
  ),
  ...rows(
    "GE-REP-007",
    "desktop",
    ["actual-mywork-review-clone-identity"],
    ["automatic", "explicit", "stale", "host", "namespace", "port"],
  ),
  ...rows(
    "GE-MR-006",
    "review",
    ["local-association-refuses-missing-ambiguous-stale"],
    ["missing", "wrong-host", "ambiguous", "branch-switched"],
  ),
  ...rows(
    "GE-AI-004",
    "ai-review-post",
    ["revised-head-refuses-stale-finding-submit-private-discard-confirmed"],
    ["dark"],
  ),
  ...rows(
    "GE-MR-004",
    "mr-actions",
    ["actual-permission-missing-head-and-server-stale-merge-guards"],
    ["split/light"],
  ),
  ...rows(
    "GE-INT-002",
    "browser-handoff",
    ["extension-canonical-dedupe-unknown-invalid-and-disabled-host-rejected"],
    ["chrome/light", "edge/dark"],
  ),
  ...rows(
    "GE-MR-009",
    "mywork",
    ["actual-active-account-switch-holds-new-result-and-logout-hides-old-rows"],
    ["light"],
  ),
]);
export const sec001RendererPolicy = (env) =>
  env.caseId === caseId &&
  env.level === "renderer-e2e" &&
  env.platform === "linux"
    ? SEC_RENDERER_POLICY
    : null;
export function verifySec001RendererCase(report, platform, id) {
  assert.ok(
    sec001RendererPolicy({ caseId: id, level: "renderer-e2e", platform }),
    "Unsupported SEC renderer Case",
  );
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  assert.ok(Array.isArray(report.checks));
  const prerequisites = new Set(
    SEC_RENDERER_POLICY.filter((x) => x.id !== caseId).map((x) =>
      JSON.stringify([x.id, x.check]),
    ),
  );
  const found = report.checks.filter(
    (x) =>
      x.id === caseId || prerequisites.has(JSON.stringify([x.id, x.check])),
  );
  assert.equal(
    found.length,
    SEC_RENDERER_POLICY.length,
    "Missing/extra SEC001 renderer markers",
  );
  for (const row of SEC_RENDERER_POLICY) {
    const hits = found.filter((x) =>
      Object.entries(row).every(([k, v]) => x[k] === v),
    );
    assert.equal(hits.length, 1, "Wrong/duplicate exact SEC001 marker");
    assert.equal(hits[0].result, "passed");
  }
  return true;
}
