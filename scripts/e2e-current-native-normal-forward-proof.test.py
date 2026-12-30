import importlib.util,io,json,unittest,urllib.error,urllib.request
from email.message import Message
from pathlib import Path
P=Path(__file__).with_name("e2e-current-native-normal-forward-proof.py")
S=importlib.util.spec_from_file_location("proof",P);M=importlib.util.module_from_spec(S);S.loader.exec_module(M)
class ProofTests(unittest.TestCase):
 def artifact(self,p):
  return {"id":p["id"],"name":p["name"],"size_in_bytes":p["size"],"digest":"sha256:"+p["sha256"],"expired":False,"workflow_run":{"id":p["run"],"repository_id":M.RID,"head_repository_id":M.RID,"head_sha":p["head"],"head_branch":p["branch"]}}
 def test_exact_artifact_lists(self):
  rows=[self.artifact(p) for p in M.ARTS.values()]
  M.verify_list({"total_count":len(rows),"artifacts":rows},M.RUN)
  other={"id":999,"name":"e2e-contract-current"};M.verify_list({"total_count":len(rows)+1,"artifacts":rows+[other]},M.RUN)
  for bad in (rows[:-1],rows+[{**other,"name":"e2e-current-linux-native-quarantine"}],rows+[rows[0]]):
   with self.assertRaises(ValueError):M.verify_list({"total_count":len(bad),"artifacts":bad},M.RUN)
  with self.assertRaises(ValueError):M.verify_list({"total_count":len(rows)+1,"artifacts":rows},M.RUN)
 def test_artifact_negative(self):
  row=self.artifact(M.NORMAL)
  for k,v in (("expired",True),("name","quarantine"),("size_in_bytes",1),("digest","sha256:"+"0"*64)):
   with self.assertRaises(ValueError):M.verify_art({**row,k:v},M.NORMAL)
 def test_run_exact_and_negative(self):
  r={"id":M.RUN,"head_sha":M.HEAD,"head_branch":M.BRANCH,"event":"pull_request","status":"in_progress","conclusion":None,"run_attempt":1,"path":M.WORKFLOW,"workflow_id":469074850,"repository":{"id":M.RID,"full_name":M.REPO},"head_repository":{"id":M.RID}}
  M.verify_run(r,M.RUN,M.HEAD,M.BRANCH,"pull_request")
  M.verify_run({**r,"status":"completed","conclusion":"failure"},M.RUN,M.HEAD,M.BRANCH,"pull_request")
  for k,v in (("run_attempt",2),("status","queued"),("workflow_id",1),("head_sha","0"*40),("event","workflow_dispatch")):
   with self.assertRaises(ValueError):M.verify_run({**r,k:v},M.RUN,M.HEAD,M.BRANCH,"pull_request")
 def test_steps_exact_and_no_quarantine(self):
  rows=[{"number":int(n),"name":v[0],"status":"completed","conclusion":v[1]} for n,v in M.STEPS.items()]
  M.steps({"steps":rows},M.STEPS)
  for row in rows:
   if row["number"]==20:row["conclusion"]="success"
  with self.assertRaises(ValueError):M.steps({"steps":rows},M.STEPS)
 def test_binding_order_and_exact_json(self):
  lines=["2026-12-30T02:14:48.0142974Z manifest_sha256="+M.BIND["manifestSha256"],"2026-12-30T02:14:51.4039043Z SHA256 digest of uploaded artifact is "+M.BIND["artifactDigest"],"2026-12-30T02:14:51.7312071Z Artifact "+M.BIND["artifactName"]+" successfully finalized. Artifact ID 18204081796","2026-12-30T02:14:51.7313254Z Artifact "+M.BIND["artifactName"]+" has been successfully uploaded! Final size is 31397770 bytes. Artifact ID is 18204081796","2026-12-30T02:14:52.5161483Z "+json.dumps(M.BIND),"2026-12-30T02:16:25.5519979Z "+json.dumps(M.MR_PROOF)]
  M.binding(lines)
  with self.assertRaises(ValueError):M.binding(list(reversed(lines)))
  with self.assertRaises(ValueError):M.binding(lines+[lines[0]])
  with self.assertRaises(ValueError):M.binding(lines[:-1]+["2026-12-30T02:16:25.5519979Z {}"])
 def test_log_canonical(self):
  self.assertEqual(M.canonical_log(b"a\r\nb\r\n",4,M.sha(b"a\nb\n")),["a","b"])
  with self.assertRaises(ValueError):M.canonical_log(b"opaque",M.LOG_BYTES,M.LOG_SHA)
 def test_same_workflow_scope_output(self):
  s={"candidateBaseSha":M.BIND["source"]["sourceSha"],"candidateBaseTree":M.BIND["source"]["sourceTree"],"producerSourceSha":M.BIND["source"]["sourceSha"],"producerSourceTree":M.BIND["source"]["sourceTree"],"producerArtifactId":M.NORMAL["id"],"sourceSha":"a"*40,"sourceTree":"b"*40,"row":None,"immutableBuildEquivalent":True,"currentBranchEquivalent":False,"producerRuntimeEquivalent":False,"masterProductEquivalent":False,"historicalAdmission":False,"productionPackage":False,"nativeLaunch":False,"artifactAuthorization":False}
  p=M.proof_json(s,123);h=M.sha(p.encode())
  self.assertEqual(M.verify_scope_output({**s,"row":"app008"},123,p,h)["consumer"]["rows"],["app008","repo-dock"])
  self.assertEqual(M.verify_scope_output({**s,"row":"repo-dock"},123,p,h)["producerJobId"],M.JOB)
  for a,b,c,d in ((s,124,p,h),(s,123,p+" ",h),(s,123,p,"0"*64),({**s,"producerArtifactId":1},123,p,h),({**s,"sourceSha":"c"*40},123,p,h),({**s,"masterProductEquivalent":True},123,p,h),({**s,"historicalAdmission":True},123,p,h)):
   with self.assertRaises(ValueError):M.verify_scope_output(a,b,c,d)
 def test_post_stage_runtime_and_owned_files(self):
  b={"files":{"app":{"sha256":"a"}}};rt={"qualified":True,"mismatchedFields":[],"artifactId":M.NORMAL["id"],"qualificationScope":"observed-current-host","producerRuntimeEquivalent":False}
  self.assertEqual(M.post_stage_record(b,b["files"],rt)["runtime"],rt)
  for actual,runtime in (({},rt),(b["files"],{**rt,"qualified":False}),(b["files"],{**rt,"mismatchedFields":["dpkgRosterSha256"]}),(b["files"],{**rt,"artifactId":1})):
   with self.assertRaises(ValueError):M.post_stage_record(b,actual,runtime)
 def test_observed_two_checkpoints_required_optional_maps_not_gate(self):
  common={"sourceSha":"a"*40,"run":"123","row":"app008","qualificationScope":"observed-current-host","producerRuntimeEquivalent":False,"caseAdmission":False}
  scope={"sourceSha":"a"*40,"row":"app008"};setup={"finalDpkgSha256":"b"*64}
  names=("app","driver","WebKitWebDriver");checks=[{"mode":m,"exitCode":0,"qualified":True,"unresolvedDependency":False} for m in ("verify","list")]
  programs={x:{"executable":{"sha256":x},"loaderChecks":checks} for x in names};programs["WebKitWebProcess"]={"requiredOwnedPackageExecutable":True}
  loader={**common,"nativeLaunch":False,"qualifiedStandardLoader":True,"programs":programs,"currentDpkgSha256":"b"*64}
  def pid(n):return {"pid":n,"start":"1","net":"net:[1]","mount":"mnt:[2]","exe":"owned"}
  snapshots=[{**common,"phase":p,"nativeLaunchObserved":True,"observedSnapshotOnly":True,"ownedPrivateAppDriverVerified":True,"allLoadedModulesVerified":False,"optionalMapsRecorded":False,"app":pid(1),"driver":pid(2),"appExecutable":programs["app"]["executable"],"driverExecutable":programs["driver"]["executable"],"processes":[]} for p in ("start","end")]
  after={"unchanged":True,"caseAdmission":False,"runtime":{"qualificationScope":"observed-current-host","producerRuntimeEquivalent":False,"qualified":True,"fields":{"dpkgRosterSha256":{"actual":"b"*64}}}}
  r=M.verified_observed(scope,"123",setup,loader,*snapshots,after);self.assertTrue(r["observedCurrentHostVerified"]);self.assertFalse(r["optionalMapsRecordedBoth"]);self.assertFalse(r["allLoadedModulesVerified"]);self.assertFalse(r["currentBranchEquivalent"]);self.assertFalse(r["producerRuntimeEquivalent"]);self.assertFalse(r["caseAdmission"])
  for bad in ({**snapshots[1],"phase":"wrong"},{**snapshots[1],"ownedPrivateAppDriverVerified":False},{**snapshots[1],"app":pid(3)},{**snapshots[1],"appExecutable":{}},{**snapshots[1],"producerRuntimeEquivalent":True},{**snapshots[1],"optionalMapsRecorded":None}):
   with self.assertRaises(ValueError):M.verified_observed(scope,"123",setup,loader,snapshots[0],bad,after)
  for bad in ({**loader,"qualifiedStandardLoader":False},{**loader,"programs":{**programs,"driver":{**programs["driver"],"loaderChecks":[{"mode":"verify","qualified":False},{"mode":"list","qualified":True}]}}}):
   with self.assertRaises(ValueError):M.verified_observed(scope,"123",setup,bad,*snapshots,after)
 def test_exact_log_redirect_and_no_forwarded_token(self):
  def response(code,headers=(),data=b""):
   r=io.BytesIO(data);r.code=code;r.headers=Message()
   for k,v in headers:r.headers[k]=v
   return r
  uri="https://results-receiver.actions.githubusercontent.com/log?sig=inert"
  class Opener:
   def __init__(self,results):self.results=list(results);self.requests=[]
   def open(self,request,timeout):
    self.requests.append(request)
    return self.results.pop(0)
  for job in (M.JOB,):
   o=Opener([response(302,[("Location",uri)]),response(200,[("Content-Length","3")],b"a\r\n")])
   raw=M.read_job_log(f"actions/jobs/{job}/logs",o,"inert-token")
   self.assertEqual(M.canonical_log(raw,2,M.sha(b"a\n")),["a"])
   self.assertEqual(len(o.requests),2)
   self.assertEqual(o.requests[0].full_url,f"https://api.github.com/repos/{M.REPO}/actions/jobs/{job}/logs")
   self.assertEqual(o.requests[0].get_header("Authorization"),"Bearer inert-token")
   self.assertEqual(o.requests[1].full_url,uri)
   self.assertIsNone(o.requests[1].get_header("Authorization"))
   self.assertEqual([r.get_method() for r in o.requests],["GET","GET"])
  self.assertEqual(M.signed_log_url("https://productionresultssa1.blob.core.windows.net/log?sig=inert"),"https://productionresultssa1.blob.core.windows.net/log?sig=inert")
  for url in ("http://results-receiver.actions.githubusercontent.com/a?b","https://bad.test/a?b","https://results-receiver.actions.githubusercontent.com.bad.test/a?b","https://user@results-receiver.actions.githubusercontent.com/a?b","https://results-receiver.actions.githubusercontent.com:443/a?b","https://results-receiver.actions.githubusercontent.com/a?b#x","https://results-receiver.actions.githubusercontent.com/a","https://results-receiver.actions.githubusercontent.com/a?b\\c","https://1.blob.core.windows.net/a?b"):
   o=Opener([response(302,[("Location",url)])])
   with self.assertRaises(ValueError):M.read_job_log(f"actions/jobs/{M.JOB}/logs",o,"inert-token")
   self.assertEqual(len(o.requests),1)
  with self.assertRaisesRegex(ValueError,"^exact job log redirect host allowlisted=false$"):M.signed_log_url("https://bad.test/private-path?sig=secret")
  for initial in (response(200),response(302),response(302,[("Location",uri),("Location",uri)])):
   o=Opener([initial])
   with self.assertRaises(ValueError):M.read_job_log(f"actions/jobs/{M.JOB}/logs",o,"inert-token")
   self.assertEqual(len(o.requests),1)
  for final in (response(302,[("Location",uri)]),response(404),response(200,data=b""),response(200,[("Content-Length","9999999")],b"x"),response(200,[("Content-Length","2")],b"x"),response(200,data=b"x"*(M.LOG_LIMIT+1))):
   o=Opener([response(302,[("Location",uri)]),final])
   with self.assertRaises(ValueError):M.read_job_log(f"actions/jobs/{M.JOB}/logs",o,"inert-token")
   self.assertEqual(len(o.requests),2)
  for path in ("actions/jobs/1/logs","actions/jobs/162964867330/logs?foo=1"):
   o=Opener([])
   with self.assertRaises(ValueError):M.read_job_log(path,o,"inert-token")
   self.assertEqual(o.requests,[])
 def test_exact_log_http_errors_and_redirect_handler(self):
  uri="https://results-receiver.actions.githubusercontent.com/log?sig=inert";headers=Message();headers["Location"]=uri
  class Opener:
   def __init__(self,results):self.results=list(results);self.calls=0
   def open(self,request,timeout):
    self.calls+=1
    r=self.results.pop(0)
    if isinstance(r,Exception):raise r
    return r
  ok=io.BytesIO(b"ok");ok.code=200;ok.headers=Message()
  o=Opener([urllib.error.HTTPError("https://api.github.com",302,"redirect",headers,io.BytesIO()),ok])
  self.assertEqual(M.read_job_log(f"actions/jobs/{M.JOB}/logs",o,"inert-token"),b"ok")
  for failure in (urllib.error.HTTPError("https://api.github.com",403,"secret body",Message(),io.BytesIO()),OSError("secret")):
   o=Opener([failure])
   with self.assertRaisesRegex(ValueError,"exact job log api (HTTP 403|transport failure)"):M.read_job_log(f"actions/jobs/{M.JOB}/logs",o,"inert-token")
   self.assertEqual(o.calls,1)
  self.assertIsNone(M.NoLogRedirect().redirect_request(None,None,None,None,None,None))
  with self.assertRaises(ValueError):M.gh(f"actions/jobs/{M.JOB}/logs",M.LOG_LIMIT)
if __name__=="__main__":unittest.main()
