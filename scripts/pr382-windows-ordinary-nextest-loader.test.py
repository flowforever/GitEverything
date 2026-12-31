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
                    self.assertEqual(kw["input"],self.actual["event"]);self.assertNotIn("capture_output",kw)
                    self.assertIsInstance(kw["stdout"],io.BytesIO);self.assertIsInstance(kw["stderr"],io.BytesIO)
                    self.assertNotIn("stdin",kw);self.assertEqual(kw["timeout"],30)
                    if fail:raise subprocess.TimeoutExpired(args,30)
                return types.SimpleNamespace(returncode=0,stdout=b"",stderr=b"")
            def sxs(*a):
                order.append("sxs");return {"loaderSuccessNotYetVerified":True}
            with patch.dict(sys.modules,{m.__name__:m}),patch.object(m,"check_fixture_tool",side_effect=lambda tools,key:ps if key=="powershell" else rust),patch.object(m,"checked_path",side_effect=lambda p,*a,**k:P(p)),patch.object(m.subprocess,"check_output",side_effect=[str(ps),self.product.encode()]),patch.object(m.subprocess,"run",side_effect=run),patch.object(P,"mkdir"),patch.object(P,"open",return_value=io.BytesIO()),patch.object(P,"stat",return_value=types.SimpleNamespace(st_size=100)),patch.object(P,"read_bytes",lambda p:values[p.name]),patch.object(m,"file_sha",return_value=m.PRODUCT_RELAY_CHILD_SHA),patch.object(m,"shell_link_module",return_value=native),patch.object(m,"relay_log_writer",side_effect=lambda *a:contextlib.nullcontext((io.BytesIO(),{}))),patch.object(m,"relay_log_after_write",return_value={}),patch.object(m,"relay_log_read",return_value=b""),patch.object(m,"pe_header_imports"),patch.object(m,"exact_manifest",return_value=exe.with_name("Hook receiver.exe.manifest")),patch.object(m,"sxs_readonly_probe",side_effect=sxs):
                if fail:
                    with self.assertRaises(subprocess.TimeoutExpired):m.real_relay_environment(probe,root,system,git,{}, {},record)
                    self.assertEqual(order,["compile","relay"]);self.assertFalse(record["actualPowerShellEnvironmentRelay"])
                else:
                    m.real_relay_environment(probe,root,system,git,{}, {},record)
                    self.assertEqual(order,["compile","relay","sxs"]);self.assertTrue(record["actualPowerShellEnvironmentRelay"]);self.assertTrue(record["assertions"]["oneBOMRemoved"])
                    self.assertEqual(record["powershellDiagnostics"],"private native output files, both inherited writer handles closed")
    def test_private_relay_output_close_before_read_and_no_retry(self):
        root=fixture("/private/probe/fixture");ps=fixture("/System32/powershell.exe")
        for fail in ("none","timeout","writer"):
            open_writers=set();events=[]
            @contextlib.contextmanager
            def writer(api,path,parent):
                self.assertEqual(parent,root);self.assertNotIn(path.name,open_writers)
                open_writers.add(path.name)
                try:yield io.BytesIO(),{"name":path.name}
                finally:open_writers.remove(path.name)
            def run(argv,**kw):
                events.append("run")
                self.assertEqual(open_writers,{"relay.stdout","relay.stderr"})
                self.assertEqual(kw["input"],self.actual["event"]);self.assertEqual(kw["timeout"],30)
                self.assertIsInstance(kw["stdout"],io.BytesIO);self.assertIsInstance(kw["stderr"],io.BytesIO)
                self.assertNotIn("capture_output",kw)
                if fail=="timeout":raise subprocess.TimeoutExpired(argv,30)
                return types.SimpleNamespace(returncode=0)
            def read(api,path,parent,identity):
                self.assertEqual(open_writers,set());events.append(path.name)
                if fail=="writer":raise ValueError("native no-write/no-delete open")
                return path.name.encode()
            with patch.object(m,"relay_log_writer",side_effect=writer),patch.object(m,"relay_log_after_write",side_effect=lambda api,file,path,row:row),patch.object(m,"relay_log_read",side_effect=read),patch.object(m.subprocess,"run",side_effect=run):
                if fail=="timeout":
                    with self.assertRaises(subprocess.TimeoutExpired):m.relay_environment_pipe(object(),ps,"fixed-encoded",self.actual["event"],{},root.parent,root)
                    self.assertEqual(events,["run"])
                elif fail=="writer":
                    with self.assertRaisesRegex(ValueError,"native no-write/no-delete open"):m.relay_environment_pipe(object(),ps,"fixed-encoded",self.actual["event"],{},root.parent,root)
                    self.assertEqual(events,["run","relay.stdout"])
                else:
                    self.assertEqual(m.relay_environment_pipe(object(),ps,"fixed-encoded",self.actual["event"],{},root.parent,root),(0,hashlib.sha256(b"relay.stdoutrelay.stderr").hexdigest()))
                    self.assertEqual(events,["run","relay.stdout","relay.stderr"])
                self.assertEqual(open_writers,set())
    def test_relay_native_diagnostic_identity_and_bounds(self):
        path=fixture("/private/probe/relay.stdout");identity={"directory":False,"attributes":0,"links":1,"volume":7,"fileId":"a"*32,"creation":10,"size":0}
        api=types.SimpleNamespace(record=lambda h:identity,path=lambda h:str(path))
        self.assertEqual(m.relay_log_identity(api,object(),path),identity)
        for key,value in (("size",m.RELAY_LOG_LIMIT+1),("links",2),("fileId","0"*32),("attributes",0x400),("directory",True)):
            with patch.object(api,"record",return_value={**identity,key:value}):
                with self.assertRaises(ValueError):m.relay_log_identity(api,object(),path)
        with patch.object(api,"path",return_value=str(path.with_name("foreign"))):
            with self.assertRaises(ValueError):m.relay_log_identity(api,object(),path)
        self.assertFalse(m.same_relay_log(identity,{**identity,"fileId":"b"*32}))
