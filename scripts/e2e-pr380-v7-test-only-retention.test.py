import importlib.util,pathlib,unittest,types,copy
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-pr380-v7-test-only-retention.py")
spec=importlib.util.spec_from_file_location("v8",p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Checks(unittest.TestCase):
 def event(self):
  repo={"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER}}
  event={"number":380,"repository":repo,"pull_request":{"number":380,"head":{"repo":repo,"ref":m.BRANCH,"sha":"a"*40},"base":{"repo":repo,"ref":"master","sha":m.BASE}}}
  e={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_EVENT_NAME":"pull_request","GITHUB_REPOSITORY":m.REPO,"GITHUB_REPOSITORY_ID":str(m.REPO_ID),"GITHUB_REPOSITORY_OWNER_ID":str(m.OWNER),"GITHUB_HEAD_REF":m.BRANCH,"GITHUB_BASE_REF":"master","GITHUB_REF":"refs/pull/380/merge","GITHUB_RUN_ATTEMPT":"1","GITHUB_JOB":"successor_retention","GITHUB_SHA":"b"*40}
  return e,event
 def test_exact_canonical_v8_scope(self):
  e,event=self.event();self.assertEqual(m.exact_event(e,event,"daily"),("a"*40,"b"*40))
  self.assertEqual(m.exact_event({**e,"GITHUB_JOB":"pr380_frontend_retention"},event,"frontend"),("a"*40,"b"*40))
  for k,v in (("GITHUB_REF","refs/pull/381/merge"),("GITHUB_RUN_ATTEMPT","2"),("RUNNER_ENVIRONMENT","self-hosted"),("GITHUB_JOB","native-linux"),("GITHUB_EVENT_NAME","workflow_dispatch"),("GITHUB_REPOSITORY_OWNER_ID","1"),("OPENAI_API_KEY","not-used")):
   with self.assertRaises(ValueError):m.exact_event({**e,k:v},event,"daily")
  with self.assertRaises(ValueError):m.exact_event(e,{**event,"number":381},"daily")
 def test_exact_import_only_delta(self):
  old={m.CHANGED_TEST:("100644",m.OLD_TEST),"src/features/pulls/RemotePrView.tsx":("100644","d"*40)}
  after={**old,**{p:("100644","c"*40) for p in m.DIRECT_V8},m.CHANGED_TEST:("100644",m.NEW_TEST)}
  before=b"prefix\\n"+m.FROM+b"\\nsuffix";fixed=before.replace(m.FROM,m.TO)
  with patch.object(m,"sha",return_value=m.NEW_TEST_SHA):
   self.assertEqual(m.exact_delta(old,after,after,before,fixed),m.DIRECT_V8)
   for bad in ({**after,"src/features/pulls/RemotePrView.tsx":("100644","e"*40)},{p:v for p,v in after.items() if p!=m.TEST},{**after,m.CHANGED_TEST:("100755",m.NEW_TEST)}):
    with self.assertRaises(ValueError):m.exact_delta(old,bad,bad,before,fixed)
   for bad in (before,fixed+b" changed",fixed.replace(b"prefix",b"other")):
    with self.assertRaises(ValueError):m.exact_delta(old,after,after,before,bad)
   with self.assertRaises(ValueError):m.exact_delta(old,after,old,before,fixed)
 def test_reciprocal_occurrence(self):
  own=b"a"*64
  self.assertEqual(m.normalized(b"x"+own,own),m.sha(b"x__V10_GUARD_SHA__"))
  for bad in (b"x",own+own):
   with self.assertRaises(ValueError):m.normalized(bad,own)
 def front_rows(self):
  names=("Run actions/checkout@v7","Install pnpm","Install Node","Test fork stable release rules in both dispatch modes","Install dependencies","Typecheck and bundle","Validate modal geometry in Chrome","Validate desktop, repository and review geometry in Chrome","Retain synthetic visual checks")
  step=lambda name,result:{"name":name,"status":"completed","conclusion":result}
  checks={"steps":[step(n,"success") for n in names]+[step("Lint and format check","failure"),step("Node suites needing node_modules (enforced)","skipped")]}
  log=b"##[error]Sort these imports.\nFound 1 error.\nsrc/test/mr-refresh-retained-comparison.test.tsx:2:1 assist/source/organizeImports\n"
  return {"checks":(checks,log),"vitest (1)":({"steps":[step("Component tests (Vitest)","success")]},b"Tests 2938 passed (2938)"),"vitest (2)":({"steps":[step("Component tests (Vitest)","success")]},b"Tests 2834 passed (2834)"),"build":({},b"checks=failure")}
 def test_front_only_exact_missing_work(self):
  old=types.SimpleNamespace(checkout_log=lambda b,s:None)
  r=m.verify_front_steps(self.front_rows(),old);self.assertTrue(r["frontend_retained"]);self.assertEqual(r["pendingFresh"],["lint","node-suites","corrected-regression"])
  for i in range(3):
   x=self.front_rows()
   if i==0:x["checks"][0]["steps"][5]["conclusion"]="failure"
   if i==1:x["checks"]=(x["checks"][0],b"other failure")
   if i==2:x["vitest (2)"]=(x["vitest (2)"][0],b"Tests 2833 passed (2834)")
   with self.assertRaises(ValueError):m.verify_front_steps(x,old)
 def test_prior_report_cannot_claim_wrong_source_or_failure(self):
  r={"schemaVersion":1,"platform":"linux","layer":"native","githubRunId":str(m.DAILY_RUN),"sourceSha":m.OLD_SOURCE,"sourceTree":m.OLD_TREE,"outcome":"subchecks-passed","checks":[{"result":"passed"}]}
  m.report_common(r,"linux","native","subchecks-passed");m.passed_checks(r,1)
  for k,v in (("sourceSha","a"*40),("sourceTree","b"*40),("outcome","failed")):
   with self.assertRaises(ValueError):m.report_common({**r,k:v},"linux","native","subchecks-passed")
  with self.assertRaises(ValueError):m.passed_checks({**r,"checks":[{"result":"failed"}]},1)
 def test_old_mac_missing_log_not_success(self):
  rid=m.DAILY_RUN;jid=162964867572
  row={"id":jid,"name":"native-macos","status":"completed","conclusion":"failure","run_id":rid,"run_attempt":1,"head_sha":m.OLD_HEAD,"started_at":"2026-12-30T02:04:44Z","completed_at":"2026-12-30T02:51:45Z","steps":[]}
  api=types.SimpleNamespace(listed=lambda *args:[row],validate_job=lambda *args,**kwargs:None)
  def forbidden(*args):raise AssertionError("unavailable Mac log cannot be fetched")
  self.assertEqual(m.jobs(None,api,rid,{jid:("native-macos","failure")},forbidden,{})["native-macos"],(row,None))
  for key,bad in (("head_sha","a"*40),("started_at","wrong"),("completed_at","wrong"),("conclusion","success")):
   original=row[key]
   row[key]=bad
   try:
    with self.assertRaises(ValueError):m.jobs(None,api,rid,{jid:("native-macos","failure")},forbidden,{})
   finally:row[key]=original
 def test_exact_v9_control_scope(self):
  old={p:("100644","a"*40) for p in m.DIRECT_V9};old[m.CHANGED_TEST]=("100644",m.NEW_TEST)
  new={**old,**{p:("100644","b"*40) for p in m.DIRECT_V9}}
  self.assertEqual(m.exact_successor_delta(old,new,new),m.DIRECT_V9)
  for bad in ({**new,m.CHANGED_TEST:("100644","c"*40)},{**new,m.TEST:old[m.TEST]},{**new,m.MAC_HELPER:("100755","b"*40)}):
   with self.assertRaises(ValueError):m.exact_successor_delta(old,bad,bad)
 def test_all_pins_have_exact_shapes(self):
  m.validate_pin_schema()
  for v in ("a"*63,"a"*65,"G"*64,"A"*64,"a"*40):
   with self.assertRaises(ValueError):m.pin64(v)
  for v in ("a"*39,"a"*41,"A"*40,"a"*64):
   with self.assertRaises(ValueError):m.pin40(v)
  old=m.DAILY_ARTIFACTS["native-linux"]["reports"]["native-case-evidence.json"][0]
  m.DAILY_ARTIFACTS["native-linux"]["reports"]["native-case-evidence.json"][0]=old[:-1]
  try:
   with self.assertRaises(ValueError):m.validate_pin_schema()
  finally:m.DAILY_ARTIFACTS["native-linux"]["reports"]["native-case-evidence.json"][0]=old
 def test_exact_v10_test_control_scope(self):
  old={p:("100644","a"*40) for p in m.DIRECT};old[m.CHANGED_TEST]=("100644",m.NEW_TEST);old.pop(m.MAC_WORKTREE_TEST)
  new={**old,**{p:("100644","b"*40) for p in m.DIRECT}}
  self.assertEqual(m.exact_v10_delta(old,new,new),m.DIRECT)
  for bad in ({**new,m.CHANGED_TEST:("100644","c"*40)},{**new,m.TEST:old[m.TEST]},{**new,m.MAC_HELPER:("100755","b"*40)},{**new,"src/App.tsx":("100644","d"*40)}):
   with self.assertRaises(ValueError):m.exact_v10_delta(old,bad,bad)
 def test_all_new_cross_artifact_pins_exact(self):
  for row in (m.V9_FRONT_RECEIPT,m.V9_DAILY_RECEIPT,m.V9_MAC_SEAL,m.V9_MAC_PARTIAL):
   m.pin64(row[2])
  for v in m.V9_PARTIAL_ROWS.values():m.pin64(v)
  self.assertEqual(m.context(m.V9_DAILY),{"run":m.V9_DAILY,"attempt":1,"head":m.V9_HEAD,"source":m.V9_SOURCE})
  self.assertEqual(m.expected_v9_scope()["sourceDelta"],sorted(m.DIRECT_V9))
if __name__=="__main__":unittest.main()
