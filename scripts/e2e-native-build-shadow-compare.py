"""Independent parity check on original and shadow native raw artifacts."""
import datetime as dt
import hashlib
import json
import os
import pathlib
import re
import sys

SCENARIOS=("preferences","profile-restart","clone","diff","agent","diagnostics","global-worktrees","stash-refusal","cross-repo-create","sync-failure")
BASE=(
 ("GE-APP-001","real fresh-profile WebView starts"),
 ("GE-REP-001","native folder picker opens actual checkout and Changes"),
 ("GE-GIT-001","real GUI Stage changes only index"),
 ("GE-GIT-001","real GUI Unstage preserves working file and HEAD"),
)
CLONE=(("GE-REP-001","actual GUI file-only Clone cancels refuses nonempty path retries and opens exact isolated checkout"),)
EXTRAS={
 "preferences":(
  ("GE-APP-008","real native keyboard command palette focus, literal input, Escape and Enter"),
  ("GE-APP-003","native titlebar cycles all three workspace layouts and persists exact mirror"),
  ("GE-NAT-008","real native keyboard zoom, named stepper and live status with saved disk value"),
 ),
 "profile-restart":(
  ("GE-APP-001","real Linux app quit and fresh native process reopens exact durable checkout without duplicate tabs"),
  ("GE-APP-002","native profile restart preserves real persisted layout zoom and checkout registration"),
 ),
 "clone":CLONE,
 "diff":(
  ("GE-DIF-008","native WebKit split old/new read-only caret and exact keyboard selection"),
  ("GE-DIF-007","native WebKit Space/Shift+Space exact hunks and Up/Down changed file"),
 ),
 "agent":(
  ("GE-AI-002","native agent review exact checkout read-only argv/stdin ordered terminal return and child exit"),
  ("GE-AI-002","native agent nonzero stderr-only process becomes exact error not successful terminal"),
  ("GE-AI-002","native review cancel after streamed event kills exact real process group without terminal"),
  ("GE-AG-003","native read-only session exact thread and linked checkout resume after cancel distinct process no stale permit"),
 ),
 "diagnostics":(
  ("GE-SEC-002","native diagnostics malformed storage private error and explicit copy only"),
  ("GE-NAT-007","native diagnostics generated report and explicit exact clipboard copy"),
 ),
 "global-worktrees":CLONE+(
  ("GE-WT-001","actual global Worktrees opens distinct exact linked checkouts sharing branch name across independent repos"),
  ("GE-WT-002","actual global All Worktrees lists only linked rows in both HEAD orders and exact repo-specific search/open"),
  ("GE-WT-002","actual global manager dirty force Remove confirms exact linked path after Cancel; both primary states and branch refs preserved"),
  ("GE-WT-002","actual global manager clean Remove confirms exact linked path after Cancel; both primary states and branch refs preserved"),
 ),
 "stash-refusal":CLONE+tuple(("GE-GIT-004","actual failed "+v+" refuses to overwrite exact staged and unstaged bytes; both stash objects retained") for v in ("Apply","Pop")),
 "cross-repo-create":CLONE+(("GE-WT-001","actual GUI Create same-name branch in two independent repositories; exact HEAD/index, global list and both opened checkout identities"),),
 "sync-failure":CLONE+(
  ("GE-GIT-002","actual unavailable file-only remote Fetch and Push fail explicitly; reconnect leaves exact local and bare refs and uncommitted bytes unchanged"),
  ("GE-GIT-002","actual stale-tracking normal Push is rejected by divergent isolated remote without overwriting either branch or uncommitted bytes"),
  ("GE-GIT-002","actual diverged FF Pull held; explicit merge conflict preserves three exact blobs and unrelated uncommitted bytes, Cancel and Abort restore exact pre-merge index and local branch"),
 ),
}

def require(ok,m):
    if not ok:raise ValueError(m)
def read_json(files,name):
    require(name in files and len(files[name])<4*1024*1024,"missing/oversize raw JSON: "+name)
    return json.loads(files[name])
