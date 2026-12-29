import importlib.util,pathlib,unittest
P=pathlib.Path(__file__).with_name("e2e-post375-retained-dmg.py")
S=importlib.util.spec_from_file_location("retained",P);m=importlib.util.module_from_spec(S);S.loader.exec_module(m)
class Tests(unittest.TestCase):
 def test_exact_predecessor_no_fresh(self):
  v={"caseAdmitted":False,"freshDmgFixtureRun":False,"nativeCredit":False,"releaseVerified":False,"authenticatedPredecessor":{"run":52452090962,"job":162260664922},"retained372":{"run":52460238932,"job":162287114152,"artifact":18118193741,"sha256":"9981b6ca08ad660c149e4a01722d5fda87300256df35b9695c8287c2c3044859","directOriginalRevalidated":True}}
  m.receipt_match(v,v)
  for w in (v|{"freshDmgFixtureRun":True},v|{"caseAdmitted":True},v|{"releaseVerified":True},v|{"nativeCredit":True},v|{"authenticatedPredecessor":{"run":52452090962,"job":1}},v|{"retained372":v["retained372"]|{"artifact":1}}):
   with self.assertRaises(ValueError):m.receipt_match(w,v)
 def test_equal_foreign_receipt_still_rejected(self):
  v={"caseAdmitted":False,"freshDmgFixtureRun":False,"nativeCredit":False,"releaseVerified":False,"authenticatedPredecessor":{"run":1,"job":1}}
  with self.assertRaises(ValueError):m.receipt_match(v,v)
if __name__=="__main__":unittest.main()
