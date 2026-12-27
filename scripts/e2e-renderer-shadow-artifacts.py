"""Read-only GitHub API provenance for the one-PR renderer shadow pilot.

Only called by the independently permissioned aggregate job. No token appears
in command arguments or output. Raw ZIP SHA-256 is verified against GitHub's
artifact API digest before strict extraction. Shadow comparison remains available. The controlled canonical path authenticates
all five fresh shards without consulting a prior serial result.
"""
import datetime as dt
import hashlib
import importlib.util
import io
import json
import os
import pathlib
import re
import subprocess
import sys
import zipfile

REPO = "flowforever/GitEverything"
REPO_ID = 1460836179
BRANCH = "test/e2e-parallel-full-product-coverage"
PR = 351
SHARDS = ("core", "review", "lifecycle", "work", "diff")
WORKFLOW = ".github/workflows/e2e-regression.yml"
MAX_SIZE = 1024 * 1024 * 1024
SHA = re.compile(r"[0-9a-f]{40}\Z")
DIGEST = re.compile(r"sha256:([0-9a-f]{64})\Z")
SPEC = importlib.util.spec_from_file_location("shard_unpack", pathlib.Path(__file__).with_name("e2e-renderer-shard-unpack.py"))
UNPACK = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(UNPACK)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def stamp(value):
    require(isinstance(value, str), "missing job timestamps")
    parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(parsed.tzinfo is not None, "job timestamp lacks timezone")
    return parsed


def github_get(endpoint):
    # All endpoint components come from validated numeric ID or exact SHA.
    # Exact comparison of two immutable commit IDs is a read-only source
    # proof for the separate preview consumer. No compare refs, URL/path
    # encoding or query options; existing action pagination is unchanged.
    require(re.fullmatch(r"(?:(?:actions/(?:runs/\d+(?:/attempts/\d+/jobs|/artifacts)?|artifacts/\d+(?:/zip)?)|git/commits/[0-9a-f]{40})(?:\?per_page=100&page=\d+)?|compare/[0-9a-f]{40}\.\.\.[0-9a-f]{40})", endpoint), "unexpected API endpoint")
    env = {k: v for k, v in os.environ.items() if k not in ("GH_DEBUG", "DEBUG")}
    env.update(GH_HOST="github.com", GH_PROMPT_DISABLED="1")
    result = subprocess.run(
        ["gh", "api", "--method", "GET", f"repos/{REPO}/{endpoint}"],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180, env=env,
    )
    require(result.returncode == 0, "read-only GitHub API GET failed: " + endpoint.split("?")[0])
    return result.stdout


def listed(get, endpoint, key):
    items = []
    total = None
    for page in range(1, 21):
        response = json.loads(get(f"{endpoint}?per_page=100&page={page}"))
        require(isinstance(response.get("total_count"), int) and isinstance(response.get(key), list), "invalid paginated metadata")
        if total is None:
            total = response["total_count"]
        require(response["total_count"] == total, "GitHub metadata changed during pagination; retry pilot")
        items.extend(response[key])
        if len(items) >= total:
            require(len(items) == total, "unexpected extra paginated metadata")
            ids = [x["id"] for x in items]
            require(len(ids) == len(set(ids)), "duplicated GitHub metadata ID")
            return items
        require(response[key], "missing paginated metadata")
    raise ValueError("GitHub metadata pagination exceeded bound")


def exact_scope(event, env):
    require(env.get("GITHUB_ACTIONS") == "true" and env.get("GITHUB_REPOSITORY") == REPO and env.get("GITHUB_EVENT_NAME") == "pull_request", "not controlled pilot repository/event")
    require(env.get("GITHUB_HEAD_REF") == BRANCH, "not controlled pilot branch")
    require(event.get("number") == PR, "not controlled pilot PR")
    pull = event["pull_request"]
    require(pull["head"]["ref"] == BRANCH and pull["head"]["repo"]["id"] == REPO_ID and pull["head"]["repo"]["full_name"] == REPO, "untrusted PR head")
    require(pull["base"]["repo"]["id"] == REPO_ID, "wrong PR base repository")
    require(SHA.fullmatch(pull["head"]["sha"]) is not None and SHA.fullmatch(env["GITHUB_SHA"]) is not None, "invalid source SHA")
    run, attempt = env["GITHUB_RUN_ID"], env["GITHUB_RUN_ATTEMPT"]
    require(re.fullmatch(r"[1-9][0-9]*", run) and re.fullmatch(r"[1-9][0-9]*", attempt), "invalid run/attempt")
    return {"run": int(run), "attempt": int(attempt), "head": pull["head"]["sha"], "source": env["GITHUB_SHA"]}


