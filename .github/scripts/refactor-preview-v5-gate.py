"""Exact V5 package-only scope and successful pre-existing source CI gate.
No deployment, no Worker execution, no release or signing privileges.
"""
import hashlib, io, json, os, pathlib, re, subprocess, sys, urllib.request, zipfile
ROOT=pathlib.Path(__file__).resolve().parents[2]
REPO="flowforever/GitEverything"
ORIGINAL_PARTIAL_REF="refs/heads/experiment/plugin-refactor-worker-candidate-linux-macos"
NEW_PARENT="00ebce926908002709c1f24b6b38d7e4924ac0d3"
NEW_PARENT_TREE="11d5d6f972422519b225cee4a256d69048c9d0f8"
OLD_LINUX_REF="refs/heads/experiment/plugin-refactor-worker-candidate-linux-recovery"
REF="refs/heads/experiment/plugin-refactor-worker-candidate-linux-layout-recovery"
FAILED_LINUX_SOURCE="f1717812f69866f3964af6295fad5903d070853b"
FAILED_LINUX_TREE="fe0ea0cd1d9187ae893c6fbca8170d18b9d84bab"
FAILED_LINUX_RUN=52471913220
FAILED_LINUX_JOBS={162325589945:"x86_64-unknown-linux-gnu",162325589915:"aarch64-unknown-linux-gnu"}
FAILED_LINUX_SCOPE={"artifact":18123986530,"name":"V5-linux-macos-partial-source-gate-52471913220","size":1060,"sha256":"839aa0661d438e377c1e47ecc5d72248632a04499e65063ebc024e9e4c85d3f0","members":1,"run":FAILED_LINUX_RUN,"source":FAILED_LINUX_SOURCE}
WORKFLOW=".github/workflows/push-preview.yml"
PRODUCT="f7c9e501d2d8cf3caaa3145ad71871f920ef1016"
PRODUCT_TREE="4fdf56299d61ac514b4f90454ff5aea75f5a3a73"
OLD_PRODUCT="db5c3363593415af5084eb7e9160f27db152dc5f"
OLD_PRODUCT_TREE="932832c3277b36a126312f4f17b7d2ef0078c11a"
IPC_PRODUCT="f6ba22dd6efee9b7e553c1e6a44cc7c0bcf91375"
IPC_PRODUCT_TREE="50de521ad0ebbf4c3cd37956e723bc352f4a06f5"
SOURCE="733ba0d326e6143ef252edbb59f1256a425e3ce2"
SOURCE_TREE="bceaaa9018202b5df2f527527a7bd00687f817ad"
SOURCE_RUN=52462601834
SOURCE_BRANCH="test/plugin-integrated-native-dev-linux-windows-recovery"
PARTIAL_TOKEN="partial-linux-macos-52462601834"
PREVIOUS="3b3f418daf4dc839735397c20acf4e74611de60c"
PREVIOUS_TREE="a8febecded7bafa6c63bdd76407307f5aabc5c6c"
PREVIOUS_RUN=52470082040
PREVIOUS_SCOPE={"artifact":18121754489,"name":"V5-linux-macos-partial-source-gate-52470082040","size":898,"sha256":"52c872d199982c754aab621a4ec53adb7583a798153203efad9af843d6d6c339","members":1,"run":PREVIOUS_RUN,"source":PREVIOUS}
PREVIOUS_JOBS={162319512463:"x86_64-apple-darwin",162319512501:"aarch64-unknown-linux-gnu",162319512518:"aarch64-apple-darwin",162319512595:"x86_64-unknown-linux-gnu"}
RETRY_FILES={WORKFLOW,".github/scripts/refactor-preview-v5-gate.py",".github/scripts/refactor-preview-v5-gate.test.py",".github/scripts/refactor-preview-config.mjs",".github/scripts/refactor-preview-config.test.mjs","plugin-host/ci/preview_worker_package.py","plugin-host/ci/preview_worker_linux_static.py","plugin-host/ci/preview_worker_linux_static.test.py","plugin-host/ci/preview_worker_static_elf.rs","plugin-host/ci/preview_worker_quarantine.py","plugin-host/ci/preview_worker_quarantine.test.py"}

