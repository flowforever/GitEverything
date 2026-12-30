import importlib.util,unittest
from pathlib import Path
from unittest.mock import patch
P=Path(__file__).with_name("e2e-current-native-fresh-host-observe.py")
S=importlib.util.spec_from_file_location("observe",P);M=importlib.util.module_from_spec(S);S.loader.exec_module(M)
class ObserveTests(unittest.TestCase):
 def test_actual_namespace_scrub_and_observer_arch_gate(self):
  ns=importlib.util.spec_from_file_location("namespace",P.with_name("e2e-native-network-namespace.py"));N=importlib.util.module_from_spec(ns);ns.loader.exec_module(N)
  root=Path("/runner-temp/ge-native-e2e.ABC123");out=Path("/runner-temp/ge-native-e2e.XYZ789")
  e={"GITHUB_ACTIONS":"true","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":N.REPO,"GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_REF":N.CURRENT_BRANCH,"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_RUN_ATTEMPT":"1","GITHUB_SHA":"a"*40,"GITHUB_RUN_ID":"123","GITHUB_WORKSPACE":"/workspace","GE_NATIVE_SCENARIO":"current-app008","GE_CURRENT_FORWARD_ROW":"app008","RUNNER_TEMP":"/runner-temp","GE_NATIVE_DIR":str(root),"GE_NATIVE_REPO":str(root/"home/FixtureCheckout"),"GE_E2E_OUTPUT_DIR":str(out),"GE_NATIVE_BIN":str(root/"gitdesktop"),"GE_NATIVE_DRIVER":str(root/"tauri-driver"),"GH_TOKEN":"not-propagated","LD_PRELOAD":"not-propagated"}
  class F:
   def stat(self):return type("S",(),{"st_nlink":1,"st_size":2379664})()
   def read_bytes(self):return b"fixture"
   def __eq__(self,other):return other==root/"tauri-driver"
  with patch.object(N,"owned_path",return_value=F()),patch.object(N.hashlib,"sha256",return_value=type("H",(),{"hexdigest":lambda self:N.DRIVER_SHA})()):
   N.hosted_guard(e,1001,1001)
   for bad in (None,"ARM64","x64"):
    wrong={**e,"RUNNER_ARCH":bad}
    with self.assertRaises(ValueError):N.hosted_guard(wrong,1001,1001)
    with self.assertRaises(ValueError):N.child_env(wrong,root,1001,"runner",N.BASE_PATH)
  scrub=N.child_env(e,root,1001,"runner",N.BASE_PATH)
  self.assertEqual(scrub["RUNNER_ARCH"],"X64");self.assertNotIn("GH_TOKEN",scrub);self.assertNotIn("LD_PRELOAD",scrub)
  class St:st_mode=0o40700;st_uid=1001
  with patch.object(M.P,"resolve",lambda self,strict=True:self),patch.object(M.P,"lstat",return_value=St()),patch.object(M.os,"getuid",return_value=1001):
   current={**scrub,"GE_NATIVE_NETWORK_ISOLATED":"1"}
   with patch.dict(M.os.environ,current,clear=True):self.assertEqual(M.private_scope(inside=True),(root,out))
   for bad in (None,"ARM64","x64"):
    wrong=dict(current)
    if bad is None:wrong.pop("RUNNER_ARCH")
    else:wrong["RUNNER_ARCH"]=bad
    with patch.dict(M.os.environ,wrong,clear=True),self.assertRaises(ValueError):M.private_scope(inside=True)

 def test_actual_app_driver_executable_bound_without_maps(self):
  item={"pid":123,"start":"11","net":"net:[1]","mount":"mnt:[2]","exe":"/fixture/gitdesktop","ppid":1}
  app={"path":item["exe"],"device":11,"inode":22,"sha256":"a"*64}
  pre={"programs":{"app":{"executable":app}}}
  class St:st_dev=11;st_ino=22
  with patch.object(M,"file_pin",return_value=app),patch.object(M.P,"stat",return_value=St()),patch.object(M,"proc_info",return_value={**item,"ppid":2}):
   self.assertEqual(M.actual_executable(item,"app",Path("/fixture"),pre),app)
   with self.assertRaises(M.RuntimeIsolationError):M.actual_executable({**item,"exe":"/fixture/other"},"app",Path("/fixture"),pre)
   St.st_ino=99
   with self.assertRaises(M.RuntimeIsolationError):M.actual_executable(item,"app",Path("/fixture"),pre)
  with patch.object(M,"file_pin",return_value={**app,"sha256":"b"*64}),patch.object(M.P,"stat",return_value=St()),patch.object(M,"proc_info",return_value=item):
   with self.assertRaises(M.RuntimeIsolationError):M.actual_executable(item,"app",Path("/fixture"),pre)
 def test_optional_maps_unavailable_reported_not_business_failure(self):
  item={"pid":123,"start":"11","net":"net:[1]","mount":"mnt:[2]","exe":"/fixture/gitdesktop","ppid":1}
  for error in (PermissionError("private maps"),FileNotFoundError("transient")):
   with patch.object(M.P,"read_text",side_effect=error):
    row=M.optional_maps(item,"app");self.assertFalse(row["mapsRecorded"]);self.assertFalse(row["moduleAttributionVerified"]);self.assertNotIn("private maps",str(row))
  with patch.object(M.P,"read_text",return_value="malformed ancillary maps"):
   self.assertFalse(M.optional_maps(item,"app")["mapsRecorded"])
  with patch.object(M.P,"read_text",return_value="001000-002000 r-xp 00000000 08:01 321 /usr/lib/x.so\n"),patch.object(M,"proc_info",return_value=item):
   row=M.optional_maps(item,"app");self.assertTrue(row["mapsRecorded"]);self.assertFalse(row["moduleAttributionVerified"])
  for k,v in (("start","12"),("net","net:[3]"),("mount","mnt:[4]"),("exe","/fixture/other"),("pid",124)):
   with patch.object(M.P,"read_text",return_value="001000-002000 r-xp 00000000 08:01 321 /usr/lib/x.so\n"),patch.object(M,"proc_info",return_value={**item,k:v}):
    with self.assertRaises(M.RuntimeIsolationError):M.optional_maps(item,"app")
  with patch.object(M.P,"read_text",return_value="001000-002000 r-xp 00000000 08:01 321 /usr/lib/x.so\n"),patch.object(M,"proc_info",side_effect=M.RuntimeIsolationError("foreign runtime process refused")):
   with self.assertRaises(M.RuntimeIsolationError):M.optional_maps(item,"driver")
  with patch.object(M.P,"read_text",return_value="001000-002000 r-xp 00000000 08:01 321 /usr/lib/x.so\n"),patch.object(M,"proc_info",return_value={**item,"net":"net:[3]"}):
   with self.assertRaises(M.RuntimeIsolationError):M.optional_maps(item,"WebKitWebProcess")
  with patch.object(M.P,"read_text",return_value="001000-002000 r-xp 00000000 08:01 321 /usr/lib/x.so\n"),patch.object(M,"proc_info",return_value={**item,"ppid":2}):
   self.assertTrue(M.optional_maps(item,"app")["mapsRecorded"])
 def test_exact_readelf(self):
  good=" [Requesting program interpreter: /lib64/ld-linux-x86-64.so.2]\n  (NEEDED) Shared library: [libc.so.6]\n"
  self.assertEqual(M.parse_readelf(good),(["libc.so.6"],[]))
  for bad in (good.replace("/lib64/ld-linux-x86-64.so.2","/tmp/evil"),good.replace("libc.so.6","../bad"),good+good):
   with self.assertRaises(ValueError):M.parse_readelf(bad)
 def test_exact_actual_elf_and_safe_system_search(self):
  for label,needed in M.EXACT_NEEDED.items():
   self.assertEqual(M.qualify_search(label,"/not-read",needed,[]),[])
   for wrong,search in ((needed[:-1],[]),(needed,["/usr/lib"])):
    with self.assertRaises(ValueError):M.qualify_search(label,"/not-read",wrong,search)
  with patch.object(M,"trusted_system",return_value=Path("/usr/lib/webkit2gtk/WebKitWebProcess")),patch.object(M,"trusted_system_dir",side_effect=lambda p:str(p)):
   self.assertEqual(M.qualify_search("WebKitWebProcess","/usr/lib/webkit2gtk/WebKitWebProcess",["libc.so.6"],["$ORIGIN","/usr/lib/x86_64-linux-gnu"]),["/usr/lib/webkit2gtk","/usr/lib/x86_64-linux-gnu"])
   for bad in ("relative","$ORIGIN/../tmp","$LIB","/tmp/x"):
    if bad=="/tmp/x":continue # real trusted_system_dir negative below
    with self.assertRaises(ValueError):M.qualify_search("WebKitWebProcess","/usr/lib/webkit2gtk/WebKitWebProcess",["libc.so.6"],[bad])
  with self.assertRaises(ValueError):M.trusted_system_dir("/tmp")
 def test_standard_loader_success_accepts_benign_ancillary_output(self):
  good=b" linux-vdso.so.1 (0x123a)\n libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0xabcd)\n /lib64/ld-linux-x86-64.so.2 (0xabc)\n"
  for out,err in ((good,b""),(good.replace(b"/lib64/ld-linux-x86-64.so.2 (",b"/lib64/ld-linux-x86-64.so.2 => /usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2 ("),b""),(good+b"unparsed benign diagnostic (extra formatting)\n",b"benign ancillary warning"),(b"  new formatting\xff\n",b"")):
   row=M.loader_output(0,out,err,"list");self.assertTrue(row["qualified"]);self.assertEqual(row["stdout"]["bytes"],len(out));self.assertEqual(row["stdout"]["sha256"],M.sha(out));self.assertEqual(row["stderr"]["bytes"],len(err))
  self.assertTrue(M.loader_output(0,b"",b"","verify")["qualified"])
  for code,out,err in ((1,good,b""),(0,b"",b""),(0,good+b"libx.so => not found\n",b""),(0,good,b"undefined symbol: x"),(0,good,b"No such file or directory"),(0,good,b"unresolved dependency")):
   self.assertFalse(M.loader_output(code,out,err,"list")["qualified"])
  with self.assertRaises(ValueError):M.loader_output(0,b"x"*(256*1024+1),b"","list")
 def test_loader_command_uses_only_clean_fixed_environment(self):
  class Result:returncode=0;stdout=b"benign output";stderr=b""
  with patch.object(M.subprocess,"run",return_value=Result()) as run:
   self.assertTrue(M.loader_command("/usr/lib/ld-linux-x86-64.so.2","list","/fixture/app",Path("/fixture"))["qualified"])
   args,kw=run.call_args
   self.assertEqual(args[0],["/usr/lib/ld-linux-x86-64.so.2","--list","/fixture/app"])
   self.assertEqual(kw["env"],{"PATH":"/usr/bin:/bin","LANG":"C","LC_ALL":"C","HOME":"/fixture/home"})
 def test_owned_maps(self):
  good="001000-002000 r-xp 00000000 08:01 321 /usr/lib/x86_64-linux-gnu/libc.so.6\n003000-004000 r--p 00000000 08:01 321 /usr/lib/x86_64-linux-gnu/libc.so.6\n005000-006000 rwxp 00000000 00:00 0 [anon:WebKit JIT]\n007000-008000 r-xp 00000000 00:00 0 [vdso]\n"
  p,a=M.parse_maps(good);self.assertEqual(p,{"/usr/lib/x86_64-linux-gnu/libc.so.6":(8,1,321)});self.assertEqual(a,2)
  for bad in (good.replace("libc.so.6\n","libc.so.6 (deleted)\n"),good+"009000-00a000 r-xp 00000000 00:00 0 /memfd:unknown (deleted)\n",good+"009000-00a000 r-xp 00000000 08:01 555 /usr/lib/x86_64-linux-gnu/libc.so.6\n","invalid"):
   with self.assertRaises(ValueError):M.parse_maps(bad)
 def test_pid_and_path_guard(self):
  self.assertEqual(M.pidnum("123"),123)
  for x in ("0","001","1e3","-1",123,"999999999999"):
   with self.assertRaises(ValueError):M.pidnum(x)
  for x in ("relative","/usr/lib/../tmp/x","/tmp/with space","/tmp/x"):
   with self.assertRaises(ValueError):
    (M.trusted_system(x) if x=="/tmp/x" else M.path_safe(x))
 def test_current_namespace_ownership_fail_before_descendant_query(self):
  a={"pid":1,"net":"net:[other]","mount":"mnt:[other]"};d={"pid":2,"net":"net:[self]","mount":"mnt:[self]"}
  with patch.object(M.os,"readlink",side_effect=["net:[self]","mnt:[self]"]),patch.object(M,"owned_children") as children:
   with self.assertRaises(ValueError):M.discover(a,d,{})
   children.assert_not_called()
 def test_cache_identity_changes_rejected(self):
  class S:st_dev=1;st_ino=2;st_size=3;st_mode=0o100644;st_ctime_ns=4;st_mtime_ns=5
  root=Path("/fixture")
  with patch.object(M,"trusted_system",return_value=Path("/usr/lib/x.so")),patch.object(M.P,"lstat",return_value=S()):
   cache={"/usr/lib/x.so":{"device":1,"inode":2,"size":3,"mode":0o644,"ctimeNs":4,"mtimeNs":5}}
   self.assertEqual(M.system_module("/usr/lib/x.so",root,cache),cache["/usr/lib/x.so"])
   cache["/usr/lib/x.so"]["mtimeNs"]=99
   with self.assertRaises(ValueError):M.system_module("/usr/lib/x.so",root,cache)
if __name__=="__main__":unittest.main()
