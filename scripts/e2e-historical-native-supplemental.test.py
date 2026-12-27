import copy,importlib.util,pathlib,tempfile,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('supp',ROOT/'scripts/e2e-historical-native-supplemental.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Scope(unittest.TestCase):
 def test_fixed_exact_five_and_producer_sets(self):
  self.assertEqual(set(m.CELLS),{('GE-GIT-002','windows'),('GE-GIT-002','macos'),('GE-REP-002','windows'),('GE-REP-006','linux'),('GE-REP-006','windows')})
  pins,prod=m.pins(ROOT);self.assertEqual(len(pins),12);self.assertEqual(set(prod),{'linux','windows','macos'})
  self.assertNotIn(('GE-REP-006','macos'),m.CELLS)
  with self.assertRaises(ValueError):m.expected(ROOT,'GE-APP-001','windows')
 def test_exact_manifest_and_independent_union(self):
  data=m.proof(ROOT);self.assertEqual(data['eligible'],m.scope());self.assertEqual(data,m.combine(ROOT,data['independentAudits']))
  for mutant in ['missing','wrong-policy','fake-pass','missing-proof','wrong-sha','wrong-cell']:
   aud=copy.deepcopy(data['independentAudits'])
   if mutant=='missing':aud.pop()
   elif mutant=='wrong-policy':aud[0]['policy']='new'
   elif mutant=='fake-pass':aud[0]['caseAdmitted']=True
   elif mutant=='missing-proof':aud[1]['proofs'].pop('core')
   elif mutant=='wrong-sha':aud[2]['proofs']['desktop-repo-file-manager']['archiveSha256']='0'*64
   else:aud[0]['eligible'][0]['caseId']='GE-APP-001'
   with self.assertRaises(ValueError):m.combine(ROOT,aud)
  for cell,scenarios in m.CELLS.items():
   r=m.expected(ROOT,*cell);self.assertEqual(r['sourceRuns'],[data['rawScenarios'][s] for s in scenarios]);self.assertEqual(r['runId'],max(x['runId'] for x in r['sourceRuns']))
  with tempfile.TemporaryDirectory() as td:
   path=pathlib.Path(td)/m.FILE;path.parent.mkdir(parents=True);path.write_bytes((ROOT/m.FILE).read_bytes()+b' ')
   with self.assertRaises(ValueError):m.proof(pathlib.Path(td))
if __name__=='__main__':unittest.main()
