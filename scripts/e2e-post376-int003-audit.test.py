import copy,importlib.util,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('combined',ROOT/'scripts/e2e-post376-int003-audit.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_disjoint_historical_one_cell_requires_merge(self):
  p=m.int003.proof(ROOT);r=m.combined(ROOT,p)
  self.assertEqual((r['verifiedHistoricalFunctionalCount'],r['canonicalCount'],r['historicalNativeCount'],r['combinedNativeCount'],r['signedCoreCount']),(184,15,34,37,19))
  self.assertEqual(len(set(r['historicalFunctionalKeys'])),184);self.assertEqual(r['newRows'],[{'key':m.KEY,'level':'native','platform':'linux','policy':m.int003.POLICY,'proofSha256':m.int003.SHA}]);self.assertTrue(r['mergeRequired'])
  for k in ['caseAdmitted','canonicalAdmissionChanged','signedCredit','physicalCredit','freshPerformanceCredit','arbitraryGeneralEgressCredit']:self.assertIs(r[k],False)
 def test_wrong_raw_log_or_scope_receipt_rejected(self):
  p=m.int003.proof(ROOT)
  for key in ['verifiedRaw','verifiedJobLogs','requiredCategories']:
   bad=copy.deepcopy(p);bad[key]={}
   with self.assertRaises(ValueError):m.combined(ROOT,bad)
  bad=copy.deepcopy(p);bad['verifiedRaw']['linux/int003-automation']['actualNativeChecks']=0
  with self.assertRaises(ValueError):m.combined(ROOT,bad)
  bad=copy.deepcopy(p);bad['realWebOrProviderClaimed']=True
  with self.assertRaises(ValueError):m.combined(ROOT,bad)
if __name__=='__main__':unittest.main()
