import importlib.util,json,os,pathlib,shutil,subprocess,tempfile,unittest
ROOT=pathlib.Path(__file__).resolve().parent.parent
def load(name,file):
    s=importlib.util.spec_from_file_location(name,ROOT/"scripts"/file);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=load("index","e2e-signed-macos-index-proof.py")
class Test(unittest.TestCase):
    def test_real_local_git_oracle_and_negative_exactness(self):
        # Local synthetic verifier fixture only. CLI mutations do not attest UI.
        with tempfile.TemporaryDirectory() as tmp:
            root=pathlib.Path(tmp).resolve();repo=root/"FixtureRepo";repo.mkdir();git=shutil.which("git")
            env={**os.environ,"HOME":str(root),"GIT_CONFIG_GLOBAL":str(root/"gitconfig"),"GIT_CONFIG_NOSYSTEM":"1","GIT_ALLOW_PROTOCOL":"file"}
            for key in ("GIT_DIR","GIT_WORK_TREE","GIT_COMMON_DIR","GIT_INDEX_FILE","GIT_OBJECT_DIRECTORY","GIT_ALTERNATE_OBJECT_DIRECTORIES","GIT_CONFIG_COUNT","GIT_CONFIG_PARAMETERS"):env.pop(key,None)
            def g(*a):return subprocess.check_output([git,"-C",str(repo),*a],env=env,stderr=subprocess.DEVNULL)
            g("init","--initial-branch=main");g("config","user.name","GitEverything Synthetic");g("config","user.email","test@example.invalid");g("config","commit.gpgsign","false");g("config","core.autocrlf","false")
            p=repo/m.FILE;p.write_bytes(m.BASE);g("add","--",m.FILE);g("commit","-m",m.BASE_MESSAGE);p.write_bytes(m.CHANGED)
            def snap():return m.snapshot(repo,git,env)
            before=snap();m.validate_baseline(before);g("add","--",m.FILE);staged=snap();m.validate_phase("staged",before,staged)
            g("reset","HEAD","--",m.FILE);unstaged=snap();m.validate_phase("unstaged",before,unstaged)
            g("add","--",m.FILE);restaged=snap();draft=snap();g("commit","-m",m.MESSAGE);after=snap()
            result=m.verify(before,staged,unstaged,restaged,draft,after);self.assertTrue(result["indexCommitExact"]);self.assertFalse(result["baselineAdmission"])
            for kind,v in (("head",before["head"]),("message","wrong"),("status"," M "+m.FILE),("parents",[after["head"]]),("tree","e"*40),("treeEntry","extra"),("committerWhen","12345 +0000"),("authorWhen","12345 +0000"),("workingBlob","0"*64),("branch","other"),("index","extra"),("history",3)):
                with self.assertRaises(ValueError):m.verify(before,staged,unstaged,restaged,draft,{**after,kind:v})
            for row in ({**staged,"headBlob":"x"},{**staged,"status":""},{**staged,"refs":"other"}):
                with self.assertRaises(ValueError):m.verify(before,row,unstaged,restaged,draft,after)
            with self.assertRaises(ValueError):m.read_git(repo,("reset","--hard"),git,env)
    def test_native_driver_exact_scope_no_action_retry(self):
        driver=(ROOT/"scripts/e2e-packaged-macos-index-commit.py").read_text()
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        action=driver.split("def action(",1)[1].split("def selection(",1)[0]
        self.assertEqual(action.count("result=observe(op,ae)"),1)
        self.assertNotIn("wait(",action.split("Mutation exactly once",1)[1])
        self.assertLess(driver.index('fixture.write_bytes(verify.CHANGED)'),driver.index('scope=locate("index-scope")'))
        self.assertLess(driver.index('scope=locate("index-scope")'),driver.index('action("index-stage","staged")'))
        self.assertEqual(driver.count('action("index-scope","scope",scope)'),1)
        self.assertIn('if checked_scope:',driver);self.assertIn('require(state()==before,"scope toggle changed protected dirty Git")',driver)
        self.assertLess(driver.index('action("index-title","title",title_locator)'),driver.index('action("index-commit","committed")'))
        self.assertIn('common.asset_unchanged',driver);self.assertIn('b.validate_exit',driver)
        block=swift.split('if operation.hasPrefix("index-") {',1)[1].split('#else',1)[0]
        for text in ('walkOwnedAX(ax,rect)','selectedRepo(rows)','CFEqual($0,ancestor)','outer.contains(box)','CFEqual(target,again)','kAXPressAction','GE_MAC_RESTART_EXPECTED_CONTROL','GE_MAC_INDEX_ONLY','CFEqual(focused,target)','down.postToPid(pid)'):
            self.assertIn(text,block)
        self.assertEqual(block.count('AXUIElementPerformAction('),1)
        self.assertNotIn('post(tap:',block)
        self.assertNotIn('foreignContentTraversed',block.split('let phaseLabels=',1)[1])
    def test_synthetic_native_receipt_schema_and_denials(self):
        # Entirely invented unit receipt rows; no executed native result.
        import hashlib,struct,zlib
        with tempfile.TemporaryDirectory() as tmp:
            out=pathlib.Path(tmp).resolve()
            def emit(name,row):(out/name).write_text(json.dumps(row),encoding="utf8")
            def screen(name):
                def chunk(tag,data):return struct.pack(">I",len(data))+tag+data+struct.pack(">I",zlib.crc32(tag+data))
                raw=b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",struct.pack(">IIBBBBB",401,301,8,2,0,0,0))+chunk(b"tEXt",b"synthetic\0"+b"x"*1100)+chunk(b"IDAT",zlib.compress(b"".join(b"\0"+b"\0"*1203 for _ in range(301))))+chunk(b"IEND",b"")
                (out/name).write_bytes(raw);return hashlib.sha256(raw).hexdigest()
            # Git readback values are synthetic algebraic states, separate from actual local Git test above.
            sha=lambda b:hashlib.sha256(b).hexdigest()
            baseidx=f"100644 {m.blob(m.BASE)} 0\t{m.FILE}";newidx=f"100644 {m.blob(m.CHANGED)} 0\t{m.FILE}"
            aw="1000000000 +0000";cw="1000000001 +0000"
            base_tree=m.tree_sha(m.BASE);new_tree=m.tree_sha(m.CHANGED)
            base_head=m.commit_sha(base_tree,[],aw,cw,m.BASE_MESSAGE+"\n")
            new_head=m.commit_sha(new_tree,[base_head],aw,cw,m.MESSAGE+"\n")
            before={"head":base_head,"branch":"main","history":1,"parents":[base_head],"index":baseidx,"status":" M "+m.FILE,"refs":base_head+" refs/heads/main","indexBlob":sha(m.BASE),"headBlob":sha(m.BASE),"workingBlob":sha(m.CHANGED),"tree":base_tree,"treeEntry":f"100644 blob {m.blob(m.BASE)}\t{m.FILE}","message":m.BASE_MESSAGE+"\n","authorWhen":aw,"committerWhen":cw,"remoteEmpty":True,"stashEmpty":True}
            staged={**before,"index":newidx,"indexBlob":sha(m.CHANGED),"status":"M  "+m.FILE}
            after={**staged,"head":new_head,"tree":new_tree,"history":2,"parents":[new_head,base_head],"status":"","refs":new_head+" refs/heads/main","headBlob":sha(m.CHANGED),"treeEntry":f"100644 blob {m.blob(m.CHANGED)}\t{m.FILE}","message":m.MESSAGE+"\n"}
            for phase,row in (("baseline",before),("staged",staged),("unstaged",before),("restaged",staged),("draft",staged),("committed",after)):emit("index-"+phase+".json",row)
            repo="/synthetic/ge-signed-mac-delivery.abcdefgh/FixtureRepo";root=pathlib.PurePosixPath(repo).parent;bundle=str(root/"install/GitEverything.app");binary=bundle+"/Contents/MacOS/gitdesktop-flowforever";profile=str(root/"home/Library/Application Support/io.github.flowforever.gitdesktop")
            k={"pid":"201","parentPid":"200","uid":"501","euid":"501","startSeconds":"1000","startMicroseconds":"1","binary":binary}
            common={"pid":201,"window":88,"kernelIdentity":k}
            r={"platform":"macos","version":"0.15.111","packageUnchanged":True,"start":"1000:1","exe":binary,"profile":profile,"exeSha256":"f"*64,"sourceAssetSha256":m.restartproof.SLOTS["macos"][2][7:],**common}
            frame=[0,0,800,600];rect=[20,20,750,550];box=[30,40,100,60]
            tab=m.restartproof.ids(repo,"macos")["tab"];grid=m.restartproof.ids(repo,"macos")["grid"]
            selected={**common,"id":tab,"selected":True,"foregroundOwned":True,"nativeAccessibility":True,"role":"AXRadioButton","bounds":box,"screenshot":"index-selected.png","screenshotSha256":screen("index-selected.png")}
            emit("index-actual-ingress.json",{"runtime":r,"selected":selected,"registered":repo,"fixtureSeeded":True,"readOnlyBaselineBeforeActions":True,"baselineAdmission":False})
            ready={"label":"Repositories","role":"AXRadioButton","domId":"work-tab-repositories","group":"Work documents","enabled":True,"existingGrant":True,"axTraversal":{"visited":8,"ownedNodes":8,"windowRect":frame,"prunedNativeChrome":[],"foreignContentTraversed":False}}
            emit("index-kernel-readiness.json",{"kernelIdentity":k,"window":{**common,"foregroundVerified":True,"ready":ready}})
            emit("index-clean-grid-precondition.json",{"repo":repo,"registered":repo,"head":before["head"],"branch":"main","status":"","baselineAdmission":False,**common})
            nav={"id":"work-tab-repositories","label":"Repositories","role":"AXRadioButton","group":"Work documents","enabled":True,"bounds":box}
            emit("index-repositories-locator.json",{**common,"operation":"restart-repositories","role":"AXRadioButton","locatorOnly":True,"bounds":box,"repositoryNavigation":nav})
            emit("index-repositories-action.json",{**common,"operation":"restart-repositories","role":"AXRadioButton","id":"","globalInputPosted":False,"repositoryNavigation":nav})
            emit("index-grid-locator.json",{**common,"operation":"restart-grid","role":"AXButton","locatorOnly":True,"bounds":box})
            emit("index-grid-action.json",{**common,"operation":"restart-grid","role":"AXButton","id":grid,"globalInputPosted":False})
            name,size,digest=m.restartproof.SLOTS["macos"]
            emit("native-ui-package-proof.json",{"asset":{"name":name,"bytes":size,"digest":digest},"platform":"macos","version":"0.15.111","releaseCommit":m.restartproof.BASE,"producer":{"artifactId":17972436745,"jobId":161099105469,"metadataSize":109381455,"sha256":"336daf16c14e0f3cec5f277c7e7d7baa29e8d472e6bc1b420918e542ded2ac97"}})
            emit("index-copied-package.json",{"nativeCodeSignVerified":True,"readOnlyAttach":True,"actualMountReadOnly":True,"version":"0.15.111","exactExecutableSha256":"f"*64,"bundle":bundle})
            scope={"pid":201,"window":88,"operation":"index-scope","label":"All files","role":"AXCheckBox","subrole":"AXSwitch","ancestorLabel":"Working changes","ancestorRole":"AXGroup","enabled":True,"unique":True,"exactSelectedRepo":True,"repoTab":{**common,"id":tab,"role":"AXRadioButton","bounds":box,"selected":True,"enabled":True},"bounds":box,"ancestorBounds":rect,"windowBounds":frame,"pressAvailable":True,"actionStatus":0,"checked":True}
            scope_before={**common,"operation":"index-scope","locatorOnly":True,"control":scope}
            scope_after={**scope_before,"control":{**scope,"checked":False}}
            emit("index-scope-before.json",scope_before);emit("index-scope-after.json",scope_after)
            emit("index-scope-locator.json",scope_before)
            emit("index-scope-action.json",{**common,"operation":"index-scope","control":scope,"once":True,"globalInputPosted":False})
            emit("index-scope-git.json",before)
            emit("index-scope-screenshot.json",{**common,"path":"index-scope.png","sha256":screen("index-scope.png")})
            def leaf(slot,role,subrole,labels,bounds):
                return {"slot":slot,"pid":201,"role":role,"subrole":subrole,"labels":labels,"bounds":bounds,"contained":True}
            panel=leaf(1,"AXGroup","AXTabPanel",{"AXTitle":"FixtureRepo","AXDescription":"FixtureRepo"},frame)
            land=leaf(2,"AXGroup","AXLandmarkComplementary",{},rect)
            group=leaf(3,"AXGroup","",{"AXTitle":"Changed files","AXDescription":"Changed files"},rect)
            stageleaf=leaf(4,"AXButton","",{"AXTitle":"Stage all"},box)
            census={**common,"schema":"macos-index-owned-census-v1","operation":"index-census","windowBounds":frame,"repoTab":scope["repoTab"],"ownedNodes":5,"visited":5,"prunedNativeChrome":[],"foreignContentTraversed":False,"candidates":[{"path":[leaf(0,"AXWindow","AXStandardWindow",{},frame),panel,land,group,stageleaf],"enabled":True,"pressAvailable":True,"actionStatus":0}],"locatorOnly":True,"noAction":True,"baselineAdmission":False}
            emit("index-native-census.json",census);emit("index-census-git.json",before)
            emit("index-census-screenshot.json",{**common,"path":"index-census.png","sha256":screen("index-census.png")})
            for phase,op,label in (("staged","index-stage","Stage all"),("unstaged","index-unstage","Unstage all"),("restaged","index-stage","Stage all"),("title","index-title","Commit title"),("committed","index-commit","Commit (1) to main")):
                stage=op in ("index-stage","index-unstage")
                c={"pid":201,"window":88,"operation":op,"label":label,"role":"AXTextField" if op=="index-title" else "AXButton","ancestorLabel":"Changed files" if stage else "Commit form","ancestorRole":"AXGroup","ancestorSubrole":"" if stage else "AXLandmarkRegion","enabled":True,"unique":True,"exactSelectedRepo":True,"repoTab":{**common,"id":tab,"role":"AXRadioButton","bounds":box,"selected":True,"enabled":True},"bounds":box,"ancestorBounds":rect,"windowBounds":frame,"pressAvailable":True,"actionStatus":0}
                if stage:
                    c.update(ownerPanel={"role":"AXGroup","subrole":"AXTabPanel","title":"FixtureRepo","description":"FixtureRepo","bounds":frame},ownerLandmark={"role":"AXGroup","subrole":"AXLandmarkComplementary","bounds":rect})
                emit("index-"+phase+"-locator.json",{**common,"operation":op,"locatorOnly":True,"control":c})
                a={**common,"operation":op,"control":c,"once":True,"globalInputPosted":False}
                if op=="index-title":a["nativeValue"]=m.MESSAGE
                emit("index-"+phase+"-action.json",a)
            for phase in ("staged","unstaged","draft","committed"):
                file="index-"+phase+".png";emit("index-"+phase+"-screenshot.json",{**common,"path":file,"sha256":screen(file)})
            request={**common,"binary":binary,"bundle":bundle,"operation":"targeted native Cmd+Q","globalInputPosted":False,"signalSent":False,"permissionsChanged":False,"foregroundVerified":True,"accessibilityExistingGrant":True,"eventExistingGrant":True}
            retired={"pid":201,"window":88,"binary":binary,"bundle":bundle,**dict.fromkeys(("pidAbsent","runningApplicationAbsent","exactBundleNotRunning","windowAbsent","windowServerAvailable"),True)}
            emit("index-exit.json",{"kernelIdentity":k,"request":request,"retired":retired,"exitCode":0,"postExitGit":after})
            emit("index-cleanup.json",{"fixtureRemoved":True,"profileRemoved":True,"bundleOrInstallRemoved":True,"noFixtureAppRunning":True,"forcedCleanup":False,"realProfileAbsent":True,"signedAssetUnchanged":True,"baselineAdmission":False})
            self.assertTrue(m.verify_receipts(out)["nativeReceiptsVerified"])
            for key,value in (("ancestorRole","AXList"),("ancestorSubrole","foreign"),("ownerPanel",{"role":"AXGroup","subrole":"AXTabPanel","title":"Foreign","description":"FixtureRepo","bounds":frame})):
                files=("index-staged-locator.json","index-staged-action.json")
                originals=[json.loads((out/f).read_text()) for f in files]
                for f,row in zip(files,originals):emit(f,{**row,"control":{**row["control"],key:value}})
                with self.assertRaises(ValueError):m.verify_receipts(out)
                for f,row in zip(files,originals):emit(f,row)
            for key,value in (("checked",True),("checked",0),("role","AXButton"),("subrole","Unknown"),("ancestorRole","AXWindow"),("ancestorLabel","Foreign"),("label","Other"),("pressAvailable",False),("bounds",[900,900,950,950])):
                emit("index-scope-after.json",{**scope_after,"control":{**scope_after["control"],key:value}})
                with self.assertRaises(ValueError):m.verify_receipts(out)
                emit("index-scope-after.json",scope_after)
            emit("index-scope-git.json",staged)
            with self.assertRaises(ValueError):m.verify_receipts(out)
            emit("index-scope-git.json",before)
            emit("index-scope-before.json",scope_after)
            with self.assertRaises(ValueError):m.verify_receipts(out)
            for file in ("index-scope-locator.json","index-scope-action.json"):(out/file).unlink()
            self.assertTrue(m.verify_receipts(out)["nativeReceiptsVerified"])
            emit("index-scope-before.json",scope_before)
            with self.assertRaises(ValueError):m.verify_receipts(out)
            emit("index-scope-locator.json",scope_before)
            emit("index-scope-action.json",{**common,"operation":"index-scope","control":scope,"once":True,"globalInputPosted":False})
            self.assertTrue(m.verify_receipts(out)["nativeReceiptsVerified"])
            for file,field,value in (("index-staged-action.json","once",False),("index-title-action.json","nativeValue","invalid"),("index-clean-grid-precondition.json","head","e"*40),("index-committed-screenshot.json","sha256","0"*64),("index-cleanup.json","forcedCleanup",True),("index-exit.json","exitCode",1),("index-copied-package.json","nativeCodeSignVerified",False),("index-repositories-action.json","globalInputPosted",True),("index-repositories-locator.json","bounds",[900,900,950,950]),("index-committed-screenshot.json","path","index-staged.png")):
                original=json.loads((out/file).read_text());emit(file,{**original,field:value})
                with self.assertRaises(ValueError):m.verify_receipts(out)
                emit(file,original)
            for key,value in (("id","foreign"),("role","AXButton"),("bounds",[900,900,950,950]),("selected",False),("kernelIdentity",{**k,"pid":"202"})):
                files=("index-staged-locator.json","index-staged-action.json")
                originals=[json.loads((out/f).read_text()) for f in files]
                for f,row in zip(files,originals):emit(f,{**row,"control":{**row["control"],"repoTab":{**row["control"]["repoTab"],key:value}}})
                with self.assertRaises(ValueError):m.verify_receipts(out)
                for f,row in zip(files,originals):emit(f,row)
            ingress=json.loads((out/"index-actual-ingress.json").read_text())
            for key,value in (("exe","/foreign/app"),("profile","/foreign/profile")):
                emit("index-actual-ingress.json",{**ingress,"runtime":{**ingress["runtime"],key:value}})
                with self.assertRaises(ValueError):m.verify_receipts(out)
            emit("index-actual-ingress.json",ingress)
            emit("index-actual-ingress.json",{**ingress,"selected":{**ingress["selected"],"screenshot":"index-staged.png"}})
            with self.assertRaises(ValueError):m.verify_receipts(out)
            emit("index-actual-ingress.json",ingress)
    def test_workflow_exact_signed_mac_index_only(self):
        source=(ROOT/".github/workflows/e2e-regression.yml").read_text()
        self.assertEqual(source.count("scenario: core-git-index-commit, runner: macos-26-intel}"),1)
        self.assertNotIn("scenario: core-open-restart-grid-only}",source)
        self.assertNotIn("runner: windows-2025",source)
        self.assertIn('GE_MAC_INDEX_ONLY: "1"',source)
        self.assertIn('GE_MAC_INDEX_ACTION_ONLY: "1"',source);self.assertNotIn('GE_MAC_INDEX_CENSUS_ONLY: "1"',source)
        self.assertIn("scripts/e2e-packaged-macos-index-commit.py",source);self.assertNotIn("--census",source)
        self.assertIn("download-prior",source)
        self.assertEqual(source.count("python -B scripts/e2e-signed-macos-core-matrix-scope.py"),2)
        self.assertNotIn("cargo ",source);self.assertNotIn("tauri build",source)
    def test_diagnostic_census_owned_categorical_and_no_action(self):
        import copy
        k={"pid":"201","parentPid":"200","uid":"501","euid":"501","startSeconds":"1000","startMicroseconds":"1","binary":"/fixture/app"}
        runtime={"pid":201,"window":88,"kernelIdentity":k};frame=[0,0,800,600];repo="/fixture/FixtureRepo";box=[10,20,50,60]
        common={"pid":201,"window":88,"kernelIdentity":k}
        tab={**common,"id":m.restartproof.ids(repo,"macos")["tab"],"role":"AXRadioButton","bounds":box,"selected":True,"enabled":True}
        root={"slot":0,"pid":201,"role":"AXWindow","subrole":"","labels":{},"bounds":frame,"contained":True}
        anc={**root,"slot":1,"role":"AXGroup","bounds":[0,0,300,300]}
        target={**root,"slot":2,"role":"AXButton","labels":{"AXTitle":"Stage all"},"bounds":box}
        row={**common,"schema":"macos-index-owned-census-v1","operation":"index-census","windowBounds":frame,"repoTab":tab,"ownedNodes":3,"visited":3,"prunedNativeChrome":[],"foreignContentTraversed":False,"candidates":[{"path":[root,anc,target],"enabled":True,"pressAvailable":True,"actionStatus":0}],"locatorOnly":True,"noAction":True,"baselineAdmission":False}
        self.assertEqual(m.validate_census(row,runtime,frame,repo),row)
        unavailable=copy.deepcopy(row);unavailable["candidates"][0]["path"][1].update(bounds=[],contained=False)
        self.assertEqual(m.validate_census(unavailable,runtime,frame,repo),unavailable)
        for bounds in ([10,20,10,60],[10,20,50,20]):
            invalid=copy.deepcopy(row);invalid["candidates"][0]["path"][1].update(bounds=bounds,contained=False)
            with self.assertRaises(ValueError):m.validate_census(invalid,runtime,frame,repo)
        for key,val in (("noAction",False),("locatorOnly",False),("foreignContentTraversed",True),("baselineAdmission",True),("ownedNodes",1)):
            with self.assertRaises(ValueError):m.validate_census({**row,key:val},runtime,frame,repo)
        for key,val in (("pid",202),("labels",{"AXTitle":"arbitrary"}),("slot",1),("bounds",[900,900,950,950]),("role","foreign text")):
            changed=copy.deepcopy(row);changed["candidates"][0]["path"][-1][key]=val
            with self.assertRaises(ValueError):m.validate_census(changed,runtime,frame,repo)
        driver=(ROOT/"scripts/e2e-packaged-macos-index-commit.py").read_text()
        branch='ce['+driver.split('        ce=dict(env);ce[',1)[1].split('        if not census_only:',1)[0]
        self.assertIn('observe("index-census",ce)',branch);self.assertNotIn('action(',branch)
        self.assertIn('ce["GE_MAC_RESTART_LOCATE_ONLY"]="1"',branch);self.assertIn('ce.get("GE_MAC_INDEX_ACTION_ONLY")=="1"',branch);self.assertIn('ce.get("GE_MAC_INDEX_CENSUS_ONLY") is None',branch)
        self.assertNotIn('ce.pop("GE_MAC_INDEX_ACTION_ONLY"',branch)
        self.assertIn('require(not census_only or op in ("restart-repositories","restart-grid","index-scope")',driver)
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        block=swift.split('if operation=="index-census" {',1)[1].split('let phaseLabels=',1)[0]
        self.assertNotIn('AXUIElementPerformAction',block);self.assertNotIn('postToPid',block)
        self.assertIn('env["GE_MAC_INDEX_ACTION_ONLY"]=="1" && env["GE_MAC_INDEX_CENSUS_ONLY"]==nil && env["GE_MAC_RESTART_LOCATE_ONLY"]=="1"',block)
        self.assertIn('walkOwnedAX(ax,rect)',block);self.assertIn('labels.contains(value)',block)
        self.assertIn('r.minX<r.maxX,r.minY<r.maxY',block)
        self.assertIn('need(operation=="index-scope" || operation=="index-census"',swift)
    def test_scope_only_exact_paths(self):
        s=load("scope","e2e-signed-macos-index-scope.py")
        paths=list(s.PINS)+[s.SELF];s.validate_paths(paths)
        for bad in (paths[:-1],paths+[paths[0]],paths+["src/real.ts"]):
            with self.assertRaises(ValueError):s.validate_paths(bad)
if __name__=="__main__":unittest.main()
