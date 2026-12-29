"""Exact frozen Linux SEC002 cumulative network-gap route, no admission/build."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";RID=1460836179;OWNER=1191872
BRANCH="test/e2e-native-functional-frozen";REF="refs/heads/"+BRANCH
BASE="b3e74bd5b7114032ab01d62e8f6cd547ebddbd0f";TREE="a92f9c0e6508723749d029fcef3ae7e903c399b8"
FAILED_PARENT="f72728f30f575651340451b77548c7bab2cf3268";FAILED_TREE="af231ac9fbb9e87b4bb0a5ca92bd1164a95dc217"
FAILED_RUN=52483701622;FAILED_JOB=162364620740
PRIOR_HEAD="8293521f41191dad54faecc152bf8aa1d4967093";PRIOR_TREE="61ed97825fc8ce1e0a90ad80a434b1101210e5f9";PRIOR_RUN=52445287496;PRIOR_JOB=162238174183;PRIOR_ART=18112044085;PRIOR_BYTES=215658
PRIOR_SHA="f3285aac70c2fd8c5bdb3c718a1271a46bacf57d86fd259446a540180e15ce8d"
PRODUCER_ART=17968088513;PRODUCER_SHA="c40f2b440d369fcffeba85e34cc214976c5f8345c9eaff2916678048671d74b9"
BINARY="70541d7ff8c40bed9642b51774f4081c245ade5788bb10bb95daddcec2853779"
WF=".github/workflows/e2e-regression.yml";SELF="scripts/e2e-native-security-network-scope.py"
MARKER=b"__SEC002_SCOPE_SHA__";PINS={'.github/workflows/e2e-regression.yml': 'effe525a4c91101ebed98cd1e6fa0cbc5fd01754b4d21952dde77fc64cc836d4', 'scripts/e2e-native-forge-security-clipboard.mjs': 'd7aa5ffe3eaedb5e925a4a69a891bacff6360fabee72e101db790ce022e9d930', 'scripts/e2e-native-forge-security-clipboard.test.mjs': '4a01b99b3bae4514e879cc33a60f76fe7afb040b9873d1b2ec2db93e6c4e9c78', 'scripts/e2e-native-forge-gui.mjs': '3de7269e075982e13fccc02f1e8be076b45bb401c561af0070400aef2c132e28', 'scripts/e2e-native-linux-frozen.sh': 'ed61ca931590316b8db88d45948346be41da74038ca34e5ebf9a5a5c7dc24d98', 'scripts/e2e-native-network-namespace.py': 'a2b7e722db9e5fe2faf746def27cd8d4810d2543d1e8c021b41bdf0db13db57b', 'scripts/e2e-native-network-namespace.test.py': '6dee83bc50850388b1d81fda23338e1c41db35f4cef5dd63828d69218bb8d333', 'scripts/e2e-native-forge-gui-display.sh': 'a519bf94306ff89540871a65dd93f775348d4b8cd4b1a09f095fed56e7e02558', 'scripts/e2e-native-security-network-scope.test.py': '0c4507a08d698f4ca2ee937cbefd1a14e92afb6a6430c551ee110b13bf3178f3'}
def req(x,m):
 if not x:raise ValueError(m)
def sha(x):return hashlib.sha256(x).hexdigest()
def git(*args):return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=25)
def rev(*args):return git(*args).decode().strip()
def source(env):
 req(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("RUNNER_OS")=="Linux" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(RID) and env.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER) and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_RUN_ATTEMPT")=="1" and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WF+"@"+REF,"wrong exact hosted SEC002 route")
 e=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes())
 req(e.get("ref") in (REF,BRANCH) and e["repository"]["id"]==RID and e["repository"]["owner"]["id"]==OWNER and e["repository"]["full_name"]==REPO and e["inputs"]=={"profile":"daily"},"wrong actual owner/dispatch profile")
 head=rev("rev-parse","HEAD");req(head==env["GITHUB_SHA"]==env["GITHUB_WORKFLOW_SHA"] and rev("show","-s","--format=%P",head)==FAILED_PARENT and rev("rev-parse",FAILED_PARENT+"^{tree}")==FAILED_TREE and rev("show","-s","--format=%P",FAILED_PARENT)==BASE and rev("rev-parse",BASE+"^{tree}")==TREE,"wrong exact correction ancestry")
 req(rev("rev-parse",PRIOR_HEAD+"^{tree}")==PRIOR_TREE,"wrong historical raw source")
 req(set(rev("diff","--name-only","--no-renames",FAILED_PARENT,head).splitlines())=={WF,"scripts/e2e-native-sec002-network-scope.py","scripts/e2e-native-sec002-network-scope.test.py",SELF,"scripts/e2e-native-security-network-scope.test.py"},"wrong exact pre-native control rename")
 ident=json.loads(subprocess.check_output(["node","scripts/e2e-source-identity.mjs"],cwd=ROOT,timeout=30));req(ident=={"sourceSha":head,"sourceTree":rev("rev-parse","HEAD^{tree}"),"baselineSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","baselineTree":"bdaa0a50a89c8b4f76e02c0655bef056438c1043","checkedBase":"12e765ef63790bd41900bcd0164e088ae2a8b520","sourceRelation":"exact-product-test-only-delta","productEquivalent":True,"nonTestChanges":[],"releaseVerified":False},"generic frozen product identity must be exact before acquisition")
 paths=set(rev("diff","--name-only","--no-renames",BASE,head).splitlines());req(paths==set(PINS)|{SELF} and not rev("status","--porcelain","--untracked-files=all"),"wrong exact source roster or dirty checkout")
 self_sha=sha((ROOT/SELF).read_bytes())
 for p in paths:
  data=(ROOT/p).read_bytes();oid=hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()
  req(rev("ls-tree",head,"--",p)=="100644 blob "+oid+"\t"+p,"wrong exact source bytes/mode")
  if p==SELF:continue
  if p==WF:
   req(data.count(self_sha.encode())==2,"wrong reciprocal scope checksums");data=data.replace(self_sha.encode(),MARKER)
  req(sha(data)==PINS[p],"wrong reviewed source SHA")
 git("diff","--check",BASE,head)
 # Existing immutable consumer source remains byte-identical to the actual prior source.
 req(rev("rev-parse",head+":scripts/e2e-native-frozen-reuse.py")==rev("rev-parse",BASE+":scripts/e2e-native-frozen-reuse.py"),"changed historical build consumer")
 return {"source":head,"tree":rev("rev-parse","HEAD^{tree}"),"networkGapOnly":True,"historicalProducer":PRODUCER_ART,"appBuild":False,"historicalInstrumented":True,"genericSourceIdentityVerified":True,"priorCorrectionParent":FAILED_PARENT,"caseAdmitted":False}
def prior_raw(raw):
 req(len(raw)==PRIOR_BYTES and sha(raw)==PRIOR_SHA,"wrong exact prior raw")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  req(len(z.namelist())==len(set(z.namelist()))==16 and sum(x.file_size for x in z.infolist())<4*1024*1024 and z.testzip() is None,"wrong prior archive")
  q=json.loads(z.read("forge-gui-evidence.json"));p=json.loads(z.read("frozen-build-frozen-provenance.json"));n=json.loads(z.read("network-isolation.json"));cleanup=json.loads(z.read("shadow-cleanup.json"))
  req(q["sourceSha"]==PRIOR_HEAD and q["sourceTree"]==PRIOR_TREE and q["githubRunId"]==str(PRIOR_RUN) and q["scenario"]=="forge-gui-security-clipboard" and q["outcome"]=="subchecks-passed" and q["caseAdmitted"] is False and q["realAccountUsed"] is False and q["remoteWrites"] is False and q["localGitUnchanged"] is True,"wrong prior actual partial result")
  rows=[x for x in q["checks"] if x["caseId"]=="GE-SEC-002"]
  req(rows==[{"caseId":"GE-SEC-002","name":"actual unapproved loopback clipboard destinations produce zero observed TCP connections","result":"passed","details":{"privateLoopbackListener":True,"independentReachabilityBeforeAfter":True,"deniedTcpConnections":0,"partialCase":True}}],"wrong prior sampled result")
  req(p["historicalBuild"]["artifact"]["artifactId"]==PRODUCER_ART and p["historicalBuild"]["artifact"]["sha256"]==PRODUCER_SHA and p["historicalBuild"]["binarySha256"]==q["applicationSha256"]==BINARY and p["caseResultsReused"] is False and p["signedReleaseClaim"] is False and n["result"]=="passed" and n["childExitCode"]==0 and n["loopbackOnly"] is True and n["noNonLoopbackRoutes"] is True and n["networkBefore"]==n["networkAfter"] and cleanup=={"removedExactFixture":True,"childExitCode":0},"wrong prior actual provenance/isolation")
 return {"priorArtifact":PRIOR_ART,"priorArchiveSha256":PRIOR_SHA,"sampledCounterEvidenceOnly":True,"continuousCumulativeCounterUnverified":True}
def get(path):
 req(path in (f"actions/runs/{PRIOR_RUN}",f"actions/jobs/{PRIOR_JOB}",f"actions/artifacts/{PRIOR_ART}",f"actions/artifacts/{PRIOR_ART}/zip",f"actions/runs/{FAILED_RUN}",f"actions/jobs/{FAILED_JOB}",f"actions/runs/{FAILED_RUN}/artifacts"),"unexpected GET")
 env={k:v for k,v in os.environ.items() if k not in ("DEBUG","GH_DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
 p=subprocess.run(["gh","api","--method","GET",f"repos/{REPO}/{path}"],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120)
 req(p.returncode==0 and len(p.stdout)<4*1024*1024,"prior read-only GET unavailable");return p.stdout
def prior_live():
 r=json.loads(get(f"actions/runs/{PRIOR_RUN}"));j=json.loads(get(f"actions/jobs/{PRIOR_JOB}"));a=json.loads(get(f"actions/artifacts/{PRIOR_ART}"))
 req(r["id"]==PRIOR_RUN and r["head_sha"]==PRIOR_HEAD and r["head_branch"]==BRANCH and r["repository"]["id"]==r["head_repository"]["id"]==RID and r["run_attempt"]==1 and r["event"]=="workflow_dispatch" and r["status"]=="completed","wrong prior actual source run")
 req(j["id"]==PRIOR_JOB and j["run_id"]==PRIOR_RUN and j["head_sha"]==PRIOR_HEAD and j["status"]=="completed" and j["conclusion"]=="success" and any(x["name"]=="Verify exact coordinated Linux row and actual isolated native journey" and x["conclusion"]=="success" for x in j["steps"]),"wrong prior actual network job")
 req(a["id"]==PRIOR_ART and a["size_in_bytes"]==PRIOR_BYTES and a["digest"]=="sha256:"+PRIOR_SHA and not a["expired"] and a["workflow_run"]["id"]==PRIOR_RUN and a["workflow_run"]["head_sha"]==PRIOR_HEAD and a["workflow_run"]["repository_id"]==RID,"wrong prior raw metadata")
 return prior_raw(get(f"actions/artifacts/{PRIOR_ART}/zip"))
def prior_blocked(r,j,a):
 req(r["id"]==FAILED_RUN and r["head_sha"]==FAILED_PARENT and r["head_branch"]==BRANCH and r["repository"]["id"]==r["head_repository"]["id"]==RID and r["run_attempt"]==1 and r["event"]=="workflow_dispatch" and r["status"]=="completed" and r["conclusion"]=="failure","wrong prior actual pre-native correction run")
 req(j["id"]==FAILED_JOB and j["run_id"]==FAILED_RUN and j["head_sha"]==FAILED_PARENT and j["status"]=="completed" and j["conclusion"]=="failure","wrong prior actual blocked job")
 for label,status in (("Authenticate immutable prior raw binary and current frozen test source, no build","failure"),("Actual isolated SEC002 cumulative network subcheck only","skipped")):
  steps=[x for x in j["steps"] if x["name"]==label];req(len(steps)==1 and steps[0]["status"]=="completed" and steps[0]["conclusion"]==status,"prior actual native boundary differs")
 req(a["total_count"]==0 and a["artifacts"]==[],"prior run has unexpected raw artifact")
 return {"source":FAILED_PARENT,"tree":FAILED_TREE,"run":FAILED_RUN,"job":FAILED_JOB,"failedBeforeAppNative":True,"rawArtifactProduced":False}
def prior_blocked_live():
 return prior_blocked(*(json.loads(get(path)) for path in (f"actions/runs/{FAILED_RUN}",f"actions/jobs/{FAILED_JOB}",f"actions/runs/{FAILED_RUN}/artifacts")))
if __name__=="__main__":
 req(sys.argv[1:] in (["scope"],["row"]),"wrong fixed route operation")
 result=source(os.environ)
 if sys.argv[1]=="scope":
  req(os.environ.get("GH_TOKEN"),"wrong prior proof job");result["prior"]=prior_live();result["priorBlocked"]=prior_blocked_live()
 else:
  req(os.environ.get("GE_NATIVE_SECURITY_PHASE")=="network" and os.environ.get("GE_NATIVE_SCENARIO")=="forge-gui-security-clipboard" and os.environ.get("GE_NATIVE_CASE_ROW")=="sec002-network" and not os.environ.get("GH_TOKEN") and not os.environ.get("GITHUB_TOKEN"),"wrong exact isolated network row")
 print(json.dumps(result,sort_keys=True))
