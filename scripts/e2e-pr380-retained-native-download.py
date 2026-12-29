"""Retained #380 MR-close artifact download. Read-only API, exact private bytes; no app/build."""
import hashlib,importlib.util,json,os,pathlib,re,stat,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
def need(ok,msg):
    if not ok:raise ValueError(msg)
def module(name,path):
    need(path.resolve(strict=True)==path,"unsafe exact helper path")
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def scope(e,download=True):
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("RUNNER_OS")=="Linux" and e.get("RUNNER_ARCH")=="X64" and e.get("GITHUB_JOB")=="native-linux" and e.get("GITHUB_EVENT_NAME")=="pull_request" and e.get("GITHUB_REF")=="refs/pull/380/merge" and e.get("GITHUB_HEAD_REF")=="fix/mr-close-reopen-selection-retention" and e.get("GITHUB_BASE_REF")=="master" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong exact retained downloader workflow")
    need(e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/pull/380/merge" and e.get("GE_NORMAL_RETAINED")=="true","wrong exact repository/gate")
    need((bool(e.get("GH_TOKEN"))==download) and not any(e.get(k) for k in ("GITHUB_TOKEN","GITHUB_AUTH_TOKEN","GH_ENTERPRISE_TOKEN","GLAB_TOKEN","GITLAB_TOKEN","OPENAI_API_KEY","ANTHROPIC_API_KEY","CODEX_API_KEY","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")),"wrong isolated API credential scope")
    need(ROOT==pathlib.Path(e["GITHUB_WORKSPACE"]).resolve(strict=True),"wrong actual current checkout")
def current(src,e):
    need(src["source"]==e.get("GE_RETAINED_CURRENT_SOURCE")==e.get("GITHUB_SHA") and src["tree"]==e.get("GE_RETAINED_CURRENT_TREE") and src["head"]==e.get("GE_RETAINED_CURRENT_HEAD") and e.get("GE_RETAINED_CURRENT_BASE")=="e8bbc5c983421d96f52da8076fc903ea77e4402c","wrong exact native job source vs retained gate")
def held_temp(e):
    temp=pathlib.Path(e["RUNNER_TEMP"])
    need(temp.is_absolute() and temp.resolve(strict=True)==temp,"wrong canonical runner temp")
    s=temp.lstat()
    need(stat.S_ISDIR(s.st_mode) and s.st_uid==os.getuid(),"wrong runner temp owner")
    return temp
def exclusive(temp,name,raw):
    need(name in ("ge-current-native-normal-retained.zip","ge-current-native-normal-retained-upload.json"),"wrong exact download filename")
    fd=os.open(temp,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        s=os.fstat(fd);now=temp.lstat();need((s.st_dev,s.st_ino)==(now.st_dev,now.st_ino),"runner temp path replaced")
        f=os.open(name,os.O_CREAT|os.O_EXCL|os.O_WRONLY|os.O_NOFOLLOW,0o400,dir_fd=fd)
        with os.fdopen(f,"wb") as out:out.write(raw)
        now=temp.lstat();need((s.st_dev,s.st_ino)==(now.st_dev,now.st_ino),"runner temp path replaced")
        p=temp/name;result=p.lstat()
        need(stat.S_ISREG(result.st_mode) and result.st_uid==os.getuid() and result.st_nlink==1 and stat.S_IMODE(result.st_mode)==0o400 and result.st_size==len(raw),"wrong private retained file")
    finally:os.close(fd)
def verify_receipt(receipt,m):
    expected={"artifactId":18191057934,"artifactDigest":m.OUTER_SHA,"manifestSha256":m.MANIFEST_SHA,"source":m.EXPECTED["source"],"producerJobId":162867143116,"producerRunId":52630338797,"producerLogSha256":"3f8ad86463f59d67cba8ed4cc6f310fdb5d12f6370cc5bff5758ec3c70f38d5a"}
    need(receipt==expected,"wrong separately authenticated retained producer receipt")
def verify_bytes(raw,receipt,m):
    need(type(raw) is bytes and len(raw)==m.OUTER_SIZE and hashlib.sha256(raw).hexdigest()==m.OUTER_SHA,"wrong exact retained raw bytes")
    verify_receipt(receipt,m)
def verify_target(e,rows,common):
    """Only actual exact MR affirmative close/reopen proof, not a package or historical admission."""
    src=rows["current-forward-source-identity.json"];r=rows["forge-gui-evidence.json"]
    post=rows["current-normal-retained-post-stage.json"];runtime=rows["current-normal-retained-runtime.json"]
    network=rows["network-isolation.json"];host=rows["forge-host-isolation-summary.json"];process=rows["shadow-process-summary.json"];cleanup=rows["current-forward-cleanup.json"]
    need(src["sourceSha"]==r["sourceSha"]==network["sourceSha"]==host["sourceSha"]==e["GITHUB_SHA"]==e["GE_RETAINED_CURRENT_SOURCE"] and src["sourceTree"]==r["sourceTree"]==e["GE_RETAINED_CURRENT_TREE"] and r["githubRunId"]==network["githubRunId"]==host["githubRunId"]==e["GITHUB_RUN_ID"],"wrong actual target source/run")
    need(src["fixtureSha"]=="3e1b8ca6b153a9c60a101abd97b770dcb3fa49dd" and src["fixtureTree"]=="d88f5337e75e0a0966228a775cf01439cdbe1a28" and src["currentProductSha"]=="9ca5fabdc1c7eccdfd8dbb3d8ca317980371f4ab" and src["currentProductTree"]=="849e465a610ec48d012249b3393ef8ae3f9ee1bb" and src["manifestSha256"]=="baed3480d38ada39c3a687de653a543e6181e9fdbbe0ac5272da4d3b32b1f0dd" and src["uploadReceipt"]["artifactId"]==18191057934 and src["row"]=="mr-close","wrong exact fixture/producer/row")
    verify_receipt(src["uploadReceipt"],common)
    exact_runtime=common.compare_runtime(common.EXPECTED["runtime"])
    need(runtime==exact_runtime and runtime["qualified"] is True,"actual exact runtime11 not qualified")
    files=src["stage"]["files"];expected=common.EXPECTED["files"]
    need(set(files)==set(expected) and src["stage"]["artifactId"]==18191057934 and src["stage"]["outerSha256"]==common.OUTER_SHA and src["stage"]["manifestSha256"]==common.MANIFEST_SHA and src["stage"]["crcMembers"]==4 and src["stage"]["productionPackage"] is False and src["stage"]["historicalAdmission"] is False,"wrong exact retained stage metadata")
    for name,pin in expected.items():
        row=files[name]
        need(row["sha256"]==pin["sha256"] and type(row["size"]) is int and row["size"]==pin["size"] and row["mode"]==("0400" if name=="test-config.json" else "0500"),"wrong immutable stage member size/hash/mode")
    need(post["privateStageUnchanged"] is True and post["files"]==src["stage"]["files"] and src["stage"]["stageOnly"] is True and src["stage"]["nativeLaunch"] is False and src["stage"]["caseAdmission"] is False,"wrong actual unchanged staged artifact")
    need(r["outcome"]=="subchecks-passed" and r["journey"]=="mr-detach" and r["returnMode"]=="close" and r["currentOnly"] is True and r["localGitUnchanged"] is True and r["remoteWrites"] is False and r["realAccountUsed"] is False and r["caseAdmitted"] is False and r["sourceIdentity"]["currentProductSha"]==src["currentProductSha"],"actual target did not pass exact non-admitting journey")
    need(len(r["checks"])==1,"wrong actual target roster")
    check=r["checks"][0];proof=check["proof"]
    need(check["caseId"]=="GE-APP-006" and check["result"]=="passed" and [x["stage"] for x in proof]==["main-before","detached-before","affirmative-close","reopened-draft","reopened-state"] and check["closeResponse"] in ("acknowledged","no-such-window-during-exact-click") and proof[2]["closeResponse"]==check["closeResponse"] and proof[2]["exactRetired"] is True and proof[2]["notAutoReopened"] is True and proof[3]["draftMatches"] is True and proof[4]["sessionExact"] is True and proof[4]["selectionExact"] is True,"missing actual affirmative close/reopen/draft/session/selection proof")
    app="e281e16c7bffd4170aa1b04eba08d27b942c71bc9ef254933a1284bc7cd22d4a"
    need(r["applicationSha256"]==process["sha256"]==src["appSha256"]==app and process["allExited"] is True and process["binaryUnchanged"] is True and len(process["launches"])==1,"missing actual native process/exit proof")
    launch=process["launches"][0];observed=rows["actual-proc-exec"]
    need(launch["pid"]==observed["pid"] and launch["start"]==observed["start"] and observed["actualProcExe"] is True and observed["exactProfile"] is True and observed["sha256"]==app and observed["fixtureRoot"]==process["fixtureRoot"]==network["fixtureRoot"] and observed["binary"]==str(pathlib.Path(process["fixtureRoot"])/"gitdesktop"),"wrong actual application ELF/profile")
    need(network["result"]=="passed" and network["childExitCode"]==0 and network["loopbackOnly"] is True and network["credentialEnvironmentAllowlistOnly"] is True and network["capabilitiesDropped"] is True and network["noNewPrivileges"] is True and network["parentNetns"]!=network["privateNetns"] and network["parentMountns"]!=network["privateMountns"] and host["hostStateUnchanged"] is True and host["childExitCode"]==0 and host["hostStateBefore"]==host["hostStateAfter"] and cleanup=={"removedExactFixture":True,"childExitCode":0},"wrong actual isolation/cleanup evidence")
    return {"target":"mr-close","nativeLaunch":True,"nativeLaunchCount":1,"currentProductSha":src["currentProductSha"],"historicalAdmission":False,"productionPackage":False,"caseAdmission":False,"freshBuild":False}
def actual_evidence(e):
    out=held_temp(e)/"ge-native-mr-v4-evidence"
    need(out.resolve(strict=True)==out and stat.S_IMODE(out.lstat().st_mode)==0o700 and out.lstat().st_uid==os.getuid(),"wrong exact private target evidence directory")
    def read(name):
        p=out/name;st=p.lstat()
        need(p.resolve(strict=True)==p and stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1 and 0<st.st_size<=2*1024*1024,"wrong exact target evidence file")
        return json.loads(p.read_bytes())
    names=("current-forward-source-identity.json","forge-gui-evidence.json","current-normal-retained-post-stage.json","current-normal-retained-runtime.json","network-isolation.json","forge-host-isolation-summary.json","shadow-process-summary.json","current-forward-cleanup.json")
    rows={n:read(n) for n in names}
    p=rows["shadow-process-summary.json"]["launches"]
    need(len(p)==1 and type(p[0]["pid"]) is int and re.fullmatch(r"\d+",p[0]["start"]) is not None,"wrong actual process summary")
    exec_name=f'shadow-exec-{p[0]["pid"]}-{p[0]["start"]}.json'
    need(sorted(x.name for x in out.glob("shadow-exec-*.json"))==[exec_name],"missing/extra actual process evidence")
    rows["actual-proc-exec"]=read(exec_name)
    common=module("common",ROOT/"scripts/e2e-current-native-normal-retained.py")
    return verify_target(e,rows,common)
def main():
    e=os.environ
    if sys.argv[1:]==["verify-target"]:
        scope(e,download=False)
        proof=actual_evidence(e)
        print(json.dumps(proof,sort_keys=True))
        with open(e["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:f.write("mr_close_verified=true\n")
        return
    need(sys.argv[1:]==[],"unexpected downloader mode");scope(e)
    gate=module("shared",ROOT/"scripts/e2e-pr380-successor-retention.py")
    common=module("common",ROOT/"scripts/e2e-current-native-normal-retained.py")
    event=json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes())
    current(gate.check_source(event,e),e)
    temp=held_temp(e)
    receipt=gate.verify_v4_normal_custody(gate.api.metadata_get,gate.api.read_upload_job_log)
    raw=gate.api.metadata_get("actions/artifacts/18191057934/zip")
    verify_bytes(raw,receipt,common)
    exclusive(temp,"ge-current-native-normal-retained.zip",raw)
    proof=common.verify_normal_archive(temp/"ge-current-native-normal-retained.zip")
    exclusive(temp,"ge-current-native-normal-retained-upload.json",(json.dumps(receipt,sort_keys=True,separators=(",",":"))+"\n").encode())
    print(json.dumps(proof,sort_keys=True))
if __name__=="__main__":main()
