"""Exact V5 package-only scope and successful pre-existing source CI gate.
No deployment, no Worker execution, no release or signing privileges.
"""
import hashlib, io, json, os, pathlib, re, subprocess, sys, urllib.request, zipfile
ROOT=pathlib.Path(__file__).resolve().parents[2]
REPO="flowforever/GitEverything"
REF="refs/heads/experiment/plugin-refactor-worker-candidate-windows-x64"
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
PARTIAL_TOKEN="windows-x64-differential-52478968251"
FRONTEND={"run":52455675271,"job":162272364079,"source":"9d63cd12cd2d8d8f8b35efa56decf4ea68297fb5","tree":"3329bfd4bf29cf069a1127a36227a7e2e5e132ac","parent":OLD_PRODUCT,"branch":"test/plugin-integrated-full-software-source","artifact":18117696922,"size":344156,"sha256":"45293a245e9c3379b390372f8e2ed5f837950afdc86f28f1522db3177dddc569","name":"plugin-integrated-frontend-sdk-52455675271-attempt-1","members":12,"component":6018,"suites":1278,"sdk":105}
MAC={"run":52459194879,"job":162283858823,"source":"e7d23721fc9ceb49e00268c2601e1334009feea7","tree":"338ed70f01bab27876295d443393ce3c1bf74378","parent":IPC_PRODUCT,"branch":"test/plugin-integrated-full-source-native-recovery","artifact":18119988202,"size":171573,"sha256":"093b733cd5cf994fa0753ced0f35fa91af222808efa2d31e98de141c8c1636ba","name":"plugin-integrated-native-macos-intel-52459194879-attempt-1","members":17,"platform":"macos-intel","compiled":5071,"selected":590,"rosterSha256":"ed7ba9d2688516d004a539551e232cfb65b4267bf5d22bb9846eef72c18c69f3"}
LINUX={'run': 52462601834, 'job': 162295114372, 'source': '733ba0d326e6143ef252edbb59f1256a425e3ce2', 'tree': 'bceaaa9018202b5df2f527527a7bd00687f817ad', 'parent': 'f7c9e501d2d8cf3caaa3145ad71871f920ef1016', 'artifact': 18121056205, 'size': 181400, 'sha256': '066742a28107089f569247f626dadaadf7282f39c81723a2ff3d0f4bae60585c', 'name': 'plugin-integrated-native-linux-52462601834-attempt-1', 'members': 21, 'platform': 'linux', 'compiled': 5098, 'selected': 626, 'rosterSha256': 'b98e4eb6a63b7cf5caf5eedb91d482277e629d4084668d48bbdd0e8695387e79'}
DEV_MOVE={"priorProduct":IPC_PRODUCT,"priorTree":IPC_PRODUCT_TREE,"oldBlob":"7de104ddd7931bacb7498cfa389fe3c99333a016","newBlob":"23ea0743b3ec9b6f7758e14d66e0b2b3fc07646e","lockBlob":"430fdd83159ea46a392586d8dc3e7900ea2e3b9e"}
MAC_DEFERRED={"run":MAC["run"],"attempt":1,"job":MAC["job"],"source":MAC["source"],"sourceTree":MAC["tree"],"claimed":False}
FILES={
 WORKFLOW,".github/workflows/refactor-worker-preview-candidate.yml",
 ".github/scripts/refactor-preview-v5-gate.py",".github/scripts/refactor-preview-v5-gate.test.py",
 ".github/scripts/refactor-preview-config.mjs",".github/scripts/refactor-preview-config.test.mjs",
 ".github/scripts/refactor-preview-artifact.mjs",
 "plugin-host/ci/preview_worker_package.py","plugin-host/ci/preview_worker_package.test.py","plugin-host/ci/preview_worker_resources.py","plugin-host/ci/preview_worker_resources.test.py",
 "src-tauri/src/app_identity.rs","src-tauri/src/lib.rs","src-tauri/build.rs","src/lib/app-display-name.ts",
}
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

