"""Offline composite direct-source gate negatives; no network or package build."""
import copy,importlib.util,pathlib,unittest,io,json,zipfile
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("refactor-preview-v5-gate.py")
spec=importlib.util.spec_from_file_location("gate",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Checks(unittest.TestCase):
 def fixture(self):
  d={}
  def commit(sha,tree,parent=None):
   d["/git/commits/"+sha]={"sha":sha,"tree":{"sha":tree},"parents":[{"sha":parent}] if parent else []}
  def run(p,branch):
   d[f"/actions/runs/{p['run']}"]={"id":p["run"],"repository":{"id":1460836179},"head_repository":{"id":1460836179},"event":"workflow_dispatch","head_branch":branch,"head_sha":p["source"],"path":".github/workflows/e2e-regression.yml","run_attempt":1,"status":"completed","conclusion":"failure"}
  def job(p,name):
   d[f"/actions/jobs/{p['job']}"]={"id":p["job"],"name":name,"run_id":p["run"],"head_sha":p["source"],"status":"completed","conclusion":"success","steps":[{"status":"completed","conclusion":"success"}]}
  def artifact(p):
   d[f"/actions/artifacts/{p['artifact']}"]={"id":p["artifact"],"name":p["name"],"size_in_bytes":p["size"],"digest":"sha256:"+p["sha256"],"expired":False,"workflow_run":{"id":p["run"],"head_sha":p["source"]}}
  commit(m.OLD_PRODUCT,m.OLD_PRODUCT_TREE);commit(m.IPC_PRODUCT,m.IPC_PRODUCT_TREE,m.OLD_PRODUCT);commit(m.PRODUCT,m.PRODUCT_TREE,m.IPC_PRODUCT);commit(m.CORRECTED_PRODUCT,m.CORRECTED_TREE,m.PRODUCT)
  for p,name,branch in ((m.FRONTEND,"frontend-sdk",m.FRONTEND["branch"]),(m.MAC,"NON-ADMISSION integrated native Rust (macos-intel)",m.MAC["branch"]),(m.LINUX,"NON-ADMISSION integrated native Rust (linux)",m.SOURCE_BRANCH)):
   commit(p["source"],p["tree"],p["parent"]);run(p,branch);job(p,name);artifact(p)
  return d
 def verify(self,d):
  # Mock API shape only; actual ZIP parsers tested separately against raw.
  with patch.object(m,"replay_frontend",lambda raw,p:{"artifact":p["artifact"]}),patch.object(m,"replay_native",lambda raw,p:{"artifact":p["artifact"]}),patch.object(m,"verify_windows",lambda *a:{"differentialOnly":True}),patch.object(m,"verify_no_previous_build",lambda *a:{"installerBuilt":False}):
   return m.verify_ci(d.__getitem__,lambda p:b"synthetic offline")
 def test_partial_gate_direct_success_only_never_claims_full_or_windows(self):
  d=self.fixture();r=self.verify(d);self.assertEqual(len(r["prior"]),3);self.assertEqual(r["excludedPlatforms"],["linux","macos","windows-arm64"]);self.assertFalse(r["fullSourceGate"]);self.assertFalse(r["armRuntimeVerified"]);self.assertFalse(r["physicalCoexistenceVerified"]);self.assertFalse(r["productionAuthority"]);self.assertEqual((r["product"],r["productTree"]),(m.CORRECTED_PRODUCT,m.CORRECTED_TREE));self.assertEqual((r["baseProduct"],r["baseProductTree"]),(m.PRODUCT,m.PRODUCT_TREE));self.assertNotEqual(r["product"],r["baseProduct"])
 def test_failed_queued_foreign_source_or_rerun_denied(self):
  for change in ({"status":"in_progress"},{"head_sha":"a"*40},{"run_attempt":2},{"path":".github/workflows/push-preview.yml"},{"head_repository":{"id":1}}):
   d=self.fixture();d[f"/actions/runs/{m.SOURCE_RUN}"].update(change)
   with self.assertRaises(ValueError):self.verify(d)
 def test_wrong_product_tree_or_parent_denied(self):
  for path in ("/git/commits/"+m.SOURCE,"/git/commits/"+m.PRODUCT,"/git/commits/"+m.CORRECTED_PRODUCT,"/git/commits/"+m.IPC_PRODUCT,"/git/commits/"+m.MAC["source"]):
   d=self.fixture();d[path]["tree"]["sha"]="a"*40
   with self.assertRaises(ValueError):self.verify(d)
  d=self.fixture();d["/git/commits/"+m.SOURCE]["parents"]=[]
  with self.assertRaises(ValueError):self.verify(d)
 def test_direct_jobs_and_artifacts_must_be_exact_even_if_run_terminal(self):
  for p in (m.FRONTEND,m.MAC,m.LINUX):
   for change in ({"id":2},{"status":"queued"},{"conclusion":"failure"},{"head_sha":"a"*40},{"steps":[]},{"steps":[{"status":"completed","conclusion":"failure"}]}):
    d=self.fixture();d[f"/actions/jobs/{p['job']}"].update(change)
    with self.assertRaises(ValueError):self.verify(d)
   for change in ({"digest":"sha256:"+"f"*64},{"expired":True}):
    d=self.fixture();d[f"/actions/artifacts/{p['artifact']}"].update(change)
    with self.assertRaises(ValueError):self.verify(d)
 def test_native_actual_raw_special_order_crlf_and_nonadmission(self):
  # Exact ordinary row plus synthetic-only Linux capability observation at the
  # end, even when the original compiled selection has the special name first.
  special="extensions::confinement_fixture::trusted_synthetic_child_only_confines_fixture_and_reaps";ordinary="extensions::tests::one";selected=[special,ordinary]
  def fixture(blocked=False):
   prefix="plugin-integrated-native-proof/";scope={"sourceSha":m.SOURCE,"sourceTree":m.SOURCE_TREE,"integratedParent":m.PRODUCT,"integratedParentTree":m.PRODUCT_TREE,"productionAppBuild":False,"providerAuthority":False,"releasePackaging":False,"caseAdmission":False,"devManifestMove":m.DEV_MOVE,"deferredNativeMac":m.MAC_DEFERRED,"retainedNativeMac":None,"fullSourceGate":False,"frontendReexecuted":False}
   def data(v):return json.dumps(v).encode()
   rows={"plugin-integrated-native-scope.json":data(scope),"plugin-integrated-native-scope-after.json":data(scope)}
   roster={"platform":"linux","selected":selected,"compiledTotal":2,"actualApplicationLaunch":False,"externalProvider":False,"installedWorkerLaunch":False}
   rows[prefix+"native-roster.json"]=data(roster);rows[prefix+"native-listed.txt"]=(special+": test\r\n"+ordinary+": test\r\n2 tests, 0 benchmarks\r\n").encode()
   groups=[]
   for i,name in enumerate((ordinary,special),1):
    marker="GE_CONFINEMENT_FIXTURE_APPLIED landlock_tsync=true seccomp_tsync=true exact_child_killed_reaped=true; production_sandbox=false" if name==special and not blocked else "unverified special output"
    text=f"test {name} ... ok\r\n" if name==ordinary else f"test {name} ... {marker}\r\nok\r\n"
    out=(text+"test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 1 filtered out; finished in 0.01s\r\n").encode()
    rows[prefix+f"native-tests-{i:02}.log"]=out;rows[prefix+f"native-tests-{i:02}.stderr"]=b""
    groups.append({"testNames":[name],"receipt":{"passed":1,"failed":0,"ignored":0,"filtered":1},"stdoutSha256":m.digest(out),"stderrSha256":m.digest(b"")})
   result={"platform":"linux","sourceSha":m.SOURCE,"selectedCount":2,"passedCount":2,"groups":groups,"failures":[],"syntheticConfinement":"synthetic-only","appPackage":False,"installedWorkerLaunch":False,"providerLaunch":False,"productionCapabilityAdmitted":False}
   rows[prefix+"native-result.json"]=data(result)
   rows[prefix+"native-image.json"]=data({"applicationPackage":False,"scope":"compiled libtest only"});rows[prefix+"native-toolchain-discovery.json"]=data({"release":"1.98.0","privateHome":True,"productBuild":False})
   buff=io.BytesIO()
   with zipfile.ZipFile(buff,"w") as z:
    for k,v in rows.items():z.writestr(k,v)
   raw=buff.getvalue();p={"artifact":7,"platform":"linux","source":m.SOURCE,"tree":m.SOURCE_TREE,"parent":m.PRODUCT,"size":len(raw),"sha256":m.digest(raw),"members":len(rows),"compiled":2,"selected":2,"rosterSha256":m.digest(("\n".join(sorted(selected))+"\n").encode())}
   return raw,p
  self.assertEqual(m.replay_native(*fixture())["selected"],2)
  with self.assertRaises(ValueError):m.replay_native(*fixture(True))
 def test_raw_zip_hash_size_refused_before_parsing(self):
  for p in (m.FRONTEND,m.MAC):
   with self.assertRaises(ValueError):m.open_proof(b"forged",p)
 def test_exact_scope_files_and_recipe_no_ordinary_or_release(self):
  w=(m.ROOT/m.WORKFLOW).read_text()
  self.assertNotIn("\n  push:",w);self.assertNotIn("\n  pull_request:",w);self.assertNotIn("contents: write",w)
  self.assertNotIn("gh release",w);self.assertEqual(w.count("pnpm tauri build"),1);self.assertIn('--config "$RUNNER_TEMP/gitdesktop-preview.json" -- --locked',w);self.assertEqual(w.count("preview_worker_package.py stage"),1)
  self.assertIn("needs: [source-gate]",w);self.assertNotIn("universal-apple-darwin",w)
  self.assertEqual(w.count("            target:"),1);self.assertIn("runner: windows-2025",w);self.assertIn("windows-x64-differential-52478968251",w)
  self.assertFalse((m.ROOT/".github/workflows/refactor-worker-preview-candidate.yml").exists())
 def test_windows_retained_actual_and_corrupt_rejected(self):
  for fn in (m.verify_prior_raw,m.replay_windows_v4):
   with self.assertRaises(ValueError):fn(b"foreign")
  import os
  if os.environ.get("GE_WINDOWS_V4_RAW"):
   r=m.replay_windows_v4(pathlib.Path(os.environ["GE_WINDOWS_V4_RAW"]).read_bytes());self.assertEqual(r["actualTargetedPassed"],7);self.assertEqual(r["classicWin32"],5);self.assertFalse(r["fullWindowsRegression"])
  if os.environ.get("GE_WINDOWS_ORIGINAL_RAW"):
   r=m.verify_prior_raw(pathlib.Path(os.environ["GE_WINDOWS_ORIGINAL_RAW"]).read_bytes());self.assertEqual((r["actualPassed"],r["actualFailed"]),(576,3))
 def test_previous_failed_before_any_build_exact(self):
  p=m.PREVIOUS_GATE;source=m.PREVIOUS_PACKAGE
  d={"/git/commits/"+source:{"sha":source,"tree":{"sha":m.PREVIOUS_PACKAGE_TREE},"parents":[{"sha":m.CORRECTED_PRODUCT}]},
     f"/actions/runs/{m.PREVIOUS_RUN}":{"id":m.PREVIOUS_RUN,"repository":{"id":1460836179},"head_repository":{"id":1460836179},"head_sha":source,"head_branch":m.REF.removeprefix("refs/heads/"),"event":"workflow_dispatch","path":m.WORKFLOW,"status":"completed","conclusion":"failure","run_attempt":1},
     f"/actions/jobs/{m.PREVIOUS_JOB}":{"id":m.PREVIOUS_JOB,"run_id":m.PREVIOUS_RUN,"head_sha":source,"name":"Windows x64 differential unsigned isolated Worker Preview V5 (x86_64-pc-windows-msvc)","status":"completed","conclusion":"failure","steps":[{"name":"Actual compiled V5 identity and older/stable profile exclusion","status":"completed","conclusion":"success"},{"name":"Local source guards","status":"completed","conclusion":"failure"}]+[{"name":n,"status":"completed","conclusion":"skipped"} for n in m.NO_BUILD_STEPS]},
     "/actions/jobs/162361680897":{"id":162361680897,"run_id":m.PREVIOUS_RUN,"head_sha":source,"name":"source-gate","status":"completed","conclusion":"success","steps":[{"status":"completed","conclusion":"success"}]},
     f"/actions/runs/{m.PREVIOUS_RUN}/artifacts":{"total_count":1,"artifacts":[{"id":p["artifact"]}]},
     f"/actions/artifacts/{p['artifact']}":{"id":p["artifact"],"name":p["name"],"size_in_bytes":p["size"],"digest":"sha256:"+p["sha256"],"expired":False,"workflow_run":{"id":p["run"],"head_sha":p["source"]}}}
  with patch.object(m,"replay_previous_gate",lambda _:{}):
   self.assertFalse(m.verify_no_previous_build(d.__getitem__,lambda p:b"fixture")["installerBuilt"])
   for step in m.NO_BUILD_STEPS:
    bad=copy.deepcopy(d);next(x for x in bad[f"/actions/jobs/{m.PREVIOUS_JOB}"]["steps"] if x["name"]==step)["conclusion"]="success"
    with self.assertRaises(ValueError):m.verify_no_previous_build(bad.__getitem__,lambda p:b"fixture")
   bad=copy.deepcopy(d);bad[f"/actions/runs/{m.PREVIOUS_RUN}/artifacts"]["total_count"]=2
   with self.assertRaises(ValueError):m.verify_no_previous_build(bad.__getitem__,lambda p:b"fixture")
  with self.assertRaises(ValueError):m.replay_previous_gate(b"foreign")
  import os
  if os.environ.get("GE_WINDOWS_PREVIOUS_GATE"):
   r=m.replay_previous_gate(pathlib.Path(os.environ["GE_WINDOWS_PREVIOUS_GATE"]).read_bytes());self.assertEqual(r["product"],m.CORRECTED_PRODUCT)
if __name__=="__main__":unittest.main()
