"""Local anti-false-pass guards only, no historical CI admission claim."""
import copy,importlib.util,pathlib,unittest
spec=importlib.util.spec_from_file_location('ledger',pathlib.Path(__file__).with_name('e2e-historical-ledger-audit.py'))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
class Guards(unittest.TestCase):
    def native(self):
        return {'schemaVersion':1,'scope':'historical-native-instrumented-functional','baseline':p.BASELINE,'canonicalNativeDenominator':96,'canonicalBaselineGateChanged':False,'verifiedResults':[]}
    def signed(self):
        ids=['delivery-authenticity','delivery-install-launch-remove','delivery-upgrade-old-profile-rollback','core-open-restart-identity','core-git-index-commit','core-git-local-sync','core-worktree-repo','core-mr-review-diff','core-agent-session']
        return {'schemaVersion':1,'scope':'signed-production-package-core','functionalCoverageSeparate':True,'pilotEvidenceAdmissible':False,'release':{'sourceSha':p.h.B,'sourceTree':p.h.BT},'cells':[{'id':i,'platforms':['linux','windows','macos'],'admissionPolicy':'not-implemented','verifiedResults':[]} for i in ids]}
    def test_manifest_bytes_match_exact_pins(self):
        self.assertFalse(p.proof('native',p.ROOT)['audit']['caseAdmitted'])
        self.assertFalse(p.desktop.proof(p.ROOT)['audit']['caseAdmitted'])
        self.assertFalse(p.proof('signed',p.ROOT)['audit']['caseAdmitted'])
    def test_empty_never_audits(self):
        self.assertFalse(p.select({},p.records('native',self.native()),{'scripts/e2e-historical-ledger-audit.py'},'native'))
        self.assertFalse(p.select({},p.records('signed',self.signed()),{'scripts/e2e-signed-core-readiness.mjs'},'signed'))
    def test_future_native_admission_needs_live_audit(self):
        x=self.native();x['verifiedResults']=[p.expected('native',c,'linux') for c in p.h.CASES]+[p.expected('native',c,platform) for c,platform in p.desktop.CELLS]
        n=p.records('native',x);self.assertEqual(len(n),13)
        self.assertTrue(p.select({},n,set(),'native'));self.assertFalse(p.select(n,n,{'README.md'},'native'))
        self.assertTrue(p.select(n,n,{'scripts/e2e-historical-scope-audit.py'},'native'))
        with self.assertRaises(ValueError):p.select(n,{},set(),'native')
    def test_signed_only_seven_needs_live_audit(self):
        d=self.signed()
        for c in d['cells']:
            if c['id'] in p.SIGNED_PLATFORMS:
                c['admissionPolicy']='signed-prior-delivery-v1';c['verifiedResults']=[p.expected('signed',c['id'],platform) for platform in p.SIGNED_PLATFORMS[c['id']]]
        n=p.records('signed',d);self.assertEqual(len(n),7);self.assertTrue(p.select({},n,set(),'signed'))
        self.assertTrue(p.select(n,n,{p.PRIOR+'/provenance.json'},'signed'))
        self.assertFalse(p.select(n,n,{'README.md'},'signed'))
    def test_new_scope_requires_actual_independent_verifier_result(self):
        for k in ('native','signed'):
            m=p.proof(k,p.ROOT);calls=[]
            def good(*args):calls.append(args);return copy.deepcopy(m['audit'])
            def wrong(*args):return {**m['audit'],'attempt':99}
            self.assertFalse(p.verify_live(k,p.ROOT,m,False,good,good));self.assertEqual(calls,[])
            self.assertTrue(p.verify_live(k,p.ROOT,m,True,good,good));self.assertEqual(len(calls),1)
            with self.assertRaises(ValueError):p.verify_live(k,p.ROOT,m,True,wrong,wrong)
            with self.assertRaises(ValueError):p.verify_live(k,p.ROOT,m,True,lambda *_:{**m['audit'],'caseAdmitted':True},lambda *_:{**m['audit'],'caseAdmitted':True})
    def test_wrong_proof_source_platform_and_partial_case_rejected(self):
        x=self.native();x['verifiedResults']=[p.expected('native','GE-APP-001','linux')]
        for k,v in [('id','GE-SEC-001'),('platform','macos'),('proofSha256','0'*64),('runAttempt',2),('testedSourceSha','0'*40),('conclusion','failed')]:
            q=copy.deepcopy(x);q['verifiedResults'][0][k]=v
            with self.subTest(k=k),self.assertRaises(ValueError):p.records('native',q)
        with self.assertRaises(ValueError):p.expected('signed','delivery-install-launch-remove','linux')
    def test_duplicate_and_changed_admission_rejected(self):
        x=self.native();r=p.expected('native','GE-WT-003','linux');x['verifiedResults']=[r,r]
        with self.assertRaises(ValueError):p.records('native',x)
        x['verifiedResults']=[r];old=p.records('native',x);new=copy.deepcopy(old);new[('GE-WT-003','linux')]['runId']=1
        with self.assertRaises(ValueError):p.select(old,new,set(),'native')
if __name__=='__main__':unittest.main()
