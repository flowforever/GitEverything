import copy,hashlib,importlib.util,json,pathlib,unittest,os
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
 p=ROOT/'scripts'/name;s=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
r=load('e2e-windows-registry-targeted-run.py');g=load('e2e-windows-registry-targeted-scope.py')
class Tests(unittest.TestCase):
 def test_exact_affected_roster_and_classic_marker(self):
  self.assertEqual(len(set(r.TESTS)),7);self.assertEqual(set(r.OLD_TESTS),g.EXPECTED_FAILURES)
  classic=r.NEW_PREFIX+'windows_classic_registry_replace_observation'
  lines=[f'test {n} ... ok' if n!=classic else f'test {n} ... WINDOWS_CLASSIC_REGISTRY_REPLACE success=false win32=5\nok' for n in r.TESTS]
  log='\n'.join(lines+['test result: ok. 7 passed; 0 failed; 0 ignored; 0 measured; 5076 filtered out; finished in 0.1s'])
  p=r.selected_results(log);self.assertEqual(p['passed'],7);self.assertEqual(p['classic'],{'success':False,'win32':5})
  self.assertEqual(r.selected_results(log.replace('success=false win32=5','success=true win32=0'))['classic'],{'success':True,'win32':0})
  for bad in (log.replace('success=false win32=5','success=false win32=0'),log.replace(lines[0],''),log.replace(lines[0],lines[1]),log.replace('7 passed','6 passed'),log.replace('WINDOWS_CLASSIC_REGISTRY_REPLACE','foreign')):
   with self.assertRaises(ValueError):r.selected_results(bad)
 def test_exact_source_product_and_manifest(self):
  self.assertEqual(hashlib.sha256(r.SXS_MANIFEST).hexdigest(),r.SXS_SHA);self.assertNotIn(b'requestedExecutionLevel',r.SXS_MANIFEST)
  self.assertEqual(g.reconstruct(g.rev('rev-parse','HEAD')),g.PRODUCT_TREE)
  self.assertEqual(hashlib.sha256((ROOT/'src-tauri/Cargo.lock').read_bytes()).hexdigest(),r.PRODUCT_LOCK_SHA)
  src=(ROOT/g.RUNNER).read_text();self.assertEqual(src.count('"test","--locked","--manifest-path","src-tauri/Cargo.toml","--lib","--no-run"'),1);self.assertNotIn('cargo build',src);self.assertIn('artifacts[0][1] is False',src)
 def test_event_exact_branch_profile_and_repo(self):
  e={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','GITHUB_REPOSITORY':g.REPO,'GITHUB_REPOSITORY_ID':str(g.REPO_ID),'GITHUB_REPOSITORY_OWNER_ID':'1191872','GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':g.REF,'GITHUB_RUN_ATTEMPT':'1','GITHUB_WORKFLOW_REF':g.REPO+'/'+g.WORKFLOW+'@'+g.REF,'GITHUB_SHA':'a'*40,'GITHUB_WORKFLOW_SHA':'a'*40};event={'ref':g.REF,'inputs':{'profile':'refactor-baseline'},'repository':{'id':g.REPO_ID,'owner':{'id':1191872}}}
  g.verify_event(e,event)
  for bad in ({**e,'GITHUB_REF':'refs/heads/master'},{**e,'GITHUB_RUN_ATTEMPT':'2'},{**e,'GITHUB_REPOSITORY_ID':'1'}):
   with self.assertRaises(ValueError):g.verify_event(bad,event)
  with self.assertRaises(ValueError):g.verify_event(e,{**event,'inputs':{'profile':'daily'}})
 def test_prior_wrong_bytes_and_optional_actual(self):
  with self.assertRaises(ValueError):g.verify_prior_raw(b'foreign bytes')
  if os.environ.get('GE_TARGETED_PRIOR_RAW'):
   p=g.verify_prior_raw(pathlib.Path(os.environ['GE_TARGETED_PRIOR_RAW']).read_bytes());self.assertEqual((p['actualPassed'],p['actualFailed']),(576,3))
 def test_prior_targeted_actual_and_gate_before_compile(self):
  with self.assertRaises(ValueError):g.targeted_raw(b'foreign')
  if os.environ.get('GE_TARGETED_FAILED_RAW'):
   p=g.targeted_raw(pathlib.Path(os.environ['GE_TARGETED_FAILED_RAW']).read_bytes());self.assertEqual((p['actualFailed'],p['win32Error']),(7,87))
  src=(ROOT/g.RUNNER).read_text();self.assertLess(src.index('qualified=primitive.run('),src.index('exe=cargo_image(proof)'));self.assertIn('qualified["complete"] is True and qualified["cleanupComplete"] is True',src)
  native=(ROOT/'src-tauri/src/extensions/registry/windows_commit.rs').read_text();self.assertIn('RootDirectory).write(std::ptr::null_mut())',native);self.assertIn('if replace{FileRenameInfoEx}else{FileRenameInfo}',native);self.assertIn('name.push(0)',native)
  primitive=(ROOT/g.PRIMITIVE).read_text();self.assertIn('row.RootDirectory=None',primitive);self.assertIn('return (22 if replace else 3),buf',primitive);self.assertIn('rename(b,target,False,False)',primitive);self.assertIn('identity(held)==aid and bytes_at(held)==b"old"',primitive)
if __name__=='__main__':unittest.main()
