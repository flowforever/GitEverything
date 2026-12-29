"""Fixed three-platform APP002 historical admission scope; no execution."""
import copy,importlib.util,json,pathlib,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(n):
    s=importlib.util.spec_from_file_location(n,ROOT/'scripts'/(n+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
a=load('e2e-historical-ledger-audit');m=a.app002
class Tests(unittest.TestCase):
    def test_exact_whole_native_rows(self):
        d=json.loads((ROOT/a.NATIVE_LEDGER).read_bytes());rows=a.records('native',d)
        # This test owns only the exact historical APP002 cohort, not the
        # later independently audited SEC001, SEC002 and INT003 additions. records() above still
        # validates all present rows before isolating the old 31-row roster.
        old={key:row for key,row in rows.items() if key not in a.sec001.KEYS|a.sec002.KEYS|a.int003.KEYS}
        self.assertEqual(len(old),31)
        for key in set(rows)-set(old):
            module=a.sec001 if key in a.sec001.KEYS else a.sec002 if key in a.sec002.KEYS else a.int003
            self.assertEqual(rows[key],module.expected(ROOT,*key))
        self.assertEqual([r for r in d['verifiedResults'] if r['id']=='GE-APP-002'],[m.expected(ROOT,'GE-APP-002',p) for p in ('linux','macos','windows')])
        self.assertEqual([len(rows['GE-APP-002',p]['sourceRuns']) for p in ('linux','macos','windows')],[6,4,4])
        proof=m.proof(ROOT);self.assertFalse(proof['caseAdmitted']);self.assertFalse(proof['canonicalAdmissionChanged'])
    def test_foreign_partial_or_wrong_source_rejected(self):
        d=json.loads((ROOT/a.NATIVE_LEDGER).read_bytes())
        for mut in (lambda r:r['sourceRuns'].pop(),lambda r:r['sourceRuns'].reverse(),lambda r:r.update(platform='windows'),lambda r:r.update(proofSha256='0'*64),lambda r:r.update(testedSourceSha='0'*40),lambda r:r.update(scope='signed-production-critical-delivery')):
            q=copy.deepcopy(d);mut(next(r for r in q['verifiedResults'] if r['id']=='GE-APP-002' and r['platform']=='linux'))
            with self.assertRaises(ValueError):a.records('native',q)
if __name__=='__main__':unittest.main()
