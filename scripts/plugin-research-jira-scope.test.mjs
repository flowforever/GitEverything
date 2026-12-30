import test from "node:test";
import assert from "node:assert/strict";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,COMPONENT_ROSTER,PRIOR_NATIVE,PRIOR_SDK,validateScope,validateFrontend} from "./plugin-research-jira-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const observation=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const component=()=>({success:true,numTotalTests:31,numPassedTests:31,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
test("exact Research Jira scope historical SDK/native source proofs separately attributed, no fresh credit",()=>{
 const r=validateScope(observation(),env);assert.equal(r.scope,MODE);assert.deepEqual(r.priorNativeEvidenceSourceSubset,PRIOR_NATIVE);assert.deepEqual(r.priorSdkCliEvidenceSourceSubset,PRIOR_SDK);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.freshSdkCliTests,0);assert.equal(r.freshNativeTests,0);assert.equal(r.nativeBuilds,0);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign invocation repo branch profile source ancestry or dirty source denied",()=>{
 for(const k of Object.keys(env))assert.throws(()=>validateScope(observation(),{...env,[k]:"foreign"}));
 for(const k of ["parent","parentTree","dirty","head","tree"])assert.throws(()=>validateScope({...observation(),[k]:"foreign"},env));
});
test("only nine exact product source paths plus workflow and guards, no prior SDK/native change",()=>{
 const good=observation();assert.equal(Object.keys(PINNED_ENTRIES).length,10);
 for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
 for(const p of ["src-tauri/src/agent.rs","packages/plugin-sdk/package.json","src/test/code-todos-adapter.test.tsx"])assert.throws(()=>validateScope({...good,paths:[...good.paths,p]},env));
 assert.throws(()=>validateScope({...good,paths:good.paths.slice(1)},env));
 assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("four exact component/transport suites with 16 Research and 15 Jira cases, no actual browser/native claim",()=>{
 const r=validateFrontend(component());assert.equal(r.componentTests,31);assert.equal(r.componentSuites,4);assert.equal(r.researchTests,16);assert.equal(r.jiraTests,15);assert.equal(r.freshSdkCliTests,0);assert.equal(r.freshNativeTests,0);assert.equal(r.actualBrowserE2E,0);assert.equal(r.providerExecution,false);
});
test("missing fake duplicate skipped foreign suite or test error is rejected",()=>{
 for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"],s=>s.testResults.push(s.testResults[0])]){const s=component();mutate(s);assert.throws(()=>validateFrontend(s));}
});
