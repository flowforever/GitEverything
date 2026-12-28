import importlib.util,io,tarfile,pathlib,unittest,tempfile,hashlib,subprocess
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parent.parent
s=importlib.util.spec_from_file_location('m',ROOT/'scripts/e2e-historical-git-diff-proof-scope.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
MERGED='768dd76349ed400cb1b118c763726d58927fe814'
MERGED_TREE='2ada9f32fac2a9ab65c331d0fc76e26e1c72db95'
def git(*args):return subprocess.check_output(['git','-C',str(ROOT),*args],timeout=30)
def original(r):
    if git('rev-parse',MERGED+'^{tree}').decode().strip()!=MERGED_TREE:raise ValueError('wrong reviewed merged tree')
    if git('show','-s','--format=%P',MERGED).decode().strip()!=m.BASE:raise ValueError('wrong reviewed merged parent')
    for n in m.WORKFLOW_HASHES|m.SOURCE_HASHES:
        f=r/n;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(git('show',MERGED+':'+n))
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
        with tempfile.TemporaryDirectory() as t:
            r=pathlib.Path(t);original(r)
            self.assertTrue(m.hashes_match(r))
            (r/'.github/workflows/e2e-regression.yml').write_bytes(b'changed')
            self.assertFalse(m.hashes_match(r))
        self.assertFalse(m.hashes_match(ROOT))
        for event in ('push','pull_request'):self.assertTrue(m.should_skip(m.PATHS,m.BASE,m.TREE,True,True,True,True,event))
        for path in m.PATHS:self.assertFalse(m.should_skip(m.PATHS-{path},m.BASE,m.TREE,True,True,True,True,'pull_request'))
        for path in ('src/App.tsx','src/test/repo-window-lifecycle.test.tsx','src-tauri/src/lib.rs','scripts/e2e-native-linux.sh','Cargo.lock','test/e2e/catalog/cases.json'):
            self.assertFalse(m.should_skip(m.PATHS|{path},m.BASE,m.TREE,True,True,True,True,'pull_request'))
        for args in (('0'*40,m.TREE,True,True,True,True,'pull_request'),(m.BASE,'0'*40,True,True,True,True,'pull_request'),(m.BASE,m.TREE,False,True,True,True,'pull_request'),(m.BASE,m.TREE,True,False,True,True,'pull_request'),(m.BASE,m.TREE,True,True,False,True,'pull_request'),(m.BASE,m.TREE,True,True,True,False,'pull_request'),(m.BASE,m.TREE,True,True,True,True,'workflow_dispatch')):
            self.assertFalse(m.should_skip(m.PATHS,*args))
    def test_missing_changed_or_invalid_receipt_fails_closed(self):
        for p in m.DIFF_INPUTS:self.assertTrue(m.needed({p})[0])
        for p in m.V3_INPUTS:self.assertTrue(m.needed({p})[1])
        self.assertEqual(m.needed({'README.md','src/App.tsx'}),(False,False))
        with tempfile.TemporaryDirectory() as t:
            r=pathlib.Path(t)
            original(r)
            self.assertTrue(m.hashes_match(r));n=next(iter(m.SOURCE_HASHES));(r/n).write_text('changed');self.assertFalse(m.hashes_match(r))
        with tempfile.TemporaryDirectory() as td, patch.object(m,'exact_new',return_value=(m.BASE,m.PATHS,True,True,True)):
            prior=pathlib.Path(td);historical_checkout(prior)
            exact=lambda mod,root:mod.h.parse(mod.CANDIDATES.read_bytes())
            primitive=prior/'scripts/e2e-historical-proof-primitives.py';old=primitive.read_bytes()
            self.assertEqual(old,subprocess.check_output(['git','-C',str(ROOT),'show',m.BASE+':scripts/e2e-historical-proof-primitives.py'],timeout=30))
            current=(ROOT/'scripts/e2e-historical-proof-primitives.py').read_bytes()
            # Actual current changed input (or explicit fixture alteration)
            # cannot be accepted under the old exact historical guard.
            primitive.write_bytes(current if current!=old else old+b'\n# fixture mutation\n')
            with self.assertRaisesRegex(ValueError,'prior scheduled IT proof inputs changed'):m.audit_candidates(prior,{},exact)
            primitive.write_bytes(old)
            self.assertTrue(m.audit_candidates(prior,{},exact)['diff']['auditPerformed'])
            for f,v in [('caseAdmitted',True),('candidateCount',26),('nativeCredit',True),('canonicalAdmissionChanged',True),('wholeWorkflowConclusion','success')]:
                with self.assertRaises(ValueError):m.audit_candidates(prior,{},lambda mod,root:{**exact(mod,root),f:v})
if __name__=='__main__':unittest.main()
