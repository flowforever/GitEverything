import test from "node:test";
import assert from "node:assert/strict";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,COMPONENT_ROSTER,PRIOR_NATIVE,PRIOR_SDK,PRIOR_RESEARCH_JIRA,validateScope,validateFrontend} from "./plugin-desktop-mywork-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const observation=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const component=()=>({success:true,numTotalTests:117,numPassedTests:117,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
test("exact desktop launcher and My Work scope historical SDK/native/Research/Jira separately attributed, no fresh credit",()=>{
 const r=validateScope(observation(),env);assert.equal(r.scope,MODE);assert.deepEqual(r.priorNativeEvidenceSourceSubset,PRIOR_NATIVE);assert.deepEqual(r.priorSdkCliEvidenceSourceSubset,PRIOR_SDK);assert.deepEqual(r.priorResearchJiraEvidence,PRIOR_RESEARCH_JIRA);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.freshSdkCliTests,0);assert.equal(r.freshNativeTests,0);assert.equal(r.nativeBuilds,0);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign invocation repo branch profile source ancestry or dirty source denied",()=>{
 for(const k of Object.keys(env))assert.throws(()=>validateScope(observation(),{...env,[k]:"foreign"}));
 for(const k of ["parent","parentTree","dirty","head","tree"])assert.throws(()=>validateScope({...observation(),[k]:"foreign"},env));
});
test("only eight exact product source paths plus workflow and guards, no prior SDK/native change",()=>{
 const good=observation();assert.equal(Object.keys(PINNED_ENTRIES).length,9);
 for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
 for(const p of ["src-tauri/src/agent.rs","packages/plugin-sdk/package.json","src/test/code-todos-adapter.test.tsx"])assert.throws(()=>validateScope({...good,paths:[...good.paths,p]},env));
 assert.throws(()=>validateScope({...good,paths:good.paths.slice(1)},env));
 assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("nine exact component/transport suites with 71 desktop launcher and 46 My Work cases, no actual browser/native claim",()=>{
 const r=validateFrontend(component());assert.equal(r.componentTests,117);assert.equal(r.componentSuites,9);assert.equal(r.desktopLauncherTests,71);assert.equal(r.myWorkTests,46);assert.equal(r.freshSdkCliTests,0);assert.equal(r.freshNativeTests,0);assert.equal(r.actualBrowserE2E,0);assert.equal(r.providerExecution,false);assert.equal(r.nativeLauncherExecution,false);
});
test("missing fake duplicate skipped foreign suite or test error is rejected",()=>{
 for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"],s=>s.testResults.push(s.testResults[0])]){const s=component();mutate(s);assert.throws(()=>validateFrontend(s));}
});