CORRECTED_PRODUCT="bd284df5e2f14abd8bde699b5d8f98b4c9c11922"
CORRECTED_TREE="1f2c3742dc082187adfe0cab3370d003fd36bbe0"
CORRECTED_FILES={"src-tauri/src/extensions/registry.rs":"017273541b7009acb298b0b1aabf2371311804ea","src-tauri/src/extensions/registry/passive_slots.rs":"b7fef29100361b0d7559f973dcc68276395be53e","src-tauri/src/extensions/registry/windows_commit.rs":"aa7459cf6fa98cd2a9c87e4bfa317184e6769e9c"}
WINDOWS_OLD={"run":52470057402,"job":162319562030,"source":"dd90060a352c905db9fae5263abf164d6dafc81b","tree":"b1dde90a0d8f9dee4fb1732cb2eacf325ed91365","artifact":18123436306,"size":146278,"sha256":"fbde20b5d28a96e5dc07e6f53018840c0a687c0303e94edfd98ca523f8e77f63","image":"8be3cfad81b4a9e191601a16b7b6ad1f4d4ac3ab973281e0a08ebece5fd1d9df","roster":"44a1eb952623c9e92b5b72b63eb51d409fea47fb1e334ab58ca4aa81171e3a1c"}
EXPECTED_FAILURES={"extensions::registry::passive_slots::tests::"+x for x in ("passive_slot_downgrade_isolated_legacy_unchanged_and_no_persisted_enable","passive_slot_older_writer_duplicate_conflict_visible_and_exact_remove","passive_slot_update_in_namespace_atomic_no_transfer_and_no_inherited_enable")}

WINDOWS_OLD.update(name="plugin-integrated-native-windows-52470057402-attempt-1",members=18)
WINDOWS_V4={"run":52478968251,"job":162348824982,"source":"edac813d6ef8a916c9d144f5ffa44e0e327abab0","tree":"d5b7048c3ec0c42bf80adc1a8ff34f3b4284bbed","artifact":18127615972,"size":129320,"sha256":"54d18c6d32224d954590119fb9474b44f09e8abdcf8b3e86f0de36f1d7192ac7","name":"registry-targeted-native-52478968251-attempt-1","members":17,"image":"1abbabdf4cadf514a1810bce29ad27c6a03ca2cdb2a9193a7b28580005fc1301"}
NEW_TESTS={"extensions::registry::windows_commit::tests::"+x for x in ("windows_classic_registry_replace_observation","windows_posix_commit_retains_old_held_identity_and_bytes","windows_posix_commit_unsupported_preserves_exact_old_image","windows_posix_commit_rejects_replaced_target_before_rename")}
def verify_prior_raw(raw):
    p=WINDOWS_OLD;need(len(raw)==p["size"] and digest(raw)==p["sha256"],"wrong prior actual raw digest")
    pf="plugin-integrated-native-proof/";files=["native-image.json","native-listed.txt","native-listed.stderr","native-result.json","native-roster.json","native-tests-01.log","native-tests-01.stderr","native-tests-02.log","native-tests-02.stderr","native-tests-03.log","native-tests-03.stderr","previous-loader-failure.json","native-toolchain-discovery.json","windows-native-launch.json","reuse-producer.json","windows-native-list-status.json","windows-sxs-context.json"]
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        need(set(z.namelist())=={pf+x for x in files}|{"plugin-integrated-native-scope.json"} and len(z.namelist())==18 and z.testzip() is None and sum(x.file_size for x in z.infolist())<=2*1024*1024,"wrong exact prior artifact roster/CRC")
        scope=json.loads(z.read("plugin-integrated-native-scope.json"));r=json.loads(z.read(pf+"native-roster.json"));result=json.loads(z.read(pf+"native-result.json"));status=json.loads(z.read(pf+"windows-native-list-status.json"));sxs=json.loads(z.read(pf+"windows-sxs-context.json"))
        need(scope["sourceSha"]==p["source"] and scope["sourceTree"]==p["tree"] and scope["integratedParent"]==PRODUCT and scope["integratedParentTree"]==PRODUCT_TREE and scope["cargoCompile"] is False and scope["productionAppBuild"] is False,"wrong previously verified exact source")
        need(status["imageSha256"]==sxs["imageSha256"]==p["image"] and status["exitCode"]==0 and sxs["createActCtx"] is True and sxs["queryActCtx"] is True and sxs["rootManifestExact"] is True,"prior loader recovery was not actual")
        need(r["compiledTotal"]==5079 and len(r["selected"])==len(set(r["selected"]))==579 and digest(("\n".join(sorted(r["selected"]))+"\n").encode())==p["roster"] and result["selectedCount"]==579 and result["passedCount"]==475,"wrong prior raw native roster")
        rows=[]
        for i,(passed,failed) in enumerate(((297,0),(178,0),(101,3)),1):
            log=z.read(pf+f"native-tests-{i:02d}.log").decode();res=re.findall(r"(?m)^test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out",log)
            need(len(res)==1 and tuple(map(int,res[0][:4]))==(passed,failed,0,0),"wrong actual prior test group count")
            records=re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. (ok|FAILED|ignored)$",log);need(len(records)==passed+failed,"wrong prior actual test observations");rows+=records
            if failed:need(log.count('Cannot commit extension registry.')==3,"wrong prior actual failure boundary")
        need(len(rows)==len({n for n,_ in rows})==579 and set(r["selected"])=={n for n,_ in rows} and {n for n,v in rows if v=="FAILED"}==EXPECTED_FAILURES and sum(v=="ok" for _,v in rows)==576,"prior actual native test evidence differs")
        fe=scope["retainedFrontendProof"];lin=scope["retainedNativeLinux"];mac=scope["retainedNativeMac"]
        need(fe["receipt"]["componentPassed"]>=6009 and fe["receipt"]["sdkPassed"]>=102 and all(x==0 for x in fe["receipt"]["actualExits"].values()) and lin["selected"]==626 and mac["passed"]==590,"prior retained non-Windows source evidence differs")
    return {"source":p["source"],"tree":p["tree"],"artifact":p["artifact"],"sha256":p["sha256"],"selected":579,"actualPassed":576,"actualFailed":3,"failureNames":sorted(EXPECTED_FAILURES),"priorProofHistoricalOnly":True,"priorFrontendProof":fe,"priorLinuxProof":lin,"priorMacProof":mac,"prior576Reexecuted":False}

