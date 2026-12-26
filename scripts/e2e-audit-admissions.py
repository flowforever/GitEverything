"""Audit NEW/changed admitted evidence against actual GitHub Actions API and
archive bytes before allowing a proof PR to merge. Existing merged evidence is
durable; do not require an already expired artifact to be re-downloaded forever.
Uses only the repository's read-only Actions token on hosted CI."""
import hashlib
import io
import json
import os
import pathlib
import re
import subprocess
import zipfile

REPO = "flowforever/GitEverything"
REPO_ID = 1460836179
CAT = "test/e2e/catalog/cases.json"
EVIDENCE = re.compile(r"docs/quality/baseline/evidence/(GE-GIT-001/native-(linux|windows|macos)|(GE-DIF-009|GE-GIT-001|GE-REP-003|GE-REP-004|GE-REP-005|GE-REP-007)/(renderer-e2e|contract)-linux)-\d+\.json")
MARKDOWN_CHECKS = {"default-markdown-diff-and-slow-tree-anchor", "actual-markdown-four-modes-exact-synthetic-sides-and-reload"}
MARKDOWN_VARIANTS = {"vertical/light", "compact/dark", "horizontal/light"}


GIT_CHECKS = {"real-renderer-stage-unstage-commit-exact-wire-unrelated-file"}
GIT_VARIANTS = {"1440/light", "1024/dark"}
REPO_GRID_PAIRS = ({("remember-grid-list-on-reload", "vertical/light")} |
    {("responsive-grid-no-current-badge", v) for v in (
        "vertical/light/1440", "vertical/dark/1440", "compact/light/1440",
        "compact/dark/1440", "horizontal/light/1440", "compact/light/640",
        "compact/light/410", "compact/light-white/1440", "compact/rose-dark/1440")} |
    {("search-geometry-stable-on-type-clear", v) for v in ("compact","vertical","horizontal")})

REPO_PINS_PAIRS = {('actual-pin-unpin-settings-reload-grid-list', 'vertical/light'), ('pinned-fold-grid-list-reload-all', 'vertical/light')}

REPO_NAVIGATION_PAIRS = {('spatial-focus-hover-menu', 'vertical/light'), ('real-repo-grid-checkout-navigation', 'context-menu-main'), ('real-repo-grid-checkout-navigation', 'enter-linked'), ('real-repo-grid-checkout-navigation', 'shift-enter-main')}

REPO_IDENTITY_PAIRS = {('actual-mywork-review-clone-identity', 'port'), ('actual-mywork-review-clone-identity', 'stale'), ('actual-mywork-review-clone-identity', 'namespace'), ('actual-mywork-review-clone-identity', 'automatic'), ('actual-mywork-review-clone-identity', 'host'), ('actual-mywork-review-clone-identity', 'explicit')}

def renderer_policy(env):
    if env["level"] != "renderer-e2e" or env["platform"] != "linux":
        return None
    if env["caseId"] == "GE-DIF-009":
        return ("preferences", {(c,v) for c in MARKDOWN_CHECKS for v in MARKDOWN_VARIANTS})
    if env["caseId"] == "GE-GIT-001":
        return ("repo", {(c,v) for c in GIT_CHECKS for v in GIT_VARIANTS})
    if env["caseId"] == "GE-REP-003":
        return ("desktop", REPO_GRID_PAIRS)
    if env["caseId"] == "GE-REP-004":
        return ("desktop", REPO_PINS_PAIRS)
    if env["caseId"] == "GE-REP-005":
        return ("desktop", REPO_NAVIGATION_PAIRS)
    if env["caseId"] == "GE-REP-007":
        return ("desktop", REPO_IDENTITY_PAIRS)
    return None

def contract_policy(env):
    if env["level"] != "contract" or env["platform"] != "linux":
        return None
    if env["caseId"] == "GE-DIF-009":
        return MARKDOWN_CONTRACT
    if env["caseId"] == "GE-GIT-001":
        return GIT_CONTRACT
    if env["caseId"] == "GE-REP-003":
        return REPO_GRID_CONTRACT
    if env["caseId"] == "GE-REP-004":
        return REPO_PINS_CONTRACT
    if env["caseId"] == "GE-REP-005":
        return REPO_NAVIGATION_CONTRACT
    if env["caseId"] == "GE-REP-007":
        return REPO_IDENTITY_CONTRACT
    return None


