import copy,runpy,pathlib,unittest,re
ROOT=pathlib.Path(__file__).resolve().parent.parent
m=runpy.run_path(str(ROOT/'scripts/e2e-historical-native-two-proof-scope.py'))
class Test(unittest.TestCase):
    def test_exact_branch_parent_event_path_roster_and_prior_ledger(self):
        env={'GITHUB_ACTIONS':'true','RUNNER_ENVIRONMENT':'github-hosted','RUNNER_OS':'Linux','GITHUB_REPOSITORY':m['REPOSITORY'],'GITHUB_EVENT_NAME':'workflow_dispatch','GITHUB_REF':m['BRANCH'],'GITHUB_WORKFLOW_REF':m['REPOSITORY']+'/'+m['WORKFLOW']+'@'+m['BRANCH'],'GITHUB_SHA':'a'*40,'GITHUB_WORKFLOW_SHA':'a'*40,'GITHUB_RUN_ID':'1','GITHUB_RUN_ATTEMPT':'1'}
        event={'ref':m['BRANCH'],'repository':{'id':m['REPO_ID'],'full_name':m['REPOSITORY']},'inputs':{}}
        entries={p:f'100644 blob {b}\t{p}' for p,b in m['BLOBS'].items()};entries.update({p:f'100644 blob {"0"*40}\t{p}' for p in m['SCOPE_FILES']})
        prior={p:f'100644 blob {b}\t{p}' for p,b in m['UNCHANGED'].items()}
        args=[env,event,'a'*40,m['PARENT'],m['TREE'],'',entries,prior];m['context'](*args)
        for i,v in [(0,{**env,'GITHUB_REF':'refs/heads/master'}),(0,{**env,'GITHUB_EVENT_NAME':'pull_request'}),(0,{**env,'RUNNER_OS':'Windows'}),(1,{**event,'inputs':{'fake':'1'}}),(2,'b'*40),(3,'b'*40),(4,'b'*40),(5,' M product'),(6,{**entries,'src/App.tsx':'foreign'}),(6,{p:x for p,x in entries.items() if p!=m['WORKFLOW']}),(7,{**prior,'test/e2e/catalog/historical-native.json':'changed'})]:
            bad=copy.deepcopy(args);bad[i]=v
            with self.assertRaises(ValueError):m['context'](*bad)
        for p in m['BLOBS']:
            bad=copy.deepcopy(args);bad[6][p]=f'100644 blob {"0"*40}\t{p}'
            with self.assertRaises(ValueError):m['context'](*bad)
    def test_manual_only_two_authenticated_read_only_jobs_no_runtime(self):
        w=(ROOT/m['WORKFLOW']).read_text()
        self.assertEqual(re.findall(r'^  ([a-z-]+):$',w.split('jobs:\n',1)[1],re.M),['exact-proof-scope','authenticate-exact-proof'])
        self.assertIn('  workflow_dispatch:',w);self.assertIn("github.ref == '"+m['BRANCH']+"'",w)
        self.assertIn('contents: read',w);self.assertIn('actions: read',w);self.assertIn('proof: [windows-dif013, macos-app001]',w)
        self.assertEqual(w.count('GH_TOKEN:'),1);self.assertEqual(w.count('--verify-manifest'),2)
        for bad in ('pull_request:', 'schedule:', 'tauri build','pnpm build','cargo build','continue-on-error:','contents: write','actions: write','e2e-native-windows-frozen.ps1','e2e-native-macos-app-restart.sh','github.event.pull_request'):
            self.assertNotIn(bad,w)
if __name__=='__main__':unittest.main()
