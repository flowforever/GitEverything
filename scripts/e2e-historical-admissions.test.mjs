import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {createHash} from "node:crypto";
import {ROOT,BASELINE,NATIVE_IDS,NATIVE_TWO_CELLS,NATIVE_DIAGNOSTICS_CELL,SIGNED_RESTART,SIGNED_MAC_RESTART,signedMacRestartProof,signedRestartProof,expectedDiagnostics,expectedSec001,expectedSec002,expectedInt003,DESKTOP_CELLS,SIGNED_CORE_PLATFORMS,SIGNED_CELL_PROOFS,signedAdmissionPolicy,signedProof,proof,expectedRecord,verifyHistoricalNative,verifyHistoricalSigned} from "./e2e-historical-admissions.mjs";
import {blankCatalog,validate} from "./e2e-signed-core-readiness.mjs";
function preCompositeSigned(current){
 const previous=structuredClone(current);
 const entries=[["core-git-local-sync","signed-git-local-sync-linux-windows-macos-historical-v1","signed-git-local-sync-linux-windows-historical-v1",3],["core-worktree-repo","signed-worktree-linux-macos-historical-v1","signed-worktree-linux-historical-v1",2]];
 if(!entries.some(([id])=>previous.cells.find(x=>x.id===id).verifiedResults.some(x=>x.platform==="macos")))return previous;
 for(const [id,policy,oldPolicy,n] of entries){
  const c=previous.cells.find(x=>x.id===id);assert.equal(c.admissionPolicy,policy);assert.equal(c.verifiedResults.length,n);assert.deepEqual(c.verifiedResults.pop(),expectedRecord("signed",id,"macos"));c.admissionPolicy=oldPolicy;
 }
 const raw=Buffer.from(JSON.stringify(previous,null,2)+"\n");assert.equal(createHash("sha256").update(raw).digest("hex"),"77be53c26ab641fc180e925f4b2025ffd4eae4ffd77a3b8ed9afb5b095b4579b");assert.equal(validate(previous).verified,20);
 return previous;
}
function priorSigned(current=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/signed-core.json")))){
 // Quality/frontend guard self-tests run from shallow checkouts. Reconstruct
 // only the exact historical one-cell predecessor and authenticate its full
 // bytes against the independently reviewed c93 tree/blob. Catalog separately
 // reads that real Git snapshot in its full-history Python guard.
 current=preCompositeSigned(current);const prior=structuredClone(current),c=prior.cells.find(x=>x.id==="core-git-index-commit");
 const exactMac=expectedRecord("signed",c.id,"macos");
 if(c.verifiedResults.length===3){
  assert.equal(c.admissionPolicy,"signed-git-index-commit-linux-windows-macos-historical-v1");
  assert.deepEqual(c.verifiedResults.pop(),exactMac);
  c.admissionPolicy="signed-git-index-commit-linux-windows-historical-v1";
 }else{assert.equal(c.verifiedResults.length,2);}
 const raw=Buffer.from(JSON.stringify(prior,null,2)+"\n");
 assert.equal(createHash("sha256").update(raw).digest("hex"),"b26646153f22b3b1682c6ea8e4cd4453dd8500eb57f8ac355c34bd9252718afb");
 assert.equal(createHash("sha1").update(Buffer.from("blob "+raw.length+"\0")).update(raw).digest("hex"),"060efbd7cfab7c1935c6fd12a24c806b7bdb1052");
 assert.equal(validate(prior).verified,19);
 const intended=structuredClone(prior),next=intended.cells.find(x=>x.id===c.id);next.admissionPolicy="signed-git-index-commit-linux-windows-macos-historical-v1";next.verifiedResults.push(exactMac);
 if(JSON.stringify(current)!==JSON.stringify(prior))assert.deepEqual(current,intended);
 return prior;
}
const blank=()=>({schemaVersion:1,scope:"historical-native-instrumented-functional",baseline:BASELINE,canonicalNativeDenominator:96,canonicalBaselineGateChanged:false,verifiedResults:[]});
test("fixed manifests are candidate receipts, not admissions",()=>{
 assert.equal(proof("native").audit.caseAdmitted,false);
 assert.equal(proof("desktop").audit.caseAdmitted,false);
 assert.equal(proof("signed").audit.caseAdmitted,false);
 assert.equal(verifyHistoricalNative(blank()).verifiedHistorical,0);
 assert.equal(validate(blankCatalog()).verified,0);
});
test("only exactly thirteen historical native scope records; not canonical coverage",()=>{
 const b=blank();b.verifiedResults=[...NATIVE_IDS.map(id=>expectedRecord("native",id,"linux")),...DESKTOP_CELLS.map(([id,p])=>expectedRecord("native",id,p))];
 const x=verifyHistoricalNative(b);assert.equal(x.verifiedHistorical,13);assert.equal(x.canonicalNativeDenominator,96);assert.equal(x.canonicalBaselineGateChanged,false);
 for(const mut of [r=>r.platform="macos",r=>r.proofSha256="0".repeat(64),r=>r.id="GE-SEC-001",r=>r.runAttempt=2,r=>r.testedSourceSha="0".repeat(40),r=>r.conclusion="failed",r=>r.landedSourceSha="0".repeat(40)]){
  const q=structuredClone(b);mut(q.verifiedResults[0]);assert.throws(()=>verifyHistoricalNative(q));
 }
 const dup=structuredClone(b);dup.verifiedResults.push(dup.verifiedResults[0]);assert.throws(()=>verifyHistoricalNative(dup));
 assert.throws(()=>expectedRecord("native","GE-GIT-001","linux"));
});
test("only exact seven signed delivery records; separate 27 denominator",()=>{
 const b=blankCatalog();
 for(const x of b.cells){if(SIGNED_CORE_PLATFORMS[x.id]){x.admissionPolicy="signed-prior-delivery-v1";x.verifiedResults=SIGNED_CORE_PLATFORMS[x.id].map(p=>expectedRecord("signed",x.id,p));}}
 const result=validate(b);assert.equal(result.verified,7);assert.equal(result.required,27);assert.equal(result.missing.length,20);assert.equal(result.complete,false);
 for(const mut of [r=>r.platform="unknown",r=>r.proofFile="fake.json",r=>r.testedTree="0".repeat(40),r=>r.policy="native-frozen-historical-v1",r=>r.runId=1,r=>r.id="core-git-index-commit"]){
  const q=structuredClone(b);mut(q.cells[0].verifiedResults[0]);assert.throws(()=>validate(q));
 }
 assert.equal(expectedRecord("signed","delivery-install-launch-remove","macos").policy,"signed-portable-macos-delivery-historical-v1");
 assert.ok(!priorSigned().cells.find(c=>c.id==="core-git-index-commit").verifiedResults.some(r=>r.platform==="macos"));
 const q=structuredClone(b);q.cells[0].verifiedResults.push(q.cells[0].verifiedResults[0]);assert.throws(()=>validate(q));
});
test("actual manifest file must exist at exact digest",()=>assert.throws(()=>proof("native",path.join(ROOT,"missing-proof-test-only"))));

