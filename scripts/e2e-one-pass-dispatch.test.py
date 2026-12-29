import importlib.util, pathlib, unittest, urllib.parse
p=pathlib.Path(__file__).with_name("e2e-one-pass-dispatch.py")
s=importlib.util.spec_from_file_location("cohort",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Checks(unittest.TestCase):
 def event(self):
  env=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",GITHUB_REPOSITORY=m.REPO,GITHUB_REPOSITORY_ID=str(m.REPO_ID),GITHUB_EVENT_NAME="push",GITHUB_REF=m.REF,GITHUB_REF_TYPE="branch",GITHUB_RUN_ATTEMPT="1",GITHUB_WORKFLOW_REF=m.REPO+"/"+m.WORKFLOW+"@"+m.REF,GITHUB_WORKFLOW_SHA="b"*40,GITHUB_SHA="b"*40,GITHUB_ACTOR_ID=str(m.OWNER_ID))
  data={"repository":{"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}},"sender":{"id":m.OWNER_ID},"ref":m.REF,"before":m.PARENT,"after":"b"*40,"forced":False}
  return env,data
 def prior(self,path):
  if path==f"/actions/runs/{m.PRIOR_COORD_RUN}":return 200,{"id":m.PRIOR_COORD_RUN,"head_sha":m.PRIOR_COORD_HEAD,"head_branch":m.PRIOR_COORD_REF,"event":"push","run_attempt":1,"status":"completed","conclusion":"cancelled","path":m.WORKFLOW,"repository":{"id":m.REPO_ID},"head_repository":{"id":m.REPO_ID}}
  if path==f"/actions/jobs/{m.PRIOR_DISPATCH_JOB}":return 200,{"id":m.PRIOR_DISPATCH_JOB,"run_id":m.PRIOR_COORD_RUN,"head_sha":m.PRIOR_COORD_HEAD,"name":"dispatch","status":"completed","conclusion":"cancelled","started_at":"2026-12-29T07:37:45Z","steps":[{"name":"Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1","status":"completed","conclusion":"cancelled","completed_at":"2026-12-29T07:42:46Z"},{"name":"Dispatch only independently reviewed failed-Linux-only V5 candidate","status":"completed","conclusion":"skipped"}]}
  if path==f"/check-runs/{m.PRIOR_DISPATCH_JOB}/annotations":return 200,[{"annotation_level":"failure","message":"The job has exceeded the maximum execution time of 5m0s"},{"annotation_level":"failure","message":"The operation was canceled."}]
  return None
 def commit(self,t):return {"sha":t[1],"tree":{"sha":t[2]},"parents":[{"sha":m.PRIOR_TARGET}]}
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
   if self.prior(path) is not None:return self.prior(path)
   if path.startswith("/git/ref/heads/"):
    branch=urllib.parse.unquote(path.removeprefix("/git/ref/heads/"));return 200,{"ref":"refs/heads/"+branch,"object":{"type":"commit","sha":target[branch]}}
   if path=="/git/commits/"+t[1]:return 200,self.commit(t)
   if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
   self.assertEqual(path,m.DISPATCH);dispatched.append(body);return 204,None
  m.dispatch_all(request)
  self.assertEqual(dispatched,[{"ref":t[0],"inputs":{"expected_source":t[1],"expected_tree":t[2],"candidate_only":True}}]);self.assertEqual(m.DISPATCH,"/actions/workflows/push-preview.yml/dispatches")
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
 def test_prior_checkout_timeout_skipped_post_only(self):
  self.assertTrue(m.prior_checkout_timeout(self.prior)["dispatchStepSkipped"])
  for bad in ("posted","short","active","other-attempt","other-annotation"):
   def request(path):
    code,row=self.prior(path)
    if path.endswith(str(m.PRIOR_COORD_RUN)):
     if bad=="other-attempt":row["run_attempt"]=2
    elif "/check-runs/" in path:
     if bad=="other-annotation":row[0]["message"]="The operation was canceled by user."
    else:
     if bad=="posted":row["steps"][1]["conclusion"]="success"
     if bad=="short":row["steps"][0]["completed_at"]="2026-12-29T07:38:00Z"
     if bad=="active":row["status"]="in_progress"
    return code,row
   with self.assertRaises(ValueError):m.prior_checkout_timeout(request)
if __name__=="__main__":unittest.main()
