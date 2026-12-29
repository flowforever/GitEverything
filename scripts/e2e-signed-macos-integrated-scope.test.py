import pathlib,importlib.util,unittest,tempfile,json
P=pathlib.Path;HERE=P(__file__).resolve().parent;ROOT=HERE.parent
def load(n):
 s=importlib.util.spec_from_file_location(n,HERE/(n+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
s=load('e2e-signed-macos-integrated-scope');d=load('e2e-packaged-pilot-dispatch');p=load('e2e-packaged-pilot-artifacts');b=load('e2e-packaged-macos-portable-delivery')
class Tests(unittest.TestCase):
 def test_prior_producer_only_exact_historical_branch(self):
  ctx=d.PRIOR_CONTEXT;tree=d.PRIOR_TREE;run={'id':ctx['run'],'run_attempt':ctx['attempt'],'repository':{'id':d.REPO_ID},'event':'workflow_dispatch','head_branch':d.HISTORICAL_BRANCH,'path':d.WORKFLOW,'head_sha':ctx['source']};commit={'sha':ctx['source'],'tree':{'sha':tree}}
  self.assertEqual(p.PRIOR_CONTEXT,ctx);self.assertEqual(p.PRIOR_TREE,tree);d.validate_prior_dispatch_run(run,commit,ctx,tree)
  with self.assertRaises(ValueError):d.validate_dispatch_run(run,commit,ctx,tree)
  for bad in ({**run,'head_branch':d.BRANCH},{**run,'run_attempt':2},{**run,'head_sha':'0'*40}):
   with self.assertRaises(ValueError):d.validate_prior_dispatch_run(bad,commit,ctx,tree)
  with self.assertRaises(ValueError):d.validate_prior_dispatch_run(run,commit,{**ctx,'ref':d.REF},tree)
 def test_exact_branch_and_no_grid_only_mode(self):
  with tempfile.TemporaryDirectory() as t:
   root=P(t).resolve();source=root/'ge-packaged-input';out=root/'ge-packaged-macos-evidence';source.mkdir();out.mkdir()
   env={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'macOS','GE_SIGNED_NATIVE_UI':'core-open-restart','GITHUB_REF':s.REF,'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REPOSITORY':'flowforever/GitEverything','RUNNER_TEMP':str(root),'GE_PACKAGED_DIR':str(source),'GE_E2E_OUTPUT_DIR':str(out)}
   self.assertEqual(b.environment(env,'core-open-restart'),(root,source,out))
   for k,v in [('GITHUB_REF',d.HISTORICAL_REF),('GE_SIGNED_NATIVE_UI','core-open-restart-diagnostic'),('RUNNER_OS','Windows')]:
    with self.assertRaises(ValueError):b.environment({**env,k:v},'core-open-restart')
  driver=load('e2e-packaged-macos-open-restart')
  with self.assertRaisesRegex(ValueError,'integrated lifecycle'):driver.run(grid_only=True)
 def test_narrow_workflow_and_exact_delta(self):
  paths=list(s.CHANGED);s.validate_delta(paths)
  for bad in (paths[:-1],paths+['src/App.tsx'],paths+[paths[0]]):
   with self.assertRaises(ValueError):s.validate_delta(bad)
  w=(ROOT/s.WORKFLOW).read_text();self.assertEqual(w.count('- {platform:'),1);self.assertIn('macos-26-intel',w);self.assertIn('scenario: core-open-restart-identity',w);self.assertIn(s.REF,w);self.assertNotIn('--grid-only',w);self.assertEqual(w.count('download-prior'),1);self.assertNotRegex(w,r'cargo build|pnpm build|tauri build|pull_request:|schedule:')
if __name__=='__main__':unittest.main()
