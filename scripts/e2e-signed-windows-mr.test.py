#!/usr/bin/env python3
import copy,hashlib,importlib.util,json,ntpath,pathlib,socket,struct,types,unittest,urllib.parse
from unittest.mock import patch
P=pathlib.Path
def load(name):
    s=importlib.util.spec_from_file_location(name,P(__file__).with_name(name+".py"));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
o=load("e2e-signed-windows-mr-kernel-owner");v=load("e2e-signed-windows-mr-receipt");f=load("e2e-packaged-linux-mr-fixture")
class KernelTests(unittest.TestCase):
    def test_exact_no_extra_network_cidr_complement(self):
        roster=v.deny_roster();self.assertEqual(len(roster),34);self.assertTrue(v.validate_deny_roster(roster))
        self.assertTrue(v.validate_deny_roster(["0.0.0.0-127.0.0.0","127.0.0.2-255.255.255.255","::/0"]))
        for bad in (roster[:-1],roster+["127.0.0.1/32"],roster+["Any"],roster+[roster[0]],roster+["0.0.0.0/0"]):
            with self.assertRaises(ValueError):v.validate_deny_roster(bad)
        src=P(__file__).with_name("e2e-signed-windows-mr-orchestration.ps1").read_text()
        self.assertIn("-RemoteAddress $denyRoster -ErrorAction Stop",src)
        self.assertIn("'verify-deny-roster'",src)
    def test_exact_cli_background_network_disabled_before_any_fixture_call(self):
        fixture=P(__file__).with_name("e2e-signed-windows-mr-fixture.py").read_text()
        wrap=P(__file__).with_name("e2e-signed-windows-mr-orchestration.ps1").read_text()
        self.assertEqual(fixture.count('check_update: false\\ntelemetry: false'),2)
        self.assertIn('e.get("GLAB_CHECK_UPDATE")==e.get("GLAB_SEND_TELEMETRY")=="false"',fixture)
        for key in ("GLAB_CHECK_UPDATE","GLAB_SEND_TELEMETRY"):
            self.assertLess(wrap.index("$env:"+key+"='false'"),wrap.index("MR-Run @('extract'"))
    def test_exact_decoy_empty_query_and_categorical_failure(self):
        fixture=load("e2e-signed-windows-mr-fixture")
        ip="10.0.0.9";host=ip+":18444";token=fixture.f.TOKEN
        for path in ("/api/v4/user","/api/v4/user?"):
            d=fixture.decoy_predicate(path,host,token,None,ip);self.assertTrue(fixture.decoy_allowed(d));self.assertEqual(len(d),5);self.assertTrue(all(type(x) is bool for x in d.values()))
        for path,h,t,a in (("/api/v4/user?x=1",host,token,None),("/api/v4/user#fragment",host,token,None),("https://"+host+"/api/v4/user",host,token,None),("/api/v4/user","127.0.0.1:18444",token,None),("/api/v4/user",host,"foreign",None),("/api/v4/user",ip+":18443",token,None)):
            d=fixture.decoy_predicate(path,h,t,a,ip);self.assertFalse(fixture.decoy_allowed(d));self.assertNotIn(token,repr(d));self.assertNotIn(ip,repr(d))
        self.assertTrue(fixture.decoy_allowed(fixture.decoy_predicate("/api/v4/user",host,None,"Bearer "+token,ip)))

    def test_exact_tuple(self):
        a=struct.unpack("<I",socket.inet_aton("127.0.0.1"))[0];raw=struct.pack("<I6I",1,5,a,socket.htons(50000),a,socket.htons(18443),77)
        rows=o.decode_tcp_table(raw);peer=("127.0.0.1",50000);server=("127.0.0.1",18443)
        self.assertEqual(o.exact_pid(rows,peer,server),77)
        for r,p,s in ((rows*2,peer,server),(rows,("127.0.0.1",50001),server),(rows,peer,("127.0.0.1",443)),([(4,"127.0.0.1",50000,"127.0.0.1",18443,77)],peer,server),([(5,"127.0.0.1",50000,"127.0.0.1",18443,0)],peer,server)):
            with self.subTest(r=r,p=p,s=s),self.assertRaises(ValueError):o.exact_pid(r,p,s)
        for x in (b"",struct.pack("<I",2)+raw[4:]):
            with self.assertRaises(ValueError):o.decode_tcp_table(x)
    def test_exact_protocol(self):
        f.HOST="127.0.0.1";seed={"head":"a"*40,"base":"b"*40,"hunk":"@@ -1 +1 @@\n-FIXTURE_MR_OLD_LINE\n+FIXTURE_MR_NEW_HEAD_LINE\n"};route="/api/v4/projects/team%2Fproject/merge_requests/4/changes"
        status,data=f.respond(seed,f.HOST,"GET",route,True)
        self.assertEqual((status,data["web_url"],data["changes"][0]["diff"]),(200,"https://127.0.0.1/team/project/-/merge_requests/4",seed["hunk"]))
        for host,method,path,auth,status in ((f.HOST,"GET",route,False,401),("localhost","GET",route,True,421),(f.HOST,"POST",route,True,405),(f.HOST,"GET","/api/v4/projects/team%2Fother/merge_requests/4/changes",True,404)):
            self.assertEqual(f.respond(seed,host,method,path,auth)[0],status)