def verify_namespace(n,report,ctx,s):
    require(n["schemaVersion"]==1 and n["sourceSha"]==ctx["source"] and str(n["githubRunId"])==str(ctx["run"]) and n["scenario"]==s,"wrong namespace source/run/scenario")
    require(n["result"]=="passed" and n["childExitCode"]==0,"native namespace/child did not pass")
    root=n["fixtureRoot"]
    require(re.fullmatch(r"/home/runner/work/_temp/ge-native-e2e\.[a-zA-Z0-9]+",root),"invalid private fixture root")
    for k in ("capabilitiesDropped","noNewPrivileges","credentialEnvironmentAllowlistOnly","freshGhConfig","freshGlabConfig","loopbackOnly","noNonLoopbackRoutes"):
        require(n[k] is True,"namespace guard missing: "+k)
    require(n["defaultRoute"] is False and n["supplementaryGroups"]==[] and type(n["uid"]) is int and n["uid"]>0,"unsafe namespace privilege/routes")
    for parent,private,kind in (("parentNetns","privateNetns","net"),("parentMountns","privateMountns","mnt")):
        require(re.fullmatch(kind+r":\[\d+\]",n[parent]) and re.fullmatch(kind+r":\[\d+\]",n[private]) and n[parent]!=n[private],"namespace not genuinely separate")
    for k in ("networkBefore","networkAfter"):
        require(n[k]["interfaces"]==["lo"] and n[k]["nonLoopbackRoutes"]==0 and n[k]["defaultRoute"] is False,"non-loopback route")
    # In-journey report is the earlier running state, actual raw external
    # namespace record proves successful teardown and unchanged isolation.
    internal=report["networkIsolation"]
    require(internal=={**{k:v for k,v in n.items() if k not in ("childExitCode","networkAfter")},"result":"running"},"inconsistent actual child isolation evidence")
    return root

HASH_KEYS={"head","sourceHead","originalHead","olderHead","newerHead","stash","siblingStash","localHead","remoteHead"}
PATH_KEYS={"priorCheckout","newestFirst","oldestFirst","remainingPaths"}
PID_KEYS={"leaderPid","childPid"}

def canonical_details(rows,root):
    # Normalize only the exact reviewed ephemeral fields. Hash/PID identities
    # are mapped bijectively within one report so equality relationships remain.
    hashes={};pids={};starts={}
    def symbol(table,x,kind):
        if x not in table:table[x]=f"<{kind}{len(table)+1}>"
        return table[x]
    def value(x,key):
        if key=="stageBlobs":
            require(isinstance(x,list) and len(x)==3 and all(isinstance(v,str) and re.fullmatch(r"[0-9a-f]{40}",v) for v in x),"wrong exact conflict stage blobs")
            return x  # content-addressed bytes must not change across runs
        if key in ("tree","exactIndex") and type(x) is not bool:
            require(isinstance(x,str) and re.fullmatch(r"[0-9a-f]{40}",x),"wrong exact content tree")
            return x
        if key in HASH_KEYS:
            require(isinstance(x,str) and re.fullmatch(r"[0-9a-f]{40}",x),"invalid ephemeral Git commit/object")
            return symbol(hashes,x,"git-object")
        if key in PATH_KEYS:
            if isinstance(x,list):return [value(v,key) for v in x]
            require(isinstance(x,str) and x.startswith(root+"/") and not any(a in ("",".","..") for a in x[len(root)+1:].split("/")),"unexpected path outside exact fixture")
            return "<fixture>/"+x[len(root)+1:]
        if key in PID_KEYS:
            require(type(x) is int and x>1,"invalid actual process id")
            return symbol(pids,str(x),"pid")
        if key in ("oldProcess","newProcess") and type(x) is not bool:
            require(isinstance(x,dict) and set(x)=={"pid","start","state"} and re.fullmatch(r"\d+",x["pid"]) and re.fullmatch(r"\d+",x["start"]) and x["state"] in ("R","S","D","I"),"wrong real process identity")
            return {"pid":symbol(pids,x["pid"],"pid"),"start":symbol(starts,x["start"],"start"),"state":"live"}
        if isinstance(x,dict):return {k:value(v,k) for k,v in sorted(x.items())}
        if isinstance(x,list):return [value(v,key) for v in x]
        return x
    return [{"id":r["id"],"name":r["name"],"result":r["result"],"details":value(r["details"],"details")} for r in rows]

