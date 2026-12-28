"""Minimal read-only historical evidence prerequisites from the previously
independently exercised frozen/renderer/package verifiers. No build, runtime
fixture, producer, new workflow dispatch, artifact extraction or mutation.
Exact authenticated GET and raw bytes only.
"""
import datetime as dt
import json,os,re,subprocess,time,urllib.error,urllib.parse,urllib.request,struct,zlib
from types import SimpleNamespace
REPO = "flowforever/GitEverything"

REPO_ID = 1460836179

BRANCH = "test/e2e-parallel-full-product-coverage"

WORKFLOW = ".github/workflows/e2e-regression.yml"

MAX_SIZE = 1024 * 1024 * 1024

DIGEST = re.compile(r"sha256:([0-9a-f]{64})\Z")

def require(condition, message):
    if not condition:
        raise ValueError(message)

def stamp(value):
    require(isinstance(value, str), "missing job timestamps")
    parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(parsed.tzinfo is not None, "job timestamp lacks timezone")
    return parsed

def metadata_get(endpoint):
    # All endpoint components come from validated numeric ID or exact SHA.
    # Exact reviewed #359 attempt-1 metadata only. Never generalize attempt history.
    require(endpoint == "actions/runs/52215109820/attempts/1" or re.fullmatch(r"(?:actions/(?:runs/\d+(?:/attempts/\d+/jobs|/artifacts)?|artifacts/\d+(?:/zip)?)|git/commits/[0-9a-f]{40})(?:\?per_page=100&page=\d+)?", endpoint), "unexpected API endpoint")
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

api=SimpleNamespace(REPO=REPO,REPO_ID=REPO_ID,WORKFLOW=WORKFLOW,github_get=metadata_get,listed=listed,stamp=stamp,validate_job=validate_job,validate_artifact=validate_artifact,validate_run=validate_run,exact_one=exact_one)

BUILD_JOB="Native Linux shadow build (not baseline admission)"

BUILD_PREFIX="e2e-native-linux-build-shadow"

BUILD_FILES={"manifest.json","test-config.json","gitdesktop","tauri-driver","build.log"}

LOG_LIMIT=32*1024*1024

LOG_RETRY_DELAYS=(2,4,8,16,32,64)

LOG_TRANSIENT_HTTP={404,409,425,429,500,502,503,504}

class NoLogRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,req,fp,code,msg,headers,newurl):
        # In particular do not forward the GitHub bearer token to the signed
        # log storage host. The 302 is inspected manually before a fresh GET.
        return None

class RetryLogRead(Exception):
    pass

def _log_http(opener,request,stage):
    try:
        return opener.open(request,timeout=30)
    except urllib.error.HTTPError as error:
        if stage=="GitHub API" and error.code==302:
            return error
        code=error.code
        error.close()
        message=f"{stage} HTTP {code}"
        if code in LOG_TRANSIENT_HTTP or (stage=="signed log download" and code==403):
            raise RetryLogRead(message) from None
        raise ValueError("cannot independently read artifact upload job log: "+message) from None
    except (urllib.error.URLError,TimeoutError,OSError):
        # Neither error text nor Location is emitted: signed URLs may carry
        # credentials. The stage and retryability are sufficient diagnostics.
        raise RetryLogRead(stage+" transport failure") from None

def read_upload_job_log(endpoint,opener=None,sleep=time.sleep,token=None):
    require(re.fullmatch(r"actions/jobs/[1-9][0-9]*/logs",endpoint) is not None,"unexpected job log endpoint")
    token=os.environ.get("GH_TOKEN") if token is None else token
    require(isinstance(token,str) and bool(token),"missing read-only GitHub log API token")
    opener=opener or urllib.request.build_opener(NoLogRedirect())
    reason=""
    for attempt in range(len(LOG_RETRY_DELAYS)+1):
        try:
            url=f"https://api.github.com/repos/{api.REPO}/{endpoint}"
            auth=urllib.request.Request(url,headers={"Authorization":"Bearer "+token,"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28"})
            with _log_http(opener,auth,"GitHub API") as response:
                require(response.code==302,"unexpected GitHub job log response")
                location=response.headers.get("Location")
                parsed=urllib.parse.urlsplit(location or "")
                require(parsed.scheme=="https" and parsed.hostname and not parsed.username and not parsed.password and not parsed.fragment,"invalid signed job log redirect")
            # Fresh request; no API Authorization, no implicit redirects. The
            # originating authenticated API alone supplies this ephemeral URL.
            with _log_http(opener,urllib.request.Request(location),"signed log download") as response:
                require(response.code==200,"unexpected signed job log response")
                try:
                    data=response.read(LOG_LIMIT+1)
                except (TimeoutError,OSError):
                    raise RetryLogRead("signed log read interrupted") from None
            require(len(data)<=LOG_LIMIT,"job log exceeds size limit")
            if not data:
                raise RetryLogRead("signed job log not available")
            return data
        except RetryLogRead as error:
            reason=str(error)
            if attempt<len(LOG_RETRY_DELAYS):
                sleep(LOG_RETRY_DELAYS[attempt])
    raise ValueError("cannot independently read artifact upload job log after bounded retries: "+reason)

