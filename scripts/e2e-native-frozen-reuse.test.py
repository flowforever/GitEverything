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
        w=Path('.github/workflows/e2e-regression.yml').read_text()
        self.assertIn('name: NON-ADMISSION frozen native WebDriver functional E2E pilot',w)
        self.assertIn('workflow_dispatch:',w)
        self.assertIn('description: daily = exact Mac Clone-only partial journey; no picker, no builds',w)
        self.assertIn('max-parallel: 41',w)
        self.assertIn('GE_NATIVE_FROZEN_POLICY: "1"',w)
        row=next(line for line in w.splitlines() if line.strip().startswith('scenario: ['))
        self.assertEqual(set(row.split('[',1)[1].rstrip(']').split(', ')),set(m.SCENARIOS))
        # All Linux and Windows lanes disabled: prior exact #180 and #186 successes must not repeat.
        linux=w.split('  native-functional:\n',1)[1].split('  desktop-build-windows:\n',1)[0]
        self.assertEqual(next(x.strip() for x in linux.splitlines() if x.strip().startswith('if:')),"if: ${{ false && needs.scope.result == 'success' }}")
        self.assertIn('    needs: [scope]',linux)
        declared=row.split('[',1)[1].rstrip(']').split(', ')
        excluded=[line.strip().removeprefix('- scenario: ') for line in linux.splitlines() if line.strip().startswith('- scenario: ')]
        self.assertEqual(len(declared),49);self.assertEqual(len(set(declared)),49)
        self.assertEqual(len(excluded),49);self.assertEqual(len(set(excluded)),49)
        self.assertEqual(set(excluded),set(declared))
        self.assertIn('GE_E2E_EXPECT_DEPS=1 node --test scripts/e2e-native-forge-{fixture,tls,preflight,gui,watch-journey,mr-journey,clipboard-journey,',linux)
        self.assertIn('e2e-native-forge-provision.py',linux)
        self.assertIn('e2e-native-frozen-reuse.py fetch',linux)
        for platform in ('windows','macos'):
            job=w.split(f'  desktop-build-{platform}:\n',1)[1]
            first_if=next(line.strip() for line in job.splitlines() if line.strip().startswith('if:'))
            self.assertTrue(first_if.startswith('if: ${{ false'))
            job=w.split(f'  desktop-functional-{platform}:\n',1)[1]
            first_if=next(line.strip() for line in job.splitlines() if line.strip().startswith('if:'))
            self.assertEqual(first_if,"if: ${{ "+("false && " if platform=="windows" else "")+"always() && !cancelled() && needs.scope.result == 'success' && needs.scope.outputs."+platform+"_build == 'false' && needs.desktop-build-"+platform+".result == 'skipped' }}")
            self.assertIn(f'needs: [scope, desktop-build-{platform}]',job)
            matrix=job.split('      matrix:\n',1)[1].split('    env:',1)[0]
            d=next(x.strip() for x in matrix.splitlines() if x.strip().startswith('scenario: [')).split('[',1)[1].rstrip(']').split(', ')
            e=[x.strip().removeprefix('- scenario: ') for x in matrix.splitlines() if x.strip().startswith('- scenario: ')]
            wanted={'desktop-repo-clone-macos'} if platform=='macos' else set()
            self.assertTrue(first_if.startswith('if: ${{ '+('false && ' if platform=='windows' else '')+'always()'))
            if platform=='macos':
                self.assertIn('scripts/e2e-native-macos-context-target.test.mjs',job)
                self.assertIn('scripts/e2e-native-macos-sort-passive.test.mjs',job)
                self.assertNotIn("GE_NATIVE_MAC_SORT_KEYBOARD_ONLY",job)
                self.assertEqual(job.split("  receipt:\n",1)[0].count('case "$GE_FROZEN_DESKTOP_SCENARIO" in desktop-repo-clone-macos) ;; *) exit 1;; esac'),3)
                self.assertIn('e2e-native-macos-picker.test.mjs',job)
                self.assertIn('scripts/e2e-native-frozen-desktop.py fetch macos',job)
                self.assertIn('bash scripts/e2e-native-macos-frozen.sh',job)
                self.assertNotIn('bash scripts/e2e-native-macos-app-restart.sh',job)
            else:self.assertNotIn('GE_NATIVE_MAC_SORT_PASSIVE_ONLY',job.split('  desktop-build-macos:\n',1)[0])
            if platform=='windows':
                self.assertIn("node --test --test-name-pattern='^(?!Windows actual compiler and disposable native child receipt).*' scripts/e2e-native-desktop-external-dispatch.test.mjs scripts/e2e-native-windows-fresh-repo.test.mjs",job)
                self.assertIn('python -B scripts/e2e-native-frozen-desktop.py fetch windows',job)
                self.assertIn("$env:GE_FROZEN_DESKTOP_SCENARIO -cne 'desktop-repo-edge-native'",job)
                self.assertIn("preflight-source-identity.json",job)
                self.assertIn("$identity.sourceTree -cne (git rev-parse 'HEAD^{tree}')",job)
                self.assertIn('scripts/e2e-native-windows-frozen.ps1',job)
            self.assertIn('scripts/e2e-native-follow-hook-config.test.mjs',job)
            self.assertIn('scripts/e2e-native-follow-shell-receipt.test.mjs',job)
            self.assertIn('scripts/e2e-native-follow-inventory.test.mjs',job)
            self.assertIn('scripts/e2e-native-desktop-file-manager.test.mjs',job)
            self.assertIn('scripts/e2e-native-diagnostic-save-windows.test.mjs',job)
            self.assertEqual(len(d),len(set(d)));self.assertEqual(len(e),len(set(e)));self.assertEqual(set(e),set(d)-wanted)
        self.assertEqual(w.count("GE_NATIVE_MAC_SORT_PASSIVE_ONLY"),0)
        self.assertEqual(w.count("GE_NATIVE_MAC_SORT_KEYBOARD_ONLY"),0)
        # Receipt declaration remains unchanged except disabled; never repeat #143.
        import re
        self.assertEqual(set(re.findall(r'^  ([a-z-]+):$',w.split('jobs:\n',1)[1],re.M)),{'scope','native-functional','desktop-build-windows','desktop-functional-windows','desktop-build-macos','desktop-functional-macos','receipt'})
        receipt=w.split('  receipt:\n',1)[1]
        self.assertEqual(next(x.strip() for x in receipt.splitlines() if x.strip().startswith('if:')),"if: ${{ false && github.repository == 'flowforever/GitEverything' && github.ref == 'refs/heads/test/e2e-native-functional-frozen' && inputs.profile == 'daily' }}")
        self.assertIn('runs-on: windows-2025',receipt);self.assertIn('timeout-minutes: 15',receipt)
        self.assertIn("GE_E2E_RECEIPT_DIAGNOSTIC: '1'",receipt)
        self.assertEqual(re.findall(r'uses: ([^\n]+)',receipt),['actions/checkout@v7','actions/setup-node@v7.1.0','actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9'])
        self.assertIn('persist-credentials: false',receipt)
        self.assertIn('node scripts/e2e-source-identity.mjs',receipt)
        self.assertIn("$identity.sourceTree -cne (git rev-parse 'HEAD^{tree}')",receipt)
        self.assertIn('node --test scripts/e2e-native-desktop-external-dispatch.test.mjs scripts/e2e-native-windows-fresh-repo.test.mjs',receipt)
        self.assertIn('nonadmission-windows-dispatch-fixture-diagnostic-',receipt)
        self.assertEqual(len(re.findall(r'^        run: \|$',receipt,re.M)),2)
        for forbidden in ('needs:','strategy:','matrix:','GH_TOKEN','frozen-desktop.py','frozen-reuse.py','pnpm','cargo','download-artifact','native-windows-frozen','native-macos-frozen','native-linux-frozen'):
            self.assertNotIn(forbidden,receipt)
        self.assertNotIn("GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY",w)
        invocation=linux.split('      - name: Actual isolated native Forge Review default account journey (non-admission)\n',1)[1].split('      - name:',1)[0]
        self.assertNotIn("GE_NATIVE_ISSUE_NEW_DIAGNOSTIC_ONLY",invocation)
        self.assertIn('bash scripts/e2e-native-linux-frozen.sh',invocation)
        self.assertIn('test "$GE_NATIVE_SCENARIO" = forge-gui-review-default-account',invocation)
        self.assertIn('e2e-native-review-default-account-raw.mjs',invocation)
        self.assertNotIn('GE_NATIVE_CLIPBOARD_BRACKET_ONLY',w)
        self.assertIn("scripts/e2e-native-forge-account-bracket.test.mjs",linux)
        self.assertIn("scripts/e2e-native-mr-edge.test.mjs",linux)
        scope=w.split('  native-functional:\n',1)[0]
        self.assertIn('python3 -B scripts/e2e-native-frozen-reuse.test.py',scope)
        self.assertIn('python3 -B scripts/e2e-native-network-namespace.test.py',scope)
        self.assertIn('nonadmission-frozen-native-functional-',w)
        self.assertIn('e2e-native-frozen-reuse.py fetch',w)
        for forbidden in ('  pull_request:','  schedule:','  baseline-readiness:','tauri build','cargo install','continue-on-error:','signed-package-consumer-'):
            self.assertNotIn(forbidden,w)
    def test_runner_new_profile_no_compile_and_separate_historical_stage(self):
        s=Path('scripts/e2e-native-linux-frozen.sh').read_text()
        for x in ['mktemp -d','e2e-native-frozen-reuse.py stage','e2e-native-network-namespace.py','e2e-native-build-shadow-launch.py --conclude','refs/heads/'+m.BRANCH]:self.assertIn(x,s)
        for x in ['tauri build','cargo install','e2e-native-build-shadow-stage.py']:self.assertNotIn(x,s)
if __name__=='__main__':unittest.main()
