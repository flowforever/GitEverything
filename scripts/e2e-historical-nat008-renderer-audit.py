"""Exact historical NAT008 Renderer-only evidence; no Native/OS/physical credit."""
import hashlib,importlib.util,io,json,pathlib,re,subprocess,tempfile,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
PROOF=ROOT/"test/e2e/catalog/historical-nat008-renderer-proof.json"
PROOF_SHA="8d5adb492edc0d429dd77f94f7d5f4de7fb6bc7710b6800629c9343fb8327e13"
KEY="GE-NAT-008/renderer-e2e/linux"
def mod(name,path):
 s=importlib.util.spec_from_file_location(name,ROOT/"scripts"/path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
ag=mod("existing_ag002","e2e-historical-ag002-renderer-audit.py");h=mod("history","e2e-historical-scope-audit.py")
req=ag.req;sha=ag.sha;parse=ag.parse
def proof():
 raw=PROOF.read_bytes();req(sha(raw)==PROOF_SHA,"changed NAT008 exact reviewed proof")
 p=parse(raw)
 req(p["candidateKeys"]==[KEY] and p["candidateOnly"] is True and p["nat006SupplementalOnly"] is True and p["retainedFixtureBuildCount"]==0 and all(p[k] is False for k in ("caseAdmitted","canonicalAdmissionChanged","contractCredit","nativeCredit","signedCredit","physicalCredit","newAppBuild")),"wrong NAT008 scope")
 return p
def g(repo,*args):return subprocess.check_output(["git","-C",str(repo),*args],timeout=60)
def text(repo,*args):return g(repo,*args).decode().strip()
def source(repo,p):
 old=p["oldFrozen"];source=p["newSource"];prior=p["priorSource"];base="a1a6927d75348ce0a128859a5e9cdd9c2df13cbc";frozen=ag.remaining.BASE[0]
 for ref,tree in ((old["source"],old["tree"]),(source,p["newTree"]),(prior,p["priorTree"]),(frozen,ag.remaining.BASE[1]),(base,"9a670c2f1fd7ccd627e0ed9ae204574074628e45")):
  req(text(repo,"rev-parse",ref+"^{tree}")==tree,"wrong exact source tree")
 req(text(repo,"show","-s","--format=%P",source)==prior and text(repo,"show","-s","--format=%P",prior)=="db02cac5804e797adc6eaa3a820cbc8886b5d5fd" and text(repo,"show","-s","--format=%P","db02cac5804e797adc6eaa3a820cbc8886b5d5fd")==base,"wrong exact consumer/build source ancestry")
 ag.source(repo,ag.proof())
 for name,blob in old["testBlobs"].items():req(text(repo,"rev-parse",old["source"]+":"+name)==blob,"changed old NAT008 source")
 for name,blob in p["exactFixtureBlobs"].items():req(text(repo,"rev-parse",source+":"+name)==text(repo,"rev-parse",prior+":"+name)==blob,"fixture content not identical through retained build")
 for ref in (frozen,base):req(text(repo,"rev-parse",ref+":src/lib/zoom/zoom.ts")==p["zoomControllerBlob"],"wrong immutable zoom controller")
 files=p["modes"]["frozen"]["result"]["testFiles"]
 req(p["modes"]["current"]["result"]["testFiles"]==files and all(sha(g(repo,"show",source+":"+name))==digest for name,digest in files.items()),"wrong exact test consumer source")
 req(sha(g(repo,"show",source+":test/e2e/catalog/renderer-closure-group.json"))==p["modes"]["frozen"]["result"]["manifestSha256"],"wrong exact producer gate manifest")
 for ref in (prior,source):
  req(not text(repo,"diff","--name-only","--no-renames",base,ref,"--","src","src-tauri","package.json","pnpm-lock.yaml","pnpm-workspace.yaml","vite.config.ts","vitest.config.ts","index.html","Cargo.toml","Cargo.lock","tsconfig*.json",".node-version","patches","biome.json"),"product changed in fixture source")
def old_raw(raw,p):
 o=p["oldFrozen"]
 with tempfile.TemporaryDirectory() as d:
  path=pathlib.Path(d)/"old.zip";path.write_bytes(raw);actual=ag.remaining.verify(o["artifact"],path)
 req(actual==ag.proof()["actualArtifact"],"old exact reviewed artifact changed")
 expected=o["markers"];suites=["agent-remaining-semantic","modal"]
 for suite,mark in zip(suites,expected):
  req(suite in actual["completedSuites"] and actual["markersBySuite"][suite].count(mark)==1,"missing exact old NAT008 successful suite/marker")
 req("config-handoff" not in actual["completedSuites"],"wrong old sibling failure scope")
 return expected
def startup(log,cleanup):
 lines=log.decode().splitlines();rows=[parse(x.removeprefix("OWNED_CHROME_READY ")) for x in lines if x.startswith("OWNED_CHROME_READY ")]
 req(len(rows)==1 and all(rows[0][k] is True for k in ("profilePortFile","loopbackVersion","ownedListener")),"missing actual owned startup")
 c=parse(cleanup);o=c["owner"];row=rows[0]
 req(c["groupRetired"] is True and c["exitCode"]==0 and c["timeout"] is False and c["primaryErrorType"] is None and o["pid"]==o["pgid"]==o["sid"]==row["pgid"]==row["sid"] and row["ownerPid"]!=o["pid"] and 1<=row["port"]<=65535 and o["start"]>0,"owned process group proof differs")
 return o["pid"]
def retained_raw(raw,expected):
 r=expected["priorFixture"]
 with h.open_zip(raw,r["bytes"],r["sha256"]) as z:
  names={"chrome-preflight.log","chrome-preflight.log.cleanup.json","dependencies.log","dependencies.log.cleanup.json","fixture-build.log","fixture-build.log.cleanup.json","fixture-dist-manifest.json","fixture-dist.zip","nat008.log","nat008.log.cleanup.json"}
  req(set(z.namelist())==names,"wrong retained producer archive roster")
  startup(z.read("chrome-preflight.log"),z.read("chrome-preflight.log.cleanup.json"))
  for stage,exitcode in (("dependencies",0),("fixture-build",0),("nat008",1)):
   c=parse(z.read(stage+".log.cleanup.json"));req(c["groupRetired"] is True and c["exitCode"]==exitcode and c["timeout"] is False,"wrong prior process cleanup")
  failure=z.read("nat008.log").decode()
  req("AssertionError [ERR_ASSERTION]: private Chrome profile path too long" in failure and "GE_RENDERER_CHECK " not in failure,"prior failed no-assertion scope changed")
  inner=z.read("fixture-dist.zip");manifest=parse(z.read("fixture-dist-manifest.json"))
  req(sha(inner)==r["innerSha256"]==manifest["sha256"] and len(inner)==manifest["bytes"] and manifest["fixtureOnly"] is True and manifest["appBuild"] is False,"wrong exact fixture-only archive")
  with zipfile.ZipFile(io.BytesIO(inner)) as fixture:
   members=manifest["members"]
   req(len(fixture.namelist())==len(members)==12 and set(fixture.namelist())==set(members) and fixture.testzip() is None,"wrong retained fixture roster")
   req({n for n in members if n.endswith(".html")}=={"test/accessibility-zoom-browser/fixture.html","test/config-concurrent-renderer/fixture.html"},"production HTML in retained graph")
   for n,v in members.items():req(sha(fixture.read(n))==v["sha256"] and len(fixture.read(n))==v["size"],"retained fixture member mismatch")
 return True
def new_raw(raw,expected):
 with h.open_zip(raw,expected["bytes"],expected["sha256"]) as z:
  names={"chrome-preflight.log","chrome-preflight.log.cleanup.json","nat008.log","nat008.log.cleanup.json","nat006.log","nat006.log.cleanup.json","result.json","retained-fixture-proof.json"}
  req(set(z.namelist())==names,"wrong exact successful raw result roster")
  d=parse(z.read("result.json"));req(d==expected["result"] and d["fixtureBuildCount"]==0 and d["chromePreflight"] is True and all(d[k] is False for k in ("dependencyInstall","priorResultsRerun","caseAdmitted","appBuild","nativeCredit","physicalCredit","signedCredit")),"wrong exact retained consumer result/source")
  req(parse(z.read("retained-fixture-proof.json"))==d["retainedFixture"] and d["retainedFixture"]["priorAssertionsPassed"]==0 and d["retainedFixture"]["fixtureReused"] is True,"wrong retained fixture raw")
  pids=[];markers=[]
  for phase in ("chrome-preflight","nat008","nat006"):
   log=z.read(phase+".log");pids.append(startup(log,z.read(phase+".log.cleanup.json")))
   markers.extend(parse(x.removeprefix("GE_RENDERER_CHECK ")) for x in log.decode().splitlines() if x.startswith("GE_RENDERER_CHECK "))
  req(len(set(pids))==3 and markers==d["actualMarkers"] and [m["id"] for m in markers]==["GE-NAT-008","GE-NAT-006"] and markers[1]["caseAdmitted"] is False and markers[1]["protectedReviewSessionNotProven"] is True and markers[0]["nativeCredit"] is False and markers[0]["physicalCredit"] is False,"wrong actual marker or native scope")
  return markers[0]
def live_run(get,run,source,tree,success):
 r=h.exact_run(get,run,source,tree,"test/e2e-renderer-closure-group")
 req(r["status"]=="completed" and r["conclusion"]==("success" if success else "failure"),"wrong actual consumer workflow outcome")
 jobs=h.jobs_of(get,run);arts=h.arts_of(get,run)
 req(len(jobs)==4 and len(arts)==2,"wrong exact job/artifact roster")
 return jobs,arts
def live_download(get,jobs,arts,run,source,mode,record,success):
 name=f"renderer-closure-{mode}-{run}-attempt-1"
 job=next((x for x in jobs if x["id"]==record["job"]),None)
 req(job and job["name"]==f"NON-ADMISSION Renderer supplementary ({mode})" and job["head_sha"]==source and job["run_id"]==run and job["run_attempt"]==1 and job["status"]=="completed" and job["conclusion"]==("success" if success else "failure"),"wrong actual exact mode job")
 step="Exact retained fixture consumer, two new Renderer tests, no build" if success else "Exact two new Renderer tests, one fixture build per source, no product build"
 steps=[x for x in job["steps"] if x["name"]==step];req(len(steps)==1 and steps[0]["status"]=="completed" and steps[0]["conclusion"]==("success" if success else "failure"),"wrong actual exact execution step")
 if success:req(not any("pnpm" in x["name"].lower() or "install dependencies" in x["name"].lower() for x in job["steps"]),"unexpected dependency install step")
 h.exact_artifact(get,arts,run,source,record["artifact"],name,record["bytes"],record["sha256"])
 h.upload_log(get,record["job"],name,record["sha256"],record["artifact"])
 return get(f'actions/artifacts/{record["artifact"]}/zip')
def result(p,marks):
 req(marks==[p["modes"]["frozen"]["result"]["actualMarkers"][0],p["modes"]["current"]["result"]["actualMarkers"][0]] and marks[0]==marks[1] and marks[0]["id"]=="GE-NAT-008","wrong exact frozen/current equality")
 return {"candidateKeys":[KEY],"candidateCount":1,"candidateOnly":True,"caseAdmitted":False,"canonicalAdmissionChanged":False,"nativeCredit":False,"physicalCredit":False,"signedCredit":False,"contractCredit":False,"nat006SupplementalOnly":True,"historicalRendererCompleteSuite":True,"actualRetainedBothSources":True,"proofSha256":PROOF_SHA,"run":p["run"],"sourceSha":p["newSource"],"sourceTree":p["newTree"],"fixtureBuildCount":0}
def audit(repo=ROOT,get=h.old.github_get):
 p=proof()
 for ref in (p["newSource"],p["priorSource"],p["oldFrozen"]["source"],ag.remaining.BASE[0]):
  if subprocess.run(["git","-C",str(repo),"cat-file","-e",ref+"^{commit}"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode:subprocess.run(["git","-C",str(repo),"fetch","--no-tags","https://github.com/flowforever/GitEverything.git",ref],check=True,timeout=120)
 source(repo,p)
 ag.run_check(parse(get(f"actions/runs/{ag.RUN}")),parse(get("git/commits/"+ag.SOURCE)))
 oldjobs=h.jobs_of(get,ag.RUN);ag.job_check(oldjobs)
 _,size,digest,*_=ag.remaining.PINS[ag.ARTIFACT]
 h.exact_artifact(get,h.arts_of(get,ag.RUN),ag.RUN,ag.SOURCE,ag.ARTIFACT,ag.ARTIFACT_NAME,size,digest)
 oldlog=get(f"actions/jobs/{ag.JOB}/logs");h.old.verify_upload_job(oldlog,ag.ARTIFACT_NAME,{"artifactId":ag.ARTIFACT,"sha256":digest});ag.actual_log(oldlog)
 old_raw(get(f"actions/artifacts/{ag.ARTIFACT}/zip"),p)
 jobs,arts=live_run(get,p["run"],p["newSource"],p["newTree"],True)
 h.exact_job(jobs,p["scopeJob"],"scope",p["run"],p["newSource"],("Exact test-only source gate",))
 h.exact_job(jobs,p["aggregateJob"],"aggregate",p["run"],p["newSource"],("All grouped Renderer modes must succeed",))
 pj,pa=live_run(get,p["priorRun"],p["priorSource"],p["priorTree"],False)
 h.exact_job(pj,p["priorScopeJob"],"scope",p["priorRun"],p["priorSource"],("Exact test-only source gate",))
 req(any(x["id"]==p["priorAggregateJob"] and x["name"]=="aggregate" and x["conclusion"]=="failure" for x in pj),"wrong prior aggregate outcome")
 marks=[]
 for mode in ("frozen","current"):
  e=p["modes"][mode];retained_raw(live_download(get,pj,pa,p["priorRun"],p["priorSource"],mode,e["priorFixture"],False),e)
  marks.append(new_raw(live_download(get,jobs,arts,p["run"],p["newSource"],mode,e,True),e))
 return result(p,marks)
if __name__=="__main__":print(json.dumps(audit(),indent=2))
