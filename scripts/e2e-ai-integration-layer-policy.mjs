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
  // Actual repository Tools: terminal, pipeline, scripts, research and explicit local PR automation.
  "GE-INT-003": policy(
    rows("GE-INT-003", "tools-integrations", [
      "tools-terminal-explicit-click-exact-checkout-no-shell-command-no-implicit-launch",
      "pipeline-command-cancel-and-explicit-exact-ref-variables-dispatch-synthetic-result",
      "scripts-user-scope-confirm-cancel-exact-argv-and-exit",
      "research-explicit-readonly-stream-save-and-failure-no-write",
      "automation-explicit-confirm-cancel-stale-target-and-exact-local-delivery",
    ]),
  ),
});

// Complete named contracts: Quick Run, Review lifecycle/private submit, MR Chat, and Jira isolated reads.
// Native/provider claims and the explicitly missing scopes below remain closed.
// Missing scope: AI-003 original review-session opening; AI-005 general Repo
// context; AG-001 real hooks/Claude integration; AG-002 lost/reordered/
// disconnected events; AG-003 external original-session Review Comment;
// AG-004 Main/SubAgent token accounting; AG-005 multiwindow/state convergence;
// INT-004 artifact lifecycle breadth (native layers remain separate).
// All of those retain their truthful partial-subcheck status.
export const AI_INTEGRATION_CONTRACT_POLICIES = Object.freeze({
  "GE-AI-001": Object.freeze(
    [
      "runs only a deliberately selected discovered skill; suggestions are local/editable",
      "shows exact discovered Skill source and restores source-qualified recent one-click order after remount",
      "revalidates exact Skill name and source at pinned revision before one provider call and releases on refusal",
      "does not run an old recent Skill absent from discovery, or run before exact revision readiness",
    ].map((title) =>
      Object.freeze(["src/test/review-quick-run.test.tsx", title]),
    ),
  ),
  "GE-AI-006": Object.freeze(
    [
      [
        "src/test/agent-session-resume.test.ts",
        "resumes a specific host thread",
      ],
      [
        "src/test/agent-session-resume.test.ts",
        "passes image bytes to the native session without adding them to the prompt",
      ],
      [
        "src/test/agent-session-resume.test.ts",
        "rejects an absent native ID (null) before starting the CLI",
      ],
      [
        "src/test/agent-session-mcp.test.ts",
        "leaves built-in MCP disabled for callers that did not opt in",
      ],
      [
        "src/test/agent-session-mcp.test.ts",
        "keeps the editing permission independent from the MCP opt-in",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "sends only the MR link when a native conversation starts and resumes without repeating MR metadata",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "switches MRs without carrying the prior draft, attachments, transcript, or native session",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "refuses a follow-up that names another MR even when the session id is valid",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "keeps an in-flight response scoped to its MR while another MR is visible",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "sends multiple follow-ups to the exact active Codex turn without a local queue",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "keeps the draft when Codex rejects a follow-up instead of queuing or starting a turn",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "keeps unsupported live follow-up local until explicit exact native-session resume",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "queues an explicit follow-up while keeping the next draft editable",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "pauses a queued message after the current turn is stopped and preserves a newer draft",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "does not dispatch a queued follow-up on another MR or changed revision",
      ],
      [
        "src/test/mr-chat.test.tsx",
        "holds another turn until the cancelled CLI transport settles after the cancellation signal",
      ],
      [
        "src/test/mr-chat-copy.test.tsx",
        "copies each sent message and only the AI reply text",
      ],
      [
        "src/test/mr-chat-copy.test.tsx",
        "omits the AI copy action until there is text and leaves copy off elsewhere",
      ],
      [
        "src/test/mr-chat-persistence.test.ts",
        "reloads acknowledged follow-ups without reviving the live steering handle",
      ],
      [
        "src/test/mr-chat-persistence.test.ts",
        "restores the same MR/native session and marks an interrupted turn idle",
      ],
      [
        "src/test/mr-chat-recovery.test.ts",
        "rebuilds the same chat from prior messages and its MR link without loading the whole diff",
      ],
      [
        "src/test/mr-chat-recovery.test.ts",
        "honors Stop while the missing-thread transport is still settling",
      ],
      [
        "src/test/mr-chat-recovery.test.ts",
        "waits for the rejected channel to settle and ignores its late events during recovery",
      ],
    ].map((row) => Object.freeze(row)),
  ),
  "GE-INT-001": Object.freeze(
    [
      [
        "src/test/jira-connections.test.tsx",
        "keeps the exact HTTPS context path and rejects unsafe credential destinations",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "validates a PAT without persisting it in the Jira connection catalog",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "retains an expired catalog when refresh fails and never reuses it for another account",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "never shows account A's cached or late Jira issue or parent after replacing A with denied B",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "does not retarget an old project to a new default or revive a disabled binding",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "opens a project beyond the first page from Review without a repo link without rewriting explicit links or code",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "preserves plaintext URLs, bracket links and code in title or commit text",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "keeps an ambiguous key plain without a matching default and refreshes at six hours",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "navigates to the parent inside the preview and returns (parent failure: false)",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "navigates to the parent inside the preview and returns (parent failure: true)",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "drops cached Jira detail and rejects a late list after disconnect",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "closes the parent preview when the account changes on the same site",
      ],
      [
        "src/test/jira-connections.test.tsx",
        "isolates identical issue keys on two hosts and sends only exact host and issue key to the read boundary",
      ],
      [
        "src/test/linked-issue-extraction-prs.test.tsx",
        "adds no chip for a probed number that is a pull request",
      ],
      [
        "src/test/linked-issue-extraction-prs.test.tsx",
        "adds a probed number that is an issue",
      ],
    ].map((row) => Object.freeze(row)),
  ),
  "GE-AI-002": Object.freeze(
    [
      [
        "src/test/ai-review-store-refusal.test.ts",
        "ends a refused review in error with no text and nothing saved",
      ],
      ["src/test/ai-review-store-refusal.test.ts", "saves a normal stop"],
      [
        "src/test/ai-review-store-refusal.test.ts",
        "streams progress across observer unmount and persists one exact revision result on reattach",
      ],
      [
        "src/test/ai-review-store-refusal.test.ts",
        "keeps failed streamed evidence as private partial and never marks the newer revision reviewed",
      ],
      [
        "src/test/ai-review-store-refusal.test.ts",
        "cancels the exact pinned CLI run, releases it and rejects late events from overwriting a successor",
      ],
      [
        "src/test/ai-review-refusal.test.ts",
        "rejects a content-filter finish that streamed refusal text, and clears the text",
      ],
      [
        "src/test/ai-review-refusal.test.ts",
        "returns without throwing when aborted, even after a content-filter finish",
      ],
      [
        "src/test/ai-review-refusal.test.ts",
        "treats a cancel after the finish part as a cancel (no abort part)",
      ],
      [
        "src/test/review-partial-null.test.ts",
        "settles with null data for an empty store",
      ],
      [
        "src/test/review-partial-null.test.ts",
        "returns the newest kept partial of the ref, past a later completed review",
      ],
    ].map((row) => Object.freeze(row)),
  ),
  "GE-AI-004": Object.freeze(
    [
      [
        "src/test/review-history-post.test.tsx",
        "stamps the record and toasts only after a successful post",
      ],
      [
        "src/test/review-history-post.test.tsx",
        "neither stamps nor toasts when the post is refused",
      ],
      [
        "src/test/review-history-post.test.tsx",
        "hides Post when the panel has no post route",
      ],
      [
        "src/test/review-history-post.test.tsx",
        "asks before posting a timed-out partial; cancel aborts",
      ],
      [
        "src/test/review-history-post.test.tsx",
        "shows a stamped row as posted and asks before posting again",
      ],
      [
        "src/test/review-history-post.test.tsx",
        "holds its own post in flight with focus kept and presses ignored",
      ],
      [
        "src/test/review-history-post.test.tsx",
        "posts nothing when the selection moved while the PR stayed painted",
      ],
      [
        "src/test/review-history-post.test.tsx",
        "posts nothing when the rendered PR changed",
      ],
      [
        "src/test/reviews-history-posted.test.ts",
        "stamps the named record and only it",
      ],
      [
        "src/test/reviews-history-posted.test.ts",
        "keeps a successful stamp as a session receipt",
      ],
      [
        "src/test/pr-review-panel-post.test.tsx",
        "posts, resets and toasts, then stamps the run's record",
      ],
      [
        "src/test/pr-review-panel-post.test.tsx",
        "stamps nothing and keeps the text when the post is refused",
      ],
      [
        "src/test/pr-review-panel-post.test.tsx",
        "calls onPost zero times while held for a post in flight",
      ],
      [
        "src/test/pr-review-panel-post.test.tsx",
        "posts nothing when a hold lands while the confirm is open",
      ],
      [
        "src/test/pr-review-panel-post.test.tsx",
        "posts nothing when the selection moved while the PR stayed painted",
      ],
      [
        "src/test/pr-review-panel-post.test.tsx",
        "posts nothing when the rendered PR changed",
      ],
      [
        "src/test/ai-review-draft-submit.test.tsx",
        "persists private anchored draft across reopen, Cancel writes nothing, explicit submit posts exact MR once after acknowledgement",
      ],
      [
        "src/test/ai-review-draft-submit.test.tsx",
        "refuses an older AI anchor before any Forge call and retains the private draft",
      ],
      [
        "src/test/ai-review-draft-submit.test.tsx",
        "a refused submit preserves exact draft and reports failure rather than success",
      ],
    ].map((row) => Object.freeze(row)),
  ),
  "GE-INT-002": Object.freeze(
    [
      [
        "src/test/browser-integration-settings.test.tsx",
        "guides automatic connection and preserves manual host disable",
      ],
      [
        "src/test/browser-mr-handoff.test.tsx",
        "does not interrupt a modal for foreground requests",
      ],
      [
        "src/test/browser-mr-handoff.test.tsx",
        "defers connection until the user selects a background tab",
      ],
      [
        "src/test/browser-mr-handoff.test.tsx",
        "adds one verified background tab without changing active view",
      ],
      [
        "src/test/browser-mr-handoff.test.tsx",
        "records failed lookups without opening any tab",
      ],
      [
        "src/test/browser-mr-handoff.test.tsx",
        "activates the verified exact MR in foreground and refuses a late lookup after navigation",
      ],
      [
        "src/test/browser-mr-handoff.test.tsx",
        "keeps identical MR numbers on different host and project identities separate",
      ],
      [
        "src/test/browser-extension-contract.test.ts",
        "uses shipped chrome extension startup and revocation boundary with canonical URL only",
      ],
      [
        "src/test/browser-extension-contract.test.ts",
        "uses shipped edge extension startup and revocation boundary with canonical URL only",
      ],
    ].map((row) => Object.freeze(row)),
  ),
  "GE-INT-003": Object.freeze(
    [
      [
        "src/test/automation-delivery-outcome.test.ts",
        "records a vanished local PR as failed, naming why",
      ],
      [
        "src/test/automation-delivery-outcome.test.ts",
        "never carries a result id onto the failed outcome",
      ],
      [
        "src/test/automation-delivery-outcome.test.ts",
        "records a delivered run as delivered, with its result id when present",
      ],
      [
        "src/test/automation-run-now-local-head.test.ts",
        "refuses a head named like an Object.prototype key that the tips read omitted",
      ],
      [
        "src/test/automation-run-now-local-head.test.ts",
        "reports a failed tips read as the run's own failure, not an unresolved head",
      ],
      [
        "src/test/automation-run-now-local-head.test.ts",
        "names exact local target and enabled review action in confirmation, Cancel never rechecks or starts it",
      ],
      [
        "src/test/automation-run-now-local-head.test.ts",
        "revalidates the exact confirmed local PR before execution and refuses a deleted target",
      ],
      [
        "src/test/tools-script-contract.test.tsx",
        "scopes task registration, confirms first file run, retains defaults, and sends exact argv only to synthetic PTY",
      ],
      [
        "src/test/tools-script-contract.test.tsx",
        "opens terminal only on explicit exact checkout call without interpolating a command",
      ],
      [
        "src/test/tools-research-contract.test.tsx",
        "starts Research only on explicit submit in read-only repo scope and saves the cited report only on request",
      ],
      [
        "src/test/tools-research-contract.test.tsx",
        "preserves failed research partial without a report, and cancels only the exact active research session",
      ],
      [
        "src/test/ai-automation-refusal.test.ts",
        "fails a refused run and delivers or persists nothing",
      ],
      ["src/test/ai-automation-refusal.test.ts", "delivers a normal stop"],
    ].map((row) => Object.freeze(row)),
  ),
});

