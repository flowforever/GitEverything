"""Local exact routing oracle. Does not run or count any product test."""
import importlib.util,pathlib,unittest,fnmatch,hashlib,subprocess
spec=importlib.util.spec_from_file_location('scope',pathlib.Path(__file__).with_name('e2e-historical-proof-scope.py'));s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
def original_hashes():
    # Original #353 gate remains pinned to actual reviewed historical bytes,
    # not silently loosened to the new supplemental workflow versions.
    return all(hashlib.sha256(subprocess.check_output(['git','-C',str(s.ROOT),'show',s.SUPPLEMENTAL_BASE+':'+n])).hexdigest()==d for n,d in {**s.WORKFLOW_HASHES,**s.BOOTSTRAP_ONLY_HASHES}.items())
class Guard(unittest.TestCase):
    def test_exact_bootstrap_only(self):
        changed={s.REGRESSION,s.CATALOG,'scripts/e2e-historical-ledger-audit.py'}
        args=(changed,s.BOOTSTRAP_BASE,s.BOOTSTRAP_TREE,True,True,True,True)
        self.assertTrue(s.should_skip_native(*args))
        for i,value in ((0,changed|{'src/App.tsx'}),(0,changed|{'test/e2e/catalog/cases.json'}),(0,changed|{'scripts/e2e-native-linux.sh'}),(0,{s.REGRESSION}),(1,'0'*40),(2,'0'*40),(3,False),(4,False),(5,False),(6,False)):
            a=list(args);a[i]=value
            with self.subTest(i=i,value=value):self.assertFalse(s.should_skip_native(*a))
        self.assertFalse(s.proof_only({s.REGRESSION}))
        self.assertTrue(s.proof_only({'test/e2e/catalog/historical-native.json'}))
    def test_exact_paths_and_untouched_generic_gates(self):
        y=(s.ROOT/s.REGRESSION).read_text()
        patterns=[l.strip().removeprefix("- '").removesuffix("'") for l in y.splitlines() if l.startswith("      - '")]
        excluded={p[1:] for p in patterns if p.startswith('!')}
        self.assertEqual(excluded,s.PROOF_PATHS)
        self.assertNotIn(s.REGRESSION,excluded)
        self.assertTrue(all('*' not in p and '?' not in p for p in excluded))
        def triggers(changed):
            def matched(p):
                yes=False
                for f in patterns:
                    if f.startswith('!'):
                        if fnmatch.fnmatchcase(p,f[1:]):yes=False
                    elif fnmatch.fnmatchcase(p,f):yes=True
                return yes
            return any(matched(p) for p in changed)
        one={'test/e2e/catalog/historical-native.json'}
        self.assertFalse(triggers(one))
        for p in ('src/App.tsx','src-tauri/src/lib.rs','test/e2e/catalog/cases.json','scripts/e2e-native-linux.sh','test/apple-repo-browser/core.mjs','package.json','pnpm-lock.yaml',s.REGRESSION):
            self.assertTrue(triggers(one|{p}),p)
        # The reviewed #378 successor adds its separate exact retention
        # dependency; #380 additionally splits the Mac seal producer from
        # its consumer. Original historical proof_scope remains mandatory.
        original=subprocess.check_output(['git','-C',str(s.ROOT),'show','20c054cec1e8104ff07066819bd16c46a04b01de:'+s.REGRESSION],text=True)
        self.assertEqual(original.count("needs: [proof_scope]"),3)
        self.assertEqual(y.count("needs: [proof_scope, successor_retention]"),3)
        self.assertEqual(y.count("needs: [proof_scope, successor_retention, native-macos-seal]"),1)
        import re
        for slot in ("linux","windows","macos"):
            block=re.search(r'^  native-'+slot+r':\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)',y,flags=re.M|re.S).group(1)
            expected="needs: [proof_scope, successor_retention, native-macos-seal]" if slot=="macos" else "needs: [proof_scope, successor_retention]"
            self.assertEqual(re.findall(r'^    (needs: .*?)$',block,flags=re.M),[expected],slot)
            self.assertIn("needs.proof_scope.result != 'success'",block)
            self.assertIn("needs.proof_scope.outputs.skip_native_build != 'true'",block)
            self.assertIn("needs.successor_retention.result == 'skipped'",block)
            if slot=="macos":
                positive="(((github.event_name == 'pull_request' && github.event.pull_request.number == 380 && github.repository_id == '1460836179' && github.repository == 'flowforever/GitEverything') && needs.successor_retention.result == 'success' && needs.successor_retention.outputs.daily_retained == 'true' && needs.successor_retention.outputs.macos_recovery_required == 'true' && needs.proof_scope.result == 'success') && needs.native-macos-seal.result == 'skipped' && needs.successor_retention.outputs.macos_cross_successor_reuse == 'true' && github.run_attempt == '1')"
                self.assertIn(positive,block)
                self.assertNotIn("needs.native-macos-seal.result == 'success'",block)
                self.assertIn("!(github.event_name == 'pull_request' && github.event.pull_request.number == 380 && github.repository_id == '1460836179' && github.repository == 'flowforever/GitEverything')",block)
        producer=re.search(r'^  native-macos-seal:\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)',y,flags=re.M|re.S).group(1)
        self.assertEqual(re.findall(r'^    (needs: .*?)$',producer,flags=re.M),["needs: [proof_scope, successor_retention]"])
        self.assertEqual(re.findall(r'^    (if: .*?)$',producer,flags=re.M),["if: ${{ false }}"])
        self.assertEqual(producer.split("    steps:\n",1)[1].strip().splitlines(),[
            "- name: Refuse any new Mac Native build in this test-only recovery",
            "        run: exit 1",
        ])
        readiness=re.search(r'^  retained-mr-readiness:\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)',y,flags=re.M|re.S).group(1)
        self.assertIn('test "$MACOS_SEAL_RESULT" = skipped',readiness)
        self.assertIn('test "$NATIVE_MACOS_RESULT" = success',readiness)
        self.assertIn('$CROSS_SUCCESSOR_REUSE',readiness)
        self.assertEqual(y.count("needs: [successor_retention]"),3)
        self.assertEqual(y.count("needs.proof_scope.result != 'success'"),3)
        for job in ('contract','renderer','packaged-linux','packaged-windows','packaged-macos'):
            import re
            block=re.search(r'^  '+re.escape(job)+r':\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)',y,flags=re.M|re.S).group(1)
            self.assertNotIn('proof_scope',block)
        self.assertIn("if: always() && github.event_name != 'pull_request'",y)
        self.assertIn('node scripts/check-e2e-catalog.mjs --require-complete',y)
        self.assertIn('Independently verify staged historical admissions before any native-build exemption',y)
        self.assertIn('python3 -B scripts/e2e-historical-ledger-audit.py',y)
        self.assertTrue(original_hashes());self.assertFalse(s.hashes_match(s.ROOT))
        catalog=(s.ROOT/s.CATALOG).read_text()
        self.assertIn('python3 scripts/e2e-audit-admissions.py',catalog)
        self.assertIn('python3 -B scripts/e2e-historical-ledger-audit.py',catalog)
    def test_exact_preview_exclusions_and_bootstrap_only(self):
        y=(s.ROOT/s.PREVIEW).read_text()
        excluded={l.strip().removeprefix("- '!").removesuffix("'") for l in y.splitlines() if l.startswith("      - '!")}
        self.assertEqual(excluded,s.PROOF_PATHS)
        self.assertNotIn(s.PREVIEW,excluded)
        self.assertNotIn(s.REGRESSION,excluded)
        self.assertIn("      - '**'",y)
        # Preview PR path filters for preview code and manual trigger stay.
        self.assertIn('      - ".github/scripts/preview-config.mjs"',y)
        self.assertIn('      - ".github/scripts/preview-config.test.mjs"',y)
        self.assertIn('  workflow_dispatch:',y)
        self.assertIn("needs.proof_scope.result != 'success'",y)
        self.assertIn("pnpm tauri build --bundles",y)
        changed={s.REGRESSION,s.CATALOG,s.PREVIEW,'test/e2e/catalog/historical-native.json'}
        args=(changed,s.BOOTSTRAP_BASE,s.BOOTSTRAP_TREE,True,True,True,True,'push')
        self.assertTrue(s.should_skip_preview(*args))
        for i,v in ((0,changed|{'src/App.tsx'}),(0,changed|{'.github/scripts/preview-config.mjs'}),(0,{s.PREVIEW}),(1,'0'*40),(2,'0'*40),(3,False),(4,False),(5,False),(6,False),(7,'workflow_dispatch')):
            a=list(args);a[i]=v
            with self.subTest(i=i,v=v):self.assertFalse(s.should_skip_preview(*a))
        self.assertFalse(s.classify_preview(s.ROOT,{'GITHUB_EVENT_NAME':'workflow_dispatch'}))
        self.assertTrue(original_hashes());self.assertFalse(s.hashes_match(s.ROOT))
    def test_source_identity_repair_is_only_exact_bootstrap_input(self):
        self.assertEqual(s.BOOTSTRAP_ONLY_SOURCE_PATHS,{'scripts/e2e-source-identity.mjs','scripts/e2e-source-identity.test.mjs'})
        self.assertFalse(s.PROOF_PATHS&s.BOOTSTRAP_ONLY_SOURCE_PATHS)
        self.assertFalse(s.proof_only(s.BOOTSTRAP_ONLY_SOURCE_PATHS))
        changed={s.REGRESSION,s.CATALOG,s.PREVIEW}|s.BOOTSTRAP_ONLY_SOURCE_PATHS
        self.assertTrue(s.proof_only(changed,bootstrap=True))
        self.assertTrue(original_hashes());self.assertFalse(s.bootstrap_hashes_match(s.ROOT))
        a=(changed,s.BOOTSTRAP_BASE,s.BOOTSTRAP_TREE,False,True,True,True)
        self.assertFalse(s.should_skip_native(*a))
if __name__=='__main__':unittest.main()