def github_get(endpoint):
    # Job log provenance binds a raw artifact ID and SHA to the exact job,
    # not merely another successful upload with the same run-level name.
    if re.fullmatch(r"actions/jobs/[1-9][0-9]*/logs",endpoint):
        return read_upload_job_log(endpoint)
    return api.github_get(endpoint)

def verify_upload_job(log,name,info):
    text=log.decode("utf-8")
    # Exact action finalization and digest in the real job log. Reject
    # duplicate or conflicting IDs/digests, not just a substring hit.
    ids=re.findall(r"Artifact "+re.escape(name)+r" successfully finalized\. Artifact ID ([0-9]+)(?:\r?\n|$)",text)
    hashes=re.findall(r"SHA256 digest of uploaded artifact is ([0-9a-f]{64})(?:\r?\n|$)",text)
    require(ids==[str(info["artifactId"])] and hashes==[info["sha256"]],"actual job upload artifact ID/digest differs")

def artifact_name(prefix,ctx,scenario=None):
    return f"{prefix}-{ctx['run']}-attempt-{ctx['attempt']}"+(f"-{scenario}" if scenario else "")

old=SimpleNamespace(api=api,BUILD_JOB=BUILD_JOB,BUILD_PREFIX=BUILD_PREFIX,BUILD_FILES=BUILD_FILES,github_get=github_get,verify_upload_job=verify_upload_job,artifact_name=artifact_name)

BASELINE='12e765ef63790bd41900bcd0164e088ae2a8b520'

BASE_TREE='bdaa0a50a89c8b4f76e02c0655bef056438c1043'

PRIOR={'run':52089505285,'attempt':1,'head':'b2a6be1cf1b495a7c156af8b8f8893f53fba989b','source':'d0ae9725ba0f52e87448aaf6f60fdad9a0ff572a'}

TREE='090214a979472d9041f135bff4e88ebe3e944c11'

JOB=161064704460

ARTIFACT=17968088513

ARCHIVE='c40f2b440d369fcffeba85e34cc214976c5f8345c9eaff2916678048671d74b9'

SIZE=31388175

MANIFEST='060de4ed80b72c3a0c4474f5f3d48e0087d02aa04975cb8bffb522aae4a45131'

BINARY='70541d7ff8c40bed9642b51774f4081c245ade5788bb10bb95daddcec2853779'

DRIVER='1a8a17d58e5bfa6652a234ec1e16e0f7f2e7031e6b6285daa589e5c733f743c5'

SCOPE='immutable-frozen-instrumented-functional-test-only'

SHELL_MARKER = "actual NSIS native shell verb and exact open-folder target, removed on uninstall"

PROFILES = ("settingsRetained", "exactRepoAliasPinRetained", "watchRetained",
            "reviewDraftRetainedExactlyOnce", "reviewHistoryRetainedExactlyOnce",
            "sessionTranscriptExact", "repoHeadUnchanged")

CHECKS = {
    ("GE-NAT-004", "actual NSIS installed 0.15.110 and visible WebView2 startup/exit"),
    ("GE-NAT-004", "actual NSIS installed 0.15.111 and visible WebView2 startup/exit"),
    ("GE-NAT-006", "actual copied old installed binary starts after upgrade; synthetic Watch Review Session preferences retained on disk"),
    ("GE-NAT-006", "actual old version records exact synthetic shell checkout; in-place upgrade retains profile"),
    ("GE-NAT-001", SHELL_MARKER),
}

def read_json(z, name):
    def unique(pairs):
        obj = {}
        for k, v in pairs:
            require(k not in obj, "duplicate JSON key: "+name)
            obj[k] = v
        return obj
    return json.loads(z.read(name).decode("utf-8-sig"), object_pairs_hook=unique)

def png(z, name):
    # Raw screenshot integrity, not automatically inferred screen contents.
    data = z.read(name)
    require(len(data) > 1000 and data[:8] == b"\x89PNG\r\n\x1a\n", "invalid PNG: " + name)
    offset, count = 8, 0
    while offset < len(data):
        require(offset + 12 <= len(data), "truncated PNG")
        length = struct.unpack_from(">I", data, offset)[0]
        typ = data[offset+4:offset+8]
        end = offset + 8 + length
        require(end + 4 <= len(data), "truncated PNG chunk")
        checksum = struct.unpack_from(">I", data, end)[0]
        require(zlib.crc32(data[offset+4:end]) == checksum, "PNG CRC mismatch")
        if count == 0:
            require(typ == b"IHDR" and length == 13, "PNG header invalid")
            width, height = struct.unpack_from(">II", data, offset+8)
            require(width > 200 and height > 200, "PNG visible window too small")
        count += 1
        offset = end + 4
        if typ == b"IEND":
            require(length == 0 and offset == len(data), "invalid PNG end")
            return
    raise ValueError("PNG missing IEND")