FRONTEND={"run":52455675271,"job":162272364079,"source":"9d63cd12cd2d8d8f8b35efa56decf4ea68297fb5","tree":"3329bfd4bf29cf069a1127a36227a7e2e5e132ac","parent":OLD_PRODUCT,"branch":"test/plugin-integrated-full-software-source","artifact":18117696922,"size":344156,"sha256":"45293a245e9c3379b390372f8e2ed5f837950afdc86f28f1522db3177dddc569","name":"plugin-integrated-frontend-sdk-52455675271-attempt-1","members":12,"component":6018,"suites":1278,"sdk":105}
MAC={"run":52459194879,"job":162283858823,"source":"e7d23721fc9ceb49e00268c2601e1334009feea7","tree":"338ed70f01bab27876295d443393ce3c1bf74378","parent":IPC_PRODUCT,"branch":"test/plugin-integrated-full-source-native-recovery","artifact":18119988202,"size":171573,"sha256":"093b733cd5cf994fa0753ced0f35fa91af222808efa2d31e98de141c8c1636ba","name":"plugin-integrated-native-macos-intel-52459194879-attempt-1","members":17,"platform":"macos-intel","compiled":5071,"selected":590,"rosterSha256":"ed7ba9d2688516d004a539551e232cfb65b4267bf5d22bb9846eef72c18c69f3"}
LINUX={'run': 52462601834, 'job': 162295114372, 'source': '733ba0d326e6143ef252edbb59f1256a425e3ce2', 'tree': 'bceaaa9018202b5df2f527527a7bd00687f817ad', 'parent': 'f7c9e501d2d8cf3caaa3145ad71871f920ef1016', 'artifact': 18121056205, 'size': 181400, 'sha256': '066742a28107089f569247f626dadaadf7282f39c81723a2ff3d0f4bae60585c', 'name': 'plugin-integrated-native-linux-52462601834-attempt-1', 'members': 21, 'platform': 'linux', 'compiled': 5098, 'selected': 626, 'rosterSha256': 'b98e4eb6a63b7cf5caf5eedb91d482277e629d4084668d48bbdd0e8695387e79'}
DEV_MOVE={"priorProduct":IPC_PRODUCT,"priorTree":IPC_PRODUCT_TREE,"oldBlob":"7de104ddd7931bacb7498cfa389fe3c99333a016","newBlob":"23ea0743b3ec9b6f7758e14d66e0b2b3fc07646e","lockBlob":"430fdd83159ea46a392586d8dc3e7900ea2e3b9e"}
MAC_DEFERRED={"run":MAC["run"],"attempt":1,"job":MAC["job"],"source":MAC["source"],"sourceTree":MAC["tree"],"claimed":False}
FILES={
 WORKFLOW,".github/workflows/refactor-worker-preview-candidate.yml",
 ".github/scripts/refactor-preview-v5-gate.py",".github/scripts/refactor-preview-v5-gate.test.py",
 ".github/scripts/refactor-preview-config.mjs",".github/scripts/refactor-preview-config.test.mjs",
 ".github/scripts/refactor-preview-artifact.mjs",".github/scripts/appimage-guard.sh",
 "plugin-host/ci/preview_worker_package.py","plugin-host/ci/preview_worker_package.test.py",
 "plugin-host/ci/preview_worker_resources.py","plugin-host/ci/preview_worker_resources.test.py","plugin-host/ci/preview_worker_linux_static.py","plugin-host/ci/preview_worker_linux_static.test.py","plugin-host/ci/preview_worker_static_elf.rs","plugin-host/ci/preview_worker_quarantine.py","plugin-host/ci/preview_worker_quarantine.test.py","plugin-host/ci/preview_worker_v5_deb.py","plugin-host/ci/preview_worker_v5_deb.test.py",
 "src-tauri/src/app_identity.rs","src-tauri/src/lib.rs","src-tauri/build.rs","src/lib/app-display-name.ts",
}
LAYOUT_FILES={WORKFLOW,".github/scripts/refactor-preview-v5-gate.py",".github/scripts/refactor-preview-v5-gate.test.py",".github/scripts/refactor-preview-config.mjs",".github/scripts/refactor-preview-config.test.mjs","plugin-host/ci/preview_worker_package.py","plugin-host/ci/preview_worker_resources.py","plugin-host/ci/preview_worker_linux_static.py","plugin-host/ci/preview_worker_linux_static.test.py","plugin-host/ci/preview_worker_linker_layout.py","plugin-host/ci/preview_worker_quarantine.py","plugin-host/ci/preview_worker_quarantine.test.py"}
FILES.add("plugin-host/ci/preview_worker_linker_layout.py")
LAST_SCOPE={"artifact":18126426964,"name":"V5-linux-macos-partial-source-gate-52478305098","size":1252,"sha256":"b6547d0b5823cb7a9b02a8aeaee13b8996359b57d0b2452210de68f6e2033f90","members":1,"run":52478305098,"source":NEW_PARENT}
LAYOUT_SOURCE="bf5d4b639a4d591a64d27e66508b3605482dddd3"
LAYOUT_TREE="3f19e07917c137472aee26d3bab2a01888ca404b"
LAYOUT_BRANCH="test/plugin-preview-v5-linker-layout-qualification"
LAYOUT_RUN=52481959781
LAYOUT={"x86_64":{"artifact":18128425988,"size":21921,"sha256":"06573ec068fd65789941f4ee14572a88017919f07aeb7db4becf9def1ae17a3f","job":162358528420},"aarch64":{"artifact":18127008707,"size":22422,"sha256":"a3649b9a351412a194556e8a1cb78f325b4189b024153a4016f423bae398463f","job":162358528990}}
def need(v,msg):
 if not v: raise ValueError(msg)
