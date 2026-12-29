"""Exact signed-core Linux MR proof policy. No app execution or raw publication."""
import copy,importlib.util,json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
a=load('e2e-historical-ledger-audit');m=load('e2e-signed-mr-review-diff-historical')
snapshot=load("e2e-signed-index-test-snapshot")
class Tests(unittest.TestCase):
    def test_exact_separate_signed_cell(self):
        p=a.signed_extra_proof(m.KEY[0],ROOT)
        self.assertFalse(p['caseAdmitted']);self.assertTrue(p['functionalCoverageSeparate'])
        k=p['eligible'][0]
        self.assertEqual(k['criteria'],['actual-private-forge-host-repo-iid','changes-diff-exact-head-line-content','review-entry-retains-mr-scope'])
        self.assertTrue(k['visualReadOnlyObservation']);self.assertFalse(k['pureAxClaim']);self.assertFalse(k['wholeFunctionalCaseClaim'])
        self.assertEqual(k['actualPrivateRequests'],81)
    def test_exact_row_and_foreign_rejection(self):
        d=json.loads(snapshot.prior_bytes(ROOT,a));rows=a.records('signed',d);self.assertEqual(len(rows),19)
        c=next(x for x in d['cells'] if x['id']==m.KEY[0]);self.assertEqual(c['verifiedResults'],[a.expected('signed',*m.KEY,ROOT)])
        for alter in (dict(platform='windows'),dict(runAttempt=2),dict(proofSha256='0'*64),dict(testedSourceSha='0'*40),dict(policy='signed-prior-delivery-v1')):
            q=copy.deepcopy(d);next(x for x in q['cells'] if x['id']==m.KEY[0])['verifiedResults'][0].update(alter)
            with self.assertRaises(ValueError):a.records('signed',q)
    def test_raw_and_geometry_fail_closed(self):
        with self.assertRaises(ValueError):m.h.open_zip(b'bad',m.SIZE,m.DIGEST)
        with self.assertRaises(ValueError):m.h.open_zip(b'bad',m.P_SIZE,m.P_DIGEST)
        self.assertTrue(m.contained([370,107,891,19],[275,107,996,38]))
        for box in ([274,107,891,19],[370,107,891,39],[370,107,0,19],[370,107,891,True]):self.assertFalse(m.contained(box,[275,107,996,38]))
if __name__=='__main__':unittest.main()
