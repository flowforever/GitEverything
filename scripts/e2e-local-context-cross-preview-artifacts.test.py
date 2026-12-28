"""Cross-build provenance tests: synthetic archive metadata, never native proof."""
import copy,importlib.util,json,unittest
from pathlib import Path
def load(name):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
m=load('e2e-local-context-cross-preview-artifacts')
n=load('e2e-local-context-preview-artifacts.test')
class CrossGuard(unittest.TestCase):
    def fixture(self):
        p,r,files,q=n.fixture()
        q['productScope'].update(kind=m.MODE,crossFallback=m.FALLBACK,buildHostArchitecture='x86_64',targetArchitecture='arm64',runtimeArchitectureVerified=False)
        q['packageEvidence'].pop('nativeRunnerArchitecture')
        q['packageEvidence'].update(buildHostArchitecture='x86_64',targetArchitecture='arm64',runtimeArchitectureVerified=False,architectureScope='single-cross-compiled',crossToolchain={'hostArchitecture':'x86_64','targetArchitecture':'arm64','target':'aarch64-apple-darwin','rustVersion':'1.98.0','macosSdkVersion':'26.1','rustProbeMachO':'arm64','finderObjectiveCObjectMachO':'arm64','targetExecuted':False})
        receipt=json.loads(files['refactor-preview-v3-validation.json']);receipt['crossFallback']=m.FALLBACK
        files['refactor-preview-v3-validation.json']=json.dumps(receipt).encode()
        r['validationReceiptSha256']=q['validationReceiptSha256']=m.shared.digest(files['refactor-preview-v3-validation.json'])
        return p,r,files,q
    def verify(self,p,r,files,q):
        raw=json.dumps(q).encode()
        return m.preview_members(dict(files,**{'gitdesktop-preview-build.json':raw}),p,dict(r,manifestSha256=m.shared.digest(raw)),lambda v:self.assertEqual(v,q['productScope']['validation']),lambda v:self.assertEqual(v,m.FALLBACK))
    def test_exact_cross_only_and_native_rejects(self):
        p,r,files,q=self.fixture();self.assertEqual(self.verify(p,r,files,q)[1],files[r['installerName']])
        raw=json.dumps(q).encode()
        with self.assertRaises((ValueError,KeyError)):n.m.preview_members(dict(files,**{'gitdesktop-preview-build.json':raw}),p,dict(r,manifestSha256=m.shared.digest(raw)),lambda _:None)
    def test_scope_mutations(self):
        p,r,files,q=self.fixture()
        for k,v in [('kind',n.m.MODE),('buildHostArchitecture','arm64'),('targetArchitecture','x86_64'),('runtimeArchitectureVerified',True),('workerExecutableAbsent',False),('notarized',True),('sourceSha','f'*40)]:
            z=copy.deepcopy(q);z['productScope'][k]=v
            with self.assertRaises(ValueError):self.verify(p,r,files,z)
    def test_package_mutations(self):
        p,r,files,q=self.fixture()
        for k,v in [('nativeRunnerArchitecture','arm64'),('architectureScope','single-native'),('targetArchitecture','x86_64'),('runtimeArchitectureVerified',True),('architectures',['arm64','x86_64'])]:
            z=copy.deepcopy(q);z['packageEvidence'][k]=v
            with self.assertRaises(ValueError):self.verify(p,r,files,z)
        for k,v in [('targetExecuted',True),('rustVersion','1.97.0'),('finderObjectiveCObjectMachO','x86_64'),('macosSdkVersion','unknown')]:
            z=copy.deepcopy(q);z['packageEvidence']['crossToolchain'][k]=v
            with self.assertRaises(ValueError):self.verify(p,r,files,z)
    def test_wrong_fallback_and_pending_pins(self):
        with self.assertRaises(ValueError):m.validate_fallback(dict(m.FALLBACK,zeroSteps=False),lambda _:self.fail('must not fetch'))
        actual=m.pins(json.loads((m.ROOT/'test/e2e/packaged/local-context-cross-preview-pins.json').read_text()))
        with self.assertRaises(ValueError):m.pins(dict(actual,status='awaiting-actual-cross-arm64-preview-producer',platforms={}))
        p,r,_,_=self.fixture();p.update(m.PRODUCER)
        self.assertEqual(m.pins({'schemaVersion':1,'status':'pinned-exact-cross-arm64-local-context-preview-v3','preview':p,'platforms':{m.PLATFORM:r}})['preview'],p)
        with self.assertRaises(ValueError):m.pins({'schemaVersion':1,'status':'pinned-exact-cross-arm64-local-context-preview-v3','preview':p,'platforms':{n.m.PLATFORM:r}})
if __name__=='__main__':unittest.main()
