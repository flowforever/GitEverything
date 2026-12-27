"""Independent fixed raw CI marker policy mirroring the reviewed JS policy.

Only Linux renderer layers are eligible here. Archive hashes, Git identities,
source run/attempt, suite success and log provenance belong to the caller's
existing auditor; this module checks exact required markers in that raw log.
Never derive admission from the mutable registry or a passed-count summary.
"""
import json
from types import MappingProxyType


def _rows(case, checks, variants=("light",)):
    return frozenset((case, check, variant) for check in checks for variant in variants)


AI_INTEGRATION_RENDERER_POLICIES = MappingProxyType({
    "GE-AI-001": MappingProxyType({"ai-review": (
        _rows("GE-AI-001", (
            "actual-global-skill-run-recent-order-exact-head",
            "discovered-skill-absent-at-exact-head-refused-before-provider",
        )) |
        _rows("GE-AI-001", (
            "no-skill-local-mr-prompt-edit-save-deliberate-run",
            "explicit-ai-suggestion-metadata-only-editable-no-review",
        ), ("dark",))
    )}),
    "GE-AI-002": MappingProxyType({"ai-review": (
        _rows("GE-AI-002", (
            "stream-owner-survives-mr-section-switch-and-saves",
            "older-revision-result-remains-visible-navigation-refused",
            "provider-failure-keeps-private-partial-not-completed-after-reload",
        )) |
        _rows("GE-AI-002", (
            "cancel-exact-active-run-releases-pinned-checkout",
        ), ("dark",)) |
        _rows("GE-AI-003", (
            "reloaded-current-finding-opens-exact-changes-head-line",
        ))
    )}),
    "GE-AI-004": MappingProxyType({"ai-review-post": (
        _rows("GE-AI-004", (
            "actual-finding-private-draft-persistence-dedup-and-submit-cancel",
            "explicit-positional-review-submits-once-exact-mr-lens-refs-after-ack",
            "whole-review-warning-cancel-confirm-exact-bot-comment-once-stamped-repeat-refused",
        )) |
        _rows("GE-AI-004", (
            "revised-head-refuses-stale-finding-submit-private-discard-confirmed",
        ), ("dark",))
    )}),
    "GE-AI-006": MappingProxyType({"mr-chat": (
        _rows("GE-AI-006", (
            "exact-live-steering-ordered-persistence-and-copy-request",
            "stop-exact-running-session-keeps-conversation-history",
            "reload-hydrates-and-resumes-exact-saved-native-session",
            "unsupported-live-steering-keeps-draft-until-normal-resume",
        )) |
        _rows("GE-AI-006", (
            "non-codex-queue-dispatches-once-after-first-terminal",
        ), ("dark",))
    )}),
    "GE-INT-001": MappingProxyType({"jira-review": (
        _rows("GE-INT-001", (
            "actual-mr-jira-host-resolution-markdown-and-late-hover-isolation",
            "data-center-fields-parent-roundtrip-sanitized-description-exact-safe-opener",
            "unauthorized-hover-reads-only-exact-host-no-stale-fields-or-opening",
            "ambiguous-project-without-default-remains-text-unique-host-still-loads",
        )) |
        _rows("GE-INT-001", (
            "mismatched-catalog-account-refuses-cloud-links-without-fallback",
        ), ("dark",))
    )}),
    "GE-INT-002": MappingProxyType({"browser-handoff": _rows("GE-INT-002", (
        "extension-connect-canonical-exact-foreground-mr",
        "extension-canonical-dedupe-unknown-invalid-and-disabled-host-rejected",
        "real-host-enable-background-distinct-same-iid-tab-select",
        "real-host-revoke-and-automatic-disable-block-new-tabs",
    ), ("chrome/light", "edge/dark"))}),
    "GE-INT-003": MappingProxyType({"tools-integrations": _rows("GE-INT-003", ('tools-terminal-explicit-click-exact-checkout-no-shell-command-no-implicit-launch', 'pipeline-command-cancel-and-explicit-exact-ref-variables-dispatch-synthetic-result', 'scripts-user-scope-confirm-cancel-exact-argv-and-exit', 'research-explicit-readonly-stream-save-and-failure-no-write', 'automation-explicit-confirm-cancel-stale-target-and-exact-local-delivery'))}),
})