test("three exact signed Linux cells add to original seven without cross-policy promotion",()=>{
 const b=blankCatalog();
 for(const x of b.cells){
  if(SIGNED_CORE_PLATFORMS[x.id]){x.admissionPolicy="signed-prior-delivery-v1";x.verifiedResults=SIGNED_CORE_PLATFORMS[x.id].map(p=>expectedRecord("signed",x.id,p));}
  if(SIGNED_CELL_PROOFS[x.id]&&!["delivery-install-launch-remove","core-mr-review-diff"].includes(x.id)){const p=SIGNED_CELL_PROOFS[x.id];assert.equal(signedProof(x.id).caseAdmitted,false);x.admissionPolicy=p.policy;x.verifiedResults=[expectedRecord("signed",x.id,"linux")];}
 }
 assert.equal(validate(b).verified,10);assert.equal(validate(b).required,27);assert.equal(validate(b).complete,false);
 const exact=priorSigned();for(const c of b.cells.filter(c=>c.verifiedResults.length)){const actual=exact.cells.find(x=>x.id===c.id);for(const r of c.verifiedResults)assert.ok(actual.verifiedResults.some(a=>JSON.stringify(a)===JSON.stringify(r)));}
 for(const id of Object.keys(SIGNED_CELL_PROOFS).filter(id=>!["delivery-install-launch-remove","core-mr-review-diff"].includes(id))){
  for(const platform of ["windows","macos"]){const known=platform==="windows"&&({"core-git-index-commit":"signed-git-index-commit-windows-historical-v1","core-git-local-sync":"signed-git-local-sync-windows-historical-v1"})[id];if(known){const r=expectedRecord("signed",id,platform);assert.equal(r.policy,known);assert.deepEqual(r,exact.cells.find(x=>x.id===id).verifiedResults.find(x=>x.platform===platform));}else if(platform==="macos"&&["core-git-index-commit","core-git-local-sync","core-worktree-repo"].includes(id)){assert.ok(!exact.cells.find(x=>x.id===id).verifiedResults.some(r=>r.platform===platform));if(id!=="core-git-index-commit")assert.equal(expectedRecord("signed",id,platform).policy,"signed-macos-beta-cancel-composite-historical-v1");}else assert.throws(()=>expectedRecord("signed",id,platform));}
  for(const mut of [r=>r.policy="signed-prior-delivery-v1",r=>r.runAttempt=2,r=>r.proofSha256="0".repeat(64),r=>r.testedTree="0".repeat(40),r=>r.conclusion="failed",r=>r.platform="windows",r=>r.id="core-agent-session"]){
   const q=structuredClone(b);mut(q.cells.find(c=>c.id===id).verifiedResults[0]);assert.throws(()=>validate(q));
  }
  const q=structuredClone(b);q.cells.find(c=>c.id===id).admissionPolicy="signed-prior-delivery-v1";assert.throws(()=>validate(q));
  const dup=structuredClone(b);const c=dup.cells.find(c=>c.id===id);c.verifiedResults.push(c.verifiedResults[0]);assert.throws(()=>validate(dup));
  assert.throws(()=>signedProof(id,path.join(ROOT,"missing-proof-test-only")));
 }
});

