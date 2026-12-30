import importlib.util,pathlib,unittest
P=pathlib.Path(__file__).with_name("e2e-windows-webview2-fixed-acquisition-scope.py")
s=importlib.util.spec_from_file_location("scope",P);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_acquisition_scope(self):
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":m.REF,"GITHUB_REF_NAME":m.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":m.REPO+"/"+m.WORKFLOW+"@"+m.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"42","GITHUB_RUN_ATTEMPT":"1","RUNNER_ARCH":"X64","RUNNER_OS":"Linux","GITHUB_JOB":"scope"}
  event={"ref":m.BRANCH,"repository":{"id":1460836179,"full_name":m.REPO,"owner":{"id":1191872}},"inputs":{"profile":"daily"}}
  m.verify_env(e,event);m.verify_env({**e,"GITHUB_JOB":"acquire","RUNNER_OS":"Windows"},event)
  for bad in ({**e,"GITHUB_JOB":"acquire"},{**e,"RUNNER_OS":"Windows"},{**e,"GITHUB_RUN_ATTEMPT":"2"},{**e,"GITHUB_JOB":"aggregate"},{**e,"GITHUB_REF":"refs/heads/master"},{**e,"GITHUB_REPOSITORY_OWNER_ID":"1"}):
   with self.assertRaises(ValueError):m.verify_env(bad,event)
  for bad in ({**event,"ref":"master"},{**event,"inputs":{"profile":"refactor-baseline"}},{**event,"repository":{**event["repository"],"owner":{"id":1}}}):
   with self.assertRaises(ValueError):m.verify_env(e,bad)
 def test_no_product_paths(self):
  self.assertTrue(all(p.startswith("scripts/e2e-windows-webview2-fixed-acquisition") or p==m.WORKFLOW for p in m.PINS))
  self.assertEqual(m.RETAINED,{})
  self.assertEqual((m.BASE,m.TREE),("993793428bf4eb42db9dbfd46f4ecba07d24214d","ea6ba77042c0134525bd9f7bfb4fd294f9dbc41f"))
if __name__=="__main__":unittest.main()