def git(*args):
 return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=45).decode().strip()
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,*args,**kwargs):return None
def api(path):
 need(path.startswith("/") and not path.startswith("//") and "\r" not in path and "\n" not in path,"wrong GitHub path")
 req=urllib.request.Request("https://api.github.com/repos/"+REPO+path,headers={"Authorization":"Bearer "+os.environ["GH_TOKEN"],"Accept":"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"GitEverything-V5-package-only"})
 with urllib.request.build_opener(NoRedirect).open(req,timeout=45) as result:
  raw=result.read(4*1024*1024+1);need(result.status==200 and len(raw)<=4*1024*1024,"unavailable bounded GitHub evidence")
  return json.loads(raw)
def digest(raw):return hashlib.sha256(raw).hexdigest()
def verify_commit(request,sha,tree,parent=None):
 obj=request("/git/commits/"+sha)
 need(obj.get("sha")==sha and obj.get("tree",{}).get("sha")==tree and (parent is None or [x.get("sha") for x in obj.get("parents",[])]==[parent]),"wrong exact CI/product ancestry")
def verify_run(request,run,source,branch,all_green):
 obj=request(f"/actions/runs/{run}")
 need(obj.get("id")==run and obj.get("repository",{}).get("id")==1460836179 and obj.get("head_repository",{}).get("id")==1460836179 and obj.get("event")=="workflow_dispatch" and obj.get("head_branch")==branch and obj.get("head_sha")==source and obj.get("path")==".github/workflows/e2e-regression.yml" and obj.get("run_attempt")==1 and obj.get("status")=="completed" and (obj.get("conclusion")=="success" if all_green else obj.get("conclusion") in ("success","failure")),"exact source CI not terminal/required successful")
def verify_job(j,run,source,name,jid):
 need(isinstance(j.get("id"),int) and (jid is None or j["id"]==jid) and j.get("name")==name and j.get("run_id")==run and j.get("head_sha")==source and j.get("status")=="completed" and j.get("conclusion")=="success" and j.get("steps") and all(s.get("status")=="completed" and s.get("conclusion") in ("success","skipped") for s in j["steps"]),"direct exact source job not successful")
def verify_artifact(request,p):
 a=request(f"/actions/artifacts/{p['artifact']}")
 need(a.get("id")==p["artifact"] and a.get("name")==p["name"] and a.get("size_in_bytes")==p["size"] and a.get("digest")=="sha256:"+p["sha256"] and a.get("expired") is False and a.get("workflow_run",{}).get("id")==p["run"] and a.get("workflow_run",{}).get("head_sha")==p["source"],"exact authenticated artifact identity differs")
def archive(p):
 # Existing repository historical audit uses gh api GET for Actions artifact ZIP.
 # Job-local default token only, exact numeric artifact, no provider/release route.
 need(type(p["artifact"]) is int and 0<p["size"]<=2*1024*1024,"invalid bounded source artifact")
 raw=subprocess.check_output(["gh","api","--method","GET",f"repos/{REPO}/actions/artifacts/{p['artifact']}/zip"],timeout=180)
 need(len(raw)==p["size"] and digest(raw)==p["sha256"],"source artifact bytes changed")
 return raw
def open_proof(raw,p):
 need(len(raw)==p["size"] and digest(raw)==p["sha256"],"source archive digest/size mismatch")
 z=zipfile.ZipFile(io.BytesIO(raw));infos=z.infolist();names=z.namelist()
 need(len(names)==len(set(names))==p["members"] and all(not x.is_dir() and not x.filename.startswith("/") and ".." not in pathlib.PurePosixPath(x.filename).parts for x in infos) and sum(x.file_size for x in infos)<=8*1024*1024 and z.testzip() is None,"wrong source archive members or CRC")
 return z
def scope(z,p,kind):
 stem="plugin-integrated-"+kind+"-scope"
 a=z.read(stem+".json")
 need(a==z.read(stem+"-after.json"),"source scope before/after mismatch")
 d=json.loads(a)
 need(d["sourceSha"]==p["source"] and d["sourceTree"]==p["tree"] and d["integratedParent"]==p["parent"] and d["integratedParentTree"]==({PRODUCT:PRODUCT_TREE,OLD_PRODUCT:OLD_PRODUCT_TREE,IPC_PRODUCT:IPC_PRODUCT_TREE}[p["parent"]]) and all(d[k] is False for k in ("productionAppBuild","providerAuthority","releasePackaging","caseAdmission")),"wrong source scope receipt")
 return d
def replay_frontend(raw,p):
 z=open_proof(raw,p);scope(z,p,"frontend");prefix="plugin-integrated-frontend-proof/"
 j=lambda n:json.loads(z.read(prefix+n))
 result=j("frontend-result.json");exits=j("actual-exits.json");component=j("component-tests.json")
 keys={"sdkExit","componentExit","appTypeExit","testTypeExit","sdkTypeExit","packagingConfigExit","packagingPolicyExit"}
 need(exits==result["actualExits"] and set(exits)==keys and all(type(x) is int and x==0 for x in exits.values()) and result["componentPassed"]==p["component"] and result["componentSuitesPassed"]==p["suites"] and result["sdkPassed"]==p["sdk"] and result["packagingConfigPassed"]==8 and result["packagingPolicyPassed"]==14 and result["applicationPackage"] is result["providerLaunch"] is False,"frontend complete receipt differs")
 need(component["success"] is True and component["numTotalTests"]==component["numPassedTests"]==p["component"] and component["numTotalTestSuites"]==component["numPassedTestSuites"]==p["suites"] and all(component[k]==0 for k in ("numFailedTests","numPendingTests","numTodoTests","numFailedTestSuites","numPendingTestSuites")),"frontend raw component result differs")
 for file,count in (("sdk-tests.log",p["sdk"]),("packaging-config-tests.log",8)):
  text=z.read(prefix+file).decode();need(re.findall(r"(?m)^# tests (\d+)$",text)==[str(count)] and re.findall(r"(?m)^# pass (\d+)$",text)==[str(count)] and all(re.findall(r"(?m)^# "+k+r" (\d+)$",text)==["0"] for k in ("fail","cancelled","skipped","todo")),"frontend raw Node test counts differ")
 py=z.read(prefix+"packaging-policy-tests.log").decode();need(re.findall(r"(?m)^Ran (\d+) tests? in ",py)==["3","6","5"] and len(re.findall(r"(?m)^OK$",py))==3,"frontend raw policy result differs")
 return {"component":p["component"],"suites":p["suites"],"sdk":p["sdk"],"artifact":p["artifact"],"sha256":p["sha256"]}
def replay_native(raw,p):
 z=open_proof(raw,p);d=scope(z,p,"native");prefix="plugin-integrated-native-proof/"
 if p["platform"] in ("linux","windows"):
  need(d["devManifestMove"]==DEV_MOVE and d["deferredNativeMac"]==MAC_DEFERRED and d["retainedNativeMac"] is None and d["fullSourceGate"] is False and d["frontendReexecuted"] is False,"wrong actual partial native scope")
 j=lambda n:json.loads(z.read(prefix+n))
 roster=j("native-roster.json");result=j("native-result.json");selected=roster["selected"]
 need(roster["platform"]==result["platform"]==p["platform"] and result["sourceSha"]==p["source"] and type(p["selected"]) is int and len(selected)==len(set(selected))==p["selected"]==result["selectedCount"]==result["passedCount"] and roster["compiledTotal"]==p["compiled"] and digest(("\n".join(sorted(selected))+"\n").encode())==p["rosterSha256"] and result["failures"]==[],"native exact selected roster differs")
 need(all(roster[k] is False for k in ("actualApplicationLaunch","externalProvider","installedWorkerLaunch")) and all(result[k] is False for k in ("appPackage","installedWorkerLaunch","productionCapabilityAdmitted","providerLaunch")),"native source evidence not non-admitting")
 listed=re.findall(r"(?m)^([A-Za-z0-9_:]+): test$",z.read(prefix+"native-listed.txt").decode().replace("\r\n","\n"));need(len(listed)==len(set(listed))==p["compiled"] and set(selected)<=set(listed),"compiled native listed roster differs")
 special_name="extensions::confinement_fixture::trusted_synthetic_child_only_confines_fixture_and_reaps"
 probe_name="extensions::confinement_probe::linux::tests::actual_query_preserves_current_thread_security_observation"
 special=[n for n in selected if n in {special_name,probe_name}]
 ordinary=[n for n in selected if n not in special]
 ordered=[];capability=None
 for i,g in enumerate(result["groups"],1):
  out=z.read(prefix+f"native-tests-{i:02}.log");err=z.read(prefix+f"native-tests-{i:02}.stderr")
  need(digest(out)==g["stdoutSha256"] and digest(err)==g["stderrSha256"],"native raw log digest differs")
  names=g["testNames"];ordered+=names;text=out.decode().replace("\r\n","\n")
  summary=re.findall(r"(?m)^test result: (ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out(?:;.*)?$",text)
  rows=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)(?:,.*)?$",text)
  need(len(summary)==1 and summary[0][:5]==("ok",str(len(names)),"0","0","0") and g["receipt"]=={"passed":len(names),"failed":0,"ignored":0,"filtered":int(summary[0][5])},"native actual test result differs")
  if len(names)==1 and names[0] in special:
   need(re.search(r"(?m)^test "+re.escape(names[0])+r" \.\.\.",text) is not None,"missing exact special fixture result")
   if names==[special_name]:
    applied=text.count("GE_CONFINEMENT_FIXTURE_APPLIED landlock_tsync=true seccomp_tsync=true")==1 and "exact_child_killed_reaped=true; production_sandbox=false" in text
    blocked=text.count("GE_CONFINEMENT_FIXTURE_UNAVAILABLE enforcement=false")==1
    need(applied!=blocked,"ambiguous synthetic confinement capability receipt");capability="synthetic-only" if applied else "unavailable"
   if names==[probe_name]:need(text.count("CONFINEMENT_PROBE_DENIED ")==1 and "enforcement=false" in text,"missing actual fail-closed capability observation")
  else:
   need(len(rows)==len(names)==len(set(names)) and {n for n,status in rows if status=="ok"}==set(names),"native actual exact roster differs")
 need(ordered==ordinary+special and result["syntheticConfinement"]==capability,"native test group roster incomplete")
 image=j("native-image.json");toolchain=j("native-toolchain-discovery.json")
 need(image["applicationPackage"] is False and image["scope"]=="compiled libtest only" and toolchain["release"]=="1.98.0" and toolchain["privateHome"] is True and toolchain["productBuild"] is False,"native compiled toolchain/authority differs")
 return {"platform":p["platform"],"selected":p["selected"],"artifact":p["artifact"],"sha256":p["sha256"],"rosterSha256":p["rosterSha256"]}
def verify_ci(request,download=archive):
 # Explicit partial-only package route. The Linux direct job was successful
 # even though Windows and the former aggregate failed; no full source claim.
 need(LINUX["run"]==SOURCE_RUN and LINUX["source"]==SOURCE and LINUX["tree"]==SOURCE_TREE and LINUX["parent"]==PRODUCT and LINUX["job"]==162295114372 and LINUX["artifact"]==18121056205 and LINUX["selected"]==626 and LINUX["sha256"]=="066742a28107089f569247f626dadaadf7282f39c81723a2ff3d0f4bae60585c","wrong exact Linux direct source proof")
 verify_commit(request,OLD_PRODUCT,OLD_PRODUCT_TREE);verify_commit(request,IPC_PRODUCT,IPC_PRODUCT_TREE,OLD_PRODUCT);verify_commit(request,PRODUCT,PRODUCT_TREE,IPC_PRODUCT)
 verify_commit(request,SOURCE,SOURCE_TREE,PRODUCT);verify_run(request,SOURCE_RUN,SOURCE,SOURCE_BRANCH,False)
 prior={}
 for p,name,branch,tree,parent in ((FRONTEND,"frontend-sdk",FRONTEND["branch"],FRONTEND["tree"],FRONTEND["parent"]),(MAC,"NON-ADMISSION integrated native Rust (macos-intel)",MAC["branch"],MAC["tree"],MAC["parent"]),(LINUX,"NON-ADMISSION integrated native Rust (linux)",SOURCE_BRANCH,LINUX["tree"],PRODUCT)):
  verify_commit(request,p["source"],tree,parent);verify_run(request,p["run"],p["source"],branch,False)
  verify_job(request(f"/actions/jobs/{p['job']}"),p["run"],p["source"],name,p["job"]);verify_artifact(request,p)
  prior[name]=replay_frontend(download(p),p) if p is FRONTEND else replay_native(download(p),p)
 return {"run":SOURCE_RUN,"source":SOURCE,"sourceTree":SOURCE_TREE,"product":PRODUCT,"productTree":PRODUCT_TREE,"prior":prior,"status":"partial-linux-macos-source-success","fullSourceGate":False,"platformScope":"linux-macos-partial","excludedPlatforms":["windows"],"nativeSourceTested":["linux-x86_64","macos-x86_64"],"armRuntimeVerified":False,"physicalCoexistenceVerified":False,"productionAuthority":False}
def verify_previous_no_build(request,receipt,download=archive):
 verify_commit(request,PREVIOUS,PREVIOUS_TREE,PRODUCT)
 run=request(f"/actions/runs/{PREVIOUS_RUN}")
 need(run.get("id")==PREVIOUS_RUN and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("event")=="workflow_dispatch" and run.get("head_branch")==ORIGINAL_PARTIAL_REF.removeprefix("refs/heads/") and run.get("head_sha")==PREVIOUS and run.get("path")==WORKFLOW and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion") in ("failure","cancelled"),"earlier exact package attempt not terminal unsuccessful")
 prev=request(f"/actions/runs/{PREVIOUS_RUN}/jobs?filter=all&per_page=100")
 jobs=prev.get("jobs",[])
 need(prev.get("total_count")==len(jobs)==5 and {j.get("id") for j in jobs}==set(PREVIOUS_JOBS)|{162319369777},"earlier package job roster changed")
 for j in jobs:
  jid=j["id"]
  if jid==162319369777:
   verify_job(j,PREVIOUS_RUN,PREVIOUS,"source-gate",jid);continue
  name="Partial Linux/macOS unsigned isolated Worker Preview V5 ("+PREVIOUS_JOBS[jid]+")"
  need(j.get("name")==name and j.get("run_id")==PREVIOUS_RUN and j.get("head_sha")==PREVIOUS and j.get("status")=="completed","earlier package job still active or foreign")
  steps=j.get("steps",[])
  if jid==162319512518 and j.get("conclusion")=="cancelled" and not steps:continue
  step={s.get("name"):s for s in steps}
  need(j.get("conclusion")=="failure" and len(step)==len(steps) and step.get("Local source guards",{}).get("conclusion")=="failure" and all(step.get(n,{}).get("status")=="completed" and step.get(n,{}).get("conclusion")=="skipped" for n in ("Build locked standalone Worker exactly once (never execute)","Build isolated thin candidate installer exactly once","Native package inspection / exact held resource bytes")),"earlier package may have built output; refuse duplicate")
 artifacts=request(f"/actions/runs/{PREVIOUS_RUN}/artifacts?per_page=100")
 need(artifacts.get("total_count")==1 and [a.get("id") for a in artifacts.get("artifacts",[])]==[PREVIOUS_SCOPE["artifact"]],"unexpected earlier package output")
 verify_artifact(request,PREVIOUS_SCOPE)
 with open_proof(download(PREVIOUS_SCOPE),PREVIOUS_SCOPE) as z:
  need(z.namelist()==["refactor-preview-v5-composite-source.json"] and json.loads(z.read(z.namelist()[0]))==receipt,"earlier successful source receipt differs")
 return {"run":PREVIOUS_RUN,"source":PREVIOUS,"tree":PREVIOUS_TREE,"sourceGateArtifact":PREVIOUS_SCOPE["artifact"],"sourceGateSha256":PREVIOUS_SCOPE["sha256"],"workerBuilds":0,"applicationPackageBuilds":0,"packageOutputs":0}
def verify_linux_failed_no_package(request,receipt,download=archive):
 verify_commit(request,FAILED_LINUX_SOURCE,FAILED_LINUX_TREE,PREVIOUS)
 run=request(f"/actions/runs/{FAILED_LINUX_RUN}")
 need(run.get("id")==FAILED_LINUX_RUN and run.get("repository",{}).get("id")==1460836179 and run.get("head_repository",{}).get("id")==1460836179 and run.get("event")=="workflow_dispatch" and run.get("head_branch")==ORIGINAL_PARTIAL_REF.removeprefix("refs/heads/") and run.get("head_sha")==FAILED_LINUX_SOURCE and run.get("path")==WORKFLOW and run.get("run_attempt")==1 and run.get("status") in ("in_progress","completed"),"wrong exact preceding Linux packaging attempt")
 verify_job(request("/actions/jobs/162325381805"),FAILED_LINUX_RUN,FAILED_LINUX_SOURCE,"source-gate",162325381805)
 for jid,target in FAILED_LINUX_JOBS.items():
  j=request(f"/actions/jobs/{jid}");steps=j.get("steps",[]);by={s.get("name"):s for s in steps}
  need(j.get("id")==jid and j.get("name")=="Partial Linux/macOS unsigned isolated Worker Preview V5 ("+target+")" and j.get("run_id")==FAILED_LINUX_RUN and j.get("head_sha")==FAILED_LINUX_SOURCE and j.get("status")=="completed" and j.get("conclusion")=="failure" and len(by)==len(steps) and by.get("Local source guards",{}).get("conclusion")=="success" and by.get("Build locked standalone Worker exactly once (never execute)",{}).get("conclusion")=="failure" and all(by.get(n,{}).get("status")=="completed" and by.get(n,{}).get("conclusion")=="skipped" for n in ("Build isolated thin candidate installer exactly once","Native package inspection / exact held resource bytes")),"earlier Linux may have packaged or still active; refuse duplicate")
 artifacts=request(f"/actions/runs/{FAILED_LINUX_RUN}/artifacts?per_page=100")
 rows=artifacts.get("artifacts",[])
 allowed={FAILED_LINUX_SCOPE["name"],*("PARTIAL-LINUX-MACOS-UNSIGNED-NONAUTHORITATIVE-GitEverything-Refactor-Preview-V5-Worker-"+t+"-"+FAILED_LINUX_SOURCE for t in ("x86_64-apple-darwin","aarch64-apple-darwin"))}
 need(artifacts.get("total_count")==len(rows) and len({a.get("name") for a in rows})==len(rows) and set(a.get("name") for a in rows)<=allowed and sum(a.get("id")==FAILED_LINUX_SCOPE["artifact"] for a in rows)==1,"earlier Linux package or unexpected output exists")
 verify_artifact(request,FAILED_LINUX_SCOPE)
 with open_proof(download(FAILED_LINUX_SCOPE),FAILED_LINUX_SCOPE) as z:
  need(z.namelist()==["refactor-preview-v5-composite-source.json"] and json.loads(z.read(z.namelist()[0]))==receipt,"earlier corrected source gate receipt differs")
 return {"run":FAILED_LINUX_RUN,"source":FAILED_LINUX_SOURCE,"tree":FAILED_LINUX_TREE,"jobs":sorted(FAILED_LINUX_JOBS),"sourceGateArtifact":FAILED_LINUX_SCOPE["artifact"],"sourceGateSha256":FAILED_LINUX_SCOPE["sha256"],"workerStageFailedAfterCargo":True,"workerArtifactsReusable":False,"applicationPackageBuilds":0,"linuxPackageOutputs":0,"otherPlatformsRetained":True}

SCOPE_FAILED="23be4dc33e5d686c7bc1ebe50c49f75583d03f17"
SCOPE_FAILED_TREE="f9dd827eb486b76ca084cdd4d646dc4e1a2c3e13"
SCOPE_FAILED_RUN=52484599401
OLD_UPLOAD="Run actions/upload-artifact@v7"
def verify_old_native_steps(steps,arch):
 expected=[
  ("Set up job","success"),("Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1","success"),
  ("Exact immutable source and scope","success"),("Run pnpm/action-setup@v6.1.1","success"),
  ("Run actions/setup-node@v7.1.0","success"),("Exact native Rust toolchain","success"),
  ("Actual compiled V5 identity and older/stable profile exclusion","success"),
  ("Linux native musl prerequisites and exact Rust target","success"),
  ("Pin x86_64 AppImage tools (ARM64 uses native Debian package)","success" if arch=="x86_64" else "skipped"),
  ("Local source guards","success"),("Prepare isolated candidate config","success"),
  ("Plan and apply exact candidate resource mapping before staging","success"),
  ("Build locked standalone Worker exactly once (never execute)","failure"),("Install frontend dependencies","skipped"),
  ("Build isolated thin candidate installer exactly once","skipped"),("Guard x86_64 Linux AppImage startup","skipped"),
  ("Native package inspection / exact held resource bytes","skipped"),(OLD_UPLOAD,"skipped"),
  ("Preserve completed Worker and candidate bytes for independent failure inspection only","skipped"),(OLD_UPLOAD,"skipped"),
  ("Post Run actions/setup-node@v7.1.0","skipped"),("Post Run pnpm/action-setup@v6.1.1","success"),
  ("Post Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1","success"),("Complete job","success")]
 need(arch in ("x86_64","aarch64") and [(x.get("name"),x.get("conclusion")) for x in steps]==expected and all(x.get("status")=="completed" for x in steps) and len({x.get("number") for x in steps})==len(steps) and all(type(x.get("number")) is int for x in steps),"last Linux exact ordered steps differ")
 # Exact two separate normal-delivery and quarantine-upload steps, both skipped.
 # No generic duplicate-name exception: entire actual ordered roster fixed.
def verify_scope_failed(request):
 verify_commit(request,SCOPE_FAILED,SCOPE_FAILED_TREE,NEW_PARENT)
 r=request(f"/actions/runs/{SCOPE_FAILED_RUN}")
 need(r.get("id")==SCOPE_FAILED_RUN and r.get("repository",{}).get("id")==r.get("head_repository",{}).get("id")==1460836179 and r.get("head_sha")==SCOPE_FAILED and r.get("head_branch")==REF.removeprefix("refs/heads/") and r.get("event")=="workflow_dispatch" and r.get("path")==WORKFLOW and r.get("run_attempt")==1 and r.get("status")=="completed" and r.get("conclusion")=="failure","failed scope run not exact terminal")
 jobs=request(f"/actions/runs/{SCOPE_FAILED_RUN}/jobs?filter=all&per_page=100")
 need(jobs.get("total_count")==2 and {j.get("id") for j in jobs.get("jobs",[])}=={162367315758,162367485312},"unexpected prior scope-only job roster")
 expected=(("Set up job","success"),("Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1","success"),("Run python3 -B .github/scripts/refactor-preview-v5-gate.test.py","success"),("Exact source CI actual successful jobs and product parent","failure"),("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","skipped"),("Post Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1","success"),("Complete job","success"))
 for j in jobs["jobs"]:
  need(j.get("run_id")==SCOPE_FAILED_RUN and j.get("head_sha")==SCOPE_FAILED and j.get("status")=="completed","foreign prior scope-only job")
  if j["id"]==162367315758:
   steps=j.get("steps",[]);need(j.get("name")=="source-gate" and j.get("conclusion")=="failure" and tuple((x.get("name"),x.get("conclusion")) for x in steps)==expected and all(x.get("status")=="completed" for x in steps),"prior source gate did not fail before artifact")
  else:
   need(j.get("name")=="Partial Linux-only recovery unsigned isolated Worker Preview V5 (${{ matrix.target }})" and j.get("conclusion")=="skipped" and not j.get("steps"),"prior native candidate not entirely skipped")
 a=request(f"/actions/runs/{SCOPE_FAILED_RUN}/artifacts?per_page=100")
 need(a.get("total_count")==0 and a.get("artifacts")==[],"prior scope failure produced artifact")
 return {"run":SCOPE_FAILED_RUN,"source":SCOPE_FAILED,"tree":SCOPE_FAILED_TREE,"workerBuilds":0,"applicationPackageBuilds":0,"artifacts":0,"nativeMatrixSkipped":True}

def verify_last_attempt(request,receipt,download=archive):
 verify_commit(request,NEW_PARENT,NEW_PARENT_TREE,FAILED_LINUX_SOURCE)
 run=request("/actions/runs/52478305098")
 need(run.get("id")==52478305098 and run.get("repository",{}).get("id")==run.get("head_repository",{}).get("id")==1460836179 and run.get("event")=="workflow_dispatch" and run.get("head_branch")==OLD_LINUX_REF.removeprefix("refs/heads/") and run.get("head_sha")==NEW_PARENT and run.get("path")==WORKFLOW and run.get("run_attempt")==1 and run.get("status")=="completed" and run.get("conclusion")=="failure","last exact Linux attempt not terminal")
 verify_job(request("/actions/jobs/162346353503"),52478305098,NEW_PARENT,"source-gate",162346353503)
 for jid,target in ((162346578016,"x86_64-unknown-linux-gnu"),(162346578148,"aarch64-unknown-linux-gnu")):
  j=request(f"/actions/jobs/{jid}");steps=j.get("steps",[])
  need(j.get("id")==jid and j.get("name")=="Partial Linux-only recovery unsigned isolated Worker Preview V5 ("+target+")" and j.get("run_id")==52478305098 and j.get("head_sha")==NEW_PARENT and j.get("status")=="completed" and j.get("conclusion")=="failure","last Linux job identity differs")
  verify_old_native_steps(steps,target.removesuffix("-unknown-linux-gnu"))
 artifacts=request("/actions/runs/52478305098/artifacts?per_page=100")
 need(artifacts.get("total_count")==1 and [x.get("id") for x in artifacts.get("artifacts",[])]==[LAST_SCOPE["artifact"]],"last attempt retained unexpected output")
 verify_artifact(request,LAST_SCOPE)
 with open_proof(download(LAST_SCOPE),LAST_SCOPE) as z:
  need(z.namelist()==["refactor-preview-v5-composite-source.json"] and json.loads(z.read(z.namelist()[0]))==receipt,"last source gate receipt differs")
 return {"run":52478305098,"source":NEW_PARENT,"tree":NEW_PARENT_TREE,"workerArtifactsReusable":False,"applicationPackageBuilds":0,"linuxPackageOutputs":0,"sourceGateArtifact":LAST_SCOPE["artifact"],"sourceGateSha256":LAST_SCOPE["sha256"]}

def verify_layout_raw(raw,p,arch):
 sys.path.insert(0,str(ROOT/"plugin-host/ci"))
 import preview_worker_linker_layout as layout
 need(len(raw)==p["size"] and digest(raw)==p["sha256"],"wrong qualification raw")
 with zipfile.ZipFile(io.BytesIO(raw)) as z:
  expected={"default.ld","padded.ld","inert-layout-proof.json"}|{f"{kind}-{i}.elf" for kind in ("default","padded") for i in range(3)}
  need(set(z.namelist())==expected and len(z.namelist())==9 and sum(x.file_size for x in z.infolist())<=64*1024*1024 and z.testzip() is None,"wrong inert archive roster")
  d=json.loads(z.read("inert-layout-proof.json"));pins=layout.QUALIFIED[arch]
  need(d["sourceSha"]==LAYOUT_SOURCE and d["sourceTree"]==LAYOUT_TREE and d["parent"]==NEW_PARENT and d["parentTree"]==NEW_PARENT_TREE and d["arch"]==arch and d["parserSha256"]==layout.parser.PARSER_SHA and all(d[k]==v for k,v in pins.items()) and d["qualificationOnly"] is True and all(d[k] is False for k in ("workerBuild","appBuild","packageBuild","targetExecuted","productionAuthority")),"wrong exact qualification scope")
  default=z.read("default.ld");padded=z.read("padded.ld")
  need(digest(default)==pins["defaultScriptSha256"] and digest(padded)==pins["paddedScriptSha256"] and layout.pad_script(default.decode()).encode()==padded,"qualification script differs")
  need(len(d["fixtures"])==3,"missing exact inert fixtures")
  for i,row in enumerate(d["fixtures"]):
   need(row["variant"]==list(layout.VARIANTS[i]),"wrong variant")
   for kind in ("default","padded"):
    b=z.read(f"{kind}-{i}.elf");claim=row[kind];structure=layout.read_structure(b,arch)
    need(claim["bytes"]==len(b) and claim["sha256"]==digest(b) and claim["layout"]==structure,"inert actual ELF differs")
    for page,reported in zip(layout.PAGES,claim["pages"],strict=True):
     problems=layout.overlap(structure,page)
     need(reported=={"page":page,"acceptedByUnchangedRustParser":not problems,"problems":problems} and (kind!="padded" or not problems),"inert parser proof differs")
    if kind=="padded":need(structure["relroVaddr"]%65536==structure["relroEnd"]%65536==0,"inert RELRO lost")
  need(any([x["acceptedByUnchangedRustParser"] for x in row["default"]["pages"]]==[True,True,False] for row in d["fixtures"]),"missing failure reproduction")
 return {"arch":arch,"artifact":p["artifact"],"sha256":p["sha256"],"defaultScriptSha256":pins["defaultScriptSha256"],"paddedScriptSha256":pins["paddedScriptSha256"],"inertQualificationOnly":True}
def verify_layout(request,download=archive):
 verify_commit(request,LAYOUT_SOURCE,LAYOUT_TREE,NEW_PARENT)
 verify_run(request,LAYOUT_RUN,LAYOUT_SOURCE,LAYOUT_BRANCH,True)
 result=[]
 for arch,p in LAYOUT.items():
  p=dict(p,name=f"NON-ADMISSION-v5-inert-layout-{arch}-{LAYOUT_SOURCE}",run=LAYOUT_RUN,source=LAYOUT_SOURCE)
  verify_job(request(f"/actions/jobs/{p['job']}"),LAYOUT_RUN,LAYOUT_SOURCE,f"Inert GNU ELF layout and unchanged parser ({arch})",p["job"])
  verify_artifact(request,p);result.append(verify_layout_raw(download(p),p,arch))
 return {"run":LAYOUT_RUN,"source":LAYOUT_SOURCE,"tree":LAYOUT_TREE,"qualified":result,"workerBuilds":0}

def verify_local(env):
 need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and env.get("GITHUB_RUN_ATTEMPT")=="1","wrong isolated hosted workflow")
 head,tree=git("rev-parse","HEAD"),git("rev-parse","HEAD^{tree}")
 need(re.fullmatch("[0-9a-f]{40}",head) and re.fullmatch("[0-9a-f]{40}",tree) and head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA")==env.get("GE_EXPECTED_SOURCE_SHA") and tree==env.get("GE_EXPECTED_SOURCE_TREE"),"wrong exact package candidate source/tree")
 need(git("show","-s","--format=%P","HEAD")==SCOPE_FAILED and git("rev-parse",SCOPE_FAILED+"^{tree}")==SCOPE_FAILED_TREE and git("show","-s","--format=%P",SCOPE_FAILED)==NEW_PARENT and git("rev-parse",NEW_PARENT+"^{tree}")==NEW_PARENT_TREE and git("show","-s","--format=%P",NEW_PARENT)==FAILED_LINUX_SOURCE and git("rev-parse",FAILED_LINUX_SOURCE+"^{tree}")==FAILED_LINUX_TREE and git("show","-s","--format=%P",FAILED_LINUX_SOURCE)==PREVIOUS and git("rev-parse",PREVIOUS+"^{tree}")==PREVIOUS_TREE and git("show","-s","--format=%P",PREVIOUS)==PRODUCT and git("rev-parse",PRODUCT+"^{tree}")==PRODUCT_TREE,"wrong exact tested product parent")
 need(set(git("diff","--name-only","--no-renames",SCOPE_FAILED,head).splitlines())=={WORKFLOW,".github/scripts/refactor-preview-v5-gate.py",".github/scripts/refactor-preview-v5-gate.test.py"} and set(git("diff","--name-only","--no-renames",NEW_PARENT,head).splitlines())==LAYOUT_FILES and set(git("diff","--name-only","--no-renames",PRODUCT,head).splitlines())==FILES and not git("status","--porcelain","--untracked-files=all"),"unreviewed package-only change or dirty source")
 git("diff","--check",PRODUCT,head)
 event=json.loads(pathlib.Path(env["GITHUB_EVENT_PATH"]).read_text())
 need(event.get("repository",{}).get("id")==1460836179 and event.get("repository",{}).get("owner",{}).get("id")==1191872 and event.get("inputs")=={"expected_source":head,"expected_tree":tree,"candidate_only":"true"},"wrong exact candidate-only event")
 return head,tree
def identity_probe():
 root=pathlib.Path(os.environ["RUNNER_TEMP"]).resolve(strict=True)/"v5-identity-probe"
 root.mkdir()
 impl=ROOT/"src-tauri/src/app_identity.rs"
 test=root/"identity_test.rs"
 test.write_text("mod error { pub enum AppError { Command(String) } pub type AppResult<T> = Result<T,AppError>; }\n"
  +"#[path="+json.dumps(str(impl.resolve(strict=True)))+"] mod app_identity;\n"
  +"#[test] fn exact_compiled_v5_profile() { assert_eq!(app_identity::APP_IDENTIFIER, app_identity::REFACTOR_PREVIEW_V5_IDENTIFIER); assert!(app_identity::preview_bundle_matches(app_identity::REFACTOR_PREVIEW_V5_IDENTIFIER)); assert!(!app_identity::preview_bundle_matches(app_identity::REFACTOR_PREVIEW_V3_IDENTIFIER)); assert!(!app_identity::preview_bundle_matches(app_identity::REFACTOR_PREVIEW_V4_IDENTIFIER)); assert!(!app_identity::preview_bundle_matches(app_identity::FORK_STABLE_IDENTIFIER)); assert!(app_identity::require_external_registration().is_err()); }\n",encoding="utf-8")
 exe=root/("identity_test.exe" if os.name=="nt" else "identity_test")
 env=dict(os.environ,GITDESKTOP_REFACTOR_PREVIEW="1",GITDESKTOP_REFACTOR_PREVIEW_V5="1")
 subprocess.run(["rustc","+1.98.0","--edition=2021","--test",str(test),"-o",str(exe)],env=env,check=True,timeout=120)
 result=subprocess.check_output([str(exe),"--test-threads=1"],env=env,timeout=30,text=True)
 need("2 passed; 0 failed; 0 ignored" in result,"actual compiled V5 identity tests did not pass")
 (root.parent/"refactor-preview-v5-identity-unit.log").write_text(result,encoding="utf-8")
 print(result)
def main():
 need(sys.argv[1:] in (["scope"],["consumer"],["identity"]),"wrong exact package gate phase")
 head,tree=verify_local(os.environ)
 if sys.argv[1]=="scope":
  receipt=verify_ci(api)
  receipt["priorPackageAttempt"]=verify_previous_no_build(api,receipt)
  receipt["priorLinuxAttempt"]=verify_linux_failed_no_package(api,receipt)
  receipt["lastLinuxAttempt"]=verify_last_attempt(api,receipt)
  receipt["linkerQualification"]=verify_layout(api)
  receipt["priorScopeOnlyFailure"]=verify_scope_failed(api)
  with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a",encoding="utf-8",newline="\n") as f:f.write("source_gate="+PARTIAL_TOKEN+"\n")
  print(json.dumps(receipt,sort_keys=True))
 else:
  need(os.environ.get("GE_V5_SOURCE_GATE")==PARTIAL_TOKEN and os.environ.get("GE_V5_PLATFORM_SCOPE")=="linux-macos-partial" and os.environ.get("RUNNER_OS") in ("Linux","macOS"),"partial platform source gate not passed")
  if sys.argv[1]=="identity":identity_probe()
  else:print(json.dumps({"candidate":head,"tree":tree,"sourceCiRun":SOURCE_RUN,"fullSourceGate":False,"platformScope":"linux-macos-partial","productionAuthority":False}))
if __name__=="__main__":main()