def verify_original(files,ctx,tree,identity,scenario):
    r=read_json(files,"native-case-evidence.json")
    require(r["schemaVersion"]==1 and r["platform"]=="linux" and r["layer"]=="native" and r["scenario"]==scenario and r["outcome"]=="subchecks-passed","native report not successful exact scenario")
    require(r["sourceSha"]==ctx["source"] and r["sourceTree"]==tree and str(r["githubRunId"])==str(ctx["run"]) and r["sourceIdentity"]==identity,"native report source mismatch")
    require("error" not in r and isinstance(r["checks"],list),"failed/malformed native report")
    root=verify_namespace(read_json(files,"network-isolation.json"),r,ctx,scenario)
    checks=r["checks"]
    require(tuple((x["id"],x["name"]) for x in checks)==BASE+EXTRAS[scenario],"missing/extra/reordered actual native checks")
    require(all(set(x)=={"id","name","result","details"} and x["result"]=="passed" and isinstance(x["details"],dict) and x["details"] for x in checks),"malformed native check")
    for n in ("native-picker.log","driver.log","native-changes.png","window-manager.log"):
        require(n in files,"missing original evidence artifact "+n)
    # Screenshot and log bytes are retained, not compared pixel-for-pixel;
    # original native runner verifies exact semantic outcomes.
    require(files["native-changes.png"].startswith(b"\x89PNG\r\n\x1a\n") and len(files["native-picker.log"])>0,"missing actual original screenshot/picker log")
    for row in checks:
        for screenshot in row["details"].get("screenshots",[]):
            require(screenshot in files and files[screenshot].startswith(b"\x89PNG\r\n\x1a\n"),"missing named screenshot")
    return r,root,canonical_details(checks,root)
def verify_shadow(files,ctx,tree,identity,scenario,builder,build_files):
    r,root,details=verify_original(files,ctx,tree,identity,scenario)
    prov=read_json(files,"shadow-build-provenance.json")
    require(prov=={"context":ctx,"tree":tree,"builder":builder,"scenario":scenario,"consumerAbi":json.loads(build_files["manifest.json"])["abi"]},"consumer build provenance differs from raw builder")
    require(files["shadow-build-manifest.json"]==build_files["manifest.json"] and files["shadow-build-test-config.json"]==build_files["test-config.json"],"consumer manifest/config differs from raw build artifact")
    require(read_json(files,"shadow-cleanup.json")=={"removedExactFixture":True,"childExitCode":0},"missing successful isolated fixture cleanup")
    require(read_json(files,"shadow-driver-summary.json")=={"driverSha256":builder["driverSha256"]},"actual driver digest mismatch")
    summary=read_json(files,"shadow-process-summary.json")
    sha=builder["binarySha256"]
    require(summary["fixtureRoot"]==root and summary["sha256"]==sha and summary["allExited"] is True and summary["binaryUnchanged"] is True,"wrong exec/cleanup summary")
    launches=summary["launches"]
    expected=2 if scenario=="profile-restart" else 1
    require(len(launches)==expected and len({(x["pid"],x["start"]) for x in launches})==expected,"missing/duplicate actual process identity")
    expected_files=set()
    for l in launches:
        require(type(l["pid"]) is int and l["pid"]>1 and re.fullmatch(r"\d+",l["start"]),"invalid native launch proof")
        suffix=f"{l['pid']}-{l['start']}.json"
        launch_name="shadow-launch-"+suffix;exec_name="shadow-exec-"+suffix
        expected_files.update((launch_name,exec_name))
        launch=read_json(files,launch_name);observed=read_json(files,exec_name)
        common={**l,"binary":root+"/gitdesktop","sha256":sha,"fixtureRoot":root}
        require(launch==common and observed=={**common,"actualProcExe":True,"exactProfile":True,"uid":read_json(files,"network-isolation.json")["uid"]},"actual /proc binary/profile proof differs")
    require({n for n in files if n.startswith(("shadow-launch-","shadow-exec-"))}==expected_files,"unexpected/missing launch evidence")
    if scenario=="profile-restart":
        d=r["checks"][4]["details"]
        require({(str(x["pid"]),x["start"]) for x in launches}=={(d["oldProcess"]["pid"],d["oldProcess"]["start"]),(d["newProcess"]["pid"],d["newProcess"]["start"])},"restart did not observe both exact binary processes")
    return details

