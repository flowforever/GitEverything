// Reviewed fixed renderer-layer requirements only. A passed marker is not a
// native process, provider, keychain, or extension-installation proof. The
// caller must first verify the independently downloaded artifact, Git source
// identity, CI job and exact-product/test-only delta in e2e-case-admission.mjs.
// Do not derive these policies from the mutable registry or test counts.
import assert from "node:assert/strict";

const rows = (id, suite, checks, variants = ["light"]) =>
  checks.flatMap((check) =>
    variants.map((variant) => Object.freeze({ id, suite, check, variant })),
  );
const policy = (entries) => Object.freeze(entries);

export const AI_INTEGRATION_RENDERER_POLICIES = Object.freeze({
  // Real Review tab: discovered source, direct Skill launch at exact HEAD,
  // recent rerun after reload, no-skill fallback, editable/local prompt and
  // deliberate AI suggestion limited to MR metadata; missing Skill refuses.
  "GE-AI-001": policy([
    ...rows("GE-AI-001", "ai-review", [
      "actual-global-skill-run-recent-order-exact-head",
      "discovered-skill-absent-at-exact-head-refused-before-provider",
    ]),
    ...rows(
      "GE-AI-001",
      "ai-review",
      [
        "no-skill-local-mr-prompt-edit-save-deliberate-run",
        "explicit-ai-suggestion-metadata-only-editable-no-review",
      ],
      ["dark"],
    ),
  ]),
  // Current completed Review must hydrate after reload (named prerequisite
  // from AI-003), not just a failed/stale record. This is NOT full AI-003 credit.
  "GE-AI-002": policy([
    ...rows("GE-AI-002", "ai-review", [
      "stream-owner-survives-mr-section-switch-and-saves",
      "older-revision-result-remains-visible-navigation-refused",
      "provider-failure-keeps-private-partial-not-completed-after-reload",
    ]),
    ...rows(
      "GE-AI-002",
      "ai-review",
      ["cancel-exact-active-run-releases-pinned-checkout"],
      ["dark"],
    ),
    ...rows("GE-AI-003", "ai-review", [
      "reloaded-current-finding-opens-exact-changes-head-line",
    ]),
  ]),
  // Both the positional Finding draft route and whole-result comment route
  // must be proven: privacy, cancel, explicit confirmation, acknowledgement,
  // exact repo/lens/comparison, no repeated write and old-HEAD refusal.
  "GE-AI-004": policy([
    ...rows("GE-AI-004", "ai-review-post", [
      "actual-finding-private-draft-persistence-dedup-and-submit-cancel",
      "explicit-positional-review-submits-once-exact-mr-lens-refs-after-ack",
      "whole-review-warning-cancel-confirm-exact-bot-comment-once-stamped-repeat-refused",
    ]),
    ...rows(
      "GE-AI-004",
      "ai-review-post",
      ["revised-head-refuses-stale-finding-submit-private-discard-confirmed"],
      ["dark"],
    ),
  ]),
  // Actual chat send, steering / queued / unsupported, exact cancellation,
  // copy request, ordered persistence and original native-id resume after
  // reload. Synthetic provider boundary is appropriate for renderer only.
  "GE-AI-006": policy([
    ...rows("GE-AI-006", "mr-chat", [
      "exact-live-steering-ordered-persistence-and-copy-request",
      "stop-exact-running-session-keeps-conversation-history",
      "reload-hydrates-and-resumes-exact-saved-native-session",
      "unsupported-live-steering-keeps-draft-until-normal-resume",
    ]),
    ...rows(
      "GE-AI-006",
      "mr-chat",
      ["non-codex-queue-dispatches-once-after-first-terminal"],
      ["dark"],
    ),
  ]),
  // Real MR link/hover + Jira field and parent navigation across two configured
  // hosts, wrong-account catalog refusal, ambiguous project refusal, authorized
  // Data Center context path and exact read-only requests, 403 no stale fields.
  "GE-INT-001": policy([
    ...rows("GE-INT-001", "jira-review", [
      "actual-mr-jira-host-resolution-markdown-and-late-hover-isolation",
      "data-center-fields-parent-roundtrip-sanitized-description-exact-safe-opener",
      "unauthorized-hover-reads-only-exact-host-no-stale-fields-or-opening",
      "ambiguous-project-without-default-remains-text-unique-host-still-loads",
    ]),
    ...rows(
      "GE-INT-001",
      "jira-review",
      ["mismatched-catalog-account-refuses-cloud-links-without-fallback"],
      ["dark"],
    ),
  ]),
  // Actual shipped extension handlers + production Settings and MR renderer;
  // synthetic browser/native bridge, so BOTH browser-kind variants are needed,
  // without claiming Chrome/Edge installation or actual native host execution.
  "GE-INT-002": policy(
    rows(
      "GE-INT-002",
      "browser-handoff",
      [
        "extension-connect-canonical-exact-foreground-mr",
        "extension-canonical-dedupe-unknown-invalid-and-disabled-host-rejected",
        "real-host-enable-background-distinct-same-iid-tab-select",
        "real-host-revoke-and-automatic-disable-block-new-tabs",
      ],
      ["chrome/light", "edge/dark"],
    ),
  ),
});