def replay_windows_v4(raw,p=WINDOWS_V4):
 z=open_proof(raw,p);prefix="registry-targeted-native-proof/"
 scope_raw=z.read("registry-targeted-native-scope.json");need(scope_raw==z.read("registry-targeted-native-scope-after.json"),"native V4 scope changed")
 scope=json.loads(scope_raw);need(scope["sourceSha"]==p["source"] and scope["sourceTree"]==p["tree"] and scope["productTree"]==CORRECTED_TREE and scope["targetedOnly"] is True and scope["applicationPackage"] is False,"wrong V4 product source")
 j=lambda name:json.loads(z.read(prefix+name))
 primitive=j("native-primitive.json");ops=primitive["operations"]
 need(primitive["complete"] is primitive["cleanupComplete"] is True and len(ops)==63 and [x for x in ops if not x["success"]]==[{"step":"initial-no-replace","success":False,"win32":183},{"step":"classic-movefileex-observation","success":False,"win32":5}],"exact native primitive incomplete")
 need([x for x in ops if x["step"] in ("initial-no-replace","replace-held","classic-movefileex-observation")]==[{"step":"initial-no-replace","success":True,"win32":0},{"step":"initial-no-replace","success":False,"win32":183},{"step":"replace-held","success":True,"win32":0},{"step":"classic-movefileex-observation","success":False,"win32":5}],"wrong exact native rename observations")
 result=j("native-targeted-result.json");roster=j("native-roster.json");need(result["sourceSha"]==p["source"] and result["sourceTree"]==p["tree"] and result["compileCount"]==1 and result["passed"]==7 and result["failed"]==result["ignored"]==0 and result["classic"]=={"success":False,"win32":5} and set(result["selected"])==set(roster["selected"])==EXPECTED_FAILURES|NEW_TESTS and len(result["selected"])==7 and roster["compiledTotal"]==5083 and not roster["unrelatedExecuted"],"wrong exact targeted V4 roster or result")
 need(all(result[k] is False for k in ("applicationPackage","workerLaunch","providerLaunch","prior576Reexecuted","fullWindowsRegression","externalOlderWriterCompatibility")),"wrong targeted proof authority")
 for name in ("native-list-status.json","native-test-status.json"):
  row=j(name);need(row["exitCode"]==0 and row["imageSha256"]==p["image"]==result["imageSha256"],"wrong actual V4 executable")
 log=z.read(prefix+"targeted-native-tests.log").decode().replace("\r\n","\n")
 log=log.replace(" ... WINDOWS_CLASSIC_REGISTRY_REPLACE success=false win32=5\nok"," ... ok")
 need(set(re.findall(r"(?m)^test ([A-Za-z0-9_:]+) \.\.\. ok$",log))==EXPECTED_FAILURES|NEW_TESTS and "test result: ok. 7 passed; 0 failed; 0 ignored;" in log and not z.read(prefix+"targeted-native-tests.stderr"),"raw V4 seven exact successful tests differ")
 return {"artifact":p["artifact"],"sha256":p["sha256"],"source":p["source"],"productTree":CORRECTED_TREE,"actualTargetedPassed":7,"originalFailedCorrected":3,"primitiveComplete":True,"classicWin32":5,"fullWindowsRegression":False}
