// Current-only driver source identity. No frozen or signed fallback.
import assert from "node:assert/strict";
import path from "node:path";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
export function sourceIdentity(){
 const e=process.env;
 assert.equal(e.GITHUB_REF,"refs/heads/test/e2e-current-linux-fresh-host-app006-app008-47b85579-lean-v3");assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch");
 const v=JSON.parse(readFileSync(path.join(e.GE_E2E_OUTPUT_DIR,"current-forward-source-identity.json"),"utf8"));
 const g=spawnSync("/usr/bin/git",["rev-parse","HEAD"],{encoding:"utf8",timeout:10000});assert.equal(g.status,0);assert.equal(g.stdout.trim(),e.GITHUB_SHA);
 assert.equal(v.sourceSha,e.GITHUB_SHA);assert.equal(v.row,e.GE_CURRENT_FORWARD_ROW);assert.equal(v.row,e.GE_NATIVE_SCENARIO==="current-app008"?"app008":"repo-dock");assert.equal(v.producerSourceSha,"70072f20e7290b45b2196c8e273547212b9d658d");assert.equal(v.producerSourceTree,"21eaf800770ddc2695283ce17c9cd9e896dc22cf");assert.equal(v.historicalAdmission,false);assert.equal(v.productionPackage,false);assert.equal(v.producerArtifactId,18204081796);
 return {...v,sourceRelation:"exact-reviewed-immutable-build-control-delta",immutableBuildEquivalent:true,currentBranchEquivalent:false,producerRuntimeEquivalent:false,productEquivalent:false,releaseVerified:false};
}
