"""Require exact real MR-close journey against this run's new sealed normal App."""
import importlib.util,json,os,pathlib,re,stat,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
PRODUCT_TREE="0145f2598e7d4ed070bbf3323fba34459c7ed897"
BASE="e8bbc5c983421d96f52da8076fc903ea77e4402c"
def need(ok,msg):
    if not ok:raise ValueError(msg)
def module(name,path):
    need(path.resolve(strict=True)==path,"unsafe exact producer helper path")
    spec=importlib.util.spec_from_file_location(name,path);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def verify_target(e,rows,source,upload,expected):
    src=rows["current-forward-source-identity.json"];r=rows["forge-gui-evidence.json"]
    post=rows["current-normal-retained-post-stage.json"];network=rows["network-isolation.json"];host=rows["forge-host-isolation-summary.json"];process=rows["shadow-process-summary.json"];cleanup=rows["current-forward-cleanup.json"]
    need(e.get("GE_FRESH_PRODUCT")=="true" and source=={"sourceSha":e["GITHUB_SHA"],"sourceTree":e["GE_FRESH_CURRENT_TREE"],"prHead":e["GE_FRESH_CURRENT_HEAD"],"base":BASE,"productFixTree":PRODUCT_TREE,"prNumber":380,"repository":"flowforever/GitEverything","run":int(e["GITHUB_RUN_ID"]),"attempt":1} and e["GE_FRESH_CURRENT_SOURCE"]==source["sourceSha"] and e["GE_FRESH_CURRENT_BASE"]==BASE,"wrong exact fresh producer scope")
    need(src["sourceSha"]==src["currentProductSha"]==r["sourceSha"]==network["sourceSha"]==host["sourceSha"]==source["sourceSha"] and src["sourceTree"]==src["currentProductTree"]==r["sourceTree"]==source["sourceTree"] and r["githubRunId"]==network["githubRunId"]==host["githubRunId"]==e["GITHUB_RUN_ID"],"wrong actual target source/run")
    need(src["fixtureSha"]==e["GE_FIXTURE_SOURCE_SHA"] and src["fixtureTree"]==e["GE_FIXTURE_SOURCE_TREE"] and re.fullmatch(r"[0-9a-f]{40}",src["fixtureSha"]) and re.fullmatch(r"[0-9a-f]{40}",src["fixtureTree"]) and src["productFixTree"]==PRODUCT_TREE and src["producerSource"]==source and src["row"]=="mr-close","wrong exact fixture/current producer/row")
    need(src["manifestSha256"]==upload["manifestSha256"]==e["GE_CURRENT_PRODUCT_MANIFEST_SHA256"] and src["uploadReceipt"]==upload and upload["source"]==source and str(upload["artifactId"])==e["GE_CURRENT_PRODUCT_ARTIFACT_ID"] and upload["artifactDigest"]==e["GE_CURRENT_PRODUCT_ARTIFACT_DIGEST"] and upload["artifactName"]==f"e2e-current-linux-native-product-retained-{source['run']}-attempt-1","wrong same-host exact early upload receipt")
    files=src["stage"]["files"]
    need(set(files)==set(expected)=={"gitdesktop","tauri-driver"} and src["stage"]["stageOnly"] is True and src["stage"]["nativeLaunch"] is False and src["stage"]["caseAdmission"] is False and src["historicalAdmission"] is False and src["productionPackage"] is False and src["nativeLaunch"] is False,"wrong exact fresh stage-only proof")
    for name,pin in expected.items():
        row=files[name]
        need(row["sha256"]==pin["sha256"] and type(row["size"]) is int and row["size"]==pin["size"] and row["mode"]=="0500" and all(type(row[k]) is int and row[k]>0 for k in ("dev","ino","mtimeNs","ctimeNs")),"wrong immutable fresh staged member")
    need(src["appSha256"]==expected["gitdesktop"]["sha256"] and src["driverSha256"]==expected["tauri-driver"]["sha256"] and src["driverSize"]==expected["tauri-driver"]["size"] and post=={"files":files,"privateStageUnchanged":True,"historicalAdmission":False,"productionPackage":False},"wrong exact unchanged fresh stage evidence")
    need(r["outcome"]=="subchecks-passed" and r["journey"]=="mr-detach" and r["returnMode"]=="close" and r["currentOnly"] is True and r["localGitUnchanged"] is True and r["remoteWrites"] is False and r["realAccountUsed"] is False and r["caseAdmitted"] is False and r["sourceIdentity"]["currentProductSha"]==src["currentProductSha"],"actual target did not pass exact non-admitting journey")
    need(len(r["checks"])==1,"wrong actual target roster")
    check=r["checks"][0];proof=check["proof"]
    need(check["caseId"]=="GE-APP-006" and check["result"]=="passed" and [x["stage"] for x in proof]==["main-before","detached-before","affirmative-close","reopened-draft","reopened-state"] and check["closeResponse"] in ("acknowledged","no-such-window-during-exact-click") and proof[2]["closeResponse"]==check["closeResponse"] and proof[2]["exactRetired"] is True and proof[2]["notAutoReopened"] is True and proof[3]["draftMatches"] is True and proof[4]["sessionExact"] is True and proof[4]["selectionExact"] is True,"missing actual affirmative close/reopen/draft/session/selection proof")
    app=src["appSha256"]
    need(r["applicationSha256"]==process["sha256"]==src["appSha256"]==app and process["allExited"] is True and process["binaryUnchanged"] is True and len(process["launches"])==1,"missing actual native process/exit proof")
    launch=process["launches"][0];observed=rows["actual-proc-exec"]
    need(launch["pid"]==observed["pid"] and launch["start"]==observed["start"] and observed["actualProcExe"] is True and observed["exactProfile"] is True and observed["sha256"]==app and observed["fixtureRoot"]==process["fixtureRoot"]==network["fixtureRoot"] and observed["binary"]==str(pathlib.Path(process["fixtureRoot"])/"gitdesktop"),"wrong actual application ELF/profile")
    need(network["result"]=="passed" and network["childExitCode"]==0 and network["loopbackOnly"] is True and network["credentialEnvironmentAllowlistOnly"] is True and network["capabilitiesDropped"] is True and network["noNewPrivileges"] is True and network["parentNetns"]!=network["privateNetns"] and network["parentMountns"]!=network["privateMountns"] and host["hostStateUnchanged"] is True and host["childExitCode"]==0 and host["hostStateBefore"]==host["hostStateAfter"] and cleanup=={"removedExactFixture":True,"childExitCode":0},"wrong actual isolation/cleanup evidence")
    selected=check["selectedPath"]
    need(selected in ("src/edge/b.ts","src/edge/c.ts") and isinstance(check["initialSelection"],list) and selected not in check["initialSelection"] and proof[0]["selected"]==proof[1]["selected"]=={"paths":[selected],"diff":True} and proof[0]["session"] is not None and proof[0]["session"]==proof[1]["session"] and proof[4]["selected"]=="expected-nondefault","wrong exact nondefault immutable selected path before/detached/reopened")
    need(r["sourceIdentity"]["producerSource"]==source and r["sourceIdentity"]["uploadReceipt"]==upload and r["sourceIdentity"]["appSha256"]==app,"wrong real journey source binding")
    return {"target":"mr-close","nativeLaunch":True,"nativeLaunchCount":1,"currentProductSha":source["sourceSha"],"currentProductTree":source["sourceTree"],"manifestSha256":src["manifestSha256"],"appSha256":app,"historicalAdmission":False,"productionPackage":False,"caseAdmission":False,"freshBuild":True}