def verify_windows(request,download):
 old=WINDOWS_OLD;new=WINDOWS_V4
 verify_commit(request,old["source"],old["tree"],PRODUCT);verify_run(request,old["run"],old["source"],"test/plugin-integrated-native-windows-manifest-reuse",False);verify_artifact(request,old)
 job=request(f"/actions/jobs/{old['job']}");need(job["id"]==old["job"] and job["run_id"]==old["run"] and job["head_sha"]==old["source"] and job["status"]=="completed" and job["conclusion"]=="failure" and job["name"]=="NON-ADMISSION integrated native Rust (windows)","wrong prior original Windows job")
 retained=verify_prior_raw(download(old))
 verify_commit(request,new["source"],new["tree"],PRODUCT);verify_run(request,new["run"],new["source"],"test/plugin-integrated-windows-registry-targeted-v4",True);verify_artifact(request,new)
 verify_job(request(f"/actions/jobs/{new['job']}"),new["run"],new["source"],"native",new["job"])
 aggregate=request("/actions/jobs/162352899235");verify_job(aggregate,new["run"],new["source"],"aggregate",162352899235)
 return {"original":retained,"correction":replay_windows_v4(download(new),new),"differentialOnly":True,"fullWindowsRegression":False}
PREVIOUS_PACKAGE="174ad0d272ba800f873e75f4bd2ed5755f48e1a0"
PREVIOUS_PACKAGE_TREE="5daa38f3c9da4b8cb16bc614133f015b225a8bf0"
PREVIOUS_RUN=52482899886
PREVIOUS_JOB=162361920363
PREVIOUS_GATE={"run":PREVIOUS_RUN,"source":PREVIOUS_PACKAGE,"artifact":18127498421,"name":"V5-windows-x64-differential-preview-source-gate-52482899886","size":14968,"sha256":"97c6067aaecd4cc08d787716d976e6c6cb24fee8040a5a706b12cf2ce744c14b","members":1}
NO_BUILD_STEPS=("Prepare isolated candidate config","Plan and apply exact candidate resource mapping before staging","Build locked standalone Worker exactly once (never execute)","Install frontend dependencies","Build isolated thin candidate installer exactly once","Native package inspection / exact held resource bytes","Run actions/upload-artifact@v7")
def replay_previous_gate(raw):
 z=open_proof(raw,PREVIOUS_GATE)
 need(z.namelist()==["refactor-preview-v5-composite-source.json"],"wrong previous source gate roster")
 d=json.loads(z.read(z.namelist()[0]))
 need(d["product"]==CORRECTED_PRODUCT and d["productTree"]==CORRECTED_TREE and d["baseProduct"]==PRODUCT and d["baseProductTree"]==PRODUCT_TREE and d["source"]==WINDOWS_V4["source"] and d["sourceTree"]==WINDOWS_V4["tree"] and d["windows"]["correction"]["actualTargetedPassed"]==7 and d["windows"]["original"]["actualPassed"]==576 and d["windows"]["original"]["actualFailed"]==3 and d["fullSourceGate"] is d["fullWindowsRegression"] is d["productionAuthority"] is False,"wrong prior successful differential source gate")
 return d
