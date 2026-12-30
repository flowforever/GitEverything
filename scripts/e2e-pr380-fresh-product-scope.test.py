import importlib.util,pathlib,os,unittest
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-pr380-fresh-product-scope.py")
spec=importlib.util.spec_from_file_location("fresh",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Checks(unittest.TestCase):
 def fixture(self):
  r={"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER}};h="a"*40;s="b"*40
  e={"number":380,"repository":r,"pull_request":{"number":380,"head":{"repo":r,"ref":m.BRANCH,"sha":h},"base":{"repo":r,"ref":"master","sha":m.BASE}}}
  v=dict(GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",GITHUB_EVENT_NAME="pull_request",GITHUB_REPOSITORY=m.REPO,GITHUB_REPOSITORY_ID=str(m.REPO_ID),GITHUB_REPOSITORY_OWNER_ID=str(m.OWNER),GITHUB_HEAD_REF=m.BRANCH,GITHUB_BASE_REF="master",GITHUB_REF="refs/pull/380/merge",GITHUB_RUN_ATTEMPT="1",GITHUB_JOB="successor_retention",GITHUB_SHA=s)
  return e,v,h,s
 def test_exact_fresh_scope_and_wrong_host_event_parent(self):
  e,v,h,s=self.fixture();self.assertEqual(m.source_event(e,v),(h,s))
  for k,bad in [("GITHUB_REF","refs/pull/77/merge"),("GITHUB_RUN_ATTEMPT","2"),("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_JOB","native-linux"),("GITHUB_EVENT_NAME","workflow_dispatch"),("GH_TOKEN","private")]:
   with self.assertRaises(ValueError):m.source_event(e,{**v,k:bad})
  with self.assertRaises(ValueError):m.source_event({**e,"number":77},v)
  with self.assertRaises(ValueError):m.source_event(e,{**v,"GITHUB_JOB":"native-linux"},True)
  self.assertEqual(m.source_event(e,{**v,"GITHUB_JOB":"native-linux","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","GE_FRESH_PRODUCT":"true"},True),(h,s))
  self.assertEqual(m.source_event(e,{**v,"GITHUB_JOB":"pr380_frontend_retention"}),(h,s))
 def test_exact_scope_no_foreign_or_omitted_path(self):
  old={p:("100644","b"*40) for p in m.DIRECT}
  after={p:("100644","c"*40) for p in m.DIRECT}
  after.update({p:("100644",h) for p,h in m.PRODUCT.items()});old.update({p:after[p] for p in m.PRODUCT if p not in m.PRODUCT_DIRECT})
  with patch.object(m,"tree_hash",return_value=m.PRODUCT_FIX_TREE):
   self.assertEqual(m.exact_roster(old,after,after,{}),m.DIRECT)
   for bad in ({**after,"src/App.tsx":("100644","a"*40)},{p:v for p,v in after.items() if p!=m.SCRIPT},{**after,next(iter(m.PRODUCT_DIRECT)):("100644","a"*40)}):
    with self.assertRaises(ValueError):m.exact_roster(old,bad,bad,{})
   with self.assertRaises(ValueError):m.exact_roster(old,after,old,{})
 def test_exact_reciprocal_and_tree(self):
  x=b"a"*64;self.assertEqual(m.normal(b"x"+x,[(x,b"M")]),m.sha(b"xM"))
  for raw in (b"x",x+x):
   with self.assertRaises(ValueError):m.normal(raw,[(x,b"M")])
  self.assertEqual(m.tree_hash({}),"4b825dc642cb6eb9a060e54bf8d69288fbee4904")
 def test_prior_raw_parent_not_fallback(self):
  expected={m.PRIOR:(m.PRIOR,m.PRIOR_TREE,[m.PRIOR_PARENT]),m.PRIOR_SOURCE:(m.PRIOR_SOURCE,m.PRIOR_TREE,[m.BASE,m.PRIOR])}
  with patch.object(m,"git"),patch.object(m,"commit",side_effect=lambda r:expected[r]):m.ensure_prior()
  for bad in ((m.PRIOR_SOURCE,m.PRIOR_TREE,[m.PRIOR,m.BASE]),(m.PRIOR_SOURCE,"a"*40,[m.BASE,m.PRIOR])):
   with patch.object(m,"git"),patch.object(m,"commit",side_effect=lambda r:bad if r==m.PRIOR_SOURCE else expected[r]):
    with self.assertRaises(ValueError):m.ensure_prior()
 def test_workflows_require_positive_fresh_and_actual_results(self):
  d=(m.ROOT/m.DAILY).read_text();f=(m.ROOT/m.FRONT).read_text()
  self.assertIn("needs.successor_retention.outputs.fresh_product == 'true'",d)
  self.assertIn("needs.pr380_frontend_retention.outputs.fresh_product == 'true'",f)
  self.assertNotIn("needs.successor_retention.outputs.normal_retained == 'true'",d)
  self.assertNotIn("needs.pr380_frontend_retention.outputs.retained == 'true'",f)
  self.assertIn("MR_CLOSE_VERIFIED",d);self.assertIn("steps.verify_fresh_target.outputs.mr_close_verified",d)
  self.assertEqual(len(m.DIRECT),12)
if __name__=="__main__":unittest.main()
