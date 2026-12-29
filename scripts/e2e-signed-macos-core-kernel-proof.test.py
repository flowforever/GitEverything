"""Offline tests of Mac receipt linkage; no native operations."""
import copy,importlib.util,json,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("macproof",ROOT/"scripts/e2e-signed-macos-core-kernel-proof.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
driver_spec=importlib.util.spec_from_file_location("driver",ROOT/"scripts/e2e-packaged-macos-open-restart.py")
driver=importlib.util.module_from_spec(driver_spec);driver_spec.loader.exec_module(driver)
BINARY="/private/fixture/GitEverything.app/Contents/MacOS/gitdesktop-flowforever"
HOME="/private/fixture/home"
PROFILE=HOME+"/Library/Application Support/io.github.flowforever.gitdesktop"
REAL="/Users/runner/Library/Application Support/io.github.flowforever.gitdesktop"
REPO="/private/fixture/FixtureRepo"
def k(pid,start):
    return {"pid":str(pid),"parentPid":"123","uid":"501","euid":"501","startSeconds":str(start),"startMicroseconds":"12","binary":BINARY}
def fixture():
    rows={
        "restart-initial.json":{"profile":PROFILE,"repo":REPO,"syntheticHome":HOME,"protectedRealProfile":REAL,"profileResolver":"locked-tauri-AppData-HOME","realProfileAbsent":True,"profileAbsentBefore":True},
        "first-registration-observed.json":{"profile":PROFILE,"repo":REPO,"settingsSha256":"a"*64,"exactOneRegistration":True,"realProfileAbsent":True},
        "restart-cleanup.json":{"realProfileAbsent":True}}
    ks=[k(200,1777770000),k(202,1777770010)]
    for phase,identity,window in zip(("first","restored"),ks,(10,11)):
        p=int(identity["pid"]);start=identity["startSeconds"]+":"+identity["startMicroseconds"]
        i={"pid":p,"window":window,"binary":BINARY,"kernelIdentity":identity}
        r={"platform":"macos","pid":p,"exe":BINARY,"start":start,"window":window,"kernelIdentity":identity,"profile":PROFILE}
        rows["restart-"+phase+".json"]={"runtime":r,"selected":i,"git":{"root":REPO,"branch":"main","status":"","remotes":"","head":"a"*40}}
        scan={"visited":10,"ownedNodes":9,"windowRect":[0,0,400,300],"prunedNativeChrome":[{"references":["AXFullScreenButton","AXZoomButton"],"subrole":"AXFullScreenButton","bounds":[50,10,66,26],"ownerStatus":-25202,"observedPid":0}],"foreignContentTraversed":False}
        rows[phase+"-kernel-readiness.json"]={"kernelIdentity":identity,"identity":{**i,"start":start},"window":{**i,"foregroundVerified":True,"ready":{"label":"Repositories","role":"AXRadioButton","domId":"work-tab-repositories","group":"Work documents","enabled":True,"existingGrant":True,"bounds":[100,10,150,40],"axTraversal":scan}}}
        rows[phase+"-readiness-attempts.jsonl"]=[{"attempt":1,"pid":p,"window":window,"kind":"read-only-rejected","detail":"AX_OWNER_REJECT"},{"attempt":2,"pid":p,"window":window,"kind":"read-only-ready","traversal":scan}]
        rows[phase+"-kernel-exit.json"]={"kernelIdentity":identity,"exitCode":0,"request":{**i,"operation":"targeted native Cmd+Q","permissionsChanged":False,"globalInputPosted":False,"signalSent":False},"retired":{**i,**{x:True for x in ("pidAbsent","runningApplicationAbsent","exactBundleNotRunning","windowAbsent","windowServerAvailable")}}}
    rows["restored-grid-precondition.json"]={"schema":"macos-grid-synthetic-precondition-v1","repo":REPO,"registered":REPO,"git":rows["restart-first.json"]["git"],"pid":202,"window":11,"kernelIdentity":ks[1],"baselineAdmission":False}
    grid=driver.prooflib.ids(REPO,"macos")["grid"]
    base={"pid":202,"window":11,"operation":"restart-grid","role":"AXButton","kernelIdentity":ks[1]}
    rows["202-restart-grid-locator.json"]={**base,"locatorOnly":True,"bounds":[110,120,200,150]}
    rows["202-restart-grid-action.json"]={**base,"globalInputPosted":False,"id":grid}
    rows["restart-duplicate.json"]={"primaryKernelIdentity":ks[0],"primaryPid":200,"duplicatePid":201,"duplicateKernelIdentity":k(201,1777770005),"exitCode":0,"observations":2,**{x:True for x in ("onlyPrimaryWindow","primaryIdentityUnchanged","duplicateAbsent","sameProfile")}}
    rows["duplicate-first-kernel-roster.json"]={"kernelIdentity":ks[0],"duplicateKernelIdentity":k(201,1777770005),"pid":200,"duplicatePid":201,"onlyPrimaryWindow":True,"duplicateRetired":False}
    rows["duplicate-final-kernel-roster.json"]={"kernelIdentity":ks[0],"pid":200,"window":10,"primaryLaunch":"1777770000:12","duplicatePid":201,"onlyPrimaryWindow":True,"duplicateRetired":True,"bundlePids":[200]}
    rows["duplicate-final-pid-absence.json"]={"pid":201,"returnCode":1,"stdoutEmpty":True,"stderrEmpty":True}
    return rows
class Tests(unittest.TestCase):
    def verify(self,rows,grid_only=False):
        with tempfile.TemporaryDirectory() as d:
            for n,r in rows.items():(Path(d)/n).write_text("\n".join(json.dumps(x) for x in r) if n.endswith(".jsonl") else json.dumps(r))
            return (m.verify_grid_only if grid_only else m.verify)(d)
    def test_linked_kernel_and_readiness_receipts(self):
        r=self.verify(fixture());self.assertTrue(r["exactReadiness"]);self.assertFalse(r["baselineAdmission"])
    def test_grid_only_excludes_duplicate_and_retains_native_identity(self):
        rows=fixture()
        for name in list(rows):
            if name.startswith("duplicate-") or name=="restart-duplicate.json":del rows[name]
        rows["grid-only-scope.json"]={"mode":"macos-persisted-grid-only","duplicateAttempted":False,"duplicateClaim":False,"caseAdmitted":False,"baselineAdmission":False}
        result=self.verify(rows,True)
        self.assertFalse(result["duplicateClaim"]);self.assertFalse(result["caseAdmitted"]);self.assertNotIn("duplicate",result)
        with self.assertRaises(ValueError):self.verify(rows)
        for name in ("restart-duplicate.json","duplicate-first-kernel-roster.json","signed-core-open-restart.json","macos-kernel-proof.json"):
            with self.assertRaises(ValueError):self.verify({**rows,name:{}},True)
        for name,change in (("grid-only-scope.json",{"duplicateAttempted":True}),("202-restart-grid-action.json",{"globalInputPosted":True}),("restored-kernel-exit.json",{"exitCode":1})):
            bad=copy.deepcopy(rows);bad[name].update(change)
            with self.assertRaises(ValueError):self.verify(bad,True)
    def test_foreign_identity_disabled_wrong_group_and_bad_exit_rejected(self):
        cases=[
            ("restart-initial.json",lambda r:r.update(profile=REAL)),
            ("restart-initial.json",lambda r:r.update(realProfileAbsent=False)),
            ("restart-initial.json",lambda r:r.update(syntheticHome="/different/home")),
            ("first-registration-observed.json",lambda r:r.update(profile=REAL)),
            ("first-registration-observed.json",lambda r:r.update(exactOneRegistration=False)),
            ("first-registration-observed.json",lambda r:r.update(settingsSha256="bad")),
            ("restart-cleanup.json",lambda r:r.update(realProfileAbsent=False)),
            ("restart-restored.json",lambda r:r["runtime"].update(profile=REAL)),            ("first-kernel-readiness.json",lambda r:r["window"]["ready"].update(enabled=False)),
            ("first-kernel-readiness.json",lambda r:r["window"]["ready"].update(group="Work queues")),
            ("first-kernel-readiness.json",lambda r:r["window"]["ready"].update(domId="work-tab-mywork")),
            ("first-kernel-exit.json",lambda r:r["request"].update(kernelIdentity=k(999,1777770000))),
            ("first-kernel-exit.json",lambda r:r["retired"].update(pidAbsent=False)),
            ("restart-restored.json",lambda r:r["runtime"].update(start="old")),
            ("restart-duplicate.json",lambda r:r.update(observations=0)),
            ("restart-duplicate.json",lambda r:r.update(duplicateKernelIdentity=k(999,1777770005))),
            ("duplicate-final-kernel-roster.json",lambda r:r.update(bundlePids=[200,201])),
            ("duplicate-final-kernel-roster.json",lambda r:r.update(duplicateRetired=False)),
            ("duplicate-final-kernel-roster.json",lambda r:r.update(window=11)),
            ("duplicate-final-kernel-roster.json",lambda r:r.update(duplicatePid=999)),
            ("duplicate-final-kernel-roster.json",lambda r:r.update(primaryLaunch="old")),
            ("duplicate-final-kernel-roster.json",lambda r:r.update(duplicateKernelIdentity=k(201,1777770005))),
            ("duplicate-final-pid-absence.json",lambda r:r.update(returnCode=0)),
            ("duplicate-final-pid-absence.json",lambda r:r.update(stdoutEmpty=False)),
            ("duplicate-final-pid-absence.json",lambda r:r.update(stderrEmpty=False))]
        for file,mut in cases:
            rows=copy.deepcopy(fixture());mut(rows[file])
            with self.subTest(file=file),self.assertRaises(ValueError):self.verify(rows)
    def test_native_chrome_only_and_unknown_owner_fail_closed(self):
        scan=fixture()["first-kernel-readiness.json"]["window"]["ready"]["axTraversal"]
        self.assertEqual(m.traversal(scan),scan)
        for edit in ({"references":["AXGroup"]},{"bounds":[100,10,120,26]},{"subrole":"AXButton"},{"references":["AXCloseButton","AXMinimizeButton"]}):
            bad=copy.deepcopy(scan);bad["prunedNativeChrome"][0].update(edit)
            with self.assertRaises(ValueError):m.traversal(bad)
        for edit in ({"foreignContentTraversed":True},{"visited":12},{"ownedNodes":0}):
            bad=copy.deepcopy(scan);bad.update(edit)
            with self.assertRaises(ValueError):m.traversal(bad)
    def test_exact_private_home_correction_scope(self):
        spec=importlib.util.spec_from_file_location("scope",ROOT/"scripts/e2e-signed-winmac-open-restart-scope.py")
        scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
        static_paths=list(scope.STATIC_CORRECTION_PATHS)
        scope.validate_static_correction_delta(static_paths)
        for bad in (static_paths[:-1],static_paths+["src/App.tsx"],static_paths+[static_paths[0]]):
            with self.assertRaises(ValueError):scope.validate_static_correction_delta(bad)
        grid_paths=list(scope.GRID_CORRECTION_PATHS)
        scope.validate_grid_correction_delta(grid_paths)
        for bad in (grid_paths[:-1],grid_paths+["src/App.tsx"],grid_paths+[grid_paths[0]]):
            with self.assertRaises(ValueError):scope.validate_grid_correction_delta(bad)
        paths=list(scope.HOME_CORRECTION_PATHS)
        scope.validate_home_correction_delta(paths)
        for bad in (paths[:-1],paths+["src/App.tsx"],paths+[paths[0]]):
            with self.assertRaises(ValueError):scope.validate_home_correction_delta(bad)
    def test_private_home_exact_profile_and_negative_aliases(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d).resolve()/ "fixture";real=Path(d).resolve()/ "runner"
            root.mkdir();(real/"Library/Application Support").mkdir(parents=True)
            synthetic,profile,protected=driver.profile_paths(root,real)
            env={"HOME":str(synthetic),"GD_SETTINGS_DIR":str(profile)}
            self.assertEqual(driver.profile_guard(root,real,env,prepared=False),profile)
            profile.mkdir(parents=True)
            self.assertEqual(driver.profile_guard(root,real,env,prepared=True),profile)
            for change in ({"HOME":str(real)},{"GD_SETTINGS_DIR":str(protected)}):
                with self.assertRaises(ValueError):driver.profile_guard(root,real,{**env,**change},prepared=True)
            protected.mkdir()
            with self.assertRaises(ValueError):driver.profile_guard(root,real,env,prepared=True)
            protected.rmdir();profile.rmdir();profile.symlink_to(real,target_is_directory=True)
            with self.assertRaises(ValueError):driver.profile_guard(root,real,env,prepared=True)
    def test_grid_census_diagnostic_only_and_rejects_foreign_or_unbounded_rows(self):
        identity=k(202,1777770010)
        ids=driver.prooflib.ids(REPO,"macos")
        scan=fixture()["restored-kernel-readiness.json"]["window"]["ready"]["axTraversal"]
        candidate={"role":"AXStaticText","identifiers":{"dom":"gridOption","identifier":"unavailable"},"labels":["FixtureRepo"],"enabled":"unavailable","selected":"unavailable","listboxAncestorCount":1,"pressAvailable":False,"actionStatus":0,"insideWindow":True,"bounds":[100,100,200,150]}
        row={"pid":202,"window":11,"operation":"restart-grid-diagnostic","locatorOnly":True,"readOnly":True,"globalInputPosted":False,"expectedGridId":ids["grid"],"expectedTabId":ids["tab"],"expectedListId":"repo-list-_private_fixture_FixtureRepo","listboxDescendants":1,"candidates":[candidate],"kernelIdentity":identity,**scan}
        # Unknown actual native role may be *reported*, never authorized as
        # a click target without a subsequent exact reviewed correction.
        self.assertEqual(m.grid_diagnostic(row,REPO,11,identity),row)
        with self.assertRaises(ValueError):m.grid_diagnostic(row,REPO,11,identity,require_assessment=True)
        report={"titleClass":"aggregate-other","descriptionClass":"unavailable","checks":{**dict.fromkeys(m.GRID_CHECKS,True),"targetName":False},"gridMatches":1,"listMatches":1,"listAncestorCount":1,"cfAncestorCount":1,"tabMatches":1,"tabGroupCount":1,"actionStatus":0,"accepted":False}
        augmented={**row,"staticGridAssessments":[report]}
        self.assertEqual(m.grid_diagnostic(augmented,REPO,11,identity,require_assessment=True),augmented)
        for assessments in ([],[report,report],[{**report,"titleClass":"arbitrary text"}]):
            with self.assertRaises(ValueError):m.grid_diagnostic({**row,"staticGridAssessments":assessments},REPO,11,identity,require_assessment=True)
        for edit in ({"locatorOnly":False},{"globalInputPosted":True},{"foreignContentTraversed":True},{"window":10},{"expectedGridId":"other"},{"listboxDescendants":999},{"candidates":[candidate]*65},{"outcome":"passed"}):
            with self.subTest(edit=edit),self.assertRaises(ValueError):m.grid_diagnostic({**row,**edit},REPO,11,identity)
        for edit in ({"labels":["private data"]},{"identifiers":{"dom":"/foreign","identifier":"unavailable"}},{"binaryAXValue":4},{"pressAvailable":"true"},{"bounds":[1,2,1,3]}):
            with self.subTest(edit=edit),self.assertRaises(ValueError):m.grid_diagnostic({**row,"candidates":[{**candidate,**edit}]},REPO,11,identity)
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        block=swift.split('if operation == "restart-grid-diagnostic" {',1)[1].split("let allowedOps:",1)[0]
        self.assertIn('GE_MAC_RESTART_LOCATE_ONLY',block)
        self.assertIn('walkOwnedAX(ax,rect)',block)
        self.assertIn('ensureForeground()==rect',block)
        self.assertNotIn('AXUIElementPerformAction',block)
        self.assertNotIn('AXUIElementSetAttributeValue',block)
        self.assertNotIn('postToPid',block)
        self.assertIn('else {match=["AXRow","AXRadioButton","AXButton","AXListBoxOption","AXOption"].contains(role) && matchesId(item,gridId)}',swift)
        self.assertIn('if role=="AXStaticText" {staticWitness=staticGridException(row,rows);match=staticWitness != nil}',swift)
        source=(ROOT/"scripts/e2e-packaged-macos-open-restart.py").read_text()
        self.assertIn('grid_diagnostic(window,"before-repositories")',source)
        self.assertIn('grid_diagnostic(window,"after-repositories")',source)
        self.assertIn('grid_diagnostic(window,"grid-locator-failure",screenshot=True)\n            raise',source)
        self.assertEqual(source.count('grid=op(window,"restart-grid",once=True)'),1)
        self.assertIn('shot=root/("restored-"+phase+"-owned.png")',source)
    def test_static_grid_exact_witness_and_negative_identity_geometry(self):
        identity=k(202,1777770010);grid=driver.prooflib.ids(REPO,"macos")["grid"]
        rect=[320,71,1600,871];tb=[346,258,647,310];lb=[333,212,1287,328];nav=[545,74,664,106]
        witness={"gridId":grid,"name":"FixtureRepo","nameClass":"fixed-name","role":"AXStaticText","listboxId":"repo-list-listbox","listboxName":"Repositories","listboxRole":"AXList","repositoryTabId":"work-tab-repositories","repositoryTabSelected":True,"targetBounds":tb,"listboxBounds":lb,"repositoryTabBounds":nav,"ownedGridMatches":1,"ownedListboxMatches":1,"listboxAncestorCount":1,"enabled":True,"pressAvailable":True,"actionStatus":0}
        base={"pid":202,"window":11,"operation":"restart-grid","role":"AXStaticText","kernelIdentity":identity}
        loc={**base,"bounds":tb,"locatorOnly":True,"staticGrid":witness}
        action={**base,"id":grid,"globalInputPosted":False,"staticGrid":copy.deepcopy(witness)}
        self.assertEqual(m.grid_action_pair(loc,action,REPO,11,identity,rect),witness)
        for key,value in (("gridId","foreign"),("name","FixtureRepo foreign"),("nameClass","aggregate-other"),("nameClass","aggregate-main"),("nameClass","aggregate-path-main"),("nameClass","other"),("nameClass","FixtureRepo · /foreign"),("listboxId","other"),("listboxName","other"),("listboxRole","AXGroup"),("repositoryTabSelected",False),("ownedGridMatches",2),("ownedListboxMatches",2),("listboxAncestorCount",0),("enabled",False),("pressAvailable",False),("actionStatus",-25200),("listboxBounds",[333,212,500,328]),("repositoryTabBounds",[1,2,3,4])):
            with self.subTest(key=key),self.assertRaises(ValueError):
                m.grid_action_pair({**loc,"staticGrid":{**witness,key:value}},action,REPO,11,identity,rect)
        for bad in ({**action,"staticGrid":{**witness,"enabled":1}},{**action,"staticGrid":{**witness,"listboxBounds":[333,212,1286,328]}},{**action,"pid":203},{**action,"globalInputPosted":True},{**action,"role":"AXButton"}):
            with self.assertRaises(ValueError):m.grid_action_pair(loc,bad,REPO,11,identity,rect)
        tooltip={**witness,"nameClass":"frozen-tooltip"}
        self.assertEqual(m.grid_action_pair({**loc,"staticGrid":tooltip},{**action,"staticGrid":tooltip},REPO,11,identity,rect),tooltip)
        with self.assertRaises(ValueError):m.grid_action_pair({**loc,"staticGrid":tooltip},action,REPO,11,identity,rect)
        main={**witness,"nameClass":"frozen-visible-main"}
        self.assertEqual(m.grid_action_pair({**loc,"staticGrid":main},{**action,"staticGrid":main},REPO,11,identity,rect),main)
        with self.assertRaises(ValueError):m.grid_action_pair({**loc,"staticGrid":main},action,REPO,11,identity,rect)
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        block=swift.split("func staticGridAssessment",1)[1].split("func gridAssessments",1)[0]
        for guard in ('nodeRole(item)=="AXStaticText"','attr(item,"AXDOMIdentifier") as? String==gridId','matchesId(item,gridId)','nameClass != nil','positive(item)','gridMatches==1','lists.count==1','nodeRole($0)=="AXList"','matchesId($0,"repo-list-listbox")','exactName($0,"Repositories")','outer.contains($0)','CFEqual($0,candidate)','cfAncestorCount==1','tabs.count==1','actualSelected($0.item)','actionStatus == .success','kAXPressAction','repositoryControl($0,rect)','checks.values.allSatisfy'):
            self.assertIn(guard,block)
        self.assertIn('if name=="FixtureRepo · "+repo{return "frozen-tooltip"}',swift)
        self.assertIn('if name=="FixtureRepo"{return "fixed-name"}',swift)
        self.assertIn('return "aggregate-other"',swift)
        self.assertIn('return staticGridAssessment(row,rows,rect).1',swift)
        self.assertIn('STATIC_GRID_PREDICATES',swift)
        self.assertNotIn("AXUIElementPerformAction",block);self.assertNotIn("postToPid",block)
        self.assertIn("newWitness==staticWitness",swift)
    def test_categorical_grid_predicates_names_counts_and_failure_diagnostics(self):
        row={"titleClass":"frozen-tooltip","descriptionClass":"unavailable","checks":dict.fromkeys(m.GRID_CHECKS,True),"gridMatches":1,"listMatches":1,"listAncestorCount":1,"cfAncestorCount":1,"tabMatches":1,"tabGroupCount":1,"actionStatus":0,"accepted":True}
        self.assertEqual(m.static_grid_assessment(row),row)
        visible={**row,"titleClass":"frozen-visible-main"};self.assertEqual(m.static_grid_assessment(visible),visible)
        for category in ("aggregate-other","aggregate-main","aggregate-path","aggregate-path-main","other","unavailable"):
            refused=copy.deepcopy(row);refused["titleClass"]=category;refused["checks"]["targetName"]=False;refused["accepted"]=False
            self.assertEqual(m.static_grid_assessment(refused),refused)
            with self.assertRaises(ValueError):m.static_grid_assessment({**refused,"accepted":True})
        for change in ({"titleClass":"FixtureRepo /private"},{"gridMatches":2},{"listMatches":0},{"cfAncestorCount":2},{"tabGroupCount":0},{"actionStatus":-25200},{"accepted":False},{"checks":{**row["checks"],"tabSelected":False}},{"checks":{**row["checks"],"targetName":1}}):
            with self.assertRaises(ValueError):m.static_grid_assessment({**row,**change})
        rejected=copy.deepcopy(row);rejected["checks"]["tabRepositoryControl"]=False;rejected["accepted"]=False
        self.assertEqual(m.static_grid_assessment(rejected),rejected)
    def test_native_visible_main_precondition_exact_git_and_identity(self):
        rows=fixture();grid_only=copy.deepcopy(rows)
        for name in list(grid_only):
            if name.startswith("duplicate-") or name=="restart-duplicate.json":del grid_only[name]
        grid_only["grid-only-scope.json"]={"mode":"macos-persisted-grid-only","duplicateAttempted":False,"duplicateClaim":False,"caseAdmitted":False,"baselineAdmission":False}
        self.assertFalse(self.verify(grid_only,True)["caseAdmitted"])
        for bad in ({"repo":"/foreign"},{"registered":"/foreign"},{"pid":999},{"window":12},{"kernelIdentity":k(999,1777770010)},{"baselineAdmission":True},{"git":{**rows["restored-grid-precondition.json"]["git"],"branch":"foreign"}},{"git":{**rows["restored-grid-precondition.json"]["git"],"head":"b"*40}}):
            modified=copy.deepcopy(grid_only);modified["restored-grid-precondition.json"].update(bad)
            with self.assertRaises(ValueError):self.verify(modified,True)
        del grid_only["restored-grid-precondition.json"]
        with self.assertRaises(OSError):self.verify(grid_only,True)
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        self.assertIn('name=="FixtureRepo"+$0+"main"',swift)
        self.assertNotIn('names.contains("aggregate-main")',swift)
        src=(ROOT/"scripts/e2e-packaged-macos-open-restart.py").read_text()
        self.assertLess(src.index('pre_grid=oracle()'),src.index('grid=op(window,"restart-grid",once=True)'))
        self.assertIn('pre_grid==before and pre_grid["branch"]=="main"',src)
    def test_foreign_owner_diagnostics_are_categorical_and_never_authorize(self):
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        header=(ROOT/"test/e2e/packaged/signed-macos-diagnostic-identity.h").read_text()
        witness=swift.split("func rejectedOwnerDiagnostic",1)[1].split("func diagnosticIdentity",1)[0]
        for text in ('snapshot()==first','anchor apple and identifier','SecCodeCheckValidity','parentClass=','pathClass=','appleWebContent='):
            self.assertIn(text,witness)
        for prohibited in ("AXUIElement","attr(","bounds(","AXPress","Process("):
            self.assertNotIn(prohibited,witness)
        branch=swift.split("if ownerStatus != .success || owner != pid {",1)[1].split("result.append(row)",1)[0]
        self.assertIn('typedDiagnosticFailure("owner-rejection"',branch);self.assertIn('need(false,ownerDetail)',branch)
        self.assertIn('AXUIElementGetPid(parent,&current) == .success,current==pid',branch)
        self.assertNotIn("attr(row.item",branch)
        self.assertNotIn("AXUIElementCopyAttributeValue(row.item",branch)
        self.assertNotIn("continue",branch)
        self.assertNotIn("return true",branch)
        self.assertEqual(branch.count("=exactCoreIdentity()"),2)
        self.assertIn("afterWindow.0==beforeWindow.0",branch)
        self.assertIn("afterIdentity==beforeIdentity",branch)
        self.assertIn("ge_foreign_observation",header)
        self.assertIn("a.pbi_start_tvsec!=b.pbi_start_tvsec",header)
        self.assertIn("a.pbi_start_tvusec!=b.pbi_start_tvusec",header)
        self.assertIn("a.pbi_uid != geteuid()",header)
        self.assertIn('strcmp(path,"/System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent")==0',header)
        owner=header.split("static inline int ge_foreign_observation",1)[1]
        self.assertNotIn("printf",owner)
        self.assertNotIn("char *path,",owner)
        spec=importlib.util.spec_from_file_location("scope",ROOT/"scripts/e2e-signed-winmac-open-restart-scope.py")
        scope=importlib.util.module_from_spec(spec);spec.loader.exec_module(scope)
        roster=list(scope.OWNER_DIAGNOSTIC_PATHS);scope.validate_owner_diagnostic_delta(roster)
        for paths in (roster[:-1],roster+[roster[0]],roster+["src/product.rs"]):
            with self.assertRaises(ValueError):scope.validate_owner_diagnostic_delta(paths)
    def test_webkit_extensionkit_diagnostic_adds_categories_not_foreign_authority(self):
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        header=(ROOT/"test/e2e/packaged/signed-macos-diagnostic-identity.h").read_text()
        witness=swift.split("func rejectedOwnerDiagnostic",1)[1].split("func diagnosticIdentity",1)[0]
        roster=witness.split("let known:[(String,String)]=[",1)[1].split("]",1)[0]
        import re
        self.assertEqual(re.findall(r'"(com\.apple\.WebKit\.[A-Za-z.]+)"',roster),[
            "com.apple.WebKit.WebContent.Extension","com.apple.WebKit.WebContent.CaptivePortal.Extension",
            "com.apple.WebKit.WebContent.EnhancedSecurity.Extension","com.apple.WebKit.WebContent",
            "com.apple.WebKit.WebContent.CaptivePortal","com.apple.WebKit.WebContent.EnhancedSecurity"])
        self.assertNotIn("if first[3]==1",witness)
        for required in ("SecCodeCheckValidity(guest,verifyFlags,requirement)==errSecSuccess",
                         'signatureClass="not-verified-exact-apple-webcontent"',"snapshot()==first",
                         "attachmentProved=false","startRelation=","pathDigest.map"):
            self.assertIn(required,witness)
        returned=witness.split('return "foreignKernel=stable-same-user',1)[1]
        self.assertNotIn("pathDigest",returned)
        branch=swift.split("if ownerStatus != .success || owner != pid {",1)[1].split("result.append(row)",1)[0]
        self.assertIn('row.ancestors.count==2 && safeParent=="AXGroup" && parentContained',branch)
        self.assertIn('owner diagnostic admitted parent changed during metadata',branch)
        self.assertIn('typedDiagnosticFailure("owner-rejection"',branch);self.assertIn('need(false,ownerDetail)',branch)
        for banned in ("attr(row.item","AXUIElementCopyAttributeValue(row.item","continue","return true"):
            self.assertNotIn(banned,branch)
        c=header.split("static inline int ge_foreign_observation",1)[1]
        self.assertEqual(c.count("proc_pidpath(target,"),2)
        self.assertIn("memcmp(path,again,(size_t)n+1)!=0",c)
        self.assertIn("CC_SHA256(path,(CC_LONG)n,pathDigest)",c)
        self.assertIn('realpath("/System/Library/Frameworks/WebKit.framework/Versions/A/XPCServices/com.apple.WebKit.WebContent.xpc/Contents/MacOS/com.apple.WebKit.WebContent",resolved)',c)
        self.assertNotIn("realpath(path",c)
        self.assertNotIn("printf",c)
    def test_driver_single_shot_and_bounded_owned_ax(self):
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        driver=(ROOT/"scripts/e2e-packaged-macos-open-restart.py").read_text()
        self.assertNotIn("CFHash",swift);self.assertNotIn(".launchDate",swift)
        for x in ("CFEqual($0,row.item)","queue.count+children.count<=5000","owner==pid","work-tab-repositories","Work documents","groups.count==1","GE_MAC_RESTART_EXPECTED_CONTROL","coreCheck()"):
            self.assertIn(x,swift)
        self.assertIn('window=wait_ready(init,phase,timeout=45)',driver)
        self.assertIn("AX_OWNER_REJECT",swift)
        self.assertIn("knownNativeChrome(row,root,rect)",swift)
        self.assertIn("CFEqual(ref,row.item)",swift)
        self.assertIn("row.ancestors.count==1",swift)
        self.assertIn('row=checked(b.observe(helper,action_env,*args),window)',driver)
        self.assertIn('"restart-duplicate-initial"',driver)
        self.assertIn('try:live(child)',driver)
        self.assertIn('macproof.verify(out)',driver)
        self.assertIn('b.emit(out,"duplicate-final-kernel-roster.json",r)',driver)
        self.assertIn('b.emit(out,"duplicate-final-pid-absence.json",',driver)
if __name__=="__main__":unittest.main()