def verify_no_previous_build(request,download=archive):
 verify_commit(request,PREVIOUS_PACKAGE,PREVIOUS_PACKAGE_TREE,CORRECTED_PRODUCT)
 r=request(f"/actions/runs/{PREVIOUS_RUN}")
 need(r["id"]==PREVIOUS_RUN and r["repository"]["id"]==r["head_repository"]["id"]==1460836179 and r["head_sha"]==PREVIOUS_PACKAGE and r["head_branch"]==REF.removeprefix("refs/heads/") and r["event"]=="workflow_dispatch" and r["path"]==WORKFLOW and r["status"]=="completed" and r["conclusion"]=="failure" and r["run_attempt"]==1,"wrong previous exact package run")
 j=request(f"/actions/jobs/{PREVIOUS_JOB}");steps=j["steps"];by_name={x["name"]:x for x in steps}
 need(j["id"]==PREVIOUS_JOB and j["run_id"]==PREVIOUS_RUN and j["head_sha"]==PREVIOUS_PACKAGE and j["name"]=="Windows x64 differential unsigned isolated Worker Preview V5 (x86_64-pc-windows-msvc)" and j["status"]=="completed" and j["conclusion"]=="failure" and len(by_name)==len(steps),"wrong previous Windows candidate job")
 need(by_name["Actual compiled V5 identity and older/stable profile exclusion"]["conclusion"]=="success" and by_name["Local source guards"]["status"]=="completed" and by_name["Local source guards"]["conclusion"]=="failure" and all(by_name[n]["status"]=="completed" and by_name[n]["conclusion"]=="skipped" for n in NO_BUILD_STEPS),"previous package may have built output; refuse duplicate")
 verify_job(request("/actions/jobs/162361680897"),PREVIOUS_RUN,PREVIOUS_PACKAGE,"source-gate",162361680897)
 a=request(f"/actions/runs/{PREVIOUS_RUN}/artifacts")
 need(a["total_count"]==1 and [x["id"] for x in a["artifacts"]]==[PREVIOUS_GATE["artifact"]],"previous package artifact may exist")
 verify_artifact(request,PREVIOUS_GATE);replay_previous_gate(download(PREVIOUS_GATE))
 return {"previousRun":PREVIOUS_RUN,"previousJob":PREVIOUS_JOB,"previousSource":PREVIOUS_PACKAGE,"previousTree":PREVIOUS_PACKAGE_TREE,"sourceGateArtifact":PREVIOUS_GATE["artifact"],"identityProbePassed":True,"failedStep":"Local source guards","workerBuilt":False,"applicationBuilt":False,"installerBuilt":False,"packageArtifactExists":False}
def verify_ci(request,download=archive):
 # Explicit partial-only package route. The Linux direct job was successful
 # even though Windows and the former aggregate failed; no full source claim.
 need(LINUX["run"]==SOURCE_RUN and LINUX["source"]==SOURCE and LINUX["tree"]==SOURCE_TREE and LINUX["parent"]==PRODUCT and LINUX["job"]==162295114372 and LINUX["artifact"]==18121056205 and LINUX["selected"]==626 and LINUX["sha256"]=="066742a28107089f569247f626dadaadf7282f39c81723a2ff3d0f4bae60585c","wrong exact Linux direct source proof")
 verify_commit(request,OLD_PRODUCT,OLD_PRODUCT_TREE);verify_commit(request,IPC_PRODUCT,IPC_PRODUCT_TREE,OLD_PRODUCT);verify_commit(request,PRODUCT,PRODUCT_TREE,IPC_PRODUCT)
 verify_commit(request,CORRECTED_PRODUCT,CORRECTED_TREE,PRODUCT)
 verify_commit(request,SOURCE,SOURCE_TREE,PRODUCT);verify_run(request,SOURCE_RUN,SOURCE,SOURCE_BRANCH,False)
 prior={}
 for p,name,branch,tree,parent in ((FRONTEND,"frontend-sdk",FRONTEND["branch"],FRONTEND["tree"],FRONTEND["parent"]),(MAC,"NON-ADMISSION integrated native Rust (macos-intel)",MAC["branch"],MAC["tree"],MAC["parent"]),(LINUX,"NON-ADMISSION integrated native Rust (linux)",SOURCE_BRANCH,LINUX["tree"],PRODUCT)):
  verify_commit(request,p["source"],tree,parent);verify_run(request,p["run"],p["source"],branch,False)
  verify_job(request(f"/actions/jobs/{p['job']}"),p["run"],p["source"],name,p["job"]);verify_artifact(request,p)
  prior[name]=replay_frontend(download(p),p) if p is FRONTEND else replay_native(download(p),p)
 windows=verify_windows(request,download)
 no_previous_build=verify_no_previous_build(request,download)
 return {"run":WINDOWS_V4["run"],"source":WINDOWS_V4["source"],"sourceTree":WINDOWS_V4["tree"],"product":CORRECTED_PRODUCT,"productTree":CORRECTED_TREE,"baseProduct":PRODUCT,"baseProductTree":PRODUCT_TREE,"prior":prior,"windows":windows,"previousNoBuild":no_previous_build,"status":"windows-x64-differential-source-success","fullSourceGate":False,"fullWindowsRegression":False,"platformScope":"windows-x64-differential-preview","excludedPlatforms":["linux","macos","windows-arm64"],"nativeSourceTested":["windows-x86_64-affected-seven-only"],"armRuntimeVerified":False,"physicalCoexistenceVerified":False,"productionAuthority":False}
