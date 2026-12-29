"""Exact immutable frozen Linux INT003 gaps candidate; test-only, no admission."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
REPO="flowforever/GitEverything";RID=1460836179;OWNER=1191872
BRANCH="test/e2e-native-functional-frozen";REF="refs/heads/"+BRANCH
PARENT="d12966691cd251a80c171d9eab7dabb968f058bc";TREE="cb05458112caf31b1a11472a0a9547fe597d4893"
MASTER="ab2bbccabc7d3571b821c328023915192dbc4fe6";MASTER_TREE="501ace47e6cec8decb670fa1f1c894f548240556"
BASE="12e765ef63790bd41900bcd0164e088ae2a8b520";BASE_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
WF=".github/workflows/e2e-regression.yml";SELF="scripts/e2e-native-integration-terminal-scope.py"
MARKER=b"__INT003_SCOPE_SHA__";PINS={'.github/workflows/e2e-regression.yml': '07507a6a94dd426e53a24643a50232462abfc79c6c904a36f0476d1c3f9d4f8c', 'scripts/e2e-native-integration-terminal.mjs': 'f92e7268de9a9dc6e5b6f10170184f1ce7aaa23e6947f21973a97a2461845a93', 'scripts/e2e-native-integration-terminal.test.mjs': 'a5353d61c70038dfeb51024e83950171174ce1359ccef2dc6363adaef79c06ae', 'scripts/e2e-native-integration-agent.mjs': 'dca2f3ae79b849234a4953f5e3297f5e1a0514033789b4db46aeb8591a8731f6', 'scripts/e2e-native-integration-agent.test.mjs': '27aec65c1586c1bbdb9e47507d545e4838915a61acb1937359fe1669419c02a7', 'scripts/e2e-native-integration-terminal-scope.test.py': '8c1cbe29dc0fb3c06e038fbca85dbcc3cc1d5336f6624da15b713b5d3b39265d'}
def req(x,m):
 if not x:raise ValueError(m)
def sha(data):return hashlib.sha256(data).hexdigest()
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=40)
def rev(*args):return git(*args).decode().strip()
def exact_context(env,phase):
 req(all(env.get(k)==v for k,v in {"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":REPO,"GITHUB_REPOSITORY_ID":str(RID),"GITHUB_REPOSITORY_OWNER_ID":str(OWNER),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":REF,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":REPO+"/"+WF+"@"+REF}.items()),"wrong exact hosted route")
 event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes())
 req(event.get("ref") in (REF,BRANCH) and event["repository"]["id"]==RID and event["repository"]["owner"]["id"]==OWNER and event["repository"]["full_name"]==REPO and event["inputs"]=={"profile":"daily"},"wrong actual event")
 row,scenario=env.get("GE_NATIVE_CASE_ROW"),env.get("GE_NATIVE_SCENARIO")
 req((phase=="scope" and row is None and scenario is None) or (phase=="row" and row==scenario and row in ("int003-terminal","int003-research","int003-automation")),"wrong exact INT003 gap row")
 req(not any(k in env for k in ("GE_NATIVE_SECURITY_PHASE","GE_NATIVE_CLIPBOARD_BRACKET_ONLY","GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY")),"foreign case phase")
PRIOR_HEAD="8293521f41191dad54faecc152bf8aa1d4967093";PRIOR_TREE="61ed97825fc8ce1e0a90ad80a434b1101210e5f9"
PRIOR_RUN=52445287496;PRIOR_JOB=162238174212;PRIOR_ART=18113083448;PRIOR_SIZE=180511;PRIOR_SHA="1604d374e9b1b0d97ca006c3be102e214610c78b3e759b1a90a95ad0cc059c2d"
PRODUCER=17968088513;PRODUCER_SHA="c40f2b440d369fcffeba85e34cc214976c5f8345c9eaff2916678048671d74b9";BINARY="70541d7ff8c40bed9642b51774f4081c245ade5788bb10bb95daddcec2853779"
def prior_raw(raw):
 req(len(raw)==PRIOR_SIZE and sha(raw)==PRIOR_SHA,"wrong exact previous Tools bytes")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  names=z.namelist();req(len(names)==len(set(names))==22 and sum(x.file_size for x in z.infolist())<4*1024*1024 and z.testzip() is None,"wrong prior Tools ZIP")
  q=json.loads(z.read("native-case-evidence.json"));p=json.loads(z.read("frozen-build-frozen-provenance.json"));n=json.loads(z.read("network-isolation.json"));r=json.loads(z.read("native-task-receipt.json"))
  req(q["sourceSha"]==PRIOR_HEAD and q["sourceTree"]==PRIOR_TREE and q["githubRunId"]==str(PRIOR_RUN) and q["scenario"]=="tools-task" and q["outcome"]=="subchecks-passed","wrong prior Tools actual report")
  req(p["currentTest"]["source"]==PRIOR_HEAD and p["currentTest"]["tree"]==PRIOR_TREE and p["currentTest"]["scenario"]=="tools-task" and p["historicalBuild"]["artifact"]["artifactId"]==PRODUCER and p["historicalBuild"]["artifact"]["sha256"]==PRODUCER_SHA and p["historicalBuild"]["binarySha256"]==BINARY and p["caseResultsReused"] is False,"wrong prior producer")
  root=n["fixtureRoot"];req(re.fullmatch(r"/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+",root) and n["result"]=="passed" and n["childExitCode"]==0 and n["networkBefore"]==n["networkAfter"] and n["loopbackOnly"] is True and n["noNonLoopbackRoutes"] is True and json.loads(z.read("shadow-cleanup.json"))=={"removedExactFixture":True,"childExitCode":0},"wrong actual isolation")
  repo=root+"/home/FixtureCheckout";argv=["--label","hello world","|","$FIXTURE"]
  req(r=={"cwd":repo,"argv":argv},"wrong prior literal argv")
  checks=[x for x in q["checks"] if x["id"]=="GE-INT-003"]
  req(checks==[{"id":"GE-INT-003","name":"actual native Tools registers repo-scoped private Bash task and Cancel preserves no PTY execution or confirmation","details":{"scope":repo+"/.git","source":root+"/native-task-fixture/fixture-task.sh","defaults":"--preview","receiptAbsent":True},"result":"passed"},{"id":"GE-INT-003","name":"actual native Run spawns private Bash with exact literal argv and cwd, visible zero exit, saved defaults and Git unchanged","details":{"cwd":repo,"argv":argv,"exitCode":0,"savedDefaults":"--preview","syntheticLocalOnly":True},"result":"passed"}],"wrong prior Tools markers")
 return {"priorArtifact":PRIOR_ART,"priorArchiveSha256":PRIOR_SHA,"priorToolsChecks":2,"priorToolsScenarioNotRepeated":True}
def prior_live():
 def get(path):
  req(path in (f"actions/runs/{PRIOR_RUN}",f"actions/jobs/{PRIOR_JOB}",f"actions/artifacts/{PRIOR_ART}",f"actions/artifacts/{PRIOR_ART}/zip"),"unexpected prior GET")
  env={k:v for k,v in os.environ.items() if k not in ("DEBUG","GH_DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
  q=subprocess.run(["gh","api","--method","GET",f"repos/{REPO}/{path}"],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120)
  req(q.returncode==0 and len(q.stdout)<4*1024*1024,"prior read-only receipt unavailable");return q.stdout
 run=json.loads(get(f"actions/runs/{PRIOR_RUN}"));job=json.loads(get(f"actions/jobs/{PRIOR_JOB}"));a=json.loads(get(f"actions/artifacts/{PRIOR_ART}"))
 req(run["id"]==PRIOR_RUN and run["head_sha"]==PRIOR_HEAD and run["head_branch"]==BRANCH and run["repository"]["id"]==run["head_repository"]["id"]==RID and run["run_attempt"]==1 and run["event"]=="workflow_dispatch" and run["status"]=="completed","wrong prior actual run")
 req(job["id"]==PRIOR_JOB and job["run_id"]==PRIOR_RUN and job["head_sha"]==PRIOR_HEAD and job["status"]=="completed" and job["conclusion"]=="success","wrong prior actual Tools job")
 req(a["id"]==PRIOR_ART and a["size_in_bytes"]==PRIOR_SIZE and a["digest"]=="sha256:"+PRIOR_SHA and not a["expired"] and a["workflow_run"]["id"]==PRIOR_RUN and a["workflow_run"]["head_sha"]==PRIOR_HEAD and a["workflow_run"]["repository_id"]==RID,"wrong prior actual raw metadata")
 return prior_raw(get(f"actions/artifacts/{PRIOR_ART}/zip"))
FAILED_RUN=52492311542
FAILED={
 "int003-terminal":(162393526950,18131523312,235422,"a145715599850c64a1a6d45d94392c74d39bf934999fd9e775a346fa377c6baf",7257,"10775","canonical-pid-type"),
 "int003-research":(162393526920,18131213757,235583,"042bd1612641d4211d0d1a50ba266aebf78c2e9838957d303bb8e5d035b1af65",6803,"28043","wrong-tab-locator"),
 "int003-automation":(162393526860,18132482911,280974,"439bcf49cbee63cec46294c4332a3a6f8dbd7c5055c86dde77a32ecef344b5f8",6777,"10329","canonical-pid-type"),
}
def failed_raw(raw,scenario):
 job,artifact,size,digest,pid,start,category=FAILED[scenario]
 req(len(raw)==size and sha(raw)==digest,"wrong exact failed gap bytes")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  names=z.namelist()
  req(len(names)==len(set(names))==19 and sum(x.file_size for x in z.infolist())<4*1024*1024 and all(not x.startswith("/") and ".." not in x.split("/") and chr(92) not in x for x in names) and z.testzip() is None,"wrong failed gap ZIP")
  q=json.loads(z.read("native-case-evidence.json"));p=json.loads(z.read("frozen-build-frozen-provenance.json"));n=json.loads(z.read("network-isolation.json"))
  req(q["sourceSha"]==PARENT and q["sourceTree"]==TREE and q["githubRunId"]==str(FAILED_RUN) and q["scenario"]==scenario and q["outcome"]=="failed" and q["int003GapSetup"]=={"exactInitialGit":True,"stageUnstageRepeated":False},"wrong failed actual report")
  req(q["sourceIdentity"]["productEquivalent"] is True and q["sourceIdentity"]["nonTestChanges"]==[] and [c["id"] for c in q["checks"]]==["GE-APP-001","GE-REP-001"] and all(c["result"]=="passed" for c in q["checks"]),"wrong prior actual setup checks")
  req(p["currentTest"]["source"]==PARENT and p["currentTest"]["tree"]==TREE and p["currentTest"]["scenario"]==scenario and p["currentTest"]["run"]==FAILED_RUN and p["currentTest"]["attempt"]==1 and p["historicalBuild"]["artifact"]["artifactId"]==PRODUCER and p["historicalBuild"]["artifact"]["sha256"]==PRODUCER_SHA and p["historicalBuild"]["binarySha256"]==BINARY and p["caseResultsReused"] is False and p["signedReleaseClaim"] is False,"wrong failed immutable producer")
  root=n["fixtureRoot"];req(re.fullmatch(r"/home/runner/work/_temp/ge-native-e2e\.[A-Za-z0-9]+",root) and n["result"]=="failed" and n["childExitCode"]==1 and n["networkBefore"]==n["networkAfter"] and n["parentNetns"]!=n["privateNetns"] and n["parentMountns"]!=n["privateMountns"] and n["loopbackOnly"] is True and n["noNonLoopbackRoutes"] is True and n["credentialEnvironmentAllowlistOnly"] is True and n["noNewPrivileges"] is True and n["capabilitiesDropped"] is True and n["defaultRoute"] is False,"wrong failed actual isolation")
  common={"binary":root+"/gitdesktop","fixtureRoot":root,"pid":pid,"sha256":BINARY,"start":start}
  req(json.loads(z.read(f"shadow-launch-{pid}-{start}.json"))==common and json.loads(z.read(f"shadow-exec-{pid}-{start}.json"))=={**common,"actualProcExe":True,"exactProfile":True,"uid":n["uid"]},"wrong prior actual native owner")
  req("shadow-cleanup.json" not in names and not any(x.startswith("native-int003-") for x in names),"prior completed proof must not replay")
  error=q["error"]
  if category=="canonical-pid-type":
   req(f"+   parentPid: {pid}," in error and f"-   parentPid: '{pid}'," in error and f"parentStart: '{start}'" in error and root+"/gitdesktop" in error,"wrong exact PID comparator failure")
  else:req(error=="Timed out: actual native Research CLI start","wrong prior Research failure")
 return {"scenario":scenario,"priorJob":job,"priorArtifact":artifact,"archiveSha256":digest,"category":category,"postActionProofMissing":True,"caseAdmitted":False}
def failed_live():
 allowed={f"actions/runs/{FAILED_RUN}"}
 for job,artifact,*_ in FAILED.values():allowed.update({f"actions/jobs/{job}",f"actions/artifacts/{artifact}",f"actions/artifacts/{artifact}/zip"})
 def get(route):
  req(route in allowed,"unexpected failed read-only GET")
  env={k:v for k,v in os.environ.items() if k not in ("GH_DEBUG","DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
  result=subprocess.run(["gh","api","--method","GET",f"repos/{REPO}/{route}"],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120)
  req(result.returncode==0 and len(result.stdout)<4*1024*1024,"failed gap receipt unavailable")
  return result.stdout
 run=json.loads(get(f"actions/runs/{FAILED_RUN}"))
 req(run["id"]==FAILED_RUN and run["head_sha"]==PARENT and run["head_branch"]==BRANCH and run["repository"]["id"]==run["head_repository"]["id"]==RID and run["run_attempt"]==1 and run["event"]=="workflow_dispatch" and run["status"]=="completed" and run["conclusion"]=="failure","wrong exact previous failed run")
 rows=[]
 for scenario,(job,artifact,size,digest,*_) in FAILED.items():
  j=json.loads(get(f"actions/jobs/{job}"));a=json.loads(get(f"actions/artifacts/{artifact}"))
  req(j["id"]==job and j["run_id"]==FAILED_RUN and j["head_sha"]==PARENT and j["name"]==f"NON-ADMISSION native WebDriver functional E2E ({scenario})" and j["status"]=="completed" and j["conclusion"]=="failure","wrong exact failed native job")
  steps={s["name"]:s["conclusion"] for s in j["steps"]}
  req(steps.get("Authenticate immutable prior raw binary and current frozen test source, no build")=="success" and steps.get("Actual isolated INT003 distinct missing subcheck only")=="failure","wrong exact failed native phase")
  req(a["id"]==artifact and a["size_in_bytes"]==size and a["digest"]=="sha256:"+digest and not a["expired"] and a["workflow_run"]["id"]==FAILED_RUN and a["workflow_run"]["head_sha"]==PARENT and a["workflow_run"]["repository_id"]==RID and a["name"]==f"nonadmission-frozen-native-functional-{scenario}-{FAILED_RUN}-attempt-1","wrong exact failed archive metadata")
  rows.append(failed_raw(get(f"actions/artifacts/{artifact}/zip"),scenario))
 return {"priorFailedGapRows":rows,"noPreviousInt003WholeCaseProof":True}
def scope(env,phase):
 exact_context(env,phase)
 head=rev("rev-parse","HEAD")
 req(head==env["GITHUB_SHA"]==env["GITHUB_WORKFLOW_SHA"] and rev("show","-s","--format=%P",head)==PARENT and rev("rev-parse",PARENT+"^{tree}")==TREE,"wrong exact parent/source")
 req(rev("rev-parse",MASTER+"^{tree}")==MASTER_TREE and rev("rev-parse",BASE+"^{tree}")==BASE_TREE,"wrong frozen or reviewed historical ledger")
 # Exact source identity across the full frozen ancestry, not new product.
 ident=json.loads(subprocess.check_output(["node","scripts/e2e-source-identity.mjs"],cwd=ROOT,timeout=30))
 req(ident=={"sourceSha":head,"sourceTree":rev("rev-parse","HEAD^{tree}"),"baselineSha":BASE,"baselineTree":BASE_TREE,"checkedBase":BASE,"sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[],"releaseVerified":False},"wrong exact frozen identity")
 paths=rev("diff","--name-only","--no-renames",PARENT,head).splitlines()
 req(len(paths)==len(set(paths)) and set(paths)==set(PINS)|{SELF} and not rev("status","--porcelain","--untracked-files=all"),"wrong exact candidate paths/checkout")
 git("diff","--check",PARENT,head)
 for name in paths:
  p=ROOT/name;raw=git("show",head+":"+name)
  req(p.resolve(strict=True)==p and p.is_file() and not p.is_symlink() and p.read_bytes()==raw,"wrong exact source file")
  if name==SELF:continue
  if name==WF:
   self_sha=sha((ROOT/SELF).read_bytes()).encode();req(raw.count(self_sha)==2,"wrong reciprocal scope pins");raw=raw.replace(self_sha,MARKER)
  req(sha(raw)==PINS[name],"wrong reviewed source bytes")
 for name in ("src","src-tauri","pnpm-lock.yaml","package.json"):
  req(rev("rev-parse",head+":"+name)==rev("rev-parse",PARENT+":"+name),"product/build source changed")
 catalog=json.loads(git("show",MASTER+":test/e2e/catalog/cases.json"))
 ledger=json.loads(git("show",MASTER+":test/e2e/catalog/historical-native.json"))
 rows=[c for c in catalog["cases"] if c["id"]=="GE-INT-003"]
 req(len(rows)==1 and {"level":"native","platform":"linux"} in rows[0]["required_matrix"] and not any(x["level"]=="native" and x["platform"]=="linux" and x.get("conclusion")=="passed" for x in rows[0]["verified_results"]) and not any(x["id"]=="GE-INT-003" and x["platform"]=="linux" for x in ledger["verifiedResults"]),"case already admitted or absent")
 return {"phase":phase,"source":head,"tree":ident["sourceTree"],"case":"GE-INT-003","independentGapRowsOnly":True,"caseAdmitted":False,"appBuild":False,"historicalProducer":17968088513}
if __name__=="__main__":
 req(sys.argv[1:] in (["scope"],["row"]),"wrong guard phase")
 result=scope(os.environ,sys.argv[1]);
 if sys.argv[1]=="scope":result.update(prior_live());result.update(failed_live())
 print(json.dumps(result,sort_keys=True))
