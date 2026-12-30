import json
"""Local anti-false-pass guards only, no historical CI admission claim."""
import copy,hashlib,importlib.util,pathlib,unittest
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
        with self.assertRaises(ValueError):p.expected('signed','core-mr-review-diff','macos')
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
            if c['id'] in p.SIGNED_EXTRA and c['id'] not in ('delivery-install-launch-remove','core-mr-review-diff'):
                c['verifiedResults']=[p.expected('signed',c['id'],'linux')];c['admissionPolicy']=c['verifiedResults'][0]['policy']
        rows=p.records('signed',d);self.assertEqual(len(rows),10)
        for c in (c for c in p.SIGNED_EXTRA if c not in ('delivery-install-launch-remove','core-mr-review-diff')):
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
                if (c,platform) in p.signed_mac_beta_cancel.KEYS:
                    self.assertEqual(p.expected("signed",c,platform)["policy"],p.signed_mac_beta_cancel.POLICY);continue
                if (c,platform) in (p.SIGNED_WINDOWS_KEY,p.SIGNED_AGENT_KEY,p.SIGNED_WIN_SYNC_KEY,p.SIGNED_MAC_INDEX_KEY):continue
                with self.assertRaises(ValueError):p.expected('signed',c,platform)
            for field,value in [('platform','windows'),('proofSha256','0'*64),('runAttempt',2),('policy','signed-prior-delivery-v1'),('testedSourceSha','0'*40),('conclusion','failed')]:
                q=copy.deepcopy(d);next(x for x in q['cells'] if x['id']==c)['verifiedResults'][0][field]=value
                with self.assertRaises(ValueError):p.records('signed',q)
            q=copy.deepcopy(d);x=next(x for x in q['cells'] if x['id']==c);x['verifiedResults'].append(x['verifiedResults'][0])
            with self.assertRaises(ValueError):p.records('signed',q)
    def test_exact_composite_append_preserves_all_twenty_old_rows(self):
        current=p.h.parse((p.ROOT/p.SIGNED_LEDGER).read_bytes());prior=copy.deepcopy(current)
        for cell in prior["cells"]:
            if cell["id"] in p.signed_mac_beta_cancel.MIXED:
                cell["verifiedResults"]=[r for r in cell["verifiedResults"] if r["platform"]!="macos"]
                cell["admissionPolicy"]={"core-git-local-sync":"signed-git-local-sync-linux-windows-historical-v1","core-worktree-repo":"signed-worktree-linux-historical-v1"}[cell["id"]]
        raw=(json.dumps(prior,ensure_ascii=False,indent=2)+"\n").encode()
        self.assertEqual(hashlib.sha256(raw).hexdigest(),"77be53c26ab641fc180e925f4b2025ffd4eae4ffd77a3b8ed9afb5b095b4579b")
        self.assertTrue(p.require_mac_beta_cancel_append(p.ROOT,prior,current))
        self.assertEqual(len(p.records("signed",current)),22)
        for field,value in (("platform","windows"),("runAttempt",2),("proofSha256","0"*64),("baselineSha","0"*40)):
            bad=copy.deepcopy(current)
            next(c for c in bad["cells"] if c["id"]=="core-worktree-repo")["verifiedResults"][-1][field]=value
            with self.assertRaises(ValueError):p.require_mac_beta_cancel_append(p.ROOT,prior,bad)
        bad=copy.deepcopy(current);bad["cells"][0]["verifiedResults"].pop()
        with self.assertRaises(ValueError):p.require_mac_beta_cancel_append(p.ROOT,prior,bad)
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
    def test_signed_portable_mixed_policy_preserves_old_windows(self):
        c='delivery-install-launch-remove';doc=p.h.parse((p.ROOT/p.SIGNED_LEDGER).read_bytes());rows=p.records('signed',doc)
        windows=rows[(c,'windows')];linux=rows[(c,'linux')]
        self.assertEqual(len(rows),22);self.assertEqual(windows['policy'],'signed-prior-delivery-v1')
        self.assertEqual(linux['policy'],'signed-portable-linux-delivery-historical-v1')
        self.assertFalse(p.signed_extra_key((c,'windows')));self.assertTrue(p.signed_extra_key((c,'linux')))
        self.assertEqual(p.signed_policy(c,[windows,linux]),'signed-portable-linux-and-prior-windows-v1')
        mac=rows[(c,'macos')];self.assertEqual(mac,p.expected('signed',c,'macos'))
        self.assertEqual(p.signed_policy(c,[windows,linux,mac]),'signed-portable-linux-macos-and-prior-windows-v1')
        with self.assertRaises(ValueError):p.signed_policy(c,[windows,mac])
        with self.assertRaises(ValueError):p.signed_policy(c,[linux,mac])
        for mutation in (lambda x:x.update(admissionPolicy='signed-prior-delivery-v1'),lambda x:x['verifiedResults'][0].update(policy=linux['policy']),lambda x:x['verifiedResults'][1].update(platform='macos'),lambda x:x['verifiedResults'][1].update(proofSha256='0'*64),lambda x:x['verifiedResults'].append(x['verifiedResults'][1])):
            q=copy.deepcopy(doc);mutation(next(x for x in q['cells'] if x['id']==c))
            with self.assertRaises(ValueError):p.records('signed',q)
        a=p.signed_extra_proof(c,p.ROOT);calls=[]
        def good(*args):calls.append(args);return copy.deepcopy(a)
        old={(c,'windows'):windows};current={**old,(c,'linux'):linux}
        self.assertTrue(p.verify_signed_extra(c,p.ROOT,old,current,set(),good));self.assertEqual(len(calls),1)
        self.assertFalse(p.verify_signed_extra(c,p.ROOT,current,current,{'README.md'},good));self.assertEqual(len(calls),1)
        with self.assertRaises(ValueError):p.verify_signed_extra(c,p.ROOT,old,current,set(),lambda *_:{**a,'caseAdmitted':True})
        with self.assertRaises(ValueError):p.select(current,{(c,'linux'):linux},set(),'signed')
        with self.assertRaises(ValueError):p.verify_signed_extra(c,p.ROOT,current,old,set(),good)
        self.assertTrue(p.verify_signed_extra(c,p.ROOT,old,current,{'scripts/e2e-historical-ledger-audit.py'},good,skip_unchanged=True))
        self.assertFalse(p.verify_signed_extra(c,p.ROOT,current,current,{'scripts/e2e-historical-ledger-audit.py'},good,skip_unchanged=True))
        with self.assertRaises(ValueError):p.verify_signed_extra(c,p.ROOT,current,old,set(),good,skip_unchanged=True)

    def test_v3_exact_five_records_require_complete_source_union(self):
        x=self.native();x['verifiedResults']=[p.expected('native',case,platform) for case,platform in p.v3.CELLS]
        self.assertEqual(len(p.records('native',x)),5)
        for mutation in (lambda r:r['sourceRuns'].pop(),lambda r:r.update(runId=1),lambda r:r.update(proofSha256='0'*64)):
            q=copy.deepcopy(x);mutation(q['verifiedResults'][0])
            with self.assertRaises(ValueError):p.records('native',q)
        for c,platform in [('GE-REP-002','macos'),('GE-WT-002','macos'),('GE-GIT-004','macos')]:
            with self.assertRaises(ValueError):p.expected('native',c,platform)
    def test_signed_mac_exact_only_new_live_proof(self):
        c=p.SIGNED_MAC_KEY[0];mac=p.expected('signed',c,'macos');a=p.signed_mac_proof(p.ROOT)
        old={(c,'windows'):p.expected('signed',c,'windows'),(c,'linux'):p.expected('signed',c,'linux')};current={**old,p.SIGNED_MAC_KEY:mac};calls=[]
        def good(*args):calls.append(args);return copy.deepcopy(a)
        self.assertTrue(p.verify_signed_mac(p.ROOT,old,current,set(),good));self.assertEqual(len(calls),1)
        self.assertFalse(p.verify_signed_mac(p.ROOT,current,current,{'README.md'},good))
        with self.assertRaises(ValueError):p.verify_signed_mac(p.ROOT,old,current,set(),lambda *_:{**a,'caseAdmitted':True})
        with self.assertRaises(ValueError):p.verify_signed_mac(p.ROOT,current,old,set(),good)


