"""Exact Windows-only fresh historical lifecycle candidate on original immutable build.
No admissions or builds. Reuse prior provenance verifier without modifying its source.
"""
import hashlib,importlib.util,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
BASE="8c660d96cc0f91a37042f5a8c95480c99da7c9a0"
BASE_TREE="8abcbc8410ee8962ee6527de70edb85623d96556"
OLD_PARENT="6a8caf20580ae08c5b33dfc23826a7b93428aa65"
OLD_PARENT_TREE="6d7e68b72f4e964eb13e98157dc1ceb9311d0a04"
PARENT="e238896e16814cec2544df68992ffc8e7906ab0c"
PARENT_TREE="45689cc2c46ca816a56d2650de283c0c75c71268"
RECOVERY_PARENT="5de60463d96b63ea5ecd042bd20a77a07568fcd1"
RECOVERY_PARENT_TREE="ad6827ac0a7bdbf3f48fbb8b0a508e3a63781437"
LATEST_RUN=52496944723;LATEST_ARTIFACT=18134027208;LATEST_SHA="7b6c00a443a36bf9040cba2f6c15e30ab459a5cefbe556a2044551abe41db376"
LATEST_NAME="nonadmission-frozen-windows-app-restart-52496944723-attempt-1"
RECOVERY_RUN=52493394593;RECOVERY_ARTIFACT=18133212351;RECOVERY_SHA="cfaf47d9b2f1096991c80369d1df74aa52cb2ddc12d40d7bf43aa4ed9efd8085"
RECOVERY_NAME="nonadmission-frozen-windows-app-restart-52493394593-attempt-1"
PRIOR_RUN=52491549500;PRIOR_ARTIFACT=18132156629;PRIOR_SHA="3d0f76772d7953c649039a787971d6b50f6a1b14baba7145bb7f8a0dae59d8d6"
PRIOR_NAME="nonadmission-frozen-windows-app-restart-52491549500-attempt-1"
BRANCH="test/e2e-native-functional-frozen-windows-app-lifecycle";REF="refs/heads/"+BRANCH
REPO="flowforever/GitEverything";RID=1460836179;OWNER=1191872
SCENARIO="desktop-app-restart-windows"
WORKFLOW=".github/workflows/e2e-regression.yml";SELF="scripts/e2e-native-windows-app-restart-scope.py"
MARKER=b"__GE_WIN_APP001_SCOPE_SHA__"
PINS={'.github/workflows/e2e-regression.yml': '145a2a1a0e231c458d2acbaf87014efd0fa87f906b0efd493805746aa5c1b120', 'scripts/e2e-native-windows-app-restart-owner.ps1': '3a5acdb768e12b677daa9a67a2e4816c262c56b2bc1ab7fe5f5723f98045ae60', 'scripts/e2e-native-windows-app-restart-scope.test.py': '455616bf04040f90e0f3c0561c4bb8f18645bbcff40ccbb3f8b468722211b46a', 'scripts/e2e-native-windows-app-restart-window-proof.ps1': '527d250d6ae4146ea3cd06860f7d2d4f28b3a072809a0e9718d2d6d6f921767a', 'scripts/e2e-native-windows-app-restart-window-proof.test.ps1': 'c523e2cdbed6a7e4659df73090e879481191a5a0921577bae2a8758d59220a9e', 'scripts/e2e-native-windows-app-restart.mjs': '233d17a871390c2ec939e28fa8fd445f60525f4daf1cb77996e165b13cf5e82c', 'scripts/e2e-native-windows-app-restart.ps1': 'c2c14136979da5eb30bba4d0f744408b73a201fe25082257931b07a5b8c9f813', 'scripts/e2e-native-windows-app-restart.test.mjs': '7df6255e2614ab86bfe806f6378ddcae19352dc9e721e03de5773fd9a5c88b9f'}
def need(x,msg):
 if not x:raise ValueError(msg)
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=40)
def txt(*args):return git(*args).decode().strip()
def verify_event(env,event,head,p1,actual_tree,os_name):
 need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(RID),"wrong exact hosted repository")
 need(env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_RUN_ATTEMPT")=="1" and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF,"wrong exact hosted event")
 need(head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA") and p1==PARENT and actual_tree==PARENT_TREE,"wrong exact reviewed source parent")
 need(event.get("ref") in (BRANCH,REF) and event.get("repository",{}).get("id")==RID and event.get("repository",{}).get("full_name")==REPO and event.get("repository",{}).get("owner",{}).get("id")==OWNER and event.get("inputs")=={"profile":"daily"},"wrong event owner/ref/profile")
 need(os_name in ("Linux","Windows"),"wrong hosted runner")
 need((os_name=="Linux" and not env.get("GE_FROZEN_DESKTOP_SCENARIO")) or (os_name=="Windows" and env.get("GE_FROZEN_DESKTOP_SCENARIO")==SCENARIO and env.get("GE_WIN_NATIVE_BUILD_ONCE")=="true"),"wrong exact lifecycle scope")
def normalized(name,data,own):
 if name!=WORKFLOW:return data
 needle=own.encode()+b"  "+SELF.encode()
 need(data.count(needle)==2,"missing/duplicate exact workflow self-checksum")
 return data.replace(needle,MARKER+b"  "+SELF.encode())
def scope():
 env=os.environ;head=txt("rev-parse","HEAD");event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes())
 verify_event(env,event,head,txt("show","-s","--format=%P",head),txt("rev-parse",PARENT+"^{tree}"),env.get("RUNNER_OS"))
 need(txt("show","-s","--format=%P",PARENT)==RECOVERY_PARENT and txt("rev-parse",RECOVERY_PARENT+"^{tree}")==RECOVERY_PARENT_TREE and txt("show","-s","--format=%P",RECOVERY_PARENT)==OLD_PARENT and txt("rev-parse",OLD_PARENT+"^{tree}")==OLD_PARENT_TREE and txt("show","-s","--format=%P",OLD_PARENT)==BASE and txt("rev-parse",BASE+"^{tree}")==BASE_TREE,"wrong historical source ancestry")
 delta=txt("diff","--name-only","--no-renames",PARENT,head).splitlines()
 need(set(delta)=={WORKFLOW,SELF,"scripts/e2e-native-windows-app-restart-scope.test.py"} and len(delta)==3,"unexpected pre-native correction path")
 paths=txt("diff","--name-only","--no-renames",BASE,head).splitlines()
 need(set(paths)==set(PINS)|{SELF} and len(paths)==len(set(paths)) and not txt("status","--porcelain","--untracked-files=all"),"dirty/foreign source delta")
 own=hashlib.sha256((ROOT/SELF).read_bytes()).hexdigest()
 for name in {*PINS,SELF}:
  p=ROOT/name;raw=git("show",head+":"+name)
  need(p.is_file() and p.resolve()==p and not p.is_symlink() and p.read_bytes()==raw,"dirty exact reviewed bytes")
  if name!=SELF:need(hashlib.sha256(normalized(name,raw,own)).hexdigest()==PINS[name],"reviewed source bytes changed: "+name)
 git("diff","--check",BASE,head)
 return head
def verify_prior_failure(run,jobs,artifacts,raw):
 need(run.get("id")==PRIOR_RUN and run.get("head_sha")==OLD_PARENT and run.get("head_branch")==BRANCH and run.get("event")=="workflow_dispatch" and run.get("path","").split("@")[0]==WORKFLOW and run.get("run_attempt")==1 and run.get("repository",{}).get("id")==run.get("head_repository",{}).get("id")==RID and run.get("status")=="completed" and run.get("conclusion")=="failure","wrong earlier exact failed run")
 need(jobs.get("total_count")==2 and {j.get("id") for j in jobs.get("jobs",[])}=={162390753301,162390955244},"wrong previous job roster")
 scopejob=next(j for j in jobs["jobs"] if j["id"]==162390753301)
 native=next(j for j in jobs["jobs"] if j["id"]==162390955244)
 for j in (scopejob,native):need(j.get("run_id")==PRIOR_RUN and j.get("run_attempt")==1 and j.get("head_sha")==OLD_PARENT and j.get("status")=="completed","wrong exact previous job")
 need(scopejob.get("name")=="scope" and scopejob.get("conclusion")=="success" and native.get("name")=="NON-ADMISSION native WebDriver functional E2E (windows / desktop-app-restart-windows)" and native.get("conclusion")=="failure","wrong prior pre-native outcome")
 expected={5:("Exact Windows checkout and fresh raw output","success"),6:("Exact synthetic helper census guard (no native execution)","success"),7:("Authenticate original immutable historical Windows WebView2 artifact","failure"),8:("Actual fresh profile, Welcome/Create, singleton, normal exit/restart/reopen","skipped"),9:("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")}
 old=native.get("steps",[])
 need(len({x.get("number") for x in old})==len(old),"duplicate previous step number")
 for n,(name,status) in expected.items():
  found=[x for x in old if x.get("number")==n]
  need(len(found)==1 and found[0].get("name")==name and found[0].get("status")=="completed" and found[0].get("conclusion")==status,"previous native execution not safely skipped")
 need(artifacts.get("total_count")==1 and len(artifacts.get("artifacts",[]))==1,"previous run produced unexpected artifact")
 a=artifacts["artifacts"][0]
 need(a.get("id")==PRIOR_ARTIFACT and a.get("name")==PRIOR_NAME and a.get("size_in_bytes")==441 and a.get("digest")=="sha256:"+PRIOR_SHA and a.get("expired") is False,"wrong previous source-only artifact")
 w=a.get("workflow_run",{})
 need(w.get("id")==PRIOR_RUN and w.get("head_sha")==OLD_PARENT and w.get("head_branch")==BRANCH and w.get("repository_id")==w.get("head_repository_id")==RID,"wrong prior artifact source")
 need(len(raw)==441 and hashlib.sha256(raw).hexdigest()==PRIOR_SHA,"wrong previous receipt bytes")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  need(z.namelist()==["preflight-source-identity.json"] and z.testzip() is None,"not previous source-only receipt")
  data=json.loads(z.read("preflight-source-identity.json"))
  need(data=={"sourceSha":OLD_PARENT,"sourceTree":OLD_PARENT_TREE,"baselineSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","baselineTree":"bdaa0a50a89c8b4f76e02c0655bef056438c1043","checkedBase":"12e765ef63790bd41900bcd0164e088ae2a8b520","sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[],"releaseVerified":False},"wrong previous exact source receipt")
def authenticate_prior_failure(d):
 get=d.old.github_get
 verify_prior_failure(json.loads(get(f"actions/runs/{PRIOR_RUN}")),json.loads(get(f"actions/runs/{PRIOR_RUN}/attempts/1/jobs?per_page=100&page=1")),json.loads(get(f"actions/runs/{PRIOR_RUN}/artifacts?per_page=100&page=1")),get(f"actions/artifacts/{PRIOR_ARTIFACT}/zip"))
 logs=get("actions/jobs/162390955244/logs")
 d.old.verify_upload_job(logs,PRIOR_NAME,{"artifactId":PRIOR_ARTIFACT,"sha256":PRIOR_SHA})
 need(len(re.findall(r"(?m)^.*ValueError: missing tool pnpm\r?$",logs.decode("utf-8")))==1,"earlier exact missing pnpm error not authenticated")
 print("Exact previous pre-native failure has source-only receipt, no application execution")
def verify_recovery_failure(run,jobs,artifacts,raw):
 need(run.get("id")==RECOVERY_RUN and run.get("head_sha")==RECOVERY_PARENT and run.get("head_branch")==BRANCH and run.get("event")=="workflow_dispatch" and run.get("path","").split("@")[0]==WORKFLOW and run.get("run_attempt")==1 and run.get("repository",{}).get("id")==run.get("head_repository",{}).get("id")==RID and run.get("status")=="completed" and run.get("conclusion")=="failure","wrong exact recovery run")
 need(jobs.get("total_count")==2 and {j.get("id") for j in jobs.get("jobs",[])}=={162396945865,162397129889},"wrong recovery job roster")
 scopejob=next(j for j in jobs["jobs"] if j["id"]==162396945865)
 native=next(j for j in jobs["jobs"] if j["id"]==162397129889)
 for j in (scopejob,native):need(j.get("run_id")==RECOVERY_RUN and j.get("run_attempt")==1 and j.get("head_sha")==RECOVERY_PARENT and j.get("status")=="completed","wrong exact recovery job")
 need(scopejob.get("name")=="scope" and scopejob.get("conclusion")=="success" and native.get("name")=="NON-ADMISSION native WebDriver functional E2E (windows / desktop-app-restart-windows)" and native.get("conclusion")=="failure","wrong recovery outcome")
 expected={3:("Run pnpm/action-setup@v6.1.1","success"),6:("Exact Windows checkout and fresh raw output","success"),7:("Exact synthetic helper census guard (no native execution)","success"),8:("Authenticate original immutable historical Windows WebView2 artifact","success"),9:("Actual fresh profile, Welcome/Create, singleton, normal exit/restart/reopen","failure"),10:("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")}
 old=native.get("steps",[])
 need(len({x.get("number") for x in old})==len(old),"duplicate recovery step number")
 for n,(name,status) in expected.items():
  found=[x for x in old if x.get("number")==n]
  need(len(found)==1 and found[0].get("name")==name and found[0].get("status")=="completed" and found[0].get("conclusion")==status,"wrong exact recovery step")
 need(artifacts.get("total_count")==1 and len(artifacts.get("artifacts",[]))==1,"recovery produced unexpected artifacts")
 a=artifacts["artifacts"][0];w=a.get("workflow_run",{})
 need(a.get("id")==RECOVERY_ARTIFACT and a.get("name")==RECOVERY_NAME and a.get("size_in_bytes")==441 and a.get("digest")=="sha256:"+RECOVERY_SHA and a.get("expired") is False and w.get("id")==RECOVERY_RUN and w.get("head_sha")==RECOVERY_PARENT and w.get("head_branch")==BRANCH and w.get("repository_id")==w.get("head_repository_id")==RID,"wrong exact recovery artifact")
 need(len(raw)==441 and hashlib.sha256(raw).hexdigest()==RECOVERY_SHA,"wrong recovery receipt bytes")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  need(z.namelist()==["preflight-source-identity.json"] and z.testzip() is None,"not exact source-only recovery receipt")
  data=json.loads(z.read("preflight-source-identity.json"))
  need(data=={"sourceSha":RECOVERY_PARENT,"sourceTree":RECOVERY_PARENT_TREE,"baselineSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","baselineTree":"bdaa0a50a89c8b4f76e02c0655bef056438c1043","checkedBase":"12e765ef63790bd41900bcd0164e088ae2a8b520","sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[],"releaseVerified":False},"wrong exact recovery source receipt")
def verify_recovery_log(logs):
 clean=re.sub(r"\x1b\[[0-9;]*m","",logs.decode("utf-8"))
 need(len(re.findall(r"(?m)^.*Cannot overwrite variable HOME because it is read-only or constant\.\r?$",clean))==1 and len(re.findall(r"(?m)^.*WriteError: .*scripts\\e2e-native-windows-app-restart\.ps1:7\r?$",clean))==1 and "$home=Join-Path $root 'home'" in clean,"exact previous prelaunch HOME collision absent")
def authenticate_recovery_failure(d):
 get=d.old.github_get
 verify_recovery_failure(json.loads(get(f"actions/runs/{RECOVERY_RUN}")),json.loads(get(f"actions/runs/{RECOVERY_RUN}/attempts/1/jobs?per_page=100&page=1")),json.loads(get(f"actions/runs/{RECOVERY_RUN}/artifacts?per_page=100&page=1")),get(f"actions/artifacts/{RECOVERY_ARTIFACT}/zip"))
 logs=get("actions/jobs/162397129889/logs")
 d.old.verify_upload_job(logs,RECOVERY_NAME,{"artifactId":RECOVERY_ARTIFACT,"sha256":RECOVERY_SHA})
 verify_recovery_log(logs)
 print("Exact earlier recovery reached immutable authentication but failed before application execution")
def verify_latest_failure(run,jobs,artifacts,raw):
 need(run.get("id")==LATEST_RUN and run.get("head_sha")==PARENT and run.get("head_branch")==BRANCH and run.get("event")=="workflow_dispatch" and run.get("path","").split("@")[0]==WORKFLOW and run.get("run_attempt")==1 and run.get("repository",{}).get("id")==run.get("head_repository",{}).get("id")==RID and run.get("status")=="completed" and run.get("conclusion")=="failure","wrong exact latest run")
 need(jobs.get("total_count")==2 and {j.get("id") for j in jobs.get("jobs",[])}=={162408874349,162409085237},"wrong latest job roster")
 scopejob=next(j for j in jobs["jobs"] if j["id"]==162408874349)
 native=next(j for j in jobs["jobs"] if j["id"]==162409085237)
 for j in (scopejob,native):need(j.get("run_id")==LATEST_RUN and j.get("run_attempt")==1 and j.get("head_sha")==PARENT and j.get("status")=="completed","wrong latest exact job")
 need(scopejob.get("name")=="scope" and scopejob.get("conclusion")=="success" and native.get("name")=="NON-ADMISSION native WebDriver functional E2E (windows / desktop-app-restart-windows)" and native.get("conclusion")=="failure","wrong latest outcome")
 expected={3:("Run pnpm/action-setup@v6.1.1","success"),6:("Exact Windows checkout and fresh raw output","success"),7:("Exact synthetic helper census guard (no native execution)","failure"),8:("Authenticate original immutable historical Windows WebView2 artifact","skipped"),9:("Actual fresh profile, Welcome/Create, singleton, normal exit/restart/reopen","skipped"),10:("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")}
 old=native.get("steps",[])
 need(len({x.get("number") for x in old})==len(old),"duplicate latest step number")
 for n,(name,status) in expected.items():
  found=[x for x in old if x.get("number")==n]
  need(len(found)==1 and found[0].get("name")==name and found[0].get("status")=="completed" and found[0].get("conclusion")==status,"latest native execution not safely skipped")
 need(artifacts.get("total_count")==1 and len(artifacts.get("artifacts",[]))==1,"unexpected latest artifacts")
 a=artifacts["artifacts"][0];w=a.get("workflow_run",{})
 need(a.get("id")==LATEST_ARTIFACT and a.get("name")==LATEST_NAME and a.get("size_in_bytes")==443 and a.get("digest")=="sha256:"+LATEST_SHA and a.get("expired") is False and w.get("id")==LATEST_RUN and w.get("head_sha")==PARENT and w.get("head_branch")==BRANCH and w.get("repository_id")==w.get("head_repository_id")==RID,"wrong latest exact source-only artifact")
 need(len(raw)==443 and hashlib.sha256(raw).hexdigest()==LATEST_SHA,"wrong latest raw receipt bytes")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  need(z.namelist()==["preflight-source-identity.json"] and z.testzip() is None,"not latest source-only receipt")
  data=json.loads(z.read("preflight-source-identity.json"))
  need(data=={"sourceSha":PARENT,"sourceTree":PARENT_TREE,"baselineSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","baselineTree":"bdaa0a50a89c8b4f76e02c0655bef056438c1043","checkedBase":"12e765ef63790bd41900bcd0164e088ae2a8b520","sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[],"releaseVerified":False},"wrong latest source-only receipt")
def verify_latest_log(logs):
 clean=re.sub(r"\x1b\[[0-9;]*m","",logs.decode("utf-8"))
 need(len(re.findall(r"(?m)^.*ParserError: .*\.ps1:3\r?$",clean))==1 and len(re.findall(r"(?m)^.*The string is missing the terminator: '\.\r?$",clean))==1 and "& scripts/e2e-native-windows-app-restart-window-proof.test.ps1'" in clean,"exact prior PowerShell invocation parser failure absent")
def authenticate_latest_failure(d):
 get=d.old.github_get
 verify_latest_failure(json.loads(get(f"actions/runs/{LATEST_RUN}")),json.loads(get(f"actions/runs/{LATEST_RUN}/attempts/1/jobs?per_page=100&page=1")),json.loads(get(f"actions/runs/{LATEST_RUN}/artifacts?per_page=100&page=1")),get(f"actions/artifacts/{LATEST_ARTIFACT}/zip"))
 logs=get("actions/jobs/162409085237/logs")
 d.old.verify_upload_job(logs,LATEST_NAME,{"artifactId":LATEST_ARTIFACT,"sha256":LATEST_SHA})
 verify_latest_log(logs)
 print("Exact latest pre-fetch PowerShell parser failure verified; no application execution")
def activate():
 scope()
 need(os.environ.get("RUNNER_OS")=="Windows","exact Windows consumer only")
 p=ROOT/"scripts/e2e-native-frozen-desktop.py"
 s=importlib.util.spec_from_file_location("desktop_original",p);d=importlib.util.module_from_spec(s);s.loader.exec_module(d)
 # Only the exact current branch/scenario are selected. Original producer
 # branch/ID/raw archive/lock verification and product equivalence unchanged.
 d.common.BRANCH=BRANCH;d.common.REF=REF
 d.SCENARIOS["windows"]=(SCENARIO,)
 pin=d.read_plan()["windows"]
 need(pin=={"mode":"reuse","run":52113413746,"attempt":1,"source":"edf4e6300d27e44cb114235b9b1c8c244c596a01","tree":"6241a5b773eac06eed6c8af057de7a0e91a7e32b","jobId":161141641911,"artifactId":17978790862,"sha256":"1871653bbc9e05e03fc8a0ece8bb063d632bbb9f9b5e71e0e58d70b79fcca7c0","size":30897227,"manifestSha256":"3d3ec8165feb5b5262e88021cb7a57db834a63724ddf5ba5c18d74e1de50f1af","binarySha256":"cf056fa4bb7f0815376585847ff4e2e02315fc60af6494b797da86d5739dcfb0"},"wrong immutable Windows producer")
 need(d.common.HISTORICAL_BRANCH=="test/e2e-native-functional-frozen","historical producer branch changed")
 return d
if __name__=="__main__":
 args=sys.argv[1:]
 if args==["scope"]:scope()
 elif len(args)==2 and args[0]=="fetch":
  d=activate();authenticate_prior_failure(d);authenticate_recovery_failure(d);authenticate_latest_failure(d);d.authenticate("windows",pathlib.Path(args[1]).resolve())
 elif len(args)==4 and args[0]=="stage":activate().stage("windows",*(pathlib.Path(x).resolve() for x in args[1:]))
 else:raise ValueError("exact scope/fetch/stage only")
