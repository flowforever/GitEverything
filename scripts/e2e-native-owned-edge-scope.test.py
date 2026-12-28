import copy,runpy,unittest
from pathlib import Path
m=runpy.run_path(str(Path(__file__).with_name('e2e-native-owned-edge-scope.py')))
class Scope(unittest.TestCase):
    def test_exact_roster_source_and_platform_fail_closed(self):
        roster={p:f'100644 blob {b}\t{p}' for p,b in m['SOURCE_BLOBS'].items()}
        roster.update({p:f'100644 blob {"0"*40}\t{p}' for p in m['SCOPE_FILES']})
        ctx={'source':'a'*40};plan=m['desktop']['read_plan']()
        args=[ctx,ctx['source'],m['PARENT'],m['TREE'],'',roster,'repo-edge-native','Linux',plan]
        m['scope'](*args)
        for index,value in [(1,'b'*40),(2,'c'*40),(3,'d'*40),(4,' M forbidden'),(5,{**roster,'src/App.tsx':'forbidden'}),(5,{k:v for k,v in roster.items() if k!='.github/workflows/e2e-regression.yml'}),(6,'forge-gui-edge'),(7,'Windows'),(8,{**plan,'windows':{'mode':'produce-once'}})]:
            bad=copy.deepcopy(args);bad[index]=value
            with self.assertRaises(ValueError):m['scope'](*bad)
        for platform in ('Windows','macOS'):
            good=copy.deepcopy(args);good[6]='desktop-repo-edge-native';good[7]=platform;m['scope'](*good)
    def test_exact_workflow_matrix_and_native_producer_disable(self):
        w=Path('.github/workflows/e2e-regression.yml').read_text()
        for job,nextjob,target in [('native-functional','desktop-build-windows','repo-edge-native'),('desktop-functional-windows','desktop-build-macos','desktop-repo-edge-native'),('desktop-functional-macos','receipt','desktop-repo-edge-native')]:
            block=w.split('  '+job+':\n',1)[1].split('  '+nextjob+':\n',1)[0]
            roster=next(x.strip().split('[',1)[1].rstrip(']').split(', ') for x in block.splitlines() if x.strip().startswith('scenario: ['))
            excluded=[x.strip().removeprefix('- scenario: ') for x in block.splitlines() if x.strip().startswith('- scenario: ')]
            self.assertEqual(len(roster),len(set(roster)));self.assertEqual(len(excluded),len(set(excluded)));self.assertEqual(set(roster)-set(excluded),{target})
            self.assertIn('e2e-native-owned-edge-raw.mjs',block)
        self.assertEqual(w.count("if: ${{ false && needs.scope.outputs."),2)
        self.assertNotIn('e2e-native-windows-seeded-build.ps1',w)
        self.assertNotIn('e2e-native-windows-seeded-consumer.ps1',w)
if __name__=='__main__':unittest.main()
