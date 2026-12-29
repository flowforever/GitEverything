"""Signed-only Mac integrated restart proof policy; no native execution."""
import copy,importlib.util,json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(n):
    spec=importlib.util.spec_from_file_location(n,ROOT/'scripts'/(n+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
a=load('e2e-historical-ledger-audit');m=a.signed_mac_restart
snapshot=load("e2e-signed-index-test-snapshot")
class Tests(unittest.TestCase):
    def test_exact_sanitized_manifest(self):
        p=a.signed_mac_restart_proof(ROOT);self.assertFalse(p['caseAdmitted']);self.assertTrue(p['functionalCoverageSeparate'])
        self.assertEqual(p['eligible'][0]['criteria'],['real-user-entry-exact-checkout','restart-restores-exact-checkout-no-duplicate-instance'])
        self.assertTrue(p['eligible'][0]['sameLifecycleDuplicateRetired']);self.assertFalse(p['eligible'][0]['automaticTabRestoreClaim'])
        self.assertEqual(p['artifact']['sha256'],m.DIGEST);self.assertEqual(p['producer']['sha256'],m.P_DIGEST)
    def test_mixed_policy_and_foreign_platform(self):
        d=json.loads(snapshot.prior_bytes(ROOT,a));rows=a.records('signed',d);self.assertEqual(len(rows),19)
        c=next(x for x in d['cells'] if x['id']==m.KEY[0]);self.assertEqual(c['admissionPolicy'],a.signed_win_restart.MIXED)
        self.assertEqual(c['verifiedResults'],[a.expected('signed',m.KEY[0],platform,ROOT) for platform in ('linux','macos','windows')])
        for mut in (lambda x:x.update(platform='windows'),lambda x:x.update(runAttempt=2),lambda x:x.update(proofSha256='0'*64),lambda x:x.update(policy='signed-open-restart-linux-historical-v1')):
            q=copy.deepcopy(d);mut(next(x for x in q['cells'] if x['id']==m.KEY[0])['verifiedResults'][1])
            with self.assertRaises(ValueError):a.records('signed',q)
    def test_no_archive_semantics_before_exact_identity(self):
        with self.assertRaises(ValueError):m.h.open_zip(b'bad',m.SIZE,m.DIGEST)
        with self.assertRaises(ValueError):m.h.open_zip(b'bad',m.P_SIZE,m.P_DIGEST)
if __name__=='__main__':unittest.main()