def actual_evidence(e,m):
    temp=pathlib.Path(e["RUNNER_TEMP"]).resolve(strict=True)
    out=temp/"ge-native-mr-v4-evidence"
    need(out.resolve(strict=True)==out and stat.S_IMODE(out.lstat().st_mode)==0o700 and out.lstat().st_uid==os.getuid(),"wrong exact private target evidence directory")
    def read(name):
        p=out/name;st=p.lstat()
        need(p.resolve(strict=True)==p and stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_nlink==1 and 0<st.st_size<=2*1024*1024,"wrong exact target evidence file")
        return json.loads(m.read_held(p,2*1024*1024))
    names=("current-forward-source-identity.json","forge-gui-evidence.json","current-normal-retained-post-stage.json","network-isolation.json","forge-host-isolation-summary.json","shadow-process-summary.json","current-forward-cleanup.json")
    rows={n:read(n) for n in names}
    p=rows["shadow-process-summary.json"]["launches"]
    need(len(p)==1 and type(p[0]["pid"]) is int and re.fullmatch(r"\d+",p[0]["start"]) is not None,"wrong actual process summary")
    exec_name=f'shadow-exec-{p[0]["pid"]}-{p[0]["start"]}.json'
    need(sorted(x.name for x in out.glob("shadow-exec-*.json"))==[exec_name],"missing/extra actual process evidence")
    rows["actual-proc-exec"]=read(exec_name)
    source=m.scope(e);digest=e["GE_CURRENT_PRODUCT_MANIFEST_SHA256"];upload=m.verify_upload(digest);sealed=m.verify_stage(digest)
    expected={n:{"sha256":m.sha(sealed[n]),"size":len(sealed[n])} for n in ("gitdesktop","tauri-driver")}
    return verify_target(e,rows,source,upload,expected)
def main():
    e=os.environ
    need(sys.argv[1:]==[] and e.get("GITHUB_JOB")=="native-linux" and e.get("GE_FRESH_PRODUCT")=="true" and not any(e.get(k) for k in ("GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN")),"wrong exact fresh target execution")
    m=module("fresh_product",ROOT/"scripts/e2e-native-linux-product-retention.py")
    proof=actual_evidence(e,m)
    print(json.dumps(proof,sort_keys=True))
    with open(e["GITHUB_OUTPUT"],"a",encoding="utf-8") as f:f.write("mr_close_verified=true\n")
if __name__=="__main__":main()
