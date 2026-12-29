import importlib.util, pathlib, unittest, urllib.parse
p=pathlib.Path(__file__).with_name("e2e-one-pass-dispatch.py")
s=importlib.util.spec_from_file_location("cohort",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Checks(unittest.TestCase):
 def event(self):
  env=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",GITHUB_REPOSITORY=m.REPO,GITHUB_REPOSITORY_ID=str(m.REPO_ID),GITHUB_EVENT_NAME="push",GITHUB_REF=m.REF,GITHUB_REF_TYPE="branch",GITHUB_RUN_ATTEMPT="1",GITHUB_WORKFLOW_REF=m.REPO+"/"+m.WORKFLOW+"@"+m.REF,GITHUB_WORKFLOW_SHA="b"*40,GITHUB_SHA="b"*40,GITHUB_ACTOR_ID=str(m.OWNER_ID))
  data={"repository":{"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}},"sender":{"id":m.OWNER_ID},"ref":m.REF,"before":m.PARENT,"after":"b"*40,"forced":False}
  return env,data
 def commit(self,t):return {"sha":t[1],"tree":{"sha":t[2]},"parents":[{"sha":m.PRIOR_TARGET}]}
 def context(self,path):
  if path=="/actions/workflows/e2e-performance-pair.yml":return 200,{"id":469853986,"path":".github/workflows/e2e-performance-pair.yml","state":"active"}
  if path=="/actions/runs/52575949512":return 200,{"id":52575949512,"head_sha":"08a6f344dc2344dbd9106eb2896147b867ff9944","path":".github/workflows/e2e-one-pass-dispatch.yml","event":"push","run_attempt":1,"status":"completed","conclusion":"failure"}
  if path.startswith(m.LIST+"?") and "1dcd71125bd7fc2517cffe3a55297f8ef29f6e8f" in path:return 200,{"total_count":0,"workflow_runs":[]}
  if path=="/git/ref/heads/master":return 200,{"ref":"refs/heads/master","object":{"type":"commit","sha":m.PARENT}}
  if path=="/pulls/380":return 200,{"number":380,"state":"open","draft":False,"base":{"sha":m.PARENT,"repo":{"id":m.REPO_ID}},"head":{"sha":m.PRIOR_TARGET,"repo":{"id":m.REPO_ID}}}
  return None
 def test_exact_once(self):
  env,data=self.event();m.verify_event(env,data,"b"*40,[m.PARENT],list(m.FILES),True)
  for key,value in [("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REF","refs/heads/master"),("GITHUB_ACTOR_ID","1"),("GITHUB_REPOSITORY_ID","1")]:
   broken=dict(env);broken[key]=value
   with self.assertRaises(ValueError):m.verify_event(broken,data,"b"*40,[m.PARENT],list(m.FILES),True)
  with self.assertRaises(ValueError):m.verify_event(env,{**data,"before":"0"*40},"b"*40,[m.PARENT],list(m.FILES),True)
  with self.assertRaises(ValueError):m.verify_event(env,data,"b"*40,[m.PARENT],list(m.FILES)+["src/App.tsx"],True)
 def test_one_fanout_no_duplicate(self):
  target={x[0]:x[1] for x in m.TARGETS};t=m.TARGETS[0];dispatched=[]
  def request(path,body=None):
   context=self.context(path)
   if context:return context
   if path.startswith("/git/ref/heads/"):
    branch=urllib.parse.unquote(path.removeprefix("/git/ref/heads/"));return 200,{"ref":"refs/heads/"+branch,"object":{"type":"commit","sha":target[branch]}}
   if path=="/git/commits/"+t[1]:return 200,self.commit(t)
   if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
   self.assertEqual(path,m.DISPATCH);dispatched.append(body);return 204,None
  m.dispatch_all(request)
  self.assertEqual(dispatched,[{"ref":t[0],"inputs":{"candidate_sha":m.PRIOR_TARGET}}]);self.assertEqual(m.DISPATCH,"/actions/workflows/e2e-performance-pair.yml/dispatches")
  def duplicate(path,body=None):
   if path.startswith(m.LIST+"?") and t[1] in path:return 200,{"total_count":1,"workflow_runs":[{}]}
   return request(path,body)
  with self.assertRaises(ValueError):m.dispatch_all(duplicate)
  self.assertEqual(len(dispatched),len(m.TARGETS))
 def test_moved_or_denied_target(self):
  t=m.TARGETS[0];calls=[]
  def moved(path,body=None):
   calls.append(path);return self.context(path) or (200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":"0"*40}})
  result=m.dispatch_once(t,moved);self.assertFalse(result["requested"]);self.assertEqual(len(calls),6)
  def denied(path,body=None):
   calls.append(path)
   context=self.context(path)
   if context:return context
   if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
   if path=="/git/commits/"+t[1]:return 200,self.commit(t)
   if body is None:return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   return 403,None
  result=m.dispatch_once(t,denied);self.assertFalse(result["requested"]);self.assertEqual(result["httpStatus"],403);self.assertEqual(len(calls),15)
 def test_immediate_duplicate_or_malformed_never_posts(self):
  t=m.TARGETS[0];posted=[]
  for response in ((200,{"total_count":1,"workflow_runs":[{}]}),(200,None)):
   def request(path,body=None):
    if body is not None:posted.append(body);return 204,None
    context=self.context(path)
    if context:return context
    if path.startswith(m.LIST+"?"):return response
    if path=="/git/commits/"+t[1]:return 200,self.commit(t)
    return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   self.assertFalse(m.dispatch_once(t,request)["requested"])
  self.assertFalse(posted)
 def test_wrong_tree_parent_or_other_platform_never_posts(self):
  t=m.TARGETS[0];posted=[]
  for change in ({"tree":{"sha":"0"*40}},{"parents":[{"sha":"0"*40}]},{"sha":"0"*40}):
   def request(path,body=None):
    if body is not None:posted.append(body);return 204,None
    context=self.context(path)
    if context:return context
    if path=="/git/commits/"+t[1]:return 200,{**self.commit(t),**change}
    return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   self.assertFalse(m.dispatch_once(t,request)["requested"])
  for other in (("master",t[1],t[2]),(t[0],"0"*40,t[2]),(t[0],t[1],"0"*40)):
   self.assertFalse(m.dispatch_once(other,request)["requested"])
  self.assertFalse(posted)
 def test_stale_master_or_pr_never_posts(self):
  t=m.TARGETS[0];posted=[]
  for route in ("/git/ref/heads/master","/pulls/380","/actions/workflows/e2e-performance-pair.yml","/actions/runs/52575949512"):
   def request(path,body=None):
    if body is not None:posted.append(body);return 204,None
    context=self.context(path)
    if path==route:return 200,{}
    if context:return context
    raise AssertionError("must stop before target")
   self.assertFalse(m.dispatch_once(t,request)["requested"])
  self.assertFalse(posted)
 def test_prior_child_run_blocks_corrected_dispatch(self):
  t=m.TARGETS[0];posted=[]
  def request(path,body=None):
   if body is not None:posted.append(body);return 204,None
   if path.startswith(m.LIST+"?") and "1dcd71125bd7fc2517cffe3a55297f8ef29f6e8f" in path:
    return 200,{"total_count":1,"workflow_runs":[{}]}
   context=self.context(path)
   if context:return context
   raise AssertionError("must stop before target")
  self.assertFalse(m.dispatch_once(t,request)["requested"]);self.assertFalse(posted)
if __name__=="__main__":unittest.main()