test("five supplemental native candidates retain exact historical multi-source union",()=>{
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json")));
 const original=[...NATIVE_IDS.map(id=>expectedRecord("native",id,"linux")),...DESKTOP_CELLS.map(([id,p])=>expectedRecord("native",id,p))];
 for(const r of original)assert.ok(ledger.verifiedResults.some(x=>JSON.stringify(x)===JSON.stringify(r)));
 const newRows=ledger.verifiedResults.filter(r=>r.policy==="native-frozen-supplemental-v2");
 assert.equal(newRows.length,5);
 for(const r of newRows){assert.deepEqual(r,expectedRecord("native",r.id,r.platform));assert.ok(r.sourceRuns.length>0);}
 assert.equal(verifyHistoricalNative(ledger).canonicalBaselineGateChanged,false);
 for(const mut of [r=>r.sourceRuns.pop(),r=>r.platform="unknown",r=>r.runId=1,r=>r.proofSha256="0".repeat(64)]){const q=structuredClone(ledger);mut(q.verifiedResults.find(r=>r.policy==="native-frozen-supplemental-v2"));assert.throws(()=>verifyHistoricalNative(q));}
});

test("exact Linux MR local and clipboard union add only two separate historical records",()=>{
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json")));
 const rows=ledger.verifiedResults.filter(r=>["native-frozen-historical-mr-local-v1","historical-clipboard-union-v1"].includes(r.policy));assert.equal(rows.length,2);
 for(const r of rows){assert.deepEqual(r,expectedRecord("native",r.id,"linux"));for(const p of ["windows","macos"])assert.throws(()=>expectedRecord("native",r.id,p));}
 const all=verifyHistoricalNative(ledger);assert.equal(all.verifiedHistorical,34);assert.equal(all.canonicalNativeDenominator,96);assert.equal(all.canonicalBaselineGateChanged,false);
 const bad=structuredClone(ledger);bad.verifiedResults.find(r=>r.id==="GE-MY-006").runId=1;assert.throws(()=>verifyHistoricalNative(bad));
});

