// Historical frozen candidates are intentionally separate from canonical Case
// admissions and their landed-tree/full-workflow rules. A candidate manifest
// is immutable, NOT an admitted result. New rows require independent CI audit.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import path from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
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
export function expectedRecord(kind,id,platform){
 const p=PROOFS[kind==="native"&&platform!=="linux"?"desktop":kind];assert.ok(p);
 if(kind==="native")assert.ok(platform==="linux"?NATIVE_IDS.includes(id):DESKTOP_CELLS.some(x=>x[0]===id&&x[1]===platform),"unreviewed historical native cell");
 else assert.ok(SIGNED_CORE_PLATFORMS[id]?.includes(platform),"unreviewed historical signed cell");
 return {id,platform,conclusion:"passed",scope:kind==="native"?"historical-native-instrumented-functional":"signed-production-critical-delivery",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:p.policy,runId:p.run,runAttempt:1,testedSourceSha:p.source,testedTree:p.tree,proofFile:p.file,proofSha256:p.sha256};
}
export function verifyHistoricalNative(ledger,cases,root=ROOT){
 assert.equal(ledger.schemaVersion,1);assert.equal(ledger.scope,"historical-native-instrumented-functional");
 assert.deepEqual(ledger.baseline,BASELINE);assert.equal(ledger.canonicalNativeDenominator,96);assert.equal(ledger.canonicalBaselineGateChanged,false);
 if(cases){const native=cases.filter(c=>c.scope==="existing-product").flatMap(c=>c.required_matrix.filter(x=>x.level==="native").map(x=>[c.id,x.platform]));assert.equal(native.length,96);for(const [id,platform] of [...NATIVE_IDS.map(id=>[id,"linux"]),...DESKTOP_CELLS])assert.ok(native.some(x=>x[0]===id&&x[1]===platform));}
 proof("native",root);proof("desktop",root);assert.ok(Array.isArray(ledger.verifiedResults));const seen=new Set();
 for(const r of ledger.verifiedResults){assert.deepEqual(r,expectedRecord("native",r.id,r.platform));const key=JSON.stringify([r.id,r.platform]);assert.ok(!seen.has(key),"duplicate historical native result");seen.add(key);}
 return {scope:ledger.scope,canonicalNativeDenominator:96,canonicalBaselineGateChanged:false,reviewedCandidateSlots:13,verifiedHistorical:seen.size,remainingCandidateSlots:13-seen.size,canonicalCoverageSeparate:true,admittedCells:[...seen].sort().map(x=>{const [id,platform]=JSON.parse(x);return {id,platform,layer:"native"};})};
}
export function verifyHistoricalSigned(id,records,root=ROOT){
 assert.ok(Array.isArray(records));if(!records.length)return [];
 proof("signed",root);const seen=new Set();
 for(const r of records){assert.deepEqual(r,expectedRecord("signed",id,r.platform));assert.ok(!seen.has(r.platform),"duplicate historical signed result");seen.add(r.platform);}
 return [...seen];
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json")));
 const cases=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/cases.json"))).cases;
 const result=verifyHistoricalNative(ledger,cases);
 if(process.argv.includes("--json"))console.log(JSON.stringify(result,null,2));
 else console.log(`Historical frozen instrumented native: ${result.verifiedHistorical}/13 independently verified historical candidate slots; canonical native denominator 96 and baseline gate unchanged.`);
}
