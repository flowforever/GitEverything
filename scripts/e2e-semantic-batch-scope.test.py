import importlib.util,json,pathlib,unittest
from unittest.mock import patch
s=importlib.util.spec_from_file_location('scope',pathlib.Path(__file__).with_name('e2e-semantic-batch-scope.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class ExactScope(unittest.TestCase):
    def test_exact_static_roster_and_negative_mutations(self):
        src='a'*40
        def text(root,*args):
            if args==('rev-parse',m.BASE+'^{tree}'):return m.BASE_TREE
            if args==('show','-s','--format=%P',m.BASE):return m.BASE_PARENT
            if args==('rev-parse',m.FROZEN+'^{tree}'):return m.FROZEN_TREE
            if args[0]=='ls-tree':
                p=args[-1];return (m.PINS[p] if p in m.PINS else '100644 blob '+src)+'\t'+p
            raise AssertionError(args)
        def git(root,*args):return json.dumps({'cases':[{'id':'GE-FIXTURE','candidate_evidence':[args[-1]],'verified_results':[]}]}).encode()
        with patch.object(m,'text',side_effect=text),patch.object(m,'git',side_effect=git),patch.object(m,'same_product',return_value=True),patch.object(m,'paths',return_value=m.ROSTER):
            self.assertTrue(m.exact_scope(None,m.BASE,src))
            self.assertFalse(m.exact_scope(None,'f'*40,src))
            for added in ('src/App.tsx','src/test/other.test.tsx','Cargo.lock','scripts/e2e-native-linux.sh','test/e2e/catalog/historical-native.json'):
                with patch.object(m,'paths',return_value=m.ROSTER|{added}):self.assertFalse(m.exact_scope(None,m.BASE,src))
            for omitted in m.ROSTER:
                with patch.object(m,'paths',return_value=m.ROSTER-{omitted}):self.assertFalse(m.exact_scope(None,m.BASE,src))
            for changed in m.PINS:
                def bad(root,*args):
                    if args==('ls-tree',src,'--',changed):return '100644 blob '+'f'*40+'\t'+changed
                    return text(root,*args)
                with patch.object(m,'text',side_effect=bad):self.assertFalse(m.exact_scope(None,m.BASE,src))
            with patch.object(m,'same_product',return_value=False):self.assertFalse(m.exact_scope(None,m.BASE,src))
            with patch.object(m,'git',side_effect=[b'{"cases":[{"candidate_evidence":[],"verified_results":[]}]}',b'{"cases":[{"candidate_evidence":[],"verified_results":[1]}]}']):self.assertFalse(m.exact_scope(None,m.BASE,src))
    def test_no_generic_manual_scheduled_or_untrusted_scope(self):
        for event in ('schedule','workflow_dispatch','push','pull_request'):
            self.assertFalse(m.classify(None,{'GITHUB_EVENT_NAME':event}))
            self.assertFalse(m.classify(None,{'GITHUB_EVENT_NAME':event},preview=True))
        self.assertEqual(len(m.ROSTER),48)
        self.assertTrue(all(p.startswith(('scripts/','src/test/','test/','.github/workflows/e2e-regression.yml')) for p in m.ROSTER))
if __name__=='__main__':unittest.main()
