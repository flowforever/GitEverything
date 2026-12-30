import importlib.util,os,unittest
from pathlib import Path
from unittest.mock import patch
p=Path(__file__).with_name("e2e-native-network-namespace.py");s=importlib.util.spec_from_file_location("ns",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def env(self):
  return {"GITHUB_ACTIONS":"true","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_SHA":"a"*40,"GITHUB_RUN_ID":"1","GITHUB_REF":m.CURRENT_BRANCH,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GE_NATIVE_SCENARIO":"app-window-handoff","GE_CURRENT_FORWARD_ROW":"repo-dock","GE_CURRENT_NATIVE_RETURN_MODE":"dock","GE_NATIVE_DIR":"/tmp/ge-native-e2e.test","GE_NATIVE_DRIVER":"/tmp/ge-native-e2e.test/tauri-driver"}
 def test_scope_and_return_mode_fail_before_driver_lookup(self):
  cases={"RUNNER_ARCH":"ARM64","GITHUB_REF":"refs/heads/master","GITHUB_RUN_ATTEMPT":"2","GITHUB_EVENT_NAME":"push","GE_NATIVE_SCENARIO":"core","GE_CURRENT_FORWARD_ROW":"mr-close","GE_CURRENT_NATIVE_RETURN_MODE":"unknown","GITHUB_REPOSITORY_OWNER_ID":"1"}
  for k,v in cases.items():
   with patch.object(m,"owned_path",side_effect=AssertionError("driver lookup must not happen")):
    with self.assertRaises(ValueError):m.hosted_guard({**self.env(),k:v},1000,1000)
 def test_private_driver_path_refuses_even_if_owned(self):
  with patch.object(m,"owned_path",return_value=Path("/tmp/foreign-driver")):
   with self.assertRaises(ValueError):m.hosted_guard(self.env(),1000,1000)
 def test_exact_scenario_child_command(self):
  self.assertEqual(m.approved_command("current-app008"),["/bin/bash","scripts/e2e-native-linux-display.sh"])
  self.assertEqual(m.approved_command("app-window-handoff"),["/bin/bash","scripts/e2e-native-linux-display.sh"])
  for change in [{"GE_NATIVE_SCENARIO":"forge-gui-mr-detach"},{"GE_CURRENT_NATIVE_RETURN_MODE":"close"}]:
   with patch.object(m,"owned_path",side_effect=AssertionError("driver lookup forbidden")):
    with self.assertRaises(ValueError):m.hosted_guard({**self.env(),**change},1000,1000)
if __name__=="__main__":unittest.main()