class TwoNative(unittest.TestCase):
    def test_two_exact_rows_append_and_mandatory_regeneration(self):
        current=json.loads((p.ROOT/p.NATIVE_LEDGER).read_text());current['verifiedResults']=[r for r in current['verifiedResults'] if r['id'] not in ('GE-APP-002','GE-SEC-001','GE-SEC-002','GE-INT-003')][:-1];before=copy.deepcopy(current);before['verifiedResults']=before['verifiedResults'][:-2]
        p.require_two_append(before,current)
        old=p.records('native',before);new=p.records('native',current)
        self.assertEqual(len(old),25);self.assertEqual(len(new),27);self.assertEqual(set(new)-set(old),set(p.NATIVE_TWO))
        for key,module in p.NATIVE_TWO.items():
            self.assertTrue(p.two_native_need(key,p.ROOT,old,new,set()))
            self.assertTrue(p.verify_two_native(key,p.ROOT,lambda root:module.proof(root)))
            for mut in (lambda x:x.update(caseAdmitted=True),lambda x:x.update(canonicalAdmissionChanged=True),lambda x:x.update(verifiedRaw={})):
                def bad(root):
                    x=copy.deepcopy(module.proof(root));mut(x);return x
                with self.assertRaises(ValueError):p.verify_two_native(key,p.ROOT,bad)
            self.assertFalse(p.two_native_need(key,p.ROOT,new,new,set()))
        for mut in (lambda x:x['verifiedResults'].pop(),lambda x:x['verifiedResults'].reverse(),lambda x:x['verifiedResults'][0].update(runId=1),lambda x:x.update(canonicalNativeDenominator=95)):
            x=copy.deepcopy(current);mut(x)
            with self.assertRaises(ValueError):p.require_two_append(before,x)

