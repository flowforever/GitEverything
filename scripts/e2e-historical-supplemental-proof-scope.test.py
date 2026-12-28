import importlib.util,pathlib,unittest,tempfile,hashlib,subprocess
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location('scope',ROOT/'scripts/e2e-historical-supplemental-proof-scope.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Scope(unittest.TestCase):
 def test_exact_reviewed_parent_paths_and_workflows(self):
  # Recheck the immutable #354 merged candidate bytes, not later shared
  # verifier/workflow revisions. The original pin and scope remain unchanged.
  merged='204600a4a746b5ecba14f99c3cd3947d9ed7399b'
  self.assertEqual(subprocess.check_output(['git','-C',str(ROOT),'rev-parse',merged+'^{tree}']).decode().strip(),'cec1baef0885d8cc218829c8c95c86d8c85e76ab')
  with tempfile.TemporaryDirectory() as td:
   old=pathlib.Path(td)
   for n in set(m.WORKFLOW_HASHES)|set(m.SOURCE_HASHES):
    destination=old/n;destination.parent.mkdir(parents=True,exist_ok=True)
    destination.write_bytes(subprocess.check_output(['git','-C',str(ROOT),'show',merged+':'+n]))
   self.assertTrue(m.workflow_hashes_match(old));self.assertTrue(m.hashes_match(old))
   (old/".github/workflows/e2e-regression.yml").write_bytes(b"changed")
   self.assertFalse(m.hashes_match(old))
  self.assertFalse(m.hashes_match(ROOT))
  self.assertFalse(m.should_skip(m.PATHS,m.BASE,m.TREE,False,True,True,True,"pull_request"))
  for event in ('pull_request','push'):
   self.assertTrue(m.should_skip(m.PATHS,m.BASE,m.TREE,True,True,True,True,event))
  for field in ('scripts/e2e-native-macos-context-target.swift','src-tauri/src/lib.rs','src/App.tsx','scripts/e2e-native-desktop-git.mjs','package.json','Cargo.lock'):
   self.assertFalse(m.should_skip(m.PATHS|{field},m.BASE,m.TREE,True,True,True,True,'pull_request'))
  for field in m.PATHS:self.assertFalse(m.should_skip(m.PATHS-{field},m.BASE,m.TREE,True,True,True,True,'pull_request'))
  for args in [('0'*40,m.TREE,True,True,True,True,'pull_request'),(m.BASE,'0'*40,True,True,True,True,'pull_request'),(m.BASE,m.TREE,False,True,True,True,'pull_request'),(m.BASE,m.TREE,True,False,True,True,'pull_request'),(m.BASE,m.TREE,True,True,False,True,'pull_request'),(m.BASE,m.TREE,True,True,True,False,'pull_request'),(m.BASE,m.TREE,True,True,True,True,'workflow_dispatch'),(m.BASE,m.TREE,True,True,True,True,'schedule')]:
   self.assertFalse(m.should_skip(m.PATHS,*args))
 def test_exact_non_guard_source_bytes(self):
  with tempfile.TemporaryDirectory() as td:
   root=pathlib.Path(td);paths=m.PATHS;expected=paths-m.CYCLIC_GUARDS-set(m.WORKFLOW_HASHES)
   pins={}
   for n in expected:
    target=root/n;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(n.encode());pins[n]=hashlib.sha256(n.encode()).hexdigest()
   self.assertTrue(m.source_hashes_match(root,pins,paths))
   n=next(iter(expected));self.assertFalse(m.source_hashes_match(root,{k:v for k,v in pins.items() if k!=n},paths))
   self.assertFalse(m.source_hashes_match(root,{**pins,'src/App.tsx':'0'*64},paths))
   (root/n).write_bytes(b'changed');self.assertFalse(m.source_hashes_match(root,pins,paths))
if __name__=='__main__':unittest.main()
