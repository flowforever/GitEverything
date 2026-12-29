import importlib.util
from pathlib import Path
import os
import unittest
spec=importlib.util.spec_from_file_location('candidate',Path(__file__).with_name('e2e-native-frozen-reuse.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Guards(unittest.TestCase):
    def test_current_identity_refuses_product_change_or_old_evidence_relabel(self):
        i=m.prior_ident();i['sourceSha']='a'*40;i['sourceTree']='b'*40
        m.validate_current_identity(i,'a'*40,'b'*40)
        for k,v in [('productEquivalent',False),('nonTestChanges',['src/App.tsx']),('baselineSha','f'*40),('baselineTree','f'*40),('sourceTree','f'*40),('releaseVerified',True),('sourceSha',m.PRIOR['source'])]:
            with self.assertRaises(ValueError):m.validate_current_identity({**i,k:v},'a'*40,'b'*40)
    @unittest.skipUnless(os.getenv('GE_NATIVE_PRIOR_RAW'),'optional actual separately downloaded historical raw bytes')
    def test_actual_raw_exact_manifest_every_member(self):
        raw=Path(os.environ['GE_NATIVE_PRIOR_RAW']).read_bytes();files=m.old.strict_zip(raw,m.ARCHIVE,m.old.MAX_BUILD,m.old.BUILD_FILES);manifest=__import__('json').loads(files['manifest.json'])
        verified,x=m.validate_prior_blob(raw,{'jobId':m.JOB},manifest['abi'],manifest['locks']);self.assertEqual(x,manifest)
        for job,abi,locks in [({'jobId':m.JOB+1},manifest['abi'],manifest['locks']),({'jobId':m.JOB},{**manifest['abi'],'arch':'arm64'},manifest['locks']),({'jobId':m.JOB},manifest['abi'],{})]:
            with self.assertRaises(ValueError):m.validate_prior_blob(raw,job,abi,locks)
        with self.assertRaises(ValueError):m.validate_prior_blob(raw[:-1]+bytes([raw[-1]^1]),{'jobId':m.JOB},manifest['abi'],manifest['locks'])
    def test_manual_functional_topology_not_canonical_or_signed_track(self):
        import json,copy
        p=Path(__file__).with_name("e2e-native-coordinated-matrix.py")
        spec=importlib.util.spec_from_file_location("coordinated",p);matrix=importlib.util.module_from_spec(spec);spec.loader.exec_module(matrix)
        plan=json.loads(Path(matrix.PLAN).read_text());w=Path(matrix.WORKFLOW).read_text()
        matrix.validate_plan(plan);matrix.validate_workflow(w,plan)
        self.assertEqual(sum(len(v) for v in plan["scenarioJobs"].values()),46)
        self.assertEqual(len(plan["cells"]),65)
        self.assertEqual(matrix.RETRY_JOBS,1)
        for bad in (w.replace('= desktop-diagnostics || test "$GE_FROZEN_DESKTOP_SCENARIO" = desktop-diagnostics-export; then export','= desktop-diagnostics-export; then export'),w.replace('          - scenario: desktop-diagnostics-export\n','',1),w.replace("if: ${{ false && needs.scope.result == 'success' }}","if: ${{ needs.scope.result == 'success' }}"),w.replace("if: ${{ false && always() && !cancelled() && needs.scope.result == 'success' && needs.scope.outputs.windows_build == 'false'","if: ${{ always() && !cancelled() && needs.scope.result == 'success' && needs.scope.outputs.windows_build == 'false'")):
            self.assertNotEqual(bad,w)
            with self.assertRaises(ValueError):matrix.validate_workflow(bad,plan)
        for mutation in (lambda d:d.update(caseAdmission=True),lambda d:d["cells"].pop(),lambda d:d["scenarioJobs"]["linux"].append("core"),lambda d:d["cells"][0].update(status="passed")):
            bad=copy.deepcopy(plan);mutation(bad)
            with self.assertRaises(ValueError):matrix.validate_plan(bad)
        for bad in (w.replace("if: ${{ false && needs.scope.outputs.windows_build == 'true' }}","if: ${{ needs.scope.outputs.windows_build == 'true' }}"),w.replace("          - scenario: core\n","",1),w.replace("          python3 -B scripts/e2e-native-coordinated-matrix.py row","          echo bypass",1),w.replace("fail-fast: false","fail-fast: true",1)):
            with self.assertRaises(ValueError):matrix.validate_workflow(bad,plan)
    def test_runner_new_profile_no_compile_and_separate_historical_stage(self):
        s=Path('scripts/e2e-native-linux-frozen.sh').read_text()
        for x in ['mktemp -d','e2e-native-frozen-reuse.py stage','e2e-native-network-namespace.py','e2e-native-build-shadow-launch.py --conclude','refs/heads/'+m.HISTORICAL_BRANCH]:self.assertIn(x,s)
        for x in ['tauri build','cargo install','e2e-native-build-shadow-stage.py']:self.assertNotIn(x,s)
if __name__=='__main__':unittest.main()
