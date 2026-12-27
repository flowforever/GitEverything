"""Fixed named GE-GIT-003 contract policy, never native or admission by itself."""
BRANCH = "src/test/branch-switcher-start-point.test.tsx"
HISTORY = "src/test/history-search.test.tsx"
GIT003_CONTRACT_POLICY = frozenset({
    (BRANCH, "shows detached HEAD as read-only and holds the branch menu until checkout identity is known"),
    (BRANCH, "refuses checkout from alternate actions without calling Git"),
    (BRANCH, "clean branch selection dispatches only exact checkout and ref even offline"),
    (BRANCH, "dirty switch Cancel has no write and Bring refuses overlap without retry or implicit stash"),
    (BRANCH, "dirty Bring success sends exact branch checkout without staging or auto-stash"),
    (BRANCH, "dirty switch explicitly stashes and reapply flag stays bound to exact target"),
    (HISTORY, "History checkout names exact commit, Cancel writes nothing and confirm dispatches only that SHA"),
})
def git003_contract_policy(env):
    return GIT003_CONTRACT_POLICY if (env.get("caseId"),env.get("level"),env.get("platform"))==("GE-GIT-003","contract","linux") else None

def verify_raw_assertions(report):
    """Actual Vitest JSON, no static source-only success or partial result."""
    assert report["success"] is True and report["numFailedTests"]==0 and report["numPendingTests"]==0
    assert type(report["numTotalTests"]) is int and report["numPassedTests"]==report["numTotalTests"]
    for path,title in GIT003_CONTRACT_POLICY:
        suites=[r for r in report["testResults"] if r["name"].replace("\\","/").endswith("/"+path)]
        assert len(suites)==1 and suites[0]["status"]=="passed",path
        checks=[a for a in suites[0]["assertionResults"] if a["title"]==title]
        assert len(checks)==1 and checks[0]["status"]=="passed" and checks[0]["fullName"].endswith(title),title
