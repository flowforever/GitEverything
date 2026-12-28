import test from "node:test";
import assert from "node:assert/strict";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,NATIVE_SOURCE_TREE,COMPONENT_ROSTER,nativeRoster,validateScope,validateFrontend,validateNative} from "./plugin-declarative-lifecycle-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const obs=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,nativeTree:NATIVE_SOURCE_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const component=()=>({success:true,numTotalTests:40,numPassedTests:40,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
const ipc="738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.";
const native=platform=>{const names=nativeRoster(platform),count=names.length;return ["running "+count+" tests",...names.map(n=>"test "+n+" ... ok"),"test result: ok. "+count+" passed; 0 failed; 0 ignored; 0 measured; 598 filtered out; finished in 0.5s"].join("\n");};
test("exact declarative lifecycle mixed scope, old proof not relabeled as current",()=>{
  const r=validateScope(obs(),env);assert.equal(r.scope,MODE);assert.equal(r.priorAppearanceForgeCompanionEvidence.runId,52241043806);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.nativeSourceBytesUnchangedFromPrior,false);assert.equal(r.sdkCliSourceBytesUnchangedFromPrior,true);assert.equal(r.freshSdkCliTests,0);assert.deepEqual(r.expectedFreshNativeTests,{linux:32,windows:30,"macos-intel":32});assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign repository/ref/profile/SHA/direct parent or native-tree and dirty source denied",()=>{
  for(const k of Object.keys(env))assert.throws(()=>validateScope(obs(),{...env,[k]:"foreign"}));
  for(const k of ["parent","parentTree","nativeTree","dirty","head","tree"])assert.throws(()=>validateScope({...obs(),[k]:"foreign"},env));
});
test("exact seven lifecycle source and immutable workflow pins; unexpected source, guard modes, prior SDK or unaffected native paths denied",()=>{
  const good=obs(),workflow=".github/workflows/e2e-regression.yml";assert.equal(Object.keys(PINNED_ENTRIES).length,8);
  for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
  assert.throws(()=>validateScope({...good,paths:[...good.paths,"src-tauri/Cargo.toml"]},env));assert.throws(()=>validateScope({...good,paths:good.paths.filter(p=>p!==workflow)},env));assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
  for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("exact 40 renderer mock-transport and IPC census, not a native/real provider test",()=>{
  const r=validateFrontend(component(),ipc.replaceAll("\n","\r\n"));assert.equal(r.componentTests,40);assert.equal(r.componentSuites,3);assert.equal(r.exactLifecycleTests,3);assert.equal(r.actualNativeModalCases,0);assert.equal(r.productionAuthority,false);
});
test("missing, duplicate, wrong, skipped component case or incorrect IPC census denied",()=>{
  for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"],s=>s.testResults[0].assertionResults.push(s.testResults[0].assertionResults[0])]){
    const s=component();mutate(s);assert.throws(()=>validateFrontend(s,ipc));
  }
  for(const wrong of [ipc.replace("738","737"),ipc+"\nextra",""])assert.throws(()=>validateFrontend(component(),wrong));
});
test("native exact Linux/Mac32 and Win30 names, CRLF, wrong platform, fake, duplicate, skipped, truncated or wrong count denied",()=>{
  for(const p of ["linux","windows","macos-intel"]){const r=validateNative(p,native(p).replaceAll("\n","\r\n"));assert.equal(r.passed,p==="windows"?30:32);assert.equal(r.productionAuthority,false);}
  const good=native("linux");assert.throws(()=>validateNative("windows",good));assert.throws(()=>validateNative("macos",good));
  for(const n of [good.replace("running 32 tests","running 31 tests"),good.replace(" ... ok"," ... ignored"),good+"\ntest "+nativeRoster("linux")[0]+" ... ok",good.replace(nativeRoster("linux")[0],"foreign"),good.replace("32 passed; 0 failed","31 passed; 1 failed"),good.split("\n").slice(0,-1).join("\n")])assert.throws(()=>validateNative("linux",n));
  for(const p of ["linux","windows","macos-intel"]){const r=nativeRoster(p);assert.equal(r.filter(n=>n.includes("declarative_lifecycle_")).length,3);assert.equal(r.filter(n=>n.includes("actual_host_preview_")).length,2);}
});
