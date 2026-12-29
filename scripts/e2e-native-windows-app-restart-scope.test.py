import importlib.util,pathlib,unittest
P=pathlib.Path(__file__).with_name("e2e-native-windows-app-restart-scope.py");S=importlib.util.spec_from_file_location("scope",P);m=importlib.util.module_from_spec(S);S.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_route(self):
  h="a"*40;e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":str(m.RID),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":m.REF,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":m.REPO+"/"+m.WORKFLOW+"@"+m.REF,"GITHUB_SHA":h,"GITHUB_WORKFLOW_SHA":h}
  j={"ref":m.BRANCH,"repository":{"id":m.RID,"full_name":m.REPO,"owner":{"id":m.OWNER}},"inputs":{"profile":"daily"}}
  m.verify_event(e,j,h,m.BASE,m.BASE_TREE,"Linux")
  w=e|{"GE_FROZEN_DESKTOP_SCENARIO":m.SCENARIO,"GE_WIN_NATIVE_BUILD_ONCE":"true"}
  m.verify_event(w,j|{"ref":m.REF},h,m.BASE,m.BASE_TREE,"Windows")
  for bad in [e|{"GITHUB_REF":"refs/heads/master"},e|{"GITHUB_RUN_ATTEMPT":"2"},e|{"GITHUB_EVENT_NAME":"pull_request"},e|{"RUNNER_ENVIRONMENT":"self-hosted"},e|{"GITHUB_WORKFLOW_SHA":"b"*40}]:
   with self.assertRaises(ValueError):m.verify_event(bad,j,h,m.BASE,m.BASE_TREE,"Linux")
  with self.assertRaises(ValueError):m.verify_event(w,j,h,m.BASE,m.BASE_TREE,"macOS")
  with self.assertRaises(ValueError):m.verify_event(w|{"GE_WIN_NATIVE_BUILD_ONCE":"false"},j,h,m.BASE,m.BASE_TREE,"Windows")
  with self.assertRaises(ValueError):m.verify_event(w,j|{"repository":{"id":m.RID,"full_name":m.REPO,"owner":{"id":123}}},h,m.BASE,m.BASE_TREE,"Windows")
 def test_two_checks(self):
  h="b"*64;line=h.encode()+b"  "+m.SELF.encode()
  self.assertEqual(m.normalized(m.WORKFLOW,line+b"\n"+line,h).count(m.MARKER),2)
  for v in (line,line*3,b"none"):
   with self.assertRaises(ValueError):m.normalized(m.WORKFLOW,v,h)
if __name__=="__main__":unittest.main()
