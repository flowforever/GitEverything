// Exactly five additional historical Native cases, independent of original
// 13 native and 7 signed proof policies; never a canonical or signed result.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {BASELINE} from "./e2e-historical-admissions.mjs";
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..");
export const POLICY="native-frozen-supplemental-v2";
export const PROOF_FILE="test/e2e/catalog/historical-native-supplemental-v2-proof.json";
export const PROOF_SHA="1d75423ca631d69a96d7106846cd5c16182d7dd6205a8614f314d6afa10c5ca3";
export const CELLS=[
 {caseId:"GE-GIT-002",layer:"native",platform:"windows",scenarios:["windows/core","windows/desktop-sync-failure"]},
 {caseId:"GE-GIT-002",layer:"native",platform:"macos",scenarios:["macos/core","macos/desktop-sync-failure"]},
 {caseId:"GE-REP-002",layer:"native",platform:"windows",scenarios:["windows/desktop-repo-ingress"]},
 {caseId:"GE-REP-006",layer:"native",platform:"linux",scenarios:["linux/core","linux/repo-library","linux/repo-identity","linux/repo-external-actions"]},
 {caseId:"GE-REP-006",layer:"native",platform:"windows",scenarios:["windows/core","windows/desktop-repo-menu","windows/desktop-repo-external","windows/desktop-repo-file-manager"]}
];
export function isSupplementalCell(id,platform){return CELLS.some(c=>c.caseId===id&&c.platform===platform);}
export function proof(root=ROOT){
 const bytes=readFileSync(path.join(root,PROOF_FILE));assert.equal(createHash("sha256").update(bytes).digest("hex"),PROOF_SHA,"supplemental proof bytes changed");
 const m=JSON.parse(bytes);assert.equal(m.schemaVersion,2);assert.equal(m.repository,"flowforever/GitEverything");assert.equal(m.repositoryId,1460836179);
 assert.deepEqual(m.baseline,BASELINE);assert.equal(m.policy,POLICY);assert.equal(m.canonicalNativeDenominator,96);assert.equal(m.canonicalAdmissionChanged,false);assert.equal(m.caseAdmitted,false);
 assert.deepEqual(m.eligible,CELLS);
 assert.deepEqual(new Set(Object.keys(m.rawScenarios)),new Set(CELLS.flatMap(c=>c.scenarios)));
 assert.deepEqual(new Set(Object.keys(m.rawProducers)),new Set(["linux","windows","macos"]));
 assert.equal(m.independentAudits.length,3);
 assert.ok(m.independentAudits.every(a=>a.caseAdmitted===false&&a.canonicalNativeDenominator===96));
 return m;
}
export function expectedRecord(id,platform,root=ROOT){
 const c=CELLS.find(c=>c.caseId===id&&c.platform===platform);assert.ok(c,"unreviewed supplemental native cell");
 const m=proof(root),sourceRuns=c.scenarios.map(s=>m.rawScenarios[s]),anchor=sourceRuns.reduce((a,b)=>a.runId>b.runId?a:b);
 return {id,platform,conclusion:"passed",scope:"historical-native-instrumented-functional",baselineSha:BASELINE.sha,baselineTree:BASELINE.tree,policy:POLICY,runId:anchor.runId,runAttempt:1,testedSourceSha:anchor.sourceSha,testedTree:anchor.sourceTree,proofFile:PROOF_FILE,proofSha256:PROOF_SHA,sourceRuns};
}
export function verifyRecords(records,cases,root=ROOT){
 assert.ok(Array.isArray(records));proof(root);
 const seen=new Set();
 for(const r of records){assert.deepEqual(r,expectedRecord(r.id,r.platform,root));const key=JSON.stringify([r.id,r.platform]);assert.ok(!seen.has(key),"duplicate supplemental native result");seen.add(key);}
 if(cases){const required=cases.filter(c=>c.scope==="existing-product").flatMap(c=>c.required_matrix.filter(x=>x.level==="native").map(x=>JSON.stringify([c.id,x.platform])));assert.equal(required.length,96);assert.ok(CELLS.every(c=>required.includes(JSON.stringify([c.caseId,c.platform]))));}
 return [...seen].sort().map(x=>{const [id,platform]=JSON.parse(x);return {id,platform,layer:"native"};});
}
