// Current-only driver source identity. No frozen or signed fallback.
import assert from "node:assert/strict";
import path from "node:path";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
export function sourceIdentity(){
 const e=process.env;
 assert.equal(e.GITHUB_REF,"refs/heads/test/e2e-current-app006-app008-retained-failed-only");assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch");
 const v=JSON.parse(readFileSync(path.join(e.GE_E2E_OUTPUT_DIR,"current-forward-source-identity.json"),"utf8"));
 const g=spawnSync("/usr/bin/git",["rev-parse","HEAD"],{encoding:"utf8",timeout:10000});assert.equal(g.status,0);assert.equal(g.stdout.trim(),e.GITHUB_SHA);
 assert.equal(v.sourceSha,e.GITHUB_SHA);assert.equal(v.currentProductSha,"c93e12e7f69605f8c0b6f54a551969469971a1ce");assert.equal(v.currentProductTree,"eb666eefccda6119383b02f05f05236fba5480eb");assert.equal(v.historicalAdmission,false);assert.equal(v.productionPackage,false);assert.equal(v.producerArtifactId,18145295730);
 return {...v,sourceRelation:"exact-reviewed-current-product-control-delta",currentProductEquivalent:true,productEquivalent:false,releaseVerified:false};
}
