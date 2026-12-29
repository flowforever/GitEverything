import importlib.util,json,pathlib,unittest
D=pathlib.Path(__file__).resolve().parent
def load(name,path):
 s=importlib.util.spec_from_file_location(name,D/path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
scope=load("scope","plugin-next-dedicated-pipes-xpc-scope.py")
runner=load("runner","plugin-next-dedicated-pipes-xpc-run.py")
plan=json.loads((D.parent/scope.PLAN).read_text())
class Test(unittest.TestCase):
 def test_exact_roster_negatives(self):
  for platform,row in plan["platforms"].items():
   for names in ([],row["selectedNames"],row["selectedNames"]+[row["selectedNames"][0]]):
    with self.assertRaises(ValueError):runner.select(plan,names,platform)
 def test_result(self):
  names=plan["selectedPerPlatform"];text="\n".join("test "+n+" ... ok" for n in names)+"\n\ntest result: ok. 4 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out"
  self.assertEqual(runner.parse_results(text,names)["passed"],4)
  with self.assertRaises(ValueError):runner.parse_results(text.replace(" ... ok"," ... FAILED",1),names)
 def test_source_cfg(self):
  raw=lambda ns:"".join("    #[test]\n    fn "+n.split("::")[-1]+"() {}\n" for n in ns).encode()
  new=plan["newActualNativeRequired"];shared=plan["oldPromptSlotTestsIntentionalReuse"]
  get=lambda path:raw(new if path.endswith("/enrollment.rs") else shared)
  old=lambda path:b"" if path.endswith("/enrollment.rs") else raw(shared)
  self.assertEqual(scope.roster(plan,get,old),{"linux":4,"windows":4,"macos-intel":4})
  with self.assertRaises(ValueError):scope.roster(plan,old,old)
 def test_previous_raw_negative(self):
  for name,row in plan["priorPi9"]["rows"].items():
   with self.assertRaises(ValueError):scope.verify_prior_raw(b"wrong",row,plan,name)
 def test_macho_header(self):
  import struct
  raw=struct.pack("<IIIIIIII",0xfeedfacf,0x01000007,3,2,12,256,0,0)
  self.assertEqual(runner.macho_header(raw)["cpu"],"x86_64")
  for bad in (b"",struct.pack("<IIIIIIII",0xfeedfacf,0x0100000c,3,2,12,256,0,0),struct.pack("<IIIIIIII",0xfeedfacf,0x01000007,3,6,12,256,0,0)):
   with self.assertRaises(ValueError):runner.macho_header(bad)
 def test_seal_bound_and_mutation(self):
  import tempfile,os,struct
  from unittest.mock import patch
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{"GITHUB_SHA":"a"*40,"EXPECTED_TREE":"b"*40}):
   root=pathlib.Path(tmp).resolve();proof=root/"proof";proof.mkdir();exe=root/"gitdesktop_lib-abc123"
   exe.write_bytes(struct.pack("<IIIIIIII",0xfeedfacf,0x01000007,3,2,12,256,0,0)+b"x"*300);exe.chmod(0o700)
   (proof/"native-toolchain-discovery.json").write_text(json.dumps({"release":"1.98.0","host":"x86_64-apple-darwin","privateHome":True,"productBuild":False}))
   host={"fixture":True};seal=runner.seal_image(exe,proof,plan,host);self.assertEqual(runner.verify_seal(proof,plan,host),seal)
   image=root/"dialog-mac-sealed-image"/"dialog-libtest";image.chmod(0o700);image.write_bytes(b"changed");image.chmod(0o500)
   with self.assertRaises(ValueError):runner.verify_seal(proof,plan,host)
 def test_windows_seal_bound_and_mutation(self):
  import tempfile,os,hashlib
  from unittest.mock import patch
  with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{"GITHUB_SHA":"a"*40,"EXPECTED_TREE":"b"*40}),patch.object(runner,"host_gate",return_value={"fixture":True}):
   proof=pathlib.Path(tmp).resolve()/"proof";proof.mkdir();exe=proof/"gitdesktop_lib-abcd.exe";exe.write_bytes(b"test-image-only")
   (proof/"native-toolchain-discovery.json").write_text(json.dumps(plan["knownWinHost"]))
   image,digest=runner.seal_fresh_windows(exe,proof,plan);self.assertEqual(digest,hashlib.sha256(exe.read_bytes()).hexdigest())
   self.assertEqual(runner.verify_seal_directory(image.parent,plan)["sha256"],digest)
   image.write_bytes(b"tampered")
   with self.assertRaises(ValueError):runner.verify_seal_directory(image.parent,plan)
 def test_exact_pe_guard(self):
  p=plan["qualifiedWindowsPE"];image={**p["actualPE"],"symbolsByDescriptor":[]}
  with self.assertRaises(ValueError):runner.exact_new_pe(image,p)
  with self.assertRaises(ValueError):runner.exact_new_pe({**image,"imports":image["imports"]+["foreign.dll"]},p)
 def test_early_upload_routes(self):
  w=(D.parent/".github/workflows/e2e-regression.yml").read_text()
  self.assertLess(w.index("id: image-seal"),w.index("id: mac-image"))
  self.assertLess(w.index("id: mac-image"),w.index("Execute exact same-host Mac image"))
  self.assertLess(w.index("id: win-image"),w.index("Execute only exact ordered-PE-qualified Windows image"))
 def test_event(self):
  ref="refs/heads/"+plan["branch"];h="a"*40
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":ref,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+scope.WORKFLOW+"@"+ref,"GITHUB_SHA":h,"GITHUB_WORKFLOW_SHA":h}
  d={"ref":ref,"inputs":{"profile":"refactor-baseline"},"repository":{"id":1460836179,"owner":{"id":1191872}}};scope.verify_event(e,d,plan)
  for key,value in (("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_REF","refs/heads/master"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_EVENT_NAME","push")):
   with self.assertRaises(ValueError):scope.verify_event({**e,key:value},d,plan)
if __name__=="__main__":unittest.main()
