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
  commit(m.OLD_PRODUCT,m.OLD_PRODUCT_TREE);commit(m.IPC_PRODUCT,m.IPC_PRODUCT_TREE,m.OLD_PRODUCT);commit(m.PRODUCT,m.PRODUCT_TREE,m.IPC_PRODUCT)
  for p,name,branch in ((m.FRONTEND,"frontend-sdk",m.FRONTEND["branch"]),(m.MAC,"NON-ADMISSION integrated native Rust (macos-intel)",m.MAC["branch"]),(m.LINUX,"NON-ADMISSION integrated native Rust (linux)",m.SOURCE_BRANCH)):
   commit(p["source"],p["tree"],p["parent"]);run(p,branch);job(p,name);artifact(p)
  return d
 def verify(self,d):
  # Mock API shape only; actual ZIP parsers tested separately against raw.
  with patch.object(m,"replay_frontend",lambda raw,p:{"artifact":p["artifact"]}),patch.object(m,"replay_native",lambda raw,p:{"artifact":p["artifact"]}):
   return m.verify_ci(d.__getitem__,lambda p:b"synthetic offline")
 def test_partial_gate_direct_success_only_never_claims_full_or_windows(self):
  d=self.fixture();r=self.verify(d);self.assertEqual(len(r["prior"]),3);self.assertEqual(r["excludedPlatforms"],["windows"]);self.assertFalse(r["fullSourceGate"]);self.assertFalse(r["armRuntimeVerified"]);self.assertFalse(r["physicalCoexistenceVerified"]);self.assertFalse(r["productionAuthority"])
 def test_failed_queued_foreign_source_or_rerun_denied(self):
  for change in ({"status":"in_progress"},{"head_sha":"a"*40},{"run_attempt":2},{"path":".github/workflows/push-preview.yml"},{"head_repository":{"id":1}}):
   d=self.fixture();d[f"/actions/runs/{m.SOURCE_RUN}"].update(change)
   with self.assertRaises(ValueError):self.verify(d)
 def test_wrong_product_tree_or_parent_denied(self):
  for path in ("/git/commits/"+m.SOURCE,"/git/commits/"+m.PRODUCT,"/git/commits/"+m.IPC_PRODUCT,"/git/commits/"+m.MAC["source"]):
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
 def test_prior_package_attempt_must_have_zero_builds_and_outputs(self):
  receipt={"fixture":"prior source gate"};buf=io.BytesIO()
  with zipfile.ZipFile(buf,"w") as z:z.writestr("refactor-preview-v5-composite-source.json",json.dumps(receipt))
  raw=buf.getvalue();p=dict(m.PREVIOUS_SCOPE,size=len(raw),sha256=m.digest(raw))
  d={"/git/commits/"+m.PREVIOUS:{"sha":m.PREVIOUS,"tree":{"sha":m.PREVIOUS_TREE},"parents":[{"sha":m.PRODUCT}]},f"/actions/runs/{m.PREVIOUS_RUN}":{"id":m.PREVIOUS_RUN,"repository":{"id":1460836179},"head_repository":{"id":1460836179},"event":"workflow_dispatch","head_branch":m.ORIGINAL_PARTIAL_REF.removeprefix("refs/heads/"),"head_sha":m.PREVIOUS,"path":m.WORKFLOW,"run_attempt":1,"status":"completed","conclusion":"cancelled"}}
  jobs=[{"id":162319369777,"name":"source-gate","run_id":m.PREVIOUS_RUN,"head_sha":m.PREVIOUS,"status":"completed","conclusion":"success","steps":[{"status":"completed","conclusion":"success"}]}]
  for jid,target in m.PREVIOUS_JOBS.items():
   j={"id":jid,"name":"Partial Linux/macOS unsigned isolated Worker Preview V5 ("+target+")","run_id":m.PREVIOUS_RUN,"head_sha":m.PREVIOUS,"status":"completed","conclusion":"failure","steps":[{"name":"Local source guards","status":"completed","conclusion":"failure"}]+[{"name":n,"status":"completed","conclusion":"skipped"} for n in ("Build locked standalone Worker exactly once (never execute)","Build isolated thin candidate installer exactly once","Native package inspection / exact held resource bytes")]}
   if jid==162319512518:j.update(conclusion="cancelled",steps=[])
   jobs.append(j)
  d[f"/actions/runs/{m.PREVIOUS_RUN}/jobs?filter=all&per_page=100"]={"total_count":5,"jobs":jobs}
  d[f"/actions/runs/{m.PREVIOUS_RUN}/artifacts?per_page=100"]={"total_count":1,"artifacts":[{"id":p["artifact"]}]}
  d[f"/actions/artifacts/{p['artifact']}"]={"id":p["artifact"],"name":p["name"],"size_in_bytes":p["size"],"digest":"sha256:"+p["sha256"],"expired":False,"workflow_run":{"id":p["run"],"head_sha":p["source"]}}
  def verify(data):
   with patch.object(m,"PREVIOUS_SCOPE",p):return m.verify_previous_no_build(data.__getitem__,receipt,lambda _:raw)
  self.assertEqual(verify(d)["applicationPackageBuilds"],0)
  for bad in ("active","build","extra-artifact","cancelled-steps"):
   b=copy.deepcopy(d);js=b[f"/actions/runs/{m.PREVIOUS_RUN}/jobs?filter=all&per_page=100"]["jobs"]
   if bad=="active":b[f"/actions/runs/{m.PREVIOUS_RUN}"]["status"]="in_progress"
   elif bad=="build":js[1]["steps"][2]["conclusion"]="success"
   elif bad=="extra-artifact":b[f"/actions/runs/{m.PREVIOUS_RUN}/artifacts?per_page=100"]["total_count"]=2
   else:next(j for j in js if j["id"]==162319512518)["steps"]=[{"name":"Set up job"}]
   with self.assertRaises(ValueError):verify(b)
 def test_only_failed_linux_no_package_even_if_mac_other_lane_remains_active(self):
  receipt={"fixture":"corrected source gate"};buf=io.BytesIO()
  with zipfile.ZipFile(buf,"w") as z:z.writestr("refactor-preview-v5-composite-source.json",json.dumps(receipt))
  raw=buf.getvalue();p=dict(m.FAILED_LINUX_SCOPE,size=len(raw),sha256=m.digest(raw));run=m.FAILED_LINUX_RUN
  d={"/git/commits/"+m.FAILED_LINUX_SOURCE:{"sha":m.FAILED_LINUX_SOURCE,"tree":{"sha":m.FAILED_LINUX_TREE},"parents":[{"sha":m.PREVIOUS}]},f"/actions/runs/{run}":{"id":run,"repository":{"id":1460836179},"head_repository":{"id":1460836179},"event":"workflow_dispatch","head_branch":m.ORIGINAL_PARTIAL_REF.removeprefix("refs/heads/"),"head_sha":m.FAILED_LINUX_SOURCE,"path":m.WORKFLOW,"run_attempt":1,"status":"in_progress"}}
  d["/actions/jobs/162325381805"]={"id":162325381805,"name":"source-gate","run_id":run,"head_sha":m.FAILED_LINUX_SOURCE,"status":"completed","conclusion":"success","steps":[{"status":"completed","conclusion":"success"}]}
  for jid,target in m.FAILED_LINUX_JOBS.items():
   d[f"/actions/jobs/{jid}"]={"id":jid,"name":"Partial Linux/macOS unsigned isolated Worker Preview V5 ("+target+")","run_id":run,"head_sha":m.FAILED_LINUX_SOURCE,"status":"completed","conclusion":"failure","steps":[{"name":"Local source guards","conclusion":"success"},{"name":"Build locked standalone Worker exactly once (never execute)","conclusion":"failure"}]+[{"name":n,"status":"completed","conclusion":"skipped"} for n in ("Build isolated thin candidate installer exactly once","Native package inspection / exact held resource bytes")]}
  d[f"/actions/runs/{run}/artifacts?per_page=100"]={"total_count":1,"artifacts":[{"id":p["artifact"],"name":p["name"]}]}
  d[f"/actions/artifacts/{p['artifact']}"]={"id":p["artifact"],"name":p["name"],"size_in_bytes":p["size"],"digest":"sha256:"+p["sha256"],"expired":False,"workflow_run":{"id":p["run"],"head_sha":p["source"]}}
  def verify(v):
   with patch.object(m,"FAILED_LINUX_SCOPE",p):return m.verify_linux_failed_no_package(v.__getitem__,receipt,lambda _:raw)
  self.assertEqual(verify(d)["linuxPackageOutputs"],0)
  for bad in ("active-linux","built-app","linux-artifact"):
   b=copy.deepcopy(d);j=b["/actions/jobs/162325589945"]
   if bad=="active-linux":j["status"]="in_progress"
   elif bad=="built-app":j["steps"][2]["conclusion"]="success"
   else:b[f"/actions/runs/{run}/artifacts?per_page=100"]["artifacts"].append({"id":3,"name":"PARTIAL-LINUX-MACOS-UNSIGNED-NONAUTHORITATIVE-GitEverything-Refactor-Preview-V5-Worker-x86_64-unknown-linux-gnu-"+m.FAILED_LINUX_SOURCE});b[f"/actions/runs/{run}/artifacts?per_page=100"]["total_count"]=2
   with self.assertRaises(ValueError):verify(b)
 def test_exact_scope_files_and_recipe_no_ordinary_or_release(self):
  w=(m.ROOT/m.WORKFLOW).read_text()
  self.assertNotIn("\n  push:",w);self.assertNotIn("\n  pull_request:",w);self.assertNotIn("contents: write",w)
  self.assertNotIn("gh release",w);self.assertEqual(w.count("pnpm tauri build"),1);self.assertEqual(w.count("preview_worker_package.py stage"),1)
  self.assertIn("needs: [source-gate]",w);self.assertNotIn("universal-apple-darwin",w)
  self.assertEqual(w.count("            target:"),2);self.assertNotIn("runner: windows-",w);self.assertNotIn("runner: macos-",w);self.assertIn("partial-linux-macos-52462601834",w)
  self.assertFalse((m.ROOT/".github/workflows/refactor-worker-preview-candidate.yml").exists())
 def test_layout_guard_retains_exact_native_arches_and_raw_artifacts(self):
  self.assertEqual(set(m.LAYOUT),{"x86_64","aarch64"})
  for arch,p in m.LAYOUT.items():
   with self.assertRaises(ValueError):m.verify_layout_raw(b"forged",p,arch)
  w=(m.ROOT/m.WORKFLOW).read_text()
  self.assertEqual(w.count("            target:"),2)
  self.assertEqual(w.count("fetch-depth: 6"),2)
 def test_old_exact_distinct_delivery_and_quarantine_steps(self):
  names=["Set up job","Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1","Exact immutable source and scope","Run pnpm/action-setup@v6.1.1","Run actions/setup-node@v7.1.0","Exact native Rust toolchain","Actual compiled V5 identity and older/stable profile exclusion","Linux native musl prerequisites and exact Rust target","Pin x86_64 AppImage tools (ARM64 uses native Debian package)","Local source guards","Prepare isolated candidate config","Plan and apply exact candidate resource mapping before staging","Build locked standalone Worker exactly once (never execute)","Install frontend dependencies","Build isolated thin candidate installer exactly once","Guard x86_64 Linux AppImage startup","Native package inspection / exact held resource bytes",m.OLD_UPLOAD,"Preserve completed Worker and candidate bytes for independent failure inspection only",m.OLD_UPLOAD,"Post Run actions/setup-node@v7.1.0","Post Run pnpm/action-setup@v6.1.1","Post Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1","Complete job"]
  steps=[{"name":n,"status":"completed","number":i+1,"conclusion":"success" if i<12 or i>=21 else "failure" if i==12 else "skipped"} for i,n in enumerate(names)]
  m.verify_old_native_steps(steps,"x86_64")
  arm=copy.deepcopy(steps);arm[8]["conclusion"]="skipped";m.verify_old_native_steps(arm,"aarch64")
  for i,change in ((17,{"conclusion":"success"}),(19,{"conclusion":"success"}),(19,{"number":18}),(14,{"conclusion":"success"}),(18,{"name":m.OLD_UPLOAD}),(12,{"conclusion":"success"}),(17,{"status":"in_progress"})):
   bad=copy.deepcopy(steps);bad[i].update(change)
   with self.assertRaises(ValueError):m.verify_old_native_steps(bad,"x86_64")
  with self.assertRaises(ValueError):m.verify_old_native_steps(steps+[steps[-1]],"x86_64")
  with self.assertRaises(ValueError):m.verify_old_native_steps(steps[:-1],"x86_64")
if __name__=="__main__":unittest.main()
