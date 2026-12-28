import test from "node:test";
import assert from "node:assert/strict";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,COMPONENT_ROSTER,PRIOR_NATIVE,PRIOR_SDK,PRIOR_RESEARCH_JIRA,PRIOR_DESKTOP_MYWORK,SCHEMA_ROSTER,validateScope,validateFrontend} from "./plugin-appearance-forge-companion-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const observation=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const component=()=>({success:true,numTotalTests:190,numPassedTests:190,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
const schema=()=>[...SCHEMA_ROSTER.map(n=>"✔ "+n+" (1.5ms)"),"ℹ tests 23","ℹ pass 23","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"].join("\n");
const ipc=()=> "738 command(s) registered in src-tauri/src/lib.rs\n738 command(s) invoked from src/\nIPC surface is in sync — no drift.\n";
test("exact appearance Forge companion scope prior SDK/native and component proof historical, no fresh credit",()=>{
 const r=validateScope(observation(),env);assert.equal(r.scope,MODE);assert.deepEqual(r.priorNativeEvidenceSourceSubset,PRIOR_NATIVE);assert.deepEqual(r.priorSdkCliEvidenceSourceSubset,PRIOR_SDK);assert.deepEqual(r.priorResearchJiraEvidence,PRIOR_RESEARCH_JIRA);assert.deepEqual(r.priorDesktopMyWorkEvidence,PRIOR_DESKTOP_MYWORK);assert.equal(r.priorProofReusedAsCurrent,false);assert.equal(r.freshSdkCliTests,0);assert.equal(r.freshNativeTests,0);assert.equal(r.nativeBuilds,0);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign invocation repo branch profile source ancestry or dirty source denied",()=>{
 for(const k of Object.keys(env))assert.throws(()=>validateScope(observation(),{...env,[k]:"foreign"}));
 for(const k of ["parent","parentTree","dirty","head","tree"])assert.throws(()=>validateScope({...observation(),[k]:"foreign"},env));
});
test("only eighteen exact product source paths plus workflow and guards, no prior SDK/native change",()=>{
 const good=observation();assert.equal(Object.keys(PINNED_ENTRIES).length,19);
 for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
 for(const p of ["src-tauri/src/agent.rs","packages/plugin-sdk/package.json","src/test/code-todos-adapter.test.tsx"])assert.throws(()=>validateScope({...good,paths:[...good.paths,p]},env));
 assert.throws(()=>validateScope({...good,paths:good.paths.slice(1)},env));
 assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("twelve exact component/transport suites appearance60 Forge124 companion6 and schema23 IPC738, no actual browser/native claim",()=>{
 const r=validateFrontend(component(),schema(),ipc());assert.equal(r.componentTests,190);assert.equal(r.componentSuites,12);assert.equal(r.appearanceTests,60);assert.equal(r.forgeTests,124);assert.equal(r.companionLiteralTests,6);assert.equal(r.settingsSchemaTests,23);assert.equal(r.ipcStaticRegistered,738);assert.equal(r.ipcStaticInvoked,738);assert.equal(r.freshSdkCliTests,0);assert.equal(r.freshNativeTests,0);assert.equal(r.actualBrowserE2E,0);assert.equal(r.providerExecution,false);assert.equal(r.nativeLauncherExecution,false);
});
test("missing fake duplicate skipped foreign suite, schema or IPC drift is rejected",()=>{
 for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"],s=>s.testResults.push(s.testResults[0])]){const s=component();mutate(s);assert.throws(()=>validateFrontend(s,schema(),ipc()));}
 for(const x of [schema().replace("ℹ pass 23","ℹ pass 22"),schema().replace("✔ "+SCHEMA_ROSTER[0],"✖ "+SCHEMA_ROSTER[0]),schema()+"\n✔ "+SCHEMA_ROSTER[0]+" (1.5ms)"])assert.throws(()=>validateFrontend(component(),x,ipc()));
 for(const x of [ipc().replace("738 command(s) invoked","737 command(s) invoked"),ipc().replace("738 command(s) registered","739 command(s) registered"),"IPC surface is in sync — no drift.",ipc()+"unexpected"])assert.throws(()=>validateFrontend(component(),schema(),x));
});
