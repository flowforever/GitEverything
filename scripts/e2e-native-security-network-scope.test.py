import copy,importlib.util,os,pathlib,unittest
HERE=pathlib.Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location("scope",HERE/"e2e-native-security-network-scope.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Test(unittest.TestCase):
 def test_exact_history_partial(self):
  with self.assertRaises(ValueError):m.prior_raw(b"foreign archive")
  raw=os.environ.get("GE_SEC002_PRIOR_RAW")
  if raw:
   q=m.prior_raw(pathlib.Path(raw).read_bytes());self.assertTrue(q["sampledCounterEvidenceOnly"]);self.assertTrue(q["continuousCumulativeCounterUnverified"])
 def test_prior_pre_native_failure_and_no_raw_only(self):
  r={"id":m.FAILED_RUN,"head_sha":m.FAILED_PARENT,"head_branch":m.BRANCH,"repository":{"id":m.RID},"head_repository":{"id":m.RID},"run_attempt":1,"event":"workflow_dispatch","status":"completed","conclusion":"failure"}
  j={"id":m.FAILED_JOB,"run_id":m.FAILED_RUN,"head_sha":m.FAILED_PARENT,"status":"completed","conclusion":"failure","steps":[{"name":"Authenticate immutable prior raw binary and current frozen test source, no build","status":"completed","conclusion":"failure"},{"name":"Actual isolated SEC002 cumulative network subcheck only","status":"completed","conclusion":"skipped"}]}
  a={"total_count":0,"artifacts":[]}
  self.assertTrue(m.prior_blocked(r,j,a)["failedBeforeAppNative"])
  for bad in ["success","failure"]:
   other=copy.deepcopy(j);other["steps"][1]["conclusion"]=bad
   with self.assertRaises(ValueError):m.prior_blocked(r,other,a)
  with self.assertRaises(ValueError):m.prior_blocked(r,j,{"total_count":1,"artifacts":[{}]})
  with self.assertRaises(ValueError):m.prior_blocked({**r,"head_sha":"foreign"},j,a)
 def test_actual_seed_failure_stops_before_hostile_inputs(self):
  with self.assertRaises(ValueError):m.seed_failed_raw(b"foreign archive")
  raw=os.environ.get("GE_SEC002_SEED_FAILED_RAW")
  if raw:
   q=m.seed_failed_raw(pathlib.Path(raw).read_bytes())
   self.assertEqual(q["independentProbeAccepted"],1);self.assertFalse(q["positiveMR5Opened"]);self.assertEqual(q["hostileInputsExecuted"],0);self.assertFalse(q["networkAdmission"])
 def test_one_existing_binary_consumer_no_old_scenarios(self):
  w=(HERE.parent/m.WF).read_text();self.assertEqual(w.count("workflow_dispatch:"),1);self.assertEqual(w.count("scenario: forge-gui-security-clipboard"),1)
  self.assertIn("GE_NATIVE_SECURITY_PHASE: network",w);self.assertIn("e2e-native-frozen-reuse.py fetch",w);self.assertNotIn("e2e-native-sec002-network-scope",w);self.assertIn("e2e-native-security-network-scope",w);self.assertNotIn("cargo build",w);self.assertNotIn("pnpm build",w)
  g=(HERE/"e2e-native-forge-gui.mjs").read_text();a=g.index("    if(phase==='network'){");b=g.index("    const typeText=",a);self.assertIn("runNativeSecurityClipboard(",g[a:b]);self.assertNotIn("runNativeSecurityContent(",g[a:b]);self.assertIn("return;",g[a:b])
  r=(HERE/"e2e-native-forge-security-clipboard.mjs").read_text();self.assertIn("verifyCumulativeNetworkCounts(receipt)",r);self.assertIn('await observer.close();capture("after-close",receipt,"afterClose")',r);self.assertNotIn("initialConnections",r);self.assertNotIn("caseId:'GE-SEC-001'",r)
if __name__=="__main__":unittest.main()
