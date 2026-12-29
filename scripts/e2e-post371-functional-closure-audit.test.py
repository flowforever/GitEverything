import importlib.util,pathlib,unittest
p=pathlib.Path(__file__).with_name('e2e-post371-functional-closure-audit.py');s=importlib.util.spec_from_file_location('group',p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Checks(unittest.TestCase):
 def renderer(self):
  return {'candidateKeys':[m.ag.KEY],'candidateOnly':True,'candidateCount':1,'proofSha256':m.ag.PROOF_SHA,'historicalRendererCompleteSuite':True,'contractCredit':False,'caseAdmitted':False,'canonicalAdmissionChanged':False,'nativeCredit':False,'signedCredit':False,'physicalCredit':False}
 def test_exact_seven_distinct(self):
  r=m.join(m.c.result(m.c.fixed()),self.renderer());self.assertEqual(len(set(r['candidateKeys'])),7);self.assertEqual(r['prospectiveHistoricalCells'],180);self.assertEqual(r['canonicalCells'],15)
 def test_cross_credit_rejected(self):
  with self.assertRaises(ValueError):m.join(m.c.result(m.c.fixed()),{**self.renderer(),'contractCredit':True})
  with self.assertRaises(ValueError):m.join({**m.c.result(m.c.fixed()),'nativeCredit':True},self.renderer())
 def test_exact_ledger_union_and_duplicate_rejection(self):
  r=m.join(m.c.result(m.c.fixed()),self.renderer());out=m.ledger(m.ROOT,r)
  self.assertEqual(len(set(out['historicalFunctionalKeys'])),180);self.assertTrue(out['mergeRequired']);self.assertNotIn('independentLiveReplay',r)
  for keys in (r['candidateKeys'][:-1],r['candidateKeys'][:-1]+[r['candidateKeys'][0]],r['candidateKeys'][:-1]+['GE-AG-002/contract/linux']):
   with self.assertRaises(ValueError):m.ledger(m.ROOT,{**r,'candidateKeys':keys})
 def test_exact_prior_snapshot(self):self.assertEqual(m.ag.snapshot_check(m.ROOT)['priorHistoricalCells'],173)
if __name__=='__main__':unittest.main()
