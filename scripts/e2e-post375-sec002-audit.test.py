import copy,importlib.util,json,pathlib,subprocess,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('combined',ROOT/'scripts/e2e-post375-sec002-audit.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
def load_signed_fixture(name):
 spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/(name+'.py'));v=importlib.util.module_from_spec(spec);spec.loader.exec_module(v);return v
snapshot=load_signed_fixture('e2e-signed-index-test-snapshot')
signed_audit=load_signed_fixture('e2e-historical-ledger-audit')
class Tests(unittest.TestCase):
 def test_exact_disjoint_historical_one_cell_requires_merge(self):
  p=m.sec.proof(ROOT)
  # Preserve the original historical SEC002 exact 33-row verifier against its
  # immutable squash content, not the later independently reviewed INT003 row.
  prior=subprocess.check_output(["git","-C",str(ROOT),"show","5108d272ac14c80ab342eb407f22e95d151c1232:test/e2e/catalog/historical-native.json"],timeout=30)
  path=ROOT/"test/e2e/catalog/historical-native.json";current=json.loads(path.read_bytes());old=json.loads(prior)
  later=[r for r in current["verifiedResults"] if (r["id"],r["platform"])==("GE-INT-003","linux")]
  self.assertEqual([r for r in current["verifiedResults"] if (r["id"],r["platform"])!=("GE-INT-003","linux")],old["verifiedResults"])
  if later:
   i=importlib.util.spec_from_file_location("int003",ROOT/"scripts/e2e-historical-native-int003-linux-audit.py");x=importlib.util.module_from_spec(i);i.loader.exec_module(x)
   self.assertEqual(later,[x.expected(ROOT,"GE-INT-003","linux")])
  signedpath=ROOT/snapshot.FILE;signedprior=snapshot.prior_bytes(ROOT,signed_audit)
  # This positive replay verifies the historical merged catalog, not the
  # current product catalog, which may legitimately add new candidate evidence.
  catalogpath=ROOT/"test/e2e/catalog/cases.json";catalogprior=m.raw(ROOT,m.BASE,"test/e2e/catalog/cases.json")
  read=pathlib.Path.read_bytes
  with patch.object(pathlib.Path,"read_bytes",lambda self:catalogprior if self==catalogpath else prior if self==path else signedprior if self==signedpath else read(self)):
   r=m.combined(ROOT,p)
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
