import importlib.util,os,pathlib,unittest
HERE=pathlib.Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location("save_scope",HERE/"e2e-native-windows-diagnostic-save-scope.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Test(unittest.TestCase):
 def test_prior_failed_archive_exact(self):
  with self.assertRaises(ValueError):m.prior_raw(b"foreign archive")
  raw=os.environ.get("GE_SAVE_PRIOR_RAW")
  if raw:
   p=m.prior_raw(pathlib.Path(raw).read_bytes())
   self.assertTrue(p["rangeRetentionPreviouslyPassed"]);self.assertFalse(p["saveSucceeded"])
 def test_no_product_build_or_repeat(self):
  w=(HERE.parent/m.WF).read_text()
  self.assertEqual(w.count("workflow_dispatch:"),1)
  self.assertEqual(w.count("runs-on: windows-2025"),1)
  self.assertNotIn("cargo ",w);self.assertNotIn("tauri build",w);self.assertNotIn("pnpm build",w);self.assertNotIn("desktop-build-",w)
  self.assertIn('GE_NATIVE_DIAGNOSTIC_SAVE_ONLY: "1"',w)
  s=(HERE/"e2e-native-windows.mjs").read_text();a=s.index("  if(saveOnly){");b=s.index("  }else{",a);branch=s[a:b]
  self.assertIn("exportOnly:true,saveOnly:true",branch);self.assertNotIn("testNativeCommit",branch);self.assertNotIn("Stage ",branch.split("const {testNativeDiagnosticsPrivacy}")[1]);self.assertNotIn("runWindowsPickerClone",branch)
  self.assertNotIn("previousPassedSubchecksReexecuted",branch);self.assertIn("priorPassedScenarioReplay=false",branch);self.assertIn("rangeRetentionRegenerationRequiredForSaveSetup=true",branch);self.assertIn("priorRangeRetentionCreditRepeated=false",branch);self.assertIn('git("write-tree"),baseline.index',branch)
  exp=(HERE/"e2e-native-diagnostics-export.mjs").read_text();self.assertIn("if(!saveOnly)record('GE-NAT-007'",exp);self.assertIn("nativeFilenameQualification:qualification",exp)
if __name__=="__main__":unittest.main()
