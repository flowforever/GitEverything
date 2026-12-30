import importlib.util,json,os,pathlib,subprocess,tempfile,unittest
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-native-linux-product-retention.py");s=importlib.util.spec_from_file_location("m",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_driver_registration(self):
  with patch.object(m,"command",return_value=b"other v1.0.0:\n    other\ntauri-driver v2.1.0:\n    tauri-driver\n"):
   self.assertEqual(m.driver_registration(),"tauri-driver v2.1.0:\n    tauri-driver")
  for bad in [b"tauri-driver v2.2.0:\n    tauri-driver\n",b"tauri-driver v2.1.0:\n    foreign\n",b"tauri-driver v2.1.0:\n    tauri-driver\n    foreign\n"]:
   with patch.object(m,"command",return_value=bad):
    with self.assertRaises(ValueError):m.driver_registration()
 def test_reviewed_control_bytes_and_named_failure_guards(self):
  m.check_controls()
  w=(m.ROOT/".github/workflows/e2e-regression.yml").read_text()
  self.assertIn("steps.current_native_product_ordinary.outcome == 'success'",w)
  self.assertIn("steps.current_native_product_bind.outcome == 'success'",w)
  self.assertIn("steps.current_native_mr_close.outcome == 'failure'",w)
  self.assertIn("path: ${{ runner.temp }}/ge-native-mr-v4-evidence\n          if-no-files-found: error",w)
 def test_dirty_untracked_and_ignored_only_known_generated(self):
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d);(root/"node_modules").mkdir()
   with patch.object(m,"ROOT",root):
    m.audit_checkout("","!! node_modules/")
    for status,ignored in [("?? unexpected.txt",""),(" M tracked",""),("","!! .env"),("","!! unrelated/"),("","!! dist/")]:
     with self.assertRaises((ValueError,FileNotFoundError)):m.audit_checkout(status,ignored)
    (root/"dist").symlink_to(root/"node_modules")
    with self.assertRaises(ValueError):m.audit_checkout("","!! dist/")
 def test_upload_outputs_and_local_receipt_exact(self):
  source={"run":123,"attempt":1,"sourceSha":"a"*40};digest="b"*64
  env={"GE_CURRENT_PRODUCT_ARTIFACT_ID":"19","GE_CURRENT_PRODUCT_ARTIFACT_DIGEST":"c"*64}
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d);work=root/"work";work.mkdir(mode=0o700)
   with patch.object(m,"scope",return_value=source),patch.object(m,"verify_stage"),patch.object(m,"roots",return_value=(work,root/"stage")),patch.dict(os.environ,env,clear=True):
    expected=m.bind_upload(digest);self.assertEqual(expected["artifactId"],19);self.assertEqual(m.verify_upload(digest),expected)
    for key,bad in [("GE_CURRENT_PRODUCT_ARTIFACT_ID","019"),("GE_CURRENT_PRODUCT_ARTIFACT_DIGEST","d"*64),("GE_CURRENT_PRODUCT_ARTIFACT_DIGEST","wrong")]:
     with patch.dict(os.environ,{key:bad}):
      with self.assertRaises(ValueError):m.verify_upload(digest)
    with self.assertRaises(ValueError):m.verify_upload("0"*64)
    with self.assertRaises(FileExistsError):m.bind_upload(digest)
 def test_actual_pr_scope_and_wrong_ref_head_control(self):
  from types import SimpleNamespace
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d);head="a"*40;merge="b"*40;tree="c"*40
   event={"number":380,"repository":{"id":1460836179,"owner":{"id":1191872},"full_name":"flowforever/GitEverything"},"pull_request":{"number":380,"head":{"repo":{"id":1460836179},"ref":m.BRANCH,"sha":head},"base":{"repo":{"id":1460836179},"ref":"master","sha":m.BASE}}}
   ep=root/"event.json";ep.write_text(json.dumps(event))
   env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","GITHUB_JOB":"native-linux","GE_FRESH_PRODUCT":"true","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_EVENT_NAME":"pull_request","GITHUB_RUN_ATTEMPT":"1","GITHUB_HEAD_REF":m.BRANCH,"GITHUB_BASE_REF":"master","GITHUB_EVENT_PATH":str(ep),"GITHUB_WORKSPACE":str(root),"GITHUB_REF":"refs/pull/380/merge","GITHUB_SHA":merge,"GITHUB_RUN_ID":"123"}
   def git(*args):
    if args==("rev-parse","HEAD"):return merge
    if args==("rev-parse","HEAD^{tree}"):return tree
    if args[:3]==("show","-s","--format=%P"):return m.BASE+" "+head
    if args[0]=="ls-tree":
     f=args[-1];return f"100644 blob {m.PRODUCT[f]}\t{f}"
    if args[0]=="status":return ""
    raise AssertionError(args)
   src=SimpleNamespace(check_source=lambda event,e,producer:{"head":head,"source":merge,"tree":tree,"base":m.BASE,"productFixTree":m.PRODUCT_FIX_TREE})
   spec=SimpleNamespace(loader=SimpleNamespace(exec_module=lambda _:None))
   with patch.object(m,"ROOT",root),patch.object(m,"git",side_effect=git),patch.object(m,"check_controls"),patch("importlib.util.spec_from_file_location",return_value=spec),patch("importlib.util.module_from_spec",return_value=src):
    self.assertEqual(m.scope(env)["sourceSha"],merge)
    for k,v in [("GITHUB_REF","refs/pull/77/merge"),("GITHUB_HEAD_REF","other"),("GITHUB_SHA","0"*40),("GITHUB_EVENT_NAME","workflow_dispatch"),("GITHUB_JOB","other"),("GE_FRESH_PRODUCT","false")]:
     with self.assertRaises(ValueError):m.scope({**env,k:v})
    ep.write_text(json.dumps({**event,"number":77}))
    with self.assertRaises(ValueError):m.scope(env)
    ep.write_text(json.dumps(event))
    with patch.object(m,"check_controls",side_effect=ValueError("bad control")):
     with self.assertRaises(ValueError):m.scope(env)
 def test_actual_ignore_rules_exact_matching_no_widening_and_quarantine_boundary(self):
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d);subprocess.run(["git","-C",d,"init","-q"],check=True)
   rt=root/"src-tauri";rt.mkdir()
   (rt/".gitignore").write_text("# Generated by Cargo\n# will have compiled files and executables\n/target/\n\n# Generated by Tauri\n# will have schema files for capabilities auto-completion\n/gen/schemas\n")
   subprocess.run(["git","-C",d,"add","src-tauri/.gitignore"],check=True)
   subprocess.run(["git","-C",d,"-c","user.name=Fixture","-c","user.email=fixture@invalid","commit","-qm","ignore rules"],check=True)
   (rt/"gen/schemas").mkdir(parents=True);(rt/"gen/schemas/linux-schema.json").write_text("{}")
   (rt/"target").mkdir();(rt/"target/compiled").write_text("fixture")
   def git(*args):return subprocess.check_output(["git","-C",d,*args],text=True).strip()
   with patch.object(m,"ROOT",root),patch.object(m,"git",side_effect=git):
    old=git("status","--porcelain","--ignored","--untracked-files=normal");self.assertIn("!! src-tauri/gen/",old)
    report,unknown=m.actual_ignored();self.assertTrue(report["qualified"]);self.assertEqual(unknown,[]);self.assertIn("src-tauri/gen/schemas/",report["knownGenerated"])
    old_report,old_unknown=m.ignored_diagnostic("",old);self.assertFalse(old_report["qualified"]);self.assertEqual(old_unknown,["!! src-tauri/gen/"]);self.assertTrue(m.quarantine_safe(old_unknown));self.assertFalse(m.quarantine_safe(["!! .env"]))
    self.assertRaises(ValueError,m.audit_checkout,"","!! src-tauri/gen/")
    schema=rt/"gen/schemas/linux-schema.json"
    for bad in (b"{",b"[]",b"null",b'{"a":1,"a":2}',b'{"x":NaN}',b'{"x":1e999}',b'{"x":-1e999}',b"\xff"):
     schema.write_bytes(bad);self.assertFalse(m.quarantine_safe(old_unknown))
    schema.write_text('{"title":"Capability","type":"object"}');self.assertTrue(m.quarantine_safe(old_unknown))
    alias=rt/"gen/schemas/alias.json";os.link(schema,alias);self.assertFalse(m.quarantine_safe(old_unknown));alias.unlink()

    (rt/"gen/extra").write_text("unexpected");self.assertFalse(m.quarantine_safe(old_unknown))
    self.assertRaises(ValueError,m.actual_ignored)
    (rt/"gen/extra").unlink();(rt/"gen/schemas/other.json").symlink_to(rt/"gen/schemas/linux-schema.json");self.assertFalse(m.quarantine_safe(old_unknown))
 def test_bounded_unknown_hashes_only(self):
  r,unknown=m.ignored_diagnostic("", "!! .env\n"+"\n".join("!! private-"+str(i) for i in range(100)))
  self.assertFalse(r["qualified"]);self.assertEqual(r["unknownCount"],101);self.assertTrue(r["unknownTruncated"]);self.assertEqual(len(r["unknownRowSha256"]),64);self.assertNotIn(".env",json.dumps(r));self.assertNotIn("private-",json.dumps(r))
 def test_scope_never_local(self):
  with self.assertRaises(ValueError):m.scope({})
 def test_held_owned_copy_only_source_hardlink_allowed(self):
  with tempfile.TemporaryDirectory() as d:
   p=pathlib.Path(d)/"f";p.write_bytes(b"abc");q=p.parent/"alias";os.link(p,q)
   self.assertEqual(m.read_held(p,8,(1,2)),b"abc")
   with self.assertRaises(ValueError):m.read_held(p,8)
   q.unlink();q.symlink_to(p)
   with self.assertRaises(ValueError):m.read_held(q,8)
 def test_stage_complete_bytes_context_and_tamper(self):
  elf=b"\x7fELF\x02\x01"+b"\x00"*12+b"\x3e\x00"+b"fixture"
  with tempfile.TemporaryDirectory() as d:
   root=pathlib.Path(d);work=root/"build";stage=root/"sealed";stage.mkdir(mode=0o700)
   source={"sourceSha":"a"*40};runtime={"image":"exact"}
   files={"gitdesktop":elf,"tauri-driver":elf,"test-config.json":m.CONFIG}
   for n,b in files.items():m.exclusive(stage/n,b,0o400)
   # Mock only live context and input lock reads, never the held stage checks.
   mock_root=root/"repo";(mock_root/"src-tauri").mkdir(parents=True);(mock_root/"src-tauri/Cargo.lock").write_bytes(b"lock");(mock_root/"pnpm-lock.yaml").write_bytes(b"p")
   manifest={"schemaVersion":1,"source":source,"runtime":runtime,"productionPackage":False,"historicalAdmission":False,"build":{"flavor":"Linux x64 profile-neutral Native no-bundle","driverRegistration":"tauri-driver v2.1.0:\n    tauri-driver","configSha256":m.sha(m.CONFIG),"cargoLock":m.sha(b"lock"),"pnpmLock":m.sha(b"p")},"files":{n:{"size":len(b),"sha256":m.sha(b)} for n,b in files.items()}}
   raw=json.dumps(manifest).encode();m.exclusive(stage/"manifest.json",raw,0o400)
   with patch.object(m,"scope",return_value=source),patch.object(m,"runtime",return_value=runtime),patch.object(m,"roots",return_value=(work,stage)),patch.object(m,"ROOT",mock_root),patch.object(m,"driver_registration",return_value="tauri-driver v2.1.0:\n    tauri-driver"):
    self.assertEqual(m.verify_stage(m.sha(raw)),files)
    with self.assertRaises(ValueError):m.verify_stage("0"*64)
    with patch.object(m,"runtime",return_value={"image":"other"}):
     with self.assertRaises(ValueError):m.verify_stage(m.sha(raw))
    (stage/"gitdesktop").chmod(0o600);(stage/"gitdesktop").write_bytes(elf+b"wrong");(stage/"gitdesktop").chmod(0o400)
    with self.assertRaises(ValueError):m.verify_stage(m.sha(raw))
if __name__=="__main__":unittest.main()