def compare_all(jobs,artifacts,ctx,tree,identity,builder,build_files,get,helper):
    according={};seen={builder["artifactId"]};shadow_times=[];serial_times=[]
    expected_shadow={helper.shadow_job(s) for s in SCENARIOS}
    expected_serial={helper.serial_job(s) for s in SCENARIOS}
    actual_shadow=[j["name"] for j in jobs if j["name"].startswith("Native Linux shadow scenario (")]
    actual_serial=[j["name"] for j in jobs if j["name"].startswith("native-linux-expanded (")]
    require(len(actual_shadow)==10 and set(actual_shadow)==expected_shadow and len(actual_serial)==10 and set(actual_serial)==expected_serial,"missing/extra/duplicate exact scenario job")
    shadow_prefix=helper.artifact_name(helper.SCENARIO_PREFIX,ctx)+"-"
    serial_prefix=f"e2e-native-linux-expanded-"
    suffix=f"-{ctx['run']}-attempt-{ctx['attempt']}"
    require(sorted(a["name"] for a in artifacts if a["name"].startswith(shadow_prefix))==sorted(shadow_prefix+s for s in SCENARIOS),"missing/extra/duplicate shadow artifact")
    require(sorted(a["name"] for a in artifacts if a["name"].startswith(serial_prefix) and a["name"].endswith(suffix))==sorted(serial_prefix+s+suffix for s in SCENARIOS),"missing/extra/duplicate canonical artifact")
    for scenario in SCENARIOS:
        shadow=helper.api.validate_job(helper.api.exact_one(jobs,helper.shadow_job(scenario),"shadow job"),helper.shadow_job(scenario),ctx)
        serial=helper.api.validate_job(helper.api.exact_one(jobs,helper.serial_job(scenario),"canonical job"),helper.serial_job(scenario),ctx)
        a,shadow_files=helper.fetch(shadow_prefix+scenario,ctx,artifacts,get,limit=helper.MAX_REPORT,job=shadow)
        b,serial_files=helper.fetch(serial_prefix+scenario+suffix,ctx,artifacts,get,limit=helper.MAX_REPORT,job=serial)
        require(a["artifactId"] not in seen and b["artifactId"] not in seen and a["artifactId"]!=b["artifactId"],"duplicate/reused raw artifact")
        seen.update((a["artifactId"],b["artifactId"]))
        cs=verify_shadow(shadow_files,ctx,tree,identity,scenario,builder,build_files)
        _,_,original=verify_original(serial_files,ctx,tree,identity,scenario)
        require(cs==original,"native original/shadow named semantic detail parity differs: "+scenario)
        according[scenario]={"shadow":{**shadow,**a},"canonical":{**serial,**b},"checks":cs}
        shadow_times.append(shadow);serial_times.append(serial)
    return according,shadow_times,serial_times

