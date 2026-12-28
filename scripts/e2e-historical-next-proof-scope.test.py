"""Exact one-time evidence-only scope guards; no product acceptance claim."""
import importlib.util,pathlib,tempfile,hashlib,unittest,subprocess
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("next_scope",ROOT/"scripts/e2e-historical-next-proof-scope.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Guard(unittest.TestCase):
 def test_exact_pinned_paths_and_parent_only(self):
  # The exact one-time evidence exemption remains pinned to the actually
  # merged #356 source. Later legitimate workflow revisions cannot qualify;
  # validate the original immutable source without repinning the exemption.
  merged="910d21fa1992e80c6c3b5dcaa28d9b84814e8175"
  def git(*args):
   return subprocess.check_output(["git","-C",str(ROOT),*args],timeout=30)
  self.assertEqual(git("rev-parse",merged+"^{tree}").decode().strip(),"1eb653f5874eaebd2cc3955fba2030dfd7acea2e")
  with tempfile.TemporaryDirectory() as td:
   old=pathlib.Path(td)
   for n in set(m.WORKFLOW_HASHES)|set(m.SOURCE_HASHES):
    destination=old/n;destination.parent.mkdir(parents=True,exist_ok=True)
    destination.write_bytes(git("show",merged+":"+n))
   self.assertTrue(m.hashes_match(old))
   (old/".github/workflows/e2e-regression.yml").write_bytes(b"changed")
   self.assertFalse(m.hashes_match(old))
  self.assertFalse(m.hashes_match(ROOT))
  self.assertFalse(m.should_skip(m.PATHS,m.BASE,m.TREE,False,True,True,True,"pull_request"))
  for event in ("pull_request","push"):
   self.assertTrue(m.should_skip(m.PATHS,m.BASE,m.TREE,True,True,True,True,event))
  for event in ("schedule","workflow_dispatch"):
   self.assertFalse(m.should_skip(m.PATHS,m.BASE,m.TREE,True,True,True,True,event))
  for n in m.PATHS:self.assertFalse(m.should_skip(m.PATHS-{n},m.BASE,m.TREE,True,True,True,True,"pull_request"))
  for n in ("src/App.tsx","src/test/unrelated.test.tsx","src-tauri/src/lib.rs","test/e2e/catalog/cases.json","scripts/e2e-native-linux.sh","Cargo.lock"):
   self.assertFalse(m.should_skip(m.PATHS|{n},m.BASE,m.TREE,True,True,True,True,"pull_request"))
  for args in (("0"*40,m.TREE,True,True,True,True),(m.BASE,"0"*40,True,True,True,True),(m.BASE,m.TREE,False,True,True,True),(m.BASE,m.TREE,True,False,True,True),(m.BASE,m.TREE,True,True,False,True),(m.BASE,m.TREE,True,True,True,False)):
   self.assertFalse(m.should_skip(m.PATHS,*args,"pull_request"))
 def test_only_narrow_test_source_exception_with_fixed_parent(self):
  scope=m.load("scope_guard",ROOT/"scripts/e2e-historical-proof-scope.py")
  self.assertEqual(scope.NEXT_REVIEWED_TEST,"src/test/repo-window-lifecycle.test.tsx")
  self.assertIn(scope.NEXT_REVIEWED_TEST,m.PATHS)
  # The single allowed exact literal exclusion cannot affect other source or
  # the generic comparator; scope hashes/roster must additionally pass.
  from types import SimpleNamespace
  with patch.object(scope,"product_equal",return_value=False),patch.object(scope.subprocess,"run",return_value=SimpleNamespace(returncode=0)) as git:
   self.assertFalse(scope.supplemental_product_equal(ROOT,"0"*40,"1"*40));git.assert_not_called()
   self.assertTrue(scope.supplemental_product_equal(ROOT,m.BASE,"1"*40))
   args=git.call_args.args[0];self.assertEqual([x for x in args if x.startswith(":(exclude")],[":(exclude,literal)"+scope.NEXT_REVIEWED_TEST])
   self.assertIn("src",args);self.assertIn("src-tauri",args)
  with patch.object(scope,"product_equal",return_value=False),patch.object(scope.subprocess,"run",return_value=SimpleNamespace(returncode=1)):
   self.assertFalse(scope.supplemental_product_equal(ROOT,m.BASE,"1"*40))
 def test_exact_source_pins_no_unknown_or_unfinalized_paths(self):
  with tempfile.TemporaryDirectory() as td:
   root=pathlib.Path(td);expected=m.PATHS-m.CYCLIC_GUARDS-m.WORKFLOWS;pins={}
   for n in expected:
    f=root/n;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(n.encode());pins[n]=hashlib.sha256(n.encode()).hexdigest()
   self.assertTrue(m.source_hashes_match(root,pins,m.PATHS))
   n=next(iter(expected))
   self.assertFalse(m.source_hashes_match(root,{k:v for k,v in pins.items() if k!=n},m.PATHS))
   self.assertFalse(m.source_hashes_match(root,{},m.PATHS))
   self.assertFalse(m.source_hashes_match(root,{**pins,"src/App.tsx":"0"*64},m.PATHS))
   (root/n).write_bytes(b"changed");self.assertFalse(m.source_hashes_match(root,pins,m.PATHS))
 def test_business_candidate_replay_independent_from_build_exemption(self):
  for n in m.IT_INPUTS:self.assertTrue(m.needs_business_audit({n}))
  self.assertFalse(m.needs_business_audit({"README.md","src/App.tsx"}))
  class Scope:
   @staticmethod
   def exact_context(root,env):return m.BASE,"1"*40,m.IT_FILES,True,True
  result={"policy":"historical-business-it-scheduled-153-v1","candidateCount":3,"canonicalAdmissionChanged":False,"rendererCredit":False,"nativeCredit":False,"signedCredit":False,"caseAdmitted":False,"wholeWorkflowConclusion":"failure"}
  with patch.object(m,"load",side_effect=lambda name,path:Scope if name=="scope" else object()):
   self.assertTrue(m.business_audit(ROOT,{},lambda *_:result)["auditPerformed"])
   for bad in ({**result,"caseAdmitted":True},{**result,"canonicalAdmissionChanged":True},{**result,"candidateCount":4},{**result,"wholeWorkflowConclusion":"success"}):
    with self.assertRaises(ValueError):m.business_audit(ROOT,{},lambda *_:bad)
  class Unchanged:
   @staticmethod
   def exact_context(root,env):return m.BASE,"1"*40,{"README.md"},True,True
  with patch.object(m,"load",return_value=Unchanged):
   self.assertFalse(m.business_audit(ROOT,{},lambda *_:self.fail("unchanged proof replayed"))["auditPerformed"])
if __name__=="__main__":unittest.main()
