"""Exact historical signed Windows Sync only; no native/app execution."""
import copy,importlib.util,json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(n):
    spec=importlib.util.spec_from_file_location(n,ROOT/'scripts'/(n+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
m=load('e2e-signed-windows-sync-historical')
a=load('e2e-historical-ledger-audit')
snapshot=load("e2e-signed-index-test-snapshot")
class Tests(unittest.TestCase):
    def test_exact_sanitized_proof(self):
        p=a.signed_win_sync_proof(ROOT);e=p['eligible'][0]
        self.assertFalse(p['caseAdmitted']);self.assertTrue(p['functionalCoverageSeparate'])
        self.assertEqual(e['criteria'],['file-remote-fetch-pull-push-exact-refs','cancel-dirty-protection-no-write'])
        self.assertTrue(all(e[k] for k in ('actualSignatureReplay','exactNativeReceipts','normalExitDirtyGitUnchanged')))
        self.assertEqual((p['artifact']['id'],p['artifact']['sha256'],p['producer']['sha256']),(m.ART,m.DIGEST,m.P_DIGEST))
    def test_exact_mixed_policy_and_forged_record_rejected(self):
        d=json.loads(snapshot.prior_bytes(ROOT,a));rows=a.records('signed',d);self.assertEqual(len(rows),19)
        c=next(x for x in d['cells'] if x['id']==m.KEY[0]);self.assertEqual(c['admissionPolicy'],m.MIXED)
        self.assertEqual(c['verifiedResults'],[a.expected('signed',m.KEY[0],p,ROOT) for p in ('linux','windows')])
        mac=a.expected('signed',m.KEY[0],'macos',ROOT)
        self.assertEqual(mac['policy'],a.signed_mac_beta_cancel.POLICY);self.assertNotEqual(mac['proofSha256'],c['verifiedResults'][1]['proofSha256'])
        for mut in (lambda x:x.update(platform='macos'),lambda x:x.update(runAttempt=2),lambda x:x.update(proofSha256='0'*64),lambda x:x.update(policy='signed-git-local-sync-linux-historical-v1')):
            q=copy.deepcopy(d);mut(next(x for x in q['cells'] if x['id']==m.KEY[0])['verifiedResults'][1])
            with self.assertRaises(ValueError):a.records('signed',q)
    def test_identity_before_archive_semantic_replay(self):
        for size,digest in ((m.SIZE,m.DIGEST),(m.P_SIZE,m.P_DIGEST)):
            with self.assertRaises(ValueError):m.h.open_zip(b'bad',size,digest)
if __name__=='__main__':unittest.main(verbosity=2)