def make():
    root=r"C:\Temp\ge-signed-win-ui-"+("1"*32);repo=ntpath.join(root,"FixtureRepo");exe=ntpath.join(root,"installed","gitdesktop-flowforever.exe");glab=ntpath.join(root,"fixture-bin","glab.exe")
    base="a"*40;head="b"*40;old=b"FIXTURE_MR_OLD_LINE\n";new=b"FIXTURE_MR_NEW_HEAD_LINE\n"
    blob=hashlib.sha1(b"blob "+str(len(old)).encode()+b"\0"+old).hexdigest()
    tree=b"100644 fixture-mr.txt\0"+bytes.fromhex(blob);treeid=hashlib.sha1(b"tree "+str(len(tree)).encode()+b"\0"+tree).hexdigest()
    hunk="@@ -1 +1 @@\n-FIXTURE_MR_OLD_LINE\n+FIXTURE_MR_NEW_HEAD_LINE\n"
    g={"head":base,"tree":treeid,"status":"","index":"100644 "+blob+" 0\tfixture-mr.txt","indexFlags":"H fixture-mr.txt","workingFileSha256":v.sha(old),"refs":"\n".join(k+" "+oid for k,oid in (("refs/heads/fixture/change-4",head),("refs/heads/main",base),("refs/remotes/origin/fixture/change-4",head),("refs/remotes/origin/main",base))),"remotes":"origin\thttps://127.0.0.1/team/project.git (fetch)\norigin\thttps://127.0.0.1/team/project.git (push)","common":ntpath.join(repo,".git")}
    seed={"base":base,"head":head,"git":g,"oldSha256":v.sha(old),"newSha256":v.sha(new),"hunk":hunk}
    r={"platform":"windows","version":"0.15.111","packageUnchanged":True,"sourceAssetSha256":"1"*64,"exeSha256":"2"*64,"exe":exe,"profile":r"C:\Profile\io.github.flowforever.gitdesktop","pid":99,"window":17,"webviewDescendantIds":[100],"start":"2026-01-01T00:00:00.1234567Z"}
    rows={"mr-seed.json":seed,"mr-runtime.json":r,"native-ui-package-proof.json":{"asset":{"digest":"sha256:"+r["sourceAssetSha256"]}},"first-window-frame-after.json":{"pid":99,"hwnd":17,"afterVisible":{"left":0,"top":0,"right":100,"bottom":100}}}
    rules=[{"name":"GE-MR-"+str(i)*32,"path":path,"remoteAddresses":v.deny_roster(),"localAddress":"Any","protocol":"Any","service":"Any","direction":"Outbound","action":"Block","enabled":True,"profile":"Any"} for i,path in ((1,glab),(2,exe))]
    def probe(mode,n):return {"mode":mode,"localInterfaceOnly":True,"noExternalEndpoint":True,"port":18444,"accepted":n,"exactUser":n,"actualCliExit":0 if n else 1,"glabSha256":o.GLAB_SHA}
    rows["mr-network-gate.json"]={"profiles":["Domain","Private","Public"],"systemDefaultPolicyChanged":False,"otherHostAccountsUsed":False,"rules":rules,"localPositive":probe("allow",1),"localNegative":probe("deny",0)}
    rows["mr-preflight.json"]={"privateTls":True,"realCli":True,"actualAuthStatus":True,"noRealAccount":True,"requestCount":3}
    owner={"kind":"signed-app","parent":{"pid":99,"exe":exe,"start":v.filetime(r["start"])},"client":{"pid":101,"ppid":99,"exe":glab,"start":v.filetime(r["start"])+1},"peer":["127.0.0.1",50000],"server":["127.0.0.1",18443]}
    f.HOST="127.0.0.1";actual=[{"host":"127.0.0.1","method":"GET","path":p,"status":200,"socketOwner":owner,"replySha256":v.sha(json.dumps(f.respond(seed,f.HOST,"GET",p,True)[1],separators=(",",":")).encode())} for p in ("/api/v4/user","/api/v4/projects/team%2Fproject/merge_requests/4/changes")]
    rows["mr-core-native.json"]={"exactGit":g,"head":head,"base":base,"hunk":hunk,"noRealAccount":True,"noProviderWrite":True,"baselineAdmission":False,"actualRequests":actual}
    journal=[{"socketOwner":{"kind":"preflight"},"status":200} for i in range(3)]+actual
    tab=lambda z:"work-tab-"+urllib.parse.quote(json.dumps(z,separators=(",",":")),safe="")
    mr=tab(["127.0.0.1","team/project",4]);repotab=tab(["repository",repo.replace("\\","/").lower()])
    def c(name,role,ident=1):return {"pid":99,"window":17,"uiaPid":100,"runtimeId":[ident],"bounds":[ident,2,ident+2,4],"windowBounds":[0,0,100,100],"role":role,"name":name,"enabled":True}
    def shot(phase):return {"file":"mr-"+phase+".png","sha256":"3"*64}
    for phase,tid in (("repository",repotab),("repository-mrs",repotab),("opened",mr),("changes",mr),("review",mr)):
        s=shot(phase+"-selected");rows["mr-"+phase+"-selected.json"]={**c("Fixture","ControlType.TabItem"),"id":tid,"selected":True,"foregroundOwned":True,"nativeAccessibility":True,"screenshot":s["file"],"screenshotSha256":s["sha256"]}
    for phase,name,role,ancestor in (("repository-mrs","Merge Requests","ControlType.TabItem","FixtureRepo"),("open","Fixture signed MR scope !4","ControlType.Button","FixtureRepo"),("changes","Changes (1)","ControlType.Button","Review sections"),("file","fixture-mr.txt","ControlType.TreeItem","Changed files"),("review","Review","ControlType.Button","Review sections")):
        loc={"control":c(name,role),"ancestor":c(ancestor,"ControlType.Group")}
        if phase=="open":loc["mode"]="aggregate"
        rows["mr-"+phase+"-locator.json"]=loc;rows["mr-"+phase+"-action.json"]={"witness":loc,"once":True,"noFallback":True,"operation":"InvokePattern" if role=="ControlType.Button" else "SelectionItemPattern"}
    for i,token in enumerate(("FIXTURE_MR_OLD_LINE","FIXTURE_MR_NEW_HEAD_LINE"),2):rows["mr-diff-"+token+".json"]={"witness":{"control":c(token,"ControlType.Text",i),"ancestor":c("Diff of fixture-mr.txt","ControlType.Group")},"readonlyTextRole":True,"noFallback":True,"screenshot":shot("diff-"+token)}
    rows["mr-review-head.json"]={"witness":{"control":c("Review 4 · 1 Changed files · HEAD "+head[:8],"ControlType.Text"),"ancestor":c("Fixture","ControlType.Group")},"noFallback":True,"screenshot":shot("review-head")}
    rows["mr-exit.json"]={"pid":99,"window":17,"normalRequest":"CloseMainWindow","exitCode":0,"forcedTermination":False,"exactPidAbsent":True,"exactWindowAbsent":True,"ownedInstanceAbsent":True}
    rows["mr-cleanup.json"]={"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedAppCleanup":False,"baselineAdmission":False};rows["mr-network-cleanup.json"]={"ownedRulesRemoved":True,"serverExited":True,"baselineAdmission":False}
    return rows,journal
