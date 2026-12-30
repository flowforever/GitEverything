// Historical frozen candidates are intentionally separate from canonical Case
// admissions and their landed-tree/full-workflow rules. A candidate manifest
// is immutable, NOT an admitted result. New rows require independent CI audit.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {CELLS as SUPPLEMENTAL_CELLS,isSupplementalCell,expectedRecord as supplementalExpected,verifyRecords as verifySupplemental} from "./e2e-historical-native-supplemental.mjs";
export const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
export const BASELINE={sha:"12e765ef63790bd41900bcd0164e088ae2a8b520",tree:"bdaa0a50a89c8b4f76e02c0655bef056438c1043"};
export const NATIVE_IDS=["GE-APP-001","GE-REP-001","GE-GIT-002","GE-GIT-003","GE-GIT-004","GE-WT-001","GE-WT-002","GE-WT-003"];
export const DESKTOP_CELLS=[["GE-REP-001","windows"],["GE-GIT-003","windows"],["GE-GIT-003","macos"],["GE-GIT-004","windows"],["GE-WT-001","windows"]];
export const SIGNED_CORE_PLATFORMS={"delivery-authenticity":["linux","windows","macos"],"delivery-upgrade-old-profile-rollback":["linux","windows","macos"],"delivery-install-launch-remove":["windows"]};
export const PROOFS={
 native:{file:"test/e2e/catalog/historical-native-proof.json",sha256:"2f815b2fa72324eb4006f6eea567aa85d0565adfa0a3563582a5ac581b9792bb",policy:"native-frozen-historical-v1",run:52113413746,source:"edf4e6300d27e44cb114235b9b1c8c244c596a01",tree:"6241a5b773eac06eed6c8af057de7a0e91a7e32b"},
 desktop:{file:"test/e2e/catalog/historical-desktop-proof.json",sha256:"aba2f53825492da29f6f00d258c7c17f14245b15489524580c3accf6828e0313",policy:"native-frozen-desktop-historical-v1",run:52118199801,source:"8ab71402c47edbb9b2a54f38a72a17c11c1f4aa8",tree:"227020fdbfca6435cb91516d941225949c0f8713"},
 signed:{file:"test/e2e/catalog/historical-signed-proof.json",sha256:"033639e5e647c643f99f440198beef921ee6ee9bfc06ce0561b5d9696a586d6d",policy:"signed-prior-delivery-v1",run:52100149088,source:"65e824068998a0c4ade0506ddbd786241e090520",tree:"26b35425cf22c51585f0449e1569716400f05898"},
};
// Each newly reviewed signed cell has its own exact proof, run, and policy.
export const SIGNED_CELL_PROOFS={
 "core-mr-review-diff":{file:"test/e2e/catalog/historical-signed-mr-review-diff-proof.json",sha256:"84dc80ccfc03d2cbbdfc82a71b471a17a5c0168774619fcefb8c9f12646354e2",policy:"signed-mr-review-diff-linux-historical-v1",run:52449166661,source:"a6a3f7844fed6ca9467e62c1eb3b146bc3798aed",tree:"b87e485cd5e6a63fe960dc31348608d596de60b8",platform:"linux"},
 "delivery-install-launch-remove":{file:"test/e2e/catalog/historical-signed-portable-delivery-proof.json",sha256:"aa370b6b2daab3d6e91d64abebc128a7c79705aede0bb5744137044ee541cca8",policy:"signed-portable-linux-delivery-historical-v1",run:52182979874,source:"8ea4d7bfbbf4f38ef1d106ebaae4dcde44c4a079",tree:"3407a32c214802de4619c8fa01d12e28ce7920e1",platform:"linux"},
 "core-git-index-commit":{file:"test/e2e/catalog/historical-signed-git-commit-proof.json",sha256:"b2ab0eb79d6d48e11b80f5083cfa89c79fcf07de0c4109beb39600736012abc0",policy:"signed-git-index-commit-linux-historical-v1",run:52118247195,source:"8a01b3cc47e1ea9939a5ce00bca1386716981f93",tree:"2c8973c5471bb6357319dffaa8c854462fe22e6a",platform:"linux"},
 "core-worktree-repo":{file:"test/e2e/catalog/historical-signed-worktree-proof.json",sha256:"4fed984084efe5a382a2c723ec68275e4def2265d6d71e8c92930db543a66bdc",policy:"signed-worktree-linux-historical-v1",run:52162751001,source:"bc1bf4936f4a839020cc98cd8823a6d8a0d6452a",tree:"8c3d2a7ac142d8974cccb9c7d380ea7d7b35e7d2",platform:"linux"},
 "core-git-local-sync":{file:"test/e2e/catalog/historical-signed-git-sync-proof.json",sha256:"62592e7dba7ba50d4adf5d3c1d640b1454c0bc5240da4bd581344a22142731f2",policy:"signed-git-local-sync-linux-historical-v1",run:52169766527,source:"5943c875c79b5cbb148dac0e44f90427ba1b88d5",tree:"a754f103f375cd5bf7d993da2b35cd2f08b3f4ff",platform:"linux"},
};
export const SIGNED_MAC_DELIVERY={file:"test/e2e/catalog/historical-signed-macos-delivery-proof.json",sha256:"92ad3eecccb376901f7769540a3f5e565115b3e68ddc379dfe0cb85e86735602",policy:"signed-portable-macos-delivery-historical-v1",run:52200572637,source:"d9b952e8270c7127e8c041afe6182f97db378545",tree:"d606f5d0fe5790021a6dc774e0a34939886505d0",platform:"macos"};
export const SIGNED_WINDOWS_INDEX={id:"core-git-index-commit",platform:"windows",file:"test/e2e/catalog/historical-signed-windows-index-proof.json",sha256:"ed478d8f8341fa41ea058ff81a3dbfa1f4a7726647bdffa6fe880979c9c24cc8",policy:"signed-git-index-commit-windows-historical-v1",run:52427148734,source:"ad64c9ea06b4367b54e7a03f44b5321f786b0c23",tree:"37c7e83475abf9e9e1324a6e89a16d7c5fceddec"};
export const SIGNED_MAC_BETA_CANCEL={"ids":["core-git-local-sync","core-worktree-repo"],"platform":"macos","file":"test/e2e/catalog/historical-signed-macos-beta-cancel-proof.json","sha256":"8e8ac69e8c86ed92cd39af471087cdba5b9ca326130d7872811d30e28dfab8d1","policy":"signed-macos-beta-cancel-composite-historical-v1","run":52628785902,"source":"74808fa009c32e5ecac8e388aea5297ccade3694","tree":"425fb253ca947056cd72d7bd202492274548efc5"};
export function signedMacBetaCancelProof(root=ROOT){
 const p=SIGNED_MAC_BETA_CANCEL,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const d=JSON.parse(b);assert.equal(d.policy,p.policy);assert.equal(d.run,p.run);assert.equal(d.source,p.source);assert.equal(d.tree,p.tree);assert.equal(d.caseAdmitted,false);assert.equal(d.functionalCoverageSeparate,true);assert.deepEqual(d.eligible.map(x=>[x.coreId,x.platform]),p.ids.map(id=>[id,p.platform]));return d;
}
export const SIGNED_MAC_INDEX={id:"core-git-index-commit",platform:"macos",file:"test/e2e/catalog/historical-signed-macos-index-proof.json",sha256:"b0cb3890aa4c8c5ae2f2f65c3fb33d9124af60a3cde65bf80a4038682fb47f27",policy:"signed-git-index-commit-macos-historical-v1",run:52546632072,source:"f9efdce5bd0d233afee8e83d38e88a782927c955",tree:"06c9ea87f891f34c71b9bea6f706ffa0d121452f"};
export const SIGNED_AGENT={id:"core-agent-session",platform:"linux",file:"test/e2e/catalog/historical-signed-agent-session-proof.json",sha256:"f726f95c83be731ac379bc970815c5a8009b630fba4642bdeab1e088bd4a3a79",policy:"signed-agent-session-linux-historical-v1",run:52422416475,source:"f39151bc84371196bb53b79e520cf946179209c9",tree:"4eb9b9804b86354eb9a4747a32ecf23e16e15a8f"};
export function signedAgentProof(root=ROOT){
 const p=SIGNED_AGENT,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const a=JSON.parse(b);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);
 assert.deepEqual(a.eligible,[{coreId:p.id,platform:p.platform,actualLocalSyntheticSession:true,exactPriorContextResumed:true,functionalCasesAdmitted:false,nativeAXObservations:30,nativeInputCount:8,nativeProcessCount:2,noRealAccountProviderOrUnapprovedWrite:true,sameOwnedAppAndCheckout:true}]);return a;
}
export const SIGNED_WIN_SYNC={"id":"core-git-local-sync","platform":"windows","file":"test/e2e/catalog/historical-signed-windows-sync-proof.json","sha256":"2bfa8c836af4e1a04828bc2b30460d6ea84f08e56ed46beaca472208a1092ea2","policy":"signed-git-local-sync-windows-historical-v1","run":52435933172,"source":"6fae6d34a2cf04ee938ce2e175f67c6b4ef7457f","tree":"c57aadfafe2a95538080028552cfd267adb79ba4"};
export function signedWinSyncProof(root=ROOT){
 const p=SIGNED_WIN_SYNC,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const a=JSON.parse(b);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);
 assert.deepEqual(a.eligible,[{"actualSignatureReplay":true,"coreId":"core-git-local-sync","criteria":["file-remote-fetch-pull-push-exact-refs","cancel-dirty-protection-no-write"],"exactNativeReceipts":true,"nativeReceiptSha256":"a7a2d2d26f02512c7773c0a3274127bc9c01b5e798f43999b32191133ad29226","normalExitDirtyGitUnchanged":true,"platform":"windows"}]);return a;
}
export function signedWindowsIndexProof(root=ROOT){
 const p=SIGNED_WINDOWS_INDEX,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const a=JSON.parse(b);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);
 assert.deepEqual(a.eligible,[{coreId:p.id,platform:p.platform,criteria:["stage-unstage-exact-index-working-bytes","commit-exact-parent-tree-message-clean-index"],nativeReceiptSha256:"0ef443d4426ab5974ded5c4de2e7ca796d1d8488b227e5b2b55a4a34e5878ef9",exactNativeReceipts:true,normalExitCleanGit:true,actualSignatureReplay:true}]);return a;
}
export function signedMacIndexProof(root=ROOT){
 const p=SIGNED_MAC_INDEX,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const a=JSON.parse(b);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);
 assert.deepEqual(a.eligible,[{coreId:p.id,platform:p.platform,criteria:["stage-unstage-exact-index-working-bytes","commit-exact-parent-tree-message-clean-index"],nativeReceiptSha256:"dbe4cfa5179a5d64aec0c5235317d316abca60f5fec038193e0388c0f8b118bc",exactNativeReceipts:true,normalExitCleanGit:true,actualSignatureReplay:true}]);return a;
}
export function signedMacProof(root=ROOT){
 const p=SIGNED_MAC_DELIVERY,bytes=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(bytes).digest("hex"),p.sha256);
 const a=JSON.parse(bytes);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);assert.equal(a.eligible.length,1);assert.equal(a.eligible[0].coreId,"delivery-install-launch-remove");assert.equal(a.eligible[0].platform,"macos");
 return a;
}
export function signedProof(id,root=ROOT){
 const p=SIGNED_CELL_PROOFS[id];assert.ok(p,"unreviewed signed core cell");
 const bytes=readFileSync(path.join(root,p.file));
 assert.equal(createHash("sha256").update(bytes).digest("hex"),p.sha256,"signed core manifest changed");
 const a=JSON.parse(bytes);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);
 assert.equal(a.eligible.length,1);assert.equal(a.eligible[0].coreId,id);assert.equal(a.eligible[0].platform,p.platform);
 return a;
}
export function proof(kind,root=ROOT){
 const p=PROOFS[kind];assert.ok(p,"unknown historical proof");
 const bytes=readFileSync(path.join(root,p.file));
 assert.equal(createHash("sha256").update(bytes).digest("hex"),p.sha256,"historical evidence manifest changed");
 const m=JSON.parse(bytes);
 assert.equal(m.schemaVersion,1);assert.equal(m.repository,"flowforever/GitEverything");assert.equal(m.repositoryId,1460836179);assert.deepEqual(m.baseline,BASELINE);
 const a=m.audit;assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 if(kind==="native"){
  assert.equal(m.canonicalNativeDenominator,96);assert.equal(m.canonicalAdmissionChanged,false);
  assert.deepEqual(a.eligible.map(x=>x.caseId),NATIVE_IDS);assert.ok(a.eligible.every(x=>x.layer==="native"&&x.platform==="linux"));
 }else if(kind==="desktop"){
  assert.equal(m.canonicalNativeDenominator,96);assert.equal(m.canonicalAdmissionChanged,false);assert.deepEqual(a.eligible.map(x=>[x.caseId,x.platform]),DESKTOP_CELLS);assert.ok(a.eligible.every(x=>x.layer==="native"));
 }else{
  assert.equal(m.signedCoreDenominator,27);assert.equal(m.functionalCoverageSeparate,true);
  const rows=a.eligible.flatMap(x=>x.eligibleCoreIds.map(id=>[id,x.platform]));
  assert.equal(rows.length,7);for(const [id,platforms] of Object.entries(SIGNED_CORE_PLATFORMS))assert.deepEqual(rows.filter(x=>x[0]===id).map(x=>x[1]),platforms);
 }
 return m;
}
// Exact independent reviewed MR/local and clipboard-union scopes.
export const NATIVE_AI_RECORDS={"GE-MR-006":{"id":"GE-MR-006","platform":"linux","conclusion":"passed","scope":"historical-native-instrumented-functional","baselineSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","baselineTree":"bdaa0a50a89c8b4f76e02c0655bef056438c1043","policy":"native-frozen-historical-mr-local-v1","runId":52118199801,"runAttempt":1,"testedSourceSha":"8ab71402c47edbb9b2a54f38a72a17c11c1f4aa8","testedTree":"227020fdbfca6435cb91516d941225949c0f8713","proofFile":"test/e2e/catalog/historical-mr-local-proof.json","proofSha256":"fd0fa279696fcbd55690c7221a886f5d8bb71aec11cf81cb6156b295e8e6b8cf"},"GE-MY-006":{"id":"GE-MY-006","platform":"linux","conclusion":"passed","scope":"historical-native-instrumented-functional","baselineSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","baselineTree":"bdaa0a50a89c8b4f76e02c0655bef056438c1043","policy":"historical-clipboard-union-v1","runId":52173542843,"runAttempt":1,"testedSourceSha":"0d256796dc0538c8ebabfb6691be544d184a8b2a","testedTree":"45e224c4cc148d7901fc6129950eb285bcdbcae5","proofFile":"test/e2e/catalog/historical-clipboard-proof.json","proofSha256":"518af0592387407154504202178448290c5bc58dece36d0a380c4db8142279f2"}};
export function nativeAiProof(id,root=ROOT){
 const r=NATIVE_AI_RECORDS[id];assert.ok(r,"unreviewed native MR/clipboard scope");
 const bytes=readFileSync(path.join(root,r.proofFile));assert.equal(createHash("sha256").update(bytes).digest("hex"),r.proofSha256,"native MR/clipboard proof bytes changed");
 const m=JSON.parse(bytes),a=m.audit;
 assert.equal(m.schemaVersion,1);assert.equal(m.repository,"flowforever/GitEverything");assert.equal(m.repositoryId,1460836179);assert.deepEqual(m.baseline,BASELINE);assert.equal(m.canonicalNativeDenominator,96);assert.equal(m.canonicalAdmissionChanged,false);assert.equal(a.policy,r.policy);assert.equal(a.caseAdmitted,false);
 if(id==="GE-MR-006"){assert.equal(a.run,r.runId);assert.equal(a.attempt,1);assert.equal(a.source,r.testedSourceSha);assert.equal(a.tree,r.testedTree);assert.deepEqual(a.eligible,[{caseId:id,layer:"native",platform:"linux",scenarios:["forge-gui-mr-local","forge-gui-mr-local-missing","forge-gui-mr-local-ambiguous"]}]);assert.deepEqual(new Set(Object.keys(m.rawScenarios)),new Set(["unique","missing","ambiguous"]));}
 else{assert.equal(a.caseId,id);assert.equal(a.platform,"linux");assert.equal(a.layer,"native");assert.equal(a.eligibleCandidateCount,1);assert.equal(a.signedReleaseClaim,false);assert.deepEqual(new Set(Object.keys(m.rawScenarios)),new Set(["roles","bracket"]));assert.equal(a.checked.bracket.run,r.runId);assert.equal(a.checked.bracket.source,r.testedSourceSha);assert.equal(a.checked.bracket.tree,r.testedTree);}
 return m;
}
// Exactly reviewed v3 native multi-source union. No generic manifest admission.
export const GIT_WT_V3_CELLS=[["GE-REP-002","linux"],["GE-WT-002","windows"],["GE-WT-001","macos"],["GE-WT-003","windows"],["GE-WT-003","macos"]];
const GIT_WT_V3_FILE="test/e2e/catalog/historical-native-git-worktree-v3-proof.json";
const GIT_WT_V3_SHA="1c63e84d057a36663d5e2cb5fd9b32c8efac5a6a9d447cfdc5e6ad5ecc641d4c";
function v3Cell(id,platform){return GIT_WT_V3_CELLS.some(x=>x[0]===id&&x[1]===platform);}
export function v3Expected(id,platform,root=ROOT){
 assert.ok(v3Cell(id,platform),"unreviewed v3 native cell");
 const bytes=readFileSync(path.join(root,GIT_WT_V3_FILE));assert.equal(createHash("sha256").update(bytes).digest("hex"),GIT_WT_V3_SHA);
 const m=JSON.parse(bytes);assert.equal(m.policy,"native-frozen-git-worktree-v3");assert.equal(m.canonicalAdmissionChanged,false);assert.equal(m.caseAdmitted,false);assert.deepEqual(m.baseline,BASELINE);assert.equal(m.canonicalNativeDenominator,96);
 assert.deepEqual(m.eligible.map(x=>[x.caseId,x.platform]),GIT_WT_V3_CELLS);
 const e=m.eligible.find(x=>x.caseId===id&&x.platform===platform);assert.equal(e.layer,"native");
 const sources=e.scenarios.map(s=>m.rawScenarios[s]);const a=sources.reduce((x,y)=>x.runId>y.runId?x:y);
 return {id,platform,conclusion:"passed",scope:"historical-native-instrumented-functional",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:m.policy,runId:a.runId,runAttempt:1,testedSourceSha:a.sourceSha,testedTree:a.sourceTree,proofFile:GIT_WT_V3_FILE,proofSha256:GIT_WT_V3_SHA,sourceRuns:sources};
}
// Exactly two separately replayed historical native cases. These remain
// frozen instrumented functional evidence, never canonical/physical/signed.
export const NATIVE_TWO_CELLS=[["GE-DIF-013","windows"],["GE-APP-001","macos"]];
const NATIVE_TWO_RECORDS=[{"id":"GE-DIF-013","platform":"windows","conclusion":"passed","scope":"historical-native-instrumented-functional","baselineSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","baselineTree":"bdaa0a50a89c8b4f76e02c0655bef056438c1043","policy":"native-frozen-dif013-windows-v1","runId":52215777067,"runAttempt":1,"testedSourceSha":"f1ef5774f2d43d6d1b31275ca69d4dc2fd82293a","testedTree":"8431d3e801c27ca3b58012f08c8cfb894942245a","proofFile":"test/e2e/catalog/historical-native-dif013-windows-proof.json","proofSha256":"58c31aab86228cd2fbe1009a42aeb6dfc768e88acd7eb855d30fc64c9aab8eed","sourceRuns":[{"runId":52211253490,"runAttempt":1,"jobId":161455644131,"artifactId":18016746992,"size":638368,"sha256":"60ecc3dfdae09b31576d35ec31bd61f0ccc13fca00459bea3140e1c1ba1cad50","sourceSha":"c614323d261317e2f4344d258c17932a2a4d0ac1","sourceTree":"3cdbfe95565ee1e01809f513ed273abea93d9009"},{"runId":52215777067,"runAttempt":1,"jobId":161470097488,"artifactId":18017548190,"size":466928,"sha256":"42b37e8781318219373d403ef0d9d8b708a952f4b72aaee69fb2f26405a289d8","sourceSha":"f1ef5774f2d43d6d1b31275ca69d4dc2fd82293a","sourceTree":"8431d3e801c27ca3b58012f08c8cfb894942245a"}]},{"id":"GE-APP-001","platform":"macos","conclusion":"passed","scope":"historical-native-instrumented-functional","baselineSha":"12e765ef63790bd41900bcd0164e088ae2a8b520","baselineTree":"bdaa0a50a89c8b4f76e02c0655bef056438c1043","policy":"native-frozen-macos-app001-historical-v1","runId":52215777067,"runAttempt":1,"testedSourceSha":"f1ef5774f2d43d6d1b31275ca69d4dc2fd82293a","testedTree":"8431d3e801c27ca3b58012f08c8cfb894942245a","proofFile":"test/e2e/catalog/historical-native-app-macos-proof.json","proofSha256":"80a871188dfba6f4780fe967cbf4fd7ef08946a77630fb29f7f49b7145a048a3","sourceRuns":[{"runId":52215777067,"runAttempt":1,"jobId":161470097622,"artifactId":18018761588,"size":756389,"sha256":"1610622401f6a1fe8afc900709278bd508e78a6cbc5af23de4cc3872a2aa3a1b","sourceSha":"f1ef5774f2d43d6d1b31275ca69d4dc2fd82293a","sourceTree":"8431d3e801c27ca3b58012f08c8cfb894942245a"}]}];
export function expectedNativeTwo(id,platform,root=ROOT){
 const row=NATIVE_TWO_RECORDS.find(x=>x.id===id&&x.platform===platform);assert.ok(row,"unreviewed Windows Diff or Mac lifecycle cell");
 const b=readFileSync(path.join(root,row.proofFile));assert.equal(createHash("sha256").update(b).digest("hex"),row.proofSha256,"historical native two-proof manifest changed");
 const m=JSON.parse(b);assert.equal(m.schemaVersion,1);assert.equal(m.repository,"flowforever/GitEverything");assert.equal(m.repositoryId,1460836179);assert.deepEqual(m.baseline,BASELINE);assert.equal(m.policy,row.policy);assert.equal(m.canonicalNativeDenominator,96);assert.equal(m.caseAdmitted,false);assert.equal(m.canonicalAdmissionChanged,false);
 const keys=id==="GE-DIF-013"?["edge","coast"]:["macos/desktop-app-restart"];
 assert.deepEqual(m.eligible,[{caseId:id,layer:"native",platform,scenarios:keys}]);
 assert.deepEqual(Object.keys(m.rawScenarios),keys);assert.deepEqual(Object.keys(m.verifiedRaw),keys);
 for(const [i,k] of keys.entries()){
  const source=row.sourceRuns[i],raw=m.rawScenarios[k],verified=m.verifiedRaw[k];
  for(const [field,value] of Object.entries(source))assert.equal(raw[field],value);
  assert.equal(verified.artifactId,source.artifactId);assert.equal(verified.archiveSha256,source.sha256);assert.equal(verified.rawVerified,true);
 }
 return structuredClone(row);
}
// Exact separately audited Linux diagnostic and signed open/restart cells.
// No original policy roster or canonical/signed denominator is changed.
export const NATIVE_DIAGNOSTICS_CELL=["GE-NAT-007","linux"];
const NATIVE_DIAGNOSTICS_PROOF={file:"test/e2e/catalog/historical-native-diagnostics-proof.json",sha256:"1162944ebf01686c661c47b02a93e57ecca27ee83b416f8b0b0b307a9573d1f6",policy:"native-frozen-linux-diagnostics-v1",run:52158014488,source:"afb33733617b4882c2f7e4a56e6ad11776d0f712",tree:"0832e014f262a0bb16b4804b9485216242bfce6d"};
const NATIVE_DIAGNOSTICS_RUNS=[
 {runId:52113413746,runAttempt:1,jobId:161141643071,artifactId:17978365468,size:180538,sha256:"be5acaa7773b129355cf30fc2704a369efd91bd045337c8da25a1234d669d779",sourceSha:"edf4e6300d27e44cb114235b9b1c8c244c596a01",sourceTree:"6241a5b773eac06eed6c8af057de7a0e91a7e32b"},
 {runId:52158014488,runAttempt:1,jobId:161284294598,artifactId:17995780226,size:182408,sha256:"f7e77ba925896f4848f65208b36cd1c270107cb0fb1a4bc58c0a4fea347346ef",sourceSha:"afb33733617b4882c2f7e4a56e6ad11776d0f712",sourceTree:"0832e014f262a0bb16b4804b9485216242bfce6d"}
];
export const SIGNED_MAC_RESTART={id:"core-open-restart-identity",platform:"macos",file:"test/e2e/catalog/historical-signed-macos-restart-proof.json",sha256:"255c3b5819aa41a71fc91269604979093e5facdce4752ea95369c8d889931e87",policy:"signed-open-restart-macos-historical-v1",run:52432702611,source:"c78d0e2efc04c535dfd4d0971d403781d44a13f3",tree:"14cdfa459401c23fa1ac7ca22c94753ab7463d5b"};
export const SIGNED_WIN_RESTART={"id":"core-open-restart-identity","platform":"windows","file":"test/e2e/catalog/historical-signed-windows-restart-proof.json","sha256":"545601c9f3f3d3e18dc938169f4ec9d66ccf1b9643365d203beccba7a21fc5aa","policy":"signed-open-restart-windows-historical-v1","run":52411423725,"source":"95edcb7bc5f69e87f2b2d4ac5c6bdf0460b1e875","tree":"827b484d48aa2bc49f404e97e7f274b44371b7e0"};
export function signedWinRestartProof(root=ROOT){
 const p=SIGNED_WIN_RESTART,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const a=JSON.parse(b);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 assert.equal(a.workflowOutcome,"failure");assert.equal(a.failedSiblingJob,162124478496);assert.equal(a.scopeJob,162124156105);
 assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);
 assert.deepEqual(a.eligible,[{"actualSignatureReplay":true,"automaticTabRestoreClaim":false,"coreId":"core-open-restart-identity","criteria":["real-user-entry-exact-checkout","restart-restores-exact-checkout-no-duplicate-instance"],"nativeReceiptSha256":"f5dd37e2119d2b8f33b0c022be85e3f5b082dde1bb3d1533004633d3e8dd19d1","nativeShellIngressAndPersistedGrid":true,"normalBothExits":true,"platform":"windows","sameLifecycleDuplicateRetired":true,"windowRosterSha256":"d12d0cc70b53b94134e3909b3ba48b4ffa93dde3905367b9ff4dd647b2420494"}]);return a;
}
export function signedMacRestartProof(root=ROOT){
 const p=SIGNED_MAC_RESTART,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const a=JSON.parse(b);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);
 assert.deepEqual(a.eligible,[{"actualSignatureReplay":true,"automaticTabRestoreClaim":false,"coreId":"core-open-restart-identity","criteria":["real-user-entry-exact-checkout","restart-restores-exact-checkout-no-duplicate-instance"],"kernelReceiptSha256":"a48dd8b99cba61ac560aa5593a931f6dd929f926aed92c76a2b14bc5a8cc8223","nativeCreateAndPersistedGrid":true,"nativeReceiptSha256":"79a03901a0a1ed9f5c2622c75015c235f64f929df65a7ea166d903a76edbf205","normalBothExits":true,"platform":"macos","sameLifecycleDuplicateRetired":true}]);return a;
}
export const SIGNED_RESTART={id:"core-open-restart-identity",platform:"linux",file:"test/e2e/catalog/historical-signed-open-restart-proof.json",sha256:"e8eabb8e6d2e5e054e39566961baa382bd369281a4ed63cca0e6eda5ad487f9d",policy:"signed-open-restart-linux-historical-v1",run:52250931343,source:"8b16d732dda3f451af3515d6e32c820e8d59bbe7",tree:"3042f31d938a3ebc3e2cd6f439d394413d88dc58"};
export function signedRestartProof(root=ROOT){
 const p=SIGNED_RESTART,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const a=JSON.parse(b);assert.equal(a.policy,p.policy);assert.equal(a.run,p.run);assert.equal(a.attempt,1);assert.equal(a.source,p.source);assert.equal(a.tree,p.tree);assert.equal(a.caseAdmitted,false);
 assert.equal(a.signedCoreDenominator,27);assert.equal(a.functionalCoverageSeparate,true);assert.equal(a.eligible.length,1);assert.equal(a.eligible[0].coreId,p.id);assert.equal(a.eligible[0].platform,p.platform);assert.equal(a.eligible[0].automaticTabRestoreClaim,false);
 return a;
}
export function expectedDiagnostics(root=ROOT){
 const p=NATIVE_DIAGNOSTICS_PROOF,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const m=JSON.parse(b);assert.equal(m.schemaVersion,1);assert.equal(m.repository,"flowforever/GitEverything");assert.equal(m.repositoryId,1460836179);assert.deepEqual(m.baseline,BASELINE);assert.equal(m.policy,p.policy);assert.equal(m.canonicalNativeDenominator,96);assert.equal(m.caseAdmitted,false);assert.equal(m.canonicalAdmissionChanged,false);
 const scopes=["linux/diagnostics","linux/diagnostics-export"];
 assert.deepEqual(m.eligible,[{caseId:"GE-NAT-007",layer:"native",platform:"linux",scenarios:scopes}]);
 assert.deepEqual(Object.keys(m.rawScenarios),scopes);assert.deepEqual(Object.keys(m.verifiedRaw),scopes);
 for(const [i,key] of scopes.entries()){const r=NATIVE_DIAGNOSTICS_RUNS[i];assert.deepEqual(m.rawScenarios[key],r);assert.deepEqual(m.verifiedRaw[key],{artifactId:r.artifactId,archiveSha256:r.sha256,rawVerified:true});}
 return {id:NATIVE_DIAGNOSTICS_CELL[0],platform:"linux",conclusion:"passed",scope:"historical-native-instrumented-functional",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256,sourceRuns:structuredClone(NATIVE_DIAGNOSTICS_RUNS)};
}
export const APP002_CELLS=[["GE-APP-002","linux"],["GE-APP-002","macos"],["GE-APP-002","windows"]];
const APP002_PROOF={file:"test/e2e/catalog/historical-native-app002-cohort-proof.json",sha256:"bc37e0f18d4e2738976079c4b6e8d1f995782c0c35fed3beeb4cd8a7873ed335",policy:"native-frozen-app002-three-platform-v1"};
export function expectedApp002(id,platform,root=ROOT){
 const p=APP002_PROOF,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const m=JSON.parse(b);assert.equal(m.policy,p.policy);assert.deepEqual(m.baseline,BASELINE);assert.equal(m.caseAdmitted,false);assert.equal(m.canonicalAdmissionChanged,false);
 assert.equal(id,"GE-APP-002");assert.ok(APP002_CELLS.some(([c,p])=>c===id&&p===platform));
 const eligible=m.eligible.find(x=>x.caseId===id&&x.platform===platform);assert.equal(eligible.layer,"native");
 const runs=eligible.scenarios.map(k=>m.rawScenarios[k]);assert.equal(runs.length,platform==="linux"?6:4);
 const latest=runs.reduce((a,b)=>a.runId>=b.runId?a:b);
 return {id,platform,conclusion:"passed",scope:"historical-native-instrumented-functional",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:latest.runId,runAttempt:1,testedSourceSha:latest.sourceSha,testedTree:latest.sourceTree,proofFile:p.file,proofSha256:p.sha256,sourceRuns:structuredClone(runs)};
}
export const SEC001_CELL=["GE-SEC-001","linux"];
const SEC001_PROOF={file:"test/e2e/catalog/historical-native-sec001-linux-proof.json",sha256:"f327f79c37f19a2a5e87d0f562740f34874509c698b333a2801b1ec135f01db4",policy:"native-frozen-sec001-linux-v1"};
export function expectedSec001(root=ROOT){
 const p=SEC001_PROOF,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const m=JSON.parse(b);assert.equal(m.policy,p.policy);assert.deepEqual(m.baseline,BASELINE);assert.equal(m.caseAdmitted,false);assert.equal(m.canonicalAdmissionChanged,false);assert.equal(m.canonicalNativeDenominator,96);assert.equal(m.encodedMetadataAuthorityObservedOnly,true);
 const scopes=["linux/snapshot","linux/symlink","linux/clipboard","linux/account","linux/metadata"];
 assert.deepEqual(m.eligible,[{caseId:"GE-SEC-001",layer:"native",platform:"linux",scenarios:scopes}]);
 assert.deepEqual(Object.keys(m.rawScenarios),scopes);assert.deepEqual(Object.keys(m.verifiedRaw),scopes);
 const runs=scopes.map(k=>m.rawScenarios[k]);for(const [i,k] of scopes.entries()){const r=runs[i];assert.deepEqual(m.verifiedRaw[k],{artifactId:r.artifactId,archiveSha256:r.sha256,rawVerified:true});}
 const latest=runs.reduce((a,b)=>a.runId>=b.runId?a:b);
 return {id:SEC001_CELL[0],platform:SEC001_CELL[1],conclusion:"passed",scope:"historical-native-instrumented-functional",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:latest.runId,runAttempt:1,testedSourceSha:latest.sourceSha,testedTree:latest.sourceTree,proofFile:p.file,proofSha256:p.sha256,sourceRuns:structuredClone(runs)};
}
export const SEC002_CELL=["GE-SEC-002","linux"];
const SEC002_PROOF={file:"test/e2e/catalog/historical-native-sec002-linux-proof.json",sha256:"d7088a548bab5db22cefcac1087cc7a3d4a8a8d35bd5f5ef5f59742962262ada",policy:"native-frozen-sec002-linux-v1"};
export function expectedSec002(root=ROOT){
 const p=SEC002_PROOF,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const m=JSON.parse(b);assert.equal(m.schemaVersion,1);assert.equal(m.repository,"flowforever/GitEverything");assert.equal(m.repositoryId,1460836179);assert.equal(m.policy,p.policy);assert.deepEqual(m.baseline,BASELINE);assert.equal(m.caseAdmitted,false);assert.equal(m.canonicalAdmissionChanged,false);assert.equal(m.canonicalNativeDenominator,96);
 const scopes=["linux/diagnostics","linux/diagnostics-export","linux/hook-payload","linux/network"];
 assert.deepEqual(m.eligible,[{caseId:SEC002_CELL[0],layer:"native",platform:SEC002_CELL[1],scenarios:scopes}]);
 assert.deepEqual(Object.keys(m.rawScenarios),scopes);assert.deepEqual(Object.keys(m.verifiedRaw),scopes);
 assert.equal(m.arbitraryRealSecretsOrAllNetworkDestinationsClaimed,false);assert.equal(m.realAccountClaimed,false);assert.equal(m.signedReleaseClaimed,false);assert.equal(m.physicalCredit,false);assert.equal(m.priorSampledNetworkNotCredited,true);
 const runs=scopes.map(k=>m.rawScenarios[k]);
 for(const [i,k] of scopes.entries()){const r=runs[i],v=m.verifiedRaw[k];assert.equal(v.artifactId,r.artifactId);assert.equal(v.archiveSha256,r.sha256);assert.equal(v.rawVerified,true);assert.equal(v.crcMembers,[21,21,23,16][i]);assert.equal(v.knownSyntheticPatternHits,0);}
 assert.equal(m.verifiedRaw[scopes[2]].supplementalHookReceipts,10);
 assert.deepEqual(m.verifiedRaw[scopes[3]],{artifactId:runs[3].artifactId,archiveSha256:runs[3].sha256,rawVerified:true,crcMembers:16,knownSyntheticPatternHits:0,actualCounterObservations:19,actualTotalAcceptedConnections:2,knownProbeConnections:2,deniedTcpConnections:0,actualPrivateSeedReadback:true});
 const latest=runs.reduce((a,b)=>a.runId>=b.runId?a:b);
 assert.equal(latest.runId,52487543335);assert.equal(latest.sourceSha,"72f4b2b2d0e24bcfaeddfb1c5b8157d40fd635bb");assert.equal(latest.sourceTree,"a1783fa1a053fc17b97a4873def3990303859f21");
 return {id:SEC002_CELL[0],platform:SEC002_CELL[1],conclusion:"passed",scope:"historical-native-instrumented-functional",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:latest.runId,runAttempt:1,testedSourceSha:latest.sourceSha,testedTree:latest.sourceTree,proofFile:p.file,proofSha256:p.sha256,sourceRuns:structuredClone(runs)};
}
export const INT003_CELL=["GE-INT-003","linux"];
const INT003_PROOF={file:"test/e2e/catalog/historical-native-int003-linux-proof.json",sha256:"05469625ad3ef6969090e920f1ff134ed87b42723175dbb48fdddb861a72c60e",policy:"native-frozen-int003-linux-v1"};
export function expectedInt003(root=ROOT){
 const p=INT003_PROOF,b=readFileSync(path.join(root,p.file));assert.equal(createHash("sha256").update(b).digest("hex"),p.sha256);
 const m=JSON.parse(b);assert.equal(m.schemaVersion,1);assert.equal(m.repository,"flowforever/GitEverything");assert.equal(m.repositoryId,1460836179);assert.equal(m.policy,p.policy);assert.deepEqual(m.baseline,BASELINE);assert.equal(m.caseAdmitted,false);assert.equal(m.canonicalAdmissionChanged,false);assert.equal(m.canonicalNativeDenominator,96);
 const scopes=["linux/tools-task","linux/int003-terminal","linux/int003-research","linux/int003-automation"];
 assert.deepEqual(m.eligible,[{caseId:INT003_CELL[0],layer:"native",platform:INT003_CELL[1],scenarios:scopes}]);
 assert.deepEqual(Object.keys(m.rawScenarios),scopes);assert.deepEqual(Object.keys(m.verifiedRaw),scopes);assert.deepEqual(Object.keys(m.verifiedJobLogs),scopes);
 for(const k of ["realExternalTerminalClaimed","realWebOrProviderClaimed","reportFileExportClaimed","signedReleaseClaimed","physicalCredit"])assert.equal(m[k],false);
 assert.equal(m.boundedSyntheticHandlersAndProvider,true);
 const runs=scopes.map(k=>m.rawScenarios[k]);
 for(const [i,k] of scopes.entries()){const r=runs[i];assert.deepEqual(m.verifiedRaw[k],{artifactId:r.artifactId,archiveSha256:r.sha256,rawVerified:true,crcMembers:[22,23,24,24][i],actualNativeChecks:i===0?2:1,exactOwnedProcessAndCleanup:true,observedGitUnchanged:true});assert.deepEqual(m.verifiedJobLogs[k],{matchedActualUpload:true,nativeOrderedConfirmationActions:i===0?3:2});}
 const latest=runs.reduce((a,b)=>a.runId>=b.runId?a:b);
 assert.equal(latest.runId,52496727732);assert.equal(latest.sourceSha,"7ff462cc701fc47e4cdfb67f7ec6decb508f8165");assert.equal(latest.sourceTree,"1cc040070d9a10974a28fe82b309857432504e9e");
 return {id:INT003_CELL[0],platform:INT003_CELL[1],conclusion:"passed",scope:"historical-native-instrumented-functional",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:latest.runId,runAttempt:1,testedSourceSha:latest.sourceSha,testedTree:latest.sourceTree,proofFile:p.file,proofSha256:p.sha256,sourceRuns:structuredClone(runs)};
}
export function expectedRecord(kind,id,platform,root=ROOT){
 if(kind==="native"&&id===INT003_CELL[0]&&platform===INT003_CELL[1])return expectedInt003(root);
 if(kind==="native"&&id===SEC002_CELL[0]&&platform===SEC002_CELL[1])return expectedSec002(root);
 if(kind==="native"&&id===SEC001_CELL[0]&&platform===SEC001_CELL[1])return expectedSec001(root);
 if(kind==="signed"&&id===SIGNED_WINDOWS_INDEX.id&&platform===SIGNED_WINDOWS_INDEX.platform){signedWindowsIndexProof(root);const p=SIGNED_WINDOWS_INDEX;return {id,platform,conclusion:"passed",scope:"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};}
 if(kind==="signed"&&SIGNED_MAC_BETA_CANCEL.ids.includes(id)&&platform===SIGNED_MAC_BETA_CANCEL.platform){signedMacBetaCancelProof(root);const p=SIGNED_MAC_BETA_CANCEL;return {id,platform,conclusion:"passed",scope:"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};}
 if(kind==="signed"&&id===SIGNED_MAC_INDEX.id&&platform===SIGNED_MAC_INDEX.platform){signedMacIndexProof(root);const p=SIGNED_MAC_INDEX;return {id,platform,conclusion:"passed",scope:"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};}
 if(kind==="signed"&&id===SIGNED_WIN_SYNC.id&&platform===SIGNED_WIN_SYNC.platform){signedWinSyncProof(root);const p=SIGNED_WIN_SYNC;return {id,platform,conclusion:"passed",scope:"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};}
 if(kind==="signed"&&id===SIGNED_AGENT.id&&platform===SIGNED_AGENT.platform){signedAgentProof(root);const p=SIGNED_AGENT;return {id,platform,conclusion:"passed",scope:"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};}
 if(kind==="native"&&APP002_CELLS.some(([c,p])=>c===id&&p===platform))return expectedApp002(id,platform,root);
 if(kind==="native"&&id===NATIVE_DIAGNOSTICS_CELL[0]){assert.equal(platform,"linux");return expectedDiagnostics(root);}
 if(kind==="signed"&&id===SIGNED_MAC_RESTART.id&&platform===SIGNED_MAC_RESTART.platform){signedMacRestartProof(root);const p=SIGNED_MAC_RESTART;return {id,platform,conclusion:"passed",scope:"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};}
 if(kind==="signed"&&id===SIGNED_WIN_RESTART.id&&platform===SIGNED_WIN_RESTART.platform){signedWinRestartProof(root);const p=SIGNED_WIN_RESTART;return {id,platform,conclusion:"passed",scope:"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};}
 if(kind==="signed"&&id===SIGNED_RESTART.id){assert.equal(platform,"linux");signedRestartProof(root);const p=SIGNED_RESTART;return {id,platform,conclusion:"passed",scope:"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};}
 if(kind==="native"&&NATIVE_TWO_CELLS.some(([c,p])=>c===id&&p===platform))return expectedNativeTwo(id,platform,root);
 if(kind==="native"&&v3Cell(id,platform))return v3Expected(id,platform,root);
 if(kind==="native"&&isSupplementalCell(id,platform))return supplementalExpected(id,platform,root);
 if(kind==="native"&&NATIVE_AI_RECORDS[id]){assert.equal(platform,"linux");nativeAiProof(id,root);return structuredClone(NATIVE_AI_RECORDS[id]);}
 const mac=kind==="signed"&&id==="delivery-install-launch-remove"&&platform==="macos";
 if(mac)signedMacProof(root);
 const extra=mac?SIGNED_MAC_DELIVERY:kind==="signed"&&SIGNED_CELL_PROOFS[id]?.platform===platform?SIGNED_CELL_PROOFS[id]:undefined;
 const p=extra||PROOFS[kind==="native"&&platform!=="linux"?"desktop":kind];assert.ok(p);
 if(kind==="native")assert.ok(platform==="linux"?NATIVE_IDS.includes(id):DESKTOP_CELLS.some(x=>x[0]===id&&x[1]===platform),"unreviewed historical native cell");
 else assert.ok(extra?extra.platform===platform:SIGNED_CORE_PLATFORMS[id]?.includes(platform),"unreviewed historical signed cell");
 return {id,platform,conclusion:"passed",scope:kind==="native"?"historical-native-instrumented-functional":"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};
}
export function verifyHistoricalNative(ledger,cases,root=ROOT){
 assert.equal(ledger.schemaVersion,1);assert.equal(ledger.scope,"historical-native-instrumented-functional");
 assert.deepEqual(ledger.baseline,BASELINE);assert.equal(ledger.canonicalNativeDenominator,96);assert.equal(ledger.canonicalBaselineGateChanged,false);
 if(cases){const native=cases.filter(c=>c.scope==="existing-product").flatMap(c=>c.required_matrix.filter(x=>x.level==="native").map(x=>[c.id,x.platform]));assert.equal(native.length,96);for(const [id,platform] of [...NATIVE_IDS.map(id=>[id,"linux"]),...DESKTOP_CELLS,...GIT_WT_V3_CELLS,...NATIVE_TWO_CELLS,...APP002_CELLS,NATIVE_DIAGNOSTICS_CELL,SEC001_CELL,SEC002_CELL,INT003_CELL,...SUPPLEMENTAL_CELLS.map(c=>[c.caseId,c.platform]),...Object.keys(NATIVE_AI_RECORDS).map(id=>[id,"linux"])])assert.ok(native.some(x=>x[0]===id&&x[1]===platform));}
 proof("native",root);proof("desktop",root);assert.ok(Array.isArray(ledger.verifiedResults));const seen=new Set();
 verifySupplemental(ledger.verifiedResults.filter(r=>isSupplementalCell(r.id,r.platform)),cases,root);
 for(const r of ledger.verifiedResults){assert.deepEqual(r,expectedRecord("native",r.id,r.platform,root));const key=JSON.stringify([r.id,r.platform]);assert.ok(!seen.has(key),"duplicate historical native result");seen.add(key);}
 return {scope:ledger.scope,canonicalNativeDenominator:96,canonicalBaselineGateChanged:false,reviewedCandidateSlots:13+SUPPLEMENTAL_CELLS.length+Object.keys(NATIVE_AI_RECORDS).length+GIT_WT_V3_CELLS.length+NATIVE_TWO_CELLS.length+APP002_CELLS.length+3,verifiedHistorical:seen.size,remainingCandidateSlots:13+SUPPLEMENTAL_CELLS.length+Object.keys(NATIVE_AI_RECORDS).length+GIT_WT_V3_CELLS.length+NATIVE_TWO_CELLS.length+APP002_CELLS.length+3-seen.size,canonicalCoverageSeparate:true,admittedCells:[...seen].sort().map(x=>{const [id,platform]=JSON.parse(x);return {id,platform,layer:"native"};})};
}
// The only reviewed mixed policy combines the preserved Windows installed
// record and independently verified Linux portable runtime. Neither proves Mac.
export function signedAdmissionPolicy(id,records,root=ROOT){
 if(!records.length)return "not-implemented";
 const policies=new Set(records.map(r=>expectedRecord("signed",id,r.platform,root).policy));
 if(policies.size===1)return [...policies][0];
 if(id===SIGNED_MAC_RESTART.id&&records.length===3){assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["linux","windows","macos"]));assert.deepEqual(policies,new Set([SIGNED_RESTART.policy,SIGNED_MAC_RESTART.policy,SIGNED_WIN_RESTART.policy]));return "signed-open-restart-linux-windows-macos-historical-v1";}
 if(id===SIGNED_MAC_RESTART.id){assert.equal(records.length,2);assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["linux","macos"]));assert.deepEqual(policies,new Set([SIGNED_RESTART.policy,SIGNED_MAC_RESTART.policy]));return "signed-open-restart-linux-macos-historical-v1";}
 if(id===SIGNED_WIN_SYNC.id&&records.length===3){assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["linux","windows","macos"]));assert.deepEqual(policies,new Set([SIGNED_CELL_PROOFS[id].policy,SIGNED_WIN_SYNC.policy,SIGNED_MAC_BETA_CANCEL.policy]));return "signed-git-local-sync-linux-windows-macos-historical-v1";}
 if(id==="core-worktree-repo"){assert.equal(records.length,2);assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["linux","macos"]));assert.deepEqual(policies,new Set([SIGNED_CELL_PROOFS[id].policy,SIGNED_MAC_BETA_CANCEL.policy]));return "signed-worktree-linux-macos-historical-v1";}
 if(id===SIGNED_WIN_SYNC.id){assert.equal(records.length,2);assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["linux","windows"]));assert.deepEqual(policies,new Set([SIGNED_CELL_PROOFS[id].policy,SIGNED_WIN_SYNC.policy]));return "signed-git-local-sync-linux-windows-historical-v1";}
 if(id===SIGNED_MAC_INDEX.id&&records.length===3){assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["linux","windows","macos"]));assert.deepEqual(policies,new Set([SIGNED_CELL_PROOFS[id].policy,SIGNED_WINDOWS_INDEX.policy,SIGNED_MAC_INDEX.policy]));return "signed-git-index-commit-linux-windows-macos-historical-v1";}
 if(id===SIGNED_WINDOWS_INDEX.id){
  assert.equal(records.length,2);assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["linux","windows"]));
  assert.deepEqual(policies,new Set(["signed-git-index-commit-linux-historical-v1",SIGNED_WINDOWS_INDEX.policy]));
  return "signed-git-index-commit-linux-windows-historical-v1";
 }
 assert.equal(id,"delivery-install-launch-remove");
 if(records.length===3){
  assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["windows","linux","macos"]));
  assert.deepEqual(policies,new Set(["signed-prior-delivery-v1","signed-portable-linux-delivery-historical-v1","signed-portable-macos-delivery-historical-v1"]));
  return "signed-portable-linux-macos-and-prior-windows-v1";
 }
 assert.deepEqual(new Set(records.map(r=>r.platform)),new Set(["windows","linux"]));
 assert.equal(records.length,2);
 assert.deepEqual(policies,new Set(["signed-prior-delivery-v1","signed-portable-linux-delivery-historical-v1"]));
 return "signed-portable-linux-and-prior-windows-v1";
}
export function verifyHistoricalSigned(id,records,root=ROOT){
 assert.ok(Array.isArray(records));if(!records.length)return [];
 const seen=new Set();
 for(const r of records){
  if(SIGNED_MAC_BETA_CANCEL.ids.includes(id)&&r.platform===SIGNED_MAC_BETA_CANCEL.platform)signedMacBetaCancelProof(root);else if(id===SIGNED_AGENT.id&&r.platform===SIGNED_AGENT.platform)signedAgentProof(root);else if(id===SIGNED_WIN_SYNC.id&&r.platform===SIGNED_WIN_SYNC.platform)signedWinSyncProof(root);else if(id===SIGNED_WINDOWS_INDEX.id&&r.platform===SIGNED_WINDOWS_INDEX.platform)signedWindowsIndexProof(root);else if(id===SIGNED_MAC_INDEX.id&&r.platform===SIGNED_MAC_INDEX.platform)signedMacIndexProof(root);else if(id===SIGNED_MAC_RESTART.id&&r.platform===SIGNED_MAC_RESTART.platform)signedMacRestartProof(root);else if(id===SIGNED_WIN_RESTART.id&&r.platform===SIGNED_WIN_RESTART.platform)signedWinRestartProof(root);else if(id===SIGNED_RESTART.id&&r.platform==="linux")signedRestartProof(root);else if(id==="delivery-install-launch-remove"&&r.platform==="macos")signedMacProof(root);else if(SIGNED_CELL_PROOFS[id]?.platform===r.platform)signedProof(id,root);else proof("signed",root);
  assert.deepEqual(r,expectedRecord("signed",id,r.platform,root));assert.ok(!seen.has(r.platform),"duplicate historical signed result");seen.add(r.platform);
 }
 return [...seen];
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json")));
 const cases=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/cases.json"))).cases;
 const result=verifyHistoricalNative(ledger,cases);
 if(process.argv.includes("--json"))console.log(JSON.stringify(result,null,2));
 else console.log(`Historical frozen instrumented native: ${result.verifiedHistorical}/${result.reviewedCandidateSlots} independently verified historical candidate slots; canonical native denominator 96 and baseline gate unchanged.`);
}