def validate_run(run, commit, context, tree):
    require(run["id"] == context["run"] and run["run_attempt"] == context["attempt"], "wrong workflow run/attempt")
    require(run["repository"]["id"] == REPO_ID and run["event"] == "pull_request" and run["head_branch"] == BRANCH, "wrong workflow repository/event/branch")
    require(run["path"].split("@")[0] == WORKFLOW and run["head_sha"] == context["head"], "wrong exact workflow/head")
    # During aggregation the workflow is still running; do not demand overall
    # completion. The prerequisite jobs below MUST already be completed.
    require(commit["sha"] == context["source"] and commit["tree"]["sha"] == tree, "wrong tested checkout/tree")
    require(context["head"] == context["source"] or context["head"] in [p["sha"] for p in commit["parents"]], "tested merge checkout is not tied to PR head")


def validate_job(job, name, context, success=True):
    require(job["name"] == name and job["run_id"] == context["run"] and job["run_attempt"] == context["attempt"], "wrong exact job/run/attempt")
    require(job["status"] == "completed", "prerequisite job still running")
    if success:
        require(job["conclusion"] == "success", "failed/missing prerequisite job")
    start, end = stamp(job["started_at"]), stamp(job["completed_at"])
    require(end >= start, "invalid job timestamps")
    if job.get("head_sha") is not None:
        require(job["head_sha"] in (context["head"], context["source"]), "job SHA is not related to source")
    return {"jobId": job["id"], "name": name, "conclusion": job["conclusion"], "start": job["started_at"], "end": job["completed_at"], "durationSeconds": (end-start).total_seconds()}


def validate_artifact(artifact, name, context):
    require(isinstance(artifact["id"], int) and artifact["id"] > 0 and artifact["name"] == name and artifact["expired"] is False, "wrong or expired artifact")
    run = artifact["workflow_run"]
    require(run["id"] == context["run"] and run["head_sha"] == context["head"] and run["repository_id"] == REPO_ID, "artifact from wrong workflow run/repository/head")
    require(isinstance(artifact["size_in_bytes"], int) and 0 < artifact["size_in_bytes"] <= MAX_SIZE, "artifact size outside bound")
    match = DIGEST.fullmatch(artifact["digest"] or "")
    require(match is not None, "missing authoritative artifact digest")
    return {"artifactId": artifact["id"], "name": name, "sha256": match[1], "metadataSize": artifact["size_in_bytes"]}


def exact_one(items, name, label):
    selected = [row for row in items if row.get("name") == name]
    require(len(selected) == 1, "missing or duplicate " + label + ": " + name)
    return selected[0]


