import importlib.util, pathlib, unittest, urllib.parse
p=pathlib.Path(__file__).with_name("e2e-one-pass-dispatch.py")
s=importlib.util.spec_from_file_location("cohort",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Checks(unittest.TestCase):
 def event(self):
  env=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",GITHUB_REPOSITORY=m.REPO,GITHUB_REPOSITORY_ID=str(m.REPO_ID),GITHUB_EVENT_NAME="push",GITHUB_REF=m.REF,GITHUB_REF_TYPE="branch",GITHUB_RUN_ATTEMPT="1",GITHUB_WORKFLOW_REF=m.REPO+"/"+m.WORKFLOW+"@"+m.REF,GITHUB_WORKFLOW_SHA="b"*40,GITHUB_SHA="b"*40,GITHUB_ACTOR_ID=str(m.OWNER_ID))
  data={"repository":{"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}},"sender":{"id":m.OWNER_ID},"ref":m.REF,"before":m.PARENT,"after":"b"*40,"forced":False}
  return env,data
 def commit(self,t):return {"sha":t[1],"tree":{"sha":t[2]},"parents":[{"sha":m.PRIOR_TARGET}]}
 def prior(self,path):
  if path=="/actions/runs/"+str(m.OLD_RUN):
   return 200,{"id":m.OLD_RUN,"head_sha":m.OLD_HEAD,"head_branch":m.OLD_BRANCH,"repository":{"id":m.REPO_ID},"head_repository":{"id":m.REPO_ID},"event":"push","run_attempt":1,"status":"completed","conclusion":"cancelled"}
  if path=="/actions/runs/"+str(m.OLD_RUN)+"/jobs?filter=latest&per_page=10":
   common={"run_id":m.OLD_RUN,"head_sha":m.OLD_HEAD,"status":"completed"}
   return 200,{"total_count":2,"jobs":[{**common,"id":162574040867,"name":"scope","conclusion":"cancelled","steps":[{"name":"Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1","status":"completed","conclusion":"cancelled"},{"name":"Run python3 -B scripts/e2e-one-pass-dispatch.test.py","status":"completed","conclusion":"skipped"},{"name":"Run python3 -B scripts/e2e-one-pass-dispatch.py scope","status":"completed","conclusion":"skipped"}]},{**common,"id":162577270086,"name":"dispatch","conclusion":"skipped","steps":[]}]}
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
   if self.prior(path):return self.prior(path)
   if path.startswith("/git/ref/heads/"):
    branch=urllib.parse.unquote(path.removeprefix("/git/ref/heads/"));return 200,{"ref":"refs/heads/"+branch,"object":{"type":"commit","sha":target[branch]}}
   if path=="/git/commits/"+t[1]:return 200,self.commit(t)
   if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
   self.assertEqual(path,m.DISPATCH);dispatched.append(body);return 204,None
  m.dispatch_all(request)
  self.assertEqual(dispatched,[{"ref":t[0],"inputs":{"profile":"refactor-baseline"}}]);self.assertEqual(m.DISPATCH,"/actions/workflows/e2e-regression.yml/dispatches")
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
   if self.prior(path):return self.prior(path)
   if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
   if path=="/git/commits/"+t[1]:return 200,self.commit(t)
   if body is None:return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   return 403,None
  result=m.dispatch_once(t,denied);self.assertFalse(result["requested"]);self.assertEqual(result["httpStatus"],403);self.assertEqual(len(calls),7)
 def test_immediate_duplicate_or_malformed_never_posts(self):
  t=m.TARGETS[0];posted=[]
  for response in ((200,{"total_count":1,"workflow_runs":[{}]}),(200,None)):
   def request(path,body=None):
    if body is not None:posted.append(body);return 204,None
    if self.prior(path):return self.prior(path)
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
 def test_prior_running_checkout_completed_or_dispatch_present_never_posts(self):
  t=m.TARGETS[0];posted=[]
  for change in ("active","attempt","checkout","dispatch"):
   def request(path,body=None):
    if body is not None:posted.append(body);return 204,None
    if path=="/git/commits/"+t[1]:return 200,self.commit(t)
    if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
    result=self.prior(path)
    if result:
     code,obj=result
     if path.endswith(str(m.OLD_RUN)):
      if change=="active":obj["status"]="in_progress"
      if change=="attempt":obj["run_attempt"]=2
     else:
      if change=="checkout":obj["jobs"][0]["steps"][0]["conclusion"]="success"
      if change=="dispatch":obj["jobs"][1]["conclusion"]="success"
     return code,obj
    return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   self.assertFalse(m.dispatch_once(t,request)["requested"])
  self.assertFalse(posted)
if __name__=="__main__":unittest.main()
