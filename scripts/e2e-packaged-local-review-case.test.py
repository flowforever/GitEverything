import importlib.util, json, os, pathlib, subprocess,tempfile,time,unittest
from unittest.mock import patch
P=pathlib.Path
spec=importlib.util.spec_from_file_location("case",P(__file__).with_name("e2e-packaged-local-review-case.py"))
case=importlib.util.module_from_spec(spec);spec.loader.exec_module(case)
class Unit(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory(dir=P(__file__).parent)
  self.root=P(self.tmp.name).resolve();self.home=self.root/"home";self.home.mkdir()
  self.repo=self.root/"FixtureRepo";self.repo.mkdir()
  self.env={"PATH":"/usr/bin:/bin","HOME":str(self.home),"GIT_CONFIG_NOSYSTEM":"1","GIT_CONFIG_GLOBAL":"/dev/null","GIT_ALLOW_PROTOCOL":"file","GE_UI_ROOT":str(self.root),"LANG":"C.UTF-8"}
  self.mock=patch.dict(os.environ,self.env,clear=True);self.mock.start()
  self.addCleanup(self.mock.stop);self.addCleanup(self.tmp.cleanup)
  for args in [("init","-b","main"),("config","user.name","Test"),("config","user.email","test@example.invalid"),("config","commit.gpgsign","false"),("commit","--allow-empty","-m","fixture initial")]:case.git(self.repo,*args,seed=True)
  self.fixture=case.seed_fixture(self.root,self.repo,P(__file__).with_name("e2e-packaged-ai-provider.py"))
  self.seed=case.json_read(self.fixture/"seed.json")
 def test_seed_real_git(self):
  self.assertEqual(case.git(self.repo,"rev-parse","HEAD"),self.seed["head"])
  self.assertNotEqual(self.seed["base"],self.seed["head"])
  self.assertIn(case.HEAD_CANARY,case.git(self.repo,"show","HEAD:fixture.txt"))
  self.assertNotIn(case.HEAD_CANARY,case.git(self.repo,"show","main:fixture.txt"))
  self.assertEqual(case.git(self.repo,"remote"),"")
  self.assertIn("?? foreign-local.txt",self.seed["primary"]["status"])
  case.check_primary(self.repo,self.seed)
 def launch(self,tag,mode,gate=True):
  required=[case.HEAD_CANARY,case.SKILL];result="Fixture unit success"
  case.plan(self.fixture,tag,mode,result,required)
  argv=[str(self.fixture/"bin"/"codex"),"--cd",str(self.repo),"--ask-for-approval","never","--sandbox","read-only","-m",case.MODEL,"exec","--json","-"]
  p=subprocess.Popen(argv,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,cwd=self.repo,env=self.env)
  self.addCleanup(lambda:p.kill() if p.poll() is None else None)
  p.stdin.write(case.HEAD_CANARY+" "+case.SKILL);p.stdin.close();p.stdin=None
  ready=case.wait(lambda:case.journal(self.fixture,tag,"ready"),"actual fixture process readiness",5)
  self.assertEqual(ready["pid"],p.pid)
  evidence=case.check_native(self.root,self.fixture,self.repo,self.seed,tag,required,False)
  self.assertEqual(evidence["nativeStart"]["pid"],p.pid)
  if gate:case.write_new(self.fixture/"journal"/(tag+".release"),"release\n")
  return p
 def test_actual_held_process_success_and_exact_checkout(self):
  p=self.launch("unit-success","review-ok");out,err=p.communicate(timeout=5)
  self.assertEqual(p.returncode,0);self.assertIn('"type":"turn.completed"',out)
  self.assertTrue((self.fixture/"journal"/"unit-success.done.json").exists())
  self.assertEqual(err,"");case.check_primary(self.repo,self.seed)
  with self.assertRaises(ValueError):case.plan(self.fixture,"unit-success","review-ok","Fixture duplicate",["FIXTURE_INPUT"])
 def test_actual_held_nonzero_no_terminal(self):
  p=self.launch("unit-error","review-error");out,err=p.communicate(timeout=5)
  self.assertEqual(p.returncode,7);self.assertNotIn("turn.completed",out)
  self.assertIn("Fixture CLI failed before terminal",err)
  self.assertFalse((self.fixture/"journal"/"unit-error.done.json").exists())
 def test_actual_held_cancel_fixture_only(self):
  p=self.launch("unit-cancel","review-cancel",False);p.terminate();out,err=p.communicate(timeout=5)
  self.assertNotEqual(p.returncode,0);self.assertNotIn("turn.completed",out)
  self.assertFalse((self.fixture/"journal"/"unit-cancel.done.json").exists())
 def test_guards(self):
  with self.assertRaises(ValueError):case.verify_context()
  with self.assertRaises(ValueError):case.git(self.repo,"switch","main")
  with self.assertRaises(ValueError):case.plan(self.fixture,"../bad","review-ok","Fixture bad",["FIXTURE_INPUT"])
  with self.assertRaises(ValueError):case.plan(self.fixture,"valid","invalid","Fixture bad",["FIXTURE_INPUT"])
  (self.repo/"fixture.txt").write_text("mutation")
  with self.assertRaises(ValueError):case.check_primary(self.repo,self.seed)
if __name__=="__main__":unittest.main(verbosity=2)
