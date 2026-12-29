import copy,hashlib,importlib.util,json,os,pathlib,tempfile,unittest,subprocess
P=pathlib.Path
def load(name,p):
 s=importlib.util.spec_from_file_location(name,P(__file__).parent/p);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=load("agent","e2e-packaged-linux-agent-session.py");scope=load("scope","e2e-packaged-linux-agent-session-scope.py"); dispatch=load("dispatch","e2e-packaged-pilot-dispatch.py");pkg=load("pkg","e2e-packaged-pilot-artifacts.py")
class Guards(unittest.TestCase):
 def test_exact_cli_argv_rejects_wrong_resume_and_tool_overrides(self):
  prefix=["exec","-s","workspace-write","-c","sandbox_workspace_write.network_access=true"]
  tail=["--skip-git-repo-check","--json","-c",'model_reasoning_effort="low"',"-m",m.MODEL,"-"]
  a=prefix+tail;b=prefix+["resume",m.THREAD]+tail
  self.assertEqual(m.argv_mode(a),0);self.assertEqual(m.argv_mode(b),1)
  for x in [b[:6]+["--last"]+b[7:],b[:6]+["foreign"]+b[7:],a+["--dangerously-bypass-approvals-and-sandbox"],["app-server"],prefix+["-c","mcp_servers.foreign=1"]+tail,a[:-1],a[:2]+["read-only"]+a[3:]]:
   with self.assertRaises(ValueError):m.argv_mode(x)
 def test_prompt_identity(self):
  m.validate_prompt(0,"System\n\n"+m.FIRST);m.validate_prompt(1,m.NEXT)
  for idx,p in [(0,m.NEXT),(0,m.NEXT+"\n\n"+m.FIRST),(1,m.FIRST),(1,m.FIRST+m.NEXT),(1,m.NEXT+"\n")]:
   with self.assertRaises(ValueError):m.validate_prompt(idx,p)
 def fixture(self):
  repo=P("/tmp/FixtureRepo");wt=P("/tmp/worktrees/hash/abc");h="1"*40;before={"head":h,"tree":"2"*40,"branch":"main","refs":"refs/heads/main "+h,"index":"","status":"","remote":"","common":str(repo/".git"),"worktrees":"worktree "+str(repo)+"\nHEAD "+h+"\nbranch refs/heads/main"}
  main={**before,"refs":"refs/heads/gd/session/abc "+h+"\n"+before["refs"],"worktrees":before["worktrees"]+"\n\nworktree "+str(wt)+"\nHEAD "+h+"\nbranch refs/heads/gd/session/abc"}
  linked={**main,"branch":"gd/session/abc"}
  header={"t":"session","id":"abc","repoPath":str(repo),"worktreePath":str(wt),"base":h,"agent":"codex","isolation":"worktree","model":m.MODEL,"effort":"low","branch":"gd/session/abc","mcpServers":[]}
  rows=[header,{"t":"turn","seq":0,"prompt":m.FIRST,"model":m.MODEL},{"t":"meta","nativeSessionId":m.THREAD},{"t":"result","seq":0,"status":"done","narration":m.RESULTS[0],"commitHash":None,"costUsd":None,"error":None},{"t":"turn","seq":1,"prompt":m.NEXT,"model":m.MODEL},{"t":"result","seq":1,"status":"done","narration":m.RESULTS[1],"commitHash":None,"costUsd":None,"error":None}]
  return repo,wt,before,main,linked,rows
 def test_git_exact_primary_and_one_linked(self):
  repo,wt,before,main,linked,_=self.fixture();m.verify_git(before,main,linked,repo,wt,"abc")
  for key,value in [("refs",main["refs"]+"\nrefs/heads/foreign "+"3"*40),("status"," M foreign"),("worktrees",main["worktrees"]+"\n\nforeign"),("head","3"*40),("index","changed")]:
   changed={**main,key:value}
   with self.assertRaises(ValueError):m.verify_git(before,changed,linked,repo,wt,"abc")
  with self.assertRaises(ValueError):m.verify_git(before,main,{**linked,"common":"/foreign/.git"},repo,wt,"abc")
 def test_native_transcript_requires_exact_two_results_and_thread(self):
  repo,wt,before,_,_,rows=self.fixture();self.assertEqual(m.transcript(rows,repo,wt,before,2,[m.FIRST,m.NEXT]),"abc")
  self.assertEqual(m.transcript(rows[:4],repo,wt,before,1,[m.FIRST]),"abc")
  for i,k,v in [(0,"worktreePath","/foreign"),(2,"nativeSessionId","other"),(4,"prompt","foreign"),(5,"status","error"),(5,"commitHash","2"*40),(5,"costUsd",0)]:
   bad=copy.deepcopy(rows);bad[i][k]=v
   with self.assertRaises(ValueError):m.transcript(bad,repo,wt,before,2,[m.FIRST,m.NEXT])
  for bad in [rows+rows[:1],rows+rows[2:3],rows[:-1],rows+rows[-1:]]:
   with self.assertRaises(ValueError):m.transcript(bad,repo,wt,before,2,[m.FIRST,m.NEXT])
 def test_real_disposable_git_worktree_and_exact_tracked_bytes(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=P(tmp);repo=root/"repo";wt=root/"abc"
   def g(*a):
    subprocess.run(["git","-C",str(repo),*a],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
   repo.mkdir();g("init","-b","main");g("config","user.name","Inert Fixture");g("config","user.email","fixture@example.invalid");g("config","commit.gpgsign","false")
   (repo/"fixture.txt").write_text(m.TRACKED);g("add","fixture.txt");g("commit","-m","inert fixture")
   before=m.state(repo);g("worktree","add","--no-track","-b","gd/session/abc",str(wt),"HEAD")
   m.verify_git(before,m.state(repo),m.state(wt),repo,wt,"abc")
   self.assertEqual(m.verify_tracked(repo),m.verify_tracked(wt))
   (wt/"fixture.txt").write_text("foreign")
   with self.assertRaises(ValueError):m.verify_git(before,m.state(repo),m.state(wt),repo,wt,"abc")
   with self.assertRaises(ValueError):m.verify_tracked(wt)
 def test_scope_exact_new_branch_and_historical_run_are_disjoint(self):
  A="a"*40;B="b"*40;d=dispatch
  env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":d.REPO,"GITHUB_REPOSITORY_ID":str(d.REPO_ID),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":d.REF,"GITHUB_REF_NAME":d.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":d.REPO+"/"+d.WORKFLOW+"@"+d.REF,"GITHUB_SHA":A,"GITHUB_WORKFLOW_SHA":A,"GITHUB_RUN_ID":"100","GITHUB_RUN_ATTEMPT":"1"}
  event={"ref":d.BRANCH,"repository":{"id":d.REPO_ID,"full_name":d.REPO},"inputs":{"profile":"daily"}}
  scope.validate_scope_route(env);ctx=d.exact_dispatch(event,env)
  for k,v in [("GITHUB_REF",d.HISTORICAL_REF),("GITHUB_REF_NAME",d.HISTORICAL_BRANCH),("GITHUB_WORKFLOW_REF",d.REPO+"/"+d.WORKFLOW+"@"+d.HISTORICAL_REF)]:
   with self.assertRaises(ValueError):d.exact_dispatch(event,{**env,k:v})
   with self.assertRaises(ValueError):scope.validate_scope_route({**env,k:v})
  p=d.PRIOR_CONTEXT
  self.assertEqual(p,{"run":52100149088,"attempt":1,"head":"65e824068998a0c4ade0506ddbd786241e090520","source":"65e824068998a0c4ade0506ddbd786241e090520","dispatchScope":d.SCOPE,"profile":"daily","ref":"refs/heads/test/e2e-signed-package-pilot"})
  self.assertEqual(pkg.PRIOR_CONTEXT,p);self.assertEqual(pkg.PRIOR_PINS["linux"],{"jobId":161099105427,"artifactId":17972805481,"sha256":"5f4ba909246a5016228f1709475a6ae87268d5e2069914f487e914eef467471f","metadataSize":212510138})
  run={"id":p["run"],"run_attempt":1,"repository":{"id":d.REPO_ID},"event":"workflow_dispatch","head_branch":d.HISTORICAL_BRANCH,"path":d.WORKFLOW,"head_sha":p["source"]}
  commit={"sha":p["source"],"tree":{"sha":d.PRIOR_TREE}}
  d.validate_prior_dispatch_run(run,commit,p,d.PRIOR_TREE)
  for wrong in [{**p,"ref":d.REF},{**p,"run":100},{**p,"source":A},{**p,"attempt":2}]:
   with self.assertRaises(ValueError):d.validate_prior_dispatch_run(run,commit,wrong,d.PRIOR_TREE)
  with self.assertRaises(ValueError):d.validate_prior_dispatch_run({**run,"head_branch":d.BRANCH},commit,p,d.PRIOR_TREE)
  with self.assertRaises(ValueError):d.validate_prior_dispatch_run(run,commit,p,B)
  with self.assertRaises(ValueError):d.validate_dispatch_run(run,commit,p,d.PRIOR_TREE)
  with self.assertRaises(ValueError):d.validate_prior_dispatch_run(run,commit,ctx,B)
 def test_checkout_byte_pins_fail_closed_on_mutation_mode_links(self):
  with tempfile.TemporaryDirectory() as tmp:
   root=P(tmp).resolve();p=root/"driver.py";p.write_bytes(b"inert exact driver");p.chmod(0o644)
   pins={"driver.py":hashlib.sha256(p.read_bytes()).hexdigest()};scope.validate_pins(root,pins)
   p.write_bytes(b"foreign changed driver")
   with self.assertRaises(ValueError):scope.validate_pins(root,pins)
   p.write_bytes(b"inert exact driver");p.chmod(0o755)
   with self.assertRaises(ValueError):scope.validate_pins(root,pins)
   p.chmod(0o644);other=root/"alias";os.link(p,other)
   with self.assertRaises(ValueError):scope.validate_pins(root,pins)
   other.unlink();p.rename(other);p.symlink_to(other)
   with self.assertRaises(ValueError):scope.validate_pins(root,pins)
 def test_independent_proc_ppid_and_start_identity(self):
  now=m.proc_identity(os.getpid());self.assertEqual(now["ppid"],os.getppid());self.assertEqual(now["pgid"],os.getpgid(os.getpid()));self.assertEqual(m.proc_start(os.getpid()),now["start"])
  app={"pid":100,"ppid":1,"pgid":100,"start":"500","exe":"/actual/app"};actual={"pid":101,"ppid":100,"pgid":101,"start":"510","exe":"/actual/python"}
  r={"pid":101,"ppid":100,"pgid":101,"procStart":"510","exe":"/actual/python","seq":0}
  m.validate_process_identity(r,actual,app,app,0)
  for k,v in [("ppid",99),("start","511"),("pgid",99),("pid",102),("exe","/foreign")]:
   with self.assertRaises(ValueError):m.validate_process_identity(r,{**actual,k:v},app,app,0)
  with self.assertRaises(ValueError):m.validate_process_identity(r,actual,{**app,"start":"501"},app,0)
  stat_text=pathlib.Path(f"/proc/{os.getpid()}/stat").read_text();status=pathlib.Path(f"/proc/{os.getpid()}/status").read_text()
  self.assertEqual(m.proc_fields(stat_text,status,os.getpid())["start"],now["start"])
  status=__import__("re").sub(r"(?m)^PPid:\s*\d+$","PPid: 99999999",status)
  with self.assertRaises(ValueError):m.proc_fields(stat_text,status,os.getpid())
 def test_exact_scope_dependency_only(self):
  root=P(__file__).resolve().parents[1]
  old=subprocess.check_output(["git","-C",str(root),"show",scope.CORRECTION_PARENT+":"+scope.WORKFLOW])
  corrected=(root/scope.WORKFLOW).read_bytes();scope.validate_correction_workflow(old,corrected)
  self.assertEqual(hashlib.sha256(corrected).hexdigest(),scope.PINS[scope.WORKFLOW])
  for bad in (old,corrected.replace(scope.DEPENDENCY_INSERT,scope.DEPENDENCY_INSERT*2),corrected+b"\n",corrected.replace(b"cryptography==50.0.0",b"cryptography==50.0.1",1)):
   with self.assertRaises(ValueError):scope.validate_correction_workflow(old,bad)
  for bad in (old+scope.DEPENDENCY_MARKER,old+scope.DEPENDENCY_INSERT):
   with self.assertRaises(ValueError):scope.validate_correction_workflow(bad,corrected)
  paths=list(scope.CORRECTION_PINS);scope.validate_correction_delta(paths)
  for bad in (paths[:-1],paths+[paths[0]],paths+["scripts/e2e-packaged-linux-ui.sh"]):
   with self.assertRaises(ValueError):scope.validate_correction_delta(bad)
 def test_no_product_lanes(self):
  scope.validate_delta(list(scope.FILES))
  for a in [list(scope.FILES)+["src-tauri/Cargo.lock"],list(scope.FILES)[:-1],list(scope.FILES)+[next(iter(scope.FILES))]]:
   with self.assertRaises(ValueError):scope.validate_delta(a)
if __name__=="__main__":unittest.main(verbosity=2)
