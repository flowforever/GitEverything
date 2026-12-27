// Exact security contracts, paired mandatory actual Rust proof; no native/physical credit.
import assert from "node:assert/strict";
export const SEC002_CONTRACT_POLICY = Object.freeze([
  [
    "src/test/ai-automation-refusal.test.ts",
    "fails a refused run and delivers or persists nothing"
  ],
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
    "records bounded aggregate image loading stages without attachment URLs"
  ],
  [
    "src/test/diagnostics-section.test.tsx",
    "records only allowlisted Markdown preview outcomes"
  ],
  [
    "src/test/markdown-hosted-images.test.tsx",
    "leaves an allowlisted URL on the webview and reads nothing"
  ],
  [
    "src/test/markdown-hosted-images.test.tsx",
    "routes a tenant's URL under that tenant's source"
  ],
  [
    "src/test/markdown-hosted-images.test.tsx",
    "a read withdrawn by a text change or unmount writes nothing and caches nothing"
  ],
  [
    "src/test/hosted-image-api.test.ts",
    "a signal aborted at call time rejects with its reason and invokes nothing"
  ],
  [
    "src/test/mr-chat-file-links.test.tsx",
    "does not make a sanitized scheme link executable"
  ]
]);
export const SEC002_BACKEND_NAMES = Object.freeze([
  "hosted_image::tests::production_client_does_not_follow_redirects",
  "hosted_image::tests::credential_is_absent_on_every_redirect_hop",
  "hosted_image::tests::a_refused_redirect_target_is_never_requested",
  "hosted_image::tests::fourth_redirect_is_refused_after_exactly_four_requests",
  "link_preview::tests::ip_is_blocked_covers_every_private_range",
  "link_preview::tests::validate_url_rejects_non_http_schemes",
  "link_preview::tests::a_private_network_image_url_is_refused_before_any_request",
  "forge::http::tests::resolve_url_refuses_absolute_urls_off_the_api_base",
  "forge::glab::account_hosts_tests::explicit_token_mismatch_or_missing_host_removes_the_whole_family",
  "forge::glab::account_hosts_tests::explicit_api_token_pins_its_host_independently_of_origin",
  "forge::session::tests::redact_all_token_prefixes",
  "forge::session::tests::sanitize_line_redacts_before_truncating",
  "forge::gitlab_findings::tests::the_leaked_secret_never_reaches_the_wire",
  "diagnostics::tests::diagnostic_schema_refuses_unstructured_text",
  "diagnostics::tests::navigation_schema_rejects_paths_raw_errors_and_unknown_codes",
  "diagnostics::tests::review_workbench_diagnostic_codes_do_not_admit_private_content"
]);
export function sec002ContractPolicy(env) {
  return env?.caseId === "GE-SEC-002" &&
    env.level === "contract" &&
    env.platform === "linux"
    ? SEC002_CONTRACT_POLICY
    : null;
}
export function verifySec002ContractCase(report, platform, id) {
  assert.equal(id, "GE-SEC-002");
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  const t = report.actualTests;
  assert.ok(
    Number.isSafeInteger(t.total) && t.total >= SEC002_CONTRACT_POLICY.length,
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
  assert.equal(c.assertions.length, SEC002_CONTRACT_POLICY.length);
  for (const [path, title] of SEC002_CONTRACT_POLICY) {
    const a = c.assertions.filter((r) => r.path === path && r.title === title);
    assert.equal(a.length, 1, "Missing/duplicate contract " + title);
    assert.equal(a[0].status, "passed");
    assert.ok(a[0].fullName?.endsWith(title));
  }
}
