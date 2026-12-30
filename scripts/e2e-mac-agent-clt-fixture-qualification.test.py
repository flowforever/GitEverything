import importlib.util,pathlib,stat,struct,types,unittest
from unittest.mock import patch
P=pathlib.Path
def load(name):
 p=P(__file__).with_name(name+".py");s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
c=load("e2e-mac-agent-clt-inventory")
f=load("e2e-mac-agent-clt-fixture")
class Tests(unittest.TestCase):
 def test_exact_receipt(self):
  raw=("package-id: "+c.PKG+"\nversion: "+c.VERSION+"\nvolume: /\nlocation: /\ninstall-time: 123\n").encode()
  self.assertEqual(c.receipt(raw)["version"],c.VERSION)
  for bad in (raw.replace(c.VERSION.encode(),b"26.7"),raw.replace(b"location: /",b"location: /tmp"),raw+b"version: x\n",raw.replace(b"install-time: 123",b"install-time: 0"),raw.replace(c.PKG.encode(),b"foreign")):
   with self.assertRaises(ValueError):c.receipt(bad)
 def test_root_ownership_and_effective_access(self):
  a=lambda mode,uid=0:types.SimpleNamespace(st_mode=mode,st_uid=uid)
  self.assertTrue(c.safe_meta(a(stat.S_IFDIR|0o755),False))
  self.assertTrue(c.safe_meta(a(stat.S_IFLNK|0o777),False,True))
  for mode,uid,w,link in ((stat.S_IFREG|0o755,501,False,False),(stat.S_IFREG|0o775,0,False,False),(stat.S_IFDIR|0o755,0,True,False),(stat.S_IFIFO|0o444,0,False,False),(stat.S_IFLNK|0o777,501,False,True)):
   self.assertFalse(c.safe_meta(a(mode,uid),w,link))
 def test_acl_denies_only(self):
  raw=b"drwxr-xr-x+ 5 root wheel 160 Dec 15 00:00 /Library\n 0: group:everyone deny delete\n-rwxr-xr-x 1 root wheel 500 Dec 15 00:00 /Library/x\n"
  self.assertEqual(c.acl_rows(raw,2),["0: group:everyone deny delete"])
  for bad in (raw.replace(b"deny delete",b"allow delete"),raw.replace(b"0: group",b"2: group"),raw.replace(b" 0: group:everyone deny delete\n",b""),raw+b"unknown\n"):
   with self.assertRaises(ValueError):c.acl_rows(bad,2)
  with self.assertRaises(ValueError):c.acl_rows(raw,3)
 def test_image_scope(self):
  env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"macOS","RUNNER_ARCH":"X64","ImageVersion":c.IMAGE,"GITHUB_RUN_ATTEMPT":"1","GITHUB_SHA":"a"*40,"GITHUB_RUN_ID":"42"}
  c.host(env)
  for key,value in (("ImageVersion","different"),("RUNNER_ARCH","ARM64"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_SHA","x"*40),("GITHUB_RUN_ID","0")):
   with self.assertRaises(ValueError):c.host({**env,key:value})
 def test_macho_runtime_not_static(self):
  def thin(kind):return b"\xcf\xfa\xed\xfe"+b"\0"*8+struct.pack("<I",kind)+b"\0"*16
  check=lambda raw:c.macho_kind(lambda n,o:raw[o:o+n],len(raw))
  self.assertEqual(check(thin(2)),"macho");self.assertEqual(check(thin(1)),"non-runtime-macho")
  self.assertEqual(check(b"plain text"),"file")
  fat=b"\xca\xfe\xba\xbe"+struct.pack(">I",1)+struct.pack(">IIIII",7,3,28,32,0)+thin(6)
  self.assertEqual(check(fat),"macho")
  archive=b"\xca\xfe\xba\xbe"+struct.pack(">I",1)+struct.pack(">IIIII",7,3,28,32,0)+b"!<arch>\n"+b"\0"*24
  self.assertEqual(check(archive),"non-runtime-macho")
  for bad in (thin(99),fat[:-1],fat[:16]+struct.pack(">I",2)+fat[20:]):
   with self.assertRaises(ValueError):check(bad)
 def test_read_macho_load_commands_no_tool(self):
  def command(cmd,value,minimum):
   raw=value.encode()+bytes([0]);size=(minimum+len(raw)+7)//8*8
   return struct.pack("<III",cmd,size,minimum)+bytes(minimum-12)+raw+bytes(size-minimum-len(raw))
  def binary(commands,typ=2):
   body=b"".join(commands)
   return b"\xcf\xfa\xed\xfe"+struct.pack("<7I",c.CPU_X86_64,3,typ,len(commands),len(body),0,0)+body
  check=lambda raw:c.macho_loads(lambda n,o:raw[o:o+n],len(raw))
  loader=command(0xe,"/usr/lib/dyld",12);lib=command(0xc,"@rpath/libSwift.dylib",24);rpath=command(0x8000001c,"@loader_path/../lib",12)
  self.assertEqual(check(binary([loader,lib,rpath])),{"type":2,"loads":["@rpath/libSwift.dylib"],"rpaths":["@loader_path/../lib"],"dyld":["/usr/lib/dyld"]})
  for bad in (binary([command(0xe,"/tmp/dyld",12),lib]),binary([loader,lib,command(0x27,"DYLD_INSERT_LIBRARIES=/tmp/evil",12)]),binary([loader,lib])[:-1],binary([lib])):
   with self.assertRaises(ValueError):check(bad)
 def test_linked_paths_actual_executable_and_recursive_closure(self):
  main=c.CLT/"usr/bin/swiftc";libroot=c.CLT/"usr/lib";dylib=libroot/"libSwift.dylib";systemlib=P("/usr/lib/libSystem.B.dylib")
  closure={main:(main,"macho"),libroot:(libroot,"directory"),dylib:(dylib,"macho")}
  rows={main:{"type":2,"loads":["@rpath/libSwift.dylib"],"rpaths":["@loader_path/../lib"],"dyld":["/usr/lib/dyld"]},dylib:{"type":6,"loads":[str(systemlib)],"rpaths":[],"dyld":[]}}
  system=lambda p,d=False:p in (P("/usr/lib/dyld"),systemlib) and not d
  with patch.object(P,"exists",lambda self:self in closure),patch.object(P,"is_symlink",lambda self:False),patch.object(P,"resolve",lambda self,strict=False:self):
   self.assertEqual(len(c.linked_closure(main,closure,system,rows.__getitem__)),2)
   with self.assertRaises(ValueError):c.linked_closure(main,closure,system,lambda p:rows[p] if p==main else {**rows[p],"loads":["/tmp/untrusted.dylib"]})
   fixture=P("/Users/runner/work/_temp/ge-signed-mac-delivery.xyz/bin/codex")
   with self.assertRaises(ValueError):c.linked_closure(fixture,{},system,lambda p:{"type":2,"loads":["@executable_path/../../../../../usr/lib/libSystem.B.dylib"],"rpaths":[],"dyld":["/usr/lib/dyld"]})
   dup=main.parent/"libSwift.dylib";dirs={**closure,main.parent:(main.parent,"directory")}
  with patch.object(P,"exists",lambda self:self in dirs or self==dup),patch.object(P,"is_symlink",lambda self:False),patch.object(P,"resolve",lambda self,strict=False:self):
   with self.assertRaises(ValueError):c.linked_closure(main,dirs,system,lambda p:{**rows[p],"rpaths":["@loader_path","@loader_path/../lib"]} if p==main else rows[p])
  with patch.object(P,"exists",lambda self:self in dirs or self==dup),patch.object(P,"is_symlink",lambda self:False),patch.object(P,"resolve",lambda self,strict=False:self):
   with self.assertRaises(ValueError):c.linked_closure(main,{**dirs,dup:(dup,"macho")},system,lambda p:{**rows[p],"rpaths":["@loader_path","@loader_path/../lib"]} if p==main else rows[p])
 def test_plugin_loader_anchors_actual_frontend_and_external(self):
  front=c.CLT/"usr/bin/swift-frontend";external=c.CLT/"usr/bin/swift-plugin-server";plug=c.PLUGIN_ROOT/"libBuiltin.dylib";lib=c.CLT/"usr/lib/libPluginDep.dylib"
  closure={front:(front,"macho"),external:(external,"macho"),plug:(plug,"macho"),lib:(lib,"macho"),lib.parent:(lib.parent,"directory")}
  syslib=P("/usr/lib/libSystem.B.dylib")
  rows={front:{"type":2,"loads":[str(syslib)],"rpaths":["@executable_path/../lib"],"dyld":["/usr/lib/dyld"]},external:{"type":2,"loads":[str(syslib)],"rpaths":["@executable_path/../lib"],"dyld":["/usr/lib/dyld"]},plug:{"type":6,"loads":["@rpath/libPluginDep.dylib"],"rpaths":[],"dyld":[]},lib:{"type":6,"loads":[str(syslib)],"rpaths":[],"dyld":[]}}
  system=lambda p,d=False:p==syslib and not d
  with patch.object(P,"exists",lambda self:self in closure),patch.object(P,"is_symlink",lambda self:False),patch.object(P,"resolve",lambda self,strict=False:self):
   self.assertEqual(c.linked_closure(plug,closure,system,rows.__getitem__,front),c.linked_closure(plug,closure,system,rows.__getitem__,external))
   bad={**rows,external:{**rows[external],"rpaths":[]}}
   with self.assertRaises(ValueError):c.linked_closure(plug,closure,system,bad.__getitem__,external)
 def test_driver_programs_and_args_exact(self):
  b=c.CLT/"usr/bin";approved={str(b/x):str(b/x) for x in ("swift-frontend","clang","ld")}
  root=P("/private/tmp/ge-fixture");src=P("/checkout/fixture.swift");header=P("/checkout/fixture.h");sdk=c.CLT/"SDKs/MacOSX26.5.sdk";exe=root/"bin/codex"
  raw=(str(b/"swift-frontend")+" -c "+str(src)+" -import-objc-header "+str(header)+" -sdk "+str(sdk)+" -o "+str(root/"file.o")+"\n"+str(b/"clang")+" --ld-path="+str(b/"ld")+" "+str(root/"file.o")+" -o "+str(exe)+"\n").encode()
  plugins={"searchDirs":{str(c.OPTIONAL_PLUGIN_ROOT):"absent"},"inProcessServer":None,"externalServer":None}
  args=(approved,root,src,header,str(sdk),exe,lambda p,d=False:False,plugins)
  with patch.object(P,"resolve",lambda self,strict=False:self):
   self.assertEqual(f.jobs(raw,*args),["swift-frontend","clang"])
   for bad in (raw.replace(str(b/"clang").encode(),b"/usr/bin/clang"),raw.replace(b"--ld-path=",b"--bad="),raw.replace(str(b/"swift-frontend").encode(),b"/tmp/frontend"),raw.splitlines()[0],raw.replace(b" -c ",b" -load-plugin-library /tmp/untrusted-plugin.dylib -c "),raw.replace(b" -c ",b" -resource-dir /tmp/evil -c "),raw.replace(b" --ld-path=",b" --ld-path=/tmp/evil --ld-path="),raw.replace(b" --ld-path=",b" @/tmp/evil-response --ld-path=")):
    with self.assertRaises(ValueError):f.jobs(bad,*args)
   with patch.object(P,"exists",lambda self:False),patch.object(P,"is_symlink",lambda self:False):
    safe=raw.replace(b" -c ",(" -plugin-path "+str(c.OPTIONAL_PLUGIN_ROOT)+" -c ").encode())
    self.assertEqual(f.jobs(safe,*args),["swift-frontend","clang"])
    for bad in (safe.replace(str(c.OPTIONAL_PLUGIN_ROOT).encode(),b"/tmp/evil"),raw.replace(b" -c ",b" -in-process-plugin-server-path /tmp/evil.dylib -c "),raw.replace(b" -c ",(" -external-plugin-path "+str(c.OPTIONAL_PLUGIN_ROOT)+"#/tmp/evil -c ").encode())):
     with self.assertRaises(ValueError):f.jobs(bad,*args)
   with patch.object(P,"exists",lambda self:True),patch.object(P,"is_symlink",lambda self:False):
    with self.assertRaises(ValueError):f.jobs(safe,*args)
 def test_explicit_scope_job_os(self):
  q=load("e2e-mac-agent-clt-fixture-qualification-scope")
  env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":q.REPO,"GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":q.REF,"GITHUB_REF_NAME":q.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":q.REPO+"/"+q.WORKFLOW+"@"+q.REF,"GITHUB_SHA":"a"*40,"GITHUB_WORKFLOW_SHA":"a"*40,"GITHUB_RUN_ID":"42","GITHUB_RUN_ATTEMPT":"1","RUNNER_ARCH":"X64","RUNNER_OS":"Linux","GITHUB_JOB":"scope"}
  event={"ref":q.BRANCH,"repository":{"id":1460836179,"full_name":q.REPO,"owner":{"id":1191872}},"inputs":{"profile":"daily"}}
  q.verify_env(env,event);q.verify_env({**env,"GITHUB_JOB":"fixture","RUNNER_OS":"macOS"},event)
  for bad in ({**env,"GITHUB_JOB":"fixture"},{**env,"RUNNER_OS":"macOS"},{**env,"GITHUB_RUN_ATTEMPT":"2"},{**env,"GITHUB_JOB":"aggregate"}):
   with self.assertRaises(ValueError):q.verify_env(bad,event)
 def test_inventory_actual_flow_with_exact_private_transport_mocks(self):
  from contextlib import ExitStack
  import hashlib
  root=c.CLT;usr=root/"usr";bins=usr/"bin";libs=usr/"lib";sdks=root/"SDKs";sdk=sdks/"MacOSX26.5.sdk";alias=sdks/"MacOSX.sdk";lib=libs/"libSwift.dylib";header=sdk/"fixture.h"
  dirs=set(root.parents)|{root,usr,bins,libs,sdks,sdk}
  regular={bins/n for n in c.TOOLS}|{lib,header,P("/usr/sbin/pkgutil"),P("/usr/bin/codesign"),P("/bin/ls"),P("/usr/bin/sw_vers")}
  allpaths=dirs|regular|{alias};ids={p:i+1 for i,p in enumerate(sorted(allpaths))}
  def st(p):
   if p not in allpaths:raise FileNotFoundError(str(p))
   mode=stat.S_IFDIR|0o755 if p in dirs else stat.S_IFLNK|0o777 if p==alias else stat.S_IFREG|0o755
   return types.SimpleNamespace(st_dev=1,st_ino=ids[p],st_mode=mode,st_uid=0,st_gid=0,st_nlink=1,st_size=8,st_ctime_ns=10,st_mtime_ns=20)
  def resolve(p,strict=False):
   if p==alias:return sdk
   if strict and p not in allpaths:raise FileNotFoundError(str(p))
   return p
  def held(p,limit):
   return hashlib.sha256(str(p).encode()).hexdigest(),c.meta(st(p)),"file" if p==header else "macho"
  calls=[]
  receipt=("package-id: "+c.PKG+"\nversion: "+c.VERSION+"\nvolume: /\nlocation: /\ninstall-time: 123\n").encode()
  def transport(args,env,timeout,max_bytes=8*1024*1024):
   tool=str(args[0]);calls.append((tool,tuple(map(str,args))))
   if tool=="/usr/bin/sw_vers":return (c.OS_BUILD+"\n").encode(),b""
   if tool=="/usr/sbin/pkgutil":return receipt,b""
   if tool=="/usr/bin/codesign":return b"",b""
   if tool=="/bin/ls":return b"".join(b"-rwxr-xr-x 1 root wheel 8 Dec 15 00:00 path\n" for _ in args[2:]),b""
   raise AssertionError(tool)
  system=lambda p,d=False:p in (P("/usr/lib/dyld"),P("/usr/lib/libSystem.B.dylib")) and not d
  env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"macOS","RUNNER_ARCH":"X64","ImageVersion":c.IMAGE,"GITHUB_RUN_ATTEMPT":"1","GITHUB_SHA":"a"*40,"GITHUB_RUN_ID":"42"}
  with ExitStack() as stack:
   for name,val in (("lstat",st),("stat",st),("resolve",resolve),("exists",lambda p:p in allpaths),("is_symlink",lambda p:p==alias),("iterdir",lambda p:iter(x for x in allpaths if x.parent==p and x!=p))):
    stack.enter_context(patch.object(P,name,val))
   stack.enter_context(patch.object(c.os,"access",lambda p,flag:flag==c.os.X_OK))
   stack.enter_context(patch.object(c.os,"readlink",lambda p:"MacOSX26.5.sdk"))
   for getter in ("getuid","geteuid","getgid","getegid"):stack.enter_context(patch.object(c.os,getter,lambda:501))
   stack.enter_context(patch.object(c,"held",held));stack.enter_context(patch.object(c,"run",transport));stack.enter_context(patch.object(c,"system_trust",lambda env:({"authenticatedRoot":True,"sealedRoot":True,"dyldCacheUUID":"1"*32},system)))
   stack.enter_context(patch.object(c,"read_loads",lambda p,root_owned:{"type":2,"loads":["/usr/lib/libSystem.B.dylib"],"rpaths":[],"dyld":["/usr/lib/dyld"]}))
   result=c.inventory(P("/private/home"),env)
  self.assertTrue(result["platformTrust"]["sealedRoot"]);self.assertTrue(result["packageReceiptIsVersionMetadataOnly"]);self.assertFalse(result["compilerExecuted"])
  self.assertIn("/bin/ls",[x[0] for x in calls]);self.assertEqual({x[1][-1] for x in calls if x[0]=="/usr/bin/codesign"},{str(bins/n) for n in c.TOOLS});self.assertEqual(set(result["compiler"]),set(c.TOOLS));self.assertEqual(set(result["plugins"]["searchDirs"].values()),{"absent"})
 def test_fixture_preflight_still_strict(self):
  d="a"*64;r={"pid":42,"ppid":7,"pgid":42,"startSeconds":"1234","startMicroseconds":"3","executableExact":True,"fixtureSha256":d,"preflightOnly":True}
  f.check_preflight(r,42,7,d)
  for bad in ({**r,"preflightOnly":False},{**r,"fixtureSha256":"b"*64},{**r,"ppid":8}):
   with self.assertRaises(ValueError):f.check_preflight(bad,42,7,d)
if __name__=="__main__":unittest.main()
