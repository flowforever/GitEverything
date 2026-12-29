import hashlib,importlib.util,os,pathlib,unittest
from types import SimpleNamespace
from unittest.mock import patch
P=pathlib.Path(__file__).with_name("e2e-pr380-retained-native-download.py")
s=importlib.util.spec_from_file_location("dl",P);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class Tests(unittest.TestCase):
    def test_current_exact_gate_source(self):
        src={"source":"a"*40,"head":"b"*40,"tree":"c"*40}
        env={"GE_RETAINED_CURRENT_SOURCE":src["source"],"GITHUB_SHA":src["source"],"GE_RETAINED_CURRENT_HEAD":src["head"],"GE_RETAINED_CURRENT_TREE":src["tree"],"GE_RETAINED_CURRENT_BASE":"e8bbc5c983421d96f52da8076fc903ea77e4402c"}
        m.current(src,env)
        for k in env:
            with self.assertRaises(ValueError):m.current(src,{**env,k:"other"})
    def test_wrong_auth_or_scope(self):
        env={"GITHUB_ACTIONS":"true","RUNNER_ENVIRONMENT":"github-hosted","RUNNER_OS":"Linux","RUNNER_ARCH":"X64","GITHUB_JOB":"native-linux","GITHUB_EVENT_NAME":"pull_request","GITHUB_REF":"refs/pull/380/merge","GITHUB_HEAD_REF":"fix/mr-close-reopen-selection-retention","GITHUB_BASE_REF":"master","GITHUB_RUN_ATTEMPT":"1","GITHUB_REPOSITORY":"flowforever/GitEverything","GITHUB_REPOSITORY_ID":"1460836179","GITHUB_REPOSITORY_OWNER_ID":"1191872","GITHUB_WORKFLOW_REF":"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/pull/380/merge","GE_NORMAL_RETAINED":"true","GH_TOKEN":"fake-unit-not-credential","GITHUB_WORKSPACE":str(m.ROOT)}
        m.scope(env)
        for k,v in env.items():
            with self.assertRaises((ValueError,OSError)):m.scope({**env,k:"" if k=="GH_TOKEN" else "/other"})
        with self.assertRaises(ValueError):m.scope({**env,"GLAB_TOKEN":"fixture-refused"})
    def test_raw_digest_and_exact_receipt(self):
        raw=b"synthetic-unit-only";h=hashlib.sha256(raw).hexdigest()
        c=SimpleNamespace(OUTER_SIZE=len(raw),OUTER_SHA=h,MANIFEST_SHA="d"*64,EXPECTED={"source":{"sourceSha":"a"*40}})
        r={"artifactId":18191057934,"artifactDigest":h,"manifestSha256":c.MANIFEST_SHA,"source":c.EXPECTED["source"],"producerJobId":162867143116,"producerRunId":52630338797,"producerLogSha256":"3f8ad86463f59d67cba8ed4cc6f310fdb5d12f6370cc5bff5758ec3c70f38d5a"}
        m.verify_bytes(raw,r,c)
        for k in r:
            with self.assertRaises(ValueError):m.verify_bytes(raw,{**r,k:"wrong"},c)
        with self.assertRaises(ValueError):m.verify_bytes(raw+b"!",r,c)
        with self.assertRaises(ValueError):m.verify_bytes(b"x"*len(raw),r,c)
    def test_actual_target_must_have_exact_process_and_affirmative_proof(self):
        from copy import deepcopy
        common=m.module("normal",m.ROOT/"scripts/e2e-current-native-normal-retained.py")
        src="a"*40;tree="b"*40;run="123";app="e281e16c7bffd4170aa1b04eba08d27b942c71bc9ef254933a1284bc7cd22d4a";prod="9ca5fabdc1c7eccdfd8dbb3d8ca317980371f4ab";root="/tmp/ge-native-e2e.synthetic"
        e={"GITHUB_SHA":src,"GE_RETAINED_CURRENT_SOURCE":src,"GE_RETAINED_CURRENT_TREE":tree,"GITHUB_RUN_ID":run}
        context={"sourceSha":src,"sourceTree":tree,"githubRunId":run}
        stage={"files":{n:{**p,"mode":"0400" if n=="test-config.json" else "0500"} for n,p in common.EXPECTED["files"].items()},"stageOnly":True,"nativeLaunch":False,"caseAdmission":False,"artifactId":18191057934,"outerSha256":common.OUTER_SHA,"manifestSha256":common.MANIFEST_SHA,"crcMembers":4,"productionPackage":False,"historicalAdmission":False}
        witness={"stage":"affirmative-close","closeResponse":"acknowledged","exactRetired":True,"notAutoReopened":True}
        proof=[{"stage":"main-before"},{"stage":"detached-before"},witness,{"stage":"reopened-draft","draftMatches":True},{"stage":"reopened-state","sessionExact":True,"selectionExact":True}]
        check={"caseId":"GE-APP-006","result":"passed","closeResponse":"acknowledged","proof":proof}
        rows={
          "current-forward-source-identity.json":{**context,"fixtureSha":"3e1b8ca6b153a9c60a101abd97b770dcb3fa49dd","fixtureTree":"d88f5337e75e0a0966228a775cf01439cdbe1a28","currentProductSha":prod,"currentProductTree":"849e465a610ec48d012249b3393ef8ae3f9ee1bb","manifestSha256":"baed3480d38ada39c3a687de653a543e6181e9fdbbe0ac5272da4d3b32b1f0dd","uploadReceipt":{"artifactId":18191057934,"artifactDigest":common.OUTER_SHA,"manifestSha256":common.MANIFEST_SHA,"source":common.EXPECTED["source"],"producerJobId":162867143116,"producerRunId":52630338797,"producerLogSha256":"3f8ad86463f59d67cba8ed4cc6f310fdb5d12f6370cc5bff5758ec3c70f38d5a"},"row":"mr-close","stage":stage,"appSha256":app},
          "forge-gui-evidence.json":{**context,"outcome":"subchecks-passed","journey":"mr-detach","returnMode":"close","currentOnly":True,"localGitUnchanged":True,"remoteWrites":False,"realAccountUsed":False,"caseAdmitted":False,"sourceIdentity":{"currentProductSha":prod},"checks":[check],"applicationSha256":app},
          "current-normal-retained-post-stage.json":{"privateStageUnchanged":True,"files":stage["files"]},
          "current-normal-retained-runtime.json":common.compare_runtime(common.EXPECTED["runtime"]),
          "network-isolation.json":{**context,"fixtureRoot":root,"result":"passed","childExitCode":0,"loopbackOnly":True,"credentialEnvironmentAllowlistOnly":True,"capabilitiesDropped":True,"noNewPrivileges":True,"parentNetns":"p","privateNetns":"c","parentMountns":"p","privateMountns":"c"},
          "forge-host-isolation-summary.json":{**context,"hostStateUnchanged":True,"childExitCode":0,"hostStateBefore":{},"hostStateAfter":{}},
          "shadow-process-summary.json":{"fixtureRoot":root,"sha256":app,"allExited":True,"binaryUnchanged":True,"launches":[{"pid":123,"start":"1234"}]},
          "actual-proc-exec":{"pid":123,"start":"1234","actualProcExe":True,"exactProfile":True,"fixtureRoot":root,"sha256":app,"binary":root+"/gitdesktop"},
          "current-forward-cleanup.json":{"removedExactFixture":True,"childExitCode":0}}
        self.assertTrue(m.verify_target(e,rows,common)["nativeLaunch"])
        for file,key,value in (("actual-proc-exec","actualProcExe",False),("forge-gui-evidence.json","returnMode","dock"),("current-normal-retained-runtime.json","qualified",False),("current-normal-retained-post-stage.json","privateStageUnchanged",False),("shadow-process-summary.json","launches",[]),("network-isolation.json","loopbackOnly",False),("forge-host-isolation-summary.json","hostStateUnchanged",False),("current-forward-cleanup.json","removedExactFixture",False)):
            x=deepcopy(rows);x[file][key]=value
            with self.assertRaises((ValueError,IndexError)):m.verify_target(e,x,common)
        x=deepcopy(rows);x["forge-gui-evidence.json"]["checks"][0]["proof"][4]["selectionExact"]=False
        with self.assertRaises(ValueError):m.verify_target(e,x,common)
        for mutation in ("runtime-unknown-field","missing-driver","wrong-driver-digest","wrong-config-mode","wrong-upload-source"):
            x=deepcopy(rows);stage=x["current-forward-source-identity.json"]["stage"]
            if mutation=="runtime-unknown-field":x["current-normal-retained-runtime.json"]["fields"]["fake"]={"matches":True,"expected":"v","actual":"v"}
            elif mutation=="missing-driver":stage["files"].pop("tauri-driver")
            elif mutation=="wrong-driver-digest":stage["files"]["tauri-driver"]["sha256"]="0"*64
            elif mutation=="wrong-config-mode":stage["files"]["test-config.json"]["mode"]="0500"
            else:x["current-forward-source-identity.json"]["uploadReceipt"]["source"]={"sourceSha":"0"*40}
            with self.assertRaises(ValueError):m.verify_target(e,x,common)
if __name__=="__main__":unittest.main()