class CleanFirstTests(unittest.TestCase):
 def setUp(self):
  self.temp=fixture("/private/temp");self.root=self.temp/"ge-ordinary-nextest-123-1";self.ws=fixture("/virtual/work")
  self.source={"sha":"a"*40,"tree":"b"*40,"run":"123","attempt":"1","image":m.QUALIFIED_WINDOWS_IMAGE,"imageOS":"win22","windowsBuild":20348}
  self.env={"GITHUB_RUN_ID":"123","GITHUB_RUN_ATTEMPT":"1","RUNNER_TEMP":str(self.temp),"GITHUB_JOB":"test","RUNNER_NAME":"GitHub Actions 123"}
  self.bind={"policy":m.PREFLIGHT_MODE,"source":self.source,"job":"test","runnerName":self.env["RUNNER_NAME"],"root":str(self.root),"workspace":str(self.ws)}
  self.tools={"powershell":str(fixture("/System32/WindowsPowerShell/v1.0/powershell.exe")),"powershellSha":m.QUALIFIED_POWERSHELL_SHA,"rustc":str(fixture("/fixed/rustc.exe")),"rustcSha":m.QUALIFIED_RUSTC_SHA}
  home=self.root/"fixture-env-probe"/"home"/"AppData"
  self.probe={"actualPowerShellEnvironmentRelay":True,"actualProductRustLauncher":False,"ordinaryRustCompiled":False,"applicationPackage":False,"cargoExecuted":False,"stage":"read-only exact SxS context","knownFolders":{"APPDATA":str(home/"Roaming"),"LOCALAPPDATA":str(home/"Local")},"systemExports":[{"module":"kernelbase.dll","exports":["CompareObjectHandles"],"system32PathVerified":True},{"module":"kernel32.dll","exports":["CreatePipe","GetNamedPipeInfo"],"system32PathVerified":True}],"toolchain":self.tools,"cmdPowerShellPath":self.tools["powershell"],"productGit":m.PRODUCT_RELAY_GIT,"templateSha256":m.PRODUCT_RELAY_TEMPLATE_SHA,"childSourceSha256":m.PRODUCT_RELAY_CHILD_SHA,"compileExit":0,"compileOutputSha256":"a"*64,"receiverExeSha256":"b"*64,"powershellExit":0,"powershellOutputSha256":"c"*64,"powershellDiagnostics":"private native output files, both inherited writer handles closed","assertions":{"binaryInputExact":True,"utf8PathExact":True,"crlfExact":True,"oneBOMRemoved":True,"argumentsExact":True},"sxsContextReadOnly":{"manifestSha256":m.SXS_SHA,"sameNameSibling":True,"imageSha256":"b"*64,"assemblyDependency":"Microsoft.Windows.Common-Controls/6.0.0.0/amd64","probeInput":"exact-sibling-manifest-path","exeLoaderDiscoveryNotYetVerified":True,"createActCtx":True,"queryActCtx":True,"activated":False,"globalChanged":False,"loaderSuccessNotYetVerified":True,"assemblyCount":2,"rootManifestExact":True},"cleanup":{"removed":True}}
  self.receipt_sha="d"*64;self.probe_sha="e"*64;self.consumed_sha="f"*64;self.nonce="1"*32
  self.outputs={"GE_WINDOWS_PREFLIGHT_RECEIPT_SHA":self.receipt_sha,"GE_WINDOWS_PREFLIGHT_PROBE_SHA":self.probe_sha,"GE_WINDOWS_PREFLIGHT_NONCE":self.nonce}
  self.receipt={"binding":self.bind,"nonce":self.nonce,"fixtureEnvProbeSha256":self.probe_sha,"ordinaryFullRun":False,"applicationPackage":False}
 def test_same_job_binding_and_private_root(self):
  with patch.dict(os.environ,self.env,clear=True),patch.object(m,"checked_path",side_effect=lambda p,*a,**kw:P(p)):
   self.assertEqual(m.ordinary_private_root(),self.root)
   self.assertEqual(m.ordinary_preflight_binding(self.root,self.ws,self.source),self.bind)
   with self.assertRaises(ValueError):m.ordinary_preflight_binding(self.root.parent/"foreign",self.ws,self.source)
   for k,v in (("GITHUB_JOB","other"),("RUNNER_NAME",""),("RUNNER_NAME","bad\nname"),("GITHUB_RUN_ID","0"),("GITHUB_RUN_ATTEMPT","other")):
    with patch.dict(os.environ,{k:v}):
     with self.assertRaises(ValueError):m.ordinary_preflight_binding(self.root,self.ws,self.source)
 def test_full_actual_probe_exact_and_negative_receipts(self):
  m.validate_preflight_probe(self.probe,self.root,self.tools)
  no_bom=copy.deepcopy(self.probe);no_bom["assertions"]["oneBOMRemoved"]=False;m.validate_preflight_probe(no_bom,self.root,self.tools)
  for key,value in (("actualPowerShellEnvironmentRelay",False),("ordinaryRustCompiled",True),("actualProductRustLauncher",True),("applicationPackage",True),("cargoExecuted",True),("stage","relay"),("compileExit",False),("powershellExit",1),("receiverExeSha256","0"*64),("productGit","0"*40),("cleanup",{"removed":1}),("toolchain",{}),("knownFolders",{}),("systemExports",[]),("assertions",{}),("sxsContextReadOnly",{}),("failureType","TimeoutExpired")):
   with self.subTest(key=key):
    with self.assertRaises(ValueError):m.validate_preflight_probe({**self.probe,key:value},self.root,self.tools)
  for outer,k,v in (("assertions","binaryInputExact",1),("assertions","utf8PathExact",False),("assertions","crlfExact",False),("assertions","argumentsExact",False),("sxsContextReadOnly","activated",True),("sxsContextReadOnly","loaderSuccessNotYetVerified",False),("sxsContextReadOnly","imageSha256","d"*64),("sxsContextReadOnly","assemblyCount",1),("sxsContextReadOnly","queryActCtx",False),("sxsContextReadOnly","rootManifestExact",False)):
   bad=copy.deepcopy(self.probe);bad[outer][k]=v
   with self.assertRaises(ValueError):m.validate_preflight_probe(bad,self.root,self.tools)
 def test_same_job_receipt_consume_once_and_exact_digest(self):
  records={m.PREFLIGHT_RESULT:self.receipt,m.PREFLIGHT_PROBE:self.probe}
  hashes={m.PREFLIGHT_RESULT:self.receipt_sha,m.PREFLIGHT_PROBE:self.probe_sha,m.PREFLIGHT_CONSUMED:self.consumed_sha}
  def pinned(path,digest):
   self.assertEqual(digest,hashes[path.name]);return records[path.name]
  def write(path,row):
   self.assertNotIn(path.name,records);records[path.name]=row
  with patch.dict(os.environ,self.outputs,clear=True),patch.object(m,"ordinary_preflight_binding",return_value=self.bind),patch.object(P,"iterdir",side_effect=lambda:[self.root/n for n in records]),patch.object(m,"bounded_preflight_json",side_effect=pinned),patch.object(m,"checked_path",side_effect=lambda p,*a,**kw:P(p)),patch.object(m,"file_sha",side_effect=lambda p:hashes[p.name]),patch.object(m,"write",side_effect=write) as saved:
   proof=m.consume_ordinary_preflight(self.root,self.ws,self.source,self.tools)
   self.assertEqual(proof["consumedSha256"],self.consumed_sha);saved.assert_called_once()
   m.verify_consumed_preflight(self.root,self.ws,self.source,proof)
   with self.assertRaises(ValueError):m.consume_ordinary_preflight(self.root,self.ws,self.source,self.tools)
   self.assertEqual(saved.call_count,1)
   records[m.PREFLIGHT_RESULT]={**self.receipt,"nonce":"2"*32}
   with self.assertRaises(ValueError):m.verify_consumed_preflight(self.root,self.ws,self.source,proof)
 def test_foreign_stale_tampered_or_incomplete_handoff_never_consumed(self):
  names=[self.root/m.PREFLIGHT_PROBE,self.root/m.PREFLIGHT_RESULT]
  def run(row,outputs,files=names,probe=None):
   def read(path,digest):
    if path.name==m.PREFLIGHT_RESULT:return row
    if path.name==m.PREFLIGHT_PROBE:return self.probe if probe is None else probe
    raise AssertionError("unexpected read")
   with patch.dict(os.environ,outputs,clear=True),patch.object(m,"ordinary_preflight_binding",return_value=self.bind),patch.object(P,"iterdir",return_value=files),patch.object(m,"bounded_preflight_json",side_effect=read),patch.object(m,"write") as saved:
    with self.assertRaises(ValueError):m.consume_ordinary_preflight(self.root,self.ws,self.source,self.tools)
    saved.assert_not_called()
  for key,value in (("runnerName","other"),("job","other"),("root",str(self.root.parent)),("workspace",str(self.ws.parent)),("source",{**self.source,"run":"124"}),("source",{**self.source,"attempt":"2"}),("source",{**self.source,"sha":"c"*40}),("source",{**self.source,"tree":"c"*40}),("source",{**self.source,"windowsBuild":20348.0})):
   run({**self.receipt,"binding":{**self.bind,key:value}},self.outputs)
  for key,value in (("nonce","2"*32),("fixtureEnvProbeSha256","a"*64),("ordinaryFullRun",0),("applicationPackage",True)):
   run({**self.receipt,key:value},self.outputs)
  for key in self.outputs:run(self.receipt,{**self.outputs,key:"0"*len(self.outputs[key])})
  run(self.receipt,self.outputs,files=names+[self.root/m.PREFLIGHT_FAILURE])
  run(self.receipt,self.outputs,files=names+[self.root/m.PREFLIGHT_CONSUMED])
  run(self.receipt,self.outputs,probe={**self.probe,"actualPowerShellEnvironmentRelay":False})
  with patch.object(m,"checked_path",return_value=self.root/m.PREFLIGHT_RESULT),patch.object(P,"stat",return_value=types.SimpleNamespace(st_size=30)),patch.object(m,"file_sha",return_value="a"*64):
   with self.assertRaises(ValueError):m.bounded_preflight_json(self.root/m.PREFLIGHT_RESULT,self.receipt_sha)
 def test_early_real_probe_failure_does_not_emit_continuation(self):
  with patch.dict(os.environ,self.env,clear=True),patch.object(m,"source_host",return_value=(self.ws,self.source)),patch.object(m,"ordinary_private_root",return_value=self.root),patch.object(m,"ordinary_preflight_binding",return_value=self.bind),patch.object(P,"mkdir"),patch.object(m,"system_paths",return_value=(fixture("/System32"),fixture("/Git/git.exe"))),patch.object(m,"fixed_fixture_tools",return_value=self.tools),patch.object(m,"fixture_env_probe",side_effect=subprocess.TimeoutExpired(["powershell"],30)) as actual,patch.object(m,"write") as saved,patch.object(m,"ordinary_step_outputs") as outputs:
   with self.assertRaises(subprocess.TimeoutExpired):m.qualified_ordinary_preflight()
   actual.assert_called_once();outputs.assert_not_called();self.assertEqual(saved.call_args.args[0],self.root/m.PREFLIGHT_FAILURE)
 def test_early_success_emits_exact_same_job_outputs(self):
  with patch.dict(os.environ,self.env,clear=True),patch.object(m,"source_host",return_value=(self.ws,self.source)),patch.object(m,"ordinary_private_root",return_value=self.root),patch.object(m,"ordinary_preflight_binding",return_value=self.bind),patch.object(P,"mkdir"),patch.object(P,"iterdir",return_value=[self.root/m.PREFLIGHT_PROBE]),patch.object(m,"system_paths",return_value=(fixture("/System32"),fixture("/Git/git.exe"))),patch.object(m,"fixed_fixture_tools",return_value=self.tools),patch.object(m,"fixture_env_probe") as actual,patch.object(m,"checked_path",side_effect=lambda p,*a,**kw:P(p)),patch.object(m,"file_sha",side_effect=[self.probe_sha,self.receipt_sha]),patch.object(m,"bounded_preflight_json",side_effect=[self.probe,self.receipt]),patch.object(m.uuid,"uuid4",return_value=types.SimpleNamespace(hex=self.nonce)),patch.object(m,"write") as saved,patch.object(m,"ordinary_step_outputs") as outputs:
   m.qualified_ordinary_preflight()
   actual.assert_called_once();saved.assert_called_once_with(self.root/m.PREFLIGHT_RESULT,self.receipt)
   outputs.assert_called_once_with({"receipt_sha":self.receipt_sha,"probe_sha":self.probe_sha,"receipt_nonce":self.nonce})
 def test_after_preflight_failure_never_repeats_probe_or_builds(self):
  with patch.object(m,"source_host",return_value=(self.ws,self.source)),patch.object(m,"ordinary_private_root",return_value=self.root),patch.object(m,"system_paths",return_value=(fixture("/System32"),fixture("/Git/git.exe"))),patch.object(m,"fixed_fixture_tools",return_value=self.tools),patch.object(m,"consume_ordinary_preflight",side_effect=ValueError("bad same-job receipt")) as join,patch.object(m,"fixture_env_probe") as actual,patch.object(m,"shell_link_module") as link,patch.object(m.subprocess,"run") as native:
   with self.assertRaisesRegex(ValueError,"bad same-job receipt"):m.orchestrate(after_preflight=True)
   join.assert_called_once();actual.assert_not_called();link.assert_not_called();native.assert_not_called()
 def test_ordinary_evidence_presence_is_exact_and_absent_is_not_success(self):
  with patch.object(m,"ordinary_private_root",return_value=self.root),patch.object(P,"lstat",side_effect=FileNotFoundError),patch.object(m,"ordinary_step_outputs") as outputs:
   m.ordinary_evidence_present();outputs.assert_called_once_with({"evidence":"false"})
  def exists(path):
   if path in (self.root,self.root/m.PREFLIGHT_FAILURE):return object()
   raise FileNotFoundError
  with patch.object(m,"ordinary_private_root",return_value=self.root),patch.object(P,"lstat",exists),patch.object(m,"checked_path",side_effect=lambda p,*a,**kw:P(p)),patch.object(m,"ordinary_step_outputs") as outputs:
   m.ordinary_evidence_present();outputs.assert_called_once_with({"evidence":"true"})
 def test_exact_workflow_clean_first_order_and_no_repeat(self):
  workflow=(pathlib.Path(__file__).resolve().parent.parent/".github/workflows/rust-tests.yml").read_text(encoding="utf-8")
  names=["Set up Python for exact Windows test loader","Install Rust","Windows ordinary test loader guard (pure tests)","Windows native shell link fixture custody guard (pure tests)","Qualify actual Windows relay before cache and ordinary build","Cache Rust build","Stub frontend dist","Install nextest","Full Windows nextest roster, single build, both partitions","Check exact owned ordinary Windows evidence exists","Retain exact ordinary Windows loader and test evidence"]
  positions=[workflow.index("- name: "+n) for n in names];self.assertEqual(positions,sorted(set(positions)))
  self.assertEqual(workflow.count("pr382-windows-ordinary-nextest-loader.py fixture-preflight-ordinary"),1)
  self.assertEqual(workflow.count("pr382-windows-ordinary-nextest-loader.py orchestrate-after-preflight"),1)
  self.assertNotIn("pr382-windows-ordinary-nextest-loader.py orchestrate\n",workflow)
  self.assertIn("steps.windows_ordinary_preflight.outcome == 'success'",workflow)
  for output in ("receipt_sha","probe_sha","receipt_nonce"):self.assertIn("steps.windows_ordinary_preflight.outputs."+output,workflow)
  self.assertIn(m.PREFLIGHT_RESULT,workflow);self.assertIn(m.PREFLIGHT_CONSUMED,workflow)
if __name__=="__main__":unittest.main()
