import importlib.util,unittest
from pathlib import Path
s=importlib.util.spec_from_file_location('h',Path(__file__).with_name('e2e-signed-core-historical.py'))
m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
    def test_fixed_historical_scope(self):
        self.assertEqual(set(m.P),{'linux','windows','macos'})
        self.assertEqual(m.RUN,52100149088)
        self.assertNotEqual(m.HEAD,m.B)
        self.assertEqual(len(set(x[1] for x in m.P.values())),3)
        self.assertEqual(len(set(x[5] for x in m.P.values())),3)
    def test_wrong_archive_never_reaches_report(self):
        for p in m.P:
            with self.assertRaisesRegex(ValueError,'runtime archive digest'):
                m.verify_raw(p,b'forged passed JSON',{}, {})
    def test_prior_proof_must_exist_and_be_pinned(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            (root/'full-result.json').write_text('{}')
            (root/'provenance.json').write_text('{}')
            with self.assertRaisesRegex(ValueError,'prior proof replaced'):
                m.prior_proof(root)
if __name__=='__main__':unittest.main()
