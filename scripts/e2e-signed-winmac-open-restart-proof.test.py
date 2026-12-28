"""Synthetic offline receipt-policy tests; never executes native/production app."""
import hashlib, importlib.util, json, pathlib, random, struct, tempfile, unittest, zlib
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
        write(root/"restart-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"signedAssetUnchanged":True,"gitUnchanged":True,"noFixtureAppRunning":True,"forcedCleanup":False})
    def test_ids_exact_windows_mac(self):
        self.assertEqual(p.ids("C:\\Fixture Repo","windows"),{"grid":"repo-grid-C%3A%5CFixture%20Repo","tab":"work-tab-%5B%22repository%22%2C%22c%3A%2Ffixture%20repo%22%5D"})
        self.assertEqual(p.ids("/tmp/Fixé!","macos")["tab"],"work-tab-%5B%22repository%22%2C%22%2Ftmp%2FFix%C3%A9!%22%5D")
        for platform,path in (("windows","C:relative"),("macos","relative"),("linux","/tmp/repo")):
            with self.subTest(platform=platform,path=path),self.assertRaises(ValueError):p.ids(path,platform)
    def test_actual_two_platform_branch_recipe(self):
        text=(P(__file__).resolve().parents[1]/".github/workflows/e2e-regression.yml").read_text()
        self.assertEqual(text.count("- {platform:"),2)
        self.assertIn("{platform: windows, runner: windows-2025, cryptography: '50.0.0'}",text)
        self.assertIn("{platform: macos, runner: macos-26-intel, cryptography: '48.0.1'}",text)
        self.assertIn("max-parallel: 2",text)
        self.assertEqual(text.count("scripts/e2e-packaged-pilot-artifacts.py download-prior"),1)
        self.assertEqual(text.count("GE_SIGNED_NATIVE_UI: core-open-restart"),2)
        self.assertIn("scripts/e2e-packaged-windows-ui.ps1",text)
        self.assertIn("scripts/e2e-packaged-macos-open-restart.py",text)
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
