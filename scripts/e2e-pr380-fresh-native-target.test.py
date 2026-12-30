import importlib.util,unittest,copy
from pathlib import Path
q=Path(__file__).with_name("e2e-pr380-fresh-native-target.py");spec=importlib.util.spec_from_file_location("target",q);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
class Tests(unittest.TestCase):
 def inputs(self):
  e={"GE_FRESH_PRODUCT":"true","GITHUB_SHA":"a"*40,"GE_FRESH_CURRENT_SOURCE":"a"*40,"GE_FRESH_CURRENT_TREE":"b"*40,"GE_FRESH_CURRENT_HEAD":"c"*40,"GE_FRESH_CURRENT_BASE":m.BASE,"GITHUB_RUN_ID":"77","GE_FIXTURE_SOURCE_SHA":"d"*40,"GE_FIXTURE_SOURCE_TREE":"e"*40,"GE_CURRENT_PRODUCT_MANIFEST_SHA256":"1"*64,"GE_CURRENT_PRODUCT_ARTIFACT_ID":"10","GE_CURRENT_PRODUCT_ARTIFACT_DIGEST":"2"*64}
  source={"sourceSha":e["GITHUB_SHA"],"sourceTree":e["GE_FRESH_CURRENT_TREE"],"prHead":e["GE_FRESH_CURRENT_HEAD"],"base":m.BASE,"productFixTree":m.PRODUCT_TREE,"prNumber":380,"repository":"flowforever/GitEverything","run":77,"attempt":1}
  upload={"artifactId":10,"artifactDigest":"2"*64,"artifactName":"e2e-current-linux-native-product-retained-77-attempt-1","manifestSha256":"1"*64,"source":source}
  expected={"gitdesktop":{"sha256":"3"*64,"size":100},"tauri-driver":{"sha256":"4"*64,"size":200}}
  files={n:{**v,"mode":"0500","dev":2,"ino":i+1,"mtimeNs":3,"ctimeNs":4} for i,(n,v) in enumerate(expected.items())}
  src={"sourceSha":source["sourceSha"],"sourceTree":source["sourceTree"],"currentProductSha":source["sourceSha"],"currentProductTree":source["sourceTree"],"productFixTree":m.PRODUCT_TREE,"producerSource":source,"fixtureSha":e["GE_FIXTURE_SOURCE_SHA"],"fixtureTree":e["GE_FIXTURE_SOURCE_TREE"],"row":"mr-close","manifestSha256":"1"*64,"uploadReceipt":upload,"stage":{"files":files,"stageOnly":True,"nativeLaunch":False,"caseAdmission":False},"appSha256":"3"*64,"driverSha256":"4"*64,"driverSize":200,"historicalAdmission":False,"productionPackage":False,"nativeLaunch":False}
  selected={"paths":["src/edge/b.ts"],"diff":True};session={"witness":"one"}
  proof=[{"stage":"main-before","selected":selected,"session":session},{"stage":"detached-before","selected":selected,"session":session},{"stage":"affirmative-close","closeResponse":"acknowledged","exactRetired":True,"notAutoReopened":True},{"stage":"reopened-draft","draftMatches":True},{"stage":"reopened-state","sessionExact":True,"selectionExact":True,"selected":"expected-nondefault"}]
  r={"sourceSha":source["sourceSha"],"sourceTree":source["sourceTree"],"githubRunId":"77","outcome":"subchecks-passed","journey":"mr-detach","returnMode":"close","currentOnly":True,"localGitUnchanged":True,"remoteWrites":False,"realAccountUsed":False,"caseAdmitted":False,"sourceIdentity":src,"checks":[{"caseId":"GE-APP-006","result":"passed","closeResponse":"acknowledged","proof":proof,"selectedPath":"src/edge/b.ts","initialSelection":["src/edge/a.ts"]}],"applicationSha256":"3"*64}
  root="/tmp/ge-native-e2e.abc";launch={"pid":42,"start":"123"}
  network={"sourceSha":source["sourceSha"],"githubRunId":"77","fixtureRoot":root,"result":"passed","childExitCode":0,"loopbackOnly":True,"credentialEnvironmentAllowlistOnly":True,"capabilitiesDropped":True,"noNewPrivileges":True,"parentNetns":"1","privateNetns":"2","parentMountns":"3","privateMountns":"4"}
  host={"sourceSha":source["sourceSha"],"githubRunId":"77","hostStateUnchanged":True,"childExitCode":0,"hostStateBefore":"same","hostStateAfter":"same"}
  process={"sha256":"3"*64,"allExited":True,"binaryUnchanged":True,"launches":[launch],"fixtureRoot":root}
  rows={"current-forward-source-identity.json":src,"forge-gui-evidence.json":r,"current-normal-retained-post-stage.json":{"privateStageUnchanged":True,"files":files,"historicalAdmission":False,"productionPackage":False},"network-isolation.json":network,"forge-host-isolation-summary.json":host,"shadow-process-summary.json":process,"current-forward-cleanup.json":{"removedExactFixture":True,"childExitCode":0},"actual-proc-exec":{**launch,"actualProcExe":True,"exactProfile":True,"sha256":"3"*64,"fixtureRoot":root,"binary":root+"/gitdesktop"}}
  # JSON roundtrip makes every evidence row independent, as on actual disk.
  import json
  return e,json.loads(json.dumps(rows)),source,upload,expected
 def test_exact_same_host_fresh_source_positive(self):
  p=m.verify_target(*self.inputs());self.assertTrue(p["freshBuild"]);self.assertTrue(p["nativeLaunch"]);self.assertFalse(p["historicalAdmission"]);self.assertFalse(p["productionPackage"])
 def test_reject_old_binary_and_reproduced_selection_default(self):
  for path,value in [(("forge-gui-evidence.json","checks",0,"proof",4,"selectionExact"),False),(("forge-gui-evidence.json","checks",0,"proof",4,"selected"),"initial-default"),(("current-forward-source-identity.json","currentProductSha"),"9ca5fabdc1c7eccdfd8dbb3d8ca317980371f4ab"),(("forge-gui-evidence.json","checks",0,"proof",1,"session"),{"different":True}),(("forge-gui-evidence.json","checks",0,"initialSelection"),["src/edge/b.ts"]),(("current-normal-retained-post-stage.json","files","gitdesktop","ino"),100),(("actual-proc-exec","exactProfile"),False),(("network-isolation.json","capabilitiesDropped"),False),(("current-forward-source-identity.json","uploadReceipt","artifactId"),20),(("forge-gui-evidence.json","checks",0,"proof",3,"draftMatches"),False),(("forge-gui-evidence.json","checks",0,"proof",2,"notAutoReopened"),False)]:
   e,rows,source,upload,expected=self.inputs();target=rows
   for key in path[:-1]:target=target[key]
   target[path[-1]]=value
   with self.assertRaises(ValueError):m.verify_target(e,rows,source,upload,expected)
if __name__=="__main__":unittest.main()