def aggregate(root,helper):
    require(os.environ["SHADOW_BUILD_RESULT"]=="success" and os.environ["SHADOW_MATRIX_RESULT"]=="success" and os.environ["SHADOW_SERIAL_RESULT"]=="success","required original or shadow job failed; no parity")
    require(not root.exists(),"aggregate output must be fresh")
    ctx,tree=helper.context();identity=helper.local_identity()
    jobs=helper.job_list(ctx);artifacts=helper.api.listed(helper.api.github_get,f"actions/runs/{ctx['run']}/artifacts","artifacts")
    builder,build_files,_=helper.get_build(ctx,tree,jobs,artifacts)
    report,shadow,serial=compare_all(jobs,artifacts,ctx,tree,identity,builder,build_files,helper.github_get,helper)
    def duration(rows):
        return (max(helper.api.stamp(x["end"]) for x in rows)-min(helper.api.stamp(x["start"]) for x in rows)).total_seconds()
    root.mkdir()
    helper.jsonwrite(root/"comparison.json",{"scope":"native build-once shadow only; not baseline admission","context":ctx,"tree":tree,"builder":builder,"semanticParity":True,"scenarios":report,"shadowBuildAndMatrixWallSeconds":duration([builder,*shadow]),"canonicalMatrixWallSeconds":duration(serial),"aggregateObservedWallSeconds":(dt.datetime.now(dt.timezone.utc)-helper.api.stamp(builder["start"])).total_seconds()})

CANONICAL_AGG_JOB="Native Linux build-once canonical aggregate"
CANONICAL_AGG_PREFIX="e2e-native-linux-canonical-build-once-aggregate"
def verify_canonical_build_once(jobs,artifacts,ctx,tree,identity,builder,build_files,get,helper):
    names={helper.serial_job(s) for s in SCENARIOS}
    actual=[j['name'] for j in jobs if j['name'].startswith('native-linux-expanded (')]
    require(len(actual)==len(SCENARIOS) and set(actual)==names,'missing/extra/duplicate canonical scenario job')
    require(not any(j['name'].startswith('Native Linux shadow scenario (') for j in jobs),'unexpected duplicate shadow matrix in canonical cutover')
    prefix='e2e-native-linux-expanded-'; suffix=f"-{ctx['run']}-attempt-{ctx['attempt']}"
    expected={prefix+s+suffix for s in SCENARIOS}
    actual_artifacts=[a['name'] for a in artifacts if a['name'].startswith(prefix) and a['name'].endswith(suffix)]
    require(len(actual_artifacts)==len(SCENARIOS) and set(actual_artifacts)==expected,'missing/extra/duplicate canonical artifact')
    require(not any(a['name'].startswith(helper.artifact_name(helper.SCENARIO_PREFIX,ctx)+'-') for a in artifacts),'unexpected duplicate shadow artifacts')
    result={}; seen={builder['artifactId']}; seen_jobs={builder['jobId']}
    for scenario in SCENARIOS:
        name=helper.serial_job(scenario)
        job=helper.api.validate_job(helper.api.exact_one(jobs,name,'canonical job'),name,ctx)
        a,files=helper.fetch(prefix+scenario+suffix,ctx,artifacts,get,limit=helper.MAX_REPORT,job=job)
        require(a['artifactId'] not in seen and job['jobId'] not in seen_jobs,'duplicate/reused canonical job or artifact')
        seen.add(a['artifactId']); seen_jobs.add(job['jobId'])
        checks=verify_shadow(files,ctx,tree,identity,scenario,builder,build_files)
        result[scenario]={'canonical':{**job,**a},'checks':checks}
    require(sum(len(v['checks']) for v in result.values())==sum(len(BASE+EXTRAS[s]) for s in SCENARIOS),'incomplete actual canonical checks')
    return result

def canonical_verification(ctx,tree,builder,report,helper):
    rows=[builder,*[v['canonical'] for v in report.values()]]
    wall=(max(helper.api.stamp(x['end']) for x in rows)-min(helper.api.stamp(x['start']) for x in rows)).total_seconds()
    return {'schemaVersion':1,'scope':'native Linux canonical build-once current-run verification','context':ctx,'tree':tree,'builder':builder,'allTenVerified':True,'scenarios':report,'verifiedCheckCount':sum(len(v['checks']) for v in report.values()),'buildAndMatrixWallSeconds':wall}

