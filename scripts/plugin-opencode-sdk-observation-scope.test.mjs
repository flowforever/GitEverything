import assert from "node:assert/strict";
import test from "node:test";
import { BASE,TREE,MODE,GUARD,PINS,SDK_TITLES,FRONTEND,nativeRoster,validateScope,validateNative,validateFrontend,validateSdk } from "./plugin-opencode-sdk-observation-scope.mjs";
const sha="1".repeat(40),env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha,GITHUB_WORKFLOW_SHA:sha};
const observation=()=>({head:sha,tree:"2".repeat(40),parent:BASE,parentTree:TREE,dirty:"",paths:[...Object.keys(PINS),GUARD],entries:{...PINS,[GUARD]:"100644 blob "+"3".repeat(40)+"\t"+GUARD}});
test("exact source, path, byte and hosted route guard",()=>{
 const r=validateScope(observation(),env);assert.equal(r.sdkTests,87);assert.equal(r.frontendTests,19);assert.equal(r.expectedNative.linux,28);assert.equal(r.productionAuthority,false);
 for(const f of [o=>o.parent="0".repeat(40),o=>o.parentTree="0".repeat(40),o=>o.paths.push("src-tauri/Cargo.lock"),o=>o.paths.pop(),o=>o.entries[Object.keys(PINS)[0]]="wrong",o=>o.entries[GUARD]=o.entries[GUARD].replace("100644","100755"),o=>o.dirty=" M source"]){const o=observation();f(o);assert.throws(()=>validateScope(o,env));}
 for(const key of Object.keys(env)){assert.throws(()=>validateScope(observation(),{...env,[key]:"wrong"}));}
});
test("native exact 25 retained plus three OpenCode, no false result",()=>{
 for(const p of ["linux","windows","macos-intel"]){const names=nativeRoster(p);assert.equal(names.length,28);const rows=["running 28 tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. 28 passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];assert.equal(validateNative(p,rows.join("\n")).passed,28);for(const bad of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l)])assert.throws(()=>validateNative(p,bad.join("\n")));}
 assert.throws(()=>nativeRoster("macos-arm64"));
});
test("exact 19 selected and 26 excluded frontend titles, strict TSC",()=>{
 const make=()=>({success:true,numTotalTests:45,numPassedTests:19,numFailedTests:0,numPendingTests:26,numTodoTests:0,testResults:Object.entries(FRONTEND).map(([name,r])=>({name:"/tmp/"+name,status:"passed",assertionResults:Object.entries(r).flatMap(([status,titles])=>titles.map(fullName=>({status,fullName,failureMessages:[]})))}))});
 const app="Application TypeScript: PASS",ts="Test TypeScript: PASS";assert.equal(validateFrontend(make(),app,ts).frontendTests,19);
 for(const f of [r=>r.numPassedTests=18,r=>r.testResults[0].assertionResults.pop(),r=>r.testResults[1].assertionResults[0].fullName="fake",r=>r.testResults[0].assertionResults[0].status="skipped",r=>r.testResults.pop()]){const r=make();f(r);assert.throws(()=>validateFrontend(r,app,ts));}assert.throws(()=>validateFrontend(make(),"bad",ts));
});
test("exact all 87 SDK titles and summary; no missing, foreign or skipped checks",()=>{
 const rows=[...SDK_TITLES.map((n,i)=>`ok ${i+1} - ${n}`),"1..87","# tests 87","# suites 0","# pass 87","# fail 0","# cancelled 0","# skipped 0","# todo 0"];
 assert.equal(validateSdk(rows.join("\n")).sdkTests,87);for(const bad of [rows.slice(1),rows.concat(rows[0]),rows.map((l,i)=>i===0?"not ok 1 - foreign":l),rows.map((l,i)=>i===0?l+" # SKIP":l),rows.map(l=>l==="# pass 87"?"# pass 86":l)])assert.throws(()=>validateSdk(bad.join("\n")));
});
// Original experimental workflow assertion archived in test/fixtures/plugin-historical-experiment-archive.json.