test("one additional signed Linux portable row preserves exact Windows install and rejects cross-platform scope",()=>{
 const id="delivery-install-launch-remove",b=priorSigned();
 const c=b.cells.find(x=>x.id===id);assert.equal(validate(b).verified,19);assert.equal(validate(b).required,27);assert.equal(validate(b).complete,false);
 assert.equal(signedProof(id).caseAdmitted,false);assert.equal(c.admissionPolicy,"signed-portable-linux-macos-and-prior-windows-v1");
 assert.deepEqual(c.verifiedResults,[expectedRecord("signed",id,"windows"),expectedRecord("signed",id,"linux"),expectedRecord("signed",id,"macos")]);
 assert.equal(c.verifiedResults[0].policy,"signed-prior-delivery-v1");
 assert.equal(c.verifiedResults[1].policy,"signed-portable-linux-delivery-historical-v1");
 assert.deepEqual(verifyHistoricalSigned(id,c.verifiedResults),["windows","linux","macos"]);
 assert.equal(expectedRecord("signed",id,"macos").policy,"signed-portable-macos-delivery-historical-v1");
 for(const mutate of [x=>x.admissionPolicy="signed-prior-delivery-v1",x=>x.admissionPolicy="signed-portable-linux-delivery-historical-v1",x=>x.verifiedResults[1].platform="macos",x=>x.verifiedResults[1].policy=x.verifiedResults[0].policy,x=>x.verifiedResults[0].policy=x.verifiedResults[1].policy,x=>x.verifiedResults[1].proofSha256="0".repeat(64),x=>x.verifiedResults.push(x.verifiedResults[1])]){
  const q=structuredClone(b);mutate(q.cells.find(x=>x.id===id));assert.throws(()=>validate(q));
 }
 assert.equal(signedAdmissionPolicy(id,[c.verifiedResults[0]]),"signed-prior-delivery-v1");
 assert.equal(signedAdmissionPolicy(id,[c.verifiedResults[1]]),"signed-portable-linux-delivery-historical-v1");
 assert.equal(signedAdmissionPolicy(id,c.verifiedResults.slice(0,2)),"signed-portable-linux-and-prior-windows-v1");
 assert.equal(signedAdmissionPolicy(id,[c.verifiedResults[2]]),"signed-portable-macos-delivery-historical-v1");
 assert.throws(()=>signedAdmissionPolicy(id,[c.verifiedResults[0],c.verifiedResults[2]]));
 assert.throws(()=>signedAdmissionPolicy(id,[c.verifiedResults[1],c.verifiedResults[2]]));
 assert.throws(()=>signedProof(id,path.join(ROOT,"missing-proof-test-only")));
});

test("five v3 historical native cells require the exact whole source union",()=>{
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json")));
 const rows=ledger.verifiedResults.filter(r=>r.policy==="native-frozen-git-worktree-v3");assert.equal(rows.length,5);
 for(const r of rows){assert.deepEqual(r,expectedRecord("native",r.id,r.platform));assert.ok(r.sourceRuns.length>0);}
 for(const mutate of [r=>r.sourceRuns.pop(),r=>r.runId=2,r=>r.proofSha256="0".repeat(64),r=>r.platform="unknown"]){const q=structuredClone(ledger);mutate(q.verifiedResults.find(r=>r.policy==="native-frozen-git-worktree-v3"));assert.throws(()=>verifyHistoricalNative(q));}
 assert.equal(verifyHistoricalNative(ledger).verifiedHistorical,34);assert.throws(()=>expectedRecord("native","GE-REP-002","macos"));
});


