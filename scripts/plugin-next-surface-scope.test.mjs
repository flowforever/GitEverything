import test from "node:test";
import assert from "node:assert/strict";
import {PARENT,PARENT_TREE,MODE,GUARDS,PINNED_ENTRIES,UNCHANGED,SDK_ROSTER,COMPONENT_ROSTER,PRIOR_NATIVE,validateScope,validateFrontend,validatePiDemo} from "./plugin-next-surface-scope.mjs";
const sha="a".repeat(40);
const env={GITHUB_REPOSITORY:"flowforever/GitEverything",GITHUB_REPOSITORY_ID:"1460836179",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/test/plugin-platform-v1.1-compile",PROFILE:"refactor-baseline",GITHUB_SHA:sha};
const observation=()=>({head:sha,tree:"b".repeat(40),parent:PARENT,parentTree:PARENT_TREE,dirty:"",paths:[...Object.keys(PINNED_ENTRIES),...GUARDS],entries:{...PINNED_ENTRIES,...Object.fromEntries(GUARDS.map(p=>[p,"100644 blob "+sha+"\t"+p]))},unchanged:{...UNCHANGED}});
const sdk=()=>[...SDK_ROSTER.map(n=>"✔ "+n+" (1.5ms)"),"ℹ tests 52","ℹ pass 52","ℹ fail 0","ℹ cancelled 0","ℹ skipped 0","ℹ todo 0"].join("\n");
const component=()=>({success:true,numTotalTests:114,numPassedTests:114,numFailedTests:0,numPendingTests:0,numTodoTests:0,testResults:Object.entries(COMPONENT_ROSTER).map(([name,tests])=>({name:"/fixture/src/test/"+name,status:"passed",assertionResults:tests.map(fullName=>({fullName,status:"passed",failureMessages:[]}))}))});
const ref={adapterId:"fixture.pi",connectionId:"synthetic-connection",accountId:"synthetic-account",repoId:"synthetic-repo",worktreeId:"synthetic-worktree",generation:"synthetic-generation",sessionId:"synthetic-pi-session"};
const caps=["subscribeEvents","sendMessage","cancelRun"];
const allCaps=["discoverExternalSessions","startSession","openExistingSession","readExistingSession","reconnectSession","subscribeEvents","editActivity","sendMessage","steerActiveRun","queueFollowUp","cancelRun","review","skills","usage","subAgentUsage"];
function demos(){
 const {sessionId,...scope}=ref;
 const ev=(seq,kind,payload)=>({type:"event",...ref,runId:"synthetic-run",eventId:"reference-"+seq,seq,observedAt:"2026-01-01T00:00:00.00"+seq+"Z",kind,payload});
 const receipt=(requestId,operation,state)=>({type:"receipt",...ref,runId:"synthetic-run",requestId,operation,state});
 return ["cancelled","completed","failed"].map((terminal,i)=>({scope:"synthetic-pi-rpc-fixture-v1",piProtocolVersion:"1.12.0",piProtocolCommit:"145f6b3a1f9239e82e587ad60a17290227ae1b55",syntheticSubprocess:true,providerInteropVerified:false,nativeAuthority:false,releaseEligible:false,childExit:0,terminal,
 commands:i===0?["get_state","prompt","clear_queue","abort","get_state"]:["get_state","prompt","get_state"],
 frames:[{type:"hello",protocolVersion:1,transportId:"synthetic-transport",scope,capabilities:caps},ev(1,"run.started",{}),receipt("pi-fixture-2","sendMessage","started"),ev(2,"message.delta",{text:"Synthetic 你好 \u2028second line"}),...(i===0?[receipt("cancel-pi-fixture-2","cancelRun","handled")]:[]),ev(3,"run.ended",{state:terminal})],
 capabilities:Object.fromEntries(allCaps.map(c=>[c,caps.includes(c)?"synthetic-reference-only":"unsupported"]))}));
}
test("exact next scope and independently authenticated prior native source subset, no fresh native credit",()=>{
 const r=validateScope(observation(),env);assert.equal(r.scope,MODE);assert.equal(r.nativeSourceBytesUnchangedFromPrior,true);assert.deepEqual(r.priorNativeEvidenceSourceSubset,PRIOR_NATIVE);assert.equal(r.priorProofReusedAsCurrent,false);
 assert.equal(r.freshNativeTests,0);assert.equal(r.nativeBuilds,0);assert.equal(r.actualBrowserE2E,0);assert.equal(r.productionAuthority,false);assert.equal(r.packageBuild,false);
});
test("foreign repository invocation branch profile source ancestry or dirty tree denied",()=>{
 for(const k of Object.keys(env))assert.throws(()=>validateScope(observation(),{...env,[k]:"foreign"}));
 for(const k of ["parent","parentTree","dirty","head","tree"])assert.throws(()=>validateScope({...observation(),[k]:"foreign"},env));
});
test("all 19 exact source path blobs and workflow pinned, native source mutation and unexpected path denied",()=>{
 const good=observation();assert.equal(Object.keys(PINNED_ENTRIES).length,20);
 for(const p of Object.keys(PINNED_ENTRIES))assert.throws(()=>validateScope({...good,entries:{...good.entries,[p]:"100644 blob "+sha+"\t"+p}},env));
 assert.throws(()=>validateScope({...good,paths:[...good.paths,"src-tauri/src/agent.rs"]},env));
 assert.throws(()=>validateScope({...good,paths:good.paths.slice(1)},env));
 assert.throws(()=>validateScope({...good,entries:{...good.entries,[GUARDS[0]]:"100755 blob "+sha+"\t"+GUARDS[0]}},env));
 for(const p of Object.keys(UNCHANGED))assert.throws(()=>validateScope({...good,unchanged:{...good.unchanged,[p]:sha}},env));
});
test("full SDK+CLI 52 exact names and 114 exact component cases, deliberately no browser/native execution",()=>{
 const r=validateFrontend(sdk(),component());assert.equal(r.sdkCliTests,52);assert.equal(r.componentTests,114);assert.equal(r.componentSuites,7);assert.equal(r.freshNativeTests,0);assert.equal(r.actualBrowserE2E,0);
});
test("missing, fake, duplicate, skipped, wrong SDK and component receipts denied",()=>{
 for(const s of [sdk().replace("✔ "+SDK_ROSTER[0],"✖ "+SDK_ROSTER[0]),sdk()+"\n✔ "+SDK_ROSTER[0]+" (1.5ms)",sdk().replace("ℹ pass 52","ℹ pass 51"),sdk().replace("ℹ skipped 0","ℹ skipped 1")])assert.throws(()=>validateFrontend(s,component()));
 for(const mutate of [s=>s.testResults.pop(),s=>s.testResults[0].name="/fixture/foreign.tsx",s=>s.testResults[0].assertionResults[0].fullName="foreign",s=>s.testResults[0].assertionResults[0].status="skipped",s=>s.numPendingTests=1,s=>s.testResults[1].assertionResults[0].failureMessages=["error"]]){const s=component();mutate(s);assert.throws(()=>validateFrontend(sdk(),s));}
});
test("three synthetic Pi lifecycle receipts exact; fake real-provider flag, wrong identity, command/terminal/ack or usage denied",()=>{
 assert.equal(validatePiDemo(demos()).actualSyntheticReferenceProcessDemos,3);
 for(const mutate of [a=>a.pop(),a=>a[0].providerInteropVerified=true,a=>a[0].nativeAuthority=true,a=>a[0].commands.pop(),a=>a[0].frames[4].state="started",a=>a[0].frames[5].payload.state="completed",a=>a[1].frames[3].sessionId="foreign",a=>a[2].capabilities.usage="synthetic-reference-only",a=>a[0].childExit=1]){const d=demos();mutate(d);assert.throws(()=>validatePiDemo(d));}
});
