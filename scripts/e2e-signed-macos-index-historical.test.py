"""Exact signed Mac index admission policy and raw identity guards."""
import copy,hashlib,importlib.util,json,pathlib,subprocess,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name):
    s=importlib.util.spec_from_file_location(name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=load('e2e-signed-macos-index-historical');a=load('e2e-historical-ledger-audit');old=load('e2e-signed-index-test-snapshot')
class Tests(unittest.TestCase):
    def test_exact_proof(self):
        p=m.proof(ROOT);self.assertEqual(p['eligible'][0]['nativeReceiptSha256'],'dbe4cfa5179a5d64aec0c5235317d316abca60f5fec038193e0388c0f8b118bc')
        self.assertFalse(p['caseAdmitted']);self.assertTrue(p['functionalCoverageSeparate'])
        self.assertEqual(p['artifact'],{'job':m.JOB,'id':m.ART,'size':m.SIZE,'sha256':m.DIGEST})
        self.assertEqual(p['producer'],{'run':m.s.RUN,'job':m.P_JOB,'id':m.P_ART,'size':m.P_SIZE,'sha256':m.P_DIGEST})
    def test_exact_current_append_only(self):
        before=json.loads(old.prior_bytes(ROOT,a));current=json.loads((ROOT/a.SIGNED_LEDGER).read_bytes())
        if any((c['id'],r['platform']) in a.signed_mac_beta_cancel.KEYS for c in current['cells'] for r in c['verifiedResults']):
            raw=subprocess.check_output(["git","-C",str(ROOT),"show","c329954d38b851d22cd8e932d3fbde5263aef755:"+a.SIGNED_LEDGER],timeout=30)
            self.assertEqual(hashlib.sha256(raw).hexdigest(),"77be53c26ab641fc180e925f4b2025ffd4eae4ffd77a3b8ed9afb5b095b4579b")
            previous=json.loads(raw);self.assertTrue(a.require_mac_beta_cancel_append(ROOT,previous,current));current=previous
        self.assertTrue(a.require_mac_index_append(ROOT,before,current));self.assertEqual(len(a.records('signed',current)),20)
        for patch in (dict(runAttempt=2),dict(platform='windows'),dict(testedTree='0'*40),dict(proofSha256='0'*64),dict(policy='foreign')):
            d=copy.deepcopy(current);next(c for c in d['cells'] if c['id']==m.KEY[0])['verifiedResults'][-1].update(patch)
            with self.assertRaises(ValueError):a.require_mac_index_append(ROOT,before,d)
        d=copy.deepcopy(current);c=next(c for c in d['cells'] if c['id']==m.KEY[0]);c['verifiedResults'].append(c['verifiedResults'][-1])
        with self.assertRaises(ValueError):a.require_mac_index_append(ROOT,before,d)
        with self.assertRaises(ValueError):m.expected(ROOT,m.KEY[0],'windows')
    def test_raw_identity_guards(self):
        for n,d in ((m.SIZE,m.DIGEST),(m.P_SIZE,m.P_DIGEST)):
            with self.assertRaises(ValueError):m.h.open_zip(b'bad',n,d)
if __name__=='__main__':unittest.main()
