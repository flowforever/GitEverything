import importlib.util,json,os,pathlib,unittest
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-pr380-successor-retention.py")
s=importlib.util.spec_from_file_location("guard",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def event(self):
  h="1"*40;c="2"*40;t="3"*40
  repo={"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}}
  e={"number":m.PR,"repository":repo,"pull_request":{"number":m.PR,"base":{"repo":repo,"ref":"master","sha":m.BASE},"head":{"repo":repo,"ref":m.BRANCH,"sha":h}}}
  env=dict(GITHUB_EVENT_NAME="pull_request",GITHUB_REPOSITORY=m.REPO,GITHUB_REPOSITORY_ID=str(m.REPO_ID),GITHUB_HEAD_REF=m.BRANCH,GITHUB_BASE_REF="master",GITHUB_REF="refs/pull/380/merge",GITHUB_RUN_ATTEMPT="1",GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",GITHUB_SHA=c)
  return e,env,{"sha":m.OLD_SOURCE,"tree":m.OLD_TREE,"parents":[m.BASE,m.OLD_HEAD]},{"sha":m.OLD_HEAD,"tree":m.OLD_TREE,"parents":[m.BASE]},{"sha":c,"tree":t,"parents":[m.BASE,h]},{"sha":h,"tree":t,"parents":[m.OLD_HEAD]}
 def test_exact_one_child(self):
  a=self.event();m.exact_checkout(*a)
  for i,key,bad in [(1,"GITHUB_REF","refs/pull/381/merge"),(1,"GITHUB_RUN_ATTEMPT","2"),(1,"GITHUB_EVENT_NAME","workflow_dispatch"),(2,"parents",[m.OLD_HEAD,m.BASE]),(4,"tree","4"*40),(5,"parents",[m.BASE])]:
   row=list(a);row[i]={**row[i],key:bad}
   with self.assertRaises(ValueError):m.exact_checkout(*row)
 def test_exact_delta(self):
  old={"a":("100644","a"*40)};new={"a":("100644","b"*40)}
  m.exact_both_deltas(old,new,old,new,{"a":(old["a"],new["a"])})
  for other in ({}, {**new,"src/App.tsx":("100644","a"*40)},{"a":("100755","b"*40)}):
   with self.assertRaises(ValueError):m.exact_both_deltas(old,other,old,other,{"a":(old["a"],new["a"])})
 def test_normalized_exact(self):
  x=b"a"*64;y=b"b"*64
  self.assertEqual(m.normalized(b"abc"+x,[(x,b"M")]),m.sha(b"abcM"))
  for raw in (b"abc",x+x,y):
   with self.assertRaises(ValueError):m.normalized(raw,[(x,b"M")])
 def failed(self):
  names=["Build once exact current Native product fix and seal app plus existing driver","Upload exact Native app and driver BEFORE any consumer","Bind actual early upload outputs to same-host sealed manifest","Actual Tauri GUI plus native folder picker from exact same retained producer","Actual Tauri GUI + native folder picker and isolated Git index","Actual current MR affirmative close then reopen from same sealed Native producer","Upload separate current MR-close native evidence"]
  j={"id":162661805870,"name":"native-linux","run_id":m.RUN,"run_attempt":1,"status":"completed","conclusion":"failure","started_at":"2026-12-29T16:00:00Z","completed_at":"2026-12-29T17:00:00Z","steps":[{"name":n,"conclusion":"failure" if i==0 else "skipped","status":"completed"} for i,n in enumerate(names)]}
  return j
 def test_only_old_failed_seal_no_artifact(self):
  j=self.failed();raw=b"Built application at:\nValueError: unexpected ignored product path\nNo files were found"
  with patch.object(m,"checkout_log"):
   self.assertTrue(m.verify_failed_linux([j],[],lambda _:raw)["oneNecessaryReplacementBuild"])
   for arts in ([{"name":"e2e-native-linux-525"}],[{"name":"e2e-current-linux-native-product-retained-525"}]):
    with self.assertRaises(ValueError):m.verify_failed_linux([j],arts,lambda _:raw)
   j["steps"][1]["conclusion"]="success"
   with self.assertRaises(ValueError):m.verify_failed_linux([j],[],lambda _:raw)
   j=self.failed()
   with self.assertRaises(ValueError):m.verify_failed_linux([j],[],lambda _:b"other failure")
 def test_exact_old_terminal_roster_including_skipped_readiness(self):
  jobs=[{"id":i,"name":n,"conclusion":s,"run_id":m.RUN,"run_attempt":1,"status":"completed","steps":None if s=="skipped" else [{}]} for i,(n,s) in m.OLD_JOBS.items()]
  m.verify_old_roster(jobs)
  with self.assertRaises(ValueError):m.verify_old_roster(jobs[:-1])
  for k,v in (("conclusion","success"),("steps",[{}]),("name","other"),("status","in_progress"),("run_attempt",2)):
   rejected=[*jobs[:-1],{**jobs[-1],k:v}]
   with self.assertRaises(ValueError):m.verify_old_roster(rejected)
 def test_no_missing_or_implicit_retry(self):
  w=(m.ROOT/m.WORKFLOW).read_text()
  self.assertIn("needs.successor_retention.outputs.native_linux_retry == 'true'",w)
  self.assertIn("Require all eight exact PR380 outputs",w)
  self.assertIn("test \"$v\" = true",w)
  self.assertIn("steps.current_native_product_ordinary.outcome == 'success'",w)
  self.assertEqual(len(m.PATHS),13)
if __name__=="__main__":unittest.main()
