// Current-only driver source identity. No frozen or signed fallback.
import assert from "node:assert/strict";
import path from "node:path";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
export function sourceIdentity(){
 const e=process.env;
 assert.equal(e.GITHUB_REF,"refs/heads/test/e2e-current-linux-normal-retained-app006-app008");assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch");
 const v=JSON.parse(readFileSync(path.join(e.GE_E2E_OUTPUT_DIR,"current-forward-source-identity.json"),"utf8"));
 const g=spawnSync("/usr/bin/git",["rev-parse","HEAD"],{encoding:"utf8",timeout:10000});assert.equal(g.status,0);assert.equal(g.stdout.trim(),e.GITHUB_SHA);
 assert.equal(v.sourceSha,e.GITHUB_SHA);assert.equal(v.row,e.GE_CURRENT_FORWARD_ROW);assert.equal(v.row,e.GE_NATIVE_SCENARIO==="current-app008"?"app008":"repo-dock");assert.equal(v.producerSourceSha,"9ca5fabdc1c7eccdfd8dbb3d8ca317980371f4ab");assert.equal(v.producerSourceTree,"849e465a610ec48d012249b3393ef8ae3f9ee1bb");assert.equal(v.historicalAdmission,false);assert.equal(v.productionPackage,false);assert.equal(v.producerArtifactId,18191057934);
 return {...v,sourceRelation:"exact-reviewed-current-product-control-delta",currentProductEquivalent:true,productEquivalent:false,releaseVerified:false};
}
