"""Exact SEC002 renderer-only raw oracle; no filesystem/native claim."""
import json
from types import MappingProxyType
CASE='GE-SEC-002'
POLICY=MappingProxyType({
 'security-privacy':frozenset((CASE,'diagnostic-failure-private-error-and-explicit-copy-save',v) for v in ('light','dark')) | frozenset({(CASE,'markdown-preview-opted-out-explicit-handoff-only','renderer-body')}) | frozenset((CASE,c,v) for c in ('actual-secret-artifact-detail-ignores-extra-private-fields-and-scheme-refusal','actual-forbidden-artifact-not-clean-no-secret-action','actual-github-secret-metadata-no-location-fetch-or-secret-exposure') for v in ('light','dark')) | frozenset(('GE-NAT-007',c,v) for c in ('diagnostic-range-two-hours-day-custom-exact-invalid-no-read','diagnostic-retention-and-future-ranges-refuse-without-export') for v in ('light','dark')),
 'mr-chat':frozenset({('GE-AI-005','tracked-suggestions-and-explicit-attachment-exclusion-refuse-leak','dark')}),
 'browser-handoff':frozenset(('GE-INT-002',c,v) for c in ('extension-canonical-dedupe-unknown-invalid-and-disabled-host-rejected','real-host-revoke-and-automatic-disable-block-new-tabs') for v in ('chrome/light','edge/dark')),
})
PREREQUISITES=frozenset((i,c) for entries in POLICY.values() for i,c,v in entries if i!=CASE)
def sec002_renderer_policy(env):
    return dict(POLICY) if (env.get('caseId'),env.get('level'),env.get('platform'))==(CASE,'renderer-e2e','linux') else None
def verify_sec002_raw_renderer_log(env,suite,log):
    policy=sec002_renderer_policy(env)
    assert policy is not None and suite in policy,'Unsupported SEC002 renderer suite'
    expected=policy[suite]; observed=[]
    for line in log.splitlines():
        if not line.startswith('GE_RENDERER_CHECK '):continue
        m=json.loads(line[len('GE_RENDERER_CHECK '):]); assert isinstance(m,dict)
        if m['id']==CASE or (m['id'],m['check']) in PREREQUISITES:
            assert set(m)=={'id','check','variant'}
            observed.append((m['id'],m['check'],m['variant']))
    assert len(observed)==len(expected) and set(observed)==expected,'Missing/extra/duplicate/incorrect exact SEC002 raw renderer marker'
    return True