class DiagnosticsRestart(unittest.TestCase):
    def test_exact_new_append_mandatory_live_regeneration(self):
        for kind,name,key,module in [('native',p.NATIVE_LEDGER,p.NATIVE_DIAGNOSTICS_KEY,p.diagnostics),('signed',p.SIGNED_LEDGER,p.SIGNED_RESTART_KEY,p.signed_restart)]:
            current=json.loads((p.ROOT/name).read_text())
            if kind=='native':current['verifiedResults']=[r for r in current['verifiedResults'] if r['id'] not in ('GE-APP-002','GE-SEC-001','GE-SEC-002','GE-INT-003')]
            if kind=='signed':
                restart=next(c for c in current['cells'] if c['id']==p.SIGNED_RESTART_KEY[0]);restart['verifiedResults']=[r for r in restart['verifiedResults'] if r['platform']=='linux'];restart['admissionPolicy']=p.signed_restart.POLICY
                historical=next(c for c in current['cells'] if c['id']==p.SIGNED_WINDOWS_KEY[0])
                historical['verifiedResults']=[r for r in historical['verifiedResults'] if r['platform']=='linux']
                historical['admissionPolicy']='signed-git-index-commit-linux-historical-v1'
                agent=next(c for c in current['cells'] if c['id']==p.SIGNED_AGENT_KEY[0]);agent['admissionPolicy']='not-implemented';agent['verifiedResults']=[]
                mr=next(c for c in current['cells'] if c['id']=='core-mr-review-diff');mr['admissionPolicy']='not-implemented';mr['verifiedResults']=[]
                sync=next(c for c in current['cells'] if c['id']==p.SIGNED_WIN_SYNC_KEY[0]);sync['admissionPolicy']='signed-git-local-sync-linux-historical-v1';sync['verifiedResults']=[r for r in sync['verifiedResults'] if r['platform']=='linux']
                worktree=next(c for c in current['cells'] if c['id']=='core-worktree-repo');worktree['admissionPolicy']='signed-worktree-linux-historical-v1';worktree['verifiedResults']=[r for r in worktree['verifiedResults'] if r['platform']=='linux']
            before=copy.deepcopy(current)
            if kind=='native':before['verifiedResults'].pop()
            else:
                old=next(c for c in before['cells'] if c['id']==key[0]);old['admissionPolicy']='not-implemented';old['verifiedResults']=[]
            p.require_new_cell_append(kind,before,current)
            old=p.records(kind,before);new=p.records(kind,current)
            self.assertEqual(set(new)-set(old),{key});self.assertEqual(new[key],module.expected(p.ROOT,*key))
            self.assertTrue(p.new_cell_need(kind,old,new,set()))
            self.assertFalse(p.new_cell_need(kind,new,new,{'README.md'}))
            self.assertTrue(p.new_cell_need(kind,new,new,{module.FILE}))
            calls=[]
            def good(*args):calls.append(args);return copy.deepcopy(module.proof(p.ROOT))
            self.assertTrue(p.verify_new_cell(kind,p.ROOT,good));self.assertEqual(len(calls),1)
            for mutated in ({'caseAdmitted':True},{'eligible':[]},{'policy':'foreign'}):
                with self.assertRaises(ValueError):p.verify_new_cell(kind,p.ROOT,lambda *_:{**module.proof(p.ROOT),**mutated})
            with self.assertRaises(ValueError):p.new_cell_need(kind,new,old,set())
            for platform in ('windows','macos'):
                if kind=='signed':
                    self.assertEqual(p.expected(kind,key[0],platform)['policy'],p.signed_mac_restart.POLICY if platform=='macos' else p.signed_win_restart.POLICY)
                else:
                    with self.assertRaises(ValueError):p.expected(kind,key[0],platform)
            if kind=='signed':
                with self.assertRaises(ValueError):p.expected(kind,key[0],'freebsd')
            if kind=='native':
                bad=copy.deepcopy(current);bad['verifiedResults'][0]['runId']=1
            else:
                bad=copy.deepcopy(current);bad['cells'][0]['requiredEvidence'].pop()
            with self.assertRaises(ValueError):p.require_new_cell_append(kind,before,bad)

