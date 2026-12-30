import importlib.util,pathlib,unittest,copy
P=pathlib.Path(__file__).with_name("e2e-one-pass-dispatch.py")
S=importlib.util.spec_from_file_location("coordinator",P);M=importlib.util.module_from_spec(S);S.loader.exec_module(M)
def fixture_trees():
    a={}
    for k,(old,new) in M.TARGET_DELTA.items():
        if old is not None:a[k]=old
    for k,v in M.TARGET_PINS.items():
        if k not in M.TARGET_CHANGED:a[k]=v
    for i in range(3677-len(a)):a["synthetic/mock/"+str(i)]=["100644","a"*40]
    t={**a,**M.TARGET_PINS}
    return dict(zip(M.TREES,(a,t)))
def metadata():
    repo={"id":M.REPO_ID,"owner":{"id":M.OWNER_ID},"full_name":M.REPO,"default_branch":"master"}
    ref=lambda name,sha:{"ref":name,"object":{"type":"commit","sha":sha}}
    result={"":repo,M.TARGET_REF:ref("refs/heads/"+M.TARGET,M.TARGET_SHA),M.ALL_ZERO:{"total_count":0,"workflow_runs":[]},M.MANUAL_ZERO:{"total_count":0,"workflow_runs":[]}}
    for ref,(tree,parents) in M.COMMITS.items():result["/git/commits/"+ref]={"sha":ref,"tree":{"sha":tree},"parents":[{"sha":i} for i in parents]}
    for ref,rows in fixture_trees().items():result["/git/trees/"+ref+"?recursive=1"]={"sha":ref,"truncated":False,"tree":[{"path":k,"mode":v[0],"sha":v[1],"type":"blob"} for k,v in rows.items()]}
    for id,(name,size,digest,run,head,branch) in M.ARTIFACTS.items():result["/actions/artifacts/"+str(id)]={"id":int(id),"name":name,"size_in_bytes":size,"digest":"sha256:"+digest,"expired":False,"workflow_run":{"id":run,"head_sha":head,"head_branch":branch,"repository_id":M.REPO_ID,"head_repository_id":M.REPO_ID}}
    result[f"/actions/runs/{M.PRODUCER_RUN}"]={"id":M.PRODUCER_RUN,"head_sha":M.PR_HEAD,"head_branch":M.PR_BRANCH,"run_attempt":1,"event":"pull_request","path":".github/workflows/e2e-regression.yml","status":"in_progress","conclusion":None,"workflow_id":469074850,"repository":{"id":M.REPO_ID},"head_repository":{"id":M.REPO_ID}}
    steps=M.PRODUCER_STEPS
    result[f"/actions/jobs/{M.PRODUCER_JOB}"]={"id":M.PRODUCER_JOB,"run_id":M.PRODUCER_RUN,"run_attempt":1,"head_sha":M.PR_HEAD,"name":"native-linux","status":"completed","conclusion":"success","steps":[{"number":int(n),"name":x[0],"conclusion":x[1],"status":"completed"} for n,x in steps.items()]}
    return result