def download(root, context, tree, get=github_get, matrix_result="success", serial_result="success", *, canonical=False):
    require(matrix_result == "success", "shadow matrix job failed; no aggregate can pass")
    require(not root.exists() and not root.is_symlink(), "shadow download directory must be fresh")
    run, attempt = context["run"], context["attempt"]
    validate_run(json.loads(get(f"actions/runs/{run}")), json.loads(get(f"git/commits/{context['source']}")), context, tree)
    jobs = listed(get, f"actions/runs/{run}/attempts/{attempt}/jobs", "jobs")
    artifacts = listed(get, f"actions/runs/{run}/artifacts", "artifacts")
    prefix = f"e2e-renderer-shadow-{run}-attempt-{attempt}-"
    names = [prefix + shard for shard in SHARDS]
    require(sorted(j["name"] for j in jobs if j["name"].startswith("Renderer shadow shard (")) == sorted(f"Renderer shadow shard ({s})" for s in SHARDS), "missing/duplicate/unexpected matrix job")
    require(sorted(a["name"] for a in artifacts if a["name"].startswith(prefix)) == sorted(names), "missing/duplicate/unexpected shard artifact")
    if canonical:
        require(serial_result is None, "canonical shards must not rely on serial results")
        require(not any(a["name"] == f"e2e-renderer-{run}-attempt-{attempt}" for a in artifacts), "canonical artifact already exists for this attempt")
        serial = None
    else:
        serial = validate_job(exact_one(jobs, "renderer", "serial job"), "renderer", context, success=False)
        require((serial_result == "success") == (serial["conclusion"] == "success"), "serial job result differs from workflow needs")
    provenance = {"schemaVersion": 1, **context, "tree": tree, "scope": "controlled canonical renderer shards; partial subchecks only" if canonical else "shadow pilot only, not baseline admission", "startedAt": dt.datetime.now(dt.timezone.utc).isoformat(), "shards": {}, "serial": serial}
    root.mkdir(parents=True)
    (root / "input").mkdir()
    # Verify list row AND separate exact artifact metadata endpoint, then raw
    # ZIP bytes against independent digest. Store no token or API raw response.
    def fetch(name):
        listed_meta = validate_artifact(exact_one(artifacts, name, "artifact"), name, context)
        exact_meta = validate_artifact(json.loads(get(f"actions/artifacts/{listed_meta['artifactId']}")), name, context)
        require(exact_meta == listed_meta, "artifact list/detail metadata mismatch")
        data = get(f"actions/artifacts/{exact_meta['artifactId']}/zip")
        require(len(data) == exact_meta["metadataSize"] and hashlib.sha256(data).hexdigest() == exact_meta["sha256"], "raw downloaded artifact digest mismatch")
        return exact_meta, data
    for shard in SHARDS:
        name = f"Renderer shadow shard ({shard})"
        job = validate_job(exact_one(jobs, name, "matrix job"), name, context)
        artifact, data = fetch(prefix + shard)
        UNPACK.unpack(data, artifact["sha256"], root / "input" / shard)
        provenance["shards"][shard] = {**job, **artifact}
    all_artifact_ids = [a["artifactId"] for a in provenance["shards"].values()]
    require(len(all_artifact_ids) == len(set(all_artifact_ids)), "reused artifact ID across shards")
    if serial is not None and serial["conclusion"] == "success":
        info, data = fetch(f"e2e-renderer-{run}-attempt-{attempt}")
        require(info["artifactId"] not in all_artifact_ids, "serial artifact collides with shadow")
        (root / "serial.zip").write_bytes(data)
        provenance["serial"].update(info)
    (root / "artifact-provenance.json").write_text(json.dumps(provenance, indent=2) + "\n")


