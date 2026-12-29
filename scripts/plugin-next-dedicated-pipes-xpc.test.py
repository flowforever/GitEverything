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
   image=root/"pi-mac-sealed-image"/"pi-resume-libtest";image.chmod(0o700);image.write_bytes(b"changed");image.chmod(0o500)
   with self.assertRaises(ValueError):runner.verify_seal(proof,plan,host)
 def test_old_mac_gate_absence(self):
  old=plan["oldMacJob"];job={"id":old["id"],"run_id":old["run"],"head_sha":plan["producerControl"],"name":"NON-ADMISSION Pi resume fence native (macos-intel)","status":"completed","conclusion":"failure","started_at":old["started_at"],"completed_at":old["completed_at"],"runner_name":old["runnerName"],"steps":[{"name":"One locked libtest and exact affected Pi manager fixtures","started_at":old["lockedStepStartedAt"],"status":"in_progress","completed_at":None,"conclusion":None},{"name":"Run actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9","status":"pending"}]}
  artifacts={"total_count":4,"artifacts":[{"id":x} for x in old["expectedOriginalArtifactIDs"]]}
  def read(path):return json.dumps(job if path.startswith("actions/jobs/") else artifacts).encode()
  self.assertTrue(scope.verify_old_mac(plan,read)["oldMacArtifactAbsent"])
  artifacts["artifacts"].append({"id":999});artifacts["total_count"]=5
  with self.assertRaises(ValueError):scope.verify_old_mac(plan,read)
 def test_retained_windows_negative(self):
  with self.assertRaises(ValueError):scope.verify_pi_windows_raw(b"wrong",plan)
 def test_event(self):
  ref="refs/heads/"+plan["branch"];h="a"*40
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":ref,"GITHUB_RUN_ATTEMPT":"1","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/"+scope.WORKFLOW+"@"+ref,"GITHUB_SHA":h,"GITHUB_WORKFLOW_SHA":h}
  d={"ref":ref,"inputs":{"profile":"refactor-baseline"},"repository":{"id":1460836179,"owner":{"id":1191872}}};scope.verify_event(e,d,plan)
  for key,value in (("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_REF","refs/heads/master"),("GITHUB_RUN_ATTEMPT","2"),("GITHUB_EVENT_NAME","push")):
   with self.assertRaises(ValueError):scope.verify_event({**e,key:value},d,plan)
if __name__=="__main__":unittest.main()
