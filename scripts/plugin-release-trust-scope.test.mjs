import test from "node:test";
import assert from "node:assert/strict";
import {BASE,TREE,PINS,GUARD,EXPECTED,UNCHANGED,ENV,MODE,nativeRoster,validateNative,validateScope,validateWorkflow} from "./plugin-release-trust-scope.mjs";
const SHA="1".repeat(40);
const e={...ENV,GITHUB_SHA:SHA,GITHUB_WORKFLOW_SHA:SHA};
const good={head:SHA,tree:"2".repeat(40),parent:BASE,parentTree:TREE,dirty:"",paths:[...Object.keys(PINS),GUARD],entries:{...PINS,[GUARD]:"100644 blob "+"3".repeat(40)+"\t"+GUARD},unchanged:{...UNCHANGED}};
test("exact source gate and no production authority",()=>{
 const r=validateScope(good,e);assert.equal(r.scope,MODE);assert.deepEqual(r.expectedNative,EXPECTED);assert.equal(r.productionAuthority,false);assert.equal(r.installedWorkerLaunch,false);
 for(const [k,v] of Object.entries(ENV))assert.throws(()=>validateScope(good,{...e,[k]:v+"x"}));
 for(const [k,v] of Object.entries({head:"x",tree:"x",parent:"4".repeat(40),parentTree:"5".repeat(40),dirty:" M source",paths:good.paths.slice(1)}))assert.throws(()=>validateScope({...good,[k]:v},e));
 assert.throws(()=>validateScope({...good,paths:[...good.paths,good.paths[0]]},e));
 for(const p of Object.keys(PINS))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"foreign"}},e));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:"foreign"}},e));
 assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARD]:"120000 blob "+"3".repeat(40)+"\t"+GUARD}},e));
});
const raw=(platform)=>{const names=nativeRoster(platform);return ["running "+names.length+" tests",...names.map(n=>"test "+n+" ... ok"),"","test result: ok. "+names.length+" passed; 0 failed; 0 ignored; 0 measured; 422 filtered out; finished in 0.10s"].join("\n");};
test("exact new release trust and existing consent/enrollment regression rosters per platform",()=>{
 for(const [platform,count] of Object.entries(EXPECTED)){const names=nativeRoster(platform),r=validateNative(platform,raw(platform));assert.equal(names.length,count);assert.equal(r.passed,count);assert.equal(r.existingRegressionTests,platform==="linux"?19:16);assert.equal(r.operationConsentTests,platform==="linux"?4:1);assert.equal(r.releaseTrustTests,7);assert.equal(r.installedWorkerLaunch,false);assert.equal(r.productionAuthority,false);
  const line="test "+names[0]+" ... ok";for(const bad of [raw(platform).replace(line,""),raw(platform).replace(line,line+"\n"+line),raw(platform).replace(line,line.replace("ok","FAILED")),raw(platform).replace(line,line.replace("ok","ignored")),raw(platform).replace("0 failed","1 failed"),raw(platform)+"\nrunning 1 test",raw(platform)+"\ntest foreign ... ok"])assert.throws(()=>validateNative(platform,bad));
 }
 assert.throws(()=>nativeRoster("macos-arm64"));assert.throws(()=>validateNative("windows",raw("linux")));
});
// Original experimental workflow assertion archived in test/fixtures/plugin-historical-experiment-archive.json.
