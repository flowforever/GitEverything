import copy,importlib.util,json,pathlib,subprocess,tempfile,unittest,os
HERE=pathlib.Path(__file__).parent
def load(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+".py"));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=load("e2e-packaged-linux-open-restart");scope=load("e2e-packaged-linux-open-restart-scope")
class Tests(unittest.TestCase):
    def test_exact_fake_receipts_and_failures(self):
        a={"phase":"first","pid":101,"window":11,"processStart":"100","profile":"/private/profile","exe":"/private/bin","exeSha256":"abc","package":{"sha256":m.SHA,"version":"0.15.111","signatureVerified":True}}
        b={**a,"phase":"restored","pid":202,"window":22,"processStart":"200"}
        g={"head":"abc"};d={"primary":101,"child":303,"exit":0,"sameProfile":True,"onlyPrimary":True,"onlyPrimaryWindow":True,"duplicateGroupAbsent":True,"primaryIdentityUnchanged":True}
        es=[{"pid":p["pid"],"window":p["window"],"exit":0,"nativeClose":"Alt+F4","forcedTermination":False,"pidAbsent":True,"processGroupAbsent":True,"windowAbsent":True,"exactExecutableAbsent":True} for p in (a,b)]
        fixture=[a,b,g,copy.deepcopy(g),d,es]
        self.assertTrue(m.identity_ok(*fixture))
        for i,k,v in ((1,"pid",101),(1,"processStart","100"),(1,"profile","foreign"),(1,"exeSha256","different"),(3,"head","other"),(4,"child",202),(4,"onlyPrimaryWindow",False),(4,"duplicateGroupAbsent",False),(4,"exit",1)):
            x=copy.deepcopy(fixture);x[i][k]=v
            with self.subTest(i=i,k=k):self.assertFalse(m.identity_ok(*x))
        for k,v in (("forcedTermination",True),("exit",False),("exit",1),("nativeClose","SIGTERM"),("window",99),("processGroupAbsent",False),("pidAbsent",False),("exactExecutableAbsent",False)):
            x=copy.deepcopy(fixture);x[-1][1][k]=v;self.assertFalse(m.identity_ok(*x))
    def test_real_synthetic_git_observation_and_no_precreated_registration(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=pathlib.Path(tmp);repo=base/"FixtureRepo";profile=base/"profile";profile.mkdir()
            s={k:False for k in ("closeToTray","analyticsEnabled","recordReplay","autoFetch","autoCheckUpdates")};s["recentRepos"]=[]
            (profile/"settings.json").write_text(json.dumps({"settings":s}))
            self.assertEqual(m.settings(profile,repo,False),s)
            with self.assertRaises(RuntimeError):m.settings(profile,repo,True)
            repo.mkdir()
            def git(*args):subprocess.run(["git","-C",str(repo),*args],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
            git("init","-b","main");git("config","user.name","Synthetic");git("config","user.email","test@example.invalid");git("config","commit.gpgsign","false")
            (repo/"README.md").write_text("# FixtureRepo\n");git("add","README.md");git("commit","-m","Initial commit")
            before=m.snapshot(repo);self.assertEqual(before["history"],"1");self.assertEqual(before["status"],"")
            s["recentRepos"]=[{"path":str(repo),"name":"FixtureRepo"}]
            (profile/"settings.json").write_text(json.dumps({"settings":s}))
            self.assertEqual(m.settings(profile,repo,True),s)
            with self.assertRaises(RuntimeError):m.settings(profile,repo,False)
            s["recentRepos"]*=2;(profile/"settings.json").write_text(json.dumps({"settings":s}))
            with self.assertRaises(RuntimeError):m.settings(profile,repo,True)
            (repo/"README.md").write_text("changed\n")
            with self.assertRaises(RuntimeError):m.snapshot(repo)
    def test_scope_and_workflow_no_repeat(self):
        scope.validate_delta(list(scope.FILES))
        for paths in (list(scope.FILES)+["src/App.tsx"],list(scope.FILES)[:-1],list(scope.FILES)+[next(iter(scope.FILES))]):
            with self.assertRaises(ValueError):scope.validate_delta(paths)
        w=(HERE.parent/".github/workflows/e2e-regression.yml").read_text()
        self.assertEqual(w.count("scenario: core-open-restart"),1)
        self.assertIn("scenario: core-open-restart, caseFile: e2e-packaged-linux-open-restart.py, axScenario: core-open-restart",w)
        self.assertIn("signed-package-consumer-macos:\n    if: ${{ false }}",w)
        self.assertIn("signed-package-consumer-windows:\n    if: ${{ false }}",w)
        self.assertIn("download-prior ${{ matrix.platform }}",w)
        self.assertNotIn("tauri build",w)
        shell=(HERE/"e2e-packaged-linux-ui.sh").read_text();self.assertIn('if test "$GE_UI_CASE" != core-open-restart; then',shell)
        subprocess.run(["bash","-n",str(HERE/"e2e-packaged-linux-ui.sh")],check=True)
if __name__=="__main__":unittest.main()
