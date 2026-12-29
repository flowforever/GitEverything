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
 def test_exact_pe_guard(self):
  p=plan["qualifiedImage"];image={**p["actualPE"],"symbolsByDescriptor":[]}
  with self.assertRaises(ValueError):runner.exact_new_pe(image,p)
  with self.assertRaises(ValueError):runner.exact_new_pe({**image,"imports":image["imports"]+["foreign.dll"]},p)
 def test_archive_negative(self):
  import tempfile
  with tempfile.TemporaryDirectory() as tmp:
   a=pathlib.Path(tmp)/"a";a.write_bytes(b"wrong")
   with self.assertRaises(ValueError):runner.verify_sealed_archives(a,a,plan["qualifiedImage"])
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
