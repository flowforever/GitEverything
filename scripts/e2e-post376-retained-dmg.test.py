import importlib.util,pathlib,unittest,os
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('dmg',ROOT/'scripts/e2e-post376-retained-dmg.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_wrong_log_never_retained(self):
  with self.assertRaises(ValueError):m.verify_log(b'fake')
 @unittest.skipUnless(os.getenv('GE_POST376_LOGS'),'optional actual previous DMG log')
 def test_actual_previous_fixture(self):
  b=(pathlib.Path(os.environ['GE_POST376_LOGS'])/'pr376-dmg.log').read_bytes();r=m.verify_log(b)
  self.assertEqual(r['allowlistCount'],5);self.assertEqual(r['fixtureCount'],1)
  self.assertTrue(r['actualReadOnlyMountAndDetach']);self.assertFalse(r['authenticatedActualPreviousFixture']['artifactUploaded']);self.assertFalse(r['freshDmgFixtureRun'])
  with self.assertRaises(ValueError):m.verify_log(b[:-1])
if __name__=='__main__':unittest.main()
