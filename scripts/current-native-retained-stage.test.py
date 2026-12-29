import importlib.util,unittest
from pathlib import Path
p=Path(__file__).with_name("current-native-retained-stage.py");s=importlib.util.spec_from_file_location("m",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_runtime_no_normalization(self):
  expected={str(i):"actual-"+str(i) for i in range(11)}
  self.assertTrue(m.context_matches({"tools":{**expected,"tauriDriverCargoRegistration":"initial producer"}},expected)["qualified"])
  for key in expected:
   actual={**expected,key:expected[key]+" "};r=m.context_matches({"tools":expected},actual)
   self.assertFalse(r["qualified"]);self.assertEqual(r["mismatchedFields"],[key])
  with self.assertRaises(ValueError):m.context_matches({"tools":expected},{**expected,"extra":1})
 def test_package_delta_is_bounded_and_does_not_admit(self):
  expected=m.ROSTER.read_bytes();self.assertEqual(m.sha(expected),m.ROSTER_SHA)
  same=m.package_delta(expected,expected);self.assertEqual(same["differenceCount"],0)
  actual=expected+b"private-test:amd64=1.0\n";d=m.package_delta(expected,actual);self.assertEqual(d["differences"],[{"package":"private-test:amd64","expected":None,"actual":"1.0"}]);self.assertTrue(d["diagnosticOnly"])
  with self.assertRaises(ValueError):m.package_delta(expected,b"bad\n")
 def test_local_scope_denied(self):
  with self.assertRaises(ValueError):m.verify_host({},Path("/not-fixture"))
if __name__=="__main__":unittest.main()
