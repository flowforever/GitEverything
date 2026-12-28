import importlib.util,json,os,pathlib,re,subprocess,tempfile,unittest
H=pathlib.Path(__file__).resolve().parent;s=importlib.util.spec_from_file_location('preview',H/'e2e-post362-preview-no-build.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
MERGED='fbfb7e081b4f180fd20bb7cbbcc634606b1d193e'
MERGED_TREE='dc64ebc7c64ddebf52e99417c72a8111e4c700fc'
def historical_file(path):
 if m.text(H.parent,'rev-parse',MERGED+'^{tree}')!=MERGED_TREE:raise ValueError('wrong exact post362 historical tree')
 return m.git(H.parent,'show',MERGED+':'+path)
class StrictPreview(unittest.TestCase):
 def test_literal_complete_roster_and_exact_mode_blob_pins(self):
  self.assertEqual(len(m.PATHS),27);self.assertEqual(set(m.PINS),m.PATHS-{m.HELPER,m.DISPATCHER});self.assertEqual(len(m.PINS),25)
  m.verify_roster(m.PATHS,m.PINS)
  for changed in (m.PATHS|{'src/App.tsx'},m.PATHS|{'package.json'},m.PATHS-{m.HELPER}):
   with self.assertRaises(ValueError):m.verify_roster(changed,m.PINS)
  with self.assertRaises(ValueError):m.verify_roster(m.PATHS,{**m.PINS,next(iter(m.PINS)):'100755 blob '+'0'*40})
 def test_unrelated_or_mixed_product_push_never_skip(self):
  # Gate must return false on an ordinary or mixed/product path roster, not
  # call proof validation or claim that package evidence passed.
  root=H.parent
  for paths in ({'src/App.tsx'},m.PATHS|{'src/App.tsx'},m.PATHS|{'pnpm-lock.yaml'},m.PATHS-{m.HELPER}):
   self.assertFalse(m.classify(root,{'GITHUB_EVENT_NAME':'push'},m.BASE,m.BASE,paths,True,True))
  self.assertFalse(m.classify(root,{'GITHUB_EVENT_NAME':'workflow_dispatch'},m.BASE,m.BASE,m.PATHS,True,True))
 def test_dispatcher_normalization_exact(self):
  b=historical_file('scripts/e2e-historical-proof-scope.py');self.assertEqual(m.sha(m.normalized_dispatcher(b)),m.DISPATCHER_NORMALIZED_SHA)
  self.assertNotEqual(m.sha(m.normalized_dispatcher(b+b'\n# changed')),m.DISPATCHER_NORMALIZED_SHA)
 def test_branch_fails_closed_and_master_before_guard(self):
  workflow=historical_file('.github/workflows/push-preview.yml').decode();self.assertIn('Require exact preview no-build proof on historical evidence branch',workflow);self.assertIn('test "$NO_BUILD" = true',workflow);self.assertIn(f"github.head_ref != '{m.BRANCH}' && github.ref_name != '{m.BRANCH}'",workflow);self.assertIn(f"(!(github.event_name == 'push' && github.event.before == '{m.BASE}') || needs.proof_scope.result == 'success')",workflow)
  # Evaluate exactly the inline refusal before the original pnpm build using
  # a harmless sentinel only, never invoke any product compiler in UT.
  text=workflow.split('      - name: Build preview installer\n',1)[1].split('        shell: bash',1)[0];body=text.split('        run: |\n',1)[1];body='\n'.join(x[10:] for x in body.splitlines());body=re.sub(r'pnpm tauri build .*','printf SENTINEL > marker',body)
  with tempfile.TemporaryDirectory(prefix='ge-preview-no-build-') as td:
   for h,r in ((m.BRANCH,'999/merge'),('',m.BRANCH)):
    p=subprocess.run(['bash','-c',body],cwd=td,env={**os.environ,'GITHUB_HEAD_REF':h,'GITHUB_REF_NAME':r},capture_output=True,text=True);self.assertEqual(p.returncode,1);self.assertIn('forbids preview installer',p.stderr);self.assertFalse((pathlib.Path(td)/'marker').exists())
   p=subprocess.run(['bash','-c',body],cwd=td,env={**os.environ,'GITHUB_HEAD_REF':'test/other','GITHUB_REF_NAME':'master'},capture_output=True,text=True);self.assertEqual(p.returncode,0);self.assertEqual((pathlib.Path(td)/'marker').read_text(),'SENTINEL')
if __name__=='__main__':unittest.main()
