import hashlib,importlib.util,pathlib,os,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('dmg',ROOT/'scripts/e2e-post378-signed-retained-dmg.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_fixture_job_only_fail_closed_branch_exclusion(self):
  old=m.reg.scope.git(ROOT,'show',m.reg.BASE+':'+m.WF)
  # Replay the exact merged index-admission fixture, not a later workflow.
  # The separate post379 test and hosted verifier authenticate the next guard.
  current=m.reg.scope.git(ROOT,'show','c329954d38b851d22cd8e932d3fbde5263aef755:'+m.WF)
  self.assertEqual(hashlib.sha256(current).hexdigest(),'707bb9e27a1895e9a46d26a0fd0214051018f10bdc944d01911f84c1d161dde3')
  m.fixture_job_equivalent(old,current)
  marker=b'  signed-macos-dmg-fixture:\n';a,b=current.split(marker)
  for altered in (old,a+marker+b.replace(b'test/e2e-historical-signed-macos-index',b'foreign'),a+marker+b.replace(b'macos-26-intel',b'macos-26'),a+marker+b.replace(b'cargo test --locked',b'cargo test'),a+marker+b+b'\n# unexpected fixture body'):
   with self.assertRaises(ValueError):m.fixture_job_equivalent(old,altered)
 def test_wrong_actual_log_denied(self):
  with self.assertRaises(ValueError):m.verify_log(b'bad')
 def test_exact_actual_log_if_locally_available(self):
  p=os.environ.get('GE_POST378_DMG_LOG')
  if not p:return
  raw=pathlib.Path(p).read_bytes();r=m.verify_log(raw)
  self.assertTrue(r['actualReadOnlyMountAndDetach']);self.assertFalse(r['freshDmgFixtureRun']);self.assertFalse(r['releaseVerified'])
  with self.assertRaises(ValueError):m.verify_log(raw+b'injected')
if __name__=='__main__':unittest.main()
