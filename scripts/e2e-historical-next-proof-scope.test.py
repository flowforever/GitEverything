"""Exact one-time evidence-only scope guards; no product acceptance claim."""
import importlib.util,pathlib,tempfile,hashlib,unittest
from unittest.mock import patch
ROOT=pathlib.Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("next_scope",ROOT/"scripts/e2e-historical-next-proof-scope.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Guard(unittest.TestCase):
 def test_exact_pinned_paths_and_parent_only(self):
  self.assertTrue(m.hashes_match(ROOT))
  for event in ("pull_request","push"):
   self.assertTrue(m.should_skip(m.PATHS,m.BASE,m.TREE,True,True,True,True,event))
  for event in ("schedule","workflow_dispatch"):
   self.assertFalse(m.should_skip(m.PATHS,m.BASE,m.TREE,True,True,True,True,event))
  for n in m.PATHS:self.assertFalse(m.should_skip(m.PATHS-{n},m.BASE,m.TREE,True,True,True,True,"pull_request"))
  for n in ("src/App.tsx","src-tauri/src/lib.rs","test/e2e/catalog/cases.json","scripts/e2e-native-linux.sh","Cargo.lock"):
   self.assertFalse(m.should_skip(m.PATHS|{n},m.BASE,m.TREE,True,True,True,True,"pull_request"))
  for args in (("0"*40,m.TREE,True,True,True,True),(m.BASE,"0"*40,True,True,True,True),(m.BASE,m.TREE,False,True,True,True),(m.BASE,m.TREE,True,False,True,True),(m.BASE,m.TREE,True,True,False,True),(m.BASE,m.TREE,True,True,True,False)):
   self.assertFalse(m.should_skip(m.PATHS,*args,"pull_request"))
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
