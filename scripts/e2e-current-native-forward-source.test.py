import importlib.util,unittest
from pathlib import Path
P=Path(__file__).with_name("e2e-current-native-forward-source.py")
S=importlib.util.spec_from_file_location("scope",P);M=importlib.util.module_from_spec(S);S.loader.exec_module(M)
class ScopeTests(unittest.TestCase):
 def env(self):
  return {"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","GITHUB_REPOSITORY":M.REPO,"GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_REF":M.REF,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_JOB":"scope","GE_CURRENT_FORWARD_PROFILE":"refactor-baseline"}
 def event(self):return {"repository":{"id":1460836179,"owner":{"id":1191872},"full_name":M.REPO},"ref":M.REF,"inputs":{"profile":"refactor-baseline"}}
 def test_exact_scope_matrix(self):
  e=self.env();self.assertIsNone(M.validate_event(e,self.event()))
  with self.assertRaises(ValueError):M.validate_event({**e,"GITHUB_JOB":"native","GE_CURRENT_FORWARD_ROW":"repo-dock","GE_NATIVE_SCENARIO":"app-window-handoff","GE_CURRENT_NATIVE_RETURN_MODE":"dock"},self.event())
  self.assertEqual(M.validate_event({**e,"GITHUB_JOB":"native","GE_CURRENT_FORWARD_ROW":"app008","GE_NATIVE_SCENARIO":"current-app008"},self.event()),"app008")
 def test_wrong_event_and_scope(self):
  e=self.env()
  for k,v in (("GITHUB_REF","refs/heads/master"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_EVENT_NAME","push"),("GITHUB_JOB","native"),("GE_CURRENT_FORWARD_PROFILE","daily"),("GITHUB_REPOSITORY_OWNER_ID","1")):
   with self.assertRaises(ValueError):M.validate_event({**e,k:v},self.event())
  with self.assertRaises(ValueError):M.validate_event(e,{**self.event(),"ref":"refs/heads/master"})
 def test_wrong_row_pair(self):
  e=self.env()
  for x in ({"GE_CURRENT_FORWARD_ROW":"app008","GE_NATIVE_SCENARIO":"current-app008"},{"GITHUB_JOB":"native","GE_CURRENT_FORWARD_ROW":"mr-close","GE_NATIVE_SCENARIO":"app-window-handoff","GE_CURRENT_NATIVE_RETURN_MODE":"dock"},{"GITHUB_JOB":"native","GE_CURRENT_FORWARD_ROW":"repo-dock","GE_NATIVE_SCENARIO":"app-window-handoff","GE_CURRENT_NATIVE_RETURN_MODE":"close"},{"GITHUB_JOB":"native","GE_CURRENT_FORWARD_ROW":"app008","GE_NATIVE_SCENARIO":"current-app008","GE_CURRENT_NATIVE_RETURN_MODE":""},{"GE_NATIVE_SCENARIO":"current-app008"}):
   with self.assertRaises(ValueError):M.validate_event({**e,**x},self.event())
 def test_delta_exact_and_wrong(self):
  wanted={"a","b","c"};M.verify_delta(wanted,wanted)
  for x in ({"a","b"},{"a","b","c","src/product.ts"}):
   with self.assertRaises(ValueError):M.verify_delta(x,wanted)
if __name__=="__main__":unittest.main()
