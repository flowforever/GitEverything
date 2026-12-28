import copy,runpy,subprocess,sys,unittest
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name('e2e-native-owned-edge-scope.py')))
class Scope(unittest.TestCase):
    def test_exact_roster_source_and_platform_fail_closed(self):
        roster={p:f'100644 blob {b}\t{p}' for p,b in m['SOURCE_BLOBS'].items()}
        roster.update({p:f'100644 blob {"0"*40}\t{p}' for p in m['SCOPE_FILES']})
        ctx={'source':'a'*40};plan=m['desktop']['read_plan']()
        args=[ctx,ctx['source'],m['PARENT'],m['TREE'],'',roster,None,'Linux',plan]
        m['scope'](*args)
        for index,value in [(1,'b'*40),(2,'c'*40),(3,'d'*40),(4,' M forbidden'),(5,{**roster,'src/App.tsx':'forbidden'}),(5,{k:v for k,v in roster.items() if k!='.github/workflows/e2e-regression.yml'}),(6,'forge-gui-edge'),(7,'Windows'),(8,{**plan,'windows':{'mode':'produce-once'}})]:
            bad=copy.deepcopy(args);bad[index]=value
            with self.assertRaises(ValueError):m['scope'](*bad)
        for platform,scenario in [('macOS','desktop-repo-edge-native'),('macOS','desktop-app-restart')]:
            good=copy.deepcopy(args);good[6]=scenario;good[7]=platform;m['scope'](*good)
        for platform,scenario in [('Linux','repo-edge-native'),('Linux','forge-gui-review-default-account'),('Windows','desktop-app-restart'),('Windows','desktop-repo-edge-native'),('macOS','desktop-app-profile-batch')]:
            bad=copy.deepcopy(args);bad[6]=scenario;bad[7]=platform
            with self.assertRaises(ValueError):m['scope'](*bad)
    def test_actual_preflight_commands_do_not_create_python_cache(self):
        self.assertTrue(sys.dont_write_bytecode, "strict scope must start with -B or equivalent inherited no-bytecode setting")
        cache=Path('scripts/__pycache__')
        self.assertFalse(cache.exists(), "previous command already polluted strict checkout")
        for command in ('scripts/e2e-native-frozen-desktop.test.py','scripts/e2e-native-frozen-reuse.test.py'):
            run=subprocess.run([sys.executable,'-B',command],text=True,capture_output=True,timeout=120)
            self.assertEqual(run.returncode,0,run.stdout+run.stderr)
            self.assertFalse(cache.exists(), "actual preflight created untracked bytecode")
    def test_exact_workflow_matrix_and_native_producer_disable(self):
        w=Path('.github/workflows/e2e-regression.yml').read_text()
        for job,nextjob,target in [('native-functional','desktop-build-windows','forge-gui-review-default-account'),('desktop-functional-windows','desktop-build-macos','desktop-repo-edge-native'),('desktop-functional-macos','receipt','desktop-repo-edge-native')]:
            block=w.split('  '+job+':\n',1)[1].split('  '+nextjob+':\n',1)[0]
            roster=next(x.strip().split('[',1)[1].rstrip(']').split(', ') for x in block.splitlines() if x.strip().startswith('scenario: ['))
            excluded=[x.strip().removeprefix('- scenario: ') for x in block.splitlines() if x.strip().startswith('- scenario: ')]
            self.assertEqual(len(roster),len(set(roster)));self.assertEqual(len(excluded),len(set(excluded)));self.assertEqual(set(roster)-set(excluded),({'desktop-repo-edge-native','desktop-app-restart'} if job=='desktop-functional-macos' else set()))
            if job=='native-functional':
                self.assertIn('e2e-native-review-default-account-raw.mjs',block)
                self.assertIn('scripts/e2e-native-review-default-account.test.mjs',block)
                self.assertIn("if: ${{ false && needs.scope.result == 'success' }}",block)
            else:
                self.assertIn('e2e-native-owned-edge-raw.mjs',block)
                self.assertIn('PYTHONDONTWRITEBYTECODE: "1"',block)
                self.assertIn('python -B scripts/e2e-native-frozen-desktop.test.py',block)
                self.assertIn('python -B scripts/e2e-native-owned-edge-scope.test.py',block)
                self.assertIn('python -B scripts/e2e-native-owned-edge-scope.py source',block)
                if job=='desktop-functional-windows':
                    self.assertIn('if: ${{ false && always() && !cancelled()',block)
                    self.assertIn('WindowsPowerShell\\v1.0\\powershell.exe',block)
                    self.assertIn('e2e-native-owned-edge-windows-plan.test.ps1',block)
                    self.assertLess(block.index('e2e-native-owned-edge-windows-plan.test.ps1'),block.index('e2e-native-owned-edge-raw.mjs'))
                if job=='desktop-functional-macos':
                    self.assertIn('e2e-native-macos-app-restart-frozen.py fetch',block)
                    self.assertIn('e2e-native-macos-app-restart.sh',block)
                    self.assertIn('e2e-native-macos-app-restart-raw.py',block)
        self.assertEqual(w.count("if: ${{ false && needs.scope.outputs."),2)
        self.assertNotIn('e2e-native-windows-seeded-build.ps1',w)
        self.assertNotIn('e2e-native-windows-seeded-consumer.ps1',w)
if __name__=='__main__':unittest.main()