class Sec002(unittest.TestCase):
    def test_exact_linux_row_and_generic_route_fail_closed(self):
        key=('GE-SEC-002','linux')
        doc=json.loads((p.ROOT/p.NATIVE_LEDGER).read_text())
        row=next(r for r in doc['verifiedResults'] if (r['id'],r['platform'])==key)
        self.assertEqual(row,p.expected('native',*key));self.assertEqual(len(row['sourceRuns']),4)
        self.assertEqual(len(p.records('native',doc)),34)
        current={key:row}
        p.guard_sec002_unchanged(current,current,{'README.md'})
        for old,new,paths in [({},current,set()),(current,{},set()),(current,current,{p.sec002.FILE}),(current,current,{'scripts/e2e-historical-native-sec002-linux-audit.py'}),(current,current,{'scripts/e2e-historical-native-sec002-linux-audit.test.py'})]:
            with self.assertRaises(ValueError):p.guard_sec002_unchanged(old,new,paths)
        for platform in ('windows','macos'):
            with self.assertRaises(ValueError):p.expected('native','GE-SEC-002',platform)
        with self.assertRaises(ValueError):p.expected('signed',*key)
        for mutation in (lambda r:r['sourceRuns'].pop(),lambda r:r['sourceRuns'].reverse(),lambda r:r['sourceRuns'][0].update(artifactId=1),lambda r:r.update(runAttempt=2),lambda r:r.update(proofSha256='0'*64),lambda r:r.update(platform='macos')):
            bad=copy.deepcopy(doc);mutation(next(r for r in bad['verifiedResults'] if (r['id'],r['platform'])==key))
            with self.assertRaises(ValueError):p.records('native',bad)

    def test_int003_exact_single_cell_generic_guard(self):
        current={('GE-INT-003','linux'):p.int003.expected(p.ROOT,'GE-INT-003','linux')}
        p.guard_int003_unchanged(current,current,{'README.md'})
        for old,new,paths in [({},current,set()),(current,{},set()),(current,current,{p.int003.FILE}),(current,current,{'scripts/e2e-historical-native-int003-linux-audit.py'}),(current,current,{'scripts/e2e-historical-native-int003-linux-audit.test.py'})]:
            with self.assertRaises(ValueError):p.guard_int003_unchanged(old,new,paths)
if __name__=="__main__":unittest.main()
