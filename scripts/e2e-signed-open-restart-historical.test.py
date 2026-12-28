import copy,importlib.util,io,json,os,unittest,zipfile
from pathlib import Path
HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('m',HERE/'e2e-signed-open-restart-historical.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class ClosedScope(unittest.TestCase):
    def test_exact_signed_cell_only(self):
        p=m.proof(HERE.parent);self.assertFalse(p['caseAdmitted']);self.assertEqual(p['signedCoreDenominator'],27)
        self.assertEqual(m.expected(HERE.parent,m.CORE,'linux')['testedSourceSha'],m.HEAD)
        for c,platform in ((m.CORE,'windows'),(m.CORE,'macos'),('GE-APP-001','linux'),('core-worktree-repo','linux')):
            with self.assertRaises(ValueError):m.expected(HERE.parent,c,platform)
        with self.assertRaises(ValueError):m.verify_raw(b'fake',{})
@unittest.skipUnless(os.getenv('GE_SIGNED_RESTART_RAW'),'exact authenticated raw archive required')
class ActualProof(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw=Path(os.environ['GE_SIGNED_RESTART_RAW']).read_bytes();cls.prior=m.s.prior_proof(m.PRIOR)
    def changed(self,name,mutate):
        with zipfile.ZipFile(io.BytesIO(self.raw)) as z:
            doc=json.loads(z.read(name));mutate(doc);out=io.BytesIO()
            with zipfile.ZipFile(out,'w',zipfile.ZIP_DEFLATED) as q:
                for n in z.namelist():q.writestr(n,json.dumps(doc) if n==name else z.read(n))
        return zipfile.ZipFile(io.BytesIO(out.getvalue()))
    def test_actual_exact_archive(self):
        m.verify_source(m.ROOT)
        p=m.verify_raw(self.raw,self.prior)
        self.assertEqual(p,m.proof(m.ROOT));self.assertEqual(p['eligible'][0]['actualNativeQuits'],2);self.assertEqual(p['eligible'][0]['renderedAXObservations'],29)
        with self.assertRaises(ValueError):m.verify_raw(self.raw+b'x',self.prior)
    def test_foreign_signature_or_cached_runtime_refused(self):
        for name,mutate in [
            ('producer-artifact-provenance.json',lambda x:x.update(caseResultsReused=True)),
            ('producer-artifact-provenance.json',lambda x:x['producer'].update(artifactId=1)),
            ('updater-signature-verification.json',lambda x:x.update(sourceSha='foreign')),
            ('executed-package.json',lambda x:x['asset'].update(digest='sha256:fake'))]:
            with self.subTest(name=name),self.changed(name,mutate) as z:
                with self.assertRaises(ValueError):m.verify_cryptography(z,self.prior)
    def test_actual_control_scope_negative(self):
        with zipfile.ZipFile(io.BytesIO(self.raw)) as z:
            for phase,i,key,value in [('first',0,'ocrFallback',True),('first',6,'nativeClick',[0,0]),('first',10,'text','otherRepo'),('first',13,'text','/foreign'),('first',14,'name','Cancel'),('first',15,'pid',99),('restored',11,'id','wrong-path'),('restored',12,'SELECTED',False)]:
                rows=json.loads(z.read(phase+'/external-checks.jsonl'))['details']['AXObservations'];a=rows[i]
                if key in ('ocrFallback','nativeClick'):a[key]=value
                elif key=='id':a['node']['attrs'][key]=value
                elif key=='SELECTED':a['node']['states'][key]=value
                else:a['node'][key]=value
                with self.subTest(phase=phase,i=i,key=key):
                    with self.assertRaises(ValueError):m.verify_controls(z,phase,rows)
    def test_wrong_runtime_close_or_chain_refused(self):
        for name,mutate in [
          ('first-complete.json',lambda x:x['files'].pop('first-exit.json')),
          ('duplicate.json',lambda x:x.update(onlyPrimary=False)),
          ('restored/runtime.json',lambda x:x.update(driverProcessPid=43)),
          ('restored-exit.json',lambda x:x.update(forcedTermination=True)),
          ('restored-checkout.json',lambda x:x['git'].update(head='wrong')),
          ('restored/close-request.json',lambda x:x.update(foregroundOwned=False)),
          ('signed-core-open-restart.json',lambda x:x.update(automaticTabRestoreClaim=True))]:
            with self.subTest(name=name),self.changed(name,mutate) as z:
                with self.assertRaises(ValueError):m.verify_semantics(z)
if __name__=='__main__':unittest.main()
