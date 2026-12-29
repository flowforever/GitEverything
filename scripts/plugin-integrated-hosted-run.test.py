"""Offline exact roster, result and no-package workflow guards."""
import copy,importlib.util,json,tempfile,unittest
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
 def test_missing_cargo_cache_is_private_not_missing_toolchain(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=Path(tmp).resolve();host=root/"host";host.mkdir();private=root/"private";private.mkdir()
   cache,kind=r.cargo_cache(private,{"HOME":str(host)})
   self.assertEqual((cache,kind),(private/"cargo-cache","fresh-private-cache"));self.assertFalse((host/".cargo").exists())
   original=host/".cargo";original.mkdir();self.assertEqual(r.cargo_cache(private,{"HOME":str(host)}),(original,"existing-hosted-cache"))
   (original/"credentials.toml").write_text("synthetic blocked credential marker")
   other=root/"other";other.mkdir();self.assertEqual(r.cargo_cache(other,{"HOME":str(host)}),(other/"cargo-cache","fresh-private-cache"))
 def test_exact_rustup_toolchain_layout_version_and_host(self):
  with tempfile.TemporaryDirectory() as tmp:
   home=Path(tmp).resolve();sysroot=home/"toolchains/1.98.0-x86_64-apple-darwin";bin=sysroot/"bin";bin.mkdir(parents=True)
   cargo=bin/"cargo";rustc=bin/"rustc";cargo.touch();rustc.touch()
   version="rustc 1.98.0 (fixture)\nhost: x86_64-apple-darwin\nrelease: 1.98.0\n"
   args=[home,cargo,rustc,sysroot,version,"cargo 1.98.0 (fixture)","x86_64-apple-darwin"]
   self.assertEqual(r.validate_discovery(*args)["host"],"x86_64-apple-darwin")
   for i,x in ((1,rustc),(3,home),(4,version.replace("1.98.0","1.97.0")),(5,"cargo 1.97.0"),(6,"aarch64-apple-darwin")):
    a=args.copy();a[i]=x
    with self.assertRaises(ValueError):r.validate_discovery(*a)
 def test_empty_terse_worker_only_source_proven_platform_main(self):
  for platform in ("windows","macos-intel"):
   self.assertTrue(r.empty_worker_listing("","ge-plugin-host",platform));self.assertTrue(r.empty_worker_listing("0 tests, 0 benchmarks\n","ge-plugin-host",platform))
  for target,platform in (("host","windows"),("ge_plugin_host","macos-intel"),("ge-plugin-host","linux")):
   with self.assertRaises(ValueError):r.empty_worker_listing("",target,platform)
  self.assertFalse(r.empty_worker_listing("fixture: test\n","ge-plugin-host","linux"))
 def test_plan_and_workflow_cannot_enable_packages_or_change_scope(self):
  p=json.loads(r.PLAN.read_text());w=(r.ROOT/g.WORKFLOW).read_text()
  g.validate_plan(p);g.validate_workflow(w)
  for key in ("productionAppBuild","releaseOrPreviewPackaging","externalProvider","installedWorkerLaunch","caseAdmission"):
   bad=copy.deepcopy(p);bad[key]=True
   with self.assertRaises(ValueError):g.validate_plan(bad)
  for bad in (w+"\n  schedule:\n",w+"\n  tauri build\n",w.replace("fail-fast: false","fail-fast: true"),w.replace("platform: windows","platform: other"),w+"\n  worker-synthetic:\n"):
   with self.assertRaises(ValueError):g.validate_workflow(bad)
 def test_fixture_only_exact_receipt_and_denial_before_binding(self):
  current=(r.ROOT/g.RUST_TEST).read_bytes()
  addition=b"            assert!(matches!(receiver.bind_run(run),Err(Error::Denied)));\n            let proof=receiver.issue_receipt().unwrap();assert!(receiver.matches_proof(&proof));\n"
  old=current.replace(addition,b"");g.verify_test_only(old,current)
  for bad in (old,current+b"\n",current.replace(b"!self.issued",b"self.issued",1)):
   with self.assertRaises(ValueError):g.verify_test_only(old,bad)
if __name__=="__main__":unittest.main()
