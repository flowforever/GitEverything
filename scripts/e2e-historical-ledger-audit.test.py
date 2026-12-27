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
    def test_three_independent_signed_linux_proofs_only(self):
        d=self.signed()
        for c in d['cells']:
            if c['id'] in p.SIGNED_PLATFORMS:
                c['admissionPolicy']='signed-prior-delivery-v1';c['verifiedResults']=[p.expected('signed',c['id'],platform) for platform in p.SIGNED_PLATFORMS[c['id']]]
            if c['id'] in p.SIGNED_EXTRA:
                c['verifiedResults']=[p.expected('signed',c['id'],'linux')];c['admissionPolicy']=c['verifiedResults'][0]['policy']
        rows=p.records('signed',d);self.assertEqual(len(rows),10)
        for c in p.SIGNED_EXTRA:
            a=p.signed_extra_proof(c,p.ROOT);self.assertIs(a['caseAdmitted'],False)
            calls=[]
            def good(*args):calls.append(args);return copy.deepcopy(a)
            self.assertTrue(p.verify_signed_extra(c,p.ROOT,{},rows,set(),good));self.assertEqual(len(calls),1)
            self.assertFalse(p.verify_signed_extra(c,p.ROOT,rows,rows,{'README.md'},good));self.assertEqual(len(calls),1)
            self.assertTrue(p.verify_signed_extra(c,p.ROOT,rows,rows,{p.signed_extra_pin(c)[0]},good));self.assertEqual(len(calls),2)
            for bad in [{**a,'caseAdmitted':True},{**a,'attempt':2},{**a,'eligible':[]},{**a,'source':'0'*40}]:
                with self.assertRaises(ValueError):p.verify_signed_extra(c,p.ROOT,{},rows,set(),lambda *_:bad)
            with self.assertRaises(ValueError):p.verify_signed_extra(c,p.ROOT,rows,{},set(),good)
            for platform in ('windows','macos'):
                with self.assertRaises(ValueError):p.expected('signed',c,platform)
            for field,value in [('platform','windows'),('proofSha256','0'*64),('runAttempt',2),('policy','signed-prior-delivery-v1'),('testedSourceSha','0'*40),('conclusion','failed')]:
                q=copy.deepcopy(d);next(x for x in q['cells'] if x['id']==c)['verifiedResults'][0][field]=value
                with self.assertRaises(ValueError):p.records('signed',q)
            q=copy.deepcopy(d);x=next(x for x in q['cells'] if x['id']==c);x['verifiedResults'].append(x['verifiedResults'][0])
            with self.assertRaises(ValueError):p.records('signed',q)
    def test_exact_supplemental_scope_does_not_replay_unchanged_original_rows(self):
        legacy={('GE-GIT-002','linux'):p.expected('native','GE-GIT-002','linux')}
        changed={'scripts/e2e-historical-ledger-audit.py'}
        self.assertFalse(p.legacy_should_replay(legacy,legacy,changed,'native',True))
        self.assertTrue(p.legacy_should_replay(legacy,legacy,changed,'native',False))
        extra={**legacy,('GE-REP-001','linux'):p.expected('native','GE-REP-001','linux')}
        self.assertTrue(p.legacy_should_replay(legacy,extra,changed,'native',True))
        with self.assertRaises(ValueError):p.legacy_should_replay(legacy,{},changed,'native',True)
    def test_supplemental_records_require_exact_multi_source_union(self):
        x=self.native();x['verifiedResults']=[p.expected('native',c,platform) for c,platform in p.supp.CELLS]
        self.assertEqual(len(p.records('native',x)),5)
        for field,value in [('sourceRuns',[]),('runId',1),('proofSha256','0'*64),('conclusion','failed')]:
            bad=copy.deepcopy(x);bad['verifiedResults'][0][field]=value
            with self.assertRaises(ValueError):p.records('native',bad)
        with self.assertRaises(ValueError):p.expected('native','GE-REP-006','macos')
    def test_two_exact_native_ai_candidates_no_other_platform(self):
        x=self.native();x['verifiedResults']=[p.expected('native',case,platform) for case,platform in p.NATIVE_AI]
        self.assertEqual(len(p.records('native',x)),2)
        for case,platform in p.NATIVE_AI:
            self.assertFalse(p.native_ai_proof((case,platform),p.ROOT)['audit']['caseAdmitted'])
            for foreign in ('windows','macos'):
                with self.assertRaises(ValueError):p.expected('native',case,foreign)
            q=copy.deepcopy(x);next(r for r in q['verifiedResults'] if r['id']==case)['proofSha256']='0'*64
            with self.assertRaises(ValueError):p.records('native',q)
if __name__=='__main__':unittest.main()