export function verifyAiIntegrationContractCase(report, platform, id) {
  assert.equal(platform, "linux");
  assert.equal(report.platform, platform);
  assert.equal(report.profile, "all-contract");
  assert.equal(report.outcome, "passed");
  assert.equal(report.exitCode, 0);
  assert.match(report.reportSha256, /^[a-f0-9]{64}$/);
  assert.ok(
    Object.hasOwn(AI_INTEGRATION_CONTRACT_POLICIES, id),
    "No complete AI/integration contract policy",
  );
  const expected = AI_INTEGRATION_CONTRACT_POLICIES[id];
  const tests = report.actualTests;
  assert.ok(
    Number.isSafeInteger(tests?.total) && tests.total >= expected.length,
  );
  assert.equal(tests.passed, tests.total);
  assert.equal(tests.failed, 0);
  assert.equal(tests.pending, 0);
  const cases = report.cases.filter((c) => c.id === id);
  assert.equal(cases.length, 1, "Missing/duplicate Case");
  const c = cases[0];
  assert.equal(c.level, "contract");
  assert.equal(c.platform, platform);
  assert.equal(c.result, "subchecks-passed");
  assert.equal(c.coverage, "partial-subchecks");
  assert.equal(c.assertions.length, expected.length);
  for (const [path, title] of expected) {
    const actual = c.assertions.filter(
      (a) => a.path === path && a.title === title,
    );
    assert.equal(actual.length, 1, "Missing/duplicate contract " + title);
    assert.equal(actual[0].status, "passed");
    assert.ok(actual[0].fullName?.endsWith(title));
  }
  return true;
}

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