class MemoryPath:
    def __init__(self,journal,name=""):self.journal=journal;self.name=name
    def __truediv__(self,name):return MemoryPath(self.journal,name)
    def is_file(self):return True
    def is_symlink(self):return False
    def stat(self):return types.SimpleNamespace(st_size=100)
    def read_text(self,**kw):return "\n".join(json.dumps(x) for x in self.journal)
class ReceiptTests(unittest.TestCase):
    def check(self,rows,journal):
        with patch.object(v,"read",side_effect=lambda path:rows[path.name]),patch.object(v,"screenshot"):
            return v.verify(MemoryPath(journal))
    def test_positive(self):
        rows,j=make();self.assertFalse(self.check(rows,j)["caseAdmitted"])
    def test_negatives(self):
        for file,key,value in (("mr-network-gate.json","systemDefaultPolicyChanged",True),("mr-core-native.json","noProviderWrite",False),("mr-runtime.json","start","2026-01-01T00:00:00.1234568Z"),("mr-review-head.json","noFallback",False),("mr-exit.json","forcedTermination",True),("mr-cleanup.json","baselineAdmission",True),("mr-open-action.json","once",False),("mr-opened-selected.json","id","foreign"),("mr-network-cleanup.json","ownedRulesRemoved",False)):
            with self.subTest(file=file,key=key):
                rows,j=make();rows[file][key]=value
                with self.assertRaises(ValueError):self.check(rows,j)
    def test_retained_deny_and_revalidation_source(self):
        wrap=P(__file__).with_name("e2e-signed-windows-mr-orchestration.ps1").read_text();ui=P(__file__).with_name("e2e-signed-windows-mr-native-actions.ps1").read_text();main=P(__file__).with_name("e2e-packaged-windows-ui.ps1").read_text()
        self.assertIn("$process.Handle.ToInt64() -ne $identity.handle",wrap);self.assertIn("$process.Kill()",wrap);self.assertNotIn("Stop-Process -Id",wrap)
        self.assertIn("if(!$imagesRetired){$remaining+=@($rule);continue}",wrap);self.assertIn("$rule.absentBefore",wrap);self.assertIn("MR-ProveImagesRetired",wrap)
        self.assertLess(wrap.index("MR-StopHeld $script:mrServer"),wrap.index("foreach($rule in $script:mrRuleNames)",wrap.index("function Stop-MRNetworkGate")))
        self.assertIn("Stop-MRNetworkGate ($retired -and $webview)",wrap);self.assertIn("no destructive profile/uninstall cleanup",wrap)
        self.assertIn("$last=@(& $query)",ui);self.assertIn("Automation]::Compare($x.element,$last[0].element)",ui);self.assertIn("Restart-GitKey $last[0].witness",ui)
        branch=main.split("}elseif($mrMode){",1)[1].split("}else{throw 'Unknown exact grouped cleanup scenario'}",1)[0]
        self.assertLess(branch.index("Complete-MRFailureCleanup"),branch.index("Remove-Item -LiteralPath $profile -Recurse -Force"))
        self.assertIn("if(!$mrCleanupErrors.Count)",branch);self.assertIn("MR post-uninstall absence not established",branch);self.assertIn("unsafe destructive cleanup withheld",branch)
    def test_wrong_frame_or_identical_line(self):
        for variant in ("outside","same-id","same-geometry","foreign-group"):
            with self.subTest(variant=variant):
                rows,j=make();old=rows["mr-diff-FIXTURE_MR_OLD_LINE.json"]["witness"];new=rows["mr-diff-FIXTURE_MR_NEW_HEAD_LINE.json"]["witness"]
                if variant=="outside":new["control"]["bounds"]=[101,2,104,4]
                elif variant=="same-id":new["control"]["runtimeId"]=old["control"]["runtimeId"]
                elif variant=="same-geometry":new["control"]["bounds"]=old["control"]["bounds"]
                else:new["ancestor"]["runtimeId"]=[88]
                with self.assertRaises(ValueError):self.check(rows,j)
    def test_wrong_tree(self):
        rows,j=make();rows["mr-seed.json"]["git"]["tree"]="f"*40
        with self.assertRaises(ValueError):self.check(rows,j)
    def test_wrong_response_digest(self):
        rows,j=make();rows["mr-core-native.json"]["actualRequests"][1]["replySha256"]="0"*64
        with self.assertRaises(ValueError):self.check(rows,j)
if __name__=="__main__":unittest.main()
