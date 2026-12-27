"""Independent GE-WT-002/native/linux audit. Never dispatch other cells.

Caller must independently retrieve the exact GitHub run/job/artifact/commit,
actual immutable ZIP and reviewed producer bytes. No partial/failed-run credit.
"""
import hashlib
import io
import json
import re
import struct
import zipfile
from base64 import b64decode

CASE = "GE-WT-002"
SCENARIO = "global-worktrees"
SCOPE = "actual isolated Linux native supplemental partial subchecks; synthetic fixtures, no native pass until execution and independent audit"
REPO_ID = 1460836179
PRODUCER_SHA256 = "d7e4762401b55e897e804541911038b4bd73fd01906cd56e1c2222ae4d8cf4e7"
SHA = re.compile(r"^[a-f0-9]{40}$")
CHECKS = (
    ("GE-APP-001", "real fresh-profile WebView starts"),
    ("GE-REP-001", "native folder picker opens actual checkout and Changes"),
    ("GE-GIT-001", "real GUI Stage changes only index"),
    ("GE-GIT-001", "real GUI Unstage preserves working file and HEAD"),
    ("GE-REP-001", "actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"),
    ("GE-WT-001", "actual global Worktrees opens distinct exact linked checkouts sharing branch name across independent repos"),
    ("GE-WT-002", "actual global All Worktrees lists only linked rows in both HEAD orders and exact repo-specific search/open"),
    ("GE-WT-002", "actual global manager dirty force Remove confirms exact linked path after Cancel; both primary states and branch refs preserved"),
    ("GE-WT-002", "actual global manager clean Remove confirms exact linked path after Cancel; both primary states and branch refs preserved"),
)
BRANCH = "e2e-global-same-branch"


def native_global_worktrees_policy(env):
    return SCENARIO if (env.get("caseId"), env.get("level"), env.get("platform")) == (CASE, "native", "linux") else None


def verify_producer_bytes(data):
    assert hashlib.sha256(data).hexdigest() == PRODUCER_SHA256, "Changed native producer needs fresh policy review"


def truth(d, keys):
    for k in keys:
        assert d[k] is True, k


def verify_report(r, platform, case_id):
    assert (platform, case_id) == ("linux", CASE)
    assert type(r["schemaVersion"]) is int
    assert (r["schemaVersion"], r["platform"], r["layer"], r["scenario"]) == (1, "linux", "native", SCENARIO)
    assert r["scope"] == SCOPE and r["outcome"] == "subchecks-passed"
    assert SHA.fullmatch(r["sourceSha"]) and SHA.fullmatch(r["sourceTree"])
    assert re.fullmatch(r"[1-9]\d*", r["githubRunId"])
    i = r["sourceIdentity"]
    assert i["sourceSha"] == r["sourceSha"] and i["sourceTree"] == r["sourceTree"]
    assert SHA.fullmatch(i["baselineSha"]) and SHA.fullmatch(i["baselineTree"])
    assert i["checkedBase"] == i["baselineSha"] and i["sourceRelation"] == "exact-product-test-only-delta"
    assert i["productEquivalent"] is True and i["nonTestChanges"] == [] and i["releaseVerified"] is False
    assert len(r["checks"]) == len(CHECKS)
    entries = []
    for pair in CHECKS:
        found = [c for c in r["checks"] if (c["id"], c["name"]) == pair]
        assert len(found) == 1 and found[0]["result"] == "passed", pair
        entries.append(found[0]["details"])
    truth(entries[0], ["tauri"])
    assert entries[1]["branch"] == "main"
    truth(entries[1], ["headUnchanged"])
    truth(entries[2], ["exactIndex", "headUnchanged", "workingFileUnchanged", "branchUnchanged"])
    truth(entries[3], ["indexRestored", "workingFileUnchanged", "headUnchanged", "branchUnchanged"])
    c = entries[4]
    assert c["branch"] == "main"
    assert all(SHA.fullmatch(c[k]) for k in ("head","tree","originalHead"))
    assert c["sourceHead"] == c["head"] and c["originalHead"] != c["head"]
    truth(c, ["cancelledNoPath","refusedPathUnchanged","noInvalidTabOrRecent","exactCloneIndex","sameBranchDistinctIdentity","originalCheckoutUnchanged","repeatReusesTab","originalTabRestored"])
    w,l,d,clean=entries[5:9]
    assert w["sameBranch"]==BRANCH
    assert SHA.fullmatch(w["olderHead"]) and SHA.fullmatch(w["newerHead"])
    assert len({w["olderHead"],w["newerHead"],c["head"],c["originalHead"]})==4
    truth(w,["distinctGitDir","distinctRepoIdentity","exactBothTabs","mainStatesUnchanged"])
    truth(l,["linkedOnly","exactTwoRows","sameBranchAcrossBoth","exactSearchAndClear","noPhantomSearchMatch","exactBothOpen","mainStatesUnchanged"])
    assert d["dirty"] is True and clean["dirty"] is False
    for rem in (d,clean): truth(rem,["cancelPreserved","exactPreview","linkedPathRemoved","exactGitDirRemoved","bothMainStatesUnchanged","bothBranchRefsPreserved"])
    n = r["networkIsolation"]
    assert type(n["schemaVersion"]) is int and n["schemaVersion"] == 1 and n["sourceSha"] == r["sourceSha"] and n["githubRunId"] == r["githubRunId"]
    assert n["scenario"] == SCENARIO and n["scope"] == "disposable hosted Linux loopback-only network namespace"
    assert re.fullmatch(r"/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+", n["fixtureRoot"])
    for prefix, parent, private in (("net","parentNetns","privateNetns"),("mnt","parentMountns","privateMountns")):
        assert re.fullmatch(prefix+r":\[\d+\]",n[parent]) and re.fullmatch(prefix+r":\[\d+\]",n[private]) and n[parent] != n[private]
    assert type(n["uid"]) is int and n["uid"] > 0 and type(n["gid"]) is int and n["gid"] > 0
    assert n["supplementaryGroups"] == []
    truth(n,["sysfsRemountedPrivate","capabilitiesDropped","noNewPrivileges","credentialEnvironmentAllowlistOnly","freshGhConfig","freshGlabConfig","loopbackOnly","noNonLoopbackRoutes"])
    assert n["defaultRoute"] is False and n["result"] == "running"
    network_ok(n["networkBefore"])
    home=n["fixtureRoot"]+"/home"
    older=home+"/FixtureGlobalLinkedOriginal"; newer=home+"/FixtureGlobalLinkedClone"
    assert l["newestFirst"]==[newer,older] and l["oldestFirst"]==[older,newer]
    assert d["remainingPaths"]==[older] and clean["remainingPaths"]==[]
    return w


