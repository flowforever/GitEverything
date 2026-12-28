import copy,importlib.util,json,pathlib,tempfile,unittest,os
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location("m",ROOT/"scripts/e2e-historical-frozen-layers-audit.py");m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Guards(unittest.TestCase):
    def test_fixed_candidate_receipt(self):
        p=m.proof();r=m.expected()
        self.assertEqual(r['candidateKeys'],p['expectedNew89']);self.assertEqual(len(set(r['candidateKeys'])),89)
        self.assertEqual(r['candidateCount'],89);self.assertEqual(sum(r['frozenPolicyPass'].values()),129)
        self.assertEqual(sum(len(x) for x in r['excludedOverlap'].values()),40)
        self.assertFalse(r['caseAdmitted']);self.assertFalse(r['canonicalAdmissionChanged'])
        for k in ('nativeCredit','signedCredit','physicalCredit'):self.assertIs(r[k],False)
    def test_exact_upload_log_refuses_wrong_duplicate_or_digest(self):
        n='sample-exact';d='a'*64;raw=f'Uploading artifact: {n}.zip\nSHA256 digest of uploaded artifact is {d}\nArtifact {n} successfully finalized. Artifact ID 123\n'.encode()
        m.exact_upload(raw,n,d,123)
        for body,digest,id in ((raw+raw,d,123),(raw,'b'*64,123),(raw,d,124),(b'',d,123)):
            with self.assertRaises(ValueError):m.exact_upload(body,n,digest,id)
    @unittest.skipUnless(os.environ.get('GE_FROZEN_LAYER_RAW_DIR'),'optional archive-only replay; live hosted audit remains mandatory')
    def test_actual_raw_archive_replay_and_tamper(self):
        raw=pathlib.Path(os.environ['GE_FROZEN_LAYER_RAW_DIR']);p=m.proof()
        self.assertEqual(m.offline(ROOT,raw),m.expected())
        for mutation in (lambda q:q.update(sourceTree='0'*40),lambda q:q['sourceParents'].reverse(),lambda q:q['frozenPolicyModulePins'].update({'scripts/e2e-case-admission.mjs':'0'*64}),lambda q:q['rawArtifacts']['contract'].__setitem__(3,'0'*64)):
            q=copy.deepcopy(p);mutation(q)
            with tempfile.TemporaryDirectory() as td,self.assertRaises(ValueError):m.replay(ROOT,q,m.local_input(raw,q),pathlib.Path(td))
if __name__=='__main__':unittest.main()
