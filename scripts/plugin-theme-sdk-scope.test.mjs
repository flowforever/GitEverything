import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { BASE,TREE,MODE,GUARD,PINS,SDK_TITLES,FRONTEND,nativeRoster,validateScope,validateNative,validateFrontend,validateSdk } from "./plugin-theme-sdk-scope.mjs";
const sha="1".repeat(40),env={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",GITHUB_WORKFLOW_REF:"flowforever/GitEverything/.github/workflows/e2e-regression.yml@refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha,GITHUB_WORKFLOW_SHA:sha};
const observation=()=>({head:sha,tree:"2".repeat(40),parent:BASE,parentTree:TREE,dirty:"",paths:[...Object.keys(PINS),GUARD],entries:{...PINS,[GUARD]:"100644 blob "+"3".repeat(40)+"\t"+GUARD}});
test("exact actual merged source, path, byte and hosted route guard",()=>{
 const r=validateScope(observation(),env);assert.equal(r.originalBaseTree,TREE);assert.equal(r.parentTree,TREE);assert.equal(r.sdkTests,90);assert.equal(r.frontendTests,77);assert.deepEqual(r.expectedNative,{linux:13,windows:12,macosIntel:13});assert.equal(r.productionAuthority,false);assert.equal(r.pluginRuntimeLaunch,false);
 for(const f of [o=>o.parent="0".repeat(40),o=>o.parentTree="0".repeat(40),o=>o.paths.push("src-tauri/Cargo.lock"),o=>o.paths.pop(),o=>o.entries[Object.keys(PINS)[0]]="wrong",o=>o.entries[GUARD]=o.entries[GUARD].replace("100644","100755"),o=>o.dirty=" M source"]){const o=observation();f(o);assert.throws(()=>validateScope(o,env));}
 for(const key of Object.keys(env))assert.throws(()=>validateScope(observation(),{...env,[key]:"wrong"}));
});
test("native exact platform-specific resource and registry test roster, no false result",()=>{
 for(const [p,n] of [["linux",13],["windows",12],["macos-intel",13]]){const names=nativeRoster(p);assert.equal(names.length,n);const rows=["running "+n+" tests",...names.map(x=>"test "+x+" ... ok"),"test result: ok. "+n+" passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];assert.equal(validateNative(p,rows.join("\n")).passed,n);for(const bad of [rows.slice(1),rows.concat(rows[1]),rows.map((l,i)=>i===1?l.replace("ok","ignored"):l),rows.map((l,i)=>i===1?"test foreign ... ok":l)])assert.throws(()=>validateNative(p,bad.join("\n")));for(const name of names){const [,module,,fn]=name.split("::");const source=readFileSync("src-tauri/src/extensions/"+module+".rs","utf8");assert.match(source,new RegExp("\\bfn "+fn+"\\s*\\("));}}
 assert.throws(()=>nativeRoster("macos-arm64"));
});
test("exact all 77 actual frontend titles, no skips and strict TSC",()=>{
 const make=()=>({success:true,numTotalTests:77,numPassedTests:77,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(FRONTEND).map(([name,titles])=>({name:"/tmp/"+name,status:"passed",assertionResults:titles.map(fullName=>({status:"passed",fullName,failureMessages:[]}))}))});
 const app="Application TypeScript: PASS",ts="Test TypeScript: PASS";assert.equal(validateFrontend(make(),app,ts).frontendTests,77);
 for(const f of [r=>r.numPassedTests=76,r=>r.testResults[0].assertionResults.pop(),r=>r.testResults[1].assertionResults[0].fullName="fake",r=>r.testResults[0].assertionResults[0].status="skipped",r=>r.testResults.pop()]){const r=make();f(r);assert.throws(()=>validateFrontend(r,app,ts));}assert.throws(()=>validateFrontend(make(),"bad",ts));
});
test("exact 87 existing SDK tests plus three theme resource checks, no missing or skipped checks",()=>{
 const rows=[...SDK_TITLES.map((n,i)=>`ok ${i+1} - ${n}`),"1..90","# tests 90","# suites 0","# pass 90","# fail 0","# cancelled 0","# skipped 0","# todo 0"];
 assert.equal(validateSdk(rows.join("\n")).sdkTests,90);for(const bad of [rows.slice(1),rows.concat(rows[0]),rows.map((l,i)=>i===0?"not ok 1 - foreign":l),rows.map((l,i)=>i===0?l+" # SKIP":l),rows.map(l=>l==="# pass 90"?"# pass 89":l)])assert.throws(()=>validateSdk(bad.join("\n")));
});
// Original experimental workflow assertion archived in test/fixtures/plugin-historical-experiment-archive.json.
