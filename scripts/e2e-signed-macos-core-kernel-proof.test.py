"""Offline tests of Mac receipt linkage; no native operations."""
import copy,importlib.util,json,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent
spec=importlib.util.spec_from_file_location("macproof",ROOT/"scripts/e2e-signed-macos-core-kernel-proof.py")
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
BINARY="/private/fixture/GitEverything.app/Contents/MacOS/gitdesktop-flowforever"
def k(pid,start):
    return {"pid":str(pid),"parentPid":"123","uid":"501","euid":"501","startSeconds":str(start),"startMicroseconds":"12","binary":BINARY}
def fixture():
    rows={};ks=[k(200,1777770000),k(202,1777770010)]
    for phase,identity,window in zip(("first","restored"),ks,(10,11)):
        p=int(identity["pid"]);start=identity["startSeconds"]+":"+identity["startMicroseconds"]
        i={"pid":p,"window":window,"binary":BINARY,"kernelIdentity":identity}
        r={"platform":"macos","pid":p,"exe":BINARY,"start":start,"window":window,"kernelIdentity":identity}
        rows["restart-"+phase+".json"]={"runtime":r,"selected":i}
        rows[phase+"-kernel-readiness.json"]={"kernelIdentity":identity,"identity":{**i,"start":start},"window":{**i,"foregroundVerified":True,"ready":{"label":"Repositories","role":"AXRadioButton","domId":"work-tab-repositories","group":"Work documents","enabled":True,"existingGrant":True,"bounds":[1,1,10,10]}}}
        rows[phase+"-kernel-exit.json"]={"kernelIdentity":identity,"exitCode":0,"request":{**i,"operation":"targeted native Cmd+Q","permissionsChanged":False,"globalInputPosted":False,"signalSent":False},"retired":{**i,**{x:True for x in ("pidAbsent","runningApplicationAbsent","exactBundleNotRunning","windowAbsent","windowServerAvailable")}}}
    rows["restart-duplicate.json"]={"primaryKernelIdentity":ks[0],"primaryPid":200,"duplicatePid":201,"duplicateKernelIdentity":k(201,1777770005),"exitCode":0,"observations":2,**{x:True for x in ("onlyPrimaryWindow","primaryIdentityUnchanged","duplicateAbsent","sameProfile")}}
    rows["duplicate-first-kernel-roster.json"]={"kernelIdentity":ks[0],"duplicateKernelIdentity":k(201,1777770005),"pid":200,"duplicatePid":201,"onlyPrimaryWindow":True,"duplicateRetired":False}
    rows["duplicate-final-kernel-roster.json"]={"kernelIdentity":ks[0],"pid":200,"window":10,"primaryLaunch":"1777770000:12","duplicatePid":201,"onlyPrimaryWindow":True,"duplicateRetired":True,"bundlePids":[200]}
    rows["duplicate-final-pid-absence.json"]={"pid":201,"returnCode":1,"stdoutEmpty":True,"stderrEmpty":True}
    return rows
class Tests(unittest.TestCase):
    def verify(self,rows):
        with tempfile.TemporaryDirectory() as d:
            for n,r in rows.items():(Path(d)/n).write_text(json.dumps(r))
            return m.verify(d)
    def test_linked_kernel_and_readiness_receipts(self):
        r=self.verify(fixture());self.assertTrue(r["exactReadiness"]);self.assertFalse(r["baselineAdmission"])
    def test_foreign_identity_disabled_wrong_group_and_bad_exit_rejected(self):
        cases=[
            ("first-kernel-readiness.json",lambda r:r["window"]["ready"].update(enabled=False)),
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
    def test_driver_single_shot_and_bounded_owned_ax(self):
        swift=(ROOT/"test/e2e/packaged/signed-macos-normal-quit.swift").read_text()
        driver=(ROOT/"scripts/e2e-packaged-macos-open-restart.py").read_text()
        self.assertNotIn("CFHash",swift);self.assertNotIn(".launchDate",swift)
        for x in ("CFEqual($0,row.item)","queue.count+children.count<=5000","owner==pid","work-tab-repositories","Work documents","groups.count==1","GE_MAC_RESTART_EXPECTED_CONTROL","coreCheck()"):
            self.assertIn(x,swift)
        self.assertIn('window=b.wait_observe(helper,env,["ready",str(init["window"])],time.monotonic()+45,app)',driver)
        self.assertIn('row=checked(b.observe(helper,action_env,*args),window)',driver)
        self.assertIn('"restart-duplicate-initial"',driver)
        self.assertIn('try:live(child)',driver)
        self.assertIn('macproof.verify(out)',driver)
        self.assertIn('b.emit(out,"duplicate-final-kernel-roster.json",r)',driver)
        self.assertIn('b.emit(out,"duplicate-final-pid-absence.json",',driver)
if __name__=="__main__":unittest.main()
