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
})

# Only complete Quick Run contract; no native admissions.
AI_INTEGRATION_CONTRACT_POLICIES = MappingProxyType({
    "GE-AI-001": frozenset(("src/test/review-quick-run.test.tsx", title) for title in (
        "runs only a deliberately selected discovered skill; suggestions are local/editable",
        "shows exact discovered Skill source and restores source-qualified recent one-click order after remount",
        "revalidates exact Skill name and source at pinned revision before one provider call and releases on refusal",
        "does not run an old recent Skill absent from discovery, or run before exact revision readiness",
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
