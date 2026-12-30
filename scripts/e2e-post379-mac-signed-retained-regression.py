"""Retain exact merged #380 V10 Daily product regression for the signed-only admission.
No App build, GUI launch, package build, native run, or new historical admission.
"""
import hashlib,importlib.util,json,os,pathlib,re,subprocess,sys
ROOT=pathlib.Path(__file__).resolve().parent.parent
REPO="flowforever/GitEverything";REPO_ID=1460836179;OWNER=1191872
BRANCH="test/e2e-historical-signed-macos-beta-cancel"
OLD_BRANCH="fix/mr-close-reopen-selection-retention"
MERGED="c329954d38b851d22cd8e932d3fbde5263aef755";MERGED_PARENTS=["e8bbc5c983421d96f52da8076fc903ea77e4402c"]
BASE="e8bbc5c983421d96f52da8076fc903ea77e4402c"
PR381_PARENT="a71644124756a717c813f674f688109bc47fd778"
PR381_PRIOR_SOURCE="f43dbe038693abc7e1b7440e84e1487a0d9a94d8"
PR381_PRIOR_TREE="8ffc825b745edf153857cb9f9c1915bb63ba7a16"
HEAD="945a0220c0f2d1827242ebaf178248b11287734b"
SOURCE="6cce33a467e82e8e6b830391b2d1994a7dd702bb"
TREE="cefacad67a1a5b572d1fd0b8a76071b7e03c6392"
RUN=52682799524;READY=163041646502;CONSUMER=163040884543
V10="scripts/e2e-pr380-v7-test-only-retention.py"
V10_SHA="5c595455a40c0a3c6aec04d8df4633ab18b90bb4fe654f44d8a34ccc1929fdc8"
MAC="scripts/e2e-current-native-macos-seal.py"
MAC_SHA="bb775e43d75bc1b4f7015c10e4cad27095dad1a4bab955d00de35a9b4edf1dd0"
SCOPE="scripts/e2e-post379-mac-signed-evidence-scope.py"
GATE_RECEIPT=(18213220069,1454,"e3087570e8a8f8a39f89e86343dcd81286329fea891cb4d5df4777f90cc26333",1)
GATE_MEMBER="535bd76e6476e5841020cd1cffb65313f6b820425d13e6d09e1447771810f2d4"
MAC_ART=(18212845934,1375664,"33139328b585dc945b72357d993129a6d560180b961ce7fafdcc9e5b42e564cb",40)
MAC_LOG=(135355,"08b75e760b60ddce47652b24d912f7fe8f91f3a187310597d45fb7ff39b2bf00")
JOB_EXPECTED={163040701415:("proof_scope","success"),163040701764:("successor_retention","success"),163040884543:("native-macos","success"),163040885370:("packaged-windows","skipped"),163040886091:("native-linux","skipped"),163040886153:("packaged-linux","skipped"),163040886281:("native-windows","skipped"),163040886412:("renderer","skipped"),163040886742:("contract","skipped"),163040886808:("native-macos-seal","skipped"),163040886832:("packaged-macos","skipped"),163041646502:("retained-mr-readiness","success"),163041648893:("baseline-readiness","skipped")}
LOG_PINS={163040701415:(94534,"36db69204e924e61b17fe85a3410948648e58c06b154c2c5453908f28df7464b"),163040701764:(101610,"3456adc11632a465192845b9a082e17ad0adfb912c0b2a3ac3a45f890da38e39"),163041646502:(5446,"12a1cb4370406916dae0fc8088fb9e011a59fe98666851e7b3dd244ffffbfa3c"),163040884543:(135355,"08b75e760b60ddce47652b24d912f7fe8f91f3a187310597d45fb7ff39b2bf00")}
MEMBER_PINS={
 "current-mac-sealed-stage.json":(7481,"a431b4052e47cffe2f5344dba34e964e1e6fc5afd6c071058e75d3903b00c2b8"),
 "current-mac-pre-continuation.json":(1572,"65e3aded043d8e547cc21d0bafa09211489d931a5e4e72a658737a6a67faa319"),
 "current-mac-post-stage.json":(1572,"65e3aded043d8e547cc21d0bafa09211489d931a5e4e72a658737a6a67faa319"),
 "current-mac-cleanup.json":(47,"57660af38f804ca6da68f852fb8a4ec0c3f818417a85665b9f5ecbe1eb628445"),
 "actual-process-continuation.json":(906,"c6cbc9d20b2dec6267268ebe37a34af9b9c71f4e563c2759887838acb6755a0f"),
 "native-continuation-case-evidence.json":(18195,"0dddcff51c404b568ddede34450f5759c8aa84c08a03ab2e21ebc09be818342d"),
 "test-instrumentation.json":(4487,"a3d58144ba008fd45ce4ad50699dbfafac50762403ece7eda5e45b115bbc39f7"),
 "current-mac-recovery-verified.json":(1154,"81768cd25ef0f6afeef9f39ab8674c27babc283aabcd5c71c12c63a5aa848c0c")}
