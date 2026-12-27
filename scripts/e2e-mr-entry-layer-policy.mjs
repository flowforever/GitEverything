// Fixed Linux renderer requirements for exact MR entry/dedup. A caller must
// independently enforce archive/run/job/source-tree provenance and the exact
// product-equivalent test-only delta. Contract/native are not admitted here.
import assert from "node:assert/strict";

const id = "GE-MR-001";
const row = (suite, check, variant) =>
  Object.freeze({ id, suite, check, variant });
export const MR_ENTRY_RENDERER_POLICIES = Object.freeze({
  [id]: Object.freeze([
    ...[
      "actual-mywork-full-identity-same-iid-repointed-clone-tab-dedup",
      "actual-url-canonical-cross-host-open-existing-dedup-and-late-navigation",
      "actual-notification-authority-exact-project-repeat-tab-dedup",
      "actual-browser-handoff-background-foreground-exact-dedup",
    ].flatMap((check) =>
      ["light", "dark"].map((variant) => row("mr-entry", check, variant)),
    ),
    row(
      "repo-forge",
      "actual-repo-mr-list-late-page-exact-host-repo-iid-checkout-and-tab-dedup",
      "light",
    ),
  ]),
});
export function verifyMrEntryRendererCase(report, platform, caseId) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  assert.ok(
    Object.hasOwn(MR_ENTRY_RENDERER_POLICIES, caseId),
    "Unsupported full-layer case",
  );
  const expected = MR_ENTRY_RENDERER_POLICIES[caseId];
  const found = report.checks.filter((c) => c.id === caseId);
  assert.equal(found.length, expected.length, "Missing/extra Case markers");
  for (const row of expected) {
    const matches = found.filter((c) =>
      Object.entries(row).every(([k, v]) => c[k] === v),
    );
    assert.equal(
      matches.length,
      1,
      "Missing/duplicate marker " + JSON.stringify(row),
    );
    assert.equal(matches[0].result, "passed");
  }
}