def network_ok(n):
    assert n["interfaces"] == ["lo"] and n["sysfsInterfaces"] == ["lo"]
    assert type(n["nonLoopbackRoutes"]) is int and n["nonLoopbackRoutes"] == 0 and n["defaultRoute"] is False
    assert sorted(n["loopbackAddresses"]) == sorted(["127.0.0.1","::1"])
    assert len(n["allRoutes"])==len(set(n["allRoutes"]))
    assert set(n["allRoutes"]) <= {"127.0.0.0/8","127.0.0.1/32","127.255.255.255/32","::1/128"}
    assert {"127.0.0.1/32","::1/128"} <= set(n["allRoutes"])


def git_object(kind, raw):
    return hashlib.sha1((kind+" "+str(len(raw))).encode()+b"\0"+raw).hexdigest()


def verify_archive(env, archive):
    assert native_global_worktrees_policy(env)
    assert hashlib.sha256(archive).hexdigest() == env["artifactSha256"]
    with zipfile.ZipFile(io.BytesIO(archive)) as z:
        def raw(name, cap=1024*1024):
            assert z.namelist().count(name)==1, name
            assert 0 < z.getinfo(name).file_size <= cap, name
            return z.read(name)
        report_raw=raw("native-case-evidence.json")
        assert hashlib.sha256(report_raw).hexdigest()==env["reportSha256"]
        assert report_raw == env["reportText"].encode("utf-8")
        r=json.loads(report_raw)
        assert r["sourceSha"]==env["testedSourceSha"] and r["sourceTree"]==env["testedTree"] and r["githubRunId"]==str(env["runId"])
        assert r["sourceIdentity"]["baselineSha"]==env["baselineSha"] and r["sourceIdentity"]["baselineTree"]==env["baselineTree"]
        clone=verify_report(r,env["platform"],env["caseId"])
        final=json.loads(raw("network-isolation.json"))
        n=r["networkIsolation"]
        assert final["result"]=="passed" and type(final["childExitCode"]) is int and final["childExitCode"]==0
        assert set(final)==set(n)|{"childExitCode","networkAfter"}
        assert all(final[k]==n[k] for k in n if k!="result")
        network_ok(final["networkAfter"])
        assert final["networkAfter"]==n["networkBefore"]
        home=n["fixtureRoot"]+"/home"
        older=home+"/FixtureGlobalLinkedOriginal"; newer=home+"/FixtureGlobalLinkedClone"
        a={"repo":home+"/FixtureCheckout","linked":older,"head":clone["olderHead"],"time":1577880000,"activityMs":1672574400000}
        b={"repo":home+"/FixtureCloneParent/FixtureCloneSource","linked":newer,"head":clone["newerHead"],"time":1609502400,"activityMs":1641038400000}
        order=json.loads(raw("native-global-worktrees-orders.json"))
        assert set(order)=={"fixture","initial","sorted"} and order["fixture"]==[a,b]
        for key,rows,sort,dates in (("initial",[b,a],"newest",["2022-01-01T12:00:00.000Z","2023-01-01T12:00:00.000Z"]),("sorted",[a,b],"oldest",["2023-01-01T12:00:00.000Z","2022-01-01T12:00:00.000Z"])):
            o=order[key]
            assert o["paths"]==[x["linked"] for x in rows] and o["heads"]==[[BRANCH,x["head"]] for x in rows]
            assert o["dates"]==dates and o["sort"]==sort and o["value"]==""
            assert o["visiblePages"]==1 and o["visibleFields"]==1 and o["emptyMessage"] is False
            assert "Showing 2 of 2 linked worktrees" in o["text"]
            assert len(o["labels"])==2
            for row,label in zip(rows,o["labels"]):
                for token in (row["repo"].split("/")[-1],BRANCH,row["linked"],"Linked","Clean",row["head"][:7],"Open worktree","Remove"):
                    assert token in label, token
        for kind,item in (("dirty",b),("clean",a)):
            v=json.loads(raw(f"native-global-remove-{kind}-preview.json"))
            assert v["path"]==item["linked"] and v["head"]==item["head"]
            assert v["gitDir"]==item["repo"]+"/.git/worktrees/"+item["linked"].split("/")[-1]
            assert v["first"]==v["second"]
            q=v["first"]; assert q["title"]=="Delete this worktree?" and q["target"]==v["path"] and q["count"]==1 and q["confirmEnabled"] is True
            assert BRANCH in q["text"] and "Cancel" in q["text"]
            assert "Checking for uncommitted changes" not in q["text"]
            if kind=="dirty":
                assert q["files"]==["global-fixture-dirty.txt\nUntracked\n"] and "Force remove" in q["text"] and "Force-removing permanently discards these uncommitted changes. (1)" in q["text"]
            else:
                assert q["files"]==[] and "Remove worktree" in q["text"] and "Force remove" not in q["text"]
            for phase in ("cancel-preview","confirm-preview","complete"):
                png(raw(f"native-global-remove-{kind}-{phase}.png",8*1024*1024))
        for direction in ("newest","oldest"): png(raw(f"native-global-worktrees-{direction}.png",8*1024*1024))
        for item in (a,b):
            name=item["linked"].split("/")[-1]
            for action in ("search","open"): png(raw(f"native-global-worktree-{action}-{name}.png",8*1024*1024))


