import importlib.util, pathlib, unittest, urllib.parse
p=pathlib.Path(__file__).with_name("e2e-one-pass-dispatch.py")
s=importlib.util.spec_from_file_location("cohort",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Checks(unittest.TestCase):
 def event(self):
  env=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",GITHUB_REPOSITORY=m.REPO,GITHUB_REPOSITORY_ID=str(m.REPO_ID),GITHUB_EVENT_NAME="push",GITHUB_REF=m.REF,GITHUB_REF_TYPE="branch",GITHUB_RUN_ATTEMPT="1",GITHUB_WORKFLOW_REF=m.REPO+"/"+m.WORKFLOW+"@"+m.REF,GITHUB_WORKFLOW_SHA="b"*40,GITHUB_SHA="b"*40,GITHUB_ACTOR_ID=str(m.OWNER_ID))
  data={"repository":{"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}},"sender":{"id":m.OWNER_ID},"ref":m.REF,"before":m.PARENT,"after":"b"*40,"forced":False}
  return env,data
 def test_exact_once(self):
  env,data=self.event();m.verify_event(env,data,"b"*40,[m.PARENT],list(m.FILES),True)
  for key,value in [("GITHUB_RUN_ATTEMPT","2"),("GITHUB_REF","refs/heads/master"),("GITHUB_ACTOR_ID","1"),("GITHUB_REPOSITORY_ID","1")]:
   broken=dict(env);broken[key]=value
   with self.assertRaises(ValueError):m.verify_event(broken,data,"b"*40,[m.PARENT],list(m.FILES),True)
  with self.assertRaises(ValueError):m.verify_event(env,{**data,"before":"0"*40},"b"*40,[m.PARENT],list(m.FILES),True)
  with self.assertRaises(ValueError):m.verify_event(env,data,"b"*40,[m.PARENT],list(m.FILES)+["src/App.tsx"],True)
 def test_one_fanout_no_duplicate(self):
  target={x[0]:x[1] for x in m.TARGETS};dispatched=[]
  def request(path,body=None):
   if path.startswith("/git/ref/heads/"):
    branch=urllib.parse.unquote(path.removeprefix("/git/ref/heads/"));return 200,{"ref":"refs/heads/"+branch,"object":{"type":"commit","sha":target[branch]}}
   if path.startswith("/git/commits/"):return 200,{"sha":m.TARGETS[0][1],"tree":{"sha":m.TARGET_TREE},"parents":[{"sha":m.TARGET_PARENT}]}
   if path.startswith(m.LIST+"?"):return 200,{"total_count":0,"workflow_runs":[]}
   self.assertEqual(path,m.DISPATCH);dispatched.append(body);return 204,None
  m.dispatch_all(request)
  self.assertEqual(len(dispatched),len(m.TARGETS));self.assertEqual({r["ref"] for r in dispatched},set(target))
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
   if path.startswith("/git/commits/"):return 200,{"sha":t[1],"tree":{"sha":m.TARGET_TREE},"parents":[{"sha":m.TARGET_PARENT}]}
   if body is None:return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   return 403,None
  result=m.dispatch_once(t,denied);self.assertFalse(result["requested"]);self.assertEqual(result["httpStatus"],403);self.assertEqual(len(calls),5)
 def test_immediate_duplicate_or_malformed_never_posts(self):
  t=m.TARGETS[0];posted=[]
  for response in ((200,{"total_count":1,"workflow_runs":[{}]}),(200,None)):
   def request(path,body=None):
    if body is not None:posted.append(body);return 204,None
    if path.startswith(m.LIST+"?"):return response
    if path.startswith("/git/commits/"):return 200,{"sha":t[1],"tree":{"sha":m.TARGET_TREE},"parents":[{"sha":m.TARGET_PARENT}]}
    return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
   self.assertFalse(m.dispatch_once(t,request)["requested"])
  self.assertFalse(posted)
 def test_wrong_target_tree_or_parent_never_posts(self):
  t=m.TARGETS[0]
  for tree,parents in (("0"*40,[{"sha":m.TARGET_PARENT}]),(m.TARGET_TREE,[{"sha":"0"*40}])):
   calls=[]
   def request(path,body=None):
    calls.append((path,body))
    if path.startswith("/git/ref/"):return 200,{"ref":"refs/heads/"+t[0],"object":{"type":"commit","sha":t[1]}}
    if path.startswith("/git/commits/"):return 200,{"sha":t[1],"tree":{"sha":tree},"parents":parents}
    raise AssertionError("foreign API after wrong pin")
   self.assertFalse(m.dispatch_once(t,request)["requested"])
   self.assertTrue(all(body is None for _,body in calls))
if __name__=="__main__":unittest.main()