# Complete reviewed contract maps; no native admissions.
AI_INTEGRATION_CONTRACT_POLICIES = MappingProxyType({
    "GE-AI-001": frozenset(("src/test/review-quick-run.test.tsx", title) for title in (
        "runs only a deliberately selected discovered skill; suggestions are local/editable",
        "shows exact discovered Skill source and restores source-qualified recent one-click order after remount",
        "revalidates exact Skill name and source at pinned revision before one provider call and releases on refusal",
        "does not run an old recent Skill absent from discovery, or run before exact revision readiness",
    )),
    'GE-AI-006': frozenset((
        ('src/test/agent-session-resume.test.ts', 'resumes a specific host thread'),
        ('src/test/agent-session-resume.test.ts', 'passes image bytes to the native session without adding them to the prompt'),
        ('src/test/agent-session-resume.test.ts', 'rejects an absent native ID (null) before starting the CLI'),
        ('src/test/agent-session-mcp.test.ts', 'leaves built-in MCP disabled for callers that did not opt in'),
        ('src/test/agent-session-mcp.test.ts', 'keeps the editing permission independent from the MCP opt-in'),
        ('src/test/mr-chat.test.tsx', 'sends only the MR link when a native conversation starts and resumes without repeating MR metadata'),
        ('src/test/mr-chat.test.tsx', 'switches MRs without carrying the prior draft, attachments, transcript, or native session'),
        ('src/test/mr-chat.test.tsx', 'refuses a follow-up that names another MR even when the session id is valid'),
        ('src/test/mr-chat.test.tsx', 'keeps an in-flight response scoped to its MR while another MR is visible'),
        ('src/test/mr-chat.test.tsx', 'sends multiple follow-ups to the exact active Codex turn without a local queue'),
        ('src/test/mr-chat.test.tsx', 'keeps the draft when Codex rejects a follow-up instead of queuing or starting a turn'),
        ('src/test/mr-chat.test.tsx', 'keeps unsupported live follow-up local until explicit exact native-session resume'),
        ('src/test/mr-chat.test.tsx', 'queues an explicit follow-up while keeping the next draft editable'),
        ('src/test/mr-chat.test.tsx', 'pauses a queued message after the current turn is stopped and preserves a newer draft'),
        ('src/test/mr-chat.test.tsx', 'does not dispatch a queued follow-up on another MR or changed revision'),
        ('src/test/mr-chat.test.tsx', 'holds another turn until the cancelled CLI transport settles after the cancellation signal'),
        ('src/test/mr-chat-copy.test.tsx', 'copies each sent message and only the AI reply text'),
        ('src/test/mr-chat-copy.test.tsx', 'omits the AI copy action until there is text and leaves copy off elsewhere'),
        ('src/test/mr-chat-persistence.test.ts', 'reloads acknowledged follow-ups without reviving the live steering handle'),
        ('src/test/mr-chat-persistence.test.ts', 'restores the same MR/native session and marks an interrupted turn idle'),
        ('src/test/mr-chat-recovery.test.ts', 'rebuilds the same chat from prior messages and its MR link without loading the whole diff'),
        ('src/test/mr-chat-recovery.test.ts', 'honors Stop while the missing-thread transport is still settling'),
        ('src/test/mr-chat-recovery.test.ts', 'waits for the rejected channel to settle and ignores its late events during recovery'),
    )),
    'GE-INT-001': frozenset((
        ('src/test/jira-connections.test.tsx', 'keeps the exact HTTPS context path and rejects unsafe credential destinations'),
        ('src/test/jira-connections.test.tsx', 'validates a PAT without persisting it in the Jira connection catalog'),
        ('src/test/jira-connections.test.tsx', 'retains an expired catalog when refresh fails and never reuses it for another account'),
        ('src/test/jira-connections.test.tsx', "never shows account A's cached or late Jira issue or parent after replacing A with denied B"),
        ('src/test/jira-connections.test.tsx', 'does not retarget an old project to a new default or revive a disabled binding'),
        ('src/test/jira-connections.test.tsx', 'opens a project beyond the first page from Review without a repo link without rewriting explicit links or code'),
        ('src/test/jira-connections.test.tsx', 'preserves plaintext URLs, bracket links and code in title or commit text'),
        ('src/test/jira-connections.test.tsx', 'keeps an ambiguous key plain without a matching default and refreshes at six hours'),
        ('src/test/jira-connections.test.tsx', 'navigates to the parent inside the preview and returns (parent failure: false)'),
        ('src/test/jira-connections.test.tsx', 'navigates to the parent inside the preview and returns (parent failure: true)'),
        ('src/test/jira-connections.test.tsx', 'drops cached Jira detail and rejects a late list after disconnect'),
        ('src/test/jira-connections.test.tsx', 'closes the parent preview when the account changes on the same site'),
        ('src/test/jira-connections.test.tsx', 'isolates identical issue keys on two hosts and sends only exact host and issue key to the read boundary'),
        ('src/test/linked-issue-extraction-prs.test.tsx', 'adds no chip for a probed number that is a pull request'),
        ('src/test/linked-issue-extraction-prs.test.tsx', 'adds a probed number that is an issue'),
    )),
    'GE-AI-002': frozenset((
        ('src/test/ai-review-store-refusal.test.ts', 'ends a refused review in error with no text and nothing saved'),
        ('src/test/ai-review-store-refusal.test.ts', 'saves a normal stop'),
        ('src/test/ai-review-store-refusal.test.ts', 'streams progress across observer unmount and persists one exact revision result on reattach'),
        ('src/test/ai-review-store-refusal.test.ts', 'keeps failed streamed evidence as private partial and never marks the newer revision reviewed'),
        ('src/test/ai-review-store-refusal.test.ts', 'cancels the exact pinned CLI run, releases it and rejects late events from overwriting a successor'),
        ('src/test/ai-review-refusal.test.ts', 'rejects a content-filter finish that streamed refusal text, and clears the text'),
        ('src/test/ai-review-refusal.test.ts', 'returns without throwing when aborted, even after a content-filter finish'),
        ('src/test/ai-review-refusal.test.ts', 'treats a cancel after the finish part as a cancel (no abort part)'),
        ('src/test/review-partial-null.test.ts', 'settles with null data for an empty store'),
        ('src/test/review-partial-null.test.ts', 'returns the newest kept partial of the ref, past a later completed review'),
    )),
    'GE-AI-004': frozenset((
        ('src/test/review-history-post.test.tsx', 'stamps the record and toasts only after a successful post'),
        ('src/test/review-history-post.test.tsx', 'neither stamps nor toasts when the post is refused'),
        ('src/test/review-history-post.test.tsx', 'hides Post when the panel has no post route'),
        ('src/test/review-history-post.test.tsx', 'asks before posting a timed-out partial; cancel aborts'),
        ('src/test/review-history-post.test.tsx', 'shows a stamped row as posted and asks before posting again'),
        ('src/test/review-history-post.test.tsx', 'holds its own post in flight with focus kept and presses ignored'),
        ('src/test/review-history-post.test.tsx', 'posts nothing when the selection moved while the PR stayed painted'),
        ('src/test/review-history-post.test.tsx', 'posts nothing when the rendered PR changed'),
        ('src/test/reviews-history-posted.test.ts', 'stamps the named record and only it'),
        ('src/test/reviews-history-posted.test.ts', 'keeps a successful stamp as a session receipt'),
        ('src/test/pr-review-panel-post.test.tsx', "posts, resets and toasts, then stamps the run's record"),
        ('src/test/pr-review-panel-post.test.tsx', 'stamps nothing and keeps the text when the post is refused'),
        ('src/test/pr-review-panel-post.test.tsx', 'calls onPost zero times while held for a post in flight'),
        ('src/test/pr-review-panel-post.test.tsx', 'posts nothing when a hold lands while the confirm is open'),
        ('src/test/pr-review-panel-post.test.tsx', 'posts nothing when the selection moved while the PR stayed painted'),
        ('src/test/pr-review-panel-post.test.tsx', 'posts nothing when the rendered PR changed'),
        ('src/test/ai-review-draft-submit.test.tsx', 'persists private anchored draft across reopen, Cancel writes nothing, explicit submit posts exact MR once after acknowledgement'),
        ('src/test/ai-review-draft-submit.test.tsx', 'refuses an older AI anchor before any Forge call and retains the private draft'),
        ('src/test/ai-review-draft-submit.test.tsx', 'a refused submit preserves exact draft and reports failure rather than success'),
    )),
    'GE-INT-002': frozenset((
        ('src/test/browser-integration-settings.test.tsx', 'guides automatic connection and preserves manual host disable'),
        ('src/test/browser-mr-handoff.test.tsx', 'does not interrupt a modal for foreground requests'),
        ('src/test/browser-mr-handoff.test.tsx', 'defers connection until the user selects a background tab'),
        ('src/test/browser-mr-handoff.test.tsx', 'adds one verified background tab without changing active view'),
        ('src/test/browser-mr-handoff.test.tsx', 'records failed lookups without opening any tab'),
        ('src/test/browser-mr-handoff.test.tsx', 'activates the verified exact MR in foreground and refuses a late lookup after navigation'),
        ('src/test/browser-mr-handoff.test.tsx', 'keeps identical MR numbers on different host and project identities separate'),
        ('src/test/browser-extension-contract.test.ts', 'uses shipped chrome extension startup and revocation boundary with canonical URL only'),
        ('src/test/browser-extension-contract.test.ts', 'uses shipped edge extension startup and revocation boundary with canonical URL only'),
    )),
    'GE-INT-003': frozenset((
        ('src/test/automation-delivery-outcome.test.ts', 'records a vanished local PR as failed, naming why'),
        ('src/test/automation-delivery-outcome.test.ts', 'never carries a result id onto the failed outcome'),
        ('src/test/automation-delivery-outcome.test.ts', 'records a delivered run as delivered, with its result id when present'),
        ('src/test/automation-run-now-local-head.test.ts', 'refuses a head named like an Object.prototype key that the tips read omitted'),
        ('src/test/automation-run-now-local-head.test.ts', "reports a failed tips read as the run's own failure, not an unresolved head"),
        ('src/test/automation-run-now-local-head.test.ts', 'names exact local target and enabled review action in confirmation, Cancel never rechecks or starts it'),
        ('src/test/automation-run-now-local-head.test.ts', 'revalidates the exact confirmed local PR before execution and refuses a deleted target'),
        ('src/test/tools-script-contract.test.tsx', 'scopes task registration, confirms first file run, retains defaults, and sends exact argv only to synthetic PTY'),
        ('src/test/tools-script-contract.test.tsx', 'opens terminal only on explicit exact checkout call without interpolating a command'),
        ('src/test/tools-research-contract.test.tsx', 'starts Research only on explicit submit in read-only repo scope and saves the cited report only on request'),
        ('src/test/tools-research-contract.test.tsx', 'preserves failed research partial without a report, and cancels only the exact active research session'),
        ('src/test/ai-automation-refusal.test.ts', 'fails a refused run and delivers or persists nothing'),
        ('src/test/ai-automation-refusal.test.ts', 'delivers a normal stop'),
    )),
})