MARKDOWN_CONTRACT = {
    ("src/test/markdown-comparison.test.tsx", "anchors unchanged blocks and aligns list additions and table rows"),
    ("src/test/markdown-comparison.test.tsx", "defaults to New and switches Old, Diff, and Raw, with keyboard resizing"),
    ("src/test/markdown-comparison.test.tsx", "reads exact renamed paths and never paints failed reads as additions"),
    ("src/test/markdown-comparison.test.tsx", "loads the same relative image using each exact revision and renamed directory"),
    ("src/test/view-preferences.test.tsx", "persists every Markdown mode across viewers and fresh mounts"),
    ("src/test/view-preferences.test.tsx", "uses only available exact versions, without overwriting remembered mode"),
    ("src/test/markdown-comparison.test.tsx", "holds rendered comparison until both exact asynchronous snapshots arrive"),
}



GIT_CONTRACT = {
    ("src/test/commit-form-disclosure.test.tsx", "starts compact and never commits just by expanding"),
    ("src/test/commit-form-disclosure.test.tsx", "keeps the draft when collapsed and starts closed in a different worktree"),
    ("src/test/changes-context-menu.test.tsx", "F2: a staged row unstages and offers no Discard"),
    ("src/test/changes-context-menu.test.tsx", "B2: Stage counts the reachable rows and disables at none"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "Stage sends exact checkout and paths offline, invalidating only mutable local reads"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "Unstage sends exact checkout and paths offline, invalidating only mutable local reads"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "Stage and Unstage refetch exact index state while a second changed file remains unstaged"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "an in-flight Stage settles against its original checkout after a view switch"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "Commit awaits fresh working-tree status, returns exact SHA and defers local history refresh"),
    ("src/test/e2e-git-mutation-contract.test.tsx", "a refused Commit never claims success or invalidates another checkout"),
}

REPO_GRID_CONTRACT = {
    ("src/test/repository-folder-grid.test.ts", "defaults to grid and stores the explicit layout and group folds"),
    ("src/test/repo-list-worktrees.test.tsx", "defaults to grid, retains List choice and folder collapse, and shares the linked Worktree menu"),
    ("src/test/repo-list-worktrees.test.tsx", "temporarily opens matching collapsed folders for search, then restores folds; the persisted choice survives remount"),
    ("src/test/repo-list-worktrees.test.tsx", "keeps the repository search instructions accessible without adding visible toolbar text"),
}

REPO_PINS_CONTRACT = {
    ("src/test/repo-list-worktrees.test.tsx", 'keeps Pinned above recent activity and preserves both sections after pinning'),
    ("src/test/repo-list-worktrees.test.tsx", 'pins once at the top in Grid, persists shared fold, retains edit status, filters and unpins'),
    ("src/test/repo-list-worktrees.test.tsx", 'pins once at the top in List, persists shared fold, retains edit status, filters and unpins'),
}

REPO_NAVIGATION_CONTRACT = {
    ("src/test/repository-folder-grid.test.ts", 'navigates by actual rendered column and crosses uneven folder rows'),
    ("src/test/repo-list-worktrees.test.tsx", 'opens the exact keyboard-selected worktree in its own app tab'),
    ("src/test/repo-list-worktrees.test.tsx", 'preserves filter navigation and the Shift-open main-workspace escape'),
    ("src/test/repo-list-reopen-rows.test.tsx", "offers Open in main workspace first on a hinted row's menu, acting on the right-clicked row"),
    ("src/test/repo-list-reopen-rows.test.tsx", 'keeps repository search guidance out of layout while preserving keyboard entry'),
    ("src/test/repo-list-reopen-rows.test.tsx", 'arrows and Enter traverse a hinted list'),
}