test("two exact live-reviewed historical native rows only; no cross-platform or physical admission",()=>{
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json")));
 const added=ledger.verifiedResults.filter(r=>NATIVE_TWO_CELLS.some(([id,p])=>r.id===id&&r.platform===p));
 assert.deepEqual(added.map(x=>[x.id,x.platform]),NATIVE_TWO_CELLS);
 for(const r of added){assert.deepEqual(r,expectedRecord("native",r.id,r.platform));assert.throws(()=>expectedRecord("native",r.id,r.platform==="macos"?"windows":"macos"));assert.throws(()=>expectedRecord("native",r.id,r.platform,path.join(ROOT,"missing-proof-test-only")));}
 assert.equal(verifyHistoricalNative(ledger).verifiedHistorical,34);assert.equal(verifyHistoricalNative(ledger).canonicalBaselineGateChanged,false);
 for(const mut of [r=>r.sourceRuns.pop(),r=>r.platform="linux",r=>r.proofSha256="0".repeat(64),r=>r.testedSourceSha="0".repeat(40),r=>r.runId=1,r=>r.physicalTrackpadVerified=true,r=>r.conclusion="failed"]){
   const q=structuredClone(ledger);mut(q.verifiedResults.find(r=>r.id==="GE-DIF-013"&&r.platform==="windows"));assert.throws(()=>verifyHistoricalNative(q));
 }
 assert.throws(()=>expectedRecord("native","GE-DIF-013","linux"));
});

test("separate exact NAT007 diagnostic union and signed Linux restart; no canonical or foreign-platform promotion",()=>{
 const native=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json"))),signed=priorSigned();
 const row=native.verifiedResults.find(r=>r.id==="GE-NAT-007"&&r.platform==="linux"),cell=signed.cells.find(x=>x.id===SIGNED_RESTART.id);
 assert.deepEqual([row.id,row.platform],NATIVE_DIAGNOSTICS_CELL);assert.deepEqual(row,expectedDiagnostics());
 assert.equal(row.sourceRuns.length,2);assert.equal(row.proofSha256,"1162944ebf01686c661c47b02a93e57ecca27ee83b416f8b0b0b307a9573d1f6");
 assert.deepEqual(cell.verifiedResults,[expectedRecord("signed",SIGNED_RESTART.id,"linux"),expectedRecord("signed",SIGNED_RESTART.id,"macos"),expectedRecord("signed",SIGNED_RESTART.id,"windows")]);assert.equal(cell.admissionPolicy,"signed-open-restart-linux-windows-macos-historical-v1");assert.equal(signedMacRestartProof().caseAdmitted,false);
 assert.equal(signedRestartProof().caseAdmitted,false);assert.equal(signedRestartProof().eligible[0].automaticTabRestoreClaim,false);
 assert.equal(verifyHistoricalNative(native).verifiedHistorical,34);assert.equal(validate(signed).verified,19);
 for(const p of ["windows","macos"]){assert.throws(()=>expectedRecord("native","GE-NAT-007",p));}
 for(const mut of [r=>r.sourceRuns.pop(),r=>r.sourceRuns.reverse(),r=>r.sourceRuns[0].artifactId=1,r=>r.physicalHardware=true,r=>r.proofSha256="0".repeat(64)]){
  const x=structuredClone(native);mut(x.verifiedResults.find(r=>r.id==="GE-NAT-007"&&r.platform==="linux"));assert.throws(()=>verifyHistoricalNative(x));
 }
 for(const mut of [r=>r.platform="windows",r=>r.runAttempt=2,r=>r.proofSha256="0".repeat(64),r=>r.canonicalNative=true]){
  const x=structuredClone(signed);mut(x.cells.find(c=>c.id===SIGNED_RESTART.id).verifiedResults[0]);assert.throws(()=>validate(x));
 }
});

test("exact Windows signed index record adds one fixed core only",()=>{
 const d=priorSigned();
 const c=d.cells.find(x=>x.id==="core-git-index-commit");
 assert.deepEqual(c.verifiedResults,[expectedRecord("signed",c.id,"linux"),expectedRecord("signed",c.id,"windows")]);
 assert.equal(c.admissionPolicy,"signed-git-index-commit-linux-windows-historical-v1");
 assert.equal(validate(d).verified,19);
 for(const mut of [x=>x.verifiedResults[1].platform="macos",x=>x.verifiedResults[1].runAttempt=2,x=>x.verifiedResults[1].policy=x.verifiedResults[0].policy,x=>x.verifiedResults[1].proofSha256="0".repeat(64),x=>x.requiredEvidence.pop(),x=>x.verifiedResults.push(x.verifiedResults[1])]){
  const q=structuredClone(d);mut(q.cells.find(y=>y.id===c.id));assert.throws(()=>validate(q));
 }
});

