"""Exact failed Windows diagnostic Save only, immutable historical test image."""
import hashlib,io,json,os,pathlib,re,subprocess,sys,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";RID=1460836179;OWNER=1191872
BRANCH="test/e2e-native-functional-frozen-windows-retry";REF="refs/heads/"+BRANCH
BASE="8c660d96cc0f91a37042f5a8c95480c99da7c9a0";TREE="8abcbc8410ee8962ee6527de70edb85623d96556"
WF=".github/workflows/e2e-regression.yml";SELF="scripts/e2e-native-windows-diagnostic-save-scope.py"
MARKER=b"__EXACT_SAVE_SCOPE_SHA__";PINS={'.github/workflows/e2e-regression.yml': 'd63452f30110a91601fa994e84619275eda25c747a9bcf008204cbab8637c3bb', 'scripts/e2e-native-diagnostic-save-windows.ps1': '60d9d1d0a5d7ef66445f5816f4a79a78241bd5d45e2766245b581d9035b04087', 'scripts/e2e-native-diagnostic-save-windows.test.mjs': '11f720d7c94818d05e44dee39fab4dd8aaecee1b81bc02c79dcb87ad8295fea0', 'scripts/e2e-native-windows.mjs': '7ba2ce836d96c8b4892767eb61e897c0bb67c9dfe2627a7b88c8daf811334ada', 'scripts/e2e-native-diagnostics-privacy.mjs': '55135f2cadafce91bac09634d1b9811bc59b279b20cc6ccdf41d38eb0fe8cb55', 'scripts/e2e-native-diagnostics-export.mjs': 'b8be7247bf6fed3e1014d9a762772fc9ca8c23a2d752f574d9fe30b20dee78d2', 'scripts/e2e-native-diagnostics-export.test.mjs': 'f499b90bbcd920b24c57740b2a2d8b34c98cd37e6847a2374b71e108a39908a4', 'scripts/e2e-native-windows-diagnostic-save-scope.test.py': '069b3ebc2ba2c6e14b3786be25d52b88de4ca7a02ef223acd74881e6d63d2294'}
PRIOR_RUN=52449166787;PRIOR_JOB=162250957810;PRIOR_ART=18114853262;PRIOR_BYTES=317058;PRIOR_SHA="9c9ef508a06a473752d5e70687530f170a0ec8f7d43067bebee0b6154cbfeceb"
PRODUCER={"artifactId":17978790862,"attempt":1,"binarySha256":"cf056fa4bb7f0815376585847ff4e2e02315fc60af6494b797da86d5739dcfb0","jobId":161141641911,"manifestSha256":"3d3ec8165feb5b5262e88021cb7a57db834a63724ddf5ba5c18d74e1de50f1af","mode":"reuse","run":52113413746,"sha256":"1871653bbc9e05e03fc8a0ece8bb063d632bbb9f9b5e71e0e58d70b79fcca7c0","size":30897227,"source":"edf4e6300d27e44cb114235b9b1c8c244c596a01","tree":"6241a5b773eac06eed6c8af057de7a0e91a7e32b"}
def req(v,msg):
 if not v:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def git(*a):return subprocess.check_output(["git","-C",str(ROOT),*a],timeout=60)
def rev(*a):return git(*a).decode().strip()
def source(env):
 req(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")==str(RID) and env.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER) and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_RUN_ATTEMPT")=="1" and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WF+"@"+REF,"wrong exact hosted Save-only route")
 event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_bytes());req(event["ref"] in (BRANCH,REF) and event["inputs"]=={"profile":"daily"} and event["repository"]["id"]==RID and event["repository"]["owner"]["id"]==OWNER,"wrong Save-only event")
 head=rev("rev-parse","HEAD");req(head==env["GITHUB_SHA"]==env["GITHUB_WORKFLOW_SHA"] and rev("show","-s","--format=%P",head)==BASE and rev("rev-parse",BASE+"^{tree}")==TREE,"wrong exact correction ancestry")
 paths=set(rev("diff","--name-only","--no-renames",BASE,head).splitlines());req(paths==set(PINS)|{SELF} and not rev("status","--porcelain","--untracked-files=all"),"wrong exact Save source roster or dirty checkout")
 own=(ROOT/SELF).read_bytes();self_sha=sha(own)
 for p in paths:
  data=git("show",head+":"+p);path=ROOT/p
  req(path.is_file() and not path.is_symlink() and path.resolve()==path and path.read_bytes()==data and rev("ls-tree",head,"--",p)=="100644 blob "+hashlib.sha1(b"blob "+str(len(data)).encode()+b"\0"+data).hexdigest()+"\t"+p,"wrong exact source bytes/mode")
  if p==SELF:continue
  if p==WF:
   marker=self_sha.encode();req(data.count(marker)==2,"wrong reciprocal scope checksums");data=data.replace(marker,MARKER)
  req(sha(data)==PINS[p],"wrong reviewed source SHA")
 req(json.loads((ROOT/"test/e2e/native/frozen-desktop-build-pins.json").read_bytes())["windows"]==PRODUCER,"wrong immutable Windows producer")
 git("diff","--check",BASE,head)
 return {"source":head,"tree":rev("rev-parse","HEAD^{tree}"),"saveOnly":True,"historicalProducer":PRODUCER["artifactId"],"appBuild":False,"historicalInstrumented":True,"caseAdmitted":False}
