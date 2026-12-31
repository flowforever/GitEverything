import test from "node:test";
import assert from "node:assert/strict";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,COMPONENT_ROSTER,HOTKEY_ROSTER,validateScope,validateFrontend} from "./plugin-dashboard-palette-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const obs=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const component=()=>({success:true,numTotalTests:67,numPassedTests:67,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
const hotkey=()=>[...HOTKEY_ROSTER.map(n=>"✔ "+n+" (1.5ms)"),"ℹ tests 6","ℹ pass 6","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"].join("\n");
const ipc="738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.";
test("exact palette frontend scope, actual prior native and SDK evidence historical only",()=>{
  const r=validateScope(obs(),env);assert.equal(r.scope,MODE);assert.equal(r.priorLifecycleEvidenceSourceSubset.runId,52243238833);assert.equal(r.priorContributionProvenanceEvidence.runId,52247450814);assert.deepEqual(r.priorLifecycleEvidenceSourceSubset.lanes.map(l=>l.passed),[32,30,32]);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.nativeSourceBytesUnchangedFromPrior,true);assert.equal(r.sdkCliSourceBytesUnchangedFromPrior,true);assert.equal(r.freshSdkCliTests,0);assert.equal(r.freshNativeTests,0);assert.equal(r.nativeBuilds,0);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign repository/ref/profile/SHA/direct parent or dirty source is denied",()=>{
  for(const k of Object.keys(env))assert.throws(()=>validateScope(obs(),{...env,[k]:"foreign"}));
  for(const k of ["parent","parentTree","dirty","head","tree"])assert.throws(()=>validateScope({...obs(),[k]:"foreign"},env));
});
test("exact five reviewed source blobs and workflow, all prior native/SDK paths must match",()=>{
  const good=obs(),workflow=".github/workflows/e2e-regression.yml";assert.equal(Object.keys(PINNED_ENTRIES).length,6);
  for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
  assert.throws(()=>validateScope({...good,paths:[...good.paths,"src-tauri/Cargo.toml"]},env));assert.throws(()=>validateScope({...good,paths:good.paths.filter(p=>p!==workflow)},env));assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
  for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("exact 67 dashboard/renderer mock-transport and review adapter cases, hotkey6 and static IPC census",()=>{
  const r=validateFrontend(component(),ipc.replaceAll("\n","\r\n"),hotkey().replaceAll("\n","\r\n"));assert.equal(r.componentTests,67);assert.equal(r.componentSuites,5);assert.equal(r.hotkeyGuardTests,6);assert.equal(r.repositoryGlobalSearchTests,15);assert.equal(r.contributionHostTests,15);assert.equal(r.reviewProfileAdapterTests,7);assert.equal(r.actualNativeModalCases,0);assert.equal(r.productionAuthority,false);assert.equal(r.providerExecution,false);assert.equal(r.freshNativeTests,0);
});
test("missing duplicate wrong skipped component cases, foreign suite, hotkey or IPC drift denied",()=>{
  for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"],s=>s.testResults[0].assertionResults.push(s.testResults[0].assertionResults[0])]){
    const s=component();mutate(s);assert.throws(()=>validateFrontend(s,ipc,hotkey()));
  }
  for(const wrong of [hotkey().replace("ℹ pass 6","ℹ pass 5"),hotkey().replace("ℹ skipped 0","ℹ skipped 1"),hotkey()+ "\n✔ "+HOTKEY_ROSTER[0]+" (1.5ms)",hotkey().replace(HOTKEY_ROSTER[0],"foreign"),""])assert.throws(()=>validateFrontend(component(),ipc,wrong));
  for(const wrong of [ipc.replace("738","737"),ipc+"\nextra",""])assert.throws(()=>validateFrontend(component(),wrong,hotkey()));
});
