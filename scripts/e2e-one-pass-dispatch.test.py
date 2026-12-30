import importlib.util,pathlib,unittest,copy
P=pathlib.Path(__file__).with_name("e2e-one-pass-dispatch.py")
S=importlib.util.spec_from_file_location("coordinator",P);M=importlib.util.module_from_spec(S);S.loader.exec_module(M)
def fixture_trees():
    a={}
    for k,(old,new) in M.TARGET_DELTA.items():
        if old is not None:a[k]=old
    for k,v in M.TARGET_PINS.items():
        if k not in M.TARGET_DELTA:a[k]=v
    for i in range(20):a["synthetic/mock/"+str(i)]=["100644","a"*40]
    t={**a,**M.TARGET_PINS}
    return dict(zip(M.TREES,(a,t)))
def metadata():
    repo={"id":M.REPO_ID,"owner":{"id":M.OWNER_ID},"full_name":M.REPO,"default_branch":"master"}
    ref=lambda name,sha:{"ref":name,"object":{"type":"commit","sha":sha}}
    result={"":repo,M.TARGET_REF:ref("refs/heads/"+M.TARGET,M.TARGET_SHA),M.ALL_ZERO:{"total_count":0,"workflow_runs":[]},M.MANUAL_ZERO:{"total_count":0,"workflow_runs":[]}}
    for ref,(tree,parents) in M.COMMITS.items():result["/git/commits/"+ref]={"sha":ref,"tree":{"sha":tree},"parents":[{"sha":i} for i in parents]}
    for ref,rows in fixture_trees().items():result["/git/trees/"+ref+"?recursive=1"]={"sha":ref,"truncated":False,"tree":[{"path":k,"mode":v[0],"sha":v[1],"type":"blob"} for k,v in rows.items()]}
    return result
class Checks(unittest.TestCase):
 def event(self):
  e=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",RUNNER_OS="Linux",RUNNER_ARCH="X64",GITHUB_REPOSITORY=M.REPO,GITHUB_REPOSITORY_ID=str(M.REPO_ID),GITHUB_REPOSITORY_OWNER_ID=str(M.OWNER_ID),GITHUB_EVENT_NAME="push",GITHUB_REF=M.REF,GITHUB_REF_TYPE="branch",GITHUB_RUN_ATTEMPT="1",GITHUB_WORKFLOW_REF=M.REPO+"/"+M.WORKFLOW+"@"+M.REF,GITHUB_WORKFLOW_SHA="b"*40,GITHUB_SHA="b"*40,GITHUB_ACTOR_ID=str(M.OWNER_ID))
  d={"repository":{"id":M.REPO_ID,"full_name":M.REPO,"owner":{"id":M.OWNER_ID}},"sender":{"id":M.OWNER_ID},"ref":M.REF,"before":M.PARENT,"after":"b"*40,"created":False,"deleted":False,"forced":False}
  return e,d
 def test_exact_single_webview2_acquisition_coordinator_guards(self):
  expected="test/e2e-windows-webview2-fixed-runtime-acquisition-dispatch-20261230"
  self.assertEqual(M.REF,"refs/heads/"+expected)
  self.assertEqual(M.TARGET,"test/e2e-windows-webview2-fixed-runtime-acquisition")
  trigger="    branches: ["+expected+"]"
  guard="github.ref == 'refs/heads/"+expected+"'"
  workflow=(trigger+"\n"+guard+"\n"+guard+"\n").encode()
  M.verify_workflow_branch(workflow)
  for bad in (workflow.replace(b"-acquisition-dispatch",b"-acquisition-acquisition-dispatch"),workflow.replace(guard.encode(),b"false",1),workflow.replace(trigger.encode(),b"    branches: [master]"),workflow+guard.encode()):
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
  self.assertFalse(any("/pulls/" in p or p=="/git/ref/heads/master" or "/actions/artifacts/" in p for p,_ in calls))
  self.assertEqual(M.CAB_VERSION,"159.0.4402.78")
  self.assertEqual(M.BODY,{"ref":M.TARGET,"inputs":{"profile":"daily"}})
 def fail(self,data,mutate=None):
  calls=[]
  with self.assertRaises(ValueError):M.dispatch_once(self.request(data,calls,mutate=mutate))
  self.assertFalse(any(b is not None for _,b in calls))
 def test_wrong_ancestry_or_product_delta(self):
  for path in (M.TARGET_REF,):
   d=metadata();d[path]["object"]["sha"]="0"*40;self.fail(d)
  d=metadata();d[""]["owner"]["id"]=1;self.fail(d)
  d=metadata();d["/git/commits/"+M.PARENT]["tree"]["sha"]="0"*40;self.fail(d)
  d=metadata();d["/git/commits/"+M.TARGET_SHA]["parents"]=[{"sha":"0"*40}];self.fail(d)
  d=metadata();d["/git/trees/"+M.OLD_TREE+"?recursive=1"]["tree"].append({"path":"src/new-product.ts","mode":"100644","sha":"0"*40,"type":"blob"});self.fail(d)
  d=metadata();d["/git/trees/"+M.TARGET_TREE+"?recursive=1"]["tree"][0]["sha"]="0"*40;self.fail(d)
 def test_actual_historical_parent_exact(self):
  self.assertEqual(M.COMMITS[M.SEED],(M.SEED_TREE,["c93e12e7f69605f8c0b6f54a551969469971a1ce"]))
  self.assertEqual(M.COMMITS[M.PRIOR_COORD],(M.PRIOR_COORD_TREE,[M.SEED]))
  self.assertEqual(M.COMMITS[M.PARENT],(M.PARENT_TREE,[M.PRIOR_COORD]))
  self.assertEqual(M.COMMITS[M.PRIOR_TARGET],(M.PRIOR_TARGET_TREE,[M.SEED]))
  self.assertEqual(M.COMMITS[M.OLD_SHA],(M.OLD_TREE,[M.PRIOR_TARGET]))
  self.assertEqual(M.COMMITS[M.TARGET_SHA],(M.TARGET_TREE,[M.OLD_SHA]))
  d=metadata();d["/git/commits/"+M.SEED]["parents"]=[{"sha":"c93e12e7f69605f8c0b6f54a551969471971a1ce"}];self.fail(d)
  for ref in (M.PRIOR_COORD,M.PARENT,M.PRIOR_TARGET,M.OLD_SHA):
   d=metadata();d["/git/commits/"+ref]["parents"]=[{"sha":"e"*40}];self.fail(d)
 def test_raw_target_pins_and_complete_tree(self):
  d=metadata();d["/git/trees/"+M.TARGET_TREE+"?recursive=1"]["truncated"]=True;self.fail(d)
  d=metadata();d["/git/commits/"+M.TARGET_SHA]["parents"].append({"sha":"a"*40});self.fail(d)
  d=metadata();path="/git/trees/"+M.TARGET_TREE+"?recursive=1";name="scripts/e2e-windows-webview2-fixed-acquisition.py"
  next(x for x in d[path]["tree"] if x["path"]==name)["sha"]="0"*40;self.fail(d)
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
