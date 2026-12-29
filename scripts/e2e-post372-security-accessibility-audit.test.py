import copy,importlib.util,pathlib,unittest
from unittest.mock import patch
P=pathlib.Path(__file__).with_name("e2e-post372-security-accessibility-audit.py")
S=importlib.util.spec_from_file_location("combined",P);m=importlib.util.module_from_spec(S);S.loader.exec_module(m)
class Tests(unittest.TestCase):
 def setUp(self):
  p=m.nat.proof();self.n=m.nat.result(p,[p["modes"][mode]["result"]["actualMarkers"][0] for mode in ("frozen","current")]);self.s=m.sec.proof(m.ROOT)
 def test_exact_new_counts(self):
  keys=m.parse(m.PRIOR.read_bytes())["historicalFunctionalKeys"];required=set(keys)|{m.nat.KEY,m.SEC}
  with patch.object(m,"baseline",return_value=(keys,required)):d=m.combined(m.ROOT,self.n,self.s)
  self.assertEqual([d["verifiedHistoricalFunctionalCount"],d["historicalNativeCount"],d["combinedNativeCount"],d["canonicalCount"],d["signedCoreCount"]],[182,32,35,15,19])
  self.assertTrue(d["mergeRequired"]);self.assertNotIn("independentLiveReplay",d);self.assertNotIn("GE-NAT-006/renderer-e2e/linux",d["historicalFunctionalKeys"])
 def test_missing_or_cross_scope(self):
  for n,s in ((self.n|{"nativeCredit":True},self.s),(self.n,{}),(self.n|{"candidateKeys":["GE-NAT-006/renderer-e2e/linux"]},self.s)):
   with self.assertRaises(ValueError):m.combined(m.ROOT,n,s)
 def test_actual_native_roster_at_exact_cohort(self):
  from importlib.util import spec_from_file_location,module_from_spec
  x=spec_from_file_location("scope",m.ROOT/"scripts/e2e-post372-evidence-scope.py");scope=module_from_spec(x);x.loader.exec_module(scope)
  head=m.nat.text(m.ROOT,"rev-parse","HEAD")
  if scope.paths(m.ROOT,scope.BASE,head)==set(scope.PINS)|{scope.SELF}:self.assertEqual(len(m.baseline(m.ROOT)[0]),180)
 def test_overlap_rejected(self):
  keys=m.parse(m.PRIOR.read_bytes())["historicalFunctionalKeys"];required=set(keys)|{m.nat.KEY,m.SEC}
  with patch.object(m,"baseline",return_value=(keys+[m.SEC],required)):
   with self.assertRaises(ValueError):m.combined(m.ROOT,self.n,self.s)
if __name__=="__main__":unittest.main()
