import importlib.util, pathlib, unittest, urllib.parse
p=pathlib.Path(__file__).with_name("e2e-one-pass-dispatch.py")
s=importlib.util.spec_from_file_location("cohort",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Checks(unittest.TestCase):
 def event(self):
  env=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",GITHUB_REPOSITORY=m.REPO,GITHUB_REPOSITORY_ID=str(m.REPO_ID),GITHUB_EVENT_NAME="push",GITHUB_REF=m.REF,GITHUB_REF_TYPE="branch",GITHUB_RUN_ATTEMPT="1",GITHUB_WORKFLOW_REF=m.REPO+"/"+m.WORKFLOW+"@"+m.REF,GITHUB_WORKFLOW_SHA="b"*40,GITHUB_SHA="b"*40,GITHUB_ACTOR_ID=str(m.OWNER_ID))
  data={"repository":{"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}},"sender":{"id":m.OWNER_ID},"ref":m.REF,"before":m.PARENT,"after":"b"*40,"forced":False}
  return env,data
 def commit(self,t):return {"sha":t[1],"tree":{"sha":t[2]},"parents":[{"sha":m.PRIOR_TARGET}]}
 def test_exact_once(self):
  env,data=self.event();m.verify_event(env,data,"b"*40,[m.PARENT],list(m.FILES),True)
  for key,value in [("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REF","refs/heads/master"),("GITHUB_ACTOR_ID","1"),("GITHUB_REPOSITORY_ID","1")]:
   broken=dict(env);broken[key]=value
   with self.assertRaises(ValueError):m.verify_event(broken,data,"b"*40,[m.PARENT],list(m.FILES),True)
  with self.assertRaises(ValueError):m.verify_event(env,{**data,"before":"0"*40},"b"*40,[m.PARENT],list(m.FILES),True)
  with self.assertRaises(ValueError):m.verify_event(env,data,"b"*40,[m.PARENT],list(m.FILES)+["src/App.tsx"],True)
 def prior(self,path):
  if path=="/git/ref/heads/master":return 200,{"ref":"refs/heads/master","object":{"type":"commit","sha":m.PARENT}}
  base="/actions/runs/"+str(m.PRIOR_RUN)
  if path==base:return 200,{"id":m.PRIOR_RUN,"head_sha":m.PRIOR_TARGET,"head_branch":m.PRIOR_BRANCH,"repository":{"id":m.REPO_ID},"head_repository":{"id":m.REPO_ID},"event":"workflow_dispatch","run_attempt":1,"status":"completed","conclusion":"failure"}
  if path==base+"/attempts/1/jobs?per_page=10":return 200,{"total_count":len(m.PRIOR_JOBS),"jobs":[{"id":i,"name":n,"conclusion":c,"status":"completed","run_id":m.PRIOR_RUN} for i,(n,c) in m.PRIOR_JOBS.items()]}
  if path==base+"/artifacts?per_page=10":return 200,{"total_count":len(m.PRIOR_ARTIFACTS),"artifacts":[{"id":i,"name":n,"size_in_bytes":z,"digest":d,"expired":False,"workflow_run":{"id":m.PRIOR_RUN,"repository_id":m.REPO_ID,"head_repository_id":m.REPO_ID,"head_branch":m.PRIOR_BRANCH,"head_sha":m.PRIOR_TARGET}} for i,(n,z,d) in m.PRIOR_ARTIFACTS.items()]}
  return None
 def test_prior_failure_and_raw_identity(self):
  m.prior_failure(lambda p:self.prior(p))
  for suffix,change in [("/git/ref/heads/master",lambda o:o["object"].update(sha="0"*40)),("",lambda o:o.update(conclusion="success")),("/attempts/1/jobs?per_page=10",lambda o:o["jobs"][1].update(conclusion="success")),("/artifacts?per_page=10",lambda o:o["artifacts"][0].update(digest="sha256:"+"0"*64)),("/artifacts?per_page=10",lambda o:o["artifacts"][0].update(expired=True))]:
   def request(path):
    status,obj=self.prior(path)
    if path==(suffix if suffix.startswith("/git/") else "/actions/runs/"+str(m.PRIOR_RUN)+suffix):change(obj)
    return status,obj
   with self.assertRaises(ValueError):m.prior_failure(request)
 def test_one_fanout_no_duplicate(self):
  target={x[0]:x[1] for x in m.TARGETS};t=m.TARGETS[0];dispatched=[]
  def request(path,body=None):
   if self.prior(path) is not None:return self.prior(path)
   if path.startswith("/git/ref/heads/"):
    branch=urllib.parse.unquote(path.removeprefix("/git/ref/heads/"));return 200,{"ref":"refs/heads/"+branch,"object":{"type":"commit","sha":target[branch]}}
   if path=="/git/commits/"+t[1]:return 200,self.commit(t)
   if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
   self.assertEqual(path,m.DISPATCH);dispatched.append(body);return 204,None
  m.dispatch_all(request)
  self.assertEqual(dispatched,[{"ref":t[0],"inputs":{"profile":"daily"}}]);self.assertEqual(m.DISPATCH,"/actions/workflows/e2e-regression.yml/dispatches")
  def duplicate(path,body=None):
   if path.startswith(m.LIST+"?"):return 200,{"total_count":1,"workflow_runs":[{}]}
   return request(path,body)
  with self.assertRaises(ValueError):m.dispatch_all(duplicate)
  self.assertEqual(len(dispatched),len(m.TARGETS))
 def test_moved_or_denied_target(self):
  t=m.TARGETS[0];calls=[]
  def moved(path,body=None):calls.append(path);return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":"0"*40}}
  result=m.dispatch_once(t,moved);self.assertFalse(result["requested"]);self.assertEqual(len(calls),1)
  def denied(path,body=None):
   calls.append(path)
   if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
   if path=="/git/commits/"+t[1]:return 200,self.commit(t)
   if body is None:return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   return 403,None
  result=m.dispatch_once(t,denied);self.assertFalse(result["requested"]);self.assertEqual(result["httpStatus"],403);self.assertEqual(len(calls),5)
 def test_immediate_duplicate_or_malformed_never_posts(self):
  t=m.TARGETS[0];posted=[]
  for response in ((200,{"total_count":1,"workflow_runs":[{}]}),(200,None)):
   def request(path,body=None):
    if body is not None:posted.append(body);return 204,None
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
    if path=="/git/commits/"+t[1]:return 200,{**self.commit(t),**change}
    return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   self.assertFalse(m.dispatch_once(t,request)["requested"])
  for other in (("master",t[1],t[2]),(t[0],"0"*40,t[2]),(t[0],t[1],"0"*40)):
   self.assertFalse(m.dispatch_once(other,request)["requested"])
  self.assertFalse(posted)
if __name__=="__main__":unittest.main()