class Checks(unittest.TestCase):
 def event(self):
  e=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",RUNNER_OS="Linux",RUNNER_ARCH="X64",GITHUB_REPOSITORY=M.REPO,GITHUB_REPOSITORY_ID=str(M.REPO_ID),GITHUB_REPOSITORY_OWNER_ID=str(M.OWNER_ID),GITHUB_EVENT_NAME="push",GITHUB_REF=M.REF,GITHUB_REF_TYPE="branch",GITHUB_RUN_ATTEMPT="1",GITHUB_WORKFLOW_REF=M.REPO+"/"+M.WORKFLOW+"@"+M.REF,GITHUB_WORKFLOW_SHA="b"*40,GITHUB_SHA="b"*40,GITHUB_ACTOR_ID=str(M.OWNER_ID))
  d={"repository":{"id":M.REPO_ID,"full_name":M.REPO,"owner":{"id":M.OWNER_ID}},"sender":{"id":M.OWNER_ID},"ref":M.REF,"before":M.PARENT,"after":"b"*40,"created":False,"deleted":False,"forced":False}
  return e,d
 def test_exact_single_app008_coordinator_branch_and_workflow_guards(self):
  expected="test/e2e-current-linux-fresh-host-app008-47b85579-shell-v6-dispatch-20261230"
  self.assertEqual(M.REF,"refs/heads/"+expected)
  self.assertEqual(M.TARGET,"test/e2e-current-linux-fresh-host-app008-47b85579-shell-v6")
  trigger="    branches: ["+expected+"]"
  guard="github.ref == 'refs/heads/"+expected+"'"
  workflow=(trigger+"\n"+guard+"\n"+guard+"\n").encode()
  M.verify_workflow_branch(workflow)
  for bad in (workflow.replace(b"-shell-v6-dispatch",b"-shell-v6-shell-v6-dispatch"),workflow.replace(guard.encode(),b"false",1),workflow.replace(trigger.encode(),b"    branches: [master]"),workflow+guard.encode()):
   with self.assertRaises(ValueError):M.verify_workflow_branch(bad)
 def test_exact_scope_and_wrong_push(self):
  e,d=self.event();M.verify_event(e,d,"b"*40,[M.PARENT],list(M.FILES),True)
  for k,v in (("GITHUB_RUN_ATTEMPT","2"),("GITHUB_ACTOR_ID","1"),("GITHUB_REF","refs/heads/master"),("GITHUB_REPOSITORY_OWNER_ID","1"),("RUNNER_ARCH","ARM64")):
   with self.assertRaises(ValueError):M.verify_event({**e,k:v},d,"b"*40,[M.PARENT],list(M.FILES),True)
  for k,v in (("before","0"*40),("created",True),("deleted",True),("forced",True)):
   with self.assertRaises(ValueError):M.verify_event(e,{**d,k:v},"b"*40,[M.PARENT],list(M.FILES),True)
  with self.assertRaises(ValueError):M.verify_event(e,d,"b"*40,[M.PARENT],list(M.FILES)+["src/Product.tsx"],True)
 def request(self,m,calls,post_status=204,mutate=None):
  def get(path,body=None):
   calls.append((path,body))
   if body is not None:
    self.assertEqual((path,body),(M.DISPATCH,M.BODY));return post_status,None
   self.assertIn(path,m);result=copy.deepcopy(m[path]);return 200,(mutate(path,result,calls) if mutate else result)
  return get
 def test_single_exact_dispatch_double_zero(self):
  calls=[];M.dispatch_once(self.request(metadata(),calls))
  self.assertEqual([x for x in calls if x[1] is not None],[(M.DISPATCH,M.BODY)])
  self.assertEqual(sum(x==(M.ALL_ZERO,None) for x in calls),2);self.assertEqual(sum(x==(M.MANUAL_ZERO,None) for x in calls),2)
  self.assertEqual(sum(x==("",None) for x in calls),2);self.assertEqual(sum(x==(M.TARGET_REF,None) for x in calls),2)
  self.assertFalse(any("/pulls/" in p or p=="/git/ref/heads/master" or "git/ref/heads/"+M.PR_BRANCH==p.lstrip("/") for p,_ in calls))
  self.assertFalse(any("52680920499" in p or "18210899109" in p or "18211752987" in p for p,_ in calls));self.assertFalse(M.PRIOR_V2["nativeLaunch"]);self.assertFalse(M.PRIOR_V2["caseAdmission"]);self.assertEqual(M.PRIOR_LEAN_V3["repoDock"]["conclusion"],"success");self.assertTrue(M.PRIOR_LEAN_V3["repoDock"]["notRerun"]);self.assertFalse(M.PRIOR_LEAN_V3["caseAdmission"]);self.assertTrue(M.PRIOR_POINTER_V4["rowActualHit"]);self.assertEqual(M.PRIOR_POINTER_V4["codePaneCount"],2);self.assertFalse(M.PRIOR_POINTER_V4["caseAdmission"]);self.assertEqual(M.PRIOR_PANE_V5["shellCount"],1);self.assertEqual(M.PRIOR_PANE_V5["groupCount"],0);self.assertFalse(M.PRIOR_PANE_V5["caseAdmission"])
 def fail(self,data,mutate=None):
  calls=[]
  with self.assertRaises(ValueError):M.dispatch_once(self.request(data,calls,mutate=mutate))
  self.assertFalse(any(b is not None for _,b in calls))
 def test_wrong_ancestry_or_product_delta(self):
  for path in (M.TARGET_REF,):
   d=metadata();d[path]["object"]["sha"]="0"*40;self.fail(d)
  d=metadata();d[""]["owner"]["id"]=1;self.fail(d)
  d=metadata();d["/git/commits/"+M.PARENT]["tree"]["sha"]="0"*40;self.fail(d)
  d=metadata();d["/git/commits/"+M.PRODUCER]["parents"]=[{"sha":"0"*40}];self.fail(d)
  d=metadata();d["/git/trees/"+M.PRODUCT_TREE+"?recursive=1"]["tree"].append({"path":"src/new-product.ts","mode":"100644","sha":"0"*40,"type":"blob"});self.fail(d)
  d=metadata();d["/git/trees/"+M.TARGET_TREE+"?recursive=1"]["tree"][0]["sha"]="0"*40;self.fail(d)
 def test_expired_wrong_artifact_or_runtime_context(self):
  for id in M.ARTIFACTS:
   d=metadata();d["/actions/artifacts/"+str(id)]["expired"]=True;self.fail(d)
  d=metadata();d[f"/actions/jobs/{M.PRODUCER_JOB}"]["steps"][1]["conclusion"]="failure";self.fail(d)
  d=metadata();d[f"/actions/runs/{M.PRODUCER_RUN}"]["head_sha"]="0"*40;self.fail(d)
  d=metadata();d[f"/actions/runs/{M.PRODUCER_RUN}"]["head_branch"]="other";self.fail(d)
 def test_immediate_duplicate_or_moved_head_never_posts(self):
  for p in (M.ALL_ZERO,M.MANUAL_ZERO,M.TARGET_REF):
   def mutate(path,r,calls):
    if path==p and sum(x==(p,None) for x in calls)==2:
     if path.endswith("per_page=2"):return {"total_count":1,"workflow_runs":[{}]}
     r["object"]["sha"]="0"*40
    return r
   self.fail(metadata(),mutate)
 def test_denied_no_retry(self):
  calls=[]
  with self.assertRaises(ValueError):M.dispatch_once(self.request(metadata(),calls,403))
  self.assertEqual([x for x in calls if x[1] is not None],[(M.DISPATCH,M.BODY)])
if __name__=="__main__":unittest.main()
