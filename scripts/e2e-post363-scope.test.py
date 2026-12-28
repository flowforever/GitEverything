"""The actual source/recipe guard, never runs product compilation in tests."""
import importlib.util,json,os,pathlib,re,subprocess,tempfile,unittest
H=pathlib.Path(__file__).resolve().parent;ROOT=H.parent
s=importlib.util.spec_from_file_location('post363_scope',H/'e2e-post363-scope.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
OLD='test/e2e-historical-ten-additional-layers'
REG='.github/workflows/e2e-regression.yml'
PREVIEW='.github/workflows/push-preview.yml'
def shell_body(block,command):
    match=re.search(r'        run: \|\n(          if \[ .*?\n          '+re.escape(command)+r')',block,re.S)
    if match is None:raise AssertionError('missing exact guarded build command')
    return '\n'.join(x[10:] for x in match.group(1).splitlines())
class Scope(unittest.TestCase):
    def test_literal_complete_roster_and_mode_blob_pins(self):
        self.assertTrue(m.PATHS);self.assertEqual(set(m.PINS),m.PATHS-{m.HELPER,m.DISPATCHER})
        self.assertTrue(m.BASE_FINGERPRINT);m.verify_roster(m.PATHS,m.PINS)
        for changed in (m.PATHS|{'src/App.tsx'},m.PATHS|{'package.json'},m.PATHS-{m.HELPER}):
            with self.assertRaisesRegex(ValueError,'roster'):m.verify_roster(changed,m.PINS)
        with self.assertRaisesRegex(ValueError,'roster'):m.verify_roster(m.PATHS,{**m.PINS,next(iter(m.PINS)):'100755 blob '+'0'*40})
        self.assertEqual(m.text(ROOT,'rev-parse',m.BASE+'^{tree}'),m.TREE)
        self.assertEqual(m.fingerprint(ROOT,m.BASE),m.BASE_FINGERPRINT)
    def test_dispatcher_pin_exact(self):
        b=(ROOT/m.DISPATCHER).read_bytes();self.assertEqual(m.sha(m.normalized_dispatcher(b)),m.DISPATCHER_NORMALIZED_SHA)
        self.assertNotEqual(m.sha(m.normalized_dispatcher(b+b'\n# mutation')),m.DISPATCHER_NORMALIZED_SHA)
        source=re.search(rb"(?m)^POST363_SCOPE_HELPER_SHA='([0-9a-f]{64})'$",b)
        self.assertIsNotNone(source);self.assertEqual(source.group(1).decode(),m.sha((ROOT/m.HELPER).read_bytes()))
    def test_ordinary_and_mixed_product_push_never_skip(self):
        for changed in ({'src/App.tsx'},m.PATHS|{'src/App.tsx'},m.PATHS|{'pnpm-lock.yaml'},m.PATHS-{m.HELPER}):
            self.assertFalse(m.classify(ROOT,{'GITHUB_EVENT_NAME':'push'},m.BASE,m.BASE,changed,True,True))
        self.assertFalse(m.classify(ROOT,{'GITHUB_EVENT_NAME':'workflow_dispatch'},m.BASE,m.BASE,m.PATHS,True,True))
        with self.assertRaisesRegex(ValueError,'base/source'):m.verify_scope(ROOT,'0'*40,m.BASE,m.PATHS,True,True)
    def test_workflow_denies_app_build_for_old_and_new_branches(self):
        reg=(ROOT/REG).read_text();preview=(ROOT/PREVIEW).read_text()
        other=f"github.head_ref != '{m.BRANCH}' && github.ref_name != '{m.BRANCH}'"
        prev=f"github.head_ref != '{OLD}' && github.ref_name != '{OLD}'"
        for slot in ('linux','windows','macos'):
            native=re.split(r'(?m)^  [a-z][a-z-]*:\n',reg.split('  native-'+slot+':\n',1)[1],maxsplit=1)[0]
            self.assertIn(prev+' && '+other,native)
            self.assertIn('Refuse native compilation for diagnostics restart evidence branch',native)
            block=re.split(r'(?m)^  [a-z][a-z-]*:\n',reg.split('  packaged-'+slot+':\n',1)[1],maxsplit=1)[0]
            self.assertIn('Require reuse-only package route on diagnostics restart evidence branch',block)
            self.assertIn(f"Build and verify one disposable candidate installer ({slot})\n        if: steps.package-source.outputs.mode == 'candidate' && steps.package-source.outputs.reuse != 'true' && {prev} && {other}",block)
            command=f'bash scripts/e2e-pr-package-candidate.sh {slot}'
            shell=shell_body(block,command)
            with tempfile.TemporaryDirectory(prefix='ge-post363-no-app-build-') as td:
                d=pathlib.Path(td);(d/'scripts').mkdir();(d/'scripts/e2e-pr-package-candidate.sh').write_text('printf SENTINEL > marker\n')
                for name in (OLD,m.BRANCH):
                    for h,r in ((name,'999/merge'),('',name)):
                        p=subprocess.run(['bash','-c',shell],cwd=td,env={**os.environ,'GITHUB_HEAD_REF':h,'GITHUB_REF_NAME':r},capture_output=True,text=True)
                        self.assertEqual(p.returncode,1);self.assertIn('forbids application installer compilation',p.stderr);self.assertFalse((d/'marker').exists())
                p=subprocess.run(['bash','-c',shell],cwd=td,env={**os.environ,'GITHUB_HEAD_REF':'test/unrelated','GITHUB_REF_NAME':'999/merge'},capture_output=True,text=True)
                self.assertEqual(p.returncode,0);self.assertEqual((d/'marker').read_text(),'SENTINEL')
        self.assertIn('Require exact no-native-build receipt for diagnostics restart evidence branch',reg)
        self.assertIn(f"(!(github.event_name == 'push' && github.event.before == '{m.BASE}') || needs.proof_scope.result == 'success')",preview)
        self.assertIn(prev+' && '+other,preview)
        self.assertIn('Require exact preview no-build proof on diagnostics restart evidence branch',preview)
        body=preview.split('      - name: Build preview installer\n',1)[1].split('        shell: bash',1)[0].split('        run: |\n',1)[1]
        shell='\n'.join(x[10:] for x in body.splitlines());shell=re.sub(r'pnpm tauri build .*','printf SENTINEL > marker',shell)
        with tempfile.TemporaryDirectory(prefix='ge-post363-preview-no-app-build-') as td:
            marker=pathlib.Path(td)/'marker'
            for name in (OLD,m.BRANCH):
                for h,r in ((name,'999/merge'),('',name)):
                    p=subprocess.run(['bash','-c',shell],cwd=td,env={**os.environ,'GITHUB_HEAD_REF':h,'GITHUB_REF_NAME':r},capture_output=True,text=True)
                    self.assertEqual(p.returncode,1);self.assertIn('forbids preview installer',p.stderr);self.assertFalse(marker.exists())
            p=subprocess.run(['bash','-c',shell],cwd=td,env={**os.environ,'GITHUB_HEAD_REF':'test/unrelated','GITHUB_REF_NAME':'master'},capture_output=True,text=True)
            self.assertEqual(p.returncode,0);self.assertEqual(marker.read_text(),'SENTINEL')
if __name__=='__main__':unittest.main()
