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
EVIDENCE = re.compile(r"docs/quality/baseline/evidence/(GE-GIT-001/native-(linux|windows|macos)|GE-DIF-009/(renderer-e2e|contract)-linux)-\d+\.json")
MARKDOWN_CHECKS = {"default-markdown-diff-and-slow-tree-anchor", "actual-markdown-four-modes-exact-synthetic-sides-and-reload"}
MARKDOWN_VARIANTS = {"vertical/light", "compact/dark", "horizontal/light"}


def renderer_markdown(env):
    return env["level"] == "renderer-e2e" and env["platform"] == "linux" and env["caseId"] == "GE-DIF-009"


def contract_markdown(env):
    return env["level"] == "contract" and env["platform"] == "linux" and env["caseId"] == "GE-DIF-009"


MARKDOWN_CONTRACT = {
    ("src/test/markdown-comparison.test.tsx", "anchors unchanged blocks and aligns list additions and table rows"),
    ("src/test/markdown-comparison.test.tsx", "defaults to New and switches Old, Diff, and Raw, with keyboard resizing"),
    ("src/test/markdown-comparison.test.tsx", "reads exact renamed paths and never paints failed reads as additions"),
    ("src/test/markdown-comparison.test.tsx", "loads the same relative image using each exact revision and renamed directory"),
    ("src/test/view-preferences.test.tsx", "persists every Markdown mode across viewers and fresh mounts"),
    ("src/test/view-preferences.test.tsx", "uses only available exact versions, without overwriting remembered mode"),
    ("src/test/markdown-comparison.test.tsx", "holds rendered comparison until both exact asynchronous snapshots arrive"),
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
    assert job["run_attempt"] == env["attempt"]
    renderer = renderer_markdown(env)
    contract = contract_markdown(env)
    assert renderer or contract or (env["level"] == "native" and env["caseId"] == "GE-GIT-001")
    assert job["name"] == ("renderer" if renderer else "contract" if contract else "native-" + env["platform"])
    assert job["status"] == "completed" and job["conclusion"] == "success"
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
    renderer = renderer_markdown(env)
    contract = contract_markdown(env)
    assert renderer or contract or (env["level"] == "native" and env["caseId"] == "GE-GIT-001")
    name = "renderer-case-evidence.json" if renderer else "contract-case-evidence.json" if contract else ("native-seeded-case-evidence.json" if env["platform"] == "macos" else "native-case-evidence.json")
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        assert z.namelist().count(name) == 1
        assert z.getinfo(name).file_size < 1024 * 1024
        report = z.read(name)
        if renderer:
            # Independently parse the raw actual CI log, not just the summary.
            for name in ("preferences.log", "browser-suite-result.json"):
                assert z.namelist().count(name) == 1
                assert z.getinfo(name).file_size <= 24 * 1024 * 1024
            suite = json.loads(z.read("browser-suite-result.json"))
            assert suite["sourceSha"] == env["testedSourceSha"] and suite["sourceTree"] == env["testedTree"]
            assert suite["conclusion"] == "passed" and suite["sourceRun"] == str(env["runId"])
            steps = [s for s in suite["steps"] if s["name"] == "preferences"]
            assert len(steps) == 1 and steps[0]["conclusion"] == "passed"
            markers = []
            prefix = "GE_RENDERER_CHECK "
            for line in z.read("preferences.log").decode("utf-8").splitlines():
                if line.startswith(prefix):
                    m = json.loads(line[len(prefix):])
                    if m["id"] == "GE-DIF-009":
                        assert set(m) == {"id", "check", "variant"}
                        markers.append((m["check"], m["variant"]))
            expected = {(c, v) for c in MARKDOWN_CHECKS for v in MARKDOWN_VARIANTS}
            assert len(markers) == len(expected) and set(markers) == expected, "Missing/duplicated/incorrect raw Markdown marker"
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
                for wanted_path, title in MARKDOWN_CONTRACT:
                    if file["name"].replace("\\", "/").endswith("/" + wanted_path):
                        for a in file["assertionResults"]:
                            if a["title"] == title:
                                assert a["status"] == "passed"
                                observed.append((wanted_path, title))
            assert len(observed) == len(MARKDOWN_CONTRACT) and set(observed) == MARKDOWN_CONTRACT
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
