"""Exact V7 current-product evidence retention for a single test-import-only successor.
No app, driver, package build, release, launch, or historical admission.
"""
import contextlib,hashlib,importlib.util,json,os,pathlib,re,selectors,stat,subprocess,sys,tempfile,time,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything"; REPO_ID=1460836179; OWNER=1191872; PR=380
BRANCH="fix/mr-close-reopen-selection-retention"; BASE="e8bbc5c983421d96f52da8076fc903ea77e4402c"
OLD_HEAD="47b85579cc170c0932b02409cdd92df1eb5ddd08"; OLD_PARENT="0d162e04bfd5efac0c48f8fc817c6cf3ad287dc7"
OLD_SOURCE="70072f20e7290b45b2196c8e273547212b9d658d"; OLD_TREE="21eaf800770ddc2695283ce17c9cd9e896dc22cf"
PRODUCT_TREE="0145f2598e7d4ed070bbf3323fba34459c7ed897"
DAILY_RUN=52659722116; FRONT_RUN=52659722220
V8_HEAD="b657fd7ea4cce7d536779adc21c33c116e93f33e";V8_SOURCE="d1c7be097040a1d36b1b3efd9175ff7df0de81c4";V8_TREE="0d32ef33c74771064107b1396bcf71a7464e43a0"
V8_DAILY=52672472539;V8_FRONT=52672472577
CATALOG_TEST="scripts/e2e-historical-proof-scope.test.py";CATALOG_SHA="791d751c28694289cc2dea0e551a1c7b0585e35868630e9c7f535daa93b19eeb"
DAILY=".github/workflows/e2e-regression.yml"; FRONT=".github/workflows/frontend.yml"
SCRIPT="scripts/e2e-pr380-v7-test-only-retention.py"; TEST="scripts/e2e-pr380-v7-test-only-retention.test.py"
CHANGED_TEST="src/test/mr-refresh-retained-comparison.test.tsx"
OLD_TEST="737a8cdbe1fcd215052a3352cb32d789eee49152"; NEW_TEST="7d991fa351bba444555981615413829812057b59"
NEW_TEST_SHA="80ce3542a4e70f55ef85c383a930543bb43493fd0595cadb9c18aa1fdde691f1"
FROM=b'import { DetachedReviewWindow } from "@/features/review-windows/DetachedReviewWindow";\nimport { closedReviewRevisionStamp } from "@/features/review-windows/closed-selection";'
TO=b'import { closedReviewRevisionStamp } from "@/features/review-windows/closed-selection";\nimport { DetachedReviewWindow } from "@/features/review-windows/DetachedReviewWindow";'
MAC_HELPER="scripts/e2e-current-native-macos-seal.py";MAC_TEST="scripts/e2e-current-native-macos-seal.test.py";MAC_SHELL="scripts/e2e-native-macos-sealed.sh"
MAC_PINS={MAC_HELPER:"3958846f5e29196e07743158ebcef2c22319cf1bd323b5fc204bd7eb15cbb3bd",MAC_TEST:"68f4bb83fda037e8ba37def087f01b48fda27c4b0ea9318bb6e4a943a5e35dff",MAC_SHELL:"4a8b29c9ea2086e9e10912d3ed7de72ae2ab22a25cd65a78813b4bb2d0156406"}
DIRECT_V8={DAILY,FRONT,SCRIPT,TEST,CHANGED_TEST,MAC_HELPER,MAC_TEST,MAC_SHELL}
DIRECT={DAILY,FRONT,SCRIPT,TEST,MAC_HELPER,CATALOG_TEST}
AUDIT="scripts/e2e-historical-proof-primitives.py"; AUDIT_SHA="8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a"
OLD_HELPER="scripts/e2e-pr380-successor-retention.py"; OLD_HELPER_SHA="440cfd709c0d584a3dbbb59ddb312f7eed57f832ac1d467258832b41a376946e"
TARGET="scripts/e2e-pr380-fresh-native-target.py"; TARGET_SHA="69bdbae9ece005e60b4c008d812018f69721ebb942df9d9cb8cd902f6f132ba4"
TEST_SHA="dd8f4181095467f445bd63c3bb1bdc310e425d5ce9a8bec140cde21b4ef1376e"; DAILY_NORMAL="dce3068e93842b90e134419ec07f3b07a32c083a710e3d182bfb9090499fcf2f"; FRONT_NORMAL="9f8093bc69d167d0d2e98919b248486b3ab101416670e3c9dba4e0f21dece80f"
OID=re.compile(r"[0-9a-f]{40}\Z")
def need(v,msg):
 if not v:raise ValueError(msg)
def sha(v):return hashlib.sha256(v).hexdigest()
def git(*args):
 env={k:v for k,v in os.environ.items() if not k.startswith("GIT_") and k not in ("GH_TOKEN","GITHUB_TOKEN","GLAB_TOKEN","GITLAB_TOKEN")}
 return subprocess.check_output(["git","-c","core.fsmonitor=false","-C",str(ROOT),*args],env=env,timeout=60)
def commit(ref):
 need(OID.fullmatch(ref),"wrong exact commit ID")
 lines=git("cat-file","-p",ref).split(b"\n\n",1)[0].splitlines()
 t=[x[5:].decode("ascii") for x in lines if x.startswith(b"tree ")];p=[x[7:].decode("ascii") for x in lines if x.startswith(b"parent ")]
 need(git("cat-file","-t",ref).strip()==b"commit" and len(t)==1 and all(OID.fullmatch(x) for x in t+p),"wrong raw commit headers")
 return (ref,t[0],p)
def entries(ref):
 out={}
 for row in git("ls-tree","-rz",ref).split(b"\0")[:-1]:
  meta,path=row.split(b"\t",1);mode,kind,oid=meta.decode("ascii").split();p=path.decode("utf8")
  need(mode in ("100644","100755","120000","160000") and kind in ("blob","commit") and OID.fullmatch(oid) and p not in out,"wrong tree row")
  out[p]=(mode,oid)
 return out