REPO_IDENTITY_CONTRACT = {
    ("src/test/review-checkouts.test.ts", 'keeps nested namespaces and ports separate and ignores stale defaults'),
    ("src/test/repository-folder-grid.test.ts", 'groups by full parent path, Windows slash/case, and preserves separate clones'),
    ("src/test/repository-document-tabs.test.tsx", 'keeps case-distinct POSIX checkouts and their selections separate'),
    ("src/test/review-mr-link-tabs.test.tsx", 'opens a different project by its verified clone, not by the MR number alone'),
    ("src/test/review-mr-link-tabs.test.tsx", 'uses the selected default Review clone across projects'),
    ("src/test/review-mr-link-tabs.test.tsx", 'passes only the canonical MR URL when resolving links from another configured host'),
    ("src/test/mywork-existing-checkout.test.tsx", 'requires the full web authority before connecting a manually picked checkout'),
    ("src/test/mywork-existing-checkout.test.tsx", 'opens the matching clone with a automatic code-review preference'),
    ("src/test/mywork-existing-checkout.test.tsx", 'opens the matching clone with a explicit code-review preference'),
    ("src/test/mywork-existing-checkout.test.tsx", 'opens the matching clone with a stale code-review preference'),
}

def records(catalog):
    return {(c["id"], r["level"], r["platform"]): r
            for c in catalog["cases"] for r in c["verified_results"]
            if r["conclusion"] == "passed"}


def selected_records(old, new, changed):
    prior = records(old)
    return [(k, r) for k, r in records(new).items()
            if prior.get(k) != r or r["evidence_file"] in changed]


def validate_api(env, run, job, artifact, commit):
    assert run["id"] == env["runId"]
    assert run["repository"]["id"] == REPO_ID
    assert run["head_sha"] == env["headSha"]
    assert run["path"].split("@")[0] == ".github/workflows/e2e-regression.yml"
    assert run["status"] == "completed" and run["conclusion"] == "success"
    assert run["run_attempt"] >= env["attempt"]
    assert run["event"] in ("pull_request", "push", "schedule", "workflow_dispatch")
    assert job["id"] == env["jobId"] and job["run_id"] == env["runId"]
    renderer = renderer_policy(env)
    contract = contract_policy(env)
    assert renderer or contract or (env["level"] == "native" and env["caseId"] == "GE-GIT-001")
    assert job["name"] == ("renderer" if renderer else "contract" if contract else "native-" + env["platform"])
    assert job["status"] == "completed" and job["conclusion"] == "success"
    assert job["run_attempt"] == env["attempt"]
    assert job.get("started_at") and job.get("completed_at")
    assert artifact["id"] == env["artifactId"] and not artifact["expired"]
    artifact_base = ("e2e-renderer-" if renderer else "e2e-contract-" if contract else "e2e-native-" + env["platform"] + "-") + str(env["runId"])
    # Preserve the exact legacy #348 archives (created before attempt-specific
    # names), not a blanket exception for later retry artifacts.
    expected_name = artifact_base if env["runId"] == 51994833981 else artifact_base + "-attempt-" + str(env["attempt"])
    assert artifact["name"] == expected_name
    assert artifact["digest"] == "sha256:" + env["artifactSha256"]
    assert artifact["workflow_run"]["id"] == env["runId"]
    assert artifact["workflow_run"]["head_sha"] == env["headSha"]
    assert artifact["workflow_run"]["repository_id"] == REPO_ID
    assert 0 < artifact["size_in_bytes"] <= 32 * 1024 * 1024
    assert commit["sha"] == env["testedSourceSha"]
    assert commit["tree"]["sha"] == env["testedTree"]
    if run["event"] == "pull_request":
        assert env["headSha"] == commit["sha"] or env["headSha"] in [p["sha"] for p in commit["parents"]]
    else:
        assert commit["sha"] == env["headSha"]


