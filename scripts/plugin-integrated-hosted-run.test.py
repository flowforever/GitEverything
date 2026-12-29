"""Offline exact roster, result and no-package workflow guards."""
import copy,importlib.util,json,unittest
from pathlib import Path
HERE=Path(__file__).resolve().parent
def load(name):
 s=importlib.util.spec_from_file_location(name,HERE/(name+".py"));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
r=load("plugin-integrated-hosted-run");g=load("plugin-integrated-hosted-scope")
class Tests(unittest.TestCase):
 def test_actual_roster_preserves_unique_native_names(self):
  self.assertEqual(r.list_roster("extensions::one: test\nfoo: test\n2 tests, 0 benchmarks\n"),["extensions::one","foo"])
  with self.assertRaises(ValueError):r.list_roster("extensions::one: test\nextensions::one: test\n")
  with self.assertRaises(ValueError):r.list_roster("fake output\n")
  p={"testPrefixes":["extensions::"],"helperOnly":["extensions::helper"],"mustRunCommon":["one"],"mustRunLinux":[]}
  self.assertEqual(r.select(p,["extensions::one","extensions::helper","other::one"],"linux",{"one"}),["extensions::one"])
  for n,static in ((["extensions::helper"],{"one"}),(["extensions::one"],set()),(["extensions::one","extensions::two::one"],{"one"})):
   with self.assertRaises(ValueError):r.select(p,n,"linux",static)
 def test_exact_results_refuse_skips_duplicates_and_wrong_names(self):
  text="running 2 tests\ntest extensions::one ... ok\ntest extensions::two ... ok\ntest result: ok. 2 passed; 0 failed; 0 ignored; 0 measured; 8 filtered out; finished in 0.03s\n"
  self.assertEqual(r.parse_results(text,["extensions::one","extensions::two"])["passed"],2)
  for changed in (text.replace("two ... ok","one ... ok"),text.replace("two ... ok","two ... ignored"),text.replace("2 passed; 0 failed","1 passed; 1 failed"),text.replace("two ... ok","foreign ... ok")):
   with self.assertRaises(ValueError):r.parse_results(changed,["extensions::one","extensions::two"])
 def test_chunks_keep_exact_roster_without_repeat(self):
  names=["extensions::"+str(i) for i in range(100)]
  self.assertEqual([n for group in r.chunks(names,250) for n in group],names)
  with self.assertRaises(ValueError):list(r.chunks(["extensions::not safe"]))
 def test_actual_kernel_requires_two_real_successful_receipts_and_supported_abi(self):
  n="linux_bootstrap::tests::actual_kernel_landlock_and_syscall_sandbox_refuse_fixed_host_capabilities"
  unit=f"test {n} ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 1 filtered out; finished in 0.01s\n"
  abi={"actualLandlockAbi":6}
  self.assertEqual(r.parse_kernel(unit*2,n,abi)["childActualPassed"],1)
  for raw,cap in ((unit,abi),(unit*2,{"actualLandlockAbi":5}),(unit*2,{"actualLandlockAbi":-1}),(unit.replace("1 passed; 0 failed","0 passed; 1 failed")+unit,abi),(unit.replace(n,"foreign")+unit,abi)):
   with self.assertRaises(ValueError):r.parse_kernel(raw,n,cap)
 def test_explicit_exact_extra_native_name_not_prefix(self):
  name="agent_progress::tests::external_harness_snapshot_correlates_only_same_checkout_metadata"
  other="agent_progress::tests::external_harness_git_output_bounded_before_allocation"
  p={"testPrefixes":["extensions::"],"helperOnly":[],"exactExtraTests":[name,other],"mustRunCommon":[name.rsplit("::",1)[1],other.rsplit("::",1)[1]],"mustRunLinux":[]}
  self.assertEqual(r.select(p,[name,name+"_foreign",other,other+"_foreign"],"linux",{name.rsplit("::",1)[1],other.rsplit("::",1)[1]}),[name,other])
 def test_plan_and_workflow_cannot_enable_packages_or_change_scope(self):
  p=json.loads(r.PLAN.read_text());w=(r.ROOT/g.WORKFLOW).read_text()
  g.validate_plan(p);g.validate_workflow(w)
  for key in ("productionAppBuild","releaseOrPreviewPackaging","externalProvider","installedWorkerLaunch","caseAdmission"):
   bad=copy.deepcopy(p);bad[key]=True
   with self.assertRaises(ValueError):g.validate_plan(bad)
  for bad in (w+"\n  schedule:\n",w+"\n  tauri build\n",w.replace("fail-fast: false","fail-fast: true"),w.replace("platform: windows","platform: other"),w.replace('worker "$PLATFORM"',"worker",1)):
   with self.assertRaises(ValueError):g.validate_workflow(bad)
if __name__=="__main__":unittest.main()