def need(v,msg):
 if not v:raise ValueError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def oid(s):return type(s) is str and re.fullmatch(r"[0-9a-f]{40}",s)
def digest(s):return type(s) is str and re.fullmatch(r"[0-9a-f]{64}",s)
def module(name,pin,path):
 p=ROOT/path;need(p.resolve(strict=True)==p and sha(p.read_bytes())==pin,"wrong exact reviewed "+path)
 spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
def ctx():return {"run":RUN,"attempt":1,"head":HEAD,"source":SOURCE}
def v10_scope(v):
 return {**v.expected_v9_scope(),"head":HEAD,"source":SOURCE,"tree":TREE,"sourceDelta":sorted(v.DIRECT),"v9Head":v.V9_HEAD,"v9Source":v.V9_SOURCE,"v9Tree":v.V9_TREE}
def exact_event(e,event):
 need(e.get("GITHUB_JOB")=="proof_scope" and e.get("GITHUB_ACTIONS")=="true" and e.get("RUNNER_ENVIRONMENT")=="github-hosted" and e.get("GITHUB_EVENT_NAME")=="pull_request" and e.get("GITHUB_REPOSITORY")==REPO and e.get("GITHUB_REPOSITORY_ID")==str(REPO_ID) and e.get("GITHUB_REPOSITORY_OWNER_ID")==str(OWNER) and e.get("GITHUB_HEAD_REF")==BRANCH and e.get("GITHUB_BASE_REF")=="master" and e.get("GITHUB_RUN_ATTEMPT")=="1","wrong exact signed-only hosted gate")
 p=event["pull_request"];r=event["repository"];h=p["head"]["sha"];s=e["GITHUB_SHA"]
 need(type(p["number"]) is int and p["number"]==381 and event["number"]==p["number"] and e.get("GITHUB_REF")==f"refs/pull/{p['number']}/merge" and r["id"]==REPO_ID and r["full_name"]==REPO and r["owner"]["id"]==OWNER and p["head"]["repo"]["id"]==p["base"]["repo"]["id"]==REPO_ID and p["head"]["repo"]["full_name"]==p["base"]["repo"]["full_name"]==REPO and p["head"]["repo"]["owner"]["id"]==p["base"]["repo"]["owner"]["id"]==OWNER and p["head"]["ref"]==BRANCH and p["base"]["ref"]=="master" and p["base"]["sha"]==MERGED and e.get("GE_E2E_PR_BASE")==MERGED and oid(h) and oid(s),"wrong exact signed-only event/source")
 need(not any(e.get(k) for k in ("OPENAI_API_KEY","ANTHROPIC_API_KEY","GLAB_TOKEN","GITLAB_TOKEN","TAURI_SIGNING_PRIVATE_KEY","TAURI_SIGNING_PRIVATE_KEY_PASSWORD")),"ambient provider/signing forbidden")
 return h,s