def compare(root):
    p = json.loads((root / "artifact-provenance.json").read_text())
    merged = json.loads((root / "result/browser-suite-result.json").read_text())
    require(merged["conclusion"] == "passed" and merged["sourceSha"] == p["source"] and merged["sourceTree"] == p["tree"] and merged["sourceRun"] == str(p["run"]) and merged["runAttempt"] == str(p["attempt"]), "shadow merge/source/run mismatch")
    shadow_evidence = json.loads((root / "result/renderer-case-evidence.json").read_text())
    require(shadow_evidence["outcome"] == "subchecks-passed", "shadow markers failed")
    starts = [stamp(s["start"]) for s in p["shards"].values()]
    ends = [stamp(s["end"]) for s in p["shards"].values()]
    wall = (max(ends)-min(starts)).total_seconds()
    runner_time = sum(s["durationSeconds"] for s in p["shards"].values())
    report = {
        "scope": "same-run shadow pilot, not canonical renderer gate or refactor readiness",
        "sourceSha": p["source"], "sourceTree": p["tree"], "runId": p["run"], "attempt": p["attempt"],
        "shadowJobWallSeconds": wall, "shadowSumRunnerSeconds": runner_time,
        "observedPilotWallThroughComparisonSeconds": (dt.datetime.now(dt.timezone.utc)-min(starts)).total_seconds(),
        "aggregateFetchAndMergeObservedSeconds": (dt.datetime.now(dt.timezone.utc)-stamp(p["startedAt"])).total_seconds(),
        "serialJobSeconds": p["serial"]["durationSeconds"], "serialConclusion": p["serial"]["conclusion"],
        "shadowConclusion": "passed", "comparable": False,
    }
    if p["serial"]["conclusion"] == "success":
        raw = (root / "serial.zip").read_bytes()
        require(hashlib.sha256(raw).hexdigest() == p["serial"]["sha256"], "serial archive bytes changed")
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            names=z.namelist()
            require(len(names)==len(set(names)), "duplicate serial archive member")
            for name in ("browser-suite-result.json","renderer-case-evidence.json"):
                require(names.count(name)==1 and z.getinfo(name).file_size < 1024*1024, "missing/oversized serial report")
            serial = json.loads(z.read("browser-suite-result.json"))
            evidence = json.loads(z.read("renderer-case-evidence.json"))
            require(serial["conclusion"] == "passed" and serial["sourceSha"] == p["source"] and serial["sourceTree"] == p["tree"] and serial["sourceRun"] == str(p["run"]) and serial.get("profile")==merged.get("profile"), "serial report not passing same exact run/source/profile")
            require(evidence["outcome"] == "subchecks-passed" and evidence["sourceSha"] == p["source"] and evidence["sourceTree"] == p["tree"] and evidence["githubRunId"] == str(p["run"]), "serial evidence not same passing source")
            shadow_plan=json.loads((root/"result/renderer-shard-plan.json").read_text())
            suite_names=[s["name"] for s in shadow_plan["suites"]]
            for n in suite_names:
                for r in (serial,merged):
                    steps=[s for s in r["steps"] if s["name"]==n]
                    require(len(steps)==1 and steps[0]["conclusion"]=="passed" and steps[0]["exitCode"]==0, "serial/shadow missing or failed exact suite")
                require(names.count(n+".log")==1 and z.getinfo(n+".log").file_size <= 24*1024*1024, "missing serial raw suite log")
                def markers(log):
                    return sorted((m["id"],m["check"],m["variant"]) for line in log.splitlines() if line.startswith("GE_RENDERER_CHECK ") for m in [json.loads(line[18:])])
                require(markers(z.read(n+".log").decode("utf-8"))==markers((root/"result"/(n+".log")).read_text()), "serial/shadow raw marker inventory differs: "+n)
            require(sorted((r["suite"],r["id"],r["check"],r["variant"],r["result"]) for r in evidence["checks"])==sorted((r["suite"],r["id"],r["check"],r["variant"],r["result"]) for r in shadow_evidence["checks"]), "serial/shadow named checks differ")
        report["comparable"] = True
        report["jobWallDifferenceSeconds"] = p["serial"]["durationSeconds"] - wall
        report["note"] = "Actual API job timestamps: shard wall excludes aggregate job wait/checkout; sum shows additional runner cost; observed pilot wall includes mandatory wait for serial. Canonical serial remains mandatory."
    else:
        report["note"] = "Serial job did not pass; no speed comparison."
    (root/"comparison.json").write_text(json.dumps(report,indent=2)+"\n")


if __name__ == "__main__":
    if len(sys.argv)==3 and sys.argv[1]=="--compare":
        compare(pathlib.Path(sys.argv[2]))
    elif len(sys.argv)==2 or (len(sys.argv)==3 and sys.argv[1]=="--canonical"):
        canonical=len(sys.argv)==3
        event=json.loads(pathlib.Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        context=exact_scope(event,os.environ)
        source=subprocess.check_output(["git","rev-parse","HEAD"],text=True).strip()
        tree=subprocess.check_output(["git","rev-parse","HEAD^{tree}"],text=True).strip()
        require(source==context["source"] and SHA.fullmatch(tree), "local checkout not exact workflow source")
        download(pathlib.Path(sys.argv[-1]),context,tree,matrix_result=os.environ["SHADOW_MATRIX_RESULT"],serial_result=None if canonical else os.environ["SHADOW_SERIAL_RESULT"],canonical=canonical)
    else:
        raise SystemExit("Usage: e2e-renderer-shadow-artifacts.py ROOT | --compare ROOT | --canonical ROOT")
