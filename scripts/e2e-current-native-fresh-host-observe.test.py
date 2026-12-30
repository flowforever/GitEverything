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

 def test_actual_labeled_mapping_bound_to_preflight(self):
  app={"path":"/fixture/gitdesktop","inode":11,"sha256":"a"*64}
  dep={"path":"/usr/lib/x.so","inode":22,"sha256":"b"*64,"package":"x:amd64","version":"1"}
  other={"path":"/usr/lib/y.so","inode":33,"sha256":"c"*64}
  pre={"programs":{"app":{"executable":app,"resolved":{"libx.so":dep}}}}
  process={"exe":app["path"]}
  observed={"/fixture/gitdesktop":app,"/lib/x.so":dep,"/usr/lib/x.so":dep,"/usr/lib/y.so":other}
  M.bind_preflight(process,"app",observed,pre)
  for bad in ({"/lib/x.so":dep},{**observed,"/fixture/gitdesktop":{**app,"inode":99}},{**observed,"/lib/x.so":{**dep,"sha256":"f"*64}},{"/fixture/gitdesktop":app,"/lib/x.so":{**dep,"version":"2"}}):
   with self.assertRaises(ValueError):M.bind_preflight(process,"app",bad,pre)
  with self.assertRaises(ValueError):M.bind_preflight({"exe":"/fixture/other"},"app",observed,pre)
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
 def test_loader_grammar(self):
  good=" linux-vdso.so.1 (0x123a)\n libc.so.6 => /lib/x86_64-linux-gnu/libc.so.6 (0xabcd)\n /lib64/ld-linux-x86-64.so.2 (0xabc)\n"
  self.assertEqual(set(M.parse_loader(good)),{"libc.so.6","ld-linux-x86-64.so.2"})
  for bad in (good+"libfoo => not found\n",good+"libc.so.6 => /tmp/bad (0xa)\n","statically linked\n",good+"arbitrary diagnostic\n"):
   with self.assertRaises(ValueError):M.parse_loader(bad)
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
