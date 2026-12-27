// Fixed renderer-only completion candidates. Native launcher/installer,
// actual disk retention, OS menu and physical E2E remain separate gates.
import assert from "node:assert/strict";
const rows = (id, suite, checks, variants) =>
  checks.flatMap((check) =>
    variants.map((variant) => Object.freeze({ id, suite, check, variant })),
  );
export const NAT_RENDERER_POLICIES = Object.freeze({
  "GE-NAT-001": Object.freeze(
    rows(
      "GE-NAT-001",
      "profile-startup",
      [
        "real-shell-cold-request-waits-for-git-and-opens-exact-linked-root",
        "real-shell-warm-switch-exact-root-and-repeat-deduplicates-tabs",
        "real-shell-invalid-failed-empty-requests-no-navigation-or-write-private-diagnostics",
      ],
      ["light/1440"],
    ),
  ),
  // Native positioning, OS tray HWND/menu and Rust dispatch remain separate.
  "GE-NAT-002": Object.freeze([
    ...rows("GE-NAT-002","tray-popover",[
      "real-tray-active-first-independent-worktree-mr-ranges-persist",
      "real-tray-stale-generation-refusal-reordered-original-index-mr-action",
    ],["light/455x730"]),
    ...rows("GE-NAT-002","tray-popover",[
      "real-tray-worktree-payload-main-listener-opens-exact-changes",
    ],["light/1440"]),
    ...rows("GE-NAT-002","tray-popover",[
      "actual-dark-tray-week-team-exact-route-independent-ranges-remount-and-escape",
    ],["dark/455x730"]),
  ]),
  "GE-NAT-007": Object.freeze([
    ...rows(
      "GE-NAT-007",
      "security-privacy",
      [
        "diagnostic-range-two-hours-day-custom-exact-invalid-no-read",
        "diagnostic-retention-and-future-ranges-refuse-without-export",
      ],
      ["light", "dark"],
    ),
    // Exact named private error / retry / explicit save/copy prerequisite.
    // Do NOT admit full SEC-002; other SEC-002 markers are unrelated here.
    ...rows(
      "GE-SEC-002",
      "security-privacy",
      ["diagnostic-failure-private-error-and-explicit-copy-save"],
      ["light", "dark"],
    ),
  ]),
});
export function verifyNatRendererCase(report, platform, caseId) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  assert.ok(
    Object.hasOwn(NAT_RENDERER_POLICIES, caseId),
    "Unsupported NAT renderer Case",
  );
  const expected = NAT_RENDERER_POLICIES[caseId];
  const prerequisite = expected.filter((r) => r.id !== caseId);
  const found = report.checks.filter(
    (c) =>
      c.id === caseId ||
      prerequisite.some((r) => r.id === c.id && r.check === c.check),
  );
  assert.equal(found.length, expected.length, "Missing/extra Case markers");
  for (const row of expected) {
    const hits = found.filter((c) =>
      Object.entries(row).every(([k, v]) => c[k] === v),
    );
    assert.equal(hits.length, 1, "Wrong/duplicate exact NAT renderer marker");
    assert.equal(hits[0].result, "passed");
  }
}
