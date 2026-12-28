import importlib.util, io, json, pathlib, unittest, zipfile
spec=importlib.util.spec_from_file_location('reuse362',pathlib.Path(__file__).with_name('e2e-pr362-package-reuse.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Strict362(unittest.TestCase):
    def test_scope_only_exact_registry_and_fixed_paths(self):
        m.verify_scope_delta(m.ALLOWED,m.REGISTRY_BLOB)
        for paths in (m.ALLOWED|{'src/App.tsx'},m.ALLOWED|{'pnpm-lock.yaml'},m.ALLOWED-{m.REGISTRY}):
            with self.assertRaisesRegex(ValueError,'roster'):m.verify_scope_delta(paths,m.REGISTRY_BLOB)
        with self.assertRaisesRegex(ValueError,'registry bytes'):m.verify_scope_delta(m.ALLOWED,'100644 blob '+'f'*40)
    def test_prior_red_is_only_exact_registry_error(self):
        steps=[dict(name=str(i),conclusion='passed',exitCode=0) for i in range(15)]+[dict(name='renderer-case-evidence',conclusion='failed')]
        suite=dict(sourceSha=m.SOURCE,sourceTree=m.TREE,sourceRun=str(m.RUN),conclusion='failed',steps=steps)
        errors=['Unexpected renderer marker: '+json.dumps(['review','GE-DIF-007',check,variant],separators=(',',':')) for check,variant in m.ERROR_MARKERS]
        report=dict(sourceSha=m.SOURCE,sourceTree=m.TREE,githubRunId=str(m.RUN),sourceIdentity=dict(productEquivalent=False,releaseVerified=False),outcome='failed',checks=[dict(result='passed')]*147,errors=errors)
        markers=[dict(id='GE-DIF-007',check=check,variant=variant) for check,variant in m.ERROR_MARKERS]
        def archive(r=report,s=suite,rows=markers):
            b=io.BytesIO()
            with zipfile.ZipFile(b,'w') as z:
                z.writestr('renderer-case-evidence.json',json.dumps(r));z.writestr('browser-suite-result.json',json.dumps(s));z.writestr('review.log','\n'.join('GE_RENDERER_CHECK '+json.dumps(x) for x in rows))
            return b.getvalue(),{'members':3}
        self.assertTrue(m.verify_renderer_archive(*archive()))
        for args in (({**report,'errors':errors[:-1]},suite,markers),(report,{**suite,'steps':[{**steps[0],'conclusion':'failed'},*steps[1:]]},markers),(report,suite,markers+[markers[0]]),(report,suite,markers[:-1])):
            with self.assertRaises(ValueError):m.verify_renderer_archive(*archive(*args))
    def test_gate_only_exact_scope(self):
        self.assertIn(m.BASE.encode(),m.NATIVE_GATE_362);self.assertIn(m.BRANCH.encode(),m.NATIVE_GATE_362);self.assertEqual(m.NATIVE_GATE_362.count(b'needs.proof_scope.result != \'success\''),1)
        self.assertNotEqual(m.NATIVE_GATE_362,m.m.NATIVE_GATE_REPIN_361)
    def test_raw_strict_reject_duplicate_and_symlink(self):
        b=io.BytesIO()
        with zipfile.ZipFile(b,'w') as z:
            z.writestr('../outside','bad')
        with self.assertRaises(ValueError):m.strict_archive(b.getvalue(),{'members':1})
if __name__=='__main__':unittest.main()
