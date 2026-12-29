"""Offline exact roster, result and no-package workflow guards."""
import hashlib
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
  self.assertEqual(r.select(p,["extensions::sentinel",name,name+"_foreign",other,other+"_foreign"],"linux",{"sentinel",name.rsplit("::",1)[1],other.rsplit("::",1)[1]}),["extensions::sentinel",name,other])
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
 def test_frontend_actual_required_roster_and_exits(self):
  with tempfile.TemporaryDirectory() as td:
   root=Path(td)
   comp={"success":True,"numTotalTests":6009,"numPassedTests":6009,"numTotalTestSuites":1274,"numPassedTestSuites":1274,"numFailedTests":0,"numPendingTests":0,"numTodoTests":0,"numFailedTestSuites":0,"numPendingTestSuites":0,"testResults":[{"name":"/fixture/src/test/new.test.ts","status":"passed","assertionResults":[{"status":"passed"}]}]}
   (root/"component-tests.json").write_text(json.dumps(comp))
   for name,n in (("sdk-tests.log",102),("packaging-config-tests.log",8)):
    (root/name).write_text(f"# tests {n}\n# pass {n}\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n")
   (root/"packaging-policy-tests.log").write_text("Ran 3 tests in 0.01s\nOK\nRan 6 tests in 0.01s\nOK\nRan 5 tests in 0.01s\nOK\n")
   exits={k:0 for k in ("sdkExit","componentExit","appTypeExit","testTypeExit","sdkTypeExit","packagingConfigExit","packagingPolicyExit")}
   (root/"actual-exits.json").write_text(json.dumps(exits))
   plan={"changedFrontendTests":["src/test/new.test.ts"],"packagingExpected":{"nodeConfig":8,"pythonPolicy":[3,6,5]}};self.assertEqual(r.frontend_receipt(plan,root)["packagingPolicyPassed"],14)
   with self.assertRaises(ValueError):r.frontend_receipt({**plan,"changedFrontendTests":["src/test/missing.test.ts"]},root)
   (root/"actual-exits.json").write_text(json.dumps({**exits,"packagingPolicyExit":1}))
   with self.assertRaises(ValueError):r.frontend_receipt(plan,root)
 def test_prior_frontend_direct_receipt_no_reexecution_and_negatives(self):
  prior={"run":52455675271,"attempt":1,"job":162272364079,"source":"9d63cd12cd2d8d8f8b35efa56decf4ea68297fb5","artifact":42,"size":123,"sha256":"a"*64}
  repo={"id":1460836179}
  run={"id":prior["run"],"head_sha":prior["source"],"repository":repo,"head_repository":repo,"event":"workflow_dispatch","head_branch":"test/plugin-integrated-full-software-source","path":".github/workflows/e2e-regression.yml","run_attempt":1,"status":"completed","conclusion":"failure"}
  job={"id":prior["job"],"name":"frontend-sdk","run_id":prior["run"],"head_sha":prior["source"],"status":"completed","conclusion":"success","steps":[{"status":"completed","conclusion":"success"}]}
  artifact={"id":42,"name":"plugin-integrated-frontend-sdk-52455675271-attempt-1","size_in_bytes":123,"digest":"sha256:"+"a"*64,"expired":False,"workflow_run":{"id":prior["run"],"head_sha":prior["source"]}}
  d={f"/actions/runs/{prior['run']}":run,f"/actions/jobs/{prior['job']}":job,"/actions/artifacts/42":artifact}
  g.verify_prior_frontend(prior,d.__getitem__)
  for path,change in ((f"/actions/runs/{prior['run']}",{"head_sha":"0"*40}),(f"/actions/runs/{prior['run']}",{"status":"in_progress"}),(f"/actions/jobs/{prior['job']}",{"conclusion":"failure"}),(f"/actions/jobs/{prior['job']}",{"steps":[]}),(f"/actions/jobs/{prior['job']}",{"name":"aggregate"}),("/actions/artifacts/42",{"digest":"sha256:"+"b"*64}),("/actions/artifacts/42",{"expired":True})):
   bad=copy.deepcopy(d);bad[path].update(change)
   with self.assertRaises(ValueError):g.verify_prior_frontend(prior,bad.__getitem__)
 def test_exact_dev_manifest_move_semantics(self):
  old=b'[dependencies]\ntauri={version="2", features=["tray-icon"]}\n[target.\'cfg(target_os = "macos")\'.dev-dependencies]\ntauri={version="2", features=["test"]}\nreqwest="2"\n'
  new=b'[dependencies]\ntauri={version="2", features=["tray-icon"]}\n[dev-dependencies]\ntauri={version="2", features=["test"]}\n[target.\'cfg(target_os = "macos")\'.dev-dependencies]\nreqwest="2"\n'
  g.verify_manifest_move(old,new)
  for bad in (new.replace(b'["tray-icon"]',b'["tray-icon","test"]'),new.replace(b'["test"]',b'["test","extra"]'),new.replace(b'reqwest="2"',b'reqwest="3"')):
   with self.assertRaises(ValueError):g.verify_manifest_move(old,bad)
 def test_retained_native_identity_cannot_claim_failed_lane(self):
  for platform,proof in (("linux",{"run":52462601834,"job":162295114372,"source":"733ba0d326e6143ef252edbb59f1256a425e3ce2","artifact":8,"size":12,"sha256":"a"*64}),("macos-intel",{"run":52459194879,"job":162283858823,"source":"e7d23721fc9ceb49e00268c2601e1334009feea7","artifact":9,"size":13,"sha256":"b"*64})):
   repo={"id":1460836179}
   branch="test/plugin-integrated-full-source-native-recovery" if platform=="macos-intel" else "test/plugin-integrated-native-dev-linux-windows-recovery"
   run={"id":proof["run"],"head_sha":proof["source"],"repository":repo,"head_repository":repo,"event":"workflow_dispatch","head_branch":branch,"path":".github/workflows/e2e-regression.yml","run_attempt":1,"status":"completed","conclusion":"failure"}
   job={"id":proof["job"],"name":"NON-ADMISSION integrated native Rust ("+platform+")","run_id":proof["run"],"head_sha":proof["source"],"status":"completed","conclusion":"success","steps":[{"status":"completed","conclusion":"success"}]}
   artifact={"id":proof["artifact"],"name":f"plugin-integrated-native-{platform}-{proof['run']}-attempt-1","size_in_bytes":proof["size"],"digest":"sha256:"+proof["sha256"],"expired":False,"workflow_run":{"id":proof["run"],"head_sha":proof["source"]}}
   d={f"/actions/runs/{proof['run']}":run,f"/actions/jobs/{proof['job']}":job,f"/actions/artifacts/{proof['artifact']}":artifact}
   g.verify_retained_native(proof,platform,d.__getitem__)
   for path,change in ((f"/actions/runs/{proof['run']}",{"status":"in_progress"}),(f"/actions/jobs/{proof['job']}",{"conclusion":"failure"}),(f"/actions/artifacts/{proof['artifact']}",{"digest":"sha256:"+"f"*64})):
    bad=copy.deepcopy(d);bad[path].update(change)
    with self.assertRaises(ValueError):g.verify_retained_native(proof,platform,bad.__getitem__)
 def test_windows_pe_read_only_and_status_categories(self):
  import struct
  with tempfile.TemporaryDirectory() as td:
   p=Path(td)/"exact.exe";raw=bytearray(1024);raw[:2]=b"MZ";struct.pack_into("<I",raw,60,128);raw[128:132]=b"PE\0\0"
   struct.pack_into("<HHIIIHH",raw,132,0x8664,1,0,0,0,240,0x22);opt=152
   struct.pack_into("<H",raw,opt,0x20b);struct.pack_into("<H",raw,opt+68,3);struct.pack_into("<I",raw,opt+108,16);struct.pack_into("<II",raw,opt+120,0x1000,40)
   sec=opt+240;struct.pack_into("<IIII",raw,sec+8,512,0x1000,512,512)
   struct.pack_into("<IIIII",raw,512,0,0,0,0x1040,0)
   raw[576:589]=b"KERNEL32.dll\0";p.write_bytes(raw)
   self.assertEqual(r.pe_header_imports(p)["imports"],["kernel32.dll"])
   duplicate=raw[:];struct.pack_into("<II",duplicate,opt+120,0x1000,60);struct.pack_into("<IIIII",duplicate,532,0,0,0,0x1040,0);p.write_bytes(duplicate)
   result=r.pe_header_imports(p);self.assertEqual(result["imports"],["kernel32.dll"]);self.assertEqual(result["importDescriptors"],2);self.assertEqual(result["duplicateImports"],{"kernel32.dll":2})
   bad=raw[:];struct.pack_into("<H",bad,132,0x14c);p.write_bytes(bad)
   with self.assertRaises(ValueError):r.pe_header_imports(p)
   bad=raw[:];bad[576:589]=b"../evil.dll\0\0";p.write_bytes(bad)
   with self.assertRaises(ValueError):r.pe_header_imports(p)
   self.assertEqual(r.windows_exit(-1073741515)["category"],"STATUS_DLL_NOT_FOUND")
   self.assertEqual(r.windows_exit(0xc000007b)["category"],"STATUS_INVALID_IMAGE_FORMAT")
   self.assertEqual(r.windows_exit(1)["category"],"other-nonzero")
  source=(r.ROOT/"scripts/plugin-integrated-hosted-run.py").read_text();self.assertIn("targetLocalNormalImportClosureVerified",source);self.assertNotIn('\"runtimeClosureVerified\"',source);self.assertIn("no system/delay-load/full loader closure",source)
 def test_windows_only_exact_cargo_out_dirs_no_foreign_path(self):
  with tempfile.TemporaryDirectory() as td:
   target=Path(td).resolve()/"target";(target/"debug/deps").mkdir(parents=True)
   rows=[]
   for pkg in ("vswhom-sys@0.1.3","webview2-com-sys@0.39.1","ring@0.17.14","gitdesktop@0.14.0"):
    basename=pkg.split("@")[0];out=target/"debug"/"build"/(basename+"-"+"a"*16)/"out";d=out/"x64" if basename=="webview2-com-sys" else out;d.mkdir(parents=True)
    rows.append({"reason":"build-script-executed","package_id":"registry+"+pkg+"#"+pkg,"out_dir":str(out),"linked_paths":["native="+str(d)]})
   dirs,count=r.windows_runtime_paths(target,rows);self.assertEqual(len(dirs),6);self.assertEqual(count,0)
   foreign=copy.deepcopy(rows);foreign[0]["linked_paths"].append("native="+str(target/"debug"));self.assertRaises(ValueError,r.windows_runtime_paths,target,foreign)
   foreign=copy.deepcopy(rows);foreign[0]["package_id"]="registry+unknown#unknown@1";self.assertRaises(ValueError,r.windows_runtime_paths,target,foreign)
 def test_exact_reuse_failed_producer_two_artifacts_and_no_compile(self):
  p=r.REUSE_WINDOWS;repo={"id":1460836179}
  run={"id":p["run"],"head_sha":p["source"],"repository":repo,"head_repository":repo,"event":"workflow_dispatch","head_branch":"test/plugin-integrated-native-windows-runtime-recovery","path":".github/workflows/e2e-regression.yml","run_attempt":1,"status":"completed","conclusion":"failure"}
  job={"id":p["job"],"name":"NON-ADMISSION integrated native Rust (windows)","run_id":p["run"],"head_sha":p["source"],"status":"completed","conclusion":"failure","steps":[{"name":"One Rust libtest compilation, actual full selected native contract roster","status":"completed","conclusion":"failure"}]}
  d={f"/actions/runs/{p['run']}":run,f"/actions/jobs/{p['job']}":job}
  for a,size,sha,name in ((p["artifact"],p["artifactBytes"],p["artifactSha256"],f"NONADMISSION-windows-compiled-libtest-reuse-{p['run']}-attempt-1"),(p["rawArtifact"],p["rawBytes"],p["rawSha256"],f"plugin-integrated-native-windows-{p['run']}-attempt-1")):
   d[f"/actions/artifacts/{a}"]={"id":a,"name":name,"size_in_bytes":size,"digest":"sha256:"+sha,"expired":False,"workflow_run":{"id":p["run"],"head_sha":p["source"]}}
  g.verify_reuse_producer(p,d.__getitem__)
  for path,change in ((f"/actions/runs/{p['run']}",{"conclusion":"success"}),(f"/actions/jobs/{p['job']}",{"steps":[]}),(f"/actions/artifacts/{p['artifact']}",{"digest":"sha256:"+"f"*64}),(f"/actions/artifacts/{p['rawArtifact']}",{"expired":True})):
   bad=copy.deepcopy(d);bad[path].update(change)
   with self.assertRaises(ValueError):g.verify_reuse_producer(p,bad.__getitem__)
  body=(r.ROOT/"scripts/plugin-integrated-hosted-run.py").read_text().split("def native(platform,proof,reuse):",1)[1].split("def kernel_abi",1)[0]
  self.assertNotIn("cargo_image(",body);self.assertIn("windows_reuse_prepare(",body)
  image={"machine":"AMD64","format":"PE32+","subsystem":3,"imports":r.WINDOWS_SYSTEM_IMPORTS,"importDescriptors":24,"duplicateImports":{"kernel32.dll":2},"delayImportDirectoryPresent":False,"resourceDirectoryPresent":False,"comctl32TaskDialogIndirect":True}
  r.exact_reuse_pe(image)
  for change in ({"duplicateImports":{"kernel32.dll":3}},{"delayImportDirectoryPresent":True},{"resourceDirectoryPresent":True},{"comctl32TaskDialogIndirect":False},{"imports":r.WINDOWS_SYSTEM_IMPORTS+["evil.dll"]}):
   with self.assertRaises(ValueError):r.exact_reuse_pe({**image,**change})
 def test_exact_fixed_sxs_manifest_and_prior_failure(self):
  self.assertEqual(hashlib.sha256(r.SXS_MANIFEST).hexdigest(),r.SXS_SHA)
  source=(r.ROOT/"scripts/plugin-integrated-hosted-run.py").read_text();self.assertIn("obj.lpSource=str(manifest)",source);self.assertNotIn("obj.lpSource=str(exe)",source);self.assertIn("exeLoaderDiscoveryNotYetVerified",source)
  with tempfile.TemporaryDirectory() as td:
   exe=Path(td)/"exact.exe";exe.write_bytes(b"unchanged synthetic exe");manifest=r.exact_manifest(exe)
   self.assertEqual(manifest.name,"exact.exe.manifest");self.assertEqual(manifest.read_bytes(),r.SXS_MANIFEST);self.assertEqual(exe.read_bytes(),b"unchanged synthetic exe")
   with self.assertRaises(FileExistsError):r.exact_manifest(exe)
  for word in (b"trustInfo",b"requestedExecutionLevel",b"runAs",b"<file",b"<compatibility"):
   self.assertNotIn(word,r.SXS_MANIFEST)
  p=r.LOADER_FAILURE;repo={"id":1460836179};run={"id":p["run"],"head_sha":p["source"],"repository":repo,"head_repository":repo,"event":"workflow_dispatch","head_branch":"test/plugin-integrated-native-windows-image-reuse","path":".github/workflows/e2e-regression.yml","run_attempt":1,"status":"completed","conclusion":"failure"}
  job={"id":p["job"],"name":"NON-ADMISSION integrated native Rust (windows)","run_id":p["run"],"head_sha":p["source"],"status":"completed","conclusion":"failure","steps":[{"name":"Execute only authenticated prior compiled image, actual native selected roster","status":"completed","conclusion":"failure"},{"name":"Fetch exact authenticated previous test image and raw proof once","status":"completed","conclusion":"success"}]}
  a={"id":p["artifact"],"name":f"plugin-integrated-native-windows-{p['run']}-attempt-1","size_in_bytes":p["artifactBytes"],"digest":"sha256:"+p["artifactSha256"],"expired":False,"workflow_run":{"id":p["run"],"head_sha":p["source"]}}
  d={f"/actions/runs/{p['run']}":run,f"/actions/jobs/{p['job']}":job,f"/actions/artifacts/{p['artifact']}":a};g.verify_loader_failure(p,d.__getitem__)
  for key,change in ((f"/actions/runs/{p['run']}",{"conclusion":"success"}),(f"/actions/jobs/{p['job']}",{"steps":[]}),(f"/actions/artifacts/{p['artifact']}",{"digest":"sha256:"+"a"*64})):
   bad=copy.deepcopy(d);bad[key].update(change)
   with self.assertRaises(ValueError):g.verify_loader_failure(p,bad.__getitem__)
 def test_plan_and_workflow_cannot_enable_packages_or_change_scope(self):
  p=json.loads(r.PLAN.read_text());w=(r.ROOT/g.WORKFLOW).read_text()
  g.validate_plan(p);g.validate_workflow(w,p["nativePlatforms"])
  for key in ("productionAppBuild","releaseOrPreviewPackaging","externalProvider","installedWorkerLaunch","caseAdmission"):
   bad=copy.deepcopy(p);bad[key]=True
   with self.assertRaises(ValueError):g.validate_plan(bad)
  for bad in (w+"\n  schedule:\n",w+"\n  tauri build\n",w.replace("fail-fast: false","fail-fast: true"),w.replace("platform: windows","platform: other"),w.replace('test "$GATE" = success\n          test "$NATIVE" = success','test "$GATE" = success && test "$NATIVE" = success'),w+"\n  worker-synthetic:\n"):
   with self.assertRaises(ValueError):g.validate_workflow(bad,p["nativePlatforms"])
if __name__=="__main__":unittest.main()