def verify_local(env):
 need(env.get("GITHUB_ACTIONS")=="true" and env.get("RUNNER_ENVIRONMENT")=="github-hosted" and env.get("GITHUB_REPOSITORY")==REPO and env.get("GITHUB_REPOSITORY_ID")=="1460836179" and env.get("GITHUB_EVENT_NAME")=="workflow_dispatch" and env.get("GITHUB_REF")==REF and env.get("GITHUB_WORKFLOW_REF")==REPO+"/"+WORKFLOW+"@"+REF and env.get("GITHUB_RUN_ATTEMPT")=="1","wrong isolated hosted workflow")
 head,tree=git("rev-parse","HEAD"),git("rev-parse","HEAD^{tree}")
 need(re.fullmatch("[0-9a-f]{40}",head) and re.fullmatch("[0-9a-f]{40}",tree) and head==env.get("GITHUB_SHA")==env.get("GITHUB_WORKFLOW_SHA")==env.get("GE_EXPECTED_SOURCE_SHA") and tree==env.get("GE_EXPECTED_SOURCE_TREE"),"wrong exact package candidate source/tree")
 parent=git("show","-s","--format=%P","HEAD")
 need(parent==PREVIOUS_PACKAGE and git("rev-parse",parent+"^{tree}")==PREVIOUS_PACKAGE_TREE and git("show","-s","--format=%P",parent)==CORRECTED_PRODUCT and git("rev-parse",CORRECTED_PRODUCT+"^{tree}")==CORRECTED_TREE and git("show","-s","--format=%P",CORRECTED_PRODUCT)==PRODUCT and git("rev-parse",PRODUCT+"^{tree}")==PRODUCT_TREE,"wrong exact previous package and corrected product parent")
 need(set(git("diff","--name-only","--no-renames",PRODUCT,CORRECTED_PRODUCT).splitlines())==set(CORRECTED_FILES) and all(git("rev-parse",CORRECTED_PRODUCT+":"+path)==blob and git("rev-parse",head+":"+path)==blob for path,blob in CORRECTED_FILES.items()),"wrong exact three corrected source blobs")
 need(set(git("diff","--name-only","--no-renames",CORRECTED_PRODUCT,head).splitlines())==FILES and set(git("diff","--name-only","--no-renames",parent,head).splitlines())=={WORKFLOW,".github/scripts/refactor-preview-v5-gate.py",".github/scripts/refactor-preview-v5-gate.test.py","plugin-host/ci/preview_worker_package.test.py"} and not git("status","--porcelain","--untracked-files=all"),"unreviewed package-only change or dirty source")
 git("diff","--check",parent,head)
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
  with pathlib.Path(os.environ["GITHUB_OUTPUT"]).open("a",encoding="utf-8",newline="\n") as f:f.write("source_gate="+PARTIAL_TOKEN+"\n")
  print(json.dumps(receipt,sort_keys=True))
 else:
  need(os.environ.get("GE_V5_SOURCE_GATE")==PARTIAL_TOKEN and os.environ.get("GE_V5_PLATFORM_SCOPE")=="windows-x64-differential-preview" and os.environ.get("RUNNER_OS")=="Windows" and os.environ.get("RUNNER_ARCH")=="X64","partial platform source gate not passed")
  if sys.argv[1]=="identity":identity_probe()
  else:print(json.dumps({"candidate":head,"tree":tree,"sourceCiRun":WINDOWS_V4["run"],"fullSourceGate":False,"fullWindowsRegression":False,"platformScope":"windows-x64-differential-preview","productionAuthority":False}))
if __name__=="__main__":main()
