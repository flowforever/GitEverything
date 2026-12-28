import copy,importlib.util,pathlib,tempfile,unittest
spec=importlib.util.spec_from_file_location('post363',pathlib.Path(__file__).with_name('e2e-post363-evidence-reuse.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class StrictPost363(unittest.TestCase):
    def test_exact_current_and_prior_fingerprint_chain(self):
        self.assertEqual(m.text('rev-parse',m.PRIOR_MERGE+'^{tree}'),m.TREE)
        self.assertEqual(m.text('show','-s','--format=%P',m.PRIOR_MERGE),m.prev.BASE)
        self.assertEqual(m.m.fingerprint_rows(m.git('ls-tree','-rz',m.PRIOR_MERGE),m.prev.REUSE_PATHS|set(m.prev.PROOF_PINS)),m.PRIOR_FINGERPRINT)
        m.validate_pinfile()
        now={**m.latest_context('proof_scope'),'inputFingerprint':m.PRIOR_FINGERPRINT,'priorInputFingerprint':m.PRIOR_FINGERPRINT};m.check_current(now,'proof_scope')
        for key,val in [('sourceSha','a'*40),('sourceTree','b'*40),('headSha','c'*40),('runId','0'),('priorInputFingerprint','f'*64),('job','native-linux')]:
            with self.assertRaises(ValueError):m.check_current({**now,key:val},'proof_scope')
    def test_live_pr_branch_repo_number_and_base_strict(self):
        repo={'id':m.api.REPO_ID,'full_name':m.api.REPO};head='a'*40;pr={'number':999,'head':{'ref':m.BRANCH,'sha':head,'repo':repo},'base':{'ref':'master','sha':m.CURRENT_BASE,'repo':repo}}
        m.verify_pr(pr,999,head)
        for side,key,val in [('head','ref','test/other'),('base','sha','b'*40),('head','sha','b'*40),('head','repo',{'id':0,'full_name':m.api.REPO})]:
            bad=copy.deepcopy(pr);bad[side][key]=val
            with self.assertRaises(ValueError):m.verify_pr(bad,999,head)
        for n in (998,363,0):
            with self.assertRaises(ValueError):m.verify_pr(pr,n,head)
    def test_exact_previous_native_recipe_and_no_build_gate_normalization(self):
        previous=m.git('show',m.prev.BASE+':'+m.WORKFLOW).decode();prior363=m.git('show',m.PRIOR_MERGE+':'+m.WORKFLOW).decode();pins=m.old.pins()
        for slot in m.old.SLOTS:
            old=m.m.native_job_section(previous,slot);before=m.m.native_job_section(prior363,slot)
            after=before.replace(m.prev.NATIVE_GATE,m.NATIVE_GATE).replace(m.prev.NATIVE_DENY_STEP,m.prev.NATIVE_DENY_STEP+m.NATIVE_DENY_STEP)
            self.assertEqual(m.normalize_native_recipe(before,after),before)
            self.assertEqual(m.sha(m.prev.normalize_native_recipe(old,before)),pins['native'][slot]['jobHash'])
            for bad in (after.replace(m.NATIVE_GATE,m.prev.NATIVE_GATE),after.replace(m.NATIVE_DENY_STEP,b''),after+m.NATIVE_DENY_STEP,after+b'changed native recipe'):
                with self.assertRaises(ValueError):m.normalize_native_recipe(before,bad)
    def test_missing_or_unpinned_scope_helper_never_authorizes(self):
        with tempfile.TemporaryDirectory() as root:
            path=pathlib.Path(root)/'scripts';path.mkdir();(path/'e2e-historical-proof-scope.py').write_text('def nothing(): return True\n')
            with self.assertRaisesRegex(ValueError,'scope guard absent'):m.load_reviewed_scope(pathlib.Path(root))
    def test_live_pr_api_only_read_exact_numeric_endpoint(self):
        for endpoint in ('pulls/0','pulls/1?x=1','pulls/1/comments','actions/runs/1','https://external.test'):
            with self.assertRaisesRegex(ValueError,'endpoint'):m.live_pr_get(endpoint)
if __name__=='__main__':unittest.main()
