import copy,importlib.util,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('combined',ROOT/'scripts/e2e-post375-sec002-audit.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_disjoint_historical_one_cell_requires_merge(self):
  p=m.sec.proof(ROOT);r=m.combined(ROOT,p)
  self.assertEqual((r['verifiedHistoricalFunctionalCount'],r['canonicalCount'],r['historicalNativeCount'],r['combinedNativeCount'],r['signedCoreCount']),(183,15,33,36,19))
  self.assertEqual(len(set(r['historicalFunctionalKeys'])),183);self.assertEqual(r['newRows'],[{'key':m.KEY,'level':'native','platform':'linux','policy':m.sec.POLICY,'proofSha256':m.sec.SHA}]);self.assertTrue(r['mergeRequired'])
  for k in ['caseAdmitted','canonicalAdmissionChanged','signedCredit','physicalCredit','freshPerformanceCredit','arbitraryGeneralEgressCredit']:self.assertIs(r[k],False)
 def test_wrong_raw_log_or_scope_receipt_rejected(self):
  p=m.sec.proof(ROOT)
  for key in ['verifiedRaw','verifiedJobLogs','requiredCategories']:
   bad=copy.deepcopy(p);bad[key]={}
   with self.assertRaises(ValueError):m.combined(ROOT,bad)
  bad=copy.deepcopy(p);bad['verifiedRaw']['linux/network']['deniedTcpConnections']=1
  with self.assertRaises(ValueError):m.combined(ROOT,bad)
  bad=copy.deepcopy(p);bad['realAccountClaimed']=True
  with self.assertRaises(ValueError):m.combined(ROOT,bad)
if __name__=='__main__':unittest.main()