// The CURRENT contract registry lists narrower assertions, not complete
// Case layers. No contract or native admission is allowed by this module.
// Missing scope: AI-003 original review-session opening; AI-005 general Repo
// context; AG-001 real hooks/Claude integration; AG-002 lost/reordered/
// disconnected events; AG-003 external original-session Review Comment;
// AG-004 Main/SubAgent token accounting; AG-005 multiwindow/state convergence;
// INT-003 scripts/research/automation; INT-004 artifact lifecycle breadth.
// All of those retain their truthful partial-subcheck status.
export const AI_INTEGRATION_CONTRACT_POLICIES = Object.freeze({});

export function verifyAiIntegrationRendererCase(report, platform, id) {
  const expected = Object.hasOwn(AI_INTEGRATION_RENDERER_POLICIES, id)
    ? AI_INTEGRATION_RENDERER_POLICIES[id]
    : undefined;
  assert.ok(expected, "No complete AI/integration renderer policy: " + id);
  assert.equal(platform, "linux");
  assert.equal(report.schemaVersion, 1);
  assert.equal(report.platform, platform);
  assert.equal(report.layer, "renderer-e2e");
  assert.equal(report.coverage, "partial-subchecks");
  assert.equal(report.outcome, "subchecks-passed");
  assert.deepEqual(report.errors, []);
  assert.ok(Array.isArray(report.checks));
  // A report claiming success alongside a failed/missing/unexecuted marker is
  // inconsistent with the evaluator output. Reject even if that marker belongs
  // to an unrelated Case.
  assert.ok(
    report.checks.every((row) => row?.result === "passed"),
    "Renderer report contains non-passing markers",
  );

  // All markers for the target Case are fixed; extras are not silently accepted.
  // A cross-Case prerequisite includes only its named marker (any wrong suite or
  // variant still fails), so unrelated valid markers of that other Case neither
  // earn full credit nor compromise this admission.
  const actual = report.checks.filter(
    (row) =>
      row.id === id ||
      expected.some(
        (entry) =>
          entry.id !== id && entry.id === row.id && entry.check === row.check,
      ),
  );
  assert.equal(actual.length, expected.length, "Missing/extra Case markers");
  for (const row of expected) {
    const matches = actual.filter((candidate) =>
      Object.entries(row).every(([key, value]) => candidate[key] === value),
    );
    assert.equal(
      matches.length,
      1,
      "Missing/duplicate exact renderer marker: " + JSON.stringify(row),
    );
    assert.equal(matches[0].result, "passed");
  }
  return true;
}
