import copy,importlib.util,json,pathlib,subprocess,tempfile,unittest,os
HERE=pathlib.Path(__file__).parent
def load(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+".py"));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=load("e2e-packaged-linux-open-restart");scope=load("e2e-packaged-linux-open-restart-scope")
class Tests(unittest.TestCase):
    def test_exact_fake_receipts_and_failures(self):
        a={"phase":"first","pid":101,"window":11,"processStart":"100","driverProcessPid":404,"driverProcessStart":"90","profile":"/private/profile","exe":"/private/bin","exeSha256":"abc","package":{"sha256":m.SHA,"version":"0.15.111","signatureVerified":True}}
        b={**a,"phase":"restored","pid":202,"window":22,"processStart":"200","driverProcessPid":505,"driverProcessStart":"190"}
        g={"head":"abc"};d={"primary":101,"child":303,"exit":0,"sameProfile":True,"onlyPrimary":True,"onlyPrimaryWindow":True,"duplicateGroupAbsent":True,"primaryIdentityUnchanged":True}
        es=[{"pid":p["pid"],"window":p["window"],"exit":0,"nativeClose":"Alt+F4","forcedTermination":False,"pidAbsent":True,"processGroupAbsent":True,"windowAbsent":True,"exactExecutableAbsent":True} for p in (a,b)]
        fixture=[a,b,g,copy.deepcopy(g),d,es]
        self.assertTrue(m.identity_ok(*fixture))
        for i,k,v in ((1,"pid",101),(1,"processStart","100"),(1,"driverProcessPid",404),(1,"driverProcessStart","90"),(1,"profile","foreign"),(1,"exeSha256","different"),(3,"head","other"),(4,"child",202),(4,"onlyPrimaryWindow",False),(4,"duplicateGroupAbsent",False),(4,"exit",1)):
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
    def test_only_owned_synthetic_evidence_permissions(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=pathlib.Path(tmp);e=base/"evidence";e.mkdir();p=base/"profile";p.mkdir(mode=0o700)
            secret=p/"settings.json";secret.write_text("synthetic");secret.chmod(0o600)
            first=e/"first";first.mkdir(mode=0o700);raw=first/"runtime.json";raw.write_text("fixture");raw.chmod(0o600)
            m.make_phase_evidence_readable(e,"first")
            self.assertEqual(first.stat().st_mode&0o777,0o755);self.assertEqual(raw.stat().st_mode&0o777,0o644)
            self.assertEqual(p.stat().st_mode&0o777,0o700);self.assertEqual(secret.stat().st_mode&0o777,0o600)
            (first/"link").symlink_to(secret)
            with self.assertRaises(RuntimeError):m.make_phase_evidence_readable(e,"first")
            self.assertEqual(secret.stat().st_mode&0o777,0o600);(first/"link").unlink()
            os.link(secret,first/"hardlink")
            with self.assertRaises(RuntimeError):m.make_phase_evidence_readable(e,"first")
            self.assertEqual(secret.stat().st_mode&0o777,0o600)
            with self.assertRaises(RuntimeError):m.make_phase_evidence_readable(e,"../profile")
    def test_exact_first_receipt_chain_and_tamper_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=pathlib.Path(tmp);root=base/"fixture";root.mkdir();repo=root/"FixtureRepo";profile=root/"profile"
            e=base/"evidence";e.mkdir();first=e/"first";first.mkdir();shot=first/"close.png";shot.write_bytes(b"synthetic screenshot")
            exe=str(root/"release/squashfs-root/bin");f={"phase":"first","pid":101,"pgid":101,"window":11,"processStart":"100","driverProcessPid":404,"driverProcessStart":"90","profile":str(profile),"exe":exe,"exeSha256":"abc","package":{"sha256":m.SHA,"version":"0.15.111","signatureVerified":True}}
            g={"root":str(repo),"common":str(repo/".git"),"head":"abc"}
            d={"primary":101,"child":303,"exit":0,"sameProfile":True,"onlyPrimary":True,"onlyPrimaryWindow":True,"duplicateGroupAbsent":True,"primaryIdentityUnchanged":True}
            x={"pid":101,"window":11,"exit":0,"nativeClose":"Alt+F4","forcedTermination":False,"pidAbsent":True,"processGroupAbsent":True,"windowAbsent":True,"exactExecutableAbsent":True}
            c={k:f[k] for k in ("pid","window","exe","exeSha256","processStart")};c.update(nativeClose="Alt+F4",foregroundOwned=True,forcedTermination=False,screenshot=shot.name,screenshotSha256=m.digest(shot))
            rows={"pid":101,"window":11,"binaryPath":exe,"result":"observed-passed-subcheck","details":{"git":g,"freshRegistration":True,"AXObservations":[{"screenshot":shot.name,"screenshotSha256":m.digest(shot),"ocrFallback":False}]}}
            files={"initial-empty.json":{"root":str(root),"profile":str(profile),"repo":str(repo),"registration":[],"repoAbsent":True},"first/runtime.json":f,"first/close-request.json":c,"first/external-checks.jsonl":rows,"first-checkout.json":{"git":g,"registered":str(repo),"selectedRepo":True},"duplicate.json":d,"first-exit.json":x}
            def write_files():
                for name,value in files.items():(e/name).write_text(json.dumps(value)+"\n")
                (e/"first-complete.json").write_text(json.dumps({"root":str(root),"repo":str(repo),"profile":str(profile),"files":m.first_chain(e)}))
            write_files();self.assertEqual(m.verify_first_chain(e,root,repo,profile),(f,g,d,x))
            (e/"first-exit.json").write_text("{}")
            with self.assertRaises(RuntimeError):m.verify_first_chain(e,root,repo,profile)
            for name,key,value in (("first/runtime.json","profile","foreign"),("first-checkout.json","registered","foreign"),("duplicate.json","onlyPrimary",False),("first-exit.json","forcedTermination",True),("first/close-request.json","foregroundOwned",False)):
                old=files[name][key];files[name][key]=value;write_files()
                with self.subTest(name=name,key=key):
                    with self.assertRaises(RuntimeError):m.verify_first_chain(e,root,repo,profile)
                files[name][key]=old
            write_files();shot.write_bytes(b"tampered")
            with self.assertRaises(RuntimeError):m.verify_first_chain(e,root,repo,profile)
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
        self.assertIn("python3 /case.py --first\n    python3 /case.py --restored",shell)
        subprocess.run(["bash","-n",str(HERE/"e2e-packaged-linux-ui.sh")],check=True)
if __name__=="__main__":unittest.main()
