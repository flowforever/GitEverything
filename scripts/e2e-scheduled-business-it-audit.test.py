import copy,importlib.util,json,os,pathlib,unittest,zipfile
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location('it',ROOT/'scripts/e2e-scheduled-business-it-audit.py');a=importlib.util.module_from_spec(spec);spec.loader.exec_module(a)
class Exact(unittest.TestCase):
 def test_exact_three_not_generic_coverage(self):
  self.assertEqual(set(a.REVIEWED),{'GE-MY-004','GE-WT-002','GE-DIF-003'})
  self.assertEqual({k:len(v) for k,v in a.REVIEWED.items()},{'GE-MY-004':6,'GE-WT-002':15,'GE-DIF-003':6})
  self.assertNotIn('GE-DIF-013',a.REVIEWED);self.assertIn('GE-DIF-013',a.GAPS)
  a.checked_source(ROOT)
 @unittest.skipUnless(os.getenv('GE_SCHEDULED153_RAW'),'immutable original scheduled run archives required')
 def test_exact_original_raw_and_negative_receipts(self):
  d=pathlib.Path(os.environ['GE_SCHEDULED153_RAW']);cb=(d/'github-actions-artifact-18003364027.zip').read_bytes();rb=(d/'github-actions-artifact-18005050307.zip').read_bytes()
  rows=a.raw_contract(cb);self.assertEqual([(r['caseId'],len(r['assertions'])) for r in rows],[('GE-MY-004',6),('GE-WT-002',15),('GE-DIF-003',6)])
  self.assertEqual(a.raw_renderer(rb)['newWholeRendererCases'],0)
  for raw,fn in [(cb,a.raw_contract),(rb,a.raw_renderer)]:
   with self.assertRaises(ValueError):fn(raw[:-1]+bytes([raw[-1]^1]))
  with a.h.open_zip(cb,a.CONTRACT[2],a.CONTRACT[3]) as z:
   c=a.h.parse(z.read('contract-case-evidence.json'));v=a.h.parse(z.read('vitest-report.json'))
  for mode in ('missing','failed','duplicate','wrong-title','wrong-context'):
   q=copy.deepcopy(v);t=next(x for x in q['testResults'] if x['name'].endswith(a.M));r=next(x for x in t['assertionResults'] if x['title']==a.REVIEWED['GE-MY-004'][0][1])
   if mode=='missing':t['assertionResults'].remove(r)
   elif mode=='failed':r['status']='failed'
   elif mode=='duplicate':t['assertionResults'].append(copy.deepcopy(r))
   elif mode=='wrong-title':r['title']='unreviewed assertion'
   else:r['fullName']='wrong test suite'
   with self.assertRaises(ValueError):a.actual_contract_rows(c,q)
  for mode in ('missing-name','failed-name','wrong-scope'):
   q=copy.deepcopy(c);r=next(x for x in q['cases'] if x['id']=='GE-WT-002')
   if mode=='missing-name':r['assertions'].pop()
   elif mode=='failed-name':r['assertions'][0]['status']='failed'
   else:r['coverage']='full-case'
   with self.assertRaises(ValueError):a.actual_contract_rows(q,v)
 def test_fixed_candidate_receipt_not_admitted(self):
  p=a.h.parse((ROOT/a.PROOF_FILE).read_bytes());self.assertEqual(a.h.sha((ROOT/a.PROOF_FILE).read_bytes()),a.PROOF_SHA)
  self.assertEqual(a.h.parse((ROOT/a.CANDIDATE_FILE).read_bytes()),a.candidate_records(p,a.PROOF_SHA))
  result=a.verify_manifest(ROOT,lambda _:None,live=lambda *_:copy.deepcopy(p))
  self.assertEqual(result['candidateCount'],3);self.assertFalse(result['caseAdmitted']);self.assertFalse(result['rendererCredit']);self.assertEqual(result['wholeWorkflowConclusion'],'failure')
  for field,value in [('caseAdmitted',True),('rendererCredit',True),('wholeWorkflowConclusion','success')]:
   bad=copy.deepcopy(p);bad[field]=value
   with self.assertRaises(ValueError):a.verify_manifest(ROOT,lambda _:None,live=lambda *_:bad)
if __name__=='__main__':unittest.main()