def png(data):
    assert len(data)>1000 and data[:8]==b"\x89PNG\r\n\x1a\n"
    assert data[12:16]==b"IHDR"
    w,h=struct.unpack(">II",data[16:24])
    assert 640<=w<=10000 and 480<=h<=10000


def verify_api(env,run,job,artifact,commit):
    """Do not loosen existing overall-success/landed exact baseline audit."""
    assert native_global_worktrees_policy(env)
    assert all(type(env[k]) is int and env[k]>0 for k in ("runId","attempt","jobId","artifactId"))
    assert run["id"]==env["runId"] and run["repository"]["id"]==REPO_ID
    assert run["head_sha"]==env["headSha"] and run["path"].split("@")[0]==".github/workflows/e2e-regression.yml"
    assert run["status"]=="completed" and run["conclusion"]=="success"
    assert run["run_attempt"]>=env["attempt"] and run["event"] in ("pull_request","push","schedule","workflow_dispatch")
    assert job["id"]==env["jobId"] and job["run_id"]==env["runId"] and job["run_attempt"]==env["attempt"]
    assert job["name"]=="native-linux-expanded (global-worktrees)" and job["status"]=="completed" and job["conclusion"]=="success"
    assert job["started_at"] and job["completed_at"]
    assert artifact["id"]==env["artifactId"] and artifact["expired"] is False
    assert artifact["name"]==f"e2e-native-linux-expanded-global-worktrees-{env['runId']}-attempt-{env['attempt']}"
    assert artifact["digest"]=="sha256:"+env["artifactSha256"] and 0<artifact["size_in_bytes"]<=32*1024*1024
    wr=artifact["workflow_run"]
    assert wr["id"]==env["runId"] and wr["head_sha"]==env["headSha"] and wr["repository_id"]==REPO_ID
    assert commit["sha"]==env["testedSourceSha"] and commit["tree"]["sha"]==env["testedTree"]
    if run["event"]=="pull_request": assert env["headSha"]==commit["sha"] or env["headSha"] in [p["sha"] for p in commit["parents"]]
    else: assert commit["sha"]==env["headSha"]