def exact_event(e,event,mode):
 need(mode in ("daily","frontend") and e.get("GITHUB_JOB")==("successor_retention" if mode=="daily" else "pr380_frontend_retention"),"wrong exact gate job")
 need(e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_EVENT_NAME")=="pull_request" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and e.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER) and e.get("GITHUB_HEAD_REF")==BRANCH and e.get("GITHUB_BASE_REF")=="master" and e.get("GITHUB_REF")=="refs/pull/380/merge" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong exact V8 workflow identity")
 p=event["pull_request"];r=event["repository"]
 need(event["number"]==p["number"]==PR and r["id"]==REPO_ID and r["full_name"]==REPO and r["owner"]["id"]==OWNER and p["head"]["repo"]["id"]==p["base"]["repo"]["id"]==REPO_ID and p["head"]["repo"]["full_name"]==p["base"]["repo"]["full_name"]==REPO and p["head"]["repo"]["owner"]["id"]==p["base"]["repo"]["owner"]["id"]==OWNER and p["head"]["ref"]==BRANCH and p["base"]["ref"]=="master" and p["base"]["sha"]==BASE,"wrong exact V8 PR event")
 need(not any(e.get(k) for k in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","GLAB_TOKEN","GITLAB_TOKEN","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")),"ambient provider/signing forbidden")
 h=p["head"]["sha"];s=e["GITHUB_SHA"]
 need(OID.fullmatch(h) and OID.fullmatch(s) and h not in (OLD_HEAD,V8_HEAD),"wrong exact successor")
 return h,s
def exact_delta(old,new,tested,old_bytes,new_bytes):
 need(new==tested,"new actual head and tested trees differ")
 changed={p for p in old.keys()|new.keys() if old.get(p)!=new.get(p)}
 need(changed==DIRECT_V8 and all(p in new and new[p][0]=="100644" for p in DIRECT_V8),"wrong exact test-only direct scope")
 need(old[CHANGED_TEST]==("100644",OLD_TEST) and new[CHANGED_TEST]==("100644",NEW_TEST) and old_bytes.count(FROM)==1 and old_bytes.replace(FROM,TO)==new_bytes and sha(new_bytes)==NEW_TEST_SHA,"not the exact import-only correction")
 return changed
def exact_successor_delta(old,new,tested):
 need(new==tested,"new V9 head and tested trees differ")
 changed={p for p in old.keys()|new.keys() if old.get(p)!=new.get(p)}
 need(changed==DIRECT and all(p in new and new[p][0]=="100644" for p in DIRECT),"wrong exact V9 test-control-only direct scope")
 return changed
def checked_module(name,path,pin):
 p=ROOT/path;need(p.resolve(strict=True)==p and sha(p.read_bytes())==pin,"wrong exact reviewed helper "+path)
 spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def normalized(raw,own):
 need(raw.count(own)==1,"wrong exact reciprocal control occurrence")
 return sha(raw.replace(own,b"__V9_GUARD_SHA__"))
def check_source(e,event,mode):
 h,s=exact_event(e,event,mode)
 try:git("cat-file","-e",OLD_SOURCE+"^{commit}")
 except subprocess.CalledProcessError:git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",OLD_SOURCE)
 need(commit(OLD_HEAD)==(OLD_HEAD,OLD_TREE,[OLD_PARENT]) and commit(OLD_SOURCE)==(OLD_SOURCE,OLD_TREE,[BASE,OLD_HEAD]),"wrong exact V7 prior source")
 try:git("cat-file","-e",V8_SOURCE+"^{commit}")
 except subprocess.CalledProcessError:git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",V8_SOURCE)
 need(commit(V8_HEAD)==(V8_HEAD,V8_TREE,[OLD_HEAD]) and commit(V8_SOURCE)==(V8_SOURCE,V8_TREE,[BASE,V8_HEAD]),"wrong exact prior V8 ancestry")
 hc=commit(h);need(hc[2]==[V8_HEAD] and commit(s)==(s,hc[1],[BASE,h]) and git("rev-parse","HEAD").decode().strip()==s,"wrong exact V8 checkout raw ancestry")
 old=entries(OLD_HEAD);need(old==entries(OLD_SOURCE),"prior actual V7 source tree differs")
 prior=entries(V8_HEAD);need(prior==entries(V8_SOURCE),"prior actual V8 tree differs")
 new=entries(h)
 old_bytes=git("show",OLD_HEAD+":"+CHANGED_TEST);new_bytes=git("show",V8_HEAD+":"+CHANGED_TEST)
 exact_delta(old,prior,entries(V8_SOURCE),old_bytes,new_bytes)
 changed=exact_successor_delta(prior,new,entries(s))
 need(new[CHANGED_TEST]==prior[CHANGED_TEST] and git("show",h+":"+CHANGED_TEST)==new_bytes,"wrong retained V8 corrected regression")
 need(not git("status","--porcelain","--untracked-files=all").strip() and not git("status","--porcelain","--ignored","--untracked-files=normal").strip(),"unexpected dirty/ignored scope")
 for p in changed:
  path=ROOT/p;need(path.resolve(strict=True)==path and path.read_bytes()==git("show",h+":"+p),"wrong exact current path")
 need(sha((ROOT/TEST).read_bytes())==TEST_SHA and sha((ROOT/CATALOG_TEST).read_bytes())==CATALOG_SHA and all(sha((ROOT/p).read_bytes())==h for p,h in MAC_PINS.items()),"wrong exact scope test/Mac test infrastructure")
 own=sha((ROOT/SCRIPT).read_bytes()).encode()
 need(normalized((ROOT/DAILY).read_bytes(),own)==DAILY_NORMAL and normalized((ROOT/FRONT).read_bytes(),own)==FRONT_NORMAL,"wrong exact reciprocal workflows")
 return {"head":h,"source":s,"tree":hc[1],"base":BASE,"priorHead":OLD_HEAD,"priorSource":OLD_SOURCE,"priorTree":OLD_TREE,"v8Head":V8_HEAD,"v8Source":V8_SOURCE,"v8Tree":V8_TREE,"priorProductFixTree":PRODUCT_TREE,"sourceDelta":sorted(changed),"productInputsUnchanged":True,"freshBuild":False,"freshNativeLaunch":False,"historicalAdmission":False,"productionRelease":False}
def context(run):return {"run":run,"attempt":1,"head":V8_HEAD if run in (V8_DAILY,V8_FRONT) else OLD_HEAD,"source":V8_SOURCE if run in (V8_DAILY,V8_FRONT) else OLD_SOURCE}
def verify_run(get,run,path,result):
 r=json.loads(get("actions/runs/"+str(run)))
 need((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"].split("@")[0],r["status"],r["conclusion"])==(run,1,context(run)["head"],BRANCH,"pull_request",path,"completed",result) and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact V7 terminal run")
 return r
def jobs(get,api,run,expected,logs,log_pins):
 rows=api.listed(get,f"actions/runs/{run}/attempts/1/jobs","jobs")
 need(len(rows)==len(expected) and {j["id"] for j in rows}==set(expected),"wrong exact V7 terminal job roster")
 out={}
 for j in rows:
  jid=j["id"];name,result=expected[jid]
  need((j["name"],j["status"],j["conclusion"],j["run_id"],j["run_attempt"])==(name,"completed",result,run,1),"wrong exact V7 job status")
  if result=="skipped":need(not j["steps"],"unexpected skipped job execution");continue
  api.validate_job(j,name,context(run),success=result=="success")
  if run==DAILY_RUN and jid==162964867572:
   need((name,result,j["head_sha"],j["started_at"],j["completed_at"])==("native-macos","failure",OLD_HEAD,"2026-12-30T02:04:44Z","2026-12-30T02:51:45Z"),"wrong exact prior failed Mac Native metadata")
   # Canonical old job log storage is unavailable. Never infer a cause or
   # admit any prior Mac Native success; actual live artifact roster below
   # must prove no old native seal. Only exact Mac-only recovery is allowed.
   out[name]=(j,None);continue
  raw=logs(f"actions/jobs/{jid}/logs").replace(b"\r\n",b"\n")
  size,digest=log_pins[jid]
  pin64(digest)
  need(len(raw)==size and sha(raw)==digest,"wrong exact V7 canonical job log: "+name)
  out[name]=(j,raw)
 return out
def step(j,name,result):
 a=[s for s in j["steps"] if s["name"]==name]
 need(len(a)==1 and a[0]["status"]=="completed" and a[0]["conclusion"]==result,"wrong exact V7 step: "+name)
def verify_v7_frontend(get,api,logs,old):
 verify_run(get,FRONT_RUN,FRONT,"failure")
 expected={162964717880:("pr380_frontend_retention","success"),162964872737:("checks","failure"),162964872791:("vitest (1)","success"),162964872859:("vitest (2)","success"),162968468355:("build","failure")}
 pins={162964717880:(94045,"073677f3d172bbe3ca96cf1973b436661efe1f125ff8180dcb405595cdc2226c"),162964872737:(219807,"9ead4cea906c96344499ba6b854a7cd6c529baa136680106cc034f2bc9eefac3"),162964872791:(654846,"cb7114e914a4654a9df59b646be10e6e613b0f840c82adaef5a562a7e7e7228d"),162964872859:(387213,"68982c76b7c2d0d603e17e4a4d5d0386074839b429881f6f8dd78d36d24086a1"),162968468355:(16641,"7770cccd1d0e773bdcc5a439961bc1c49bf804e732ae99ad46e5f0cb691a66ef")}
 j=jobs(get,api,FRONT_RUN,expected,logs,pins)
 return verify_front_steps(j,old)
V8_FRONT_EXPECTED={163006802301:("pr380_frontend_retention","success"),163006966111:("checks","success"),163006966140:("vitest (1)","success"),163006966183:("vitest (2)","success"),163007431558:("build","success")}
V8_FRONT_LOG_PINS={163006802301:(96344,"1f27bc869efb9be93750c1415fd1bd105549adeea460d06844e828a9991aceaa"),163006966111:(89216,"99539df9d58db0e45f25a86c7e8e8814a75f1e2401ac6e77a1a5ddb08764e529"),163006966140:(17459,"cd4067cf3a9ce26824a526be980f6e99383cdfd4a89ac4965135b72cd085a292"),163006966183:(17458,"32020c390bc5f7ece66b5a7d0fafb9edabe78c5f2a098864dddf4a6903314048"),163007431558:(16496,"723f363d9da01d89e6cfc175baa25caff5a4c7a6c056c3a559997154a61d8e9c")}
V8_FRONT_RECEIPT=(18206629796,855,"774ce6b196852351ae46994b74aa7172678c9e8d259ca499657ab3285d93d2ac",1)
V8_FRONT_MEMBER="8e1338e53abb807b435433d754a3fcca66abd4fd8ea086ebca2f9303195e61de"
V8_DAILY_EXPECTED={163006802837:("successor_retention","failure"),163006803156:("proof_scope","success"),163007042112:("retained-mr-readiness","failure"),163007042659:("packaged-windows","skipped"),163007042853:("contract","skipped"),163007043071:("native-macos-seal","skipped"),163007043182:("renderer","skipped"),163007043308:("native-windows","skipped"),163007043405:("packaged-linux","skipped"),163007043469:("native-linux","skipped"),163007043568:("packaged-macos","skipped"),163007044134:("native-macos","skipped"),163007044171:("baseline-readiness","skipped")}
V8_DAILY_LOG_PINS={163006802837:(95847,"eae75a2f04582f86fe107124b5a73669921c39a27ea9be49f5c50a74737542e3"),163006803156:(93853,"e14ffc3add36557506f1036bbe2d8186f511c9a6b85f66fe1b03c5bca6a5437c"),163007042112:(4611,"468d10666022335be02ad97b4f87b4df31e534558966dab539b1841cd0f6bd45")}
def verify_frontend(get,api,logs,old,opener=None):
 prior=verify_v7_frontend(get,api,logs,old)
 verify_run(get,V8_FRONT,FRONT,"success");j=jobs(get,api,V8_FRONT,V8_FRONT_EXPECTED,logs,V8_FRONT_LOG_PINS)
 for _,log in j.values():old.checkout_log(log,V8_SOURCE)
 gate,log=j["pr380_frontend_retention"]
 for n in ("Authenticate exact V7 successful frontend prefix and Vitest shards","Require exact authenticated retained frontend prerequisites","Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9"):step(gate,n,"success")
 a=api.listed(get,f"actions/runs/{V8_FRONT}/artifacts","artifacts");need({r["id"] for r in a}=={V8_FRONT_RECEIPT[0]},"wrong exact V8 frontend artifact roster")
 with bind_archive(get,api,old,a,log,V8_FRONT_RECEIPT,f"pr380-v7-test-only-frontend-retention-{V8_FRONT}",opener or stream_archive,run=V8_FRONT) as z:
  name="pr380-v7-test-only-frontend-retention.json";need(z.namelist()==[name],"wrong exact V8 frontend receipt roster");r=member(z,name,V8_FRONT_MEMBER)
  scope={"base":BASE,"freshBuild":False,"freshNativeLaunch":False,"head":V8_HEAD,"historicalAdmission":False,"priorHead":OLD_HEAD,"priorProductFixTree":PRODUCT_TREE,"priorSource":OLD_SOURCE,"priorTree":OLD_TREE,"productInputsUnchanged":True,"productionRelease":False,"source":V8_SOURCE,"sourceDelta":sorted(DIRECT_V8),"tree":V8_TREE}
  need(r=={"prior":prior,"scope":scope},"wrong exact V8 frontend receipt")
 checks,clog=j["checks"]
 for n in ("Install dependencies","Record exact authenticated V7 frontend prefix, not fresh execution","Fresh focused corrected MR renderer test","Lint and format check","Node suites needing node_modules (enforced)"):step(checks,n,"success")
 for n in ("Test fork stable release rules in both dispatch modes","Typecheck and bundle","Validate modal geometry in Chrome","Validate desktop, repository and review geometry in Chrome","Retain synthetic visual checks"):step(checks,n,"skipped")
 plain=re.sub(r"\x1b\[[0-9;]*m","",clog.decode("utf8","strict"))
 need(re.search(r"\bTests\s+1 passed\s+\(1\)",plain) is not None and plain.count("Checked 1516 files in ")==1 and plain.count("No fixes applied.")==1 and all(plain.count(v)==1 for v in ("ℹ tests 477","ℹ pass 477","ℹ fail 0")),"wrong actual completed V8 focused/lint/Node totals")
 for n,priorjob,shard in (("vitest (1)",162964872791,1),("vitest (2)",162964872859,2)):
  job,log=j[n];step(job,"Component tests (Vitest)","skipped");step(job,"Record exact authenticated V7 Vitest shard, not fresh execution","success")
  row=json.dumps({"retained":True,"freshExecution":False,"priorRun":FRONT_RUN,"priorJob":priorjob,"shard":shard},separators=(",",":")).encode();need(log.count(row)==2,"wrong exact V8 retained shard proof")
 step(j["build"][0],"Require every frontend job to succeed","success");need("checks=success" in j["build"][1].decode("utf8","strict"),"wrong actual completed V8 frontend aggregate")
 return {"frontend_retained":True,"checks_prefix":True,"vitest1":True,"vitest2":True,"frontend_complete":True,"priorFrontendRun":V8_FRONT,"priorReceiptSha256":V8_FRONT_MEMBER,"priorV7":prior,"freshRegression":False,"freshLint":False,"freshNode":False,"historicalAdmission":False}
def verify_v8_daily_boundary(get,api,logs,old):
 verify_run(get,V8_DAILY,DAILY,"failure");j=jobs(get,api,V8_DAILY,V8_DAILY_EXPECTED,logs,V8_DAILY_LOG_PINS)
 need(not api.listed(get,f"actions/runs/{V8_DAILY}/artifacts","artifacts"),"unexpected V8 actual Native seal or other artifact")
 for name in ("successor_retention","proof_scope"):old.checkout_log(j[name][1],V8_SOURCE)
 failure=j["successor_retention"][1].decode("utf8","strict")
 need(failure.count("ValueError: wrong exact old evidence member")==1 and "r=member(z,name,digest);report_common" in failure,"wrong actual V8 failed pre-build boundary")
def verify_front_steps(j,old):
 for _,raw in j.values():old.checkout_log(raw,OLD_SOURCE)
 checks,raw=j["checks"];s=raw.decode("utf-8","strict")
 for name in ("Run actions/checkout@v7","Install pnpm","Install Node","Test fork stable release rules in both dispatch modes","Install dependencies","Typecheck and bundle","Validate modal geometry in Chrome","Validate desktop, repository and review geometry in Chrome","Retain synthetic visual checks"):step(checks,name,"success")
 step(checks,"Lint and format check","failure");step(checks,"Node suites needing node_modules (enforced)","skipped")
 need(s.count("##[error]Sort these imports.")==1 and s.count("Found 1 error.")==1 and "src/test/mr-refresh-retained-comparison.test.tsx:2:1 assist/source/organizeImports" in s,"wrong exact import-only lint failure")
 for name,count in (("vitest (1)",2938),("vitest (2)",2834)):
  job,raw=j[name];step(job,"Component tests (Vitest)","success")
  log=raw.decode("utf8","strict");plain=re.sub(r"\x1b\[[0-9;]*m","",log)
  need(re.search(r"\bTests\s+"+str(count)+r" passed\s+\("+str(count)+r"\)",plain) is not None,"wrong exact completed old shard count")
 need("checks=failure" in j["build"][1].decode("utf8","strict"),"wrong exact old failed aggregate")
 return {"frontend_retained":True,"checks_prefix":True,"vitest1":True,"vitest2":True,"priorFrontendRun":FRONT_RUN,"oldShardTests":[2938,2834],"priorFailure":"exact test import ordering only","pendingFresh":["lint","node-suites","corrected-regression"]}
@contextlib.contextmanager
def stream_archive(pin):
 aid,size,digest,count=pin
 need(type(aid) is int and type(size) is int and 0<size<=256*1024*1024 and re.fullmatch(r"[0-9a-f]{64}",digest),"wrong exact archive pin")
 env={k:v for k,v in os.environ.items() if k not in ("GH_DEBUG","DEBUG")}
 env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
 tmp=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)
 with tempfile.TemporaryFile(dir=tmp) as handle:
  p=subprocess.Popen(["gh","api","--method","GET",f"repos/{REPO}/actions/artifacts/{aid}/zip"],stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,env=env)
  h=hashlib.sha256();n=0;deadline=time.monotonic()+180
  try:
   with selectors.DefaultSelector() as sel:
    sel.register(p.stdout,selectors.EVENT_READ)
    while True:
     timeout=deadline-time.monotonic();need(timeout>0 and sel.select(timeout),"old archive GET timed out")
     b=os.read(p.stdout.fileno(),min(1024*1024,size+1-n))
     if not b:break
     n+=len(b);need(n<=size,"old archive exceeded exact pinned length");h.update(b);handle.write(b)
   need(p.wait(timeout=max(1,deadline-time.monotonic()))==0 and n==size and h.hexdigest()==digest,"old exact archive bytes differ")
  finally:
   if p.poll() is None:p.kill();p.wait()
   p.stdout.close()
  handle.seek(0)
  with zipfile.ZipFile(handle) as z:
   rows=z.infolist();need(len(rows)==len(set(z.namelist()))==count and sum(x.file_size for x in rows)<=512*1024*1024 and all(not x.is_dir() and not stat.S_ISLNK(x.external_attr>>16) and not pathlib.PurePosixPath(x.filename).is_absolute() and ".." not in pathlib.PurePosixPath(x.filename).parts and "\\" not in x.filename for x in rows) and z.testzip() is None,"unsafe old exact archive/CRC")
   yield z
def member(z,name,expected=None):
 data=z.read(name)
 if expected is not None:
  pin64(expected);need(sha(data)==expected,"wrong exact old evidence member")
 return json.loads(data)
def file_sha(z,name):
 with z.open(name) as f:return hashlib.file_digest(f,"sha256").hexdigest()
def bind_archive(get,api,old,artifacts,log,pin,name,opener,run=DAILY_RUN):
 aid,size,digest,count=pin
 a=api.exact_one(artifacts,name,"old exact artifact");b=json.loads(get(f"actions/artifacts/{aid}"))
 info={"artifactId":aid,"metadataSize":size,"sha256":digest,"name":name}
 need(api.validate_artifact(a,name,context(run))==api.validate_artifact(b,name,context(run))==info and a["workflow_run"]["head_repository_id"]==b["workflow_run"]["head_repository_id"]==REPO_ID,"wrong old exact artifact metadata")
 old.upload(log,name,aid,size,digest)
 return opener(pin)
# Exact prior terminal V7 job/artifact pins. Native Mac failed without log or artifact; no prior native Mac credit.
DAILY_EXPECTED={162964719087:("proof_scope","success"),162964719351:("successor_retention","success"),162964867330:("native-linux","success"),162964867338:("renderer","success"),162964867347:("packaged-macos","success"),162964867374:("packaged-linux","success"),162964867403:("packaged-windows","success"),162964867422:("native-windows","success"),162964867572:("native-macos","failure"),162964867589:("contract","success"),162995934163:("retained-mr-readiness","failure"),162995936289:("baseline-readiness","skipped")}
DAILY_LOG_PINS={162964719087:(93451,"7dee770f96126bcd5f0c456e35c1a16e02ea14b3b4ee4249ef9ced48555d8172"),162964719351:(94677,"f7eb7cde39801c495c5c322f37c6ce9e48408be21fe7a7a1004587200aa84102"),162964867338:(110779,"5742ac11bb42c0f03639568f9d84de9a22ec79df7dac81e76e52ea89db18f151"),162964867374:(503382,"6570f855944c4592dcc1d5072cdaab1300f1a69ba586f1cf9526d788ee33dfc5"),162964867403:(225655,"8e128f4ff07bb95a6adfd906bb49e5e2a63629846aa424503ddc030079fd15f0"),162964867422:(257291,"f9c5985e1b1bf673c0e62192fd19475b04d997434639d6e73bcb40587b49a2a4"),162964867589:(107764,"fb1c324a774a4ac3ee31d8a7b19c5c687dd46cbf287c157cd2d3f81b05d9da06"),162964867330:(485952,"52f0fb507974e3f76e412e0fbc2a5852e1f519c9422352114757ad498e74dd88"),162964867347:(243149,"418c685a49663e2a167c2115716689e6e976202c1f635daa04cf83e7041aa688"),162995934163:(3337,"bc679b5b3bd80fa1c314c38381d86405429de4abb5e7318fea8708de08caa88b")}
DAILY_ARTIFACTS={"contract":{"zip":[18204336277,276690,"b4773d30bec4300fca8f658b275db387a031d1e573b4afb5fd6122ded2cd0c45",3],"case":"d4d34ba0265d2cd53ea1405176afe5a48c42f2270ddaf4e3dcf0e90e3bd6f0ab","vitest":"26a339d052464156da7973456554cdb5428ba0f03af7bdfe883cfac7f6264e1e"},"renderer":{"zip":[18202419092,15458633,"9c168a009a23b36d8acbd36261308e8bc6996b8010e404fbb0ac8c51b6c0ebef",120],"report":"2ac08bb5226d6d98fd2d30a65214d47ae635dc04ed36768d736a2425beb5b5e6","browser":"5c4d7ebd2323b6a3bb4a096b29b2576e9b2cc977a55cfe1df7a563524a621e1c","coverage":"2e0a1d3f4ee3c372450a1049d40fc27e645b1c710b5714fefc58404e620bd98f","performance":"4317f4d1435e4aec1222cf28810f9f06a415cda1c20d7afa087c08cc5d1f7405"},"native-linux":{"zip":[18204121061,1422359,"117ee113317f164e3aea7d86ea3b7362f777cd341b28bcac7b7dcaf5cc181792",43],"reports":{"native-case-evidence.json":["806fdc5d01699edc5568e16cc8290886ef80e423cff599d4e6859e5eb5fa75ee",19]}},"native-windows":{"zip":[18203513974,1226262,"dfeee19191b3ad12ee1ef3704687a4d2ffe8f4265b55a1477c9d6a8e7435112f",43],"reports":{"native-case-evidence.json":["afa8d5a3f83885260fbe8d0e9ebdc30dc50d679d1b5f5e23ea66bdec2d240ea8",19]}},"normal":[18204081796,31397770,"af653fd0057bd034ed9686a2b4fcfb8de3e8c4ce35f09f6a1b081e2d736631a7",4],"audit":[18203997005,1048,"d3e26e83751150770fb4dc72ff1621f1ee9fd3be9a70e5576c7dc9ed42d888f8",2],"mr":[18204111013,804756,"f672fa41006d223814daf4c21ddc93eb03656e4e2fbdb073d2f20b1f7ad85ea4",18],"packaged-linux":{"name":"GitDesktop-Flowforever-linux-x86_64.AppImage","checks":3,"sealed":[18203541609,105649169,"434addc62d09d42976b8af430db532d788e356e3561ed6d39b1facb442126e13",6],"consumer":[18204006283,905875,"b836ebe7988896381693aea75138acb17878c70c6a2cd7e2ac8e45b121f80154",42],"pair":"ca75ccff6a77bc36b89d38795a58f35f22c0656df67cf23b09dc07dd7d9e9ad1","source":"bd83ddc6e770dc91c21d9d135a6e6c9ce43e0f5a51fcdc3e49eeeafd08ff4792","consumerReport":"c2a3a1b82cf1cd78ac83d84bdbb4fb99205a6304b1d2dc0db5693278b8b32762"},"packaged-windows":{"name":"GitDesktop-Flowforever-windows-x86_64.exe","checks":5,"sealed":[18203722407,20716210,"a91c405cd67f70a3837e011caec124efc9cfc2b26aba4aec3444ba761946935f",6],"consumer":[18203892175,132301,"3225842bd5b70b2c08d333f40915d73345b897cb86ce52aff264948f5e15e6f1",19],"pair":"eb3464292d2d18d3cccc368aae84b557a9fa1acf02f0f5f98f67ede5f411265e","source":"7f9032e13972dfe65894fee85ab51883469103f1e8c917fd290ba3906701d217","consumerReport":"9156189c14a3c56a06abd5788dbb0edfcd0ab85d823d7a43be64e03ad386f4f6"},"packaged-macos":{"name":"GitDesktop-Flowforever-macos-universal.dmg","checks":3,"sealed":[18207580010,54484259,"9e0c8b37309e35b0885a0434f7f65606404e8df359f16a870478e428c00a9e2a",6],"consumer":[18207655675,346428,"3b01dbfdeb08c5e6d950e7a64ea4600a6ed8c4134c5bb86423565910df590e6e",30],"pair":"62c562d3a5f6391d763cf4393a6bb64843cf2d5a013a5799cc5a14f1f9020430","source":"a67449c3719f1b77f2ca52ec9c1cfbf42d7a94ac71b632f93ba2d69e5f604f4f","consumerReport":"f3d4218a3e7f9533b5cf49ce891628994456e929b43ca9ab5bceeee788715225"},"allIds":[18202419092,18203513974,18203541609,18203722407,18203892175,18203997005,18204006283,18204081796,18204111013,18204121061,18204336277,18207580010,18207655675]}
def report_common(r,platform,layer,outcome):
 need(r["schemaVersion"]==1 and r["platform"]==platform and r["layer"]==layer and r["githubRunId"]==str(DAILY_RUN) and r["sourceSha"]==OLD_SOURCE and r["outcome"]==outcome,"wrong exact prior current report scope")
 if layer!="packaged-pr-candidate":need(r["sourceTree"]==OLD_TREE,"wrong exact prior report tree")
 else:need("sourceTree" not in r or r["sourceTree"]==OLD_TREE,"wrong exact prior package report tree")
def passed_checks(r,n):
 need(len(r["checks"])==n and all(x["result"]=="passed" for x in r["checks"]),"wrong exact prior successful check roster")
def verify_contract(z,pins):
 r=member(z,"contract-case-evidence.json",pins["case"]);v=member(z,"vitest-report.json",pins["vitest"])
 need(r["schemaVersion"]==1 and r["platform"]=="linux" and r["profile"]=="all-contract" and r["githubRunId"]==str(DAILY_RUN) and r["sourceSha"]==OLD_SOURCE and r["sourceTree"]==OLD_TREE and r["outcome"]=="passed" and r["exitCode"]==0 and r["reportSha256"]==pins["vitest"] and len(r["cases"])==85 and all(x["result"]=="subchecks-passed" for x in r["cases"]),"wrong exact prior contract proof")
 need(v["success"] is True and v["numTotalTests"]==v["numPassedTests"]==5772 and v["numFailedTests"]==0 and v["numTotalTestSuites"]==v["numPassedTestSuites"]==1198 and v["numFailedTestSuites"]==0,"wrong exact prior contract test totals")
 return {"cases":85,"tests":5772}
def verify_renderer(z,pins):
 r=member(z,"renderer-case-evidence.json",pins["report"]);report_common(r,"linux","renderer-e2e","subchecks-passed");passed_checks(r,188)
 need(file_sha(z,"browser-suite-result.json")==pins["browser"] and file_sha(z,"coverage-inventory.json")==pins["coverage"] and file_sha(z,"renderer-performance-baseline.json")==pins["performance"],"wrong exact prior renderer supplements")
 return {"checks":188}
def verify_native(z,platform,pins):
 need({n for n in z.namelist() if n.endswith("case-evidence.json")}==set(pins),"wrong exact native report roster")
 total=0
 for name,(digest,count) in pins.items():
  r=member(z,name,digest);report_common(r,platform,"native","subchecks-passed");passed_checks(r,count)
  need(all(isinstance(x["details"],dict) for x in r["checks"]),"wrong exact native check details")
  identity=r["sourceIdentity"];need(identity["sourceSha"]==OLD_SOURCE and identity["sourceTree"]==OLD_TREE and identity["productEquivalent"] is False and identity["releaseVerified"] is False,"wrong exact native source scope")
  if platform=="macos":
   need(r["phase"]==("fresh" if "fresh" in name else "seeded") and r["runtimeMacDataStoreIdentityApplied"] is True and r["instrumentation"]==member(z,"test-instrumentation.json") and r["instrumentation"]["sourceSha"]==OLD_SOURCE and r["instrumentation"]["existingPackageIdentitiesUnchanged"] is True,"wrong exact Mac native instrumentation")
  total+=count
 need(total==19,"wrong exact total native check roster")
 return {"checks":total}
def verify_seal(z):
 need(set(z.namelist())=={"manifest.json","gitdesktop","tauri-driver","test-config.json"} and all(stat.S_IMODE(x.external_attr>>16)==0o400 and stat.S_ISREG(x.external_attr>>16) and x.create_system==3 for x in z.infolist()),"wrong exact sealed native roster/modes")
 manifest=member(z,"manifest.json","c209bb8569cb66e989f79e4f085007b6dc0deaa067edc2842360628d6722c308")
 source={"attempt":1,"base":BASE,"prHead":OLD_HEAD,"prNumber":380,"productFixTree":PRODUCT_TREE,"repository":REPO,"run":DAILY_RUN,"sourceSha":OLD_SOURCE,"sourceTree":OLD_TREE}
 need(manifest["source"]==source and manifest["schemaVersion"]==1 and manifest["historicalAdmission"] is False and manifest["productionPackage"] is False and manifest["runtime"]["dpkgRosterSha256"]=="b133a57fc05f3a9f4e93ac9ec797a50f75072690ac4c6e2554ec3a2d48898156","wrong exact actual fresh native seal source")
 for name,p in manifest["files"].items():
  need(z.getinfo(name).file_size==p["size"] and file_sha(z,name)==p["sha256"],"wrong exact sealed native payload")
  if name!="test-config.json":
   with z.open(name) as f:b=f.read(20)
   need(b[:6]==b"\x7fELF\x02\x01" and b[18:20]==b"\x3e\x00","wrong exact sealed Linux x64 ELF")
 return manifest
def verify_mr(z,manifest,target):
 names=("current-forward-source-identity.json","forge-gui-evidence.json","current-normal-retained-post-stage.json","network-isolation.json","forge-host-isolation-summary.json","shadow-process-summary.json","current-forward-cleanup.json")
 rows={n:member(z,n,"bd8752e53fb375746730df2eb471c4e00b71ab48e660513fca5082e9ddcf3680" if n=="forge-gui-evidence.json" else None) for n in names}
 launches=rows["shadow-process-summary.json"]["launches"];need(len(launches)==1,"wrong actual prior MR process count")
 pid=launches[0]["pid"];start=launches[0]["start"];need(type(pid) is int and re.fullmatch(r"\d+",start),"wrong prior MR process identity")
 name=f"shadow-exec-{pid}-{start}.json";need(sorted(n for n in z.namelist() if n.startswith("shadow-exec-"))==[name],"wrong prior MR actual exe evidence")
 rows["actual-proc-exec"]=member(z,name)
 source=manifest["source"];upload={"artifactId":18204081796,"artifactDigest":"af653fd0057bd034ed9686a2b4fcfb8de3e8c4ce35f09f6a1b081e2d736631a7","artifactName":f"e2e-current-linux-native-product-retained-{DAILY_RUN}-attempt-1","manifestSha256":"c209bb8569cb66e989f79e4f085007b6dc0deaa067edc2842360628d6722c308","source":source}
 e={"GE_FRESH_PRODUCT":"true","GITHUB_SHA":OLD_SOURCE,"GE_FRESH_CURRENT_TREE":OLD_TREE,"GE_FRESH_CURRENT_HEAD":OLD_HEAD,"GE_FRESH_CURRENT_BASE":BASE,"GE_FRESH_CURRENT_SOURCE":OLD_SOURCE,"GITHUB_RUN_ID":str(DAILY_RUN),"GE_FIXTURE_SOURCE_SHA":"a62ff1473607a696074cd23cd2a4099f352b6467","GE_FIXTURE_SOURCE_TREE":"298eba729d93322a706f3436aea9733b0d0fb717","GE_CURRENT_PRODUCT_MANIFEST_SHA256":upload["manifestSha256"],"GE_CURRENT_PRODUCT_ARTIFACT_ID":str(upload["artifactId"]),"GE_CURRENT_PRODUCT_ARTIFACT_DIGEST":upload["artifactDigest"]}
 out=target.verify_target(e,rows,source,upload,{n:manifest["files"][n] for n in ("gitdesktop","tauri-driver")})
 need(out["nativeLaunch"] is True and out["nativeLaunchCount"]==1 and out["freshBuild"] is True and out["historicalAdmission"] is False,"wrong exact prior affirmative MR proof")
 return {"priorTarget":out,"freshNativeLaunch":False}
def verify_package(sealed,consumer,slot,pins):
 name=pins["name"];need(set(sealed.namelist())=={name,name+".sig","source.json","config.json","pr-candidate-pair.json","candidate.key.pub"},"wrong exact old package sealed roster")
 pair=member(sealed,"pr-candidate-pair.json",pins["pair"]);source=member(sealed,"source.json",pins["source"])
 r=member(consumer,f"packaged-{slot}-evidence.json",pins["consumerReport"])
 need(r["schemaVersion"]==1 and r["platform"]==slot and r["layer"]=="packaged-pr-candidate" and r["githubRunId"]==str(DAILY_RUN) and r["sourceSha"]==OLD_SOURCE and ("sourceTree" not in r or r["sourceTree"]==OLD_TREE),"wrong exact prior installed package source")
 if slot=="windows":need(r["outcome"]=="subchecks-passed","wrong exact Windows package result")
 else:need("outcome" not in r,"wrong exact Linux/Mac package report schema")
 passed_checks(r,pins["checks"])
 common={"sourceSha":OLD_SOURCE,"sourceTree":OLD_TREE,"headSha":OLD_HEAD,"baseSha":BASE,"prNumber":380,"runId":str(DAILY_RUN),"attempt":"1","job":"packaged-"+slot,"platform":slot,"releaseVerified":False,"stableUpdaterContinuity":False,"caseAdmitted":False}
 need(all(pair[k]==source[k]==v for k,v in common.items()) and pair==member(consumer,"pr-candidate-pair.json",pins["pair"])==r["packagePair"]["pair"] and r["packagePair"]["candidate"] is True,"wrong exact prior package pair/source")
 need(pair["candidateAsset"]=={"name":name,"bytes":sealed.getinfo(name).file_size,"sha256":file_sha(sealed,name),"signatureSha256":file_sha(sealed,name+".sig")},"wrong exact prior package payload digest")
 need(pair["signing"]=={"oldStableSignatureVerified":True,"ephemeralCandidateSignatureVerified":True,"candidatePublicKeySha256":file_sha(sealed,"candidate.key.pub"),"candidateConfigSha256":file_sha(sealed,"config.json")} and source["configDigest"]==file_sha(sealed,"config.json"),"wrong exact prior package signature/config receipt")
 profiles=[member(consumer,"profile-preservation-"+x+".json") for x in ("old","upgrade","rollback")]
 need(all(sum(v is True for v in p.values())==7 for p in profiles) and len({p["sessionSha256"] for p in profiles})==1,"wrong exact old installed profile preservation")
 return {"checks":pins["checks"],"freshPackageBuild":False,"freshConsumer":False}
def verify_daily(get,api,logs,old,target,opener=stream_archive):
 verify_v8_daily_boundary(get,api,logs,old)
 verify_run(get,DAILY_RUN,DAILY,"failure")
 j=jobs(get,api,DAILY_RUN,DAILY_EXPECTED,logs,DAILY_LOG_PINS)
 artifacts=api.listed(get,f"actions/runs/{DAILY_RUN}/artifacts","artifacts")
 need({a["id"] for a in artifacts}==set(DAILY_ARTIFACTS["allIds"]),"wrong exact prior Daily live artifact roster")
 for name,(job,log) in j.items():
  if name not in ("retained-mr-readiness","native-macos"):old.checkout_log(log,OLD_SOURCE)
 for key in ("proof_scope","successor_retention"):need(j[key][0]["conclusion"]=="success","wrong exact prior source gate")
 need(j["native-macos"][0]["conclusion"]=="failure" and j["native-macos"][1] is None and j["retained-mr-readiness"][0]["conclusion"]=="failure" and not any("native-macos" in a["name"] for a in artifacts),"wrong exact prior missing Mac Native evidence")
 ready=j["retained-mr-readiness"][1].decode("utf8","strict")
 for field in ("SCOPE_RESULT","FRESH_SCOPE_RESULT","CONTRACT_RESULT","RENDERER_RESULT","NATIVE_LINUX_RESULT","NATIVE_WINDOWS_RESULT","PACKAGE_LINUX_RESULT","PACKAGE_WINDOWS_RESULT","PACKAGE_MACOS_RESULT"):need(ready.count("  "+field+": success")==1,"wrong exact prior readiness status")
 need(ready.count("  NATIVE_MACOS_RESULT: failure")==1 and ready.count("  MR_CLOSE_VERIFIED: true")==1 and ready.count("  FRESH_PRODUCT: true")==1,"wrong exact prior readiness failure boundary")
 for slot in ("contract","renderer","native-linux","native-windows","packaged-linux","packaged-windows","packaged-macos"):need(j[slot][0]["conclusion"]=="success","wrong exact previous required slot")
 def raw(slot,pin,name):return bind_archive(get,api,old,artifacts,j[slot][1],pin,name,opener)
 info={}
 for slot,validator in (("contract",verify_contract),("renderer",verify_renderer)):
  pin=DAILY_ARTIFACTS[slot]
  with raw(slot,pin["zip"],f"e2e-{slot}-{DAILY_RUN}-attempt-1") as z:info[slot]=validator(z,pin)
 for platform in ("linux","windows"):
  slot="native-"+platform;pin=DAILY_ARTIFACTS[slot]
  with raw(slot,pin["zip"],f"e2e-{slot}-{DAILY_RUN}-attempt-1") as z:info[slot]=verify_native(z,platform,pin["reports"])
 slot="native-linux";job=j[slot][0]
 for name in ("Build once exact current Native product fix and seal app plus existing driver","Upload exact Native app and driver BEFORE any consumer","Bind actual early upload outputs to same-host sealed manifest","Actual Tauri GUI plus native folder picker from exact same retained producer","Actual current MR affirmative close then reopen from same sealed Native producer","Require actual exact fresh affirmative close/reopen proof"):step(job,name,"success")
 step(job,"Actual Tauri GUI + native folder picker and isolated Git index","skipped")
 with raw(slot,DAILY_ARTIFACTS["normal"],f"e2e-current-linux-native-product-retained-{DAILY_RUN}-attempt-1") as z:manifest=verify_seal(z)
 with raw(slot,DAILY_ARTIFACTS["audit"],f"e2e-current-linux-native-generated-audit-{DAILY_RUN}-attempt-1") as z:
  need(set(z.namelist())=={"before.json","after.json"},"wrong exact prior generated source audit roster")
  for phase,digest,known in (("before","4de2d1564a05e203054c22af0ba4635a42deb6b581fae1798823b30a5b2ac13f",["node_modules/","site/node_modules/"]),("after","83efe6875c4fd5bd664395b6c531e1291b784c2ac2daec568bb4760bc535ef0b",["dist/","node_modules/","site/node_modules/","src-tauri/gen/schemas/","src-tauri/target/"])):
   r=member(z,phase+".json",digest)
   need(r=={"phase":phase,"source":manifest["source"],"ignoredAudit":{"knownGenerated":known,"qualified":True,"unknownCount":0,"unknownRowSha256":[],"unknownTruncated":False,"unsafeKnownGenerated":[]}},"wrong exact prior generated path audit")
 with raw(slot,DAILY_ARTIFACTS["mr"],f"e2e-current-linux-native-mr-close-{DAILY_RUN}-attempt-1") as z:info["mr"]=verify_mr(z,manifest,target)
 for platform in ("linux","windows","macos"):
  slot="packaged-"+platform;pin=DAILY_ARTIFACTS[slot]
  with raw(slot,pin["sealed"],f"unpublished-pr-candidate-{platform}-{DAILY_RUN}-attempt-1") as a,raw(slot,pin["consumer"],f"e2e-{slot}-{DAILY_RUN}-attempt-1") as b:info[slot]=verify_package(a,b,platform,pin)
 return {"daily_retained":True,"contract":True,"renderer":True,"native_linux":True,"native_windows":True,"macos_recovery_required":True,"macos_same_source_reuse":True,"packaged_linux":True,"packaged_windows":True,"packaged_macos":True,"mr_close_verified":True,"priorDailyRun":DAILY_RUN,"priorActualEvidence":info,"priorNativeMacFailure":{"jobId":162964867572,"terminal":"failure","startedAt":"2026-12-30T02:04:44Z","completedAt":"2026-12-30T02:51:45Z","canonicalLog":"unavailable-storage-404","instrumentedAppArtifact":False,"cause":"unknown"},"freshBuild":False,"freshNativeLaunch":False,"historicalAdmission":False}
def pin64(v):need(type(v) is str and re.fullmatch(r"[0-9a-f]{64}",v),"wrong exact SHA256 pin shape")
def pin40(v):need(type(v) is str and OID.fullmatch(v),"wrong exact Git SHA pin shape")
def validate_pin_schema():
 for v in (BASE,OLD_HEAD,OLD_PARENT,OLD_SOURCE,OLD_TREE,PRODUCT_TREE,OLD_TEST,NEW_TEST,V8_HEAD,V8_SOURCE,V8_TREE):pin40(v)
 for v in (NEW_TEST_SHA,AUDIT_SHA,OLD_HELPER_SHA,TARGET_SHA,TEST_SHA,DAILY_NORMAL,FRONT_NORMAL,CATALOG_SHA,V8_FRONT_MEMBER,*MAC_PINS.values()):pin64(v)
 for row in (*DAILY_LOG_PINS.values(),*V8_DAILY_LOG_PINS.values(),*V8_FRONT_LOG_PINS.values()):pin64(row[1])
 def archive(row):
  need(len(row)==4 and type(row[0]) is int and type(row[1]) is int and type(row[3]) is int,"wrong pinned archive schema");pin64(row[2])
 a=DAILY_ARTIFACTS
 for n in ("contract","renderer","native-linux","native-windows"):archive(a[n]["zip"])
 for n in ("normal","audit","mr"):archive(a[n])
 for n in ("packaged-linux","packaged-windows","packaged-macos"):
  for k in ("sealed","consumer"):archive(a[n][k])
  for k in ("pair","source","consumerReport"):pin64(a[n][k])
 for k in ("case","vitest"):pin64(a["contract"][k])
 for k in ("report","browser","coverage","performance"):pin64(a["renderer"][k])
 for n in ("native-linux","native-windows"):
  for row in a[n]["reports"].values():pin64(row[0])
 archive(V8_FRONT_RECEIPT)
def receipt(mode,e,scope,result):
 output=pathlib.Path(e["RUNNER_TEMP"]).resolve(strict=True)/("pr380-v8-complete-frontend-retention.json" if mode=="frontend" else "pr380-v7-test-only-daily-retention.json")
 raw=(json.dumps({"scope":scope,"prior":result},sort_keys=True,separators=(",",":"))+"\n").encode()
 with output.open("xb") as f:f.write(raw)
 output.chmod(0o400)
 with pathlib.Path(e["GITHUB_OUTPUT"]).open("a",encoding="utf8") as f:
  for k,v in result.items():
   if type(v) is bool and v is True:f.write(k+"=true\n")
  for k,v in (("head",scope["head"]),("sourceSha",scope["source"]),("sourceTree",scope["tree"]),("base",scope["base"])):f.write(k+"="+v+"\n")
  f.write("receipt_sha="+sha(raw)+"\n")
 print(json.dumps({"mode":mode,"receiptSha256":sha(raw),"prior":result},sort_keys=True))
def main():
 validate_pin_schema()
 e=os.environ;need(len(sys.argv)==2 and sys.argv[1] in ("daily","frontend"),"wrong retained mode")
 mode=sys.argv[1];scope=check_source(e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes()),mode)
 api=checked_module("api",AUDIT,AUDIT_SHA);old=checked_module("old",OLD_HELPER,OLD_HELPER_SHA)
 result=verify_frontend(api.metadata_get,api,api.read_upload_job_log,old) if mode=="frontend" else verify_daily(api.metadata_get,api,api.read_upload_job_log,old,checked_module("target",TARGET,TARGET_SHA))
 receipt(mode,e,scope,result)
if __name__=="__main__":main()
