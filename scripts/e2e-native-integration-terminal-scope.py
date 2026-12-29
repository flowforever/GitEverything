"""Exact immutable frozen Linux INT003 gaps candidate; test-only, no admission."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
REPO="flowforever/GitEverything";RID=1460836179;OWNER=1191872
BRANCH="test/e2e-native-functional-frozen";REF="refs/heads/"+BRANCH
PARENT="72f4b2b2d0e24bcfaeddfb1c5b8157d40fd635bb";TREE="a1783fa1a053fc17b97a4873def3990303859f21"
MASTER="b3eb50b17c378b52a8b91d6db27099b4c30776d2";MASTER_TREE="e3d728aa93669a54b650834ac68864eea24f4298"
BASE="12e765ef63790bd41900bcd0164e088ae2a8b520";BASE_TREE="bdaa0a50a89c8b4f76e02c0655bef056438c1043"
WF=".github/workflows/e2e-regression.yml";SELF="scripts/e2e-native-integration-terminal-scope.py"
MARKER=b"__INT003_SCOPE_SHA__";PINS={'.github/workflows/e2e-regression.yml': '8f29d1310f725322d6273f477d51e70747ea8e3927e3ee94b7b7514c5faa5dce', 'scripts/e2e-native-frozen-reuse.py': '9de0015a28aa8cf78d06d4189001d1c69b14c0543bd29c3e85f7b923a91da6d8', 'scripts/e2e-native-linux-frozen.sh': '02980aebdc19d8dcde71ead9b0aa21bc78e852bd94e40d59452ae6ca1f96b7e1', 'scripts/e2e-native-linux.mjs': 'fc59ddfcac7717c2b3eae792424d81e8aad8c1797b3700c7ac109d2f413b15f5', 'scripts/e2e-native-supplemental.mjs': '04f1223d1b34e25b9cb1b9eee3d818544d34198147f641c77c80b222587d2602', 'scripts/e2e-native-supplemental.test.mjs': '8265de11bf71f35aa8c9737bb4b69c60e151c55e2b8e9fdb249cd64f0bc157a2', 'scripts/e2e-native-network-namespace.py': '82e1e22ec33d6d72ad9990b1a9fd3827a628c788f605a3b181062892906f8e47', 'scripts/e2e-native-integration-terminal.mjs': '6b9266b7065c74e9dc48074f6f824f6f92129d54dc7b3614b25fe2ed0d66d4e8', 'scripts/e2e-native-integration-terminal.test.mjs': 'f02789fd1699b3d24e16ae343c3302b28c42e857e4d114650a58cc6afd8d06c2', 'scripts/e2e-native-integration-terminal-scope.test.py': 'e797076c4fc392bc208484716b8533cb95c72a9b4d0ec10010dc33f2890e7f45', 'scripts/e2e-native-linux-display.sh': '9ee88c92e0d2440594b784b25473807b1b6155a5dbbd016c59e8cb1d23f78b6d', 'scripts/e2e-native-integration-agent.mjs': 'bb1339ee6d1b4146c0754d06eb8e1b9ddaf28f6cd2c65ad74612453c9e4ac909', 'scripts/e2e-native-integration-agent.test.mjs': 'ad6b91ca28dfe650f5c944d308088af248002da38bce2583406fec993bd9fceb', 'scripts/e2e-native-integration-agent-fixture.py': '176fac367c166d43d2de351284edd3394d1b5c84f4901e019864e1a606c5abc7', 'scripts/e2e-native-integration-agent-fixture.test.py': 'ef71e0e32871efee2450963fa5d3f06e0f4edc3416da8c95138a677b6ce33c4a'}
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
 if sys.argv[1]=="scope":result.update(prior_live())
 print(json.dumps(result,sort_keys=True))
