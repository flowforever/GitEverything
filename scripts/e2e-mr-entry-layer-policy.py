"""Fixed Linux renderer MR entry policy; raw artifact provenance is separate."""
import json
from types import MappingProxyType
CASE="GE-MR-001"
MR_ENTRY_RENDERER_POLICY=MappingProxyType({
    CASE: MappingProxyType({
        "mr-entry":frozenset((CASE,check,variant) for check in (
            "actual-mywork-full-identity-same-iid-repointed-clone-tab-dedup",
            "actual-url-canonical-cross-host-open-existing-dedup-and-late-navigation",
            "actual-notification-authority-exact-project-repeat-tab-dedup",
            "actual-browser-handoff-background-foreground-exact-dedup",
        ) for variant in ("light","dark")),
        "repo-forge":frozenset({(CASE,"actual-repo-mr-list-late-page-exact-host-repo-iid-checkout-and-tab-dedup","light")}),
    }),
})
def mr_entry_renderer_policy(env):
    if env.get("level")!="renderer-e2e" or env.get("platform")!="linux":
        return None
    p=MR_ENTRY_RENDERER_POLICY.get(env.get("caseId"))
    return dict(p) if p else None

def verify_mr_entry_raw_renderer_log(env,suite,log_text):
    p=mr_entry_renderer_policy(env)
    assert p is not None and suite in p
    found=[]
    for line in log_text.splitlines():
        if not line.startswith("GE_RENDERER_CHECK "):continue
        row=json.loads(line[len("GE_RENDERER_CHECK "):])
        if row["id"]!=CASE:continue
        assert set(row)=={"id","check","variant"}
        found.append((row["id"],row["check"],row["variant"]))
    assert len(found)==len(p[suite]) and set(found)==p[suite],"Missing/duplicate/wrong raw MR entry marker"
