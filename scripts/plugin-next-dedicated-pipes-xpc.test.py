import importlib.util,json,pathlib,unittest
D=pathlib.Path(__file__).resolve().parent
def load(name,path):
 s=importlib.util.spec_from_file_location(name,D/path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
scope=load("scope","plugin-next-dedicated-pipes-xpc-scope.py")
runner=load("runner","plugin-next-dedicated-pipes-xpc-run.py")
plan=json.loads((D.parent/scope.PLAN).read_text())
class Test(unittest.TestCase):
 def test_exact_roster(self):
  names=plan["rosters"]["windows"];self.assertEqual(runner.select(plan,names+["unrelated::test"],"windows"),names)
  for bad in (names[:-1],names+[names[0]],names+ [next(iter(plan["prefixFiles"]))+"extra"]):
   with self.assertRaises(ValueError):runner.select(plan,bad,"windows")
 def test_cross_platform(self):
  for platform in ("linux","macos-intel"):
   names=plan["rosters"][platform]
   self.assertEqual(runner.select(plan,names+["unrelated::test"],platform),names)
   with self.assertRaises(ValueError):runner.select(plan,plan["rosters"]["windows"],platform)
  with self.assertRaises(ValueError):runner.select(plan,plan["rosters"]["linux"],"macos-intel")
 def test_result(self):
  names=plan["rosters"]["windows"];text="\n".join("test "+n+" ... ok" for n in names)+"\n\ntest result: ok. 30 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out"
  self.assertEqual(runner.parse_results(text,names)["passed"],30)
  with self.assertRaises(ValueError):runner.parse_results(text.replace(" ... ok"," ... FAILED",1),names)
 def test_source_roster(self):
  def raw(names):return "\n".join("#[test]\nfn "+n+"() {}" for n in names).encode()
  pref=next(p for p in plan["prefixFiles"] if p not in (plan["hostPrefix"],plan["peerPrefix"],plan["notificationPrefix"],plan["profilePrefix"])); child=plan["prefixFiles"][pref]
  files={"src-tauri/src/extensions/broker/worker_provenance.rs":b"#[cfg(windows)]\nmod windows_containment;",child:raw(n[len(pref):] for n in plan["rosters"]["windows"] if n.startswith(pref)),plan["parentFile"]:raw(n[len(plan["parentPrefix"]):] for n in plan["exactParentTests"])}
  files[plan["prefixFiles"][plan["hostPrefix"]]]=raw(n[len(plan["hostPrefix"]):] for n in plan["rosters"]["macos-intel"] if n.startswith(plan["hostPrefix"]))
  files[plan["prefixFiles"][plan["notificationPrefix"]]]=raw(n[len(plan["notificationPrefix"]):] for n in plan["rosters"]["macos-intel"] if n.startswith(plan["notificationPrefix"]))
  files[plan["prefixFiles"][plan["peerPrefix"]]]=raw(n[len(plan["peerPrefix"]):] for n in plan["rosters"]["linux"] if n.startswith(plan["peerPrefix"]))
  files[plan["peerParent"]]=b'#[cfg(all(target_os="linux",any(target_arch="x86_64",target_arch="aarch64")))] mod linux_peer;'
  profile=plan["profilePrefix"]; unix=plan["profileUnixOnly"][0]; files[plan["prefixFiles"][profile]]=raw(n[len(profile):] for n in plan["rosters"]["macos-intel"] if n.startswith(profile) and n!=unix)+b"\n#[cfg(unix)]\n"+raw([unix[len(profile):]])
  self.assertEqual(scope.roster(plan,files.__getitem__,files.__getitem__)["windows"],30)
  for path,value in ((child,files[child]+raw(["extra"])),(plan["parentFile"],b""),("src-tauri/src/extensions/broker/worker_provenance.rs",b"mod windows_containment;")):
   bad={**files,path:value}
   with self.assertRaises(ValueError):scope.roster(plan,bad.__getitem__,files.__getitem__)
 def test_historical_raw_negative(self):
  p=plan["ceHistorical"]
  with self.assertRaises(ValueError):scope.verify_scope_raw(b"wrong",p)
  for platform,row in p["rows"].items():
   with self.assertRaises(ValueError):scope.verify_ce_raw(b"wrong",row,p,platform)
  self.assertEqual(sum(row["passed"] for row in p["rows"].values()),37)
 def test_previous_failed_raw_negative(self):
  with self.assertRaises(ValueError):scope.verify_previous_windows_raw(b"wrong",plan["previousWindowsFailure"])
 def test_seal_rejects_unsealed_and_mutated(self):
  import os,tempfile,hashlib
  from unittest.mock import patch
  with tempfile.TemporaryDirectory() as root,patch.dict(os.environ,{"GITHUB_SHA":"a"*40,"EXPECTED_TREE":"b"*40}):
   d=pathlib.Path(root).resolve()/"image";d.mkdir()
   with self.assertRaises(ValueError):runner.verify_seal_directory(d,plan)
   image=d/"frozen77-libtest.exe";image.write_bytes(b"bounded-test-image")
   meta=d/"image-seal.json";seal={"schema":1,"sourceSha":"a"*40,"sourceTree":"b"*40,"productParent":plan["productParent"],"productTree":plan["productTree"],"previousControl":plan["previousControl"],"sha256":hashlib.sha256(image.read_bytes()).hexdigest(),"bytes":image.stat().st_size,"name":image.name,"compiledName":"gitdesktop_lib-abc123.exe","freshCompile":True,"executed":False,"nativeTestsExecuted":0,"applicationPackage":False,"workerLaunch":False,"productionAuthority":False}
   meta.write_text(json.dumps(seal));self.assertEqual(runner.verify_seal_directory(d,plan),seal)
   image.write_bytes(b"changed")
   with self.assertRaises(ValueError):runner.verify_seal_directory(d,plan)
 def test_event(self):
  ref="refs/heads/"+plan["branch"];h="a"*40
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":ref,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+scope.WORKFLOW+"@"+ref,"GITHUB_SHA":h,"GITHUB_WORKFLOW_SHA":h}
  d={"ref":ref,"inputs":{"profile":"refactor-baseline"},"repository":{"id":1460836179,"owner":{"id":1191872}}};scope.verify_event(e,d,plan)
  for key,value in (("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_REF","refs/heads/master"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_EVENT_NAME","push"),("GITHUB_WORKFLOW_SHA","b"*40)):
   with self.assertRaises(ValueError):scope.verify_event({**e,key:value},d,plan)
  with self.assertRaises(ValueError):scope.verify_event(e,{**d,"inputs":{"profile":"daily"}},plan)
if __name__=="__main__":unittest.main()
