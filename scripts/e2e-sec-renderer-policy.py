"""Exact SEC001 renderer-only raw oracle; no filesystem/native claim."""
import json
from types import MappingProxyType
CASE='GE-SEC-001'
POLICY=MappingProxyType({
 'security-privacy':frozenset({(CASE,'malicious-markdown-script-form-ref-and-authority-inert','renderer-body')}),
 'mr-chat':frozenset((CASE,c,'light') for c in ('actual-mr-description-and-title-hostile-text-inert','actual-mr-chat-traversal-and-outside-checkout-refused-no-read')),
 'desktop':frozenset({(CASE,'actual-hostile-repo-alias-text-exact-checkout-open','vertical/light')}|{('GE-REP-007','actual-mywork-review-clone-identity',v) for v in ('automatic','explicit','stale','host','namespace','port')}),
 'repo-forge':frozenset({(CASE,'actual-worktree-preview-link-refusal-no-content-retry-or-write','light')}),
 'review':frozenset(('GE-MR-006','local-association-refuses-missing-ambiguous-stale',v) for v in ('missing','wrong-host','ambiguous','branch-switched')),
 'ai-review-post':frozenset({('GE-AI-004','revised-head-refuses-stale-finding-submit-private-discard-confirmed','dark')}),
 'mr-actions':frozenset({('GE-MR-004','actual-permission-missing-head-and-server-stale-merge-guards','split/light')}),
 'browser-handoff':frozenset(('GE-INT-002','extension-canonical-dedupe-unknown-invalid-and-disabled-host-rejected',v) for v in ('chrome/light','edge/dark')),
 'mywork':frozenset({('GE-MR-009','actual-active-account-switch-holds-new-result-and-logout-hides-old-rows','light')}),
})
PREREQUISITES=frozenset((i,c) for entries in POLICY.values() for i,c,v in entries if i!=CASE)
def sec001_renderer_policy(env):
    return dict(POLICY) if (env.get('caseId'),env.get('level'),env.get('platform'))==(CASE,'renderer-e2e','linux') else None
def verify_sec001_raw_renderer_log(env,suite,log):
    policy=sec001_renderer_policy(env)
    assert policy is not None and suite in policy,'Unsupported SEC001 renderer suite'
    expected=policy[suite]; observed=[]
    for line in log.splitlines():
        if not line.startswith('GE_RENDERER_CHECK '):continue
        m=json.loads(line[len('GE_RENDERER_CHECK '):]); assert isinstance(m,dict)
        if m['id']==CASE or (m['id'],m['check']) in PREREQUISITES:
            assert set(m)=={'id','check','variant'}
            observed.append((m['id'],m['check'],m['variant']))
    assert len(observed)==len(expected) and set(observed)==expected,'Missing/extra/duplicate/incorrect exact SEC001 raw renderer marker'
    return True
