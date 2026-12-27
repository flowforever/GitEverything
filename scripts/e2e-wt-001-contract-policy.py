"""Fixed named GE-WT-001 contract policy, never native or admission by itself."""
WT001_CONTRACT_POLICY=frozenset([('src/test/pr-worktree-checkout.test.tsx', 'renders both halves, and the plain half checks out once'), ('src/test/pr-worktree-checkout.test.tsx', "the menu item opens the popover prefilled with the PR's in-repo folder"), ('src/test/pr-worktree-checkout.test.tsx', 'an existing worktree flips the popover to Open and Update'), ('src/test/pr-worktree-checkout.test.tsx', 'a cancelled confirm runs nothing and lands on the caret'), ('src/test/worktrees-dialog-browse.test.tsx', 'from a linked checkout the default sits under the main worktree'), ('src/test/worktrees-dialog-browse.test.tsx', "holds Create while the worktree list hasn't named the main checkout"), ('src/test/worktrees-dialog-browse.test.tsx', 'Create Cancel and refusal retain the form without inventing a linked row; retry dispatches exact branch and path'), ('src/test/worktrees-dialog-browse.test.tsx', 'same branch creation in two independent repositories keeps command owner and linked paths distinct'), ('src/test/recent-worktrees-panel.test.tsx', 'opens same-name branch rows across repositories by their exact linked checkout rather than branch name')])
def wt001_contract_policy(env):
    return WT001_CONTRACT_POLICY if (env.get("caseId"),env.get("level"),env.get("platform"))==("GE-WT-001","contract","linux") else None

def verify_raw_assertions(report):
    """Actual Vitest JSON, no static source-only success or partial result."""
    assert report["success"] is True and report["numFailedTests"]==0 and report["numPendingTests"]==0
    assert type(report["numTotalTests"]) is int and report["numPassedTests"]==report["numTotalTests"]
    for path,title in WT001_CONTRACT_POLICY:
        suites=[r for r in report["testResults"] if r["name"].replace("\\","/").endswith("/"+path)]
        assert len(suites)==1 and suites[0]["status"]=="passed",path
        checks=[a for a in suites[0]["assertionResults"] if a["title"]==title]
        assert len(checks)==1 and checks[0]["status"]=="passed" and checks[0]["fullName"].endswith(title),title
