import copy,importlib.util,os,pathlib,unittest
P=pathlib.Path(__file__).with_name("e2e-native-windows-app-restart-scope.py");S=importlib.util.spec_from_file_location("scope",P);m=importlib.util.module_from_spec(S);S.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_route(self):
  h="a"*40;e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":str(m.RID),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":m.REF,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":m.REPO+"/"+m.WORKFLOW+"@"+m.REF,"GITHUB_SHA":h,"GITHUB_WORKFLOW_SHA":h}
  j={"ref":m.BRANCH,"repository":{"id":m.RID,"full_name":m.REPO,"owner":{"id":m.OWNER}},"inputs":{"profile":"daily"}}
  m.verify_event(e,j,h,m.PARENT,m.PARENT_TREE,"Linux")
  w=e|{"GE_FROZEN_DESKTOP_SCENARIO":m.SCENARIO,"GE_WIN_NATIVE_BUILD_ONCE":"true"}
  m.verify_event(w,j|{"ref":m.REF},h,m.PARENT,m.PARENT_TREE,"Windows")
  for bad in [e|{"GITHUB_REF":"refs/heads/master"},e|{"GITHUB_RUN_ATTEMPT":"2"},e|{"GITHUB_EVENT_NAME":"pull_request"},e|{"RUNNER_ENVIRONMENT":"self-hosted"},e|{"GITHUB_WORKFLOW_SHA":"b"*40}]:
   with self.assertRaises(ValueError):m.verify_event(bad,j,h,m.PARENT,m.PARENT_TREE,"Linux")
  with self.assertRaises(ValueError):m.verify_event(w,j,h,m.PARENT,m.PARENT_TREE,"macOS")
  with self.assertRaises(ValueError):m.verify_event(w|{"GE_WIN_NATIVE_BUILD_ONCE":"false"},j,h,m.PARENT,m.PARENT_TREE,"Windows")
  with self.assertRaises(ValueError):m.verify_event(w,j|{"repository":{"id":m.RID,"full_name":m.REPO,"owner":{"id":123}}},h,m.PARENT,m.PARENT_TREE,"Windows")
 def test_prior_failed_artifact_negative(self):
  with self.assertRaises(ValueError):m.verify_prior_failure({}, {}, {}, b"forged")
 def test_actual_raw_prior_with_exact_fixture_metadata(self):
  f=os.environ.get("GE_APP001_PRIOR_RAW")
  if not f:self.skipTest("actual prior raw archive only supplied to local review")
  raw=pathlib.Path(f).read_bytes()
  run={"id":m.PRIOR_RUN,"head_sha":m.OLD_PARENT,"head_branch":m.BRANCH,"event":"workflow_dispatch","path":m.WORKFLOW,"run_attempt":1,"repository":{"id":m.RID},"head_repository":{"id":m.RID},"status":"completed","conclusion":"failure"}
  common={"run_id":m.PRIOR_RUN,"run_attempt":1,"head_sha":m.OLD_PARENT,"status":"completed"}
  names={5:("Exact Windows checkout and fresh raw output","success"),6:("Exact synthetic helper census guard (no native execution)","success"),7:("Authenticate original immutable historical Windows WebView2 artifact","failure"),8:("Actual fresh profile, Welcome/Create, singleton, normal exit/restart/reopen","skipped"),9:("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")}
  jobs={"total_count":2,"jobs":[common|{"id":162390753301,"name":"scope","conclusion":"success"},common|{"id":162390955244,"name":"NON-ADMISSION native WebDriver functional E2E (windows / desktop-app-restart-windows)","conclusion":"failure","steps":[{"number":n,"name":v[0],"status":"completed","conclusion":v[1]} for n,v in names.items()]}]}
  a={"id":m.PRIOR_ARTIFACT,"name":m.PRIOR_NAME,"size_in_bytes":441,"digest":"sha256:"+m.PRIOR_SHA,"expired":False,"workflow_run":{"id":m.PRIOR_RUN,"head_sha":m.OLD_PARENT,"head_branch":m.BRANCH,"repository_id":m.RID,"head_repository_id":m.RID}}
  aa={"total_count":1,"artifacts":[a]}
  m.verify_prior_failure(run,jobs,aa,raw)
  bad=copy.deepcopy(jobs);bad["jobs"][1]["steps"][3]["conclusion"]="success"
  with self.assertRaises(ValueError):m.verify_prior_failure(run,bad,aa,raw)
  with self.assertRaises(ValueError):m.verify_prior_failure(run,jobs,aa|{"total_count":2},raw)
  with self.assertRaises(ValueError):m.verify_prior_failure(run,jobs,aa,raw+b"x")
 def test_actual_recovery_raw_with_fixture_metadata(self):
  f=os.environ.get("GE_APP001_RECOVERY_RAW")
  if not f:self.skipTest("actual recovery raw archive only supplied to local review")
  raw=pathlib.Path(f).read_bytes()
  run={"id":m.RECOVERY_RUN,"head_sha":m.RECOVERY_PARENT,"head_branch":m.BRANCH,"event":"workflow_dispatch","path":m.WORKFLOW,"run_attempt":1,"repository":{"id":m.RID},"head_repository":{"id":m.RID},"status":"completed","conclusion":"failure"}
  common={"run_id":m.RECOVERY_RUN,"run_attempt":1,"head_sha":m.RECOVERY_PARENT,"status":"completed"}
  names={3:("Run pnpm/action-setup@v6.1.1","success"),6:("Exact Windows checkout and fresh raw output","success"),7:("Exact synthetic helper census guard (no native execution)","success"),8:("Authenticate original immutable historical Windows WebView2 artifact","success"),9:("Actual fresh profile, Welcome/Create, singleton, normal exit/restart/reopen","failure"),10:("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")}
  jobs={"total_count":2,"jobs":[common|{"id":162396945865,"name":"scope","conclusion":"success"},common|{"id":162397129889,"name":"NON-ADMISSION native WebDriver functional E2E (windows / desktop-app-restart-windows)","conclusion":"failure","steps":[{"number":n,"name":v[0],"status":"completed","conclusion":v[1]} for n,v in names.items()]}]}
  a={"id":m.RECOVERY_ARTIFACT,"name":m.RECOVERY_NAME,"size_in_bytes":441,"digest":"sha256:"+m.RECOVERY_SHA,"expired":False,"workflow_run":{"id":m.RECOVERY_RUN,"head_sha":m.RECOVERY_PARENT,"head_branch":m.BRANCH,"repository_id":m.RID,"head_repository_id":m.RID}}
  aa={"total_count":1,"artifacts":[a]}
  m.verify_recovery_failure(run,jobs,aa,raw)
  bad=copy.deepcopy(jobs);bad["jobs"][1]["steps"][4]["conclusion"]="success"
  with self.assertRaises(ValueError):m.verify_recovery_failure(run,bad,aa,raw)
  with self.assertRaises(ValueError):m.verify_recovery_failure(run,jobs,aa,raw+b"x")
  with self.assertRaises(ValueError):m.verify_recovery_failure(run,jobs,aa|{"total_count":2},raw)
 def test_prelaunch_error_exact(self):
  raw=os.environ.get("GE_APP001_RECOVERY_LOG")
  if raw:m.verify_recovery_log(pathlib.Path(raw).read_bytes())
  m.verify_recovery_log(b"WriteError: scripts\\e2e-native-windows-app-restart.ps1:7\n$home=Join-Path $root 'home'\nCannot overwrite variable HOME because it is read-only or constant.\n")
  with self.assertRaises(ValueError):m.verify_recovery_log(b"Cannot overwrite variable HOME because it is read-only or constant.")
 def test_latest_parser_failure_exact(self):
  m.verify_latest_log(b"ParserError: x.ps1:3\n& scripts/e2e-native-windows-app-restart-window-proof.test.ps1'\nThe string is missing the terminator: '.\n")
  for bad in (b"ParserError: x.ps1:3",b"The string is missing the terminator: '."):
   with self.assertRaises(ValueError):m.verify_latest_log(bad)
  with self.assertRaises(ValueError):m.verify_latest_failure({}, {}, {}, b"forged")
 def test_exact_preflight_workflow_invocations(self):
  source=(P.parent.parent/m.WORKFLOW).read_text()
  exact="          & scripts/e2e-native-windows-app-restart.ps1 -PreflightOnly\n          & scripts/e2e-native-windows-app-restart-window-proof.test.ps1\n"
  self.assertEqual(source.count(exact),1)
  self.assertNotIn("e2e-native-windows-app-restart-window-proof.test.ps1'",source)
  self.assertEqual(source.count("python -B scripts/e2e-native-windows-app-restart-scope.py fetch"),1)
  self.assertEqual(source.count("          & scripts/e2e-native-windows-app-restart.ps1\n"),1)
 def test_actual_latest_raw_with_fixture_metadata(self):
  f=os.environ.get("GE_APP001_LATEST_RAW")
  if not f:self.skipTest("actual latest raw archive only supplied to local review")
  raw=pathlib.Path(f).read_bytes()
  run={"id":m.LATEST_RUN,"head_sha":m.PARENT,"head_branch":m.BRANCH,"event":"workflow_dispatch","path":m.WORKFLOW,"run_attempt":1,"repository":{"id":m.RID},"head_repository":{"id":m.RID},"status":"completed","conclusion":"failure"}
  common={"run_id":m.LATEST_RUN,"run_attempt":1,"head_sha":m.PARENT,"status":"completed"}
  names={3:("Run pnpm/action-setup@v6.1.1","success"),6:("Exact Windows checkout and fresh raw output","success"),7:("Exact synthetic helper census guard (no native execution)","failure"),8:("Authenticate original immutable historical Windows WebView2 artifact","skipped"),9:("Actual fresh profile, Welcome/Create, singleton, normal exit/restart/reopen","skipped"),10:("Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","success")}
  jobs={"total_count":2,"jobs":[common|{"id":162408874349,"name":"scope","conclusion":"success"},common|{"id":162409085237,"name":"NON-ADMISSION native WebDriver functional E2E (windows / desktop-app-restart-windows)","conclusion":"failure","steps":[{"number":n,"name":v[0],"status":"completed","conclusion":v[1]} for n,v in names.items()]}]}
  a={"id":m.LATEST_ARTIFACT,"name":m.LATEST_NAME,"size_in_bytes":443,"digest":"sha256:"+m.LATEST_SHA,"expired":False,"workflow_run":{"id":m.LATEST_RUN,"head_sha":m.PARENT,"head_branch":m.BRANCH,"repository_id":m.RID,"head_repository_id":m.RID}}
  aa={"total_count":1,"artifacts":[a]}
  m.verify_latest_failure(run,jobs,aa,raw)
  for key in (3,4):
   bad=copy.deepcopy(jobs);bad["jobs"][1]["steps"][key]["conclusion"]="success"
   with self.assertRaises(ValueError):m.verify_latest_failure(run,bad,aa,raw)
  with self.assertRaises(ValueError):m.verify_latest_failure(run,jobs,aa,raw+b"x")
  with self.assertRaises(ValueError):m.verify_latest_failure(run,jobs,aa|{"total_count":2},raw)
 def test_two_checks(self):
  h="b"*64;line=h.encode()+b"  "+m.SELF.encode()
  self.assertEqual(m.normalized(m.WORKFLOW,line+b"\n"+line,h).count(m.MARKER),2)
  for v in (line,line*3,b"none"):
   with self.assertRaises(ValueError):m.normalized(m.WORKFLOW,v,h)
if __name__=="__main__":unittest.main()
