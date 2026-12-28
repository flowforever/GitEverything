import importlib.util,io,tarfile,pathlib,unittest,tempfile,subprocess
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('m',ROOT/'scripts/e2e-historical-frozen-batch-proof-scope.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
MERGED='3895a259b68868ea022f16444bbf29db9c7981f0'
def restore_exact(root):
    assert subprocess.check_output(['git','-C',str(ROOT),'rev-parse',MERGED+'^{tree}']).decode().strip()=='b2308e16cb682ff29ade073822a0bea6b691eb63'
    assert subprocess.check_output(['git','-C',str(ROOT),'show','-s','--format=%P',MERGED]).decode().strip()==m.BASE
    for n in m.WORKFLOW_HASHES|m.SOURCE_HASHES:
        f=root/n;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(subprocess.check_output(['git','-C',str(ROOT),'show',MERGED+':'+n]))
def historical_checkout(root):
    # The positive replay is a fixture of the exact previous merged source,
    # not the current checkout (which may legitimately change proof inputs).
    raw=subprocess.check_output(['git','-C',str(ROOT),'archive','--format=tar',MERGED,'scripts','test/e2e','docs/quality','.github/workflows'],timeout=45)
    with tarfile.open(fileobj=io.BytesIO(raw),mode='r:') as archive:archive.extractall(root,filter='data')
    # Separate temporary Git metadata; the immutable current object library
    # supplies read-only historical objects, never changes the real checkout.
    subprocess.run(['git','-C',str(root),'init','--quiet'],check=True,timeout=15)
    common=subprocess.check_output(['git','-C',str(ROOT),'rev-parse','--path-format=absolute','--git-common-dir'],timeout=15).decode().strip()
    (root/'.git/objects/info/alternates').write_text(str(pathlib.Path(common)/'objects')+'\n')
class Guard(unittest.TestCase):
    def test_exact_scope_and_mixed_no_exemption(self):
        with tempfile.TemporaryDirectory() as td:
            prior=pathlib.Path(td);restore_exact(prior);self.assertTrue(m.hashes_match(prior))
        self.assertFalse(m.hashes_match(ROOT))
        for event in ('push','pull_request'):self.assertTrue(m.should_skip(m.PATHS,m.BASE,m.TREE,True,True,True,True,event))
        for path in m.PATHS:self.assertFalse(m.should_skip(m.PATHS-{path},m.BASE,m.TREE,True,True,True,True,'pull_request'))
        for path in ('src/App.tsx','src/test/repo-window-lifecycle.test.tsx','src-tauri/src/lib.rs','scripts/e2e-native-linux.sh','Cargo.lock','test/e2e/catalog/cases.json'):
            self.assertFalse(m.should_skip(m.PATHS|{path},m.BASE,m.TREE,True,True,True,True,'pull_request'))
        for args in (('0'*40,m.TREE,True,True,True,True,'pull_request'),(m.BASE,'0'*40,True,True,True,True,'pull_request'),(m.BASE,m.TREE,False,True,True,True,'pull_request'),(m.BASE,m.TREE,True,False,True,True,'pull_request'),(m.BASE,m.TREE,True,True,False,True,'pull_request'),(m.BASE,m.TREE,True,True,True,False,'pull_request'),(m.BASE,m.TREE,True,True,True,True,'workflow_dispatch')):
            self.assertFalse(m.should_skip(m.PATHS,*args))
    def test_exact_bytes_and_invalid_receipt_fail_closed(self):
        for p in m.BATCH_INPUTS:self.assertTrue(m.needed({p})[0])
        for p in m.MAC_INPUTS:self.assertTrue(m.needed({p})[1])
        self.assertEqual(m.needed({'README.md','src/App.tsx'}),(False,False))
        with tempfile.TemporaryDirectory() as td:
            r=pathlib.Path(td)
            restore_exact(r)
            self.assertTrue(m.hashes_match(r));n=next(iter(m.SOURCE_HASHES));(r/n).write_text('changed');self.assertFalse(m.hashes_match(r))
        with tempfile.TemporaryDirectory() as td, patch.object(m,'exact_new',return_value=(m.BASE,m.PATHS,True,True,True)):
            prior=pathlib.Path(td);historical_checkout(prior)
            exact=lambda mod,root:mod.expected()
            primitive=prior/'scripts/e2e-historical-proof-primitives.py';old=primitive.read_bytes()
            self.assertEqual(old,subprocess.check_output(['git','-C',str(ROOT),'show',m.BASE+':scripts/e2e-historical-proof-primitives.py'],timeout=30))
            current=(ROOT/'scripts/e2e-historical-proof-primitives.py').read_bytes()
            # Actual current changed input (or explicit fixture alteration)
            # cannot be accepted under the old exact historical guard.
            primitive.write_bytes(current if current!=old else old+b'\n# fixture mutation\n')
            with self.assertRaisesRegex(ValueError,'previous candidate verifier/receipt bytes changed'):m.audit_candidates(prior,{},exact)
            primitive.write_bytes(old)
            self.assertTrue(m.audit_candidates(prior,{},exact)['frozenLayers']['auditPerformed'])
            for f,v in [('caseAdmitted',True),('candidateCount',90),('nativeCredit',True),('canonicalAdmissionChanged',True),('wholeWorkflowConclusion','success')]:
                with self.assertRaises(ValueError):m.audit_candidates(prior,{},lambda mod,root:{**exact(mod,root),f:v})
if __name__=='__main__':unittest.main()
