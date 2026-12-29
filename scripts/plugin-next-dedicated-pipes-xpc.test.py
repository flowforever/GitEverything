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
   for names in ([],row["exactSelectedNames"],row["exactSelectedNames"]+[row["exactSelectedNames"][0]]):
    with self.assertRaises(ValueError):runner.select(plan,names,platform)
 def test_result(self):
  names=plan["nativeTestsNewOrAffected"];text="\n".join("test "+n+" ... ok" for n in names)+"\n\ntest result: ok. 3 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out"
  self.assertEqual(runner.parse_results(text,names)["passed"],3)
  with self.assertRaises(ValueError):runner.parse_results(text.replace(" ... ok"," ... FAILED",1),names)
 def test_source_cfg(self):
  names=plan["nativeTestsNewOrAffected"];raw=lambda ns:"".join("    #[test]\n    fn "+n.split("::")[-1]+"() {}\n" for n in ns).encode()
  old=[n for n in names if "resume_reservation" not in n]
  self.assertEqual(scope.roster(plan,lambda _:raw(names),lambda _:raw(old)),{"linux":3,"windows":3,"macos-intel":3})
  with self.assertRaises(ValueError):scope.roster(plan,lambda _:raw(old),lambda _:raw(old))
 def test_previous_raw_negative(self):
  for name,row in plan["prior118"]["rows"].items():
   with self.assertRaises(ValueError):scope.verify_prior_raw(b"wrong",row,plan,name)
 def test_seal_bound_and_mutation(self):
  import os,tempfile,hashlib
  from unittest.mock import patch
  with tempfile.TemporaryDirectory() as root,patch.dict(os.environ,{"GITHUB_SHA":"a"*40,"EXPECTED_TREE":"b"*40}):
   d=pathlib.Path(root).resolve()/"image";d.mkdir()
   with self.assertRaises(ValueError):runner.verify_seal_directory(d,plan)
   image=d/"pi-resume-libtest.exe";image.write_bytes(b"bounded-test-image")
   seal={"schema":1,"sourceSha":"a"*40,"sourceTree":"b"*40,"productParent":plan["productParent"],"productTree":plan["productTree"],"previousControl":plan["base"],"sha256":hashlib.sha256(image.read_bytes()).hexdigest(),"bytes":image.stat().st_size,"name":image.name,"compiledName":"gitdesktop_lib-abc123.exe","freshCompile":True,"executedAtSeal":False,"nativeTestsExecutedAtSeal":0,"applicationPackage":False,"workerLaunch":False,"productionAuthority":False}
   (d/"image-seal.json").write_text(json.dumps(seal));self.assertEqual(runner.verify_seal_directory(d,plan),seal)
   image.write_bytes(b"changed")
   with self.assertRaises(ValueError):runner.verify_seal_directory(d,plan)
 def test_event(self):
  ref="refs/heads/"+plan["branch"];h="a"*40
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":ref,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+scope.WORKFLOW+"@"+ref,"GITHUB_SHA":h,"GITHUB_WORKFLOW_SHA":h}
  d={"ref":ref,"inputs":{"profile":"refactor-baseline"},"repository":{"id":1460836179,"owner":{"id":1191872}}};scope.verify_event(e,d,plan)
  for key,value in (("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_REF","refs/heads/master"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_EVENT_NAME","push")):
   with self.assertRaises(ValueError):scope.verify_event({**e,key:value},d,plan)
if __name__=="__main__":unittest.main()