test("exact signed Agent Linux only; no broad functional admission",()=>{
 const d=priorSigned();
 const c=d.cells.find(x=>x.id==="core-agent-session");
 assert.equal(c.admissionPolicy,"signed-agent-session-linux-historical-v1");
 assert.deepEqual(c.verifiedResults,[expectedRecord("signed",c.id,"linux")]);
 assert.equal(validate(d).verified,19);
 for(const platform of ["windows","macos"])assert.throws(()=>expectedRecord("signed",c.id,platform));
 for(const mutate of [x=>x.verifiedResults[0].platform="macos",x=>x.verifiedResults[0].runAttempt=2,x=>x.verifiedResults[0].proofSha256="0".repeat(64),x=>x.requiredEvidence.pop(),x=>x.verifiedResults.push(x.verifiedResults[0])]){
  const q=structuredClone(d);mutate(q.cells.find(y=>y.id===c.id));assert.throws(()=>validate(q));
 }
});

test("exact signed Windows local Sync, no cross-platform or broad functional admission",()=>{
 const d=priorSigned();
 const c=d.cells.find(x=>x.id==="core-git-local-sync");
 assert.equal(c.admissionPolicy,"signed-git-local-sync-linux-windows-historical-v1");
 assert.deepEqual(c.verifiedResults,[expectedRecord("signed",c.id,"linux"),expectedRecord("signed",c.id,"windows")]);assert.equal(validate(d).verified,19);
 assert.equal(expectedRecord("signed",c.id,"macos").policy,"signed-macos-beta-cancel-composite-historical-v1");
 for(const mut of [x=>x.verifiedResults[1].platform="macos",x=>x.verifiedResults[1].runAttempt=2,x=>x.verifiedResults[1].proofSha256="0".repeat(64),x=>x.requiredEvidence.pop(),x=>x.verifiedResults.push(x.verifiedResults[1])]){
  const q=structuredClone(d);mut(q.cells.find(y=>y.id===c.id));assert.throws(()=>validate(q));
 }
});

test("exact five-source historical SEC001 Linux only; encoded metadata authority observed, no signed/native foreign promotion",()=>{
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json")));
 const row=ledger.verifiedResults.find(x=>x.id==="GE-SEC-001"&&x.platform==="linux");
 assert.deepEqual(row,expectedSec001());assert.equal(row.sourceRuns.length,5);
 for(const p of ["windows","macos"])assert.throws(()=>expectedRecord("native","GE-SEC-001",p));
 for(const mut of [r=>r.sourceRuns.pop(),r=>r.sourceRuns.reverse(),r=>r.sourceRuns[0].artifactId=1,r=>r.proofSha256="0".repeat(64),r=>r.encodedMetadataExercised=true,r=>r.platform="macos"]){const q=structuredClone(ledger);mut(q.verifiedResults.find(x=>x.id==="GE-SEC-001"&&x.platform==="linux"));assert.throws(()=>verifyHistoricalNative(q));}
 assert.equal(verifyHistoricalNative(ledger).verifiedHistorical,34);
});

test("exact four-source historical SEC002 Linux only; no promotion of another platform or signed/canonical gate",()=>{
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json")));
 const row=ledger.verifiedResults.find(x=>x.id==="GE-SEC-002"&&x.platform==="linux");
 assert.deepEqual(row,expectedSec002());assert.equal(row.sourceRuns.length,4);assert.equal(row.runId,52487543335);
 assert.equal(verifyHistoricalNative(ledger).verifiedHistorical,34);assert.equal(verifyHistoricalNative(ledger).canonicalBaselineGateChanged,false);
 for(const p of ["windows","macos"])assert.throws(()=>expectedRecord("native","GE-SEC-002",p));
 assert.throws(()=>expectedRecord("signed","GE-SEC-002","linux"));
 for(const mut of [r=>r.sourceRuns.pop(),r=>r.sourceRuns.reverse(),r=>r.sourceRuns[0].artifactId=1,r=>r.proofSha256="0".repeat(64),r=>r.platform="macos",r=>r.canonicalAdmissionChanged=true,r=>r.runAttempt=2]){
   const q=structuredClone(ledger);mut(q.verifiedResults.find(x=>x.id==="GE-SEC-002"&&x.platform==="linux"));assert.throws(()=>verifyHistoricalNative(q));
 }
 assert.throws(()=>expectedSec002(path.join(ROOT,"missing-proof-test-only")));
});