def aggregate_canonical(root,helper):
    require(os.environ.get('SHADOW_BUILD_RESULT')=='success' and os.environ.get('CANONICAL_MATRIX_RESULT')=='success','required canonical builder or matrix failed')
    require(not root.exists() and not root.is_symlink(),'canonical aggregate output must be fresh')
    ctx,tree=helper.context();identity=helper.local_identity()
    jobs=helper.job_list(ctx);artifacts=helper.api.listed(helper.api.github_get,f"actions/runs/{ctx['run']}/artifacts",'artifacts')
    builder,build_files,_=helper.get_build(ctx,tree,jobs,artifacts)
    report=verify_canonical_build_once(jobs,artifacts,ctx,tree,identity,builder,build_files,helper.github_get,helper)
    root.mkdir()
    helper.jsonwrite(root/'canonical-verification.json',canonical_verification(ctx,tree,builder,report,helper))

def verify_canonical_aggregate(jobs,artifacts,ctx,tree,identity,locks,get,helper):
    # Used by the independent proof staging and live evidence audit; all raw
    # builder, canonical scenario and aggregate bytes are bound to this run.
    build_job=helper.api.validate_job(helper.api.exact_one(jobs,helper.BUILD_JOB,"builder"),helper.BUILD_JOB,ctx)
    a,bf=helper.fetch(helper.artifact_name(helper.BUILD_PREFIX,ctx),ctx,artifacts,get,exact_files=helper.BUILD_FILES,job=build_job)
    m=helper.verify_build(bf,ctx,tree,build_job,identity,locks)
    builder={**build_job,**a,"binarySha256":m["files"]["gitdesktop"]["sha256"],"driverSha256":m["files"]["tauri-driver"]["sha256"],"configSha256":m["configSha256"],"manifestSha256":helper.digest(bf["manifest.json"])}
    report=verify_canonical_build_once(jobs,artifacts,ctx,tree,identity,builder,bf,get,helper)
    aggjob=helper.api.validate_job(helper.api.exact_one(jobs,CANONICAL_AGG_JOB,"canonical aggregate"),CANONICAL_AGG_JOB,ctx)
    require(aggjob["jobId"] not in {builder["jobId"],*[row["canonical"]["jobId"] for row in report.values()]},"reused aggregate job")
    aggra,agg=helper.fetch(helper.artifact_name(CANONICAL_AGG_PREFIX,ctx),ctx,artifacts,get,limit=helper.MAX_REPORT,exact_files={"canonical-verification.json"},job=aggjob)
    require(aggra["artifactId"] not in {builder["artifactId"],*[row["canonical"]["artifactId"] for row in report.values()]},"reused aggregate artifact")
    expected=canonical_verification(ctx,tree,builder,report,helper)
    require(json.loads(agg["canonical-verification.json"])==expected,"actual canonical aggregate differs from independent raw verification")
    return builder,report,aggjob,aggra,helper.digest(agg["canonical-verification.json"]),expected

def canonical_proof_binding(ctx,tree,scenario,builder,report,aggjob,aggra,aggregate_report_sha):
    row=report[scenario]["canonical"]
    return {"mode":"canonical-build-once","runId":ctx["run"],"attempt":ctx["attempt"],"testedSourceSha":ctx["source"],"testedTree":tree,
            "scenario":scenario,"scenarioJobId":row["jobId"],"scenarioArtifactId":row["artifactId"],"scenarioArtifactSha256":row["sha256"],
            "builderJobId":builder["jobId"],"builderArtifactId":builder["artifactId"],"builderArtifactSha256":builder["sha256"],"builderManifestSha256":builder["manifestSha256"],
            "aggregateJobId":aggjob["jobId"],"aggregateArtifactId":aggra["artifactId"],"aggregateArtifactSha256":aggra["sha256"],
            "aggregateReportSha256":aggregate_report_sha,"verifiedCheckCount":sum(len(v["checks"]) for v in report.values())}
