import test from "node:test";
import assert from "node:assert/strict";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,SDK_ROSTER,SETTINGS_ROSTER,NATIVE_ROSTER,validateScope,validateFrontend,validateNative} from "./plugin-companion-context-dossier-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const observation=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const sdk=()=>[...SDK_ROSTER.map(n=>"✔ "+n+" (1.5ms)"),"ℹ tests 9","ℹ pass 9","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"].join("\n");
const settings=()=>({success:true,numTotalTests:32,numPassedTests:32,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(SETTINGS_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
const native=()=>["running 5 tests",...NATIVE_ROSTER.map(n=>"test "+n+" ... ok"),"test result: ok. 5 passed; 0 failed; 0 ignored; 0 measured; 598 filtered out; finished in 0.5s"].join("\n");
test("exact mixed scope with historical fixture proof explicitly separate",()=>{
 const r=validateScope(observation(),env);assert.equal(r.scope,MODE);assert.equal(r.priorRun,52224012846);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.actualNativeModalCases,0);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign repository invocation branch profile SHA ancestry or dirty source denied",()=>{
 for(const k of Object.keys(env))assert.throws(()=>validateScope(observation(),{...env,[k]:"foreign"}));
 for(const k of ["parent","parentTree","dirty","head","tree"])assert.throws(()=>validateScope({...observation(),[k]:"foreign"},env));
});
test("exact nineteen product source blobs/modes plus immutable workflow; changed path, guard mode or prior native proof mutation denied",()=>{
 const good=observation(),workflow=".github/workflows/e2e-regression.yml";
 assert.equal(Object.keys(PINNED_ENTRIES).length,20);
 for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
 assert.throws(()=>validateScope({...good,paths:[...good.paths,"src-tauri/Cargo.toml"]},env));
 assert.throws(()=>validateScope({...good,paths:good.paths.filter(p=>p!==workflow)},env));
 assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("SDK nine and Settings exact names counts pass, never provider/native modal",()=>{
 const r=validateFrontend(sdk(),settings());
 assert.equal(r.sdkTests,9);assert.equal(r.settingsTests,32);assert.equal(r.actualNativeModalCases,0);assert.equal(r.settingsRendererMockIpc,true);assert.equal(r.providerExecution,false);
});
test("SDK missing duplicate wrong skipped and Settings foreign test/suite/error denied",()=>{
 for(const s of [sdk().replace("✔ "+SDK_ROSTER[0],"✖ "+SDK_ROSTER[0]),sdk()+"\n✔ "+SDK_ROSTER[0]+" (1.5ms)",sdk().replace("ℹ pass 9","ℹ pass 8"),sdk().replace("ℹ skipped 0","ℹ skipped 1")])assert.throws(()=>validateFrontend(s,settings()));
 for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"]]){
   const s=settings();mutate(s);assert.throws(()=>validateFrontend(sdk(),s));
 }
});
test("all three native platform exact five-test roster; fake, duplicate, skipped, failed, wrong platform and truncated denied",()=>{
 for(const p of ["linux","windows","macos-intel"])assert.equal(validateNative(p,native().replaceAll("\n","\r\n")).passed,5);
 for(const n of [native().replace("running 5 tests","running 4 tests"),native().replace(" ... ok"," ... ignored"),native()+"\ntest "+NATIVE_ROSTER[0]+" ... ok",native().replace(NATIVE_ROSTER[0],"foreign"),native().replace("5 passed; 0 failed","4 passed; 1 failed"),native().split("\n").slice(0,-1).join("\n")])assert.throws(()=>validateNative("linux",n));
 assert.throws(()=>validateNative("macos",native()));
});
