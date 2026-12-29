#!/usr/bin/env python3
"""Exact grouped native source-only gate; prior receipts historical, not new-source pass."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
PLAN="test/e2e/native/plugin-sdk-lifecycle-native-plan.json"
WORKFLOW=".github/workflows/e2e-regression.yml"
SELF="scripts/plugin-sdk-lifecycle-native-scope.py"
RUNNER="scripts/plugin-sdk-lifecycle-native-run.py"
TEST="scripts/plugin-sdk-lifecycle-native.test.py"
PINS={'.github/workflows/e2e-regression.yml': 'ac441ea9fe59ed36d289c96792cfe991958f62d7118b11370e27ca3a679de1ff', 'scripts/plugin-sdk-lifecycle-native-run.py': '6b5d36f30b16330dbae7f6d31bdd5731204ec7f01a4ba37729dd4a75ed268aa8', 'scripts/plugin-sdk-lifecycle-native.test.py': 'eb55a00be38d7e77aa0dc5405316c8ce25a45b2f16e22616f1ccc690803d2bdc', 'test/e2e/native/plugin-sdk-lifecycle-native-plan.json': '2f108ba0765e4c63cdcdb6e2d022d2a08249a6becff6f9f770633ac74d2a7d3b'}
def need(ok,msg):
    if not ok:raise ValueError(msg)
def sha(raw):return hashlib.sha256(raw).hexdigest()
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=60)
def rev(*args):return git(*args).decode().strip()
def raw_file(path,head,mode="100644"):
    p=ROOT/path;st=p.lstat()
    need(p.resolve()==p and p.is_file() and not p.is_symlink() and not getattr(st,"st_file_attributes",0)&0x400 and st.st_nlink==1,"aliased exact source file")
    raw=git("show",head+":"+path);actual=p.read_bytes()
    need(actual==raw or os.environ.get("RUNNER_OS")=="Windows" and b"\r" not in raw and actual==raw.replace(b"\n",b"\r\n"),"changed source bytes")
    need(rev("ls-tree",head,"--",path)==mode+" blob "+hashlib.sha1(b"blob "+str(len(raw)).encode()+b"\0"+raw).hexdigest()+"\t"+path,"wrong exact source mode")
    return raw
def rosters(plan,get):
    expected_counts={"linux":41,"windows":36,"macos-intel":38}
    need(set(plan["rosters"])==set(expected_counts) and len(plan["prefixFiles"])==4,"wrong exact affected groups")
    valid_cfg={"","#[cfg(unix)]",'#[cfg(all(target_os="linux",target_arch="x86_64"))]','#[cfg(not(all(target_os="linux",target_arch="x86_64")))]'}
    pattern=r'(?m)^\s*(#\[cfg\([^\n]+\)\]\s*)?#\[test\]\s*(#\[cfg\([^\n]+\)\]\s*)?fn\s+(\w+)\('
    for platform,count in expected_counts.items():
        names=[]
        for prefix,path in plan["prefixFiles"].items():
            for m in re.finditer(pattern,get(path).decode("utf-8")):
                cfg=(m[1] or m[2] or "").strip();need(cfg in valid_cfg,"unreviewed native test cfg")
                if cfg=="#[cfg(unix)]" and platform=="windows":continue
                if cfg=='#[cfg(all(target_os="linux",target_arch="x86_64"))]' and platform!="linux":continue
                if cfg=='#[cfg(not(all(target_os="linux",target_arch="x86_64")))]' and platform=="linux":continue
                names.append(prefix+m[3])
        need(len(names)==len(set(names))==count and sorted(names)==plan["rosters"][platform],"exact source test roster differs")
    return expected_counts
def verify_event(e,data,p):
    branch=p["branch"];ref="refs/heads/"+branch
    need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_REPOSITORY")=="flowforever/GitEverything" and e.get("GITHUB_REPOSITORY_ID")=="1460836179" and e.get("GITHUB_REPOSITORY_OWNER_ID")=="1191872" and e.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and e.get("GITHUB_REF")==ref and e.get("GITHUB_RUN_ATTEMPT")=="1" and e.get("GITHUB_WORKFLOW_REF")=="flowforever/GitEverything/"+WORKFLOW+"@"+ref and e.get("GITHUB_SHA")==e.get("GITHUB_WORKFLOW_SHA"),"wrong isolated hosted event")
    need(data.get("ref") in (ref,branch) and data.get("inputs")=={"profile":"refactor-baseline"} and data.get("repository",{}).get("id")==1460836179 and data["repository"].get("owner",{}).get("id")==1191872,"wrong exact hosted event body")
def api(path,limit=4*1024*1024):
    need(re.fullmatch(r"actions/(?:runs/[0-9]+(?:/artifacts\?per_page=100)?|jobs/[0-9]+|artifacts/[0-9]+(?:/zip)?)|git/commits/[a-f0-9]{40}",path) is not None,"unexpected read-only endpoint")
    env={k:v for k,v in os.environ.items() if k not in ("GH_DEBUG","DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
    result=subprocess.run(["gh","api","--method","GET","repos/flowforever/GitEverything/"+path],stdout=subprocess.PIPE,stderr=subprocess.PIPE,env=env,timeout=90,check=False)
    need(result.returncode==0 and len(result.stdout)<=limit,"exact historical proof read failed");return result.stdout
def verify_prior_raw(raw,p):
    need(len(raw)==p["size"] and sha(raw)==p["sha256"],"historical raw artifact identity differs")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        names=z.namelist();kind=p["kind"];counts={"FRONTEND":12,"MAC":17,"LINUX":21,"WINDOWS_OLD":18,"WINDOWS_V4":17}
        need(len(names)==len(set(names))==counts[kind] and all(not n.startswith("/") and ".." not in n.split("/") and chr(92) not in n for n in names) and sum(x.file_size for x in z.infolist())<=5*1024*1024 and z.testzip() is None,"historical artifact roster or CRC differs")
        def get(n):return json.loads(z.read(n))
        if kind=="FRONTEND":
            d=get("plugin-integrated-frontend-proof/frontend-result.json")
            need((d["componentPassed"],d["componentSuitesPassed"],d["sdkPassed"])==(6018,1278,105) and len(d["actualExits"])==7 and all(x==0 for x in d["actualExits"].values()) and d["applicationPackage"] is d["providerLaunch"] is False,"historical frontend result differs")
            return {"component":6018,"sdk":105}
        if kind=="WINDOWS_V4":
            d=get("registry-targeted-native-proof/native-targeted-result.json")
            need(d["sourceSha"]==p["source"] and d["sourceTree"]==p["tree"] and d["passed"]==len(set(d["selected"]))==7 and d["failed"]==d["ignored"]==0 and d["applicationPackage"] is d["workerLaunch"] is d["providerLaunch"] is d["fullWindowsRegression"] is False,"historical Windows registry correction differs")
            return {"passed":7,"fullRegression":False}
        d=get("plugin-integrated-native-proof/native-result.json");r=get("plugin-integrated-native-proof/native-roster.json")
        s=get("plugin-integrated-native-scope.json")
        need(d["sourceSha"]==s["sourceSha"]==p["source"] and s["sourceTree"]==p["tree"] and d["appPackage"] is d["installedWorkerLaunch"] is d["providerLaunch"] is False,"historical native source/authority differs")
        if kind=="WINDOWS_OLD":
            rows=[]
            for i in range(1,4):
                log=z.read("plugin-integrated-native-proof/native-tests-%02d.log"%i).decode()
                rows+=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log)
            need(len(rows)==len({n for n,_ in rows})==579 and set(r["selected"])=={n for n,_ in rows} and sum(x=="ok" for _,x in rows)==576 and sum(x=="FAILED" for _,x in rows)==3 and all(n.startswith("extensions::registry::passive_slots::tests::") for n,x in rows if x=="FAILED"),"historical Windows raw result differs")
            return {"passed":576,"failed":3,"fullRegression":False}
        n={"MAC":590,"LINUX":626}[kind]
        need(d["selectedCount"]==d["passedCount"]==len(set(r["selected"]))==n and not d["failures"],"historical native passed roster differs")
        return {"passed":n,"failed":0}
def verify_prior(p,read=api):
    def get(path):return json.loads(read(path))
    run=get("actions/runs/"+str(p["run"]));job=get("actions/jobs/"+str(p["job"]));art=get("actions/artifacts/"+str(p["artifact"]));commit=get("git/commits/"+p["source"])
    need(run.get("id")==p["run"] and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("head_sha")==p["source"] and run.get("head_branch")==p["branch"] and run.get("run_attempt")==1 and run.get("event")=="workflow_dispatch" and run.get("path")==WORKFLOW and run.get("status")=="completed","wrong historical run identity")
    need(commit.get("sha")==p["source"] and commit.get("tree",{}).get("sha")==p["tree"],"historical tree differs")
    need(job.get("id")==p["job"] and job.get("run_id")==p["run"] and job.get("head_sha")==p["source"] and job.get("name")==p["jobName"] and job.get("status")=="completed" and job.get("conclusion")==p["conclusion"] and job.get("steps") and all(x.get("status")=="completed" for x in job["steps"]),"historical job differs")
    need(art.get("id")==p["artifact"] and art.get("name")==p["name"] and art.get("size_in_bytes")==p["size"] and art.get("digest")=="sha256:"+p["sha256"] and art.get("expired") is False and art.get("workflow_run",{}).get("id")==p["run"] and art.get("workflow_run",{}).get("head_sha")==p["source"],"historical authenticated artifact differs")
    return verify_prior_raw(read("actions/artifacts/"+str(p["artifact"])+"/zip"),p)
def verify_mac_precompile_failure(p,read=api):
    old=p["priorMacPrecompileFailure"]
    def get(path):return json.loads(read(path))
    run=get("actions/runs/"+str(old["run"]));j=get("actions/jobs/"+str(old["job"]))
    scope=get("actions/jobs/"+str(old["scopeJob"]));artifact=get("actions/artifacts/"+str(old["scopeArtifact"]))
    commit=get("git/commits/"+old["source"])
    need(run.get("id")==old["run"] and run.get("head_sha")==old["source"] and run.get("head_branch")==old["branch"] and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("event")=="workflow_dispatch" and run.get("path")==WORKFLOW and run.get("run_attempt")==1 and run.get("status") in ("in_progress","completed"),"wrong exact original native run")
    need(commit.get("sha")==old["source"] and commit.get("tree",{}).get("sha")==old["tree"] and [x["sha"] for x in commit.get("parents",[])]==[p["productParent"]],"original product or tree differs")
    need(j.get("id")==old["job"] and j.get("run_id")==old["run"] and j.get("head_sha")==old["source"] and j.get("name")=="NON-ADMISSION SDK lifecycle native (macos-intel)" and j.get("status")=="completed" and j.get("conclusion")=="failure","original Mac job not exact failed")
    need([[x["number"],x["name"],x["conclusion"]] for x in j["steps"]]==old["steps"] and all(x["status"]=="completed" for x in j["steps"]),"original Mac failure was not precompile-only")
    need(scope.get("id")==old["scopeJob"] and scope.get("run_id")==old["run"] and scope.get("head_sha")==old["source"] and scope.get("name")=="scope" and scope.get("status")=="completed" and scope.get("conclusion")=="success","original gate not exact success")
    scope_name="plugin-sdk-lifecycle-scope-"+str(old["run"])+"-attempt-1"
    need(artifact.get("id")==old["scopeArtifact"] and artifact.get("name")==scope_name and artifact.get("size_in_bytes")==old["scopeSize"] and artifact.get("digest")=="sha256:"+old["scopeSha256"] and artifact.get("expired") is False and artifact.get("workflow_run",{}).get("id")==old["run"] and artifact.get("workflow_run",{}).get("head_sha")==old["source"],"original gate artifact identity differs")
    raw=read("actions/artifacts/"+str(old["scopeArtifact"])+"/zip")
    need(len(raw)==old["scopeSize"] and sha(raw)==old["scopeSha256"],"original gate raw digest differs")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(z.namelist()==["plugin-sdk-lifecycle-scope.json"] and z.testzip() is None and z.infolist()[0].file_size<65536,"original scope raw roster/CRC differs")
        d=json.loads(z.read("plugin-sdk-lifecycle-scope.json"))
        need(d["sourceSha"]==old["source"] and d["sourceTree"]==old["tree"] and d["productParent"]==p["productParent"] and d["productTree"]==p["productTree"] and d["affectedCounts"]=={"linux":41,"windows":36,"macos-intel":38} and d["fullSourceGate"] is d["applicationPackage"] is d["workerLaunch"] is d["providerLaunch"] is d["productionAuthority"] is False,"original scope raw source/authority differs")
    a=get("actions/runs/"+str(old["run"])+"/artifacts?per_page=100")
    rows=a["artifacts"];allowed={scope_name,*("plugin-sdk-lifecycle-native-"+x+"-"+str(old["run"])+"-attempt-1" for x in ("linux","windows"))}
    need(a["total_count"]==len(rows)<=3 and len({x["id"] for x in rows})==len(rows) and {x["name"] for x in rows}<=allowed and len([x for x in rows if x["id"]==old["scopeArtifact"] and x["name"]==scope_name])==1,"original Mac artifact exists or original roster differs")
    return {"run":old["run"],"job":old["job"],"source":old["source"],"scopeArtifact":old["scopeArtifact"],"precompileFailure":True,"macCompile":False,"macArtifact":False,"linuxWindowsRerun":False}
def source(phase,e):
    p=json.loads((ROOT/PLAN).read_text());verify_event(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_text()),p)
    head=rev("rev-parse","HEAD");tree=rev("rev-parse","HEAD^{tree}")
    need(head==e["GITHUB_SHA"] and rev("show","-s","--format=%P",head)==p["productParent"] and rev("rev-parse",p["productParent"]+"^{tree}")==p["productTree"] and rev("show","-s","--format=%P",p["productParent"])==p["base"] and rev("rev-parse",p["base"]+"^{tree}")==p["baseTree"] and not rev("status","--porcelain","--untracked-files=all"),"wrong exact reviewed source ancestry or dirty checkout")
    need(set(rev("diff","--name-only","--no-renames",p["productParent"],head).splitlines())==set(PINS)|{SELF},"wrong exact control files")
    changed=rev("diff","--name-only","--no-renames",p["base"],p["productParent"]).splitlines()
    need(len(changed)==26 and set(changed)==set(p["productBlobs"]),"wrong exact reviewed product paths")
    for path,blob in p["productBlobs"].items():
        need(rev("rev-parse",head+":"+path)==blob,"reviewed product blob differs")
        raw_file(path,head,p["productModes"][path])
    for path in ("src-tauri/Cargo.toml","src-tauri/Cargo.lock","plugin-host/src","plugin-host/Cargo.toml","plugin-host/Cargo.lock"):
        need(rev("rev-parse",p["base"]+":"+path)==rev("rev-parse",head+":"+path),"dependency or Worker source changed")
    need(sha(raw_file("src-tauri/Cargo.lock",head))==p["lockSha256"],"wrong lock digest")
    own=sha(raw_file(SELF,head));marker=own.encode()+b"  "+SELF.encode()
    for path,digest in PINS.items():
        raw=raw_file(path,head)
        if path==WORKFLOW:
            need(raw.count(marker)==2,"source guard not exactly pinned twice")
            raw=raw.replace(marker,b"__SCOPE_SHA__  "+SELF.encode())
        need(sha(raw)==digest,"wrong reviewed control file: "+path)
    counts=rosters(p,lambda path:git("show",head+":"+path));need(p["nativePlatforms"]==["macos-intel"],"wrong recovery matrix");git("diff","--check",p["productParent"],head)
    if phase=="scope":
        need(e.get("RUNNER_OS")=="Linux","scope must run on Linux")
        prior={row["kind"]:verify_prior(row) for row in p["priorProofs"]};mac_failure=verify_mac_precompile_failure(p)
        with pathlib.Path(e["GITHUB_OUTPUT"]).open("a",encoding="utf-8") as f:f.write("source_sha="+head+"\nsource_tree="+tree+"\n")
    else:
        need(head==e.get("EXPECTED_SHA") and tree==e.get("EXPECTED_TREE"),"consumer source differs from gate")
        prior=None;mac_failure=None
    return {"sourceSha":head,"sourceTree":tree,"productParent":p["productParent"],"productTree":p["productTree"],"base":p["base"],"affectedCounts":counts,"effectiveNativeCounts":{"macos-intel":38},"priorMacPrecompileFailure":mac_failure,"priorHistoricalReceipts":prior,"priorProofPins":p["priorProofs"],"fullSourceGate":False,"applicationPackage":False,"workerLaunch":False,"providerLaunch":False,"productionAuthority":False,"caseAdmission":False}
if __name__=="__main__":
    need(sys.argv[1:] in (["scope"],["consumer"]),"wrong exact phase");print(json.dumps(source(sys.argv[1],os.environ),sort_keys=True))
