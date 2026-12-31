import unittest,types,pathlib,importlib.util,os,copy,base64,subprocess,hashlib,sys,contextlib,io
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("pr382-windows-ordinary-nextest-loader.py")
spec=importlib.util.spec_from_file_location("loader",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
P=pathlib.Path
# Pure fixtures use a native absolute drive-rooted spelling on Windows.
ROOT=P("C:/") if os.name=="nt" else P("/")
def fixture(value):return ROOT/value.lstrip("/")
class Tests(unittest.TestCase):
 def setUp(self):
  self.ws=fixture("/virtual/work");self.target=self.ws/"src-tauri/target";self.cwd=self.ws/"src-tauri"
  self.path1=self.target/"debug/build/gitdesktop/out/gitdesktop_lib-abc.exe";self.path2=self.target/"debug/deps/gitdesktop-def.exe"
  self.meta={"rust-build-meta":{"target-directory":str(self.target)},"rust-binaries":{"lib":{"binary-id":"lib","binary-path":str(self.path1),"package-id":"pkg","build-platform":"target","kind":"lib"},"bin":{"binary-id":"bin","binary-path":str(self.path2),"package-id":"pkg","build-platform":"target","kind":"bin"}}}
  self.cargo={"workspace_root":str(self.cwd),"target_directory":str(self.target),"packages":[{"id":"pkg","manifest_path":str(self.cwd/"Cargo.toml")}]}
 def rows(self):
  with patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"resolve",lambda self,strict=True:self),patch.object(P,"iterdir",return_value=[]),patch.object(m,"canonical_under",side_effect=lambda root,p,file=True:P(p)):
   return m.binary_roster(self.meta,self.cargo,self.ws,self.target)
 def test_actual_metadata_paths_not_guesses(self):
  rows=self.rows();self.assertEqual(rows["lib"]["path"],str(self.path1));self.assertEqual(rows["bin"]["path"],str(self.path2))
  with patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"resolve",lambda self,strict=True:self),patch.object(P,"iterdir",return_value=[]):
   self.assertEqual(m.resolve_invocation({"rows":rows,"target":str(self.target)},str(self.path1),self.cwd)["id"],"lib")
   with self.assertRaises(ValueError):m.resolve_invocation({"rows":rows,"target":str(self.target)},str(self.target/"debug/deps/gitdesktop_lib-abc.exe"),self.cwd)
   with self.assertRaises(ValueError):m.resolve_invocation({"rows":rows,"target":str(self.target)},str(self.path1),self.ws)
 def test_exact_plan_and_partition_digest(self):
  p=fixture("/virtual/plan.json");digest="a"*64
  with patch.object(m,"checked_path",return_value=p),patch.object(m,"file_sha",return_value=digest),patch.object(m,"parse_json",return_value={"exact":True}):
   self.assertEqual(m.pinned_json(p,digest),{"exact":True})
   with self.assertRaises(ValueError):m.pinned_json(p,"b"*64)
  with patch.object(m,"checked_path",return_value=p),patch.object(m,"file_sha",side_effect=[digest,"b"*64]),patch.object(m,"parse_json",return_value={}):
   with self.assertRaises(ValueError):m.pinned_json(p,digest)
 def test_exact_native_libtest_args_no_skip(self):
  m.exact_args(["--list","--format","terse","--ignored"]);m.exact_args(["--exact","test::name","--nocapture"],"test::name")
  for args in (["--exact","test::name","--nocapture","--skip","test::name"],["--exact","test::name","--ignored"],["--exact","test::name","--nocapture","test::name"]):
   with self.assertRaises(ValueError):m.exact_args(args,"test::name")
 def test_only_exact_eligible_sxs(self):
  row={"imports":["comctl32.dll","kernel32.dll"],"delayImportDirectoryPresent":False,"resourceDirectoryPresent":False,"comctl32TaskDialogIndirect":True}
  self.assertTrue(m.manifest_required(row));self.assertFalse(m.manifest_required({**row,"comctl32TaskDialogIndirect":False,"resourceDirectoryPresent":True}))
  for bad in ({"imports":["foreign.dll"]},{"delayImportDirectoryPresent":True},{"resourceDirectoryPresent":True}):
   with self.assertRaises(ValueError):m.manifest_required({**row,**bad})
 def test_full_partition_no_reduction(self):
  alltests={("lib","a"),("bin","b"),("lib","i")};ignored={("lib","i")};select=alltests-ignored
  full=(alltests,select,ignored);left=(alltests,{("lib","a")},ignored);right=(alltests,{("bin","b")},ignored)
  self.assertEqual(m.partition_check(full,left,right),select)
  for bad in ((alltests,{("lib","a")},ignored),(alltests,set(),ignored),(alltests-{("bin","b")},{("bin","b")},ignored)):
   with self.assertRaises(ValueError):m.partition_check(full,left,bad)
  with self.assertRaises(ValueError):m.partition_check((alltests,{("lib","a")},ignored),left,right)
 def test_actual_discovery_full_metadata(self):
  rows=self.rows();suites={}
  for key,row in rows.items():
   suites[key]={"binary-id":key,"binary-path":row["path"],"cwd":row["cwd"],"status":"listed","testcases":{"a":{"ignored":False,"filter-match":{"status":"matches"}}}}
  with patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"resolve",lambda self,strict=True:self):
   self.assertEqual(m.test_roster({"rust-suites":suites},rows)[1],{("lib","a"),("bin","a")})
   with self.assertRaises(ValueError):m.test_roster({"rust-suites":{"lib":suites["lib"]}},rows)
   bad=copy.deepcopy(suites);bad["lib"]["status"]="skipped"
   with self.assertRaises(ValueError):m.test_roster({"rust-suites":bad},rows)
 def test_lexical_path_rejects_before_resolve_or_read(self):
  path=fixture("/root/private/a.exe");otherwise=fixture("/outside/a.exe")
  with patch.object(P,"resolve",side_effect=AssertionError("resolve touched early")),patch.object(P,"lstat",side_effect=AssertionError("lookup touched early")):
   with self.assertRaises(ValueError):m.checked_path(otherwise,fixture("/root/private"),regular=True)
  def lstat(p):
   if p==fixture("/root"):return types.SimpleNamespace(st_mode=0o120777,st_file_attributes=0x400)
   return types.SimpleNamespace(st_mode=0o40755,st_file_attributes=0)
  with patch.object(P,"resolve",side_effect=AssertionError("resolve touched reparse")),patch.object(P,"lstat",lstat):
   with self.assertRaises(ValueError):m.checked_path(path,regular=True)
 def test_exact_non_test_and_build_output_metadata(self):
  self.meta["rust-build-meta"]["non-test-binaries"]={"pkg":[{"name":"gitdesktop","kind":"bin-exe","path":"debug/gitdesktop.exe"}]}
  self.meta["rust-build-meta"]["build-script-out-dirs"]={"pkg":"debug/build/gitdesktop/out"}
  rows=self.rows();row=rows["lib"];self.assertEqual(row["nonTest"],{"gitdesktop":str(self.target/"debug/gitdesktop.exe")});self.assertEqual(row["outDir"],str(self.target/"debug/build/gitdesktop/out"))
  e={"NEXTEST_BIN_EXE_gitdesktop":row["nonTest"]["gitdesktop"],"OUT_DIR":row["outDir"]}
  with patch.dict(os.environ,e,clear=True),patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"resolve",lambda self,strict=True:self),patch.object(P,"mkdir"),patch.object(P,"write_bytes"),patch.object(m,"canonical_under",side_effect=lambda root,p,file=True:P(p)):
   self.assertEqual(m.child_env(fixture("/private"),self.ws,self.target,fixture("/System32"),fixture("/Git/cmd/git.exe"),self.cwd,row)[("NEXTEST_BIN_EXE_gitdesktop".upper() if os.name=="nt" else "NEXTEST_BIN_EXE_gitdesktop")],e["NEXTEST_BIN_EXE_gitdesktop"])
   with patch.dict(os.environ,{"NEXTEST_BIN_EXE_gitdesktop":str(self.target/"other.exe")}):
    with self.assertRaises(ValueError):m.child_env(fixture("/private"),self.ws,self.target,fixture("/System32"),fixture("/Git/cmd/git.exe"),self.cwd,row)
  self.meta["rust-build-meta"]["non-test-binaries"]["pkg"][0]["path"]="../other.exe"
  with self.assertRaises(ValueError):self.rows()
 def test_windows_environment_case_exact_unique_metadata(self):
  rows={"gitdesktop":"path1","test-helper":"path2"}
  self.assertEqual(m.matching_non_test_names("GITDESKTOP",rows,True),[("gitdesktop","path1")]);self.assertEqual(m.matching_non_test_names("TEST_HELPER",rows,True),[("test-helper","path2")])
  self.assertEqual(m.matching_non_test_names("GITDESKTOP",rows,False),[])
  self.assertEqual(m.matching_non_test_names("TEST_HELPER",{"test-helper":"same","test_helper":"same"},True),[("test-helper","same"),("test_helper","same")])
  self.assertEqual(m.matching_non_test_names("GITDESKTOP",{"gitdesktop":"same","GitDesktop":"same"},True),[("gitdesktop","same"),("GitDesktop","same")])
 def test_windows_uppercase_actual_child_environment_and_rejections(self):
  executable= self.target/"debug/gitdesktop.exe"
  row={"outDir":None,"nonTest":{"gitdesktop":str(executable)}}
  env={"NEXTEST_BIN_EXE_GITDESKTOP":str(executable)}
  # Model Windows Python os.environ's uppercase keys even on POSIX hosts.
  win_os=types.SimpleNamespace(name="nt",environ=env,path=os.path,pathsep=os.pathsep)
  with patch.object(m,"os",win_os),patch.object(m,"canonical_under",side_effect=lambda root,p,file=True:P(p)),patch.object(P,"mkdir"),patch.object(P,"write_bytes"):
   args=(fixture("/private"),self.ws,self.target,fixture("/System32"),fixture("/Git/cmd/git.exe"),self.cwd)
   self.assertEqual(m.child_env(*args,row)["NEXTEST_BIN_EXE_GITDESKTOP"],str(executable))
   env["NEXTEST_BIN_EXE_GITDESKTOP"]=str(self.target/"foreign.exe")
   with self.assertRaises(ValueError):m.child_env(*args,row)
   env["NEXTEST_BIN_EXE_GITDESKTOP"]=str(executable)
   with self.assertRaises(ValueError):m.child_env(*args,{"outDir":None,"nonTest":{"gitdesktop":str(executable),"GitDesktop":str(executable)}})
 def test_private_ordinary_environment(self):
  env={"GH_TOKEN":"forbidden","OPENAI_API_KEY":"forbidden","GITDESKTOP_REFACTOR_PREVIEW":"1","NEXTEST":"1","CARGO_MANIFEST_DIR":str(self.cwd),"OUT_DIR":str(self.target/"debug/build/gitdesktop/out"),"CARGO_PKG_NAME":"gitdesktop","USERPROFILE":"foreign"}
  with patch.dict(os.environ,env,clear=True),patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"resolve",lambda self,strict=True:self),patch.object(P,"mkdir"),patch.object(P,"write_bytes"):
   out=m.child_env(fixture("/private"),self.ws,self.target,fixture("/System32"),fixture("/Git/cmd/git.exe"),self.cwd,{"outDir":env["OUT_DIR"],"nonTest":{}})
   self.assertEqual(out["CARGO_MANIFEST_DIR"],str(self.cwd));self.assertEqual(out["NEXTEST"],"1")
   self.assertNotIn("GH_TOKEN",out);self.assertNotIn("OPENAI_API_KEY",out);self.assertNotIn("GITDESKTOP_REFACTOR_PREVIEW",out)
   self.assertEqual(out["USERPROFILE"],str(fixture("/private/home")))
   with patch.dict(os.environ,{"OUT_DIR":str(fixture("/foreign"))}):
    with self.assertRaises(ValueError):m.child_env(fixture("/private"),self.ws,self.target,fixture("/System32"),fixture("/Git/cmd/git.exe"),self.cwd,{"outDir":env["OUT_DIR"],"nonTest":{}})
 def test_nested_private_profile_and_exact_fixture_tool_scope(self):
  names={"powershell":fixture("/System32/WindowsPowerShell/v1.0/powershell.exe"),"rustc":fixture("/tools/rustc.exe")}
  with patch.dict(os.environ,{"GH_TOKEN":"credential","RUSTC":"foreign","PATH":"foreign","PSModulePath":"foreign","APPDATA":"foreign","USERPROFILE":"foreign"},clear=True),patch.object(P,"mkdir"),patch.object(P,"write_bytes"),patch.object(m,"check_fixture_tool",side_effect=lambda tools,key:names[key]) as check:
   args=(fixture("/private"),self.ws,self.target,fixture("/System32"),fixture("/Git/cmd/git.exe"),self.cwd,{"outDir":None,"nonTest":{}},{"programFiles":str(fixture("/Program Files")),"programFilesX86":str(fixture("/Program Files (x86)"))})
   for name in ("unrelated",None):
    env=m.child_env(*args,name)
    self.assertEqual(env["APPDATA"],str(fixture("/private/home/AppData/Roaming")));self.assertEqual(env["LOCALAPPDATA"],str(fixture("/private/home/AppData/Local")))
    self.assertEqual(env["PATH"],os.pathsep.join([str(fixture("/System32")),str(fixture("/Git/cmd"))]));self.assertNotIn("RUSTC",env);self.assertNotIn("GH_TOKEN",env)
   check.assert_not_called()
   for name in m.WINDOWS_PS_TESTS:
    env=m.child_env(*args,name)
    self.assertEqual(env["PATH"],os.pathsep.join([str(fixture("/System32")),str(names["powershell"].parent),str(fixture("/Git/cmd"))]))
    self.assertNotIn("PSModulePath",env);self.assertNotIn("GH_TOKEN",env)
    if name==m.WINDOWS_COMPILER_TEST:self.assertEqual(env["RUSTC"],str(names["rustc"]))
    else:self.assertNotIn("RUSTC",env)
   self.assertEqual(len(m.WINDOWS_PS_TESTS),4);self.assertNotIn("git::ops::tests::discard_paths_refuses_windows_shell_namespace_folders",m.WINDOWS_PS_TESTS);self.assertIn("git::runner::job_tests::disarmed_job_without_release_exits_autonomously",m.WINDOWS_PS_TESTS);self.assertEqual(len(m.WINDOWS_KNOWN_FOLDER_TESTS),9);self.assertFalse(m.WINDOWS_PS_TESTS&m.WINDOWS_KNOWN_FOLDER_TESTS)
 def test_exact_fixed_toolchain_identity_and_foreign_result(self):
  system=fixture("/System32");host=system.parent.parent/"Users/runneradmin";rust=host/".rustup/toolchains/stable-x86_64-pc-windows-msvc/bin/rustc.exe"
  ver="rustc 1.101.0\ncommit-hash: "+"a"*40+"\nhost: x86_64-pc-windows-msvc\n"
  with patch.dict(os.environ,{"CARGO_HOME":str(host/".cargo")},clear=True),patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"is_file",return_value=True),patch.object(m,"file_sha",side_effect=lambda p:m.QUALIFIED_RUSTC_SHA if p==rust else m.QUALIFIED_POWERSHELL_SHA),patch.object(m.subprocess,"check_output",side_effect=[str(rust),ver]):
   tools=m.fixed_fixture_tools(system);self.assertEqual(tools["rustc"],str(rust));self.assertEqual(tools["rustcSha"],m.QUALIFIED_RUSTC_SHA);self.assertEqual(tools["powershell"],str(system/"WindowsPowerShell/v1.0/powershell.exe"))
  for selection,version in ((str(fixture("/foreign/rustc.exe")),ver),(str(rust),ver.replace("x86_64-pc-windows-msvc","aarch64-pc-windows-msvc"))):
   with patch.dict(os.environ,{"CARGO_HOME":str(host/".cargo")},clear=True),patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"is_file",return_value=True),patch.object(m.subprocess,"check_output",side_effect=[selection,version]):
    with self.assertRaises(ValueError):m.fixed_fixture_tools(system)
  with patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"is_file",return_value=True),patch.object(m,"file_sha",return_value="c"*64):
   with self.assertRaises(ValueError):m.check_fixture_tool({"rustc":str(rust),"rustcSha":"b"*64},"rustc")
 def test_known_folder_requires_exact_actual_private_paths(self):
  root=fixture("/private");system=fixture("/System32");env={"APPDATA":str(root/"home/AppData/Roaming"),"LOCALAPPDATA":str(root/"home/AppData/Local")}
  with patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(m.subprocess,"check_output",return_value=m.json.dumps(env)) as call:
   self.assertEqual(m.verify_private_known_folders(env,root,system),env)
   self.assertEqual(call.call_args.kwargs["env"],env);self.assertIn("-I",call.call_args.args[0])
  for actual in ({**env,"APPDATA":str(fixture("/real-user/AppData/Roaming"))},{"APPDATA":env["APPDATA"]}, {**env,"LOCALAPPDATA":str(root/"wrong")}):
   with patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(m.subprocess,"check_output",return_value=m.json.dumps(actual)):
    with self.assertRaises(ValueError):m.verify_private_known_folders(env,root,system)
 def test_ordinary_cleanup_failure_is_exact_terminal_nonadmission(self):
  root=fixture("/private");held=root/"tmp/gd-job-disarmed/held.lock";err=PermissionError(13,"sharing violation",str(held));err.winerror=32
  with patch.object(m.shutil,"rmtree",side_effect=err) as remove:
   cleanup=m.cleanup_ordinary_profile(root);remove.assert_called_once_with(root)
  self.assertEqual(cleanup,{"removed":False,"errorType":"PermissionError","errno":13,"winerror":32,"relativePath":str(P("tmp/gd-job-disarmed/held.lock"))})
  self.assertEqual(m.ordinary_terminal_status(101,cleanup),101)
  self.assertEqual(m.ordinary_terminal_status(0,cleanup),1)
  self.assertEqual(m.ordinary_terminal_status(None,{"removed":True}),1)
  self.assertEqual(m.ordinary_terminal_status(0,{"removed":1}),1)
  with patch.object(m.shutil,"rmtree") as remove,patch.object(P,"lstat",side_effect=FileNotFoundError):
   clean=m.cleanup_ordinary_profile(root);remove.assert_called_once_with(root);self.assertEqual(clean,{"removed":True})
  with patch.object(m.shutil,"rmtree"),patch.object(P,"lstat",return_value=object()):
   self.assertFalse(m.cleanup_ordinary_profile(root)["removed"])
  good={"nativeExit":0,"cleanup":clean,"executionError":None,"exit":0}
  self.assertTrue(m.ordinary_invocation_passed(good))
  for bad in ({**good,"nativeExit":101},{**good,"cleanup":cleanup},{**good,"cleanup":{"removed":1}},{**good,"executionError":"OSError"},{**good,"exit":1},{k:v for k,v in good.items() if k!="executionError"},{**good,"nativeExit":False}):
   self.assertFalse(m.ordinary_invocation_passed(bad))
 def test_actual_failed_native_exit_receipt_survives_locked_cleanup(self):
  name="git::runner::job_tests::disarmed_job_close_leaves_the_grandchild_running";plan_path=fixture("/private/plan.json");row={"id":"lib","cwd":str(self.cwd),"sha256":"a"*64};plan={"workspace":str(self.ws),"target":str(self.target),"system":str(fixture("/System32")),"git":str(fixture("/Git/cmd/git.exe")),"fixtureTools":{},"rows":{"lib":row}}
  cleanup={"removed":False,"errorType":"PermissionError","errno":13,"winerror":32,"relativePath":str(P("tmp/gd-job-disarmed/held.lock"))}
  def pin(path,digest):return plan if path==plan_path else [["lib",name]]
  with patch.dict(os.environ,{"GE_NEXTTEST_ORDINARY_PHASE":"run-2","GE_NEXTTEST_ORDINARY_EXPECTED_SHA":"c"*64},clear=True),patch.object(m,"pinned_json",side_effect=pin) as pinned,patch.object(m,"checked_path",return_value=self.cwd),patch.object(m,"resolve_invocation",return_value=row),patch.object(m,"check_image",return_value=self.path1) as image,patch.object(m.tempfile,"mkdtemp",return_value=str(fixture("/private/profiles/profile-owned"))),patch.object(m,"child_env",return_value={}),patch.object(m.subprocess,"run",return_value=types.SimpleNamespace(returncode=101)) as native,patch.object(m,"cleanup_ordinary_profile",return_value=cleanup) as remove,patch.object(m,"check_fixture_tool"),patch.object(m,"write") as receipt:
   exit=m.run_wrapper(plan_path,"b"*64,str(self.path1),["--exact",name,"--nocapture"])
   self.assertEqual(exit,101);native.assert_called_once();remove.assert_called_once();receipt.assert_called_once()
   observed=receipt.call_args.args[1];self.assertEqual(observed["nativeExit"],101);self.assertEqual(observed["exit"],101);self.assertEqual(observed["cleanup"],cleanup);self.assertFalse(m.ordinary_invocation_passed(observed));self.assertIsNone(observed["executionError"]);self.assertEqual(image.call_count,2);self.assertEqual(pinned.call_count,4)
 def test_exact_qualified_windows_2022_host_scope(self):
  import sys
  env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Windows","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_WORKSPACE":str(self.ws),"GITHUB_SHA":"a"*40,"GITHUB_RUN_ID":"1","GITHUB_RUN_ATTEMPT":"1","ImageOS":"win22","ImageVersion":"20261213.394.1"}
  for changes,build,allowed in (({},20348,True),({},26100,False),({"ImageOS":"win25"},20348,False),({"ImageVersion":"wrong"},20348,False),({"RUNNER_ENVIRONMENT":"self-hosted"},20348,False)):
   with patch.dict(os.environ,env|changes,clear=True),patch.object(sys,"platform","win32"),patch.object(sys,"getwindowsversion",return_value=types.SimpleNamespace(major=10,minor=0,build=build),create=True),patch.object(m.host_platform,"machine",return_value="AMD64"),patch.object(m,"checked_path",return_value=self.ws),patch.object(m.subprocess,"check_output",side_effect=["a"*40+"\n","\n","b"*40+"\n"]):
    if allowed:
     _,source=m.source_host();self.assertEqual(source["windowsBuild"],20348);self.assertEqual(source["imageOS"],"win22")
    else:
     with self.assertRaises(ValueError):m.source_host()
 def test_exact_qualified_fixture_tool_hash_drift(self):
  system=fixture("/System32");host=system.parent.parent/"Users/runneradmin";rust=host/".rustup/toolchains/stable-x86_64-pc-windows-msvc/bin/rustc.exe"
  ver="rustc 1.101.0\ncommit-hash: "+"a"*40+"\nhost: x86_64-pc-windows-msvc\n"
  for ps,rustsha in (("0"*64,m.QUALIFIED_RUSTC_SHA),(m.QUALIFIED_POWERSHELL_SHA,"0"*64)):
   with patch.dict(os.environ,{"CARGO_HOME":str(host/".cargo")},clear=True),patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(P,"is_file",return_value=True),patch.object(m,"file_sha",side_effect=lambda p:rustsha if p==rust else ps),patch.object(m.subprocess,"check_output",side_effect=[str(rust),ver]):
    with self.assertRaisesRegex(ValueError,"qualified Windows 2022 fixture tools changed"):m.fixed_fixture_tools(system)
 def test_qualified_2022_preflight_retains_sxs_and_export_probe(self):
  root=fixture("/private");system=fixture("/System32");git=fixture("/Git/git.exe")
  exports=[{"module":"kernelbase.dll","exports":["CompareObjectHandles"],"system32PathVerified":True}]
  sxs={"createActCtx":True,"queryActCtx":True,"rootManifestExact":True,"activated":False,"globalChanged":False,"loaderSuccessNotYetVerified":True}
  def relay(probe,workspace,system,git,tools,env,record):
   self.assertEqual(record["systemExports"],exports);self.assertFalse(record["actualPowerShellEnvironmentRelay"])
   record.update(actualPowerShellEnvironmentRelay=True,sxsContextReadOnly=sxs)
  with patch.object(P,"mkdir"),patch.object(m,"child_env",return_value={}),patch.object(m,"verify_private_known_folders",return_value={"known":"private"}),patch.object(m,"system_export_probe",return_value=exports) as exp,patch.object(m,"real_relay_environment",side_effect=relay) as real,patch.object(m,"cleanup_ordinary_profile",return_value={"removed":True}) as cleanup,patch.object(m,"write") as write:
   m.fixture_env_probe(root,self.ws,system,git,{})
   exp.assert_called_once_with(system);real.assert_called_once();cleanup.assert_called_once_with(root/"fixture-env-probe")
   receipt=write.call_args.args[1];self.assertEqual(receipt["systemExports"],exports);self.assertEqual(receipt["sxsContextReadOnly"],sxs)
   self.assertTrue(receipt["sxsContextReadOnly"]["loaderSuccessNotYetVerified"]);self.assertFalse(receipt["actualProductRustLauncher"]);self.assertFalse(receipt["cargoExecuted"])
  with patch.object(P,"mkdir"),patch.object(m,"child_env",return_value={}),patch.object(m,"verify_private_known_folders",return_value={"known":"private"}),patch.object(m,"system_export_probe",side_effect=ValueError("missing system export")),patch.object(m,"real_relay_environment") as real,patch.object(m,"cleanup_ordinary_profile",return_value={"removed":True}) as cleanup,patch.object(m,"write"):
   with self.assertRaisesRegex(ValueError,"missing system export"):m.fixture_env_probe(root,self.ws,system,git,{})
   real.assert_not_called();cleanup.assert_called_once()
 def test_shell_link_fixture_plan_exact_private_path(self):
  plan=fixture("/private")/"plan.json"
  valid={"path":str(plan.parent/"shell-link-fixture/launch/fixture.exe")}
  self.assertEqual(m.shell_link_plan({"shellLinkFixture":valid},plan),valid)
  for row in ({},{"path":str(fixture("/foreign/fixture.exe"))},"bad"):
   with self.assertRaisesRegex(ValueError,"foreign ordinary shell link fixture"):m.shell_link_plan({"shellLinkFixture":row},plan)
class RelayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        root=pathlib.Path(__file__).resolve().parent.parent
        cls.product=subprocess.check_output(["git","-C",str(root),"show","HEAD:src-tauri/src/agent_progress.rs"]).decode("utf-8")
        cls.actual=m.product_extraction(cls.product)
        raw=cls.product.encode('utf-8')
        assert hashlib.sha1(b'blob '+str(len(raw)).encode()+b'\0'+raw).hexdigest()==m.PRODUCT_RELAY_GIT
    def test_exact_product_encoded_template(self):
        path=r"C:\Program Files\Judd's & Tools\GitEverything.exe"
        encoded=m.encoded_command(self.actual,path)
        script=base64.b64decode(encoded,validate=True).decode("utf-16-le")
        expected="$ErrorActionPreference='Stop';try{$info=New-Object System.Diagnostics.ProcessStartInfo;$info.FileName='C:\\Program Files\\Judd''s & Tools\\GitEverything.exe';$info.Arguments='agent-progress codex giteverything-agent-progress-v1';$info.UseShellExecute=$false;$info.CreateNoWindow=$true;$info.RedirectStandardInput=$true;$child=[System.Diagnostics.Process]::Start($info);try{[Console]::OpenStandardInput().CopyTo($child.StandardInput.BaseStream)}finally{$child.StandardInput.Close()};$child.WaitForExit()}catch{}"
        self.assertEqual(script,expected)
        self.assertEqual(self.actual["event"],'{"tool_name":"apply_patch","path":"测试.rs"}\r\n'.encode())
        self.assertEqual(self.actual["args"],b"agent-progress\ncodex\ngiteverything-agent-progress-v1")
        self.assertTrue(self.actual["fixture"].startswith(b"\nuse std::io::Read;\n"))
    def test_exact_native_receiver_bytes_and_one_bom(self):
        ext=self.actual
        for wire in (ext["event"],b"\xef\xbb\xbf"+ext["event"]):
            self.assertIs(m.exact_received(ext,wire,ext["args"])["binaryInputExact"],True)
        for bad in (b"\xef\xbb\xbf"*2+ext["event"],ext["event"].replace(b"\r\n",b"\n"),b"{}"):
            with self.assertRaises(ValueError):m.exact_received(ext,bad,ext["args"])
        with self.assertRaises(ValueError):m.exact_received(ext,ext["event"],b"wrong")
    def test_exact_extraction_rejects_changed_anchors(self):
        for before,after in (("const HOOK_ARG:","const OTHER_HOOK_ARG:"),("script.encode_utf16().flat_map(u16::to_le_bytes)","script.bytes()"),("Duration::from_secs(30)","Duration::from_secs(29)")):
            with self.subTest(before=before):
                with self.assertRaises(ValueError):m.product_extraction(self.product.replace(before,after))
    def test_actual_relay_uses_binary_pipe_before_sxs_and_no_fallback(self):
        root=fixture("/private");system=fixture("/System32");git=fixture("/Git/git.exe");probe=root/"fixture-env-probe";ps=system/"WindowsPowerShell/v1.0/powershell.exe";rust=fixture("/fixed/rustc.exe");exe=probe/"Judd's & tools/Hook receiver.exe"
        native=types.SimpleNamespace(NativeFileApi=lambda:object(),native_hold=lambda *a:contextlib.nullcontext((object(),{"size":123})),hash_native=lambda *a:"a"*64,compare_named=lambda *a:None)
        values={"received.bin":b"\xef\xbb\xbf"+self.actual["event"],"received.args":self.actual["args"]}
        for fail in (False,True):
            record={"actualPowerShellEnvironmentRelay":False};order=[]
            def run(args,**kw):
                order.append("compile" if args[0]==str(rust) else "relay")
                if args[0]==str(ps):
                    self.assertEqual(args[1:5],["-NoLogo","-NoProfile","-NonInteractive","-EncodedCommand"])
                    self.assertEqual(kw["input"],self.actual["event"]);self.assertTrue(kw["capture_output"])
                    self.assertNotIn("stdin",kw)
                    if fail:raise subprocess.TimeoutExpired(args,30)
                return types.SimpleNamespace(returncode=0,stdout=b"",stderr=b"")
            def sxs(*a):
                order.append("sxs");return {"loaderSuccessNotYetVerified":True}
            with patch.dict(sys.modules,{m.__name__:m}),patch.object(m,"check_fixture_tool",side_effect=lambda tools,key:ps if key=="powershell" else rust),patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(m.subprocess,"check_output",side_effect=[str(ps),self.product.encode()]),patch.object(m.subprocess,"run",side_effect=run),patch.object(P,"mkdir"),patch.object(P,"open",return_value=io.BytesIO()),patch.object(P,"stat",return_value=types.SimpleNamespace(st_size=100)),patch.object(P,"read_bytes",lambda p:values[p.name]),patch.object(m,"file_sha",return_value=m.PRODUCT_RELAY_CHILD_SHA),patch.object(m,"shell_link_module",return_value=native),patch.object(m,"pe_header_imports"),patch.object(m,"exact_manifest",return_value=exe.with_name("Hook receiver.exe.manifest")),patch.object(m,"sxs_readonly_probe",side_effect=sxs):
                if fail:
                    with self.assertRaises(subprocess.TimeoutExpired):m.real_relay_environment(probe,root,system,git,{}, {},record)
                    self.assertEqual(order,["compile","relay"]);self.assertFalse(record["actualPowerShellEnvironmentRelay"])
                else:
                    m.real_relay_environment(probe,root,system,git,{}, {},record)
                    self.assertEqual(order,["compile","relay","sxs"]);self.assertTrue(record["actualPowerShellEnvironmentRelay"]);self.assertTrue(record["assertions"]["oneBOMRemoved"])
if __name__=="__main__":unittest.main()
