import importlib.util,json,os,pathlib,unittest
from unittest.mock import patch
p=pathlib.Path(__file__).with_name("e2e-pr380-successor-retention.py")
s=importlib.util.spec_from_file_location("guard",p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
 def event(self):
  h="1"*40;c="2"*40;t="3"*40
  repo={"id":m.REPO_ID,"full_name":m.REPO,"owner":{"id":m.OWNER_ID}}
  e={"number":m.PR,"repository":repo,"pull_request":{"number":m.PR,"base":{"repo":repo,"ref":"master","sha":m.BASE},"head":{"repo":repo,"ref":m.BRANCH,"sha":h}}}
  env=dict(GITHUB_EVENT_NAME="pull_request",GITHUB_REPOSITORY=m.REPO,GITHUB_REPOSITORY_ID=str(m.REPO_ID),GITHUB_HEAD_REF=m.BRANCH,GITHUB_BASE_REF="master",GITHUB_REF="refs/pull/380/merge",GITHUB_RUN_ATTEMPT="1",GITHUB_ACTIONS="true",RUNNER_ENVIRONMENT="github-hosted",GITHUB_SHA=c)
  return e,env,{"sha":m.OLD_SOURCE,"tree":m.OLD_TREE,"parents":[m.BASE,m.OLD_HEAD]},{"sha":m.OLD_HEAD,"tree":m.OLD_TREE,"parents":[m.BASE]},{"sha":c,"tree":t,"parents":[m.BASE,h]},{"sha":h,"tree":t,"parents":[m.V5_HEAD]}
 def test_exact_one_child(self):
  a=self.event();m.exact_checkout(*a)
  for i,key,bad in [(1,"GITHUB_REF","refs/pull/381/merge"),(1,"GITHUB_RUN_ATTEMPT","2"),(1,"GITHUB_EVENT_NAME","workflow_dispatch"),(2,"parents",[m.OLD_HEAD,m.BASE]),(4,"tree","4"*40),(5,"parents",[m.BASE])]:
   row=list(a);row[i]={**row[i],key:bad}
   with self.assertRaises(ValueError):m.exact_checkout(*row)
 def test_exact_delta(self):
  old={"a":("100644","a"*40)};new={"a":("100644","b"*40)}
  m.exact_both_deltas(old,new,old,new,{"a":(old["a"],new["a"])})
  for other in ({}, {**new,"src/App.tsx":("100644","a"*40)},{"a":("100755","b"*40)}):
   with self.assertRaises(ValueError):m.exact_both_deltas(old,other,old,other,{"a":(old["a"],new["a"])})
 def test_normalized_exact(self):
  x=b"a"*64;y=b"b"*64
  self.assertEqual(m.normalized(b"abc"+x,[(x,b"M")]),m.sha(b"abcM"))
  for raw in (b"abc",x+x,y):
   with self.assertRaises(ValueError):m.normalized(raw,[(x,b"M")])
 def failed(self):
  names=["Build once exact current Native product fix and seal app plus existing driver","Upload exact Native app and driver BEFORE any consumer","Bind actual early upload outputs to same-host sealed manifest","Actual Tauri GUI plus native folder picker from exact same retained producer","Actual Tauri GUI + native folder picker and isolated Git index","Actual current MR affirmative close then reopen from same sealed Native producer","Upload separate current MR-close native evidence"]
  j={"id":162661805870,"name":"native-linux","run_id":m.RUN,"run_attempt":1,"status":"completed","conclusion":"failure","started_at":"2026-12-29T16:00:00Z","completed_at":"2026-12-29T17:00:00Z","steps":[{"name":n,"conclusion":"failure" if i==0 else "skipped","status":"completed"} for i,n in enumerate(names)]}
  return j
 def test_only_old_failed_seal_no_artifact(self):
  j=self.failed();raw=b"Built application at:\nValueError: unexpected ignored product path\nNo files were found"
  with patch.object(m,"checkout_log"):
   self.assertTrue(m.verify_failed_linux([j],[],lambda _:raw)["oneNecessaryReplacementBuild"])
   for arts in ([{"name":"e2e-native-linux-525"}],[{"name":"e2e-current-linux-native-product-retained-525"}]):
    with self.assertRaises(ValueError):m.verify_failed_linux([j],arts,lambda _:raw)
   j["steps"][1]["conclusion"]="success"
   with self.assertRaises(ValueError):m.verify_failed_linux([j],[],lambda _:raw)
   j=self.failed()
   with self.assertRaises(ValueError):m.verify_failed_linux([j],[],lambda _:b"other failure")
 def test_exact_old_terminal_roster_including_skipped_readiness(self):
  jobs=[{"id":i,"name":n,"conclusion":s,"run_id":m.RUN,"run_attempt":1,"status":"completed","steps":None if s=="skipped" else [{}]} for i,(n,s) in m.OLD_JOBS.items()]
  m.verify_old_roster(jobs)
  with self.assertRaises(ValueError):m.verify_old_roster(jobs[:-1])
  for k,v in (("conclusion","success"),("steps",[{}]),("name","other"),("status","in_progress"),("run_attempt",2)):
   rejected=[*jobs[:-1],{**jobs[-1],k:v}]
   with self.assertRaises(ValueError):m.verify_old_roster(rejected)
 def test_prior_v3_terminal_exact_and_daily_zero(self):
  def get(route):
   rid=int(route.rsplit("/",1)[1]);return json.dumps({"id":rid,"head_sha":m.V3_HEAD,"head_branch":m.BRANCH,"repository":{"id":m.REPO_ID},"head_repository":{"id":m.REPO_ID},"event":"pull_request","run_attempt":1,"path":m.V3_RUNS[rid],"status":"completed","conclusion":"success"}).encode()
  m.verify_v3_terminal(get,lambda:b'{"total_count":0,"workflow_runs":[]}')
  for bad in (b'{"total_count":1,"workflow_runs":[{}]}',b'{"total_count":0,"workflow_runs":[{}]}',b'{"total_count":0,"workflow_runs":null}'):
   with self.assertRaises(ValueError):m.verify_v3_terminal(get,lambda:bad)
  def wrong(route):
   r=json.loads(get(route));r["conclusion"]="failure";return json.dumps(r).encode()
  with self.assertRaises(ValueError):m.verify_v3_terminal(wrong,lambda:b'{"total_count":0,"workflow_runs":[]}')
 def test_exact_wrapper_mechanical_source(self):
  raw=(b"  contract:\n    if: !(a)\n  renderer:\n    if: !(b)\n"
       b"  packaged-windows:\n    needs: [successor_retention]\n    if: ${{ !(c)\n"
       b"      pull-requests: read }}\n  packaged-macos:\n    needs: [successor_retention]\n    if: ${{ !(d)\n"
       b"    # Match verified release runner after the hosted ARM64 pre-start cancellations. }}\n")
  repaired=m.repair_daily(raw)
  self.assertEqual(repaired.count(b"if: ${{ !("),4)
  self.assertNotIn(b"pull-requests: read }}",repaired)
  self.assertNotIn(b"cancellations. }}",repaired)
  for corrupted in (raw.replace(b"  renderer:",b"  other:"),raw.replace(b"      pull-requests: read }}\n",b""),raw+b"    if: !(foreign)\n"):
   with self.assertRaises(ValueError):m.repair_daily(corrupted)
 def test_both_exact_immutable_synthetic_objects(self):
  actual={m.OLD_SOURCE:{"sha":m.OLD_SOURCE,"tree":m.OLD_TREE,"parents":[m.BASE,m.OLD_HEAD]},m.V3_SOURCE:{"sha":m.V3_SOURCE,"tree":m.V3_TREE,"parents":[m.BASE,m.V3_HEAD]},m.V4_SOURCE:{"sha":m.V4_SOURCE,"tree":m.V4_TREE,"parents":[m.BASE,m.V4_HEAD]},m.V5_SOURCE:{"sha":m.V5_SOURCE,"tree":m.V5_TREE,"parents":[m.BASE,m.V5_HEAD]}}
  calls=[]
  def fake_git(*args):
   calls.append(args)
   if args==("cat-file","-e",m.V3_SOURCE+"^{commit}"):
    raise m.subprocess.CalledProcessError(1,args)
   return b""
  with patch.object(m,"git",side_effect=fake_git),patch.object(m,"commit",side_effect=lambda ref:actual[ref]):
   m.ensure_old_synthetic()
  self.assertEqual(calls,[("cat-file","-e",m.OLD_SOURCE+"^{commit}"),("cat-file","-e",m.V3_SOURCE+"^{commit}"),("fetch","--no-tags","--filter=blob:none","--depth=1","https://github.com/"+m.REPO+".git",m.V3_SOURCE),("cat-file","-e",m.V4_SOURCE+"^{commit}"),("cat-file","-e",m.V5_SOURCE+"^{commit}")])
  for key,bad in (("tree","0"*40),("parents",[m.V3_HEAD,m.BASE])):
   wrong={**actual[m.V3_SOURCE],key:bad}
   with patch.object(m,"git",side_effect=fake_git),patch.object(m,"commit",side_effect=lambda ref:wrong if ref==m.V3_SOURCE else actual[ref]):
    with self.assertRaises(ValueError):m.ensure_old_synthetic()
 def test_no_missing_or_implicit_retry(self):
  w=(m.ROOT/m.WORKFLOW).read_text()
  self.assertIn("needs.successor_retention.outputs.normal_retained == 'true'",w)
  self.assertNotIn("needs.successor_retention.outputs.native_linux_retry == 'true'",w)
  self.assertEqual(len(m.V5_CONTROL_DELTA),13)
  self.assertEqual(len(m.V6_CONTROL_DELTA),10)
  self.assertEqual(len(m.PATHS|m.V5_NEW),20)
 def test_exact_v4_terminal_roster(self):
  jobs=[{"id":i,"name":n,"conclusion":s,"run_id":m.V4_RUN,"run_attempt":1,"status":"completed",
   "started_at":"2026-12-29T22:00:00Z","completed_at":"2026-12-29T23:00:00Z",
   "steps":None if s=="skipped" else [{}]} for i,(n,s) in m.V4_JOBS.items()]
  m.v4_roster(jobs)
  for alter in (jobs[:-1], [*jobs[:-1],{**jobs[-1],"conclusion":"success"}], [*jobs[:-1],{**jobs[-1],"run_attempt":2}]):
   with self.assertRaises(ValueError):m.v4_roster(alter)
 def test_v4_preservation_is_exact(self):
  self.assertEqual(m.NORMAL_RECEIPT["source"]["sourceSha"],m.V4_SOURCE)
  self.assertEqual(m.NORMAL_RECEIPT["artifactId"],18191057934)
  self.assertEqual(m.NORMAL_RECEIPT["producerJobId"],162867143116)
  self.assertNotEqual(m.NORMAL_PIN,m.TARGET_PIN)
  with self.assertRaises(ValueError):m.check_v4_native_log(b"not exact actual prior log")
 def test_v4_runs_exact(self):
  def get(path):
   i=int(path.rsplit("/",1)[-1]);p,c=m.V4_RUNS[i]
   return json.dumps(dict(id=i,run_attempt=1,head_sha=m.V4_HEAD,head_branch=m.BRANCH,event="pull_request",path=p,status="completed",conclusion=c,repository={"id":m.REPO_ID},head_repository={"id":m.REPO_ID})).encode()
  m.v4_runs(get)
  def wrong(path):
   r=json.loads(get(path));r["head_sha"]="0"*40;return json.dumps(r).encode()
  with self.assertRaises(ValueError):m.v4_runs(wrong)
 def test_exact_v5_terminal_no_fallback(self):
  jobs=[{"id":i,"name":n,"conclusion":s,"run_id":m.V5_RUN,"run_attempt":1,"status":"completed","started_at":"2026-12-29T23:00:00Z","completed_at":"2026-12-29T23:30:00Z","steps":None if s=="skipped" else [{}]} for i,(n,s) in m.V5_JOBS.items()]
  m.v5_roster(jobs)
  for bad in (jobs[:-1],[*jobs[:-1],{**jobs[-1],"conclusion":"success"}],[*jobs[:-1],{**jobs[-1],"run_attempt":2}]):
   with self.assertRaises(ValueError):m.v5_roster(bad)
  with self.assertRaises(ValueError):m.check_v5_logs(b"wrong",b"wrong")
 def test_v5_exact_run_roster(self):
  def get(path):
   i=int(path.rsplit("/",1)[-1]);p,c=m.V5_RUNS[i]
   return json.dumps(dict(id=i,run_attempt=1,head_sha=m.V5_HEAD,head_branch=m.BRANCH,event="pull_request",path=p,status="completed",conclusion=c,repository={"id":m.REPO_ID},head_repository={"id":m.REPO_ID})).encode()
  m.v5_runs(get)
  def wrong(path):
   r=json.loads(get(path));r["conclusion"]="cancelled";return json.dumps(r).encode()
  with self.assertRaises(ValueError):m.v5_runs(wrong)
if __name__=="__main__":unittest.main()

