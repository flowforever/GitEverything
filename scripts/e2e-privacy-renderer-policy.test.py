import importlib.util,json,pathlib,unittest
spec=importlib.util.spec_from_file_location('sec',pathlib.Path(__file__).with_name('e2e-privacy-renderer-policy.py'));p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
ENV={'caseId':'GE-SEC-002','level':'renderer-e2e','platform':'linux'}
def line(row):
    i,c,v=row;return 'GE_RENDERER_CHECK '+json.dumps({'id':i,'check':c,'variant':v})
def log(rows):return '\n'.join(line(r) for r in rows)
class Guards(unittest.TestCase):
    def test_exact_registry(self):
        self.assertEqual(sum(map(len,p.POLICY.values())),18);self.assertEqual(len(p.POLICY),3)
        self.assertEqual(p.sec002_renderer_policy(ENV),p.POLICY)
        for e in [dict(ENV,level='native'),dict(ENV,platform='windows'),dict(ENV,caseId='GE-SEC-001')]:self.assertIsNone(p.sec002_renderer_policy(e))
        registry=json.loads((pathlib.Path(__file__).parent.parent/'test/e2e/catalog/renderer-assertions.json').read_text())['checks']
        exact=[(x['suite'],x['id'],x['check'],v) for x in registry for v in x['variants']]
        fixed=[(s,*r) for s,rows in p.POLICY.items() for r in rows]
        self.assertCountEqual([r for r in exact if r[1]=='GE-SEC-002'],[r for r in fixed if r[1]=='GE-SEC-002'])
        for row in fixed:self.assertEqual(exact.count(row),1)
    def test_raw_exact(self):
        for suite,s in p.POLICY.items():
            rows=sorted(s); i,c,v=rows[0]; good=log(rows)
            self.assertTrue(p.verify_sec002_raw_renderer_log(ENV,suite,good))
            unrelated=('GE-MR-004','lgtm-plain-comment-approval-refusal-rollback-approve-withdraw','split/light')
            self.assertTrue(p.verify_sec002_raw_renderer_log(ENV,suite,good+'\n'+line(unrelated)))
            wrong_suite=next(r for other,rr in p.POLICY.items() if other!=suite for r in rr)
            bads=[log(rows[1:]),log(rows+[rows[0]]),log([('GE-BOGUS',c,v)]+rows[1:]),log([(i,c,'wrong')]+rows[1:]),good+'\n'+line(('GE-SEC-002','unreviewed','light')),good+'\n'+line(wrong_suite),good+'\nGE_RENDERER_CHECK {bad',good+'\nGE_RENDERER_CHECK '+json.dumps({'id':i,'check':c,'variant':v,'extra':True})]
            for bad in bads:
                with self.subTest(suite=suite,bad=bad[:70]),self.assertRaises((AssertionError,ValueError)):p.verify_sec002_raw_renderer_log(ENV,suite,bad)
            with self.assertRaises(AssertionError):p.verify_sec002_raw_renderer_log(ENV,'wrong-suite',good)
if __name__=='__main__':unittest.main()
