"""Independent GE-WT-001/native/linux audit. Never dispatch other cells.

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

CASE = "GE-WT-001"
SCENARIO = "cross-repo-create"
SCOPE = "actual isolated Linux native supplemental partial subchecks; synthetic fixtures, no native pass until execution and independent audit"
REPO_ID = 1460836179
PRODUCER_SHA256 = "b36e73b5d77bff381a20c0d2a473ffff5a384932dc04a5533e92781930adb6dd"
SHA = re.compile(r"^[a-f0-9]{40}$")
CHECKS = (
    ("GE-APP-001", "real fresh-profile WebView starts"),
    ("GE-REP-001", "native folder picker opens actual checkout and Changes"),
    ("GE-GIT-001", "real GUI Stage changes only index"),
    ("GE-GIT-001", "real GUI Unstage preserves working file and HEAD"),
    ("GE-REP-001", "actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"),
    ("GE-WT-001", "actual GUI Create same-name branch in two independent repositories; exact HEAD/index, global list and both opened checkout identities"),
)
BRANCH = "e2e-cross-repo-same-name"


def native_cross_repo_create_policy(env):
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
    w = entries[5]
    assert w["sameBranch"] == BRANCH
    truth(w, ["separateGitDirs","distinctRepoHeads","exactBothCreated","exactBothTabs","globalLinkedOnly","mainStatesUnchanged"])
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
    return c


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
    assert native_cross_repo_create_policy(env)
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
        global_proof=json.loads(raw("native-cross-repo-created-global.json"))
        assert set(global_proof)=={"proofs","global"}
        home=n["fixtureRoot"]+"/home"
        expected=(
            ("FixtureCheckout",home+"/FixtureCheckout",home+"/FixtureCrossRepoOriginal","e2e-file.txt",b"base\n",clone["originalHead"]),
            ("FixtureCloneSource",home+"/FixtureCloneParent/FixtureCloneSource",home+"/FixtureCrossRepoClone","native-clone-proof.txt",b"Synthetic independent clone proof\n",clone["head"]),
        )
        assert len(global_proof["proofs"])==2 and len(global_proof["global"])==2
        for name,repo,linked,file,content,head in expected:
            d=json.loads(raw(f"native-cross-repo-create-{name}.json"))
            assert set(d)=={"checked","proof"}
            assert d["checked"]["button"] is True
            assert d["checked"]=={"title":"New worktree","base":"main","folder":linked,"branch":BRANCH,"full":linked,"button":True}
            blob=git_object("blob",content)
            tree=git_object("tree",b"100644 "+file.encode()+b"\0"+bytes.fromhex(blob))
            assert d["proof"]["head"]==head and d["proof"]["tree"]==tree
            assert d["proof"]["gitDir"]==repo+"/.git/worktrees/"+linked.split("/")[-1]
            assert d["proof"]["indexEntries"]==f"100644 {blob} 0\t{file}"
            assert b64decode(d["proof"]["bytes"],validate=True)==content
            assert set(d["proof"])=={"gitDir","head","tree","indexEntries","bytes"}
            if name=="FixtureCloneSource": assert tree==clone["tree"]
            proof=[p for p in global_proof["proofs"] if p["path"]==linked]
            assert proof==[{"repo":repo,"path":linked,**d["proof"]}]
            rows=[row for row in global_proof["global"] if row["path"]==linked]
            assert len(rows)==1 and set(rows[0])=={"titles","path","text"}
            row=rows[0]
            assert all(x in row["titles"] for x in (name,BRANCH,head))
            assert all(x in row["text"] for x in (name,BRANCH,linked,head[:7],"Linked","Clean","Open worktree"))
            for image in (f"native-cross-repo-create-{name}-confirm.png",f"native-cross-repo-create-{name}-linked.png",f"native-cross-repo-created-{name}-open.png"):
                png(raw(image,8*1024*1024))
        png(raw("native-cross-repo-created-global.png",8*1024*1024))


def png(data):
    assert len(data)>1000 and data[:8]==b"\x89PNG\r\n\x1a\n"
    assert data[12:16]==b"IHDR"
    w,h=struct.unpack(">II",data[16:24])
    assert 640<=w<=10000 and 480<=h<=10000


def verify_api(env,run,job,artifact,commit):
    """Do not loosen existing overall-success/landed exact baseline audit."""
    assert native_cross_repo_create_policy(env)
    assert all(type(env[k]) is int and env[k]>0 for k in ("runId","attempt","jobId","artifactId"))
    assert run["id"]==env["runId"] and run["repository"]["id"]==REPO_ID
    assert run["head_sha"]==env["headSha"] and run["path"].split("@")[0]==".github/workflows/e2e-regression.yml"
    assert run["status"]=="completed" and run["conclusion"]=="success"
    assert run["run_attempt"]>=env["attempt"] and run["event"] in ("pull_request","push","schedule","workflow_dispatch")
    assert job["id"]==env["jobId"] and job["run_id"]==env["runId"] and job["run_attempt"]==env["attempt"]
    assert job["name"]=="native-linux-expanded (cross-repo-create)" and job["status"]=="completed" and job["conclusion"]=="success"
    assert job["started_at"] and job["completed_at"]
    assert artifact["id"]==env["artifactId"] and artifact["expired"] is False
    assert artifact["name"]==f"e2e-native-linux-expanded-cross-repo-create-{env['runId']}-attempt-{env['attempt']}"
    assert artifact["digest"]=="sha256:"+env["artifactSha256"] and 0<artifact["size_in_bytes"]<=32*1024*1024
    wr=artifact["workflow_run"]
    assert wr["id"]==env["runId"] and wr["head_sha"]==env["headSha"] and wr["repository_id"]==REPO_ID
    assert commit["sha"]==env["testedSourceSha"] and commit["tree"]["sha"]==env["testedTree"]
    if run["event"]=="pull_request": assert env["headSha"]==commit["sha"] or env["headSha"] in [p["sha"] for p in commit["parents"]]
    else: assert commit["sha"]==env["headSha"]