def prior_raw(raw):
 req(len(raw)==PRIOR_BYTES and sha(raw)==PRIOR_SHA,"wrong exact prior raw")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  req(len(z.namelist())==len(set(z.namelist()))==24 and sum(x.file_size for x in z.infolist())<4*1024*1024 and z.testzip() is None,"wrong prior archive")
  q=json.loads(z.read("native-case-evidence.json"));pin=json.loads(z.read("frozen-desktop-reuse-pin.json"));prov=json.loads(z.read("frozen-desktop-provenance.json"))
  req(q["sourceSha"]==BASE and q["sourceTree"]==TREE and q["platform"]=="windows" and q["scenario"]=="desktop-diagnostics-export" and q["outcome"]=="failed" and q["githubRunId"]==str(PRIOR_RUN) and "Timed out: unique exact default filename Edit" in q["error"],"wrong exact failed Save boundary")
  rows=[x for x in q["checks"] if x["id"]=="GE-NAT-007"]
  req(rows==[{"id":"GE-NAT-007","name":"actual native custom range inclusive boundary and 30-day retention fixture","details":{"realNativeBackend":True,"exactCustomRange":True,"exactRetentionRows":True,"partialCase":True},"result":"passed"}] and pin==PRODUCER and prov["caseResultsReused"] is False and prov["signedReleaseClaim"] is False,"wrong prior retained range/retention or producer")
 return {"priorRun":PRIOR_RUN,"priorJob":PRIOR_JOB,"priorArtifact":PRIOR_ART,"priorArchiveSha256":PRIOR_SHA,"rangeRetentionPreviouslyPassed":True,"saveSucceeded":False}
def get(path):
 req(path in (f"actions/runs/{PRIOR_RUN}",f"actions/jobs/{PRIOR_JOB}",f"actions/artifacts/{PRIOR_ART}",f"actions/artifacts/{PRIOR_ART}/zip"),"unexpected GET")
 env={k:v for k,v in os.environ.items() if k not in ("DEBUG","GH_DEBUG")};env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
 p=subprocess.run(["gh","api","--method","GET",f"repos/{REPO}/{path}"],stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120)
 req(p.returncode==0 and len(p.stdout)<4*1024*1024,"prior read-only GET unavailable");return p.stdout
def prior_live():
 r=json.loads(get(f"actions/runs/{PRIOR_RUN}"));j=json.loads(get(f"actions/jobs/{PRIOR_JOB}"));a=json.loads(get(f"actions/artifacts/{PRIOR_ART}"))
 req(r["id"]==PRIOR_RUN and r["head_sha"]==BASE and r["head_branch"]==BRANCH and r["repository"]["id"]==r["head_repository"]["id"]==RID and r["run_attempt"]==1 and r["event"]=="workflow_dispatch" and r["status"]=="completed" and r["conclusion"]=="failure","wrong actual failed source run")
 req(j["id"]==PRIOR_JOB and j["run_id"]==PRIOR_RUN and j["head_sha"]==BASE and j["name"]=="NON-ADMISSION native WebDriver functional E2E (windows / desktop-diagnostics-export)" and j["status"]=="completed" and j["conclusion"]=="failure" and any(x["name"]=="Actual immutable native WebDriver application in fresh private profile" and x["conclusion"]=="failure" for x in j["steps"]),"wrong actual failed scenario")
 req(a["id"]==PRIOR_ART and a["size_in_bytes"]==PRIOR_BYTES and a["digest"]=="sha256:"+PRIOR_SHA and not a["expired"] and a["workflow_run"]["id"]==PRIOR_RUN and a["workflow_run"]["head_sha"]==BASE and a["workflow_run"]["repository_id"]==RID,"wrong prior artifact metadata")
 return prior_raw(get(f"actions/artifacts/{PRIOR_ART}/zip"))
if __name__=="__main__":
 req(sys.argv[1:] in (["scope"],["row"]),"wrong fixed scope operation")
 result=source(os.environ)
 if sys.argv[1]=="scope":
  req(os.environ.get("RUNNER_OS")=="Linux" and os.environ.get("GH_TOKEN"),"wrong prior proof job");result["prior"]=prior_live()
 else:
  req(os.environ.get("RUNNER_OS")=="Windows" and os.environ.get("GE_NATIVE_DIAGNOSTIC_SAVE_ONLY")=="1" and os.environ.get("GE_FROZEN_DESKTOP_SCENARIO")=="desktop-diagnostics-export" and os.environ.get("GE_WIN_NATIVE_BUILD_ONCE")=="true" and not os.environ.get("GH_TOKEN"),"wrong exact native Save consumer")
 print(json.dumps(result,sort_keys=True))
