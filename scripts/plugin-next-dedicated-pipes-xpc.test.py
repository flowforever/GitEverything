import importlib.util,json,pathlib,unittest
D=pathlib.Path(__file__).resolve().parent
def load(name,path):
 s=importlib.util.spec_from_file_location(name,D/path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
scope=load("scope","plugin-next-dedicated-pipes-xpc-scope.py")
runner=load("runner","plugin-next-dedicated-pipes-xpc-run.py")
plan=json.loads((D.parent/scope.PLAN).read_text())
class Test(unittest.TestCase):
 def test_exact_roster(self):
  for platform,names in plan["rosters"].items():
   self.assertEqual(runner.select(plan,names+["unrelated::test"],platform),names)
   for bad in (names[:-1],names+[names[0]]):
    with self.assertRaises(ValueError):runner.select(plan,bad,platform)
  with self.assertRaises(ValueError):runner.select(plan,plan["rosters"]["linux"],"windows")
 def test_result(self):
  names=plan["rosters"]["windows"];text="\n".join("test "+n+" ... ok" for n in names)+"\n\ntest result: ok. 36 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out"
  self.assertEqual(runner.parse_results(text,names)["passed"],36)
  with self.assertRaises(ValueError):runner.parse_results(text.replace(" ... ok"," ... FAILED",1),names)
 def test_source_cfg(self):
  raw={}
  for e in plan["entries"]:
   cfg={"all":"","linux":'#[cfg(all(target_os="linux",target_arch="x86_64"))]\n',"nonlinux":'#[cfg(not(all(target_os="linux",target_arch="x86_64")))]\n'}[e["cfg"]]
   raw[e["path"]]=raw.get(e["path"],b"")+(cfg+"#[test]\nfn "+e["name"].split("::")[-1]+"() {}\n").encode()
  self.assertEqual(scope.roster(plan,raw.__getitem__),{"linux":46,"windows":36,"macos-intel":36})
  with self.assertRaises(ValueError):scope.roster(plan,lambda path:b"")
 def test_previous_raw_negative(self):
  h=plan["history"]
  with self.assertRaises(ValueError):scope.verify_windows30_raw(b"wrong",b"wrong",h["retainedWindows30"],h)
  for name,key,n in (("linux","retainedLinux27",27),("macos-intel","retainedMac20",20)):
   with self.assertRaises(ValueError):scope.verify_frozen_raw(b"wrong",h[key],h,name,n)
 def test_archive_negative(self):
  import tempfile
  with tempfile.TemporaryDirectory() as tmp:
   a=pathlib.Path(tmp)/"a";a.write_bytes(b"wrong")
   with self.assertRaises(ValueError):runner.verify_sealed_archives(a,a,plan["qualifiedImage"])
  with self.assertRaises(ValueError):scope.verify_admission_raw(b"wrong",plan)
 def test_exact_new_pe_pin(self):
  p=plan["qualifiedImage"];image={**p["actualPE"],"symbolsByDescriptor":[]}
  with self.assertRaises(ValueError):runner.exact_new_pe(image,p)
  with self.assertRaises(ValueError):runner.exact_new_pe({**image,"imports":image["imports"]+["foreign.dll"]},p)
 def test_no_compile(self):
  s=(D/"plugin-next-dedicated-pipes-xpc-run.py").read_text()
  self.assertNotIn("def cargo_image(",s);self.assertNotIn("def build_env(",s);self.assertIn("exact_new_pe(actual,p)",s)
 def test_event(self):
  ref="refs/heads/"+plan["branch"];h="a"*40
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":ref,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+scope.WORKFLOW+"@"+ref,"GITHUB_SHA":h,"GITHUB_WORKFLOW_SHA":h}
  d={"ref":ref,"inputs":{"profile":"refactor-baseline"},"repository":{"id":1460836179,"owner":{"id":1191872}}};scope.verify_event(e,d,plan)
  for key,value in (("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_REF","refs/heads/master"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_EVENT_NAME","push")):
   with self.assertRaises(ValueError):scope.verify_event({**e,key:value},d,plan)
if __name__=="__main__":unittest.main()
