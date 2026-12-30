"""Pure negative contract tests for the exact hosted Mac seal draft.
No native launch, build, hosted dependency install or external API call.
"""
import importlib.util,io,json,pathlib,types,unittest,zipfile,copy
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-current-native-macos-seal.py")
spec=importlib.util.spec_from_file_location("seal",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Checks(unittest.TestCase):
 def event(self):
  repo={"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}}
  event={"number":380,"repository":repo,"pull_request":{"number":380,"head":{"repo":repo,"ref":m.BRANCH,"sha":"a"*40},"base":{"repo":repo,"ref":"master","sha":m.BASE}}}
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"macOS","RUNNER_ARCH":"X64","GITHUB_JOB":m.PRODUCER,"GE_MAC_NATIVE_RECOVERY":"true","GITHUB_EVENT_NAME":"pull_request","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":str(m.REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":str(m.OWNER_ID),"GITHUB_HEAD_REF":m.BRANCH,"GITHUB_BASE_REF":"master","GITHUB_REF":"refs/pull/380/merge","GITHUB_RUN_ATTEMPT":"1","GITHUB_RUN_ID":"100","GITHUB_SHA":"b"*40,"GE_MAC_CURRENT_HEAD":"a"*40,"GE_MAC_CURRENT_TREE":"c"*40,"GE_MAC_CURRENT_SOURCE":"b"*40,"GE_MAC_CURRENT_BASE":m.BASE}
  return e,event
 def test_exact_positive_recovery_scope_only(self):
  e,event=self.event();s=m.event_scope(e,event,m.PRODUCER)
  self.assertEqual(s["sourceSha"],"b"*40);self.assertEqual(s["sourceTree"],"c"*40)
  self.assertEqual(m.event_scope({**e,"GITHUB_JOB":m.CONSUMER},event,m.CONSUMER),s)
  self.assertEqual(m.event_scope({**e,"GITHUB_JOB":m.CONSUMER,"GITHUB_RUN_ATTEMPT":"2","GE_MAC_SAME_SOURCE_REUSE":"true"},event,m.CONSUMER),s)
  for v in ({"GITHUB_RUN_ATTEMPT":"2"},{"GITHUB_RUN_ATTEMPT":"3","GE_MAC_SAME_SOURCE_REUSE":"true"}):
   with self.assertRaises(ValueError):m.event_scope({**e,"GITHUB_JOB":m.CONSUMER,**v},event,m.CONSUMER)
  for k,v in (("GE_MAC_NATIVE_RECOVERY","false"),("GITHUB_JOB","native-linux"),("GITHUB_REF","refs/pull/381/merge"),("GITHUB_RUN_ATTEMPT","2"),("RUNNER_ARCH","ARM64"),("RUNNER_ENVIRONMENT","self-hosted"),("GE_MAC_CURRENT_SOURCE","d"*40),("GITHUB_REPOSITORY_OWNER_ID","1"),("OPENAI_API_KEY","not-used")):
   with self.assertRaises(ValueError):m.event_scope({**e,k:v},event,m.PRODUCER)
  with self.assertRaises(ValueError):m.event_scope(e,{**event,"number":381},m.PRODUCER)
 def test_stage_refuses_credentials_dyld_override(self):
  m.check_no_auth({})
  for k in ("GH_TOKEN","GITHUB_TOKEN","OPENAI_API_KEY","TAURI_SIGNING_PRIVATE_KEY","DYLD_INSERT_LIBRARIES","DYLD_LIBRARY_PATH"):
   with self.assertRaises(ValueError):m.check_no_auth({k:"present"})
 def test_compiled_profile_config_cannot_be_rewritten(self):
  fixture=pathlib.Path("/private/var/runner/temp/ge-native-mac-sealed.100.1")
  config={"productName":"GitEverything E2E","identifier":"io.github.flowforever.giteverything.e2e.mac","app":{"appDirectoriesOverride":str(fixture/"profile"),"windows":[{"label":"main"}]},"bundle":{"active":False},"plugins":{"updater":{"endpoints":["https://127.0.0.1:18443/latest.json"]}}}
  with patch.object(m,"expected_config",return_value=config):
   m.verify_config(m.json_bytes(config),fixture)
   for bad in ({**config,"app":{**config["app"],"appDirectoriesOverride":"/tmp/other/profile"}},{**config,"identifier":"shipping"},{**config,"plugins":{"updater":{"endpoints":["https://example.invalid"]}}}):
    with self.assertRaises(ValueError):m.verify_config(m.json_bytes(bad),fixture)
 def manifest(self):
  e,event=self.event();source=m.event_scope(e,event,m.PRODUCER);fixture=pathlib.Path("/private/var/runner/temp/ge-native-mac-sealed.100.1")
  lock=b"fixture";digest=m.sha(lock);files={name:{"sha256":digest,"size":len(lock)} for name in m.MEMBERS}
  runtime={"arch":"x86_64","imageVersion":"exact"};build={"rustc":"exact","cargo":"exact","pnpm":"exact","cargoLockSha":digest,"pnpmLockSha":digest,"overlayCargoLockSha":digest,"overlayPnpmLockSha":digest}
  value={"schemaVersion":1,"producerSource":source,"producerJob":m.PRODUCER,"profileRoot":str(fixture),"compiledProfilePath":str(fixture/"profile"),"runtime":runtime,"build":build,"macho":{"arch":"x86_64","dependencies":[],"rpaths":[],"signature":{"state":"unsigned"}},"files":files,"productionPackage":False,"historicalAdmission":False,"nativeLaunch":False}
  return value,source,fixture,e,lock
 def test_manifest_is_exact_and_requires_same_runtime_profile_source(self):
  v,source,fixture,e,lock=self.manifest()
  with patch.object(m,"runtime",return_value=v["runtime"]),patch.object(pathlib.Path,"read_bytes",return_value=lock):
   m.verify_manifest(v,source,fixture,e)
   for change in ({"producerSource":{**source,"run":101}},{"compiledProfilePath":"/tmp/other/profile"},{"profileRoot":"/tmp/other"},{"runtime":{"arch":"x86_64","imageVersion":"different"}},{"nativeLaunch":True},{"productionPackage":True},{"files":{k:x for k,x in v["files"].items() if k!="gitdesktop"}},{"build":{**v["build"],"overlayCargoLockSha":"f"*64}}):
    with self.assertRaises(ValueError):m.verify_manifest({**v,**change},source,fixture,e)
 def zip(self,manifest,bad_mode=None,extra=None):
  buf=io.BytesIO()
  with zipfile.ZipFile(buf,"w",zipfile.ZIP_DEFLATED) as z:
   for n in (*m.MEMBERS,"manifest.json"):
    info=zipfile.ZipInfo(n);info.create_system=3;info.external_attr=(0o100400 if n!=bad_mode else 0o100644)<<16
    z.writestr(info,m.json_bytes(manifest) if n=="manifest.json" else b"fixture")
   if extra:z.writestr(extra,b"tamper")
  return zipfile.ZipFile(io.BytesIO(buf.getvalue()))
 def test_exact_archive_manifest_crc_and_mode_roster(self):
  v,*_=self.manifest();proof={"manifestSha256":m.sha(m.json_bytes(v))}
  with self.zip(v) as z:self.assertEqual(m.archive_manifest(z,proof),v)
  for mode,extra in (("gitdesktop",None),(None,"../escape")):
   with self.zip(v,mode,extra) as z:
    with self.assertRaises(ValueError):m.archive_manifest(z,proof)
  with self.zip(v) as z:
   with self.assertRaises(ValueError):m.archive_manifest(z,{"manifestSha256":"0"*64})
 def test_held_copy_reuse_requires_exact_source_inode_hash(self):
  v,s,*_=self.manifest();held={"sha256":"a"*64,"size":10,"mode":"0500","dev":1,"ino":2,"mtimeNs":3,"ctimeNs":4}
  roster={n:{**held} for n in m.MEMBERS}
  prior={"source":s,"consumerAttempt":1,"stageOnly":True,"nativeLaunch":False,"held":roster}
  self.assertTrue(m.verify_held(prior,s,1,roster)["privateStageUnchanged"])
  for name in m.MEMBERS:
   for delta in ({"sha256":"b"*64},{"ino":3},{"mode":"0400"},{"ctimeNs":5}):
    with self.assertRaises(ValueError):m.verify_held(prior,s,1,{**roster,name:{**held,**delta}})
  with self.assertRaises(ValueError):m.verify_held(prior,{**s,"run":101},1,roster)
  with self.assertRaises(ValueError):m.verify_held(prior,s,2,roster)
  with self.assertRaises(ValueError):m.verify_held({**prior,"nativeLaunch":True},s,1,roster)
 def test_actual_upload_output_never_implicit_or_unpinned(self):
  e,event=self.event();s=m.event_scope(e,event,m.PRODUCER)
  e={**e,"GE_MAC_ARTIFACT_ID":"12","GE_MAC_ARTIFACT_DIGEST":"a"*64,"GE_MAC_MANIFEST_SHA256":"b"*64}
  p=m.upload_identity(e,s);self.assertEqual(p["artifactName"],"e2e-current-native-macos-sealed-100-attempt-1")
  for k,v in (("GE_MAC_ARTIFACT_ID","0"),("GE_MAC_ARTIFACT_DIGEST","bad"),("GE_MAC_MANIFEST_SHA256","")):
   with self.assertRaises(ValueError):m.upload_identity({**e,k:v},s)
 def upload_fixture(self):
  e,event=self.event();s=m.event_scope(e,event,m.PRODUCER)
  e={**e,"GE_MAC_ARTIFACT_ID":"12","GE_MAC_ARTIFACT_DIGEST":"a"*64,"GE_MAC_MANIFEST_SHA256":"b"*64}
  p=m.upload_identity(e,s)
  row={"id":12,"name":p["artifactName"],"size_in_bytes":123,"digest":"sha256:"+p["artifactDigest"],"workflow_run":{"head_repository_id":m.REPO_ID}}
  job={"id":77,"name":m.PRODUCER,"status":"completed","conclusion":"success","steps":[{"name":n,"status":"completed","conclusion":"success"} for n in ("Build and seal exact Native macOS instrumented App","Upload exact Native macOS seal before GUI","Bind actual early Mac Native upload")]}
  run={"id":100,"run_attempt":1,"head_sha":s["prHead"],"head_branch":m.BRANCH,"event":"pull_request","path":".github/workflows/e2e-regression.yml@refs/pull/380/merge","repository":{"id":m.REPO_ID},"head_repository":{"id":m.REPO_ID}}
  raw=("manifest_sha256="+p["manifestSha256"]+"\n"+json.dumps(p,sort_keys=True)+"\n").encode()
  get=lambda endpoint:json.dumps(run if endpoint=="actions/runs/100" else row).encode()
  def listed(get,endpoint,key):return [job] if key=="jobs" else [row]
  def exact_one(rows,name,label):
   found=[x for x in rows if x["name"]==name]
   if len(found)!=1:raise ValueError("wrong "+label)
   return found[0]
  def validate_job(j,name,ctx):
   if j["status"]!="completed" or j["conclusion"]!="success":raise ValueError("wrong producer")
  def validate_artifact(a,name,ctx):
   return {"artifactId":a["id"],"metadataSize":a["size_in_bytes"],"sha256":a["digest"][7:],"name":a["name"]}
  api=types.SimpleNamespace(listed=listed,exact_one=exact_one,validate_job=validate_job,validate_artifact=validate_artifact)
  old=types.SimpleNamespace(checkout_log=lambda r,h:None,upload=lambda *a:None)
  return e,s,p,row,job,run,raw,get,api,old
 def test_actual_upload_requires_success_steps_and_exact_bind(self):
  e,s,p,row,job,run,raw,get,api,old=self.upload_fixture()
  proof=m.verify_upload(e,s,get,lambda endpoint:raw,api,old)
  self.assertEqual(proof["producerJobId"],77);self.assertEqual(proof["artifactDigest"],p["artifactDigest"])
  for change in ("job","step","artifact","bind","source"):
   e,s,p,row,job,run,raw,get,api,old=self.upload_fixture()
   if change=="job":job["conclusion"]="failure"
   if change=="step":job["steps"][0]["conclusion"]="failure"
   if change=="artifact":row["digest"]="sha256:"+"c"*64
   if change=="bind":raw=raw.replace(b"manifest_sha256=",b"other=")
   if change=="source":run["head_sha"]="f"*40
   with self.assertRaises(ValueError):m.verify_upload(e,s,get,lambda endpoint:raw,api,old)
 def test_macho_dependency_and_signature_fail_closed(self):
  path=pathlib.Path("/private/runner/ge-native-mac-sealed.100.1/gitdesktop")
  header=bytes.fromhex("cffaedfe07000001")
  def command(*args):
   if args[0].endswith("lipo"):return "x86_64"
   if args[1]=="-L":return str(path)+":\n\t/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1.0.0)"
   return "Load command 1\n      cmd LC_RPATH\n  cmdsize 32\n     path /usr/lib/swift (offset 12)"
  unsigned=types.SimpleNamespace(returncode=1,stdout=b"",stderr=b"code object is not signed at all")
  with patch.object(pathlib.Path,"open",side_effect=lambda *a,**k:io.BytesIO(header)),patch.object(m,"command",side_effect=command),patch.object(m.subprocess,"run",return_value=unsigned):
   self.assertEqual(m.macho(path)["arch"],"x86_64")
  for kind in ("header","arch","dependency","rpath","traversal","rpath_absolute","signature"):
   def bad(*args):
    out=command(*args)
    if kind=="arch" and args[0].endswith("lipo"):return "arm64"
    if kind=="dependency" and args[1]=="-L":return out.replace("/usr/lib/libSystem.B.dylib","/tmp/untrusted.dylib")
    if kind=="rpath" and args[1]=="-l":return out.replace("/usr/lib/swift","/tmp/untrusted")
    if kind=="traversal" and args[1]=="-L":return out.replace("/usr/lib/libSystem.B.dylib","/usr/lib/../../tmp/untrusted")
    if kind=="rpath_absolute" and args[1]=="-L":return out.replace("/usr/lib/libSystem.B.dylib","@rpath//usr/lib/libSystem.B.dylib")
    return out
   sig=types.SimpleNamespace(returncode=1,stdout=b"",stderr=b"other signature failure") if kind=="signature" else unsigned
   with patch.object(pathlib.Path,"open",side_effect=lambda *a,**k:io.BytesIO(b"badheader" if kind=="header" else header)),patch.object(m,"command",side_effect=bad),patch.object(m.subprocess,"run",return_value=sig):
    with self.assertRaises(ValueError):m.macho(path)
 def test_signed_macho_display_is_not_verification(self):
  path=pathlib.Path("/private/runner/ge-native-mac-sealed.100.1/gitdesktop");header=bytes.fromhex("cffaedfe07000001")
  def command(*args):
   if args[0].endswith("lipo"):return "x86_64"
   if args[1]=="-L":return str(path)+":\n\t/usr/lib/libSystem.B.dylib (compatibility version 1.0.0, current version 1.0.0)"
   return "Load command 1"
  display=types.SimpleNamespace(returncode=0,stdout=b"",stderr=b"actual signed metadata")
  valid=types.SimpleNamespace(returncode=0,stdout=b"",stderr=b"")
  bad=types.SimpleNamespace(returncode=1,stdout=b"",stderr=b"invalid signature")
  with patch.object(pathlib.Path,"open",side_effect=lambda *a,**k:io.BytesIO(header)),patch.object(m,"command",side_effect=command),patch.object(m.subprocess,"run",side_effect=[display,valid]) as run:
   self.assertTrue(m.macho(path)["signature"]["strictSignatureVerified"])
   self.assertEqual(run.call_args_list[1].args[0],["/usr/bin/codesign","--verify","--strict",str(path)])
  with patch.object(pathlib.Path,"open",side_effect=lambda *a,**k:io.BytesIO(header)),patch.object(m,"command",side_effect=command),patch.object(m.subprocess,"run",side_effect=[display,bad]):
   with self.assertRaises(ValueError):m.macho(path)
 def test_exact_final_report_requires_both_actual_phases_and_cleanup(self):
  v,s,fixture,e,_=self.manifest();e={**e,"GE_MAC_ARTIFACT_ID":"12","GE_MAC_ARTIFACT_DIGEST":"a"*64,"GE_MAC_MANIFEST_SHA256":"b"*64};identity=m.upload_identity(e,s)
  held={n:{"sha256":x["sha256"],"size":x["size"],"mode":"0500" if n=="gitdesktop" else "0400","dev":1,"ino":i+1,"mtimeNs":2,"ctimeNs":3} for i,(n,x) in enumerate(v["files"].items())}
  stage={"source":s,"consumerAttempt":1,"manifest":v,"upload":identity,"held":held,"stageOnly":True,"nativeLaunch":False};post=m.verify_held(stage,s,1,held);clean={"removedExactFixture":True,"childExitCode":0}
  app=v["files"]["gitdesktop"]["sha256"];ins={"runtimeMacDataStoreIdentity":True}
  proc={phase:{"source":s,"consumerAttempt":1,"exe":str(fixture/"gitdesktop"),"sha256":app,"pid":i+1,"uid":1000,"start":"start-"+phase} for i,phase in enumerate(("fresh","seeded"))}
  reports={}
  for phase,count in (("fresh",1),("seeded",18)):
   ids=["GE-APP-001"] if phase=="fresh" else ["GE-REP-001"]+["GE-GIT-001"]*3+["GE-GIT-004"]*4+["GE-WT-001"]+["GE-WT-002"]*2+["GE-GIT-003"]*3+["GE-GIT-002"]*4
   reports[phase]={"schemaVersion":1,"platform":"macos","layer":"native","phase":phase,"sourceSha":s["sourceSha"],"sourceTree":s["sourceTree"],"githubRunId":str(s["run"]),"outcome":"subchecks-passed","runtimeMacDataStoreIdentityApplied":True,"instrumentation":ins,"nativePicker":"not-tested","sourceIdentity":{"sourceSha":s["sourceSha"],"sourceTree":s["sourceTree"],"productEquivalent":False,"releaseVerified":False},"checks":[{"id":i,"result":"passed","details":{}} for i in ids]}
  pre={"fresh":post,"seeded":post}
  self.assertTrue(m.verify_result_rows(stage,pre,post,clean,proc,reports,ins,s,1,fixture,identity)["macosRecoveryVerified"])
  for change in ("cleanup","phase","source","app","pid","dataStore","attempt","pre","check_id"):
   a=copy.deepcopy(reports);b=copy.deepcopy(proc);c=copy.deepcopy(clean);d=copy.deepcopy(pre)
   if change=="cleanup":c["removedExactFixture"]=False
   if change=="phase":a["seeded"]["checks"].pop()
   if change=="source":a["fresh"]["sourceTree"]="f"*40
   if change=="app":b["seeded"]["sha256"]="c"*64
   if change=="pid":b["seeded"]["pid"]=b["fresh"]["pid"];b["seeded"]["start"]=b["fresh"]["start"]
   if change=="dataStore":a["fresh"]["runtimeMacDataStoreIdentityApplied"]=False
   if change=="attempt":b["seeded"]["consumerAttempt"]=2
   if change=="pre":d["seeded"]["privateStageUnchanged"]=False
   if change=="check_id":a["seeded"]["checks"][0]["id"]="GE-GIT-999"
   with self.assertRaises(ValueError):m.verify_result_rows(stage,d,post,c,b,a,ins,s,1,fixture,identity)
 def cross(self):
  e,event=self.event()
  e={**e,"GITHUB_JOB":m.CONSUMER,"GE_MAC_CROSS_SUCCESSOR_REUSE":"true","GE_MAC_PRIOR_SOURCE":m.CROSS_PRODUCER["sourceSha"],"GE_MAC_PRIOR_CHECKS":"9","GE_MAC_PRIOR_EVIDENCE_DIGEST":m.CROSS_PRIOR_EVIDENCE,"GE_MAC_ARTIFACT_ID":str(m.CROSS_UPLOAD["artifactId"]),"GE_MAC_ARTIFACT_DIGEST":m.CROSS_UPLOAD["artifactDigest"],"GE_MAC_MANIFEST_SHA256":m.CROSS_UPLOAD["manifestSha256"]}
  return e,event
 def test_cross_only_exact_prior_upload_and_distinct_current_scope(self):
  e,event=self.cross();source=m.event_scope(e,event,m.CONSUMER)
  self.assertEqual(m.producer_source(e,source),m.CROSS_PRODUCER)
  self.assertEqual(m.upload_identity(e,source),m.CROSS_UPLOAD)
  for k,v in (("GE_MAC_PRIOR_SOURCE","d"*40),("GE_MAC_PRIOR_CHECKS","8"),("GE_MAC_PRIOR_EVIDENCE_DIGEST","c"*64),("GITHUB_RUN_ATTEMPT","2")):
   with self.assertRaises(ValueError):m.event_scope({**e,k:v},event,m.CONSUMER)
  with self.assertRaises(ValueError):m.event_scope({**e,"GITHUB_JOB":m.PRODUCER},event,m.PRODUCER)
  for k,v in (("GE_MAC_ARTIFACT_ID","12"),("GE_MAC_ARTIFACT_DIGEST","a"*64),("GE_MAC_MANIFEST_SHA256","b"*64)):
   with self.assertRaises(ValueError):m.upload_identity({**e,k:v},source)
  with self.assertRaises(ValueError):m.producer_source(e,m.CROSS_PRODUCER)
 def test_exact_continuation_requires_prior_nine_and_new_ten(self):
  e,event=self.cross();source=m.event_scope(e,event,m.CONSUMER);v,_,fixture,_,_=self.manifest();v["producerSource"]=m.CROSS_PRODUCER
  identity=m.upload_identity(e,source);held={n:{"sha256":x["sha256"],"size":x["size"],"mode":"0500" if n=="gitdesktop" else "0400","dev":1,"ino":i+1,"mtimeNs":2,"ctimeNs":3} for i,(n,x) in enumerate(v["files"].items())}
  stage={"source":source,"consumerAttempt":1,"manifest":v,"upload":{**identity,"size":29092227,"producerJobId":163013042636,"producerLogSha256":m.CROSS_PRODUCER_LOG},"held":held,"stageOnly":True,"nativeLaunch":False}
  post=m.verify_held(stage,source,1,held);clean={"removedExactFixture":True,"childExitCode":0};ins={"runtimeMacDataStoreIdentity":True}
  proc={"source":source,"producerSource":m.CROSS_PRODUCER,"consumerAttempt":1,"exe":str(fixture/"gitdesktop"),"sha256":v["files"]["gitdesktop"]["sha256"],"pid":1,"uid":501,"start":"actual"}
  r={"schemaVersion":1,"platform":"macos","layer":"native","phase":"continuation","sourceSha":source["sourceSha"],"sourceTree":source["sourceTree"],"githubRunId":str(source["run"]),"producerSource":m.CROSS_PRODUCER,"fixtureEquivalent":m.CROSS_FIXTURE,"outcome":"subchecks-passed","runtimeMacDataStoreIdentityApplied":True,"instrumentation":ins,"nativePicker":"not-tested","sourceIdentity":{"sourceSha":source["sourceSha"],"sourceTree":source["sourceTree"],"productEquivalent":False,"releaseVerified":False},"checks":[{"id":i,"result":"passed","details":{}} for i in m.CROSS_REMAINING]}
  result=m.verify_continuation_rows(stage,post,post,clean,proc,r,ins,source,1,fixture,identity)
  self.assertEqual((result["retainedPriorChecks"],result["newChecks"],result["combinedChecks"],result["nativeLaunchCount"]),(9,10,19,1))
  for change in ("fixture","source","producer","check-count","check-id","check-result","cleanup","held","app"):
   a,b,c,d=copy.deepcopy(r),copy.deepcopy(proc),copy.deepcopy(clean),copy.deepcopy(post)
   if change=="fixture":a["fixtureEquivalent"]["head"]="f"*40
   if change=="source":a["sourceSha"]=m.CROSS_PRODUCER["sourceSha"]
   if change=="producer":b["producerSource"]=source
   if change=="check-count":a["checks"].pop()
   if change=="check-id":a["checks"][0]["id"]="GE-APP-001"
   if change=="check-result":a["checks"][0]["result"]="failed"
   if change=="cleanup":c["childExitCode"]=1
   if change=="held":d["privateStageUnchanged"]=False
   if change=="app":b["sha256"]="f"*64
   with self.assertRaises(ValueError):m.verify_continuation_rows(stage,d,post,c,b,a,ins,source,1,fixture,identity)
 def test_deterministic_prior_commit_objects(self):
  def obj(kind,data):return m.hashlib.sha1(kind.encode()+b" "+str(len(data)).encode()+b"\0"+data).hexdigest()
  def tree(data):return obj("tree",b"100644 e2e-file.txt\0"+bytes.fromhex(obj("blob",data)))
  t1=tree(b"base\n");t2=tree(b"base\nchanged\n")
  who="GitEverything Test <test@example.invalid>"
  commit=lambda t,parent,stamp,msg:obj("commit",(f"tree {t}\n"+(f"parent {parent}\n" if parent else "")+f"author {who} {stamp} +0000\ncommitter {who} {stamp} +0000\n\n{msg}\n").encode())
  root=commit(t1,None,1798605349,"fixture baseline")
  self.assertEqual(root,m.CROSS_FIXTURE["parent"]);self.assertEqual(t2,m.CROSS_FIXTURE["tree"])
  self.assertEqual(commit(t2,root,1798605367,"E2E actual GUI commit"),m.CROSS_FIXTURE["head"])
if __name__=="__main__":unittest.main()
