import importlib.util,pathlib,unittest,os
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('reg',ROOT/'scripts/e2e-post376-retained-regression.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_fixed_retained_roster(self):
  d=m.expected();self.assertEqual(set(d),{'contract','renderer','linux','windows','macos','native-linux','native-windows','native-macos'})
  self.assertEqual(sum('sealedArtifact' in x for x in d.values()),3);self.assertEqual(sum('nativeArtifact' in x for x in d.values()),3)
  self.assertEqual(sum('artifact' in x for x in d.values()),2)
  with self.assertRaises(ValueError):m.prior_log(b'fake')
 @unittest.skipUnless(os.getenv('GE_POST376_LOGS'),'optional actual prior log replay')
 def test_actual_previous_log(self):
  b=(pathlib.Path(os.environ['GE_POST376_LOGS'])/'pr376-reg.log').read_bytes();self.assertEqual(m.prior_log(b)['retained'],m.expected())
  with self.assertRaises(ValueError):m.prior_log(b[:-1])
if __name__=='__main__':unittest.main()
