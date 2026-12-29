import importlib.util,pathlib,tempfile,unittest,json,os,sys
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-renderer-closure-run.py");s=importlib.util.spec_from_file_location("r",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_manifest_and_exact_roster(self):
  raw=(m.ROOT/m.MANIFEST).read_bytes();p=m.plan(raw);self.assertEqual(len(p["testFiles"]),7)
  d=json.loads(raw);d["testFiles"][next(iter(d["testFiles"]))]="a"*64
  with self.assertRaises(ValueError):m.plan(json.dumps(d).encode())
  self.assertEqual(p["proposedRendererCells"],["GE-NAT-008/renderer-e2e/linux"])
 def test_actual_marker_exact(self):
  p=m.plan((m.ROOT/m.MANIFEST).read_bytes())
  with tempfile.TemporaryDirectory() as t:
   paths=[pathlib.Path(t)/str(i) for i in range(2)]
   for f,row in zip(paths,p["markers"]):f.write_text("GE_RENDERER_CHECK "+json.dumps(row)+"\n")
   self.assertEqual(m.markers(paths,p),p["markers"])
   for bad in ({**p["markers"][1],"caseAdmitted":True},{**p["markers"][1],"protectedReviewSessionNotProven":False}):
    paths[1].write_text("GE_RENDERER_CHECK "+json.dumps(bad)+"\n")
    with self.assertRaises(ValueError):m.markers(paths,p)
   paths[1].write_text("")
   with self.assertRaises(ValueError):m.markers(paths,p)
 def test_reconstructed_tree(self):
  head=m.text(m.ROOT,"rev-parse","HEAD")
  if head in (m.CURRENT,m.PREVIOUS):self.skipTest("candidate not yet committed")
  self.assertEqual(m.reconstructed(m.ROOT,head),m.TEST_TREE)
 def test_synthetic_event_both_documented_ref_shapes_and_wrong_route(self):
  h=m.text(m.ROOT,"rev-parse","HEAD")
  if h in (m.CURRENT,m.PREVIOUS):self.skipTest("candidate not yet committed")
  with tempfile.TemporaryDirectory() as t:
   event=pathlib.Path(t)/"event.json"
   env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":"1460836179","GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":m.BRANCH,"GITHUB_WORKFLOW_REF":m.REPO+"/"+m.WORKFLOW+"@"+m.BRANCH,"GITHUB_RUN_ATTEMPT":"1","GITHUB_EVENT_PATH":str(event),"GITHUB_SHA":h,"GITHUB_WORKFLOW_SHA":h,"GE_RENDERER_RUNNER_SHA":m.sha((m.ROOT/m.RUNNER).read_bytes())}
   for ref in (m.BRANCH,m.BRANCH.removeprefix("refs/heads/")):
    event.write_text(json.dumps({"repository":{"id":1460836179},"inputs":{"profile":"refactor-baseline"},"ref":ref}))
    with patch.dict(os.environ,env,clear=True):self.assertEqual(m.gate()[0],h)
   for ref in ("master","refs/heads/foreign"):
    event.write_text(json.dumps({"repository":{"id":1460836179},"inputs":{"profile":"refactor-baseline"},"ref":ref}))
    with patch.dict(os.environ,env,clear=True),self.assertRaises(ValueError):m.gate()
 def test_owned_group_normal_and_timeout(self):
  with tempfile.TemporaryDirectory() as t:
   d=pathlib.Path(t)
   m.run([sys.executable,"-c","pass"],d,dict(os.environ),d/"normal.log",5)
   normal=json.loads((d/"normal.log.cleanup.json").read_bytes());self.assertTrue(normal["groupRetired"]);self.assertEqual(normal["exitCode"],0)
   with self.assertRaises(RuntimeError):m.run([sys.executable,"-c","import time; time.sleep(5)"],d,dict(os.environ),d/"timeout.log",.1)
   bad=json.loads((d/"timeout.log.cleanup.json").read_bytes());self.assertTrue(bad["groupRetired"]);self.assertTrue(bad["timeout"]);self.assertEqual(bad["primaryErrorType"],"RuntimeError")
 def test_fixture_retention_exact_roster(self):
  with tempfile.TemporaryDirectory() as t:
   d=pathlib.Path(t);dist=d/"dist";dist.mkdir();proof=d/"proof";proof.mkdir()
   for n in ("test/accessibility-zoom-browser/fixture.html","test/config-concurrent-renderer/fixture.html"):
    f=dist/n;f.parent.mkdir(parents=True);f.write_text(n)
   r=m.retain_fixture(dist,proof);self.assertTrue(r["fixtureOnly"]);self.assertEqual(len(r["members"]),2)
   (dist/"index.html").write_text("foreign")
   with self.assertRaises(ValueError):m.retain_fixture(dist,d)
if __name__=="__main__":unittest.main()
