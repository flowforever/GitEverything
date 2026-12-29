import importlib.util, pathlib, unittest, copy
p=pathlib.Path(__file__).with_name("refactor-preview-v5-mac-cross.py")
s=importlib.util.spec_from_file_location("cross",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def fixture(self):
  run={"id":m.RUN,"repository":{"id":1460836179},"head_repository":{"id":1460836179},"event":"workflow_dispatch","head_branch":m.old.REF.removeprefix("refs/heads/"),"head_sha":m.PARENT,"path":m.WORKFLOW,"run_attempt":1,"status":"completed","conclusion":"failure"}
  src={"id":m.SCOPE,"name":"source-gate","run_id":m.RUN,"head_sha":m.PARENT,"status":"completed","conclusion":"success","steps":[{"status":"completed","conclusion":"success"}]}
  arm={"id":m.ARM,"name":"Partial Linux/macOS unsigned isolated Worker Preview V5 (aarch64-apple-darwin)","run_id":m.RUN,"head_sha":m.PARENT,"run_attempt":1,"status":"completed","conclusion":"cancelled","steps":[]}
  jobs=[src,arm]+[{"id":i,"status":"completed"} for i in m.JOBS-{m.SCOPE,m.ARM}]
  a={"id":m.ART["artifact"],"name":m.ART["name"],"size_in_bytes":m.ART["size"],"digest":"sha256:"+m.ART["sha256"],"expired":False,"workflow_run":{"id":m.RUN,"head_sha":m.PARENT}}
  d={f"/git/commits/{m.PARENT}":{"sha":m.PARENT,"tree":{"sha":m.TREE},"parents":[{"sha":m.GRAND}]},f"/actions/runs/{m.RUN}":run,f"/actions/runs/{m.RUN}/jobs?filter=all&per_page=100":{"jobs":jobs,"total_count":len(jobs)},f"/actions/runs/{m.RUN}/artifacts?per_page=100":{"artifacts":[a],"total_count":1},f"/actions/artifacts/{m.ART['artifact']}":a}
  return d,arm,run,a
 def test_exact_zero_step_only(self):
  d,arm,run,a=self.fixture();r=m.canceled_arm(d.__getitem__);self.assertEqual(r["priorArmSteps"],0);self.assertEqual(r["priorArmArtifacts"],0)
  for v in ({"status":"queued","conclusion":None},{"status":"in_progress"},{"conclusion":"failure"},{"conclusion":"success"},{"steps":[{"number":1}]},{"head_sha":"a"*40},{"run_attempt":2}):
   d,arm,run,a=self.fixture();arm.update(v)
   with self.assertRaises(ValueError):m.canceled_arm(d.__getitem__)
 def test_foreign_or_arm_output_denied(self):
  d,arm,run,a=self.fixture();d[f"/actions/runs/{m.RUN}/artifacts?per_page=100"]={"artifacts":[a,{"id":99,"name":"PARTIAL-LINUX-MACOS-UNSIGNED-NONAUTHORITATIVE-GitEverything-Refactor-Preview-V5-Worker-aarch64-apple-darwin-"+m.PARENT}],"total_count":2}
  with self.assertRaises(ValueError):m.canceled_arm(d.__getitem__)
  for v in ({"head_sha":"b"*40},{"run_attempt":2},{"path":"other.yml"},{"status":"queued"},{"conclusion":"success"}):
   d,arm,run,a=self.fixture();run.update(v)
   with self.assertRaises(ValueError):m.canceled_arm(d.__getitem__)
 def test_independent_intel_active_and_exact_locked_app_worker(self):
  d,arm,run,a=self.fixture();run.update(status="in_progress",conclusion=None)
  next(x for x in d[f"/actions/runs/{m.RUN}/jobs?filter=all&per_page=100"]["jobs"] if x["id"] not in (m.ARM,m.SCOPE))["status"]="in_progress"
  self.assertEqual(m.canceled_arm(d.__getitem__)["priorArmStatus"],"cancelled")
  arm.update(status="in_progress",conclusion=None)
  with self.assertRaises(ValueError):m.canceled_arm(d.__getitem__)
  w=(m.ROOT/m.WORKFLOW).read_text()
  app=[x.strip() for x in w.splitlines() if "pnpm tauri build" in x]
  self.assertEqual(app,['pnpm tauri build --target "${{ matrix.target }}" --bundles "${{ matrix.bundle }}" --config "$RUNNER_TEMP/gitdesktop-preview.json" -- --locked'])
  self.assertEqual(w.count("preview_worker_package.py stage"),1)
  self.assertIn('run(*cargo, "build", "--locked", "--release"',(m.ROOT/"plugin-host/ci/preview_worker_package.py").read_text())
 def test_no_other_cross_dispatch_any_source_or_attempt(self):
  head="a"*40;run=m.RUN+10;branch=m.REF.removeprefix("refs/heads/")
  row={"id":run,"run_attempt":1,"head_sha":head,"head_branch":branch,"event":"workflow_dispatch","path":m.WORKFLOW,"status":"in_progress","repository":{"id":1460836179},"head_repository":{"id":1460836179}}
  result={"total_count":1,"workflow_runs":[row]}
  seen=[]
  def get(path):
   seen.append(path);return result
  self.assertEqual(m.no_other_cross_run(get,head,run),{"currentCrossRun":run,"otherCrossRuns":0})
  self.assertEqual(seen,["/actions/workflows/push-preview.yml/runs?branch=experiment%2Fplugin-refactor-worker-candidate-mac-arm-cross&event=workflow_dispatch&per_page=100"])
  for v in ({"total_count":2,"workflow_runs":[row,row|{"id":run-1,"head_sha":"b"*40}]},{"total_count":1,"workflow_runs":[row|{"run_attempt":2}]},{"total_count":1,"workflow_runs":[row|{"status":"completed"}]},{"total_count":0,"workflow_runs":[]}):
   with self.assertRaises(ValueError):m.no_other_cross_run(lambda _path:v,head,run)
 def test_artifact_digest_and_parent(self):
  d,arm,run,a=self.fixture();a["digest"]="sha256:"+"f"*64
  with self.assertRaises(ValueError):m.canceled_arm(d.__getitem__)
  d,arm,run,a=self.fixture();d[f"/git/commits/{m.PARENT}"]["parents"]=[{"sha":"a"*40}]
  with self.assertRaises(ValueError):m.canceled_arm(d.__getitem__)
if __name__=="__main__":unittest.main()