test("only exact historical Linux INT003 row is admitted from four actual bounded integration scenarios",()=>{
 const ledger=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/historical-native.json"),"utf8"));const row=ledger.verifiedResults.find(r=>r.id==="GE-INT-003");
 assert.deepEqual(row,expectedInt003());assert.equal(row.sourceRuns.length,4);assert.equal(row.runId,52496727732);assert.equal(verifyHistoricalNative(ledger).verifiedHistorical,34);
 for(const platform of ["windows","macos"])assert.throws(()=>expectedRecord("native","GE-INT-003",platform));
 for(const change of [r=>r.sourceRuns.pop(),r=>r.platform="windows",r=>r.proofSha256="0".repeat(64)]){const d=structuredClone(ledger);change(d.verifiedResults.find(r=>r.id==="GE-INT-003"));assert.throws(()=>verifyHistoricalNative(d));}
});

test("shallow-compatible prior reconstruction authenticates every unchanged byte",()=>{
 const current=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/signed-core.json")));
 assert.equal(validate(priorSigned(current)).verified,19);
 for(const mutate of [
  x=>x.cells.find(c=>c.id==="core-git-index-commit").verifiedResults[2].runAttempt=2,
  x=>x.cells.find(c=>c.id==="core-git-index-commit").verifiedResults[1].testedTree="0".repeat(40),
  x=>x.cells.find(c=>c.id==="core-git-index-commit").admissionPolicy="signed-git-index-commit-linux-windows-historical-v1",
  x=>x.cells.find(c=>c.id==="core-git-index-commit").verifiedResults.reverse(),
  x=>x.cells.find(c=>c.id==="core-git-local-sync").verifiedResults[0].runId=1,
  x=>x.cells[0].requiredEvidence.pop(),
  x=>x.release.sourceSha="0".repeat(40),
 ]){const q=structuredClone(current);mutate(q);assert.throws(()=>priorSigned(q));}
});
test("exact Mac signed index triple preserves prior Linux Windows and adds only approved Mac",()=>{
 const previous=priorSigned(), current=preCompositeSigned(JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/signed-core.json"))));
 const expected=structuredClone(previous), c=expected.cells.find(x=>x.id==="core-git-index-commit");c.admissionPolicy="signed-git-index-commit-linux-windows-macos-historical-v1";c.verifiedResults.push(expectedRecord("signed",c.id,"macos"));
 assert.deepEqual(current,expected);assert.equal(validate(current).verified,20);
 for(const mutate of [x=>x.verifiedResults[2].runAttempt=2,x=>x.verifiedResults[2].proofSha256="0".repeat(64),x=>x.verifiedResults[2].platform="windows",x=>x.verifiedResults[2].testedTree="0".repeat(40),x=>x.verifiedResults.push(x.verifiedResults[2]),x=>x.admissionPolicy="signed-git-index-commit-linux-windows-historical-v1"]){
  const q=structuredClone(current);mutate(q.cells.find(x=>x.id===c.id));assert.throws(()=>validate(q));
 }
});

test("exact signed Mac composite preserves prior 20 rows and admits only two Mac entries",()=>{
 const current=JSON.parse(readFileSync(path.join(ROOT,"test/e2e/catalog/signed-core.json")));
 assert.equal(validate(current).verified,22);assert.equal(validate(preCompositeSigned(current)).verified,20);
 for(const id of ["core-git-local-sync","core-worktree-repo"]){
  for(const mutate of [r=>r.proofSha256="0".repeat(64),r=>r.runAttempt=2,r=>r.testedTree="0".repeat(40),r=>r.platform="windows"]){
   const q=structuredClone(current);mutate(q.cells.find(x=>x.id===id).verifiedResults.at(-1));assert.throws(()=>preCompositeSigned(q));assert.throws(()=>validate(q));
  }
 }
});
