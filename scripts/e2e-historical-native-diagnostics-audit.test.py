import copy,importlib.util,os,pathlib,unittest
HERE=pathlib.Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('d',HERE/'e2e-historical-native-diagnostics-audit.py');d=importlib.util.module_from_spec(s);s.loader.exec_module(d)
class Tests(unittest.TestCase):
    def test_only_exact_linux_cell_and_two_required_sources(self):
        p=d.proof(HERE.parent)
        result=d.expected(HERE.parent,'GE-NAT-007','linux')
        self.assertEqual(result['sourceRuns'],list(p['rawScenarios'].values()))
        self.assertFalse(p['caseAdmitted']);self.assertFalse(p['canonicalAdmissionChanged'])
        for case,platform in [('GE-NAT-007','windows'),('GE-NAT-007','macos'),('GE-SEC-002','linux'),('GE-NAT-006','linux')]:
            with self.assertRaises(ValueError):d.expected(HERE.parent,case,platform)
    def test_missing_or_foreign_rows_rejected(self):
        for name,rows in d.ROWS.items():
            d.check_rows(name,rows)
            for i in range(len(rows)):
                altered=copy.deepcopy(rows);altered[i]['result']='failed'
                with self.subTest(name=name,index=i):
                    with self.assertRaises(ValueError):d.check_rows(name,altered)
            for altered in (rows[:-1],rows+[rows[-1]],rows[::-1]):
                with self.assertRaises(ValueError):d.check_rows(name,altered)
        for name,i,k,bad in [
          ('linux/diagnostics',4,'noRawCanaryInVisibleReport',False),
          ('linux/diagnostics',5,'rangeAndRetry',False),
          ('linux/diagnostics-export',4,'exactRetentionRows',False),
          ('linux/diagnostics-export',5,'actualOsSaveDialog',False),
          ('linux/diagnostics-export',5,'canceledNoFile',False),
          ('linux/diagnostics-export',5,'exactBytes',False),
          ('linux/diagnostics-export',5,'sha256','foreign'),
          ('linux/diagnostics-export',6,'noAutomaticCopy',False)]:
            x=copy.deepcopy(d.ROWS[name]);x[i]['details'][k]=bad
            with self.subTest(k=k):
                with self.assertRaises(ValueError):d.check_rows(name,x)
    def test_foreign_archive_rejected(self):
        with self.assertRaises(ValueError):d.producer_raw(b'fake')
        for name in d.PINS:
            with self.assertRaises(ValueError):d.raw(name,b'fake',{})
    @unittest.skipUnless(os.getenv('GE_DIAGNOSTIC_RAW_DIRECTORY'),'optional exact archived replay')
    def test_actual_archived_replay(self):
        root=pathlib.Path(os.environ['GE_DIAGNOSTIC_RAW_DIRECTORY'])
        p=d.producer_raw((root/'17968088513.zip').read_bytes())
        checked={}
        for name,(_,_,_,aid,_,_,head,tree,*_) in d.PINS.items():
            d.source(HERE.parent,head,tree)
            checked[name]=d.raw(name,(root/f'{aid}.zip').read_bytes(),p)
        self.assertEqual(checked,d.proof(HERE.parent)['verifiedRaw'])
        with self.assertRaises(ValueError):d.raw('linux/diagnostics-export',(root/'17978365468.zip').read_bytes(),p)
if __name__=='__main__':unittest.main()