def ai_integration_contract_policy(env):
    if env.get("level") != "contract" or env.get("platform") != "linux":
        return None
    return AI_INTEGRATION_CONTRACT_POLICIES.get(env.get("caseId"))


def ai_integration_renderer_policy(env):
    """Return the exact raw-auditor suite map or None for unsupported layers."""
    if env.get("level") != "renderer-e2e" or env.get("platform") != "linux":
        return None
    policy = AI_INTEGRATION_RENDERER_POLICIES.get(env.get("caseId"))
    return dict(policy) if policy else None


def verify_ai_integration_raw_renderer_log(env, suite_name, log_text):
    """Require unique exact own-Case rows and named cross-Case prerequisites.

    Unrelated successful markers in a required suite are permitted, including
    other AI-003 checks. They do not earn any admission. A named prerequisite
    with an extra/wrong variant still fails rather than being filtered away.
    """
    policy = ai_integration_renderer_policy(env)
    assert policy is not None and suite_name in policy, "Unsupported renderer Case/suite"
    expected = policy[suite_name]
    case = env["caseId"]
    prerequisite_keys = {
        (row_id, check) for row_id, check, _ in expected if row_id != case
    }
    actual = []
    prefix = "GE_RENDERER_CHECK "
    for line in log_text.splitlines():
        if line.startswith(prefix):
            marker = json.loads(line[len(prefix):])
            assert isinstance(marker, dict), "Invalid raw renderer marker"
            row_id = marker["id"]
            check = marker["check"]
            if row_id == case or (row_id, check) in prerequisite_keys:
                assert set(marker) == {"id", "check", "variant"}
                actual.append((row_id, check, marker["variant"]))
    assert len(actual) == len(expected), "Missing/extra raw Case marker"
    assert set(actual) == expected, "Incorrect/duplicate raw Case marker"
    return True
