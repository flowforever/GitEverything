"""Synthetic negative guards; actual raw replay is separate."""
import importlib.util,pathlib,unittest,json,tempfile,copy
spec=importlib.util.spec_from_file_location('d',pathlib.Path(__file__).with_name('e2e-historical-desktop-audit.py'));d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
ROOT=pathlib.Path(__file__).resolve().parent.parent
class Guard(unittest.TestCase):
    def setUp(self):
        self.manifest=d.proof(ROOT)
        self.expected=self.manifest['rawScenarios']['windows/desktop-stash-complete']['markers']['native-case-evidence.json']
        self.rows=[{'id':i,'name':n,'result':'passed','details':{k:True for k in f}} for i,n,f in self.expected]
    def test_known_five_no_scope_widening(self):
        self.assertEqual(len(d.CELLS),5)
        self.assertNotIn(('GE-GIT-001','windows'),d.CELLS)
        self.assertNotIn(('GE-REP-001','macos'),d.CELLS)
        self.assertNotIn(('GE-GIT-002','windows'),d.CELLS)
        self.assertFalse(self.manifest['audit']['caseAdmitted'])
    def test_exact_marker_flags(self):
        d.markers(self.rows,self.expected)
        for change in ('missing','duplicate','name','failed','false','foreign'):
            a=copy.deepcopy(self.rows)
            if change=='missing':a.pop()
            elif change=='duplicate':a[-1]=a[0]
            elif change=='name':a[5]['name']='partial success'
            elif change=='failed':a[5]['result']='failed'
            elif change=='false':a[-1]['details']['indexStagesUnchanged']=False
            else:a[-1]['id']='GE-GIT-001'
            with self.subTest(change=change),self.assertRaises(ValueError):d.markers(a,self.expected)
    def test_changed_candidate_manifest_bytes(self):
        with tempfile.TemporaryDirectory() as t:
            p=pathlib.Path(t)/d.FILE;p.parent.mkdir(parents=True)
            p.write_bytes((ROOT/d.FILE).read_bytes()+b' ')
            with self.assertRaises(ValueError):d.proof(pathlib.Path(t))
    def test_raw_wrong_digest(self):
        s='windows/desktop-stash-complete';p=self.manifest['rawScenarios'][s]
        with self.assertRaises(ValueError):d.raw(s,p,b'not authentic',{}, {})
    def test_live_audit_fails_closed_wrong_run(self):
        with self.assertRaises((ValueError,KeyError)):d.audit(ROOT,ROOT,lambda _:b'{}')
if __name__=='__main__':unittest.main()
