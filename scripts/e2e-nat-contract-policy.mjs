// Diagnostic contract frontend plus separate required actual backend Rust proof.
import assert from "node:assert/strict";
export const NAT007_CONTRACT_POLICY = Object.freeze([
  [
    "src/test/analytics-privacy.test.tsx",
    "keeps exception and console capture off when replay is enabled"
  ],
  [
    "src/test/analytics-privacy.test.tsx",
    "shows errors and recovers locally without reporting them"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "generates the last two hours locally and copies or saves exactly the preview"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "uses the latest rolling day and validates a custom range before reading logs"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "rejects expired and future diagnostic ranges without reading sharing or retaining a prior preview"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "diagnostic backend failure stays private and retry shares only explicit exact preview with save cancellation"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "does not record in browser mode and exposes only a fixed event code on desktop"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "records only allowlisted navigation stages and bounded counters"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "omits non-finite metrics, bounds numeric values, and refuses unrecognized codes"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "records bounded aggregate image loading stages without attachment URLs"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "records only allowlisted Markdown preview outcomes"
  ]
]);
export const NAT007_BACKEND_NAMES = Object.freeze([
  "diagnostics::tests::prunes_disk_and_reopens_without_expired_events",
  "diagnostics::tests::bounds_storage_and_suppresses_repeated_events",
  "diagnostics::tests::report_filters_exact_bounds_and_rejects_invalid_ranges",
  "diagnostics::tests::diagnostic_schema_refuses_unstructured_text",
  "diagnostics::tests::review_workbench_diagnostic_codes_do_not_admit_private_content",
  "diagnostics::tests::agent_activity_report_contains_only_allowlisted_codes",
  "diagnostics::tests::markdown_image_report_uses_only_bounded_fields",
  "diagnostics::tests::markdown_preview_schema_rejects_user_content",
  "diagnostics::tests::navigation_logs_preserve_attempts_and_export_typed_failure_details",
  "diagnostics::tests::navigation_schema_rejects_paths_raw_errors_and_unknown_codes",
  "diagnostics::tests::structured_navigation_storage_respects_byte_cap_and_retains_newest",
  "diagnostics::tests::import_navigation_uses_same_bounded_schema"
]);
export function nat007ContractPolicy(env) {
  return env?.caseId === "GE-NAT-007" &&
    env.level === "contract" &&
    env.platform === "linux"
    ? NAT007_CONTRACT_POLICY
    : null;
}
export function verifyNat007ContractCase(report, platform, id) {
  assert.equal(id, "GE-NAT-007");
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  const t = report.actualTests;
  assert.ok(
    Number.isSafeInteger(t.total) && t.total >= NAT007_CONTRACT_POLICY.length,
  );
  assert.equal(t.passed, t.total);
  assert.equal(t.failed, 0);
  assert.equal(t.pending, 0);
  const cases = report.cases.filter((c) => c.id === id);
  assert.equal(cases.length, 1);
  const c = cases[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.assertions.length, NAT007_CONTRACT_POLICY.length);
  for (const [path, title] of NAT007_CONTRACT_POLICY) {
    const a = c.assertions.filter((r) => r.path === path && r.title === title);
    assert.equal(a.length, 1, "Missing/duplicate contract " + title);
    assert.equal(a[0].status, "passed");
    assert.ok(a[0].fullName?.endsWith(title));
  }
}
