import copy, importlib.util, pathlib, unittest, zipfile, os
HERE=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('app',HERE/'e2e-historical-native-app-macos-audit.py'); app=importlib.util.module_from_spec(spec);spec.loader.exec_module(app)
class PolicyTest(unittest.TestCase):
    def test_closed_scope(self):
        p=app.proof(HERE.parent)
        self.assertFalse(p['caseAdmitted']);self.assertFalse(p['canonicalAdmissionChanged'])
        self.assertEqual(app.expected(HERE.parent,'GE-APP-001','macos')['sourceRuns'],[p['rawScenarios'][app.SCENARIO]])
        for pair in [('GE-APP-001','windows'),('GE-APP-002','macos'),('GE-NAT-006','macos')]:
            with self.assertRaises(ValueError):app.expected(HERE.parent,*pair)
    def test_foreign_archives(self):
        p=app.proof(HERE.parent)['rawProducers']['macos']
        with self.assertRaises(ValueError):app.producer_raw(b'fake',p)
        with self.assertRaises(ValueError):app.consumer_raw(b'fake',p,{})
    @unittest.skipUnless(os.getenv('GE_APP001_RAW_DIRECTORY'),'optional exact archived raw replay')
    def test_actual_and_negative_receipts(self):
        path=pathlib.Path(os.environ['GE_APP001_RAW_DIRECTORY']);p=app.proof(HERE.parent)['rawProducers']['macos']
        m=app.producer_raw((path/'17978399962.zip').read_bytes(),p)
        raw=(path/'18018761588.zip').read_bytes()
        self.assertTrue(app.consumer_raw(raw,p,m)['rawVerified'])
        with self.assertRaises(ValueError):app.consumer_raw(raw+b'x',p,m)
        with zipfile.ZipFile(path/'18018761588.zip') as z:
            data={n:app.h.parse(z.read(n)) for n in z.namelist() if n.endswith('.json')}
        for filename,field,bad in [
          ('restored.json','profile','foreign'),('restored.json','registration',False),('first.json','git',{}),
          ('duplicate.json','onlyPrimary',False),('runtime-restored.json','webview','foreign'),
          ('close-first.json','ready',{}),('native-window-first.json','window',79),
          ('native-quit-first.json','globalInputPosted',True),('native-quit-restored.json','signalSent',True),
          ('native-ready-first.json','foregroundVerified',False),('native-retired-restored.json','pidAbsent',False),
          ('exit-restored.json','forced',True),('restart-cleanup.json','removed',False),
          ('frozen-desktop-provenance.json','signedReleaseClaim',True),('frozen-desktop-reuse-pin.json','artifactId',1)]:
            with self.subTest(filename=filename,field=field):
                altered=copy.deepcopy(data);altered[filename][field]=bad
                with self.assertRaises(ValueError):app.semantics(altered.__getitem__,p)
        app.semantics(data.__getitem__,p)
if __name__=='__main__':unittest.main()
