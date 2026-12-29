"""Synthetic offline receipt-policy tests; never executes native/production app."""
import base64, hashlib, importlib.util, json, os, pathlib, random, shutil, struct, subprocess, tempfile, unittest, zlib
P=pathlib.Path
spec=importlib.util.spec_from_file_location("proof",P(__file__).with_name("e2e-signed-winmac-open-restart-proof.py"))
p=importlib.util.module_from_spec(spec);spec.loader.exec_module(p)
def write(path,obj):path.write_text(json.dumps(obj),encoding="utf8")
def chunk(kind,data):return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
def png_fixture():
    # Pure bytes solely for validating the offline receipt guard. Not an
    # observed app screenshot, never emitted as hosted UI evidence.
    w,h=320,240;r=random.Random(0)
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,0,0,0,0))+chunk(b"IDAT",zlib.compress(b"".join(b"\0"+r.randbytes(w) for _ in range(h))))+chunk(b"IEND",b"")
class Guard(unittest.TestCase):
    def fixture(self,root,platform):
        windows=platform=="windows";repo="C:\\runner\\ge-signed-win-ui-fresh\\FixtureRepo" if windows else "/private/tmp/ge-signed-mac-delivery.abcdefgh/FixtureRepo";profile="private-profile-fixture"
        name,size,sha=p.SLOTS[platform]
        assets=[{"platform":platform,"payloadSignatureVerified":True,"trustedCommentSignatureVerified":True}]
        sig={"platform":platform,"outcome":"subchecks-passed","sourceSha":"1"*40,"sourceTree":"2"*40,"githubRunId":"999","githubRunAttempt":1,"sourceIdentity":{"productEquivalent":True,"baselineSha":p.BASE,"nonTestChanges":[]},"platformsVerified":[platform],"releases":[{"version":"0.15.110","assets":assets},{"version":p.VERSION,"assets":assets}]}
        write(root/"updater-signature-verification.json",sig)
        producer=dict(zip(("jobId","artifactId","metadataSize","sha256"),p.PRODUCERS[platform]))
        producer.update({"conclusion":"success","jobName":f"NON-ADMISSION signed package producer ({platform})","artifactName":f"nonadmission-signed-package-input-52100149088-attempt-1-{platform}"})
        context={"source":"1"*40,"run":999,"attempt":1}
        write(root/"native-ui-package-proof.json",{"platform":platform,"version":p.VERSION,"releaseCommit":p.BASE,"asset":{"name":name,"bytes":size,"digest":sha},"signatureProofSha256":p.digest(root/"updater-signature-verification.json"),"sourceTree":"2"*40,"context":context,"producer":producer})
        write(root/"transfer-manifest.json",{"platform":platform,"context":p.PRIOR_CONTEXT,"tree":p.PRIOR_TREE,"producerJobId":producer["jobId"],"files":{p.VERSION+"/"+name:{"size":size,"sha256":sha[7:]}}})
        write(root/"producer-signature-verification.json",{"fixture":"prior signature"})
        write(root/"producer-source-identity.json",{"fixture":"prior source"})
        write(root/"producer-artifact-provenance.json",{"producer":producer,"platform":platform,"context":context,"tree":"2"*40,"producerContext":p.PRIOR_CONTEXT,"producerTree":p.PRIOR_TREE,"reusePolicy":"immutable-published-release-prior-producer-v1","caseResultsReused":False,"consumerSignatureReverified":True,"manifestSha256":p.digest(root/"transfer-manifest.json"),"producerSignatureProofSha256":p.digest(root/"producer-signature-verification.json"),"producerSourceIdentitySha256":p.digest(root/"producer-source-identity.json"),"consumerSignatureProofSha256":p.digest(root/"updater-signature-verification.json")})
        write(root/"restart-initial.json",{"repo":repo,"profile":profile,"registration":[],"profileAbsentBefore":True,"nativeEntry":"shell-open-folder" if windows else "create-repo-dialog","noAccount":True})
        ids=p.ids(repo,platform)
        g={"root":repo,"common":repo+("/.git" if not windows else "\\.git"),"head":"a"*40,"tree":"b"*40,"branch":"main","status":"","remotes":"","history":"1","refs":"refs/heads/main "+"a"*40,"index":"100644 "+"c"*40+" 0\tREADME.md","trackedSha256":"d"*64}
        for i,phase in enumerate(("first","restored")):
            shot=root/(phase+"-selected.png");shot.write_bytes(png_fixture())
            w={"platform":platform,"pid":100+i,"window":900+i,"start":str(10+i),"exe":"/private/binary","exeSha256":"c"*64,"version":p.VERSION,"profile":profile,"sourceAssetSha256":sha[7:],"packageUnchanged":True}
            sel={"pid":w["pid"],"window":w["window"],"id":ids["tab"],"selected":True,"foregroundOwned":True,"nativeAccessibility":True,"role":"ControlType.TabItem" if windows else "AXRadioButton","screenshot":shot.name,"screenshotSha256":p.digest(shot)}
            ex={"pid":w["pid"],"window":w["window"],"normalRequest":"CloseMainWindow" if windows else "targeted native Cmd+Q","exitCode":0,"exactPidAbsent":True,"exactWindowAbsent":True,"ownedInstanceAbsent":True,"forcedTermination":False}
            row={"phase":phase,"repo":repo,"registered":repo,"runtime":w,"selected":sel,"exit":ex,"git":g,"exactOneRegistration":True}
            if i:row.update({"reopenedFromPersistedGrid":True,"noArgumentLaunch":True,"gridId":ids["grid"]})
            write(root/("restart-"+phase+".json"),row)
        write(root/"restart-duplicate.json",{"primaryPid":100,"duplicatePid":102,"exitCode":0,"observations":1,"sameProfile":True,"onlyPrimaryWindow":True,"primaryIdentityUnchanged":True,"duplicateAbsent":True,"selectedAfterDuplicate":ids["tab"]})
        if windows:self.roster_fixture(root)
        write(root/"restart-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"signedAssetUnchanged":True,"gitUnchanged":True,"noFixtureAppRunning":True,"forcedCleanup":False})
    def roster_fixture(self,root):
        desktop={"left":0,"top":0,"right":1024,"bottom":768}
        screen={"left":21,"top":16,"right":998,"bottom":712}
        blank={"left":0,"top":0,"right":0,"bottom":0}
        outside={"left":1200,"top":100,"right":1550,"bottom":400}
        def win(pid,hwnd,classification,**kw):
            r={"hwnd":hwnd,"pid":pid,"stableOwner":True,"visibleStyle":True,"minimized":False,"fullKnown":True,"frameKnown":True,"clientKnown":True,"cloakKnown":True,"cloak":0,"ownerHwnd":0,"windowClass":"synthetic_fixture_class","title":"","titleKnown":True,"styleKnown":True,"exStyleKnown":True,"style":0,"exStyle":0,"full":screen.copy(),"frame":screen.copy(),"client":screen.copy(),"classification":classification}
            r.update(kw);return r
        def group(stage,pid,hwnd):
            if hwnd:
                rows=[win(pid,hwnd,"onscreen"),win(pid,hwnd+1000,"dwm-cloaked",cloak=1),win(pid,hwnd+2000,"empty-window",full=blank.copy(),client=blank.copy(),frameKnown=False),win(pid,hwnd+3000,"off-desktop",full=outside.copy(),frame=outside.copy()),win(pid,hwnd+4000,"minimized",minimized=True)]
            else:rows=[win(pid,7777,"hidden-style",visibleStyle=False)]
            return {"stage":stage,"pid":pid,"expectedHwnd":hwnd,"desktop":desktop.copy(),"windows":rows,"possibleOnscreen":[hwnd] if hwnd else []}
        rows=[group("pre-duplicate",100,900),group("duplicate-poll-primary",100,900),group("duplicate-poll-child",102,0),group("post-duplicate",100,900),group("first-normal-close",100,900),group("restored-normal-close",101,901)]
        self.write_rosters(root,rows);return rows
    def write_rosters(self,root,rows):
        (root/"restart-window-rosters.jsonl").write_text("".join(json.dumps(row)+"\n" for row in rows),encoding="utf8")
    def test_native_window_classification_conclusive_only(self):
        with tempfile.TemporaryDirectory() as t:
            root=P(t);rows=self.roster_fixture(root);desktop=rows[0]["desktop"];row=rows[0]["windows"][0]
            for actual in rows[0]["windows"]+rows[2]["windows"]:
                self.assertEqual(p.win_classify(actual,desktop),actual["classification"])
            for label,edits,expected in (
              ("unknown cloak",{"cloakKnown":False},"unknown"),
              ("invalid cloak",{"cloak":8},"unknown"),
              ("unstable hidden",{"visibleStyle":False,"stableOwner":False},"unknown"),
              ("unstable cloak",{"cloak":1,"stableOwner":False},"unknown"),
              ("not a title/class exception",{"windowClass":"TauriAuxiliary","ownerHwnd":1},"onscreen"),
              ("tiny real onscreen",{"full":{"left":10,"top":10,"right":11,"bottom":11},"frame":{"left":10,"top":10,"right":11,"bottom":11}},"onscreen"),
              ("conflicting frame",{"frame":{"left":1200,"top":10,"right":1201,"bottom":11}},"unknown"),
              ("missing frame",{"frameKnown":False},"unknown"),
              ("outside full but unknown frame",{"full":{"left":1200,"top":10,"right":1201,"bottom":11},"frameKnown":False},"unknown"),
              ("inverted empty rect",{"full":{"left":1,"top":1,"right":0,"bottom":0},"client":{"left":0,"top":0,"right":0,"bottom":0},"frameKnown":False},"unknown"),
              ("empty contradiction",{"full":{"left":0,"top":0,"right":0,"bottom":0},"client":{"left":0,"top":0,"right":0,"bottom":0}},"unknown"),
              ("negative desktop monitor",{"full":{"left":-999,"top":10,"right":-500,"bottom":500},"frame":{"left":-999,"top":10,"right":-500,"bottom":500}},"off-desktop"),
            ):
                with self.subTest(label=label):self.assertEqual(p.win_classify({**row,**edits},desktop),expected)
    def test_frozen_message_targets_and_single_bit_negatives(self):
        with tempfile.TemporaryDirectory() as t:
            root=P(t);self.fixture(root,"windows");rows=self.roster_fixture(root)
            small={"left":0,"top":0,"right":16,"bottom":16};blank={"left":0,"top":0,"right":0,"bottom":0}
            for i,(cls,title,kind) in enumerate((("Tao Thread Event Target","","tao-event-target"),("io.github.flowforever.gitdesktop-sic","io.github.flowforever.gitdesktop-siw","single-instance"))):
                base={**rows[0]["windows"][0],"hwnd":7000+i,"windowClass":cls,"title":title,"style":0x94000000,"exStyle":0x080800A0,"full":small,"frame":small,"client":blank,"classification":"proven-helper-"+kind}
                self.assertEqual(p.win_classify(base,rows[0]["desktop"]),base["classification"])
                for edit in ({"title":"wrong"},{"titleKnown":False},{"styleKnown":False},{"exStyleKnown":False},{"style":0x90000000},{"style":0x94000001},{"style":0x90000001},{"exStyle":0x080800A1},{"ownerHwnd":1},{"visibleStyle":False},{"minimized":True},{"cloak":1},{"stableOwner":False},{"frameKnown":False},{"client":small},{"full":blank},{"frame":blank}):
                    with self.subTest(edit=edit):self.assertEqual(p.win_classify({**base,**edit},rows[0]["desktop"]),"unknown")
                rows[0]["windows"].append(base)
            self.write_rosters(root,rows);p.verify(root)
            rows[0]["windows"].append({**base,"hwnd":8000})
            self.write_rosters(root,rows)
            with self.assertRaises(ValueError):p.verify(root)
    def actual_style_cases(self):
        fixture=P(__file__).resolve().parents[1]/"test/e2e/packaged/signed-windows-roster-245.raw.json"
        meta=json.loads(fixture.read_text())
        raw=base64.b64decode(meta["memberBase64"],validate=True)
        self.assertEqual((meta["artifactId"],meta["run"],meta["source"],meta["tree"]),(18096204629,52407187181,"290ce7b7b422b9bf7b32d0adc91079617db55158","04888f295610764652d2533ebf1e3381551479bc"))
        self.assertEqual((len(raw),hashlib.sha256(raw).hexdigest()),(3255,"7fabef1558740815f843bdc02499ffe9eaeb0e1f7d6658f47f3ea46d12068653"))
        self.assertEqual(meta["memberSha256"],hashlib.sha256(raw).hexdigest())
        actual=json.loads(raw)
        self.assertEqual((actual["stage"],actual["pid"],actual["expectedHwnd"],actual["possibleOnscreen"]),("pre-duplicate",7772,196640,[196640,328068,328072]))
        cases=[]
        expected={196640:"onscreen",328068:"proven-helper-single-instance",328072:"proven-helper-tao-event-target"}
        for row in actual["windows"]:
            want=expected.get(row["hwnd"],"hidden-style")
            if want.startswith("proven-helper"):
                self.assertEqual(row["classification"],"unknown") # Original raw failed, never rewrite admission evidence.
                self.assertEqual((row["style"],row["exStyle"]),(0x94000000,0x080800A0))
            cases.append({"row":row,"desktop":actual["desktop"],"expected":want})
            if want.startswith("proven-helper"):
                # Every variant is based on exact actual raw metadata; do
                # not allow upstream creation style, extra flags or variants.
                for edit in ({"style":0x90000000},{"style":0x94000001},{"style":0x90000001},{"style":0x95000000},{"style":0x14000000},{"exStyle":0x080800A1},{"titleKnown":False},{"styleKnown":False},{"exStyleKnown":False},{"title":"unexpected"},{"stableOwner":False},{"visibleStyle":False},{"minimized":True},{"ownerHwnd":1},{"cloak":1},{"client":{"left":0,"top":0,"right":1,"bottom":1}},{"full":{"left":0,"top":0,"right":15,"bottom":16}}):
                    cases.append({"row":{**row,**edit},"desktop":actual["desktop"],"expected":"unknown"})
                cases.append({"row":{**row,"windowClass":"unrelated auxiliary window"},"desktop":actual["desktop"],"expected":"onscreen"})
        return cases
    def test_actual_raw_style_python_replay_no_admission(self):
        cases=self.actual_style_cases()
        for case in cases:
            self.assertEqual(p.win_classify(case["row"],case["desktop"]),case["expected"])
        # Hypothetical corrected replay only, actual original test never
        # launched duplicate: raw receipt stays unchanged and no E2E credit.
        self.assertEqual([c["row"]["hwnd"] for c in cases if c["expected"]=="onscreen" and c["row"]["windowClass"]=="Tauri Window"],[196640])
    def test_actual_raw_style_powershell_python_equivalence(self):
        pwsh=shutil.which("pwsh")
        if pwsh is None:
            if os.environ.get("GITHUB_ACTIONS")=="true":self.fail("required hosted PowerShell classifier replay unavailable")
            self.skipTest("local PowerShell runtime unavailable")
        source=(P(__file__).resolve().parents[1]/"scripts/e2e-packaged-windows-ui.ps1").read_text()
        # Evaluate the unchanged pure function bodies only, not the native
        # script setup, Windows P/Invoke adapter or actual signed app.
        pure=source[source.index("function Restart-RectPositive"):source.index("function Restart-WindowRoster")]
        cases=self.actual_style_cases()
        with tempfile.TemporaryDirectory() as d:
            root=P(d);entry=root/"classify.ps1";payload=root/"cases.json"
            payload.write_text(json.dumps(cases),encoding="utf8")
            entry.write_text("$ErrorActionPreference = 'Stop'\n"+pure+"""
$cases=Get-Content -LiteralPath $args[0] -Raw | ConvertFrom-Json -AsHashtable
$result=@()
foreach ($case in $cases) {
  $result+=,(Restart-WindowClassification $case.row $case.desktop)
}
ConvertTo-Json -InputObject $result -Compress
""",encoding="utf8")
            result=subprocess.check_output([pwsh,"-NoLogo","-NoProfile","-NonInteractive","-File",str(entry),str(payload)],text=True,timeout=45)
        self.assertEqual(json.loads(result),[c["expected"] for c in cases])
        self.assertEqual(json.loads(result),[p.win_classify(c["row"],c["desktop"]) for c in cases])
    def test_native_window_roster_fail_closed(self):
        for failure in ("missing","foreign","wrong-stage","wrong-pid","new-visible","unknown","false-classification","duplicate-hwnd","child-visible","hidden-primary","missing-poll","invalid-desktop","wrong-hwnd"):
            with self.subTest(failure=failure),tempfile.TemporaryDirectory() as t:
                root=P(t);self.fixture(root,"windows");rows=self.roster_fixture(root)
                if failure=="missing":(root/"restart-window-rosters.jsonl").unlink()
                else:
                    if failure=="foreign":rows[0]["windows"][1]["pid"]=1234
                    elif failure=="wrong-stage":rows[0]["stage"]="post-duplicate"
                    elif failure=="wrong-pid":rows[0]["pid"]=202
                    elif failure=="new-visible":rows[0]["windows"][1].update({"cloak":0,"classification":"onscreen"});rows[0]["possibleOnscreen"].append(rows[0]["windows"][1]["hwnd"])
                    elif failure=="unknown":rows[0]["windows"][1].update({"cloak":0,"frameKnown":False,"classification":"unknown"});rows[0]["possibleOnscreen"].append(rows[0]["windows"][1]["hwnd"])
                    elif failure=="false-classification":rows[0]["windows"][1]["cloak"]=0
                    elif failure=="duplicate-hwnd":rows[0]["windows"].append(rows[0]["windows"][0].copy())
                    elif failure=="child-visible":rows[2]["windows"][0].update({"visibleStyle":True,"classification":"onscreen"});rows[2]["possibleOnscreen"]=[7777]
                    elif failure=="hidden-primary":rows[0]["windows"][0].update({"visibleStyle":False,"classification":"hidden-style"});rows[0]["possibleOnscreen"]=[]
                    elif failure=="missing-poll":rows.pop(1)
                    elif failure=="invalid-desktop":rows[0]["desktop"]["right"]=-1
                    else:rows[4]["expectedHwnd"]=901
                    self.write_rosters(root,rows)
                with self.assertRaises((ValueError,OSError)):p.verify(root)
    def test_ids_exact_windows_mac(self):
        self.assertEqual(p.ids("C:\\Fixture Repo","windows"),{"grid":"repo-grid-C%3A%5CFixture%20Repo","tab":"work-tab-%5B%22repository%22%2C%22c%3A%2Ffixture%20repo%22%5D"})
        self.assertEqual(p.ids("/tmp/Fixé!","macos")["tab"],"work-tab-%5B%22repository%22%2C%22%2Ftmp%2FFix%C3%A9!%22%5D")
        for platform,path in (("windows","C:relative"),("macos","relative"),("linux","/tmp/repo")):
            with self.subTest(platform=platform,path=path),self.assertRaises(ValueError):p.ids(path,platform)
    def test_native_source_read_only_geometry_and_receipt(self):
        text=(P(__file__).resolve().parents[1]/"scripts/e2e-packaged-windows-ui.ps1").read_text()
        self.assertIn("private const int DWMWA_CLOAKED=14;",text)
        self.assertEqual(text.count("DwmGetWindowInteger(h,DWMWA_CLOAKED,"),2)
        self.assertIn("SameRect(r.Full,full2)",text)
        self.assertIn("SameRect(r.Frame,frame2)",text)
        self.assertNotIn("DwmSetWindowAttribute",text)
        self.assertNotIn("VisibleOwned",text)
        self.assertIn("GetWindowTextW",text);self.assertIn("GetWindowLongPtrW",text)
        self.assertIn("return 'unknown'",text)
        self.assertIn("restart-window-rosters.jsonl",text)
        self.assertIn("$row.style -ne 2483027968",text)
        self.assertNotIn("$row.style -ne 2415919104",text)
        self.assertIn("if ($matches.Count -gt 1) {foreach ($match in $matches) {$match.classification='unknown'}}",text)
        self.assertLess(text.index("Restart-OnlyPrimary $r 'pre-duplicate'"),text.index("$second=Start-Process -FilePath $binary"))
        self.assertIn("Restart-WindowRoster 'duplicate-poll-child' $second.Id",text)
        self.assertIn("Restart-OnlyPrimary $r 'post-duplicate'",text)
    def test_actual_windows_correction_and_distinct_mac_core_recipe(self):
        text=(P(__file__).resolve().parents[1]/".github/workflows/e2e-regression.yml").read_text()
        self.assertEqual(text.count("- {platform:"),1)
        self.assertNotIn("{platform: windows, runner: windows-2025, cryptography: '50.0.0', scenario: core-open-restart}",text)
        self.assertIn("{platform: macos, runner: macos-26-intel, cryptography: '48.0.1', scenario: core-open-restart-grid-only}",text)
        self.assertIn("max-parallel: 1",text)
        self.assertEqual(text.count("scripts/e2e-packaged-pilot-artifacts.py download-prior"),1)
        self.assertEqual(text.count("GE_SIGNED_NATIVE_UI: core-open-restart\n"),2)
        self.assertIn("if: matrix.platform == 'windows' && runner.os == 'Windows'\n        shell: pwsh\n        env:\n          GE_SIGNED_NATIVE_UI: core-open-restart\n        run: scripts/e2e-packaged-windows-ui.ps1",text)
        self.assertIn("if: matrix.platform == 'macos' && runner.os == 'macOS'\n        env:\n          GE_SIGNED_NATIVE_UI: core-open-restart\n        run: python -B scripts/e2e-packaged-macos-open-restart.py --grid-only",text)
        self.assertNotIn("scripts/e2e-packaged-macos-startup-diagnostic.py",text)
        for denied in ("\n  pull_request:","\n  schedule:","baseline-readiness:","scripts/e2e-packaged-download.mjs","pnpm","cargo build","tauri build","docker build","producer-linux:", "producer-windows:", "producer-macos:"):
            self.assertNotIn(denied,text)
        self.assertIn("contents: read",text)
        self.assertEqual(text.count("actions: read"),1)
        self.assertIn("persist-credentials: false",text)
    def test_positive_policy_both(self):
        for platform in p.PLATFORMS:
            with self.subTest(platform=platform),tempfile.TemporaryDirectory() as t:
                root=P(t);self.fixture(root,platform);row=p.verify(root)
                self.assertEqual(row["platform"],platform);self.assertFalse(row["caseAdmitted"]);self.assertFalse(row["automaticTabRestoreClaim"])
                if platform=="windows":self.assertEqual(row["windowsNativeRoster"]["rows"],6)
    def test_grid_only_distinct_no_duplicate_no_integrated_admission(self):
        marker={"mode":"macos-persisted-grid-only","duplicateAttempted":False,"duplicateClaim":False,"caseAdmitted":False,"baselineAdmission":False}
        for platform in p.PLATFORMS:
            with tempfile.TemporaryDirectory() as t:
                root=P(t);self.fixture(root,platform)
                (root/"restart-duplicate.json").unlink()
                write(root/"grid-only-scope.json",marker)
                with self.assertRaises((ValueError,OSError)):p.verify(root)
                if platform=="windows":
                    with self.assertRaises(ValueError):p.verify_grid_only(root)
                    continue
                result=p.verify_grid_only(root)
                self.assertFalse(result["duplicateAttempted"]);self.assertFalse(result["caseAdmitted"])
                self.assertNotIn("duplicate",result)
                for key in marker:
                    write(root/"grid-only-scope.json",{**marker,key:"foreign"})
                    with self.assertRaises(ValueError):p.verify_grid_only(root)
                write(root/"grid-only-scope.json",marker)
                for name in ("duplicate-actual-app.log","restart-duplicate.json","signed-core-open-restart.json","macos-kernel-proof.json"):
                    (root/name).write_text("synthetic")
                    with self.assertRaises(ValueError):p.verify_grid_only(root)
                    (root/name).unlink()
                self.mutate(root,"restart-restored.json",["noArgumentLaunch"],False)
                with self.assertRaises(ValueError):p.verify_grid_only(root)
    def mutate(self,root,file,field,value):
        path=root/file;d=json.loads(path.read_text())
        target=d
        for key in field[:-1]:target=target[key]
        target[field[-1]]=value;write(path,d)
    def test_tamper_closed(self):
        cases=[
          ("native-ui-package-proof.json",["asset","digest"],"sha256:"+"f"*64),
          ("native-ui-package-proof.json",["platform"],"linux"),
          ("native-ui-package-proof.json",["sourceTree"],"3"*40),
          ("native-ui-package-proof.json",["producer","artifactId"],1),
          ("producer-artifact-provenance.json",["caseResultsReused"],True),
          ("producer-artifact-provenance.json",["producerTree"],"0"*40),
          ("transfer-manifest.json",["producerJobId"],1),
          ("restart-initial.json",["registration"],["seed"]),
          ("restart-initial.json",["noAccount"],False),
          ("restart-first.json",["selected","id"],"wrong"),
          ("restart-first.json",["selected","selected"],False),
          ("restart-first.json",["selected","pid"],999),
          ("restart-first.json",["selected","nativeAccessibility"],False),
          ("restart-first.json",["selected","screenshotSha256"],"6"*64),
          ("restart-first.json",["exit","forcedTermination"],True),
          ("restart-first.json",["exit","exitCode"],False),
          ("restart-first.json",["runtime","packageUnchanged"],False),
          ("restart-restored.json",["runtime","pid"],100),
          ("restart-restored.json",["runtime","start"],"10"),
          ("restart-restored.json",["runtime","exeSha256"],"f"*64),
          ("restart-restored.json",["git","head"],"d"*40),
          ("restart-restored.json",["git","status"],"dirty"),
          ("restart-restored.json",["gridId"],"other"),
          ("restart-restored.json",["noArgumentLaunch"],False),
          ("restart-duplicate.json",["duplicatePid"],101),
          ("restart-duplicate.json",["observations"],0),
          ("restart-duplicate.json",["onlyPrimaryWindow"],False),
          ("restart-duplicate.json",["selectedAfterDuplicate"],"foreign"),
          ("restart-cleanup.json",["forcedCleanup"],True),
          ("restart-cleanup.json",["profileRemoved"],False),
        ]
        for platform in p.PLATFORMS:
            for file,field,value in cases:
                with self.subTest(platform=platform,file=file,field=field),tempfile.TemporaryDirectory() as t:
                    root=P(t);self.fixture(root,platform);self.mutate(root,file,field,value)
                    with self.assertRaises(ValueError):p.verify(root)
    def test_signature_changed_missing_png_and_crc(self):
        for failure in ("signature","missing","crc","traversal"):
            with self.subTest(failure=failure),tempfile.TemporaryDirectory() as t:
                root=P(t);self.fixture(root,"macos")
                if failure=="signature":self.mutate(root,"updater-signature-verification.json",["releases",1,"assets",0,"payloadSignatureVerified"],False)
                elif failure=="missing":(root/"first-selected.png").unlink()
                elif failure=="crc":
                    a=root/"first-selected.png";b=bytearray(a.read_bytes());b[100]^=1;a.write_bytes(b)
                else:self.mutate(root,"restart-first.json",["selected","screenshot"],"../other.png")
                with self.assertRaises((ValueError,OSError)):p.verify(root)
if __name__=="__main__":unittest.main(verbosity=2)
