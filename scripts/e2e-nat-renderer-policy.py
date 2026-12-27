"""Fixed renderer-only policies: standalone native/physical/contract remain
unproven; actual full successful run/raw source/landed gates are mandatory."""
import json

POLICIES={
    "GE-NAT-001":{"profile-startup": {
        ("GE-NAT-001",check,"light/1440") for check in (
            "real-shell-cold-request-waits-for-git-and-opens-exact-linked-root",
            "real-shell-warm-switch-exact-root-and-repeat-deduplicates-tabs",
            "real-shell-invalid-failed-empty-requests-no-navigation-or-write-private-diagnostics",
        )
    }},
    "GE-NAT-002":{"tray-popover":{
        ("GE-NAT-002","real-tray-active-first-independent-worktree-mr-ranges-persist","light/455x730"),
        ("GE-NAT-002","real-tray-stale-generation-refusal-reordered-original-index-mr-action","light/455x730"),
        ("GE-NAT-002","real-tray-worktree-payload-main-listener-opens-exact-changes","light/1440"),
        ("GE-NAT-002","actual-dark-tray-week-team-exact-route-independent-ranges-remount-and-escape","dark/455x730"),
    }},
    "GE-NAT-007":{"security-privacy":{
        ("GE-NAT-007",check,theme) for theme in ("light","dark") for check in (
            "diagnostic-range-two-hours-day-custom-exact-invalid-no-read",
            "diagnostic-retention-and-future-ranges-refuse-without-export",
        )
    }|{("GE-SEC-002","diagnostic-failure-private-error-and-explicit-copy-save",theme) for theme in ("light","dark")}},
}

def nat_renderer_policy(env):
    if (env.get("platform"),env.get("level"))!=("linux","renderer-e2e"):return None
    return POLICIES.get(env.get("caseId"))

def verify_nat_raw_renderer_log(env,suite,log):
    policy=nat_renderer_policy(env)
    assert policy is not None and suite in policy,"Unsupported NAT renderer Case/suite"
    expected=policy[suite]
    case=env["caseId"]
    prerequisites={(i,c) for i,c,v in expected if i!=case}
    observed=[]
    for line in log.splitlines():
        if not line.startswith("GE_RENDERER_CHECK "):continue
        marker=json.loads(line[len("GE_RENDERER_CHECK "):])
        assert isinstance(marker,dict)
        if marker["id"]==case or (marker["id"],marker["check"]) in prerequisites:
            assert set(marker)=={"id","check","variant"}
            observed.append((marker["id"],marker["check"],marker["variant"]))
    assert len(observed)==len(expected) and set(observed)==expected,"Missing/extra/duplicate/incorrect exact NAT raw renderer markers"
    return True
