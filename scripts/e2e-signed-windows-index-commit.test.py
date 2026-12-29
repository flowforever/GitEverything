"""Offline actual disposable Git oracle tests; no Windows UI, no admission."""
import copy,hashlib,importlib.util,json,pathlib,shutil,subprocess,tempfile,unittest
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
        self.assertEqual(git("rev-parse","HEAD^^"),"95edcb7bc5f69e87f2b2d4ac5c6bdf0460b1e875")
        self.assertEqual(git("rev-parse","HEAD^^{tree}"),"098a8fe16582f41fdc378f6616d639aa84b269fc")
        self.assertEqual(set(git("diff","--name-only","HEAD^^","HEAD^").splitlines()),{"scripts/e2e-packaged-windows-ui.ps1","scripts/e2e-signed-windows-index-commit.ps1","scripts/e2e-signed-windows-index-commit.py","scripts/e2e-signed-windows-index-commit.test.py"})
        self.assertEqual(git("rev-parse","HEAD^^:.github/workflows/e2e-regression.yml"),git("rev-parse","HEAD^:.github/workflows/e2e-regression.yml"))
        self.assertEqual(git("rev-parse","HEAD^^:scripts/e2e-packaged-pilot-dispatch.py"),git("rev-parse","HEAD^:scripts/e2e-packaged-pilot-dispatch.py"))
        source=(ROOT/"e2e-signed-windows-index-commit.ps1").read_text()
        self.assertLess(source.index("$baseline=Index-Oracle baseline"),source.index("$runtime=Restart-Launch 'first'"))
        _,_,rows=self.fixture()
        m.validate_baseline(rows[0])
        with self.assertRaises(ValueError):m.validate_baseline(rows[1])
    def test_receipt_owner_rosters_selected_and_asset_negative(self):
        _,_,states=self.fixture()
        with tempfile.TemporaryDirectory() as td:
            out=pathlib.Path(td).resolve()
            def write(name,row):(out/name).write_text(json.dumps(row),encoding="utf8")
            for phase,row in zip(("baseline","staged","unstaged","restaged","draft","committed"),states):write("index-"+phase+".json",row)
            registered="D:\\runner\\ge-signed-win-ui-"+("a"*32)+"\\FixtureRepo"
            slot=m.restartproof.SLOTS["windows"];prod=m.restartproof.PRODUCERS["windows"]
            rt={"pid":100,"window":900,"platform":"windows","version":"0.15.111","packageUnchanged":True,"webviewDescendantIds":[100,101],"sourceAssetSha256":slot[2][7:]}
            spec=importlib.util.spec_from_file_location("rawfixtures",ROOT/"e2e-signed-winmac-open-restart-proof.test.py");f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)
            sample=f.Guard().roster_fixture(out)[0]
            phases=["staged","unstaged","restaged","title","committed"]
            rosters=[{**sample,"stage":"index-"+phase+"-owner"} for phase in phases]+[{**sample,"stage":"first-normal-close"}]
            def roster_write(rows):(out/"restart-window-rosters.jsonl").write_text("".join(json.dumps(x)+"\n" for x in rows))
            roster_write(rosters)
            png=f.png_fixture();sha=hashlib.sha256(png).hexdigest()
            selected={"id":m.restartproof.ids(registered,"windows")["tab"],"role":"ControlType.TabItem","uiaPid":101,"runtimeId":[1,2],"pid":100,"window":900,"selected":True,"foregroundOwned":True,"nativeAccessibility":True,"screenshot":"index-start-selected.png","screenshotSha256":sha}
            (out/selected["screenshot"]).write_bytes(png)
            ingress={"runtime":rt,"registered":registered,"selected":selected,"baselineAdmission":False};write("index-actual-ingress.json",ingress)
            package={"platform":"windows","version":"0.15.111","releaseCommit":m.restartproof.BASE,"asset":{"name":slot[0],"bytes":slot[1],"digest":slot[2]},"producer":{"jobId":prod[0],"artifactId":prod[1],"metadataSize":prod[2],"sha256":prod[3]}}
            write("native-ui-package-proof.json",package)
            for phase,label in (("staged","Stage all"),("unstaged","Unstage all"),("restaged","Stage all"),("title","Commit title"),("committed","Commit (1) to main")):
                loc={"name":label,"role":"ControlType.Edit" if phase=="title" else "ControlType.Button","pid":100,"window":900,"uiaPid":101,"runtimeId":[1,2],"bounds":[50,50,100,100],"enabled":True}
                write("index-"+phase+"-locator.json",loc)
                action={"control":loc,"operation":"focused-native-text" if phase=="title" else "InvokePattern","once":True,"noFallback":True}
                if phase=="title":action["value"]=m.MESSAGE
                write("index-"+phase+"-action.json",action)
            for phase in ("staged","unstaged","draft","committed"):
                file="index-"+phase+".png";(out/file).write_bytes(png);write("index-"+phase+"-screenshot.json",{"pid":100,"hwnd":900,"file":file,"sha256":sha})
            write("index-exit.json",{"runtime":rt,"actualPostExitGit":states[-1],"signedPackageUnchanged":True,"exit":{"exitCode":0,"pid":100,"window":900,"normalRequest":"CloseMainWindow","forcedTermination":False,"exactPidAbsent":True,"exactWindowAbsent":True,"ownedInstanceAbsent":True}})
            write("index-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"baselineAdmission":False})
            self.assertFalse(m.verify_receipts(out)["baselineAdmission"])
            for bad in (rosters[:-1],[{**rosters[0],"stage":"foreign"},*rosters[1:]],[{**rosters[0],"possibleOnscreen":[900,901]},*rosters[1:]],[{**rosters[0],"pid":999},*rosters[1:]]):
                roster_write(bad)
                with self.assertRaises(ValueError):m.verify_receipts(out)
            roster_write(rosters)
            write("index-actual-ingress.json",{**ingress,"selected":{**selected,"id":"work-tab-foreign"}})
            with self.assertRaises(ValueError):m.verify_receipts(out)
            write("index-actual-ingress.json",ingress)
            write("native-ui-package-proof.json",{**package,"asset":{**package["asset"],"digest":"sha256:"+"0"*64}})
            with self.assertRaises(ValueError):m.verify_receipts(out)
            write("native-ui-package-proof.json",package)
            self.assertFalse(m.verify_receipts(out)["baselineAdmission"])
    def test_dedicated_current_dispatch_historical_producer_disjoint(self):
        def load(name,file):
            spec=importlib.util.spec_from_file_location(name,ROOT/file);d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d);return d
        d=load("dispatch","e2e-packaged-pilot-dispatch.py");pkg=load("pkg","e2e-packaged-pilot-artifacts.py")
        A="a"*40;B="b"*40
        env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GITHUB_REPOSITORY":d.REPO,"GITHUB_REPOSITORY_ID":str(d.REPO_ID),"GITHUB_EVENT_NAME":"workflow_dispatch","GITHUB_REF":d.REF,"GITHUB_REF_NAME":d.BRANCH,"GITHUB_REF_TYPE":"branch","GITHUB_WORKFLOW_REF":d.REPO+"/"+d.WORKFLOW+"@"+d.REF,"GITHUB_SHA":A,"GITHUB_WORKFLOW_SHA":A,"GITHUB_RUN_ID":"100","GITHUB_RUN_ATTEMPT":"1"}
        event={"ref":d.BRANCH,"repository":{"id":d.REPO_ID,"full_name":d.REPO},"inputs":{"profile":"daily"}}
        ctx=d.exact_dispatch(event,env)
        self.assertEqual(ctx["ref"],"refs/heads/test/e2e-signed-windows-git-core")
        for k,v in (("GITHUB_REF",d.HISTORICAL_REF),("GITHUB_REF_NAME",d.HISTORICAL_BRANCH),("GITHUB_WORKFLOW_REF",d.REPO+"/"+d.WORKFLOW+"@"+d.HISTORICAL_REF),("GITHUB_WORKFLOW_SHA",B)):
            with self.assertRaises(ValueError):d.exact_dispatch(event,{**env,k:v})
        prior=d.PRIOR_CONTEXT
        self.assertEqual(prior,pkg.PRIOR_CONTEXT)
        self.assertEqual(prior["ref"],"refs/heads/test/e2e-signed-package-pilot")
        self.assertEqual(pkg.PRIOR_PINS["windows"],{"jobId":161099105479,"artifactId":17971993640,"sha256":"b8f6f39979b09aacf7b6712339407bc8b27752ab1bdc99f6c82e50e8f80f8af1","metadataSize":41310084})
        run={"id":prior["run"],"run_attempt":1,"repository":{"id":d.REPO_ID},"event":"workflow_dispatch","head_branch":d.HISTORICAL_BRANCH,"path":d.WORKFLOW,"head_sha":prior["source"]}
        commit={"sha":prior["source"],"tree":{"sha":d.PRIOR_TREE}}
        d.validate_prior_dispatch_run(run,commit,prior,d.PRIOR_TREE)
        for bad in ({**prior,"ref":d.REF},{**prior,"run":100},{**prior,"source":A},{**prior,"attempt":2}):
            with self.assertRaises(ValueError):d.validate_prior_dispatch_run(run,commit,bad,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_dispatch_run(run,commit,prior,d.PRIOR_TREE)
        with self.assertRaises(ValueError):d.validate_prior_dispatch_run(run,commit,ctx,B)
    def test_regular_hash_guard_does_not_follow_aliases(self):
        spec=importlib.util.spec_from_file_location("scope",ROOT/"e2e-signed-windows-index-commit-scope.py");scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
        with tempfile.TemporaryDirectory() as t:
            root=pathlib.Path(t).resolve();p=root/"file";p.write_bytes(b"reviewed")
            self.assertEqual(scope.regular(root,"file"),b"reviewed")
            link=root/"alias";__import__("os").link(p,link)
            with self.assertRaises(ValueError):scope.regular(root,"file")
            link.unlink();p.unlink();link.write_bytes(b"x");p.symlink_to(link)
            with self.assertRaises(ValueError):scope.regular(root,"file")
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