def verify_checkout_ancestry(v,h,s):
 need(v.commit(MERGED)==(MERGED,TREE,MERGED_PARENTS) and v.commit(HEAD)==(HEAD,TREE,[v.V9_HEAD]) and v.commit(SOURCE)==(SOURCE,TREE,[BASE,HEAD]),"wrong exact merged #380 raw ancestry")
 need(v.entries(MERGED)==v.entries(HEAD)==v.entries(SOURCE),"wrong exact merged #380 tested tree")
 need(v.commit(PR381_PARENT)==(PR381_PARENT,PR381_PRIOR_TREE,[MERGED]) and v.commit(PR381_PRIOR_SOURCE)==(PR381_PRIOR_SOURCE,PR381_PRIOR_TREE,[MERGED,PR381_PARENT]) and v.entries(PR381_PARENT)==v.entries(PR381_PRIOR_SOURCE),"wrong exact prior #381 tested ancestry")
 hc=v.commit(h);need(hc[2]==[PR381_PARENT] and v.commit(s)==(s,hc[1],[MERGED,h]) and v.git("rev-parse","HEAD").decode().strip()==s and v.entries(s)==v.entries(h),"wrong new signed-only tested source ancestry")
 return hc
GEOMETRY="test/apple-review-browser/check-preferences.mjs"
def geometry_wait_equivalent(old,new):
 marker=b'    await selectMode("Markdown Diff", "diff", layout === "horizontal");\n'
 stronger=b'    await selectMode("Markdown Diff", "diff", true);\n'
 need(old.count(marker)==1 and new==old.replace(marker,stronger,1),"geometry fixture delta outside exact stronger final restore wait")
