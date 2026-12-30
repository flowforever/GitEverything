import contextlib,io,importlib.util,json,pathlib,types,unittest,zipfile
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-post379-mac-signed-retained-regression.py")
spec=importlib.util.spec_from_file_location("retained",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
 def event(self):
  repo={"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER}}
  p={"number":381,"repository":repo,"pull_request":{"number":381,"head":{"repo":repo,"ref":m.BRANCH,"sha":"a"*40},"base":{"repo":repo,"ref":"master","sha":m.MERGED}}}
  e={"GITHUB_JOB":"proof_scope","GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_EVENT_NAME":"pull_request","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":str(m.REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":str(m.OWNER),"GITHUB_HEAD_REF":m.BRANCH,"GITHUB_BASE_REF":"master","GITHUB_RUN_ATTEMPT":"1","GITHUB_REF":"refs/pull/381/merge","GE_E2E_PR_BASE":m.MERGED,"GITHUB_SHA":"b"*40}
  return e,p
 def test_geometry_wait_only_stronger_restore(self):
  old=b'prefix\n    await selectMode("Markdown Diff", "diff", layout === "horizontal");\nsuffix\n'
  new=b'prefix\n    await selectMode("Markdown Diff", "diff", true);\nsuffix\n'
  m.geometry_wait_equivalent(old,new)
  for invalid in (old,new+b"extra",new.replace(b"true",b"false"),new.replace(b"suffix",b"changed")):
   with self.assertRaises(ValueError):m.geometry_wait_equivalent(old,invalid)
 def test_pins(self):
  m.validate_pins()
  with patch.object(m,"GATE_RECEIPT",(1,2,"x",1)),self.assertRaises(ValueError):m.validate_pins()
  with patch.object(m,"LOG_PINS",{}),self.assertRaises(ValueError):m.validate_pins()
 def test_event(self):
  e,p=self.event();self.assertEqual(m.exact_event(e,p),("a"*40,"b"*40))
  for k,v in (("GITHUB_JOB","native-macos"),("GITHUB_REPOSITORY_ID","0"),("GITHUB_REF","refs/pull/382/merge"),("GITHUB_RUN_ATTEMPT","2"),("GE_E2E_PR_BASE",m.BASE),("RUNNER_ENVIRONMENT","self-hosted"),("OPENAI_API_KEY","unexpected")):
   with self.subTest(k=k),self.assertRaises(ValueError):m.exact_event({**e,k:v},p)
  p["pull_request"]["base"]["sha"]=m.BASE
  with self.assertRaises(ValueError):m.exact_event(e,p)
 def test_only_exact_merged_pr_metadata_route(self):
  # Test actual primitive transport adapter boundaries, no external calls.
  class Base:
   def __call__(self,endpoint):
    if endpoint.startswith("pulls/"):raise ValueError("unexpected API endpoint")
    return endpoint.encode()
  base=Base()
  answer=types.SimpleNamespace(returncode=0,stdout=b'{"merged":true}',stderr=b"")
  with patch.dict(m.os.environ,{"GH_TOKEN":"test-token","GH_DEBUG":"api","DEBUG":"1","GH_HOST":"foreign","GH_PROMPT_DISABLED":"0"},clear=True),patch.object(m.subprocess,"run",return_value=answer) as run:
   self.assertEqual(m.retained_metadata_get(base,"pulls/380"),answer.stdout)
   run.assert_called_once_with(["gh","api","--method","GET","repos/flowforever/GitEverything/pulls/380"],stdout=m.subprocess.PIPE,stderr=m.subprocess.PIPE,timeout=180,env={"GH_TOKEN":"test-token","GH_HOST":"github.com","GH_PROMPT_DISABLED":"1"})
   for endpoint in ("pulls/381","pulls/380?per_page=100&page=1","pulls/380/","pulls/0380"):
    with self.assertRaises(ValueError):m.retained_metadata_get(base,endpoint)
   for endpoint in ("actions/runs/52682799524","actions/runs/52682799524/attempts/1/jobs?per_page=100&page=1","actions/runs/52682799524/artifacts?per_page=100&page=1","actions/artifacts/18213220069","git/commits/"+m.HEAD):
    self.assertEqual(m.retained_metadata_get(base,endpoint),endpoint.encode())
   self.assertEqual(run.call_count,1)
  with patch.object(m.subprocess,"run",return_value=types.SimpleNamespace(returncode=1,stdout=b"untrusted",stderr=b"secret")):
   with self.assertRaises(ValueError):m.retained_metadata_get(base,"pulls/380")
 def test_actual_primitive_transport_boundaries(self):
  api=m.module("actual_primitives","8604ddd1a5fcfd12f9989e3a372dccb7d1e8be80a39b0359c3bf258793fcd12a","scripts/e2e-historical-proof-primitives.py")
  endpoints=["pulls/380",f"actions/runs/{m.RUN}",f"actions/runs/{m.RUN}/attempts/1/jobs?per_page=100&page=1",f"actions/runs/{m.RUN}/artifacts?per_page=100&page=1",f"actions/artifacts/{m.GATE_RECEIPT[0]}",f"actions/artifacts/{m.MAC_ART[0]}","actions/runs/52674307561","actions/runs/52674307561/attempts/1/jobs?per_page=100&page=1","actions/runs/52674307561/artifacts?per_page=100&page=1","actions/artifacts/18209182909","actions/artifacts/18211087065","actions/artifacts/18212125282","actions/runs/52659722116/artifacts?per_page=100&page=1","git/commits/"+m.HEAD]
  answer=types.SimpleNamespace(returncode=0,stdout=b"exact",stderr=b"")
  with patch.dict(m.os.environ,{"GH_TOKEN":"test-only","GH_DEBUG":"api","DEBUG":"1","GH_HOST":"wrong","GH_PROMPT_DISABLED":"0"},clear=True),patch.object(m.subprocess,"run",return_value=answer) as run:
   for endpoint in endpoints:
    self.assertEqual(m.retained_metadata_get(api.metadata_get,endpoint),b"exact")
   for endpoint in ("pulls/381","pulls/380?per_page=100&page=1","pulls/380/","pulls/0380"):
    with self.assertRaises(ValueError):m.retained_metadata_get(api.metadata_get,endpoint)
   self.assertEqual(run.call_count,len(endpoints))
   for call,endpoint in zip(run.call_args_list,endpoints):
    self.assertEqual(call.args[0],["gh","api","--method","GET",f"repos/flowforever/GitEverything/{endpoint}"])
    self.assertEqual(call.kwargs["env"],{"GH_TOKEN":"test-only","GH_HOST":"github.com","GH_PROMPT_DISABLED":"1"})
    self.assertEqual(call.kwargs["timeout"],180)
 def test_exact_381_successor_checkout_ancestry(self):
  h="a"*40;s="b"*40;tree="c"*40;v9="d"*40
  commits={m.MERGED:(m.MERGED,m.TREE,m.MERGED_PARENTS),m.HEAD:(m.HEAD,m.TREE,[v9]),m.SOURCE:(m.SOURCE,m.TREE,[m.BASE,m.HEAD]),m.PR381_PARENT:(m.PR381_PARENT,m.PR381_PRIOR_TREE,[m.MERGED]),m.PR381_PRIOR_SOURCE:(m.PR381_PRIOR_SOURCE,m.PR381_PRIOR_TREE,[m.MERGED,m.PR381_PARENT]),h:(h,tree,[m.PR381_PARENT]),s:(s,tree,[m.MERGED,h])}
  v=types.SimpleNamespace(V9_HEAD=v9,commit=lambda x:commits[x],entries=lambda x:{'tree':commits[x][1]},git=lambda *args:s.encode())
  self.assertEqual(m.verify_checkout_ancestry(v,h,s),(h,tree,[m.PR381_PARENT]))
  for ref,parents in ((m.PR381_PARENT,[m.BASE]),(m.PR381_PRIOR_SOURCE,[m.PR381_PARENT,m.MERGED]),(h,[m.MERGED]),(s,[h,m.MERGED])):
   value=commits[ref];commits[ref]=(ref,value[1],parents)
   with self.assertRaises(ValueError):m.verify_checkout_ancestry(v,h,s)
   commits[ref]=value
 def test_exact_merge_pr(self):
  repo={"id":m.REPO_ID,"full_name":m.REPO}
  p={"number":380,"merged":True,"state":"closed","merge_commit_sha":m.MERGED,"head":{"sha":m.HEAD,"ref":m.OLD_BRANCH,"repo":repo},"base":{"ref":"master","repo":repo}}
  m.verify_pr(lambda _:json.dumps(p))
  for k,val in (("merged",False),("merge_commit_sha","a"*40),("state","open")):
   with self.assertRaises(ValueError):m.verify_pr(lambda _:json.dumps({**p,k:val}))
 def test_exact_run(self):
  r={"id":m.RUN,"run_attempt":1,"head_sha":m.HEAD,"head_branch":m.OLD_BRANCH,"event":"pull_request","path":".github/workflows/e2e-regression.yml","status":"completed","conclusion":"success","repository":{"id":m.REPO_ID},"head_repository":{"id":m.REPO_ID}}
  self.assertEqual(m.exact_run(lambda _:json.dumps(r)),r)
  for k,val in (("head_sha",m.SOURCE),("conclusion","failure"),("run_attempt",2)):
   with self.assertRaises(ValueError):m.exact_run(lambda _:json.dumps({**r,k:val}))
 def test_job_roster(self):
  rows=[];logs={};rawpins={}
  for jid,(name,result) in m.JOB_EXPECTED.items():
   rows.append({"id":jid,"name":name,"status":"completed","conclusion":result,"run_id":m.RUN,"run_attempt":1,"steps":[] if result=="skipped" else [{"name":"p","conclusion":"success"}]})
   if result=="success":
    b=str(jid).encode();logs[f"actions/jobs/{jid}/logs"]=b;rawpins[jid]=(len(b),m.sha(b))
  api=types.SimpleNamespace(listed=lambda *_:rows,validate_job=lambda *args:None)
  old=types.SimpleNamespace(checkout_log=lambda *args:None)
  with patch.object(m,"LOG_PINS",rawpins):
   self.assertEqual(set(m.exact_jobs(None,api,logs.__getitem__,old)),{"proof_scope","successor_retention","native-macos","retained-mr-readiness"})
   bad=next(j for j in rows if j["conclusion"]=="skipped");bad["steps"]=[{"name":"unexpected"}]
   with self.assertRaises(ValueError):m.exact_jobs(None,api,logs.__getitem__,old)
   bad["steps"]=[];logs[f"actions/jobs/{m.CONSUMER}/logs"]=b"altered"
   with self.assertRaises(ValueError):m.exact_jobs(None,api,logs.__getitem__,old)
 def test_ready(self):
  names={"proof_scope":[],"successor_retention":["Authenticate exact V7 slots and successful V9 Mac seal and partial proof","Require exact seven retained slots, target proof and sole Mac Native recovery"],"native-macos":["Authenticate and download exact prior Mac Native seal","Actual WKWebView GUI using exact retained Mac Native seal","Verify exact recovered Mac Native result and cleanup","Upload actual Mac Native recovery evidence"],"retained-mr-readiness":["Require seven retained slots and actual exact recovered Mac Native result"]}
  marker=b'{"sevenRetained":true,"priorRun":52659722116,"priorMacChecks":9,"macNativeRecoveryVerified":true,"historicalAdmission":false,"productionRelease":false}'
  rows={n:({"steps":steps},marker+b"\nExact verified retention receipt SHA256: "+m.GATE_MEMBER.encode()) for n,steps in names.items()}
  def step(job,n,success):m.need(n in job["steps"] and success=="success","missing step")
  v=types.SimpleNamespace(step=step);m.verify_ready(rows,v)
  j,b=rows["retained-mr-readiness"];rows["retained-mr-readiness"]=(j,b.replace(m.GATE_MEMBER.encode(),b"0"*64))
  with self.assertRaises(ValueError):m.verify_ready(rows,v)
 def test_member_tamper(self):
  b=b'{"test":true}\n';f=io.BytesIO()
  with zipfile.ZipFile(f,"w") as z:z.writestr("m",b)
  with zipfile.ZipFile(f) as z,patch.object(m,"MEMBER_PINS",{"m":(len(b),m.sha(b))}):self.assertEqual(m.read_member(z,"m"),{"test":True})
  with zipfile.ZipFile(f) as z,patch.object(m,"MEMBER_PINS",{"m":(len(b), "0"*64)}),self.assertRaises(ValueError):m.read_member(z,"m")
 def test_bound_metadata(self):
  aid,size,d,count=m.MAC_ART;name="actual";row={"name":name,"workflow_run":{"head_repository_id":m.REPO_ID}}
  api=types.SimpleNamespace(exact_one=lambda *_:row,validate_artifact=lambda *a:{"artifactId":aid,"metadataSize":size,"sha256":d,"name":name})
  seen=[]
  old=types.SimpleNamespace(upload=lambda *a:seen.append(a))
  result=m.bound(lambda _:json.dumps(row),api,old,[row],b"log",m.MAC_ART,name,lambda pin:pin)
  self.assertEqual(result,m.MAC_ART);self.assertEqual(seen,[(b"log",name,aid,size,d)])
  row["workflow_run"]["head_repository_id"]=0
  with self.assertRaises(ValueError):m.bound(lambda _:json.dumps(row),api,old,[row],b"log",m.MAC_ART,name,lambda pin:pin)
if __name__=="__main__":unittest.main()
