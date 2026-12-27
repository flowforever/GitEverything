import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,rmSync} from "node:fs";
import path from "node:path";
import os from "node:os";
import {CELLS,PROOF_FILE,proof,expectedRecord,verifyRecords,isSupplementalCell} from "./e2e-historical-native-supplemental.mjs";
test("exact five supplemental rows and no implicit macOS repo admission",()=>{
 assert.equal(CELLS.length,5);assert.equal(isSupplementalCell("GE-REP-006","macos"),false);
 assert.throws(()=>expectedRecord("GE-APP-001","windows"));assert.throws(()=>expectedRecord("GE-GIT-002","linux"));
 const p=proof(),records=CELLS.map(c=>expectedRecord(c.caseId,c.platform));const cases=JSON.parse(readFileSync(new URL("../test/e2e/catalog/cases.json",import.meta.url))).cases;
 assert.equal(verifyRecords(records,cases).length,5);
 for(const c of CELLS){const r=records.find(r=>r.id===c.caseId&&r.platform===c.platform);assert.deepEqual(r.sourceRuns,c.scenarios.map(s=>p.rawScenarios[s]));assert.equal(r.runId,Math.max(...r.sourceRuns.map(x=>x.runId)));}
 assert.throws(()=>verifyRecords([...records,records[0]],cases));
 for(const change of [{sourceRuns:[]},{runId:1},{proofSha256:"0".repeat(64)},{platform:"linux"},{conclusion:"failed"}])assert.throws(()=>verifyRecords([{...records[0],...change}],cases));
});
test("tampered immutable manifest cannot validate",()=>{
 const root=mkdtempSync(path.join(os.tmpdir(),"ge-native-supp-proof-"));try{const p=path.join(root,PROOF_FILE);mkdirSync(path.dirname(p),{recursive:true});writeFileSync(p,readFileSync(new URL("../"+PROOF_FILE,import.meta.url)).toString()+" ");assert.throws(()=>proof(root));}finally{rmSync(root,{recursive:true,force:true});}
});