def source_check(v,e,event):
 h,s=exact_event(e,event)
 # Scope helper is independently sha-pinned in the workflow and must have
 # validated the entire signed-only path/blob allowlist before this verifier.
 # Repeat require-pr: no authority from an unvalidated invocation.
 scope_path=ROOT/SCOPE;need(scope_path.resolve(strict=True)==scope_path,"wrong signed-only scope helper path")
 spec=importlib.util.spec_from_file_location("signed_scope",scope_path);scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
 need(scope.classify(ROOT,e) is True,"wrong exact signed-only source classification")
 for x in (MERGED,HEAD,SOURCE,PR381_PARENT,PR381_PRIOR_SOURCE):
  try:v.git("cat-file","-e",x+"^{commit}")
  except subprocess.CalledProcessError:v.git("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+REPO+".git",x)
 hc=verify_checkout_ancestry(v,h,s)
 for name,pin in ((V10,V10_SHA),(MAC,MAC_SHA),(v.AUDIT,v.AUDIT_SHA),(v.OLD_HELPER,v.OLD_HELPER_SHA),(v.TARGET,v.TARGET_SHA)):
  path=ROOT/name;need(path.resolve(strict=True)==path and sha(path.read_bytes())==pin and path.read_bytes()==v.git("show",MERGED+":"+name)==v.git("show",s+":"+name),"wrong unchanged prior review source")
 geometry_wait_equivalent(v.git("show",MERGED+":"+GEOMETRY),v.git("show",s+":"+GEOMETRY))
 return {"head":h,"source":s,"base":MERGED,"tree":hc[1],"priorHead":HEAD,"priorSource":SOURCE,"priorTree":TREE,"originalRendererFixtureSource":SOURCE,"freshGeometryRequiredInFrontend":True}
def retained_metadata_get(get,endpoint):
 # Extend only this reviewed caller for the single canonical merged #380
 # check. The shared historical primitive remains unchanged and still
 # rejects every other pull-request endpoint or query.
 if endpoint!="pulls/380":return get(endpoint)
 env={k:v for k,v in os.environ.items() if k not in ("GH_DEBUG","DEBUG")}
 env.update(GH_HOST="github.com",GH_PROMPT_DISABLED="1")
 result=subprocess.run(["gh","api","--method","GET","repos/flowforever/GitEverything/pulls/380"],
                       stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=180,env=env)
 need(result.returncode==0,"read-only exact merged #380 API GET failed")
 return result.stdout
def verify_pr(get):
 p=json.loads(get("pulls/380"))
 need(p["number"]==380 and p["merged"] is True and p["state"]=="closed" and p["merge_commit_sha"]==MERGED and p["head"]["sha"]==HEAD and p["head"]["ref"]==OLD_BRANCH and p["base"]["ref"]=="master" and p["head"]["repo"]["id"]==p["base"]["repo"]["id"]==REPO_ID and p["base"]["repo"]["full_name"]==p["head"]["repo"]["full_name"]==REPO,"wrong canonical merged #380")
def exact_run(get):
 r=json.loads(get("actions/runs/"+str(RUN)))
 need((r["id"],r["run_attempt"],r["head_sha"],r["head_branch"],r["event"],r["path"].split("@")[0],r["status"],r["conclusion"])==(RUN,1,HEAD,OLD_BRANCH,"pull_request",".github/workflows/e2e-regression.yml","completed","success") and r["repository"]["id"]==r["head_repository"]["id"]==REPO_ID,"wrong exact successful #380 V10 Daily")
 return r
def exact_jobs(get,api,logs,old):
 rows=api.listed(get,f"actions/runs/{RUN}/attempts/1/jobs","jobs")
 need(len(rows)==len(JOB_EXPECTED) and {j["id"] for j in rows}==set(JOB_EXPECTED),"wrong exact V10 Daily job roster")
 out={}
 for j in rows:
  jid=j["id"];name,result=JOB_EXPECTED[jid]
  need((j["name"],j["status"],j["conclusion"],j["run_id"],j["run_attempt"])==(name,"completed",result,RUN,1),"wrong exact V10 job status")
  if result=="skipped":need(not j["steps"],"unexpected V10 skipped job execution");continue
  api.validate_job(j,name,ctx())
  raw=logs(f"actions/jobs/{jid}/logs").replace(b"\r\n",b"\n")
  n,d=LOG_PINS[jid];need(digest(d) and len(raw)==n and sha(raw)==d,"wrong canonical V10 job log "+name)
  if name!="retained-mr-readiness":old.checkout_log(raw,SOURCE)
  out[name]=(j,raw)
 return out
def bound(get,api,old,artifacts,log,pin,name,opener):
 aid,size,d,count=pin
 a=api.exact_one(artifacts,name,"exact V10 artifact");b=json.loads(get(f"actions/artifacts/{aid}"))
 info={"artifactId":aid,"metadataSize":size,"sha256":d,"name":name}
 need(api.validate_artifact(a,name,ctx())==api.validate_artifact(b,name,ctx())==info and a["workflow_run"]["head_repository_id"]==b["workflow_run"]["head_repository_id"]==REPO_ID,"wrong exact V10 artifact metadata")
 old.upload(log,name,aid,size,d)
 return opener(pin)
def read_member(z,name):
 n,d=MEMBER_PINS[name];raw=z.read(name);need(len(raw)==n and sha(raw)==d,"wrong exact V10 Mac member "+name);return json.loads(raw)
def verify_mac(z,mac):
 rows={n:read_member(z,n) for n in MEMBER_PINS}
 stage=rows["current-mac-sealed-stage.json"];proc=rows["actual-process-continuation.json"];report=rows["native-continuation-case-evidence.json"]
 source={"attempt":1,"base":BASE,"prHead":HEAD,"prNumber":380,"repository":REPO,"run":RUN,"sourceSha":SOURCE,"sourceTree":TREE}
 fixture=pathlib.Path("/Users/runner/work/_temp/ge-native-mac-sealed.52674307561.1")
 actual=mac.verify_continuation_rows(stage,rows["current-mac-pre-continuation.json"],rows["current-mac-post-stage.json"],rows["current-mac-cleanup.json"],proc,report,rows["test-instrumentation.json"],source,1,fixture,mac.CROSS_UPLOAD)
 need(actual==rows["current-mac-recovery-verified.json"] and actual["retainedPriorChecks"]==9 and actual["newChecks"]==10 and actual["combinedChecks"]==19 and actual["nativeLaunchCount"]==1 and actual["productionPackage"] is False and actual["historicalAdmission"] is False,"wrong actual V10 continuation verified aggregate")
 return actual
def verify_ready(jobs,v):
 need(set(jobs)=={"proof_scope","successor_retention","native-macos","retained-mr-readiness"},"wrong actual V10 successful jobs")
 for name in ("Authenticate exact V7 slots and successful V9 Mac seal and partial proof","Require exact seven retained slots, target proof and sole Mac Native recovery"):
  v.step(jobs["successor_retention"][0],name,"success")
 for name in ("Authenticate and download exact prior Mac Native seal","Actual WKWebView GUI using exact retained Mac Native seal","Verify exact recovered Mac Native result and cleanup","Upload actual Mac Native recovery evidence"):
  v.step(jobs["native-macos"][0],name,"success")
 job,log=jobs["retained-mr-readiness"];v.step(job,"Require seven retained slots and actual exact recovered Mac Native result","success")
 marker=b'{"sevenRetained":true,"priorRun":52659722116,"priorMacChecks":9,"macNativeRecoveryVerified":true,"historicalAdmission":false,"productionRelease":false}'
 need(marker in log and ("Exact verified retention receipt SHA256: "+GATE_MEMBER).encode() in log,"wrong actual V10 required aggregate marker/receipt")
def verify(get,api,logs,old,v,mac,target,opener):
 verify_pr(get);exact_run(get)
 jobs=exact_jobs(get,api,logs,old);verify_ready(jobs,v)
 a=api.listed(get,f"actions/runs/{RUN}/artifacts","artifacts")
 need({r["id"] for r in a}=={GATE_RECEIPT[0],MAC_ART[0]},"wrong exact V10 Daily artifact roster")
 # Authenticate prior seven slots and V9 partial9/seal from the reviewed,
 # immutable V10 gate. It performs read-only historical replay; no launch.
 prior=v.verify_daily(get,api,logs,old,target,opener)
 with bound(get,api,old,a,jobs["successor_retention"][1],GATE_RECEIPT,f"pr380-v9-cross-successor-daily-retention-{RUN}",opener) as z:
  n="pr380-v9-cross-successor-daily-retention.json";need(z.namelist()==[n],"wrong exact V10 Daily receipt member roster")
  need(z.getinfo(n).file_size==2729 and v.member(z,n,GATE_MEMBER)=={"scope":v10_scope(v),"prior":prior},"wrong actual V10 replayed gate receipt")
 with bound(get,api,old,a,jobs["native-macos"][1],MAC_ART,f"e2e-current-native-macos-recovery-{RUN}-attempt-1",opener) as z:
  mac_result=verify_mac(z,mac)
 return {"priorDailyRun":RUN,"requiredReadinessJob":READY,"retentionReceiptSha256":GATE_MEMBER,"priorMacEvidenceSha256":MAC_ART[2],"retainedContractRenderer":2,"originalRendererEvidenceOnly":True,"freshGeometryRequiredInFrontend":True,"retainedNativePlatforms":3,"retainedPackagedPlatforms":3,"priorMrCloseVerified":True,"macResult":mac_result,"freshBuild":False,"freshNativeLaunch":False,"historicalAdmission":False}
def validate_pins():
 need(oid(MERGED) and all(oid(x) for x in MERGED_PARENTS) and len(MERGED_PARENTS) in (1,2),"unsealed exact merged ancestry")
 need(type(GATE_RECEIPT) is tuple and len(GATE_RECEIPT)==4 and type(GATE_RECEIPT[0]) is int and type(GATE_RECEIPT[1]) is int and GATE_RECEIPT[1]>0 and digest(GATE_RECEIPT[2]) and GATE_RECEIPT[3]==1,"unsealed exact gate receipt")
 need(len(JOB_EXPECTED)==13 and len(LOG_PINS)==4 and set(LOG_PINS)=={k for k,(_,s) in JOB_EXPECTED.items() if s=="success"} and JOB_EXPECTED.get(READY)==("retained-mr-readiness","success") and JOB_EXPECTED.get(CONSUMER)==("native-macos","success") and LOG_PINS[CONSUMER]==MAC_LOG,"unsealed exact Daily roster")
 need(all(type(n) is int and n>0 and digest(d) for n,d in LOG_PINS.values()),"unsealed exact log pins")
def main():
 validate_pins()
 v=module("v10",V10_SHA,V10);mac=module("mac",MAC_SHA,MAC)
 e=os.environ;source=source_check(v,e,json.loads(pathlib.Path(e["GITHUB_EVENT_PATH"]).read_bytes()))
 v.validate_pin_schema()
 api=v.checked_module("api",v.AUDIT,v.AUDIT_SHA);old=v.checked_module("old",v.OLD_HELPER,v.OLD_HELPER_SHA);target=v.checked_module("target",v.TARGET,v.TARGET_SHA)
 result=verify(lambda endpoint:retained_metadata_get(api.metadata_get,endpoint),api,api.read_upload_job_log,old,v,mac,target,v.stream_archive)
 print(json.dumps({"scope":source,"retainedRegression":result},sort_keys=True))
if __name__=="__main__":main()
