import copy,importlib.util,json,os,pathlib,re,subprocess,tempfile,unittest
spec=importlib.util.spec_from_file_location('post362',pathlib.Path(__file__).with_name('e2e-post362-evidence-reuse.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
# The prior scope is immutable; test its actual historical reviewed workflow
# even when a later independently pinned evidence branch adds another guard.
MERGED='fbfb7e081b4f180fd20bb7cbbcc634606b1d193e'
MERGED_TREE='dc64ebc7c64ddebf52e99417c72a8111e4c700fc'
def historical_workflow():
    if m.text('rev-parse',MERGED+'^{tree}')!=MERGED_TREE:raise ValueError('wrong exact post362 historical tree')
    return m.git('show',MERGED+':'+m.WORKFLOW).decode()
class StrictPost362(unittest.TestCase):
    def test_exact_twenty_four_paths_and_eleven_historical_blobs(self):
        paths=m.REUSE_PATHS|set(m.PROOF_PINS);self.assertEqual(len(paths),27);m.verify_scope_delta(paths,m.PROOF_PINS)
        for wrong in (paths|{'src/App.tsx'},paths|{'pnpm-lock.yaml'},paths-{next(iter(m.PROOF_PINS))}):
            with self.assertRaisesRegex(ValueError,'roster'):m.verify_scope_delta(wrong,m.PROOF_PINS)
        with self.assertRaisesRegex(ValueError,'blob'):m.verify_scope_delta(paths,{**m.PROOF_PINS,next(iter(m.PROOF_PINS)):'100644 blob '+'0'*40})
    def test_dynamic_pr_identity_reject_mismatched_number_repo_branch_base_head(self):
        repo={'id':m.api.REPO_ID,'full_name':m.api.REPO};head='a'*40;pr={'number':999,'head':{'ref':m.BRANCH,'sha':head,'repo':repo},'base':{'ref':'master','sha':m.BASE,'repo':repo}}
        m.verify_pr(pr,999,head)
        for side,key,val in [('head','ref','test/other'),('base','sha','b'*40),('head','sha','b'*40),('head','repo',{'id':0,'full_name':m.api.REPO})]:
            bad=copy.deepcopy(pr);bad[side][key]=val
            with self.assertRaises(ValueError):m.verify_pr(bad,999,head)
        for n in (998,362,0):
            with self.assertRaises(ValueError):m.verify_pr(pr,n,head)
    def test_current_prior_fingerprint_and_source_strict(self):
        now={**m.latest_context('proof_scope'),'inputFingerprint':m.PRIOR_FINGERPRINT,'priorInputFingerprint':m.PRIOR_FINGERPRINT};m.check_current(now,'proof_scope')
        for key,val in [('sourceSha','a'*40),('sourceTree','b'*40),('headSha','c'*40),('runId','0'),('priorInputFingerprint','f'*64),('job','native-linux')]:
            with self.assertRaises(ValueError):m.check_current({**now,key:val},'proof_scope')
        m.validate_pinfile()
    def test_actual_native_recipe_unchanged_except_narrow_gate(self):
        base=m.git('show',m.BASE+':'+m.WORKFLOW).decode();current=historical_workflow();pins=m.old.pins()
        for slot in m.old.SLOTS:
            before=m.m.native_job_section(base,slot);after=m.m.native_job_section(current,slot)
            self.assertEqual(before.count(m.old.NATIVE_GATE_362),1);self.assertEqual(after.count(m.NATIVE_GATE),1)
            self.assertEqual(m.sha(before.replace(m.old.NATIVE_GATE_362,m.m.NATIVE_GATE_REPIN_361)),pins['native'][slot]['jobHash'])
            self.assertEqual(m.normalize_native_recipe(before,after),before.replace(m.old.NATIVE_GATE_362,m.m.NATIVE_GATE_REPIN_361))
            for broken in (after.replace(m.NATIVE_DENY_STEP,b''),after.replace(m.NATIVE_GATE,m.old.NATIVE_GATE_362),after.replace(b'run: exit 1',b'run: exit 0')):
                with self.assertRaises(ValueError):m.normalize_native_recipe(before,broken)
    def test_historical_branch_never_reaches_installer_builder_even_if_route_wrong(self):
        workflow=historical_workflow()
        # Each package fallback has both a route-independent exact branch
        # denial in its condition and a second shell refusal immediately
        # before the application installer command. Normal branches retain
        # the original candidate/frozen predicates.
        for slot in m.old.SLOTS:
            block=workflow.split('  packaged-'+slot+':\n',1)[1].split('\n  packaged-',1)[0].split('\n  baseline-readiness:',1)[0]
            self.assertIn('Require reuse-only package route on historical evidence branch',block)
            self.assertIn("if: always() && "+m.NO_BUILD_BRANCH,block)
            for cond in ('test "$PACKAGE_MODE" = candidate','test "$PACKAGE_REUSE" = true','test "$ROUTE_OUTCOME" = success'):
                self.assertIn(cond,block)
            self.assertIn(f"Build and verify one disposable candidate installer ({slot})\n        if: steps.package-source.outputs.mode == 'candidate' && steps.package-source.outputs.reuse != 'true' && {m.OTHER_BRANCH}",block)
            command=f'bash scripts/e2e-pr-package-candidate.sh {slot}'
            self.assertEqual(block.count(command),1)
            self.assertIn('Historical evidence branch forbids application installer compilation',block.split(command)[0])
            self.assertIn('exit 1\n          fi\n          '+command,block)
            # Execute exactly the inline guard with a harmless local sentinel
            # script in a disposable directory. Both PR-head and manual-ref
            # evidence routes fail before the sentinel, while unrelated PRs
            # still reach the original build command (sentinel only here).
            body=re.search(r'        run: \|\n(          if \[ .*?\n          '+re.escape(command)+r')',block,re.S);self.assertIsNotNone(body)
            shell='\n'.join(line[10:] for line in body.group(1).splitlines())
            with tempfile.TemporaryDirectory(prefix='ge-no-product-build-guard-') as td:
                root=pathlib.Path(td);(root/'scripts').mkdir();(root/'scripts/e2e-pr-package-candidate.sh').write_text('printf SENTINEL > marker\n')
                for h,r in ((m.BRANCH,'999/merge'),('',m.BRANCH)):
                    env={**os.environ,'GITHUB_HEAD_REF':h,'GITHUB_REF_NAME':r};ret=subprocess.run(['bash','-c',shell],cwd=td,env=env,capture_output=True,text=True)
                    self.assertEqual(ret.returncode,1);self.assertIn('forbids application installer compilation',ret.stderr);self.assertFalse((root/'marker').exists())
                ret=subprocess.run(['bash','-c',shell],cwd=td,env={**os.environ,'GITHUB_HEAD_REF':'test/unrelated','GITHUB_REF_NAME':'999/merge'},capture_output=True,text=True)
                self.assertEqual(ret.returncode,0);self.assertEqual((root/'marker').read_text(),'SENTINEL')
        self.assertIn('Require exact no-native-build receipt for historical evidence branch',workflow)
        self.assertIn('test "$REPIN_NO_BUILD" = true',workflow)
    def test_live_pr_api_only_read_exact_numeric_endpoint(self):
        for endpoint in ('pulls/0','pulls/1?x=1','pulls/1/comments','actions/runs/1','https://external.test'):
            with self.assertRaisesRegex(ValueError,'endpoint'):m.live_pr_get(endpoint)
if __name__=='__main__':unittest.main()
