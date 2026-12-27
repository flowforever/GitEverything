import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import path from "node:path";
import {ROOT,BASELINE,NATIVE_IDS,DESKTOP_CELLS,SIGNED_CORE_PLATFORMS,proof,expectedRecord,verifyHistoricalNative,verifyHistoricalSigned} from "./e2e-historical-admissions.mjs";
import {blankCatalog,validate} from "./e2e-signed-core-readiness.mjs";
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
 assert.throws(()=>expectedRecord("signed","delivery-install-launch-remove","linux"));
 assert.throws(()=>expectedRecord("signed","core-git-index-commit","windows"));
 const q=structuredClone(b);q.cells[0].verifiedResults.push(q.cells[0].verifiedResults[0]);assert.throws(()=>validate(q));
});
test("actual manifest file must exist at exact digest",()=>assert.throws(()=>proof("native",path.join(ROOT,"missing-proof-test-only"))));
