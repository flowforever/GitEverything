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
        rows["restart-"+phase+".json"]={"runtime":r,"selected":i}
        scan={"visited":10,"ownedNodes":9,"windowRect":[0,0,400,300],"prunedNativeChrome":[{"references":["AXFullScreenButton","AXZoomButton"],"subrole":"AXFullScreenButton","bounds":[50,10,66,26],"ownerStatus":-25202,"observedPid":0}],"foreignContentTraversed":False}
        rows[phase+"-kernel-readiness.json"]={"kernelIdentity":identity,"identity":{**i,"start":start},"window":{**i,"foregroundVerified":True,"ready":{"label":"Repositories","role":"AXRadioButton","domId":"work-tab-repositories","group":"Work documents","enabled":True,"existingGrant":True,"bounds":[100,10,150,40],"axTraversal":scan}}}
        rows[phase+"-readiness-attempts.jsonl"]=[{"attempt":1,"pid":p,"window":window,"kind":"read-only-rejected","detail":"AX_OWNER_REJECT"},{"attempt":2,"pid":p,"window":window,"kind":"read-only-ready","traversal":scan}]
        rows[phase+"-kernel-exit.json"]={"kernelIdentity":identity,"exitCode":0,"request":{**i,"operation":"targeted native Cmd+Q","permissionsChanged":False,"globalInputPosted":False,"signalSent":False},"retired":{**i,**{x:True for x in ("pidAbsent","runningApplicationAbsent","exactBundleNotRunning","windowAbsent","windowServerAvailable")}}}
    rows["restart-duplicate.json"]={"primaryKernelIdentity":ks[0],"primaryPid":200,"duplicatePid":201,"duplicateKernelIdentity":k(201,1777770005),"exitCode":0,"observations":2,**{x:True for x in ("onlyPrimaryWindow","primaryIdentityUnchanged","duplicateAbsent","sameProfile")}}
    rows["duplicate-first-kernel-roster.json"]={"kernelIdentity":ks[0],"duplicateKernelIdentity":k(201,1777770005),"pid":200,"duplicatePid":201,"onlyPrimaryWindow":True,"duplicateRetired":False}
    rows["duplicate-final-kernel-roster.json"]={"kernelIdentity":ks[0],"pid":200,"window":10,"primaryLaunch":"1777770000:12","duplicatePid":201,"onlyPrimaryWindow":True,"duplicateRetired":True,"bundlePids":[200]}
    rows["duplicate-final-pid-absence.json"]={"pid":201,"returnCode":1,"stdoutEmpty":True,"stderrEmpty":True}
    return rows
class Tests(unittest.TestCase):
    def verify(self,rows):
        with tempfile.TemporaryDirectory() as d:
            for n,r in rows.items():(Path(d)/n).write_text("\n".join(json.dumps(x) for x in r) if n.endswith(".jsonl") else json.dumps(r))
            return m.verify(d)
    def test_linked_kernel_and_readiness_receipts(self):
        r=self.verify(fixture());self.assertTrue(r["exactReadiness"]);self.assertFalse(r["baselineAdmission"])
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