def validate_archive(env, archive):
    assert hashlib.sha256(archive).hexdigest() == env["artifactSha256"], "Actual artifact ZIP hash differs"
    renderer = renderer_policy(env)
    contract = contract_policy(env)
    assert renderer or contract or (env["level"] == "native" and env["caseId"] == "GE-GIT-001")
    name = "renderer-case-evidence.json" if renderer else "contract-case-evidence.json" if contract else ("native-seeded-case-evidence.json" if env["platform"] == "macos" else "native-case-evidence.json")
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        assert z.namelist().count(name) == 1
        assert z.getinfo(name).file_size < 1024 * 1024
        report = z.read(name)
        if renderer:
            # Independently parse the raw actual CI log, not just the summary.
            suite_name, expected = renderer
            log_name = suite_name + ".log"
            for name in (log_name, "browser-suite-result.json"):
                assert z.namelist().count(name) == 1
                assert z.getinfo(name).file_size <= 24 * 1024 * 1024
            suite = json.loads(z.read("browser-suite-result.json"))
            assert suite["sourceSha"] == env["testedSourceSha"] and suite["sourceTree"] == env["testedTree"]
            assert suite["conclusion"] == "passed" and suite["sourceRun"] == str(env["runId"])
            steps = [s for s in suite["steps"] if s["name"] == suite_name]
            assert len(steps) == 1 and steps[0]["conclusion"] == "passed"
            markers = []
            prefix = "GE_RENDERER_CHECK "
            for line in z.read(log_name).decode("utf-8").splitlines():
                if line.startswith(prefix):
                    m = json.loads(line[len(prefix):])
                    if m["id"] == env["caseId"]:
                        assert set(m) == {"id", "check", "variant"}
                        markers.append((m["check"], m["variant"]))
            assert len(markers) == len(expected) and set(markers) == expected, "Missing/duplicated/incorrect raw Case marker"
        if contract:
            assert z.namelist().count("vitest-report.json") == 1
            assert z.getinfo("vitest-report.json").file_size <= 32 * 1024 * 1024
            raw = z.read("vitest-report.json")
            summary = json.loads(report)
            assert hashlib.sha256(raw).hexdigest() == summary["reportSha256"]
            actual = json.loads(raw)
            assert actual["numTotalTests"] > 0
            assert actual["numPassedTests"] == actual["numTotalTests"]
            assert actual["numFailedTests"] == 0 and actual["numPendingTests"] == 0
            observed = []
            for file in actual["testResults"]:
                for wanted_path, title in contract:
                    if file["name"].replace("\\", "/").endswith("/" + wanted_path):
                        for a in file["assertionResults"]:
                            if a["title"] == title:
                                assert a["status"] == "passed"
                                observed.append((wanted_path, title))
            assert len(observed) == len(contract) and set(observed) == contract
    assert hashlib.sha256(report).hexdigest() == env["reportSha256"]
    assert report == env["reportText"].encode("utf-8"), "Actual raw report differs"


def gh(path):
    # Fixed canonical repo only. Read-only GET, no user secret other than CI's
    # normal GITHUB_TOKEN set by the workflow. Do not print any credentials.
    return subprocess.run(["gh", "api", "--method", "GET", f"repos/{REPO}/{path}"],
                          check=True, stdout=subprocess.PIPE, timeout=180).stdout


def main():
    assert os.environ["GITHUB_ACTIONS"] == "true" and os.environ["GITHUB_REPOSITORY"] == REPO
    base = os.environ["GE_E2E_PR_BASE"]
    assert re.fullmatch("[a-f0-9]{40}", base)
    old = json.loads(subprocess.check_output(["git", "show", f"{base}:{CAT}"]))
    new = json.loads(pathlib.Path(CAT).read_text())
    changed = set(subprocess.check_output(["git", "diff", "--name-only", "-z", base, "HEAD"]).decode().split("\0"))
    for key, r in selected_records(old, new, changed):
        assert EVIDENCE.fullmatch(r["evidence_file"])
        env = json.loads(pathlib.Path(r["evidence_file"]).read_text())
        print(f"Verify actual artifact for {key}")
        run = json.loads(gh(f"actions/runs/{env['runId']}"))
        # Query the exact attempt because previously successful artifacts may
        # survive retries of other jobs in the same workflow.
        attempt = json.loads(gh(f"actions/runs/{env['runId']}/attempts/{env['attempt']}/jobs?per_page=100"))
        matches = [j for j in attempt["jobs"] if j["id"] == env["jobId"]]
        assert len(matches) == 1
        artifact = json.loads(gh(f"actions/artifacts/{env['artifactId']}"))
        commit = json.loads(gh(f"git/commits/{env['testedSourceSha']}"))
        validate_api(env, run, matches[0], artifact, commit)
        validate_archive(env, gh(f"actions/artifacts/{env['artifactId']}/zip"))
    print("Live GitHub artifact provenance verified for", len(selected_records(old, new, changed)), "new/changed admissions")


if __name__ == "__main__":
    main()
