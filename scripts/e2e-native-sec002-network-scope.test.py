import importlib.util,os,pathlib,unittest
HERE=pathlib.Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location("scope",HERE/"e2e-native-sec002-network-scope.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Test(unittest.TestCase):
 def test_exact_history_partial(self):
  with self.assertRaises(ValueError):m.prior_raw(b"foreign archive")
  raw=os.environ.get("GE_SEC002_PRIOR_RAW")
  if raw:
   q=m.prior_raw(pathlib.Path(raw).read_bytes());self.assertTrue(q["sampledCounterEvidenceOnly"]);self.assertTrue(q["continuousCumulativeCounterUnverified"])
 def test_one_existing_binary_consumer_no_old_scenarios(self):
  w=(HERE.parent/m.WF).read_text();self.assertEqual(w.count("workflow_dispatch:"),1);self.assertEqual(w.count("scenario: forge-gui-security-clipboard"),1)
  self.assertIn("GE_NATIVE_SECURITY_PHASE: network",w);self.assertIn("e2e-native-frozen-reuse.py fetch",w);self.assertNotIn("cargo build",w);self.assertNotIn("pnpm build",w)
  g=(HERE/"e2e-native-forge-gui.mjs").read_text();a=g.index("    if(phase==='network'){");b=g.index("    const typeText=",a);self.assertIn("runNativeSecurityClipboard(",g[a:b]);self.assertNotIn("runNativeSecurityContent(",g[a:b]);self.assertIn("return;",g[a:b])
  r=(HERE/"e2e-native-forge-security-clipboard.mjs").read_text();self.assertIn("verifyCumulativeNetworkCounts(receipt)",r);self.assertIn('await observer.close();capture("after-close",receipt,"afterClose")',r);self.assertNotIn("initialConnections",r);self.assertNotIn("caseId:'GE-SEC-001'",r)
if __name__=="__main__":unittest.main()
