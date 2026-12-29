"""Offline actual disposable Git oracle tests; no Windows UI, no admission."""
import copy,importlib.util,pathlib,shutil,subprocess,tempfile,unittest
ROOT=pathlib.Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("index",ROOT/"e2e-signed-windows-index-commit.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
    def fixture(self):
        temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
        repo=pathlib.Path(temp.name).resolve()/"FixtureRepo";repo.mkdir();git=shutil.which("git")
        def write(*args):
            return subprocess.run([git,"-C",str(repo),*args],capture_output=True,check=True)
        write("init","-b","main")
        write("config","user.name","GitEverything Test");write("config","user.email","test@example.invalid")
        write("config","commit.gpgsign","false");write("config","core.autocrlf","false")
        (repo/m.FILE).write_bytes(m.BASE);write("add","--",m.FILE);write("commit","-m","fixture baseline")
        (repo/m.FILE).write_bytes(m.CHANGED)
        before=m.snapshot(repo,git);write("add","--",m.FILE);staged=m.snapshot(repo,git)
        write("restore","--staged","--",m.FILE);unstaged=m.snapshot(repo,git)
        write("add","--",m.FILE);restaged=m.snapshot(repo,git);draft=m.snapshot(repo,git)
        write("commit","-m",m.MESSAGE);after=m.snapshot(repo,git)
        return repo,git,[before,staged,unstaged,restaged,draft,after]
    def test_actual_disposable_git_oracle_and_exact_phases(self):
        repo,git,rows=self.fixture();result=m.verify(*rows);self.assertTrue(result["indexCommitExact"]);self.assertFalse(result["baselineAdmission"])
        for phase,actual in zip(("staged","unstaged","restaged","draft","committed"),rows[1:]):
            m.validate_phase(phase,rows[0],actual)
        for args in (("add",m.FILE),("commit","-m","test"),("push","origin","main"),("branch","new"),("write-tree",),("worktree","add","outside")):
            with self.assertRaises(ValueError):m.read_git(repo,args,git)
    def test_wrong_index_and_commit_refusal(self):
        _,_,rows=self.fixture()
        for index,edit in ((0,{"status":""}),(1,{"head":"a"*40}),(1,{"workingBlob":"b"*64}),(2,{"indexBlob":"a"*64}),(4,{"remoteEmpty":False}),(5,{"message":"wrong"}),(5,{"parents":["x","y"]}),(5,{"refs":"foreign"}),(5,{"history":3}),(5,{"treeEntry":"extra"})):
            invalid=copy.deepcopy(rows);invalid[index].update(edit)
            with self.subTest(index=index,edit=edit),self.assertRaises(ValueError):m.verify(*invalid)
    def test_exact_inert_scope_and_baseline_before_input(self):
        root=ROOT.parent
        git=lambda *args:subprocess.check_output(["git","-C",str(root),*args],text=True).strip()
        self.assertEqual(git("rev-parse","HEAD^"),"95edcb7bc5f69e87f2b2d4ac5c6bdf0460b1e875")
        self.assertEqual(git("rev-parse","HEAD^^{tree}"),"827b484d48aa2bc49f404e97e7f274b44371b7e0")
        self.assertEqual(set(git("diff","--name-only","HEAD^","HEAD").splitlines()),{"scripts/e2e-packaged-windows-ui.ps1","scripts/e2e-signed-windows-index-commit.ps1","scripts/e2e-signed-windows-index-commit.py","scripts/e2e-signed-windows-index-commit.test.py"})
        self.assertEqual(git("rev-parse","HEAD:.github/workflows/e2e-regression.yml"),git("rev-parse","HEAD^:.github/workflows/e2e-regression.yml"))
        self.assertEqual(git("rev-parse","HEAD:scripts/e2e-packaged-pilot-dispatch.py"),git("rev-parse","HEAD^:scripts/e2e-packaged-pilot-dispatch.py"))
        source=(ROOT/"e2e-signed-windows-index-commit.ps1").read_text()
        self.assertLess(source.index("$baseline=Index-Oracle baseline"),source.index("$runtime=Restart-Launch 'first'"))
        _,_,rows=self.fixture()
        m.validate_baseline(rows[0])
        with self.assertRaises(ValueError):m.validate_baseline(rows[1])
    def test_native_scenario_has_no_git_writes_or_fuzzy_route(self):
        s=(ROOT/"e2e-signed-windows-index-commit.ps1").read_text()
        self.assertIn("Run-IndexScenario",s);self.assertIn("Restart-Launch 'first'",s);self.assertIn("Restart-NormalClose $runtime 'first'",s)
        self.assertIn("Index-Invoke 'Stage all' 'staged'",s);self.assertIn("Index-Invoke 'Unstage all' 'unstaged'",s);self.assertIn("Index-Invoke 'Commit (1) to main' 'committed'",s)
        self.assertIn("ExpandCollapseState]::Collapsed",s);self.assertIn("FocusedElement",s)
        self.assertNotIn("git -C",s);self.assertNotIn("SetValue(",s);self.assertNotIn("Invoke-Exact",s)
        self.assertEqual(s.count(").Invoke()"),1);self.assertEqual(s.count("SendWait("),1)
        for value in ("Restart-OnlyPrimary","Restart-Exact $tabId","noFallback=$true","commitAncestorCount"):
            self.assertIn(value,s)
if __name__=="__main__":unittest.main(verbosity=2)
