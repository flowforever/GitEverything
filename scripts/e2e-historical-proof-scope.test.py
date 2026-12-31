"""Local exact routing oracle. Does not run or count any product test."""
import importlib.util,pathlib,unittest,fnmatch,hashlib,subprocess
spec=importlib.util.spec_from_file_location('scope',pathlib.Path(__file__).with_name('e2e-historical-proof-scope.py'));s=importlib.util.module_from_spec(spec);spec.loader.exec_module(s)
def original_hashes():
    # Original #353 gate remains pinned to actual reviewed historical bytes,
    # not silently loosened to the new supplemental workflow versions.
    return all(hashlib.sha256(subprocess.check_output(['git','-C',str(s.ROOT),'show',s.SUPPLEMENTAL_BASE+':'+n])).hexdigest()==d for n,d in {**s.WORKFLOW_HASHES,**s.BOOTSTRAP_ONLY_HASHES}.items())

PR382_PRIOR='b7221abe1ff64eafc452f18c4acce1e8a843d638'
PR382_RETAINED='2a6df21ce43179dfe11db0a23e4eb29ffe8a7d88'
PR382_PRIOR_SHA='0fb5f00314bd49f63eca7eae90d0d6473c0ed2675f858b928060b0cd6d381cf6'
PR382_NORMALIZED_SHA='e8840487bae029289c260541e1ce965c3e161d7049692ca7bbbb9a0207fcbda5'
PR382_SCRIPT='scripts/e2e-pr382-exact-retention.py'
PR382_SUFFIX=") && !(needs.pr382_exact_retention.result == 'success' && needs.pr382_exact_retention.outputs.retained == 'true') }}"
PR382_JOBS=['native-linux','native-windows','native-macos','packaged-linux','packaged-windows','packaged-macos']
def checked_pr382_overlay(y,guard_bytes,prior):
    """Reverse only the exact reviewed #382 retention wrapper for old generic assertions."""
    import re
    assert hashlib.sha256(prior.encode()).hexdigest()==PR382_PRIOR_SHA
    own=hashlib.sha256(guard_bytes).hexdigest()
    pin="echo '"+own+"  "+PR382_SCRIPT+"'"
    assert y.count(pin)==1 and y.count(own)==1, 'wrong exact retention guard pin'
    normalized=y.replace(own,'__PR382_GUARD_SHA__')
    assert hashlib.sha256(normalized.encode()).hexdigest()==PR382_NORMALIZED_SHA, 'unreviewed retention overlay'
    # Six and only six ordinary native/package jobs are conditionally exempt.
    # The complete reverse must recover the immutable ordinary b722 workflow.
    for job in PR382_JOBS:
        pattern=r'^  '+re.escape(job)+r':\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)'
        m=re.search(pattern,y,flags=re.M|re.S);assert m is not None,job
        block=m.group(0)
        need=re.findall(r'^    needs: \[([^\n]+), pr382_exact_retention\]$',block,re.M)
        condition=re.findall(r'^    if: \$\{\{ \((.*)'+re.escape(PR382_SUFFIX)+r'$',block,re.M)
        assert len(need)==len(condition)==1,job
        corrected=re.sub(r'^    needs: \[([^\n]+), pr382_exact_retention\]$',r'    needs: [\1]',block,count=1,flags=re.M)
        corrected=re.sub(r'^    if: \$\{\{ \((.*)'+re.escape(PR382_SUFFIX)+r'$',lambda v:'    if: ${{ '+v.group(1)+' }}',corrected,count=1,flags=re.M)
        y=y[:m.start()]+corrected+y[m.end():]
    for job in ('pr382_exact_retention','pr382_retained_readiness'):
        pattern=r'^  '+job+r':\n(.*?)(?=^  [a-zA-Z0-9_-]+:|\Z)'
        matches=list(re.finditer(pattern,y,re.M|re.S));assert len(matches)==1,job
        m=matches[0];y=y[:m.start()]+y[m.end():]
    assert y==prior, 'retention touched ordinary or historical gates'
    return y
def old_generic_workflow(y):
    # Normal workflows keep the old actual assertions, with no skipped test.
    if 'pr382_exact_retention' not in y and 'pr382_retained_readiness' not in y:
        return y
    prior=subprocess.check_output(['git','-C',str(s.ROOT),'show',PR382_PRIOR+':'+s.REGRESSION]).decode()
    return checked_pr382_overlay(y,(s.ROOT/PR382_SCRIPT).read_bytes(),prior)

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
        y=old_generic_workflow((s.ROOT/s.REGRESSION).read_text())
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
    def test_exact_pr382_retention_overlay_and_refusals(self):
        # Actual immutable #382 fixture, including future normal workflows
        # after this one-off route is removed. No evidence admission or grant.
        def read(commit,path):
            return subprocess.check_output(['git','-C',str(s.ROOT),'show',commit+':'+path])
        prior=read(PR382_PRIOR,s.REGRESSION).decode()
        actual=read(PR382_RETAINED,s.REGRESSION).decode()
        guard=read(PR382_RETAINED,PR382_SCRIPT)
        self.assertEqual(checked_pr382_overlay(actual,guard,prior),prior)
        self.assertEqual(old_generic_workflow(prior),prior)
        mutations=[
            actual.replace("needs.pr382_exact_retention.result == 'success'","needs.pr382_exact_retention.result != 'failure'",1),
            actual.replace(", pr382_exact_retention]","]",1),
            actual.replace("needs.proof_scope.outputs.skip_native_build != 'true'","needs.proof_scope.outputs.skip_native_build == 'true'",1),
            actual.replace("    needs: successor_retention","    needs: [successor_retention, pr382_exact_retention]",1),
            actual.replace("test/e2e-historical-sec002-linux-closure","test/other",1),
            actual.replace("  pr382_retained_readiness:","  unreviewed_readiness:",1),
        ]
        for wrong in mutations:
            self.assertNotEqual(wrong,actual)
            with self.assertRaises(AssertionError):checked_pr382_overlay(wrong,guard,prior)
        with self.assertRaises(AssertionError):checked_pr382_overlay(actual,guard+b"\n",prior)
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
