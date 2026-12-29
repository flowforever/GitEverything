"""Offline disposable Git fixture transitions; no native UI or admission."""
import copy,hashlib,json,importlib.util,pathlib,tempfile,unittest,uuid,contextlib,io,types
from unittest.mock import patch
P=pathlib.Path;rootdir=P(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("sync",rootdir/"e2e-signed-windows-git-sync.py");m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
    def fixture(self):
        temp=tempfile.TemporaryDirectory();self.addCleanup(temp.cleanup)
        root=P(temp.name).resolve()/("ge-signed-win-ui-"+uuid.uuid4().hex);root.mkdir()
        repo=root/"FixtureRepo";repo.mkdir();m.git(repo,"init","-b","main")
        (repo/m.FILE).write_bytes(m.BASE)
        m.git(repo,"config","core.autocrlf","false");m.git(repo,"add","--",m.FILE)
        m.git(repo,"-c","user.name=Fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","-m","fixture baseline")
        base=m.setup(root);return root,repo,base
    def phases(self):
        root,repo,base=self.fixture();a=m.seed(root,"incoming",base)
        m.git(repo,"fetch","origin");b=m.snapshot(root);m.phase_verify("fetched",a,b)
        m.git(repo,"merge","--ff-only","origin/main");c=m.snapshot(root);m.phase_verify("pulled",b,c)
        d=m.seed(root,"outgoing",c)
        m.git(repo,"push","origin","main");e=m.snapshot(root);m.phase_verify("pushed",d,e)
        f=m.seed(root,"conflict",e)
        m.git(repo,"fetch","origin");g=m.snapshot(root);m.phase_verify("conflict-fetched",f,g)
        m.phase_verify("cancelled",g,g);m.phase_verify("post-exit",g,g)
        return base,a,b,c,d,e,f,g
    def test_actual_disposable_git_positive_all_phases(self):
        base,a,b,c,d,e,f,g=self.phases()
        self.assertEqual(g["repo"]["status"]," M "+m.FILE)
        # CLI is fixture test only, not native product evidence.
        for phase,previous,current in (("fetched",a,b),("pulled",b,c),("pushed",d,e),("cancelled",g,g)):
            for edit in ({"working":{}},{"tree":"1"*40},{"head":"0"*40},{"index":{}},{"refs":{}},{"status":"?? foreign"}):
                bad=copy.deepcopy(current);bad["repo"].update(edit)
                with self.subTest(phase=phase,edit=edit),self.assertRaises(ValueError):m.phase_verify(phase,previous,bad)
        for phase,previous,current in (("fetched",a,b),("pushed",d,e),("cancelled",g,g)):
            bad=copy.deepcopy(current);bad["bare"]["refs"]={"refs/heads/foreign":"0"*40}
            with self.assertRaises(ValueError):m.phase_verify(phase,previous,bad)
    def test_cli_seed_check_utf8_receipts_with_and_without_bom(self):
        # Exercise the real run_main receipt read/JSON/seed/check paths. Only
        # the hosted environment identity is simulated for this offline fixture.
        for encoding in ("utf-8","utf-8-sig"):
            with self.subTest(encoding=encoding):
                root,repo,base=self.fixture()
                before=root/"before.json"
                before.write_text(json.dumps(base),encoding=encoding)
                fake_os=types.SimpleNamespace(name="nt",devnull=m.os.devnull,environ={**m.os.environ,"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","GE_SIGNED_NATIVE_UI":"core-git-local-sync","GITHUB_REF":"refs/heads/test/e2e-signed-windows-git-sync","RUNNER_TEMP":str(root.parent)})
                def cli(action,phase):
                    out=io.StringIO()
                    with patch.object(m,"os",fake_os),patch.object(m,"sys",types.SimpleNamespace(argv=["oracle",action,str(root),phase,str(before)])),contextlib.redirect_stdout(out):
                        m.run_main()
                    return json.loads(out.getvalue())
                incoming=cli("seed","incoming")
                before.write_text(json.dumps(incoming),encoding=encoding)
                m.git(repo,"fetch","origin")
                fetched=cli("check","fetched")
                self.assertEqual(fetched,m.snapshot(root))
                before.write_bytes(b"not valid JSON")
                with self.assertRaises(json.JSONDecodeError):cli("seed","outgoing")
                self.assertEqual(m.snapshot(root),fetched)
    def test_receipt_exact_proof_and_negatives(self):
        states=self.phases()
        registered="D:\\runner\\ge-signed-win-ui-"+("a"*32)+"\\FixtureRepo"
        for row in states: row["remoteUri"]="file:///D:/runner/ge-signed-win-ui-"+("a"*32)+"/FixtureRemote.git"
        rp=m.proof_module()
        spec=importlib.util.spec_from_file_location("raw",rootdir/"e2e-signed-winmac-open-restart-proof.test.py");f=importlib.util.module_from_spec(spec);spec.loader.exec_module(f)
        with tempfile.TemporaryDirectory() as td:
            out=P(td).resolve()
            def write(name,row):(out/name).write_text(json.dumps(row))
            for phase,row in zip(m.PHASES[:-2],states):write("sync-"+phase+".json",row)
            write("sync-cancelled.json",states[-1]);write("sync-setup.json",states[0])
            slot=rp.SLOTS["windows"];prod=rp.PRODUCERS["windows"]
            rt={"pid":100,"window":900,"platform":"windows","version":"0.15.111","packageUnchanged":True,"webviewDescendantIds":[100,101],"sourceAssetSha256":slot[2][7:],"exe":registered.rsplit("\\",1)[0]+"\\installed\\gitdesktop-flowforever.exe","exeSha256":"a"*64,"start":"2026-12-29T00:00:00Z","profile":r"C:\Users\runneradmin\AppData\Roaming\io.github.flowforever.gitdesktop"}
            png=f.png_fixture();sha=hashlib.sha256(png).hexdigest()
            selected={"id":rp.ids(registered,"windows")["tab"],"role":"ControlType.TabItem","uiaPid":101,"runtimeId":[1,2],"pid":100,"window":900,"selected":True,"foregroundOwned":True,"nativeAccessibility":True,"screenshot":"sync-start-selected.png","screenshotSha256":sha,"bounds":[40,40,200,48]}
            (out/selected["screenshot"]).write_bytes(png)
            write("sync-actual-ingress.json",{"runtime":rt,"registered":registered,"selected":selected,"baselineAdmission":False,"nativeShellVerb":'\"'+rt["exe"]+'\" --open-folder "%1\\."'})
            package={"platform":"windows","version":"0.15.111","releaseCommit":rp.BASE,"asset":{"name":slot[0],"bytes":slot[1],"digest":slot[2]},"producer":dict(zip(("jobId","artifactId","metadataSize","sha256"),prod))}
            write("native-ui-package-proof.json",package)
            sample=f.Guard().roster_fixture(out)[0]
            phases=["fetched","pulled","tools","pushed","conflict-fetched","dirty-pull","cancelled"]
            selection={}
            for phase in phases:
                previous={"pushed":"tools","cancelled":"dirty-pull"}.get(phase)
                tab=selection[previous]["selected"] if previous else {**selected,"screenshot":"sync-"+phase+"-before-selected.png"}
                (out/tab["screenshot"]).write_bytes(png)
                selection[phase]={"registered":registered,"previousPhase":previous,"selected":tab}
                write("sync-"+phase+"-selection.json",selection[phase])
            rows=[{**sample,"stage":"sync-"+p+"-owner"} for p in phases]+[{**sample,"stage":"first-normal-close"}]
            (out/"restart-window-rosters.jsonl").write_text("".join(json.dumps(x)+"\n" for x in rows))
            def ctrl(name,role,id):return {"pid":100,"window":900,"uiaPid":101,"name":name,"role":"ControlType."+role,"runtimeId":[1,id],"bounds":[50,50,100,100],"enabled":True}
            def anc(name,role,id):return {"name":name,"role":"ControlType."+role,"uiaPid":101,"runtimeId":[2,id],"bounds":[40,40,150,150]}
            sync=[anc("Sync actions","Group",10)];push=[anc("Sync","Group",11),anc("Repository tools","Menu",12)];dialog=[anc("Stash your changes and pull?","Pane",13)]
            pull="Pull — 1 commit to pull from origin/main"
            locs={}
            for i,(phase,label,role,ancestry) in enumerate((("fetched","Fetch","Button",sync),("pulled",pull,"Button",sync),("pushed","Push","MenuItem",push),("conflict-fetched","Fetch","Button",sync),("dirty-pull",pull,"Button",sync),("cancelled","Cancel","Button",dialog)),20):
                loc={"control":ctrl(label,role,i),"ancestry":ancestry};locs[phase]=loc
                write("sync-"+phase+"-locator.json",loc);write("sync-"+phase+"-action.json",{**loc,"operation":"InvokePattern","once":True,"noFallback":True})
            tools=ctrl("Repository tools","Button",30)
            write("sync-tools-action.json",{"control":tools,"afterControl":tools,"operation":"ExpandCollapsePattern","beforeState":"Collapsed","afterState":"Expanded","pushControl":locs["pushed"]["control"],"pushAncestry":push,"once":True,"noFallback":True})
            protection={"offer":ctrl("Stash and reapply","Button",31),"cancel":locs["cancelled"]["control"],"ancestry":dialog,"gitBeforeConsent":states[-1]}
            write("sync-protection-dialog.json",protection)
            for phase in ("fetched","pulled","pushed","protection","cancelled"):
                file="sync-"+phase+".png";(out/file).write_bytes(png);write("sync-"+phase+"-screenshot.json",{"pid":100,"hwnd":900,"file":file,"sha256":sha})
            write("sync-exit.json",{"runtime":rt,"actualPostExitGit":states[-1],"signedPackageUnchanged":True,"baselineAdmission":False,"exit":{"exitCode":0,"pid":100,"window":900,"normalRequest":"CloseMainWindow","forcedTermination":False,"exactPidAbsent":True,"exactWindowAbsent":True,"ownedInstanceAbsent":True}})
            write("sync-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"baselineAdmission":False})
            result=m.verify_receipts(out);self.assertTrue(result["fileRemoteFetchPullPushExactRefs"]);self.assertTrue(result["cancelDirtyProtectionNoWrite"]);self.assertFalse(result["baselineAdmission"])
            for name,field,val in (("sync-protection-dialog.json","gitBeforeConsent",states[0]),("sync-tools-action.json","operation","InvokePattern"),("sync-fetched-action.json","once",False),("sync-pushed-locator.json","ancestry",sync),("native-ui-package-proof.json","asset",{}),("sync-cleanup.json","forcedCleanup",True),("sync-tools-selection.json","registered","foreign"),("sync-pushed-selection.json","previousPhase","fetched"),("sync-fetched-selection.json","selected",{**selection["fetched"]["selected"],"bounds":[-1,0,10,20]}),("sync-pushed-locator.json","ancestry",push+[anc("Sync","Group",99)]),("sync-protection-dialog.json","ancestry",[{**dialog[0],"bounds":[70,70,90,90]}]),("sync-actual-ingress.json","nativeShellVerb","foreign")):
                original=json.loads((out/name).read_text());write(name,{**original,field:val})
                with self.subTest(name=name,field=field),self.assertRaises(ValueError):m.verify_receipts(out)
                write(name,original)
    def test_foreign_remote_alias_and_file_refuse(self):
        root,repo,base=self.fixture()
        m.git(repo,"remote","set-url","--push","origin","https://example.invalid/no")
        with self.assertRaises(ValueError):m.snapshot(root)
        with self.assertRaises(ValueError):m.seed(root,"incoming",base)
        m.git(repo,"remote","set-url","--push","origin",(root/"FixtureRemote.git").as_uri())
        (repo/"foreign.txt").write_bytes(b"foreign")
        with self.assertRaises(ValueError):m.snapshot(root)
if __name__=="__main__":unittest.main(verbosity=2)
