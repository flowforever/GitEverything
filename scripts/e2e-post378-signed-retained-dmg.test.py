import importlib.util,pathlib,os,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('dmg',ROOT/'scripts/e2e-post378-signed-retained-dmg.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_wrong_actual_log_denied(self):
  with self.assertRaises(ValueError):m.verify_log(b'bad')
 def test_exact_actual_log_if_locally_available(self):
  p=os.environ.get('GE_POST378_DMG_LOG')
  if not p:return
  raw=pathlib.Path(p).read_bytes();r=m.verify_log(raw)
  self.assertTrue(r['actualReadOnlyMountAndDetach']);self.assertFalse(r['freshDmgFixtureRun']);self.assertFalse(r['releaseVerified'])
  with self.assertRaises(ValueError):m.verify_log(raw+b'injected')
if __name__=='__main__':unittest.main()
