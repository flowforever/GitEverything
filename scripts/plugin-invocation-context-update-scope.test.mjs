import assert from "node:assert/strict";
import {test} from "node:test";
import {PINS,UNCHANGED,PARENT,PARENT_TREE,COMPONENT_ROSTER,nativeRoster,validateScope,validateFrontend,validateNative} from "./plugin-invocation-context-update-scope.mjs";
const e={GITHUB_ACTIONS:"true",RUNNER_ENVIRONMENT:"github-hosted",GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:"1".repeat(40)};
const guards=["scripts/plugin-invocation-context-update-scope.mjs","scripts/plugin-invocation-context-update-scope.test.mjs"];
const obs=()=>({head:e.GITHUB_SHA,tree:"2".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:Object.keys(PINS).concat(guards),entries:{...PINS,...Object.fromEntries(guards.map(p=>[p,"100644 blob "+"3".repeat(40)+"\t"+p]))},unchanged:{...UNCHANGED}});
test("exact grouped source only, pinned immutable prior Pi/Worktree evidence not fresh",()=>{
 const x=obs();assert.deepEqual(validateScope(x,e).expectedNativeTests,{linux:80,windows:75,"macos-intel":80});
 for(const change of [x=>x.paths.push("src/lib/agent.ts"),x=>x.parent="0".repeat(40),x=>x.unchanged["packages/plugin-sdk"]="0".repeat(40),x=>x.entries[Object.keys(PINS)[0]]="wrong",x=>x.dirty=" M source"]){const y=obs();change(y);assert.throws(()=>validateScope(y,e));}
 assert.throws(()=>validateScope(x,{...e,PROFILE:"daily"}));
});
test("83 unique focused frontend titles, rejection of skipped, replaced and duplicate suites",()=>{
 const make=()=>({success:true,numTotalTests:83,numPassedTests:83,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
 assert.equal(validateFrontend(make()).frontendTests,83);
 for(const change of [x=>x.testResults[0].assertionResults[0].fullName="foreign",x=>x.testResults[0].assertionResults[0].status="skipped",x=>x.testResults[1]=x.testResults[0],x=>x.numFailedTests=1]){const y=make();change(y);assert.throws(()=>validateFrontend(y));}
});
test("exact per-platform native libtest roster, no duplicate, unrun, ignored or failing results",()=>{
 for(const p of ["linux","windows","macos-intel"]){
   const names=nativeRoster(p),count=names.length;assert.equal(count,p==="windows"?75:80);
   const lines=["running "+count+" tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. "+count+" passed; 0 failed; 0 ignored; 0 measured; 100 filtered out; finished in 0.01s"];
   assert.equal(validateNative(p,lines.join("\n")).passed,count);
   for(const raw of [lines.slice(1),lines.concat(lines[1]),lines.map((l,i)=>i===1?l.replace("ok","ignored"):l),lines.map((l,i)=>i===1?"test foreign ... ok":l)])assert.throws(()=>validateNative(p,raw.join("\n")));
 }
});
// Original experimental workflow assertion archived in test/fixtures/plugin-historical-experiment-archive.json.
