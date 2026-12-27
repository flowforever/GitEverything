// Synthetic validator fixtures only; these are never native results.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CANDIDATE_MARKERS,verifyCandidate,expectedHookEvidencePath } from "./e2e-native-agent-progress-candidate.mjs";
import { readFileSync,realpathSync } from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { isTestOnlyDelta } from "./e2e-source-identity.mjs";

function testFixture(){
  const fixtureRoot="/home/runner/work/_temp/ge-native-e2e.abcdef";
  const repo=fixtureRoot+"/agent-bridge/repo",worktree=fixtureRoot+"/agent-bridge/worktree",outside=fixtureRoot+"/home/FixtureCheckout";
  const identity={sourceSha:"a".repeat(40),sourceTree:"b".repeat(40),baselineSha:"c".repeat(40),baselineTree:"d".repeat(40),checkedBase:"c".repeat(40),sourceRelation:"exact-product-test-only-delta",productEquivalent:true,releaseVerified:false,nonTestChanges:[]};
  const runId="123";
  const network={schemaVersion:1,fixtureRoot,scenario:"agent-hook-candidate",sourceSha:identity.sourceSha,githubRunId:runId,
    parentNetns:"net:[100]",privateNetns:"net:[200]",parentMountns:"mnt:[101]",privateMountns:"mnt:[201]",uid:1001,gid:1001,
    sysfsRemountedPrivate:true,capabilitiesDropped:true,noNewPrivileges:true,supplementaryGroups:[],
    credentialEnvironmentAllowlistOnly:true,freshGhConfig:true,freshGlabConfig:true,loopbackOnly:true,noNonLoopbackRoutes:true,defaultRoute:false,
    networkBefore:{interfaces:["lo"],sysfsInterfaces:["lo"],loopbackAddresses:["127.0.0.1","::1"],allRoutes:["127.0.0.1/32","::1/128"],nonLoopbackRoutes:0,defaultRoute:false},result:"running"};
  const report={schemaVersion:1,scope:"actual isolated Linux native supplemental partial subchecks; synthetic fixtures, no native pass until execution and independent audit",
    platform:"linux",layer:"native",scenario:"agent-hook-candidate",outcome:"subchecks-passed",sourceSha:identity.sourceSha,sourceTree:identity.sourceTree,githubRunId:runId,sourceIdentity:identity,
    networkIsolation:network,checks:CANDIDATE_MARKERS.map(([id,name],i)=>({id,name,result:"passed",details:i>=4?{entry:"direct-native-ipc-and-shipped-hook-process",syntheticProvider:true,noUserFiles:true,notUiOrRealProvider:true}:{}}))};
  const net={...network,result:"passed",childExitCode:0,networkAfter:network.networkBefore};
  const userHook=[{hooks:[{type:"command",command:"fixture-user-hook-never-run"}]}];
  const providers=["codex","claude"].map(provider=>{
    const info={provider,configPath:fixtureRoot+"/home/"+(provider==="codex"?".codex/hooks.json":".claude/settings.json"),supported:true,lastEventAt:null};
    return {provider,preview:{...info,installed:false},installed:{...info,installed:true},reinstall:{...info,installed:true},remainingUserHook:userHook,removed:{response:{...info,installed:false},preserved:{fixtureSetting:"preserve me",hooks:{Stop:userHook}}}};
  });
  const events=status=>["codex","claude"].map(provider=>({
    provider,sessionId:provider==="codex"?"00000000-0000-4000-8000-000000000077":"fixture-claude-session",
    toolUseId:"fixture-"+provider,worktreePath:provider==="codex"?worktree:repo,paths:["fixture-"+provider+".txt"],status,timestamp:1000,
  }));
  const terminal=events("reported");
  const rawInbox=terminal.map((event,i)=>({filename:(i?"a":"b").repeat(40)+".json",sha256:"a".repeat(64),mode:0o600,event}));
  const hookReceipts=[
    ["claude",outside,"PreToolUse","fixture-outside"],
    ["codex",worktree,"PreToolUse","fixture-codex"],
    ["claude",repo,"PreToolUse","fixture-claude"],
    ...["codex","claude"].flatMap(provider=>["PostToolUse","PostToolUse","PreToolUse"].map(event=>[provider,provider==="codex"?worktree:repo,event,"fixture-"+provider])),
    ["claude",repo,"PreToolUse","fixture-after-disable"],
  ].map(([provider,cwd,event,call])=>({provider,cwd,event,call,exitCode:0,stdoutBytes:0,stderrBytes:0}));
  const empty={scopeEnabled:false,events:[]};
  const obs={schemaVersion:1,scope:"native-hook-candidate-only-not-admission",fixtureRoot,repo,worktree,outside,restoredCheckout:true,
    gitChanges:{linked:"?? fixture-codex.txt",main:"?? fixture-claude.txt"},outsideRead:empty,disabledRead:empty,activeAfter:[],disabledActive:[],disabledRecent:[],
    providers,activeBefore:events("pending"),terminal,recentBefore:[{repoPath:repo,editing:true,timestamp:1}],recentAfter:[{repoPath:repo,editing:false,timestamp:2}],
    rawInboxBefore:rawInbox,rawInboxAfter:rawInbox,wrongCheckout:{repoPath:repo,sessionId:terminal[0].sessionId,error:"This Codex session is not recorded for the selected worktree."},
    invalidSession:{repoPath:worktree,sessionId:"invalid?prompt=fixture",error:"Invalid Codex session ID."},hookReceipts};
  return structuredClone([report,net,obs,{...identity,runId}]);
}

test("native hook raw candidate validator exposes partial status only and rejects altered marker/source/isolation/event evidence",()=>{
  const args=testFixture();
  const r=verifyCandidate(...args);
  assert.equal(r.result,"candidate-subchecks-passed");
  assert.equal(r.nativeCellAdmitted,false);
  assert.equal(r.candidateMarkers,5);
  for(const mutate of [
    ([r])=>r.checks.pop(),
    ([r])=>r.checks.push(r.checks.at(-1)),
    ([r])=>r.sourceSha="e".repeat(40),
    ([r])=>r.checks[4].details.syntheticProvider=false,
    ([r])=>r.networkIsolation.privateNetns=r.networkIsolation.parentNetns,
    ([r,n])=>n.childExitCode=1,
    ([r,n])=>n.networkAfter={...n.networkAfter,nonLoopbackRoutes:1},
    ([r,n,o])=>o.terminal[0].worktreePath=o.repo,
    ([r,n,o])=>o.terminal[0].status="pending",
    ([r,n,o])=>o.rawInboxAfter.pop(),
    ([r,n,o])=>o.hookReceipts[1].stdoutBytes=1,
    ([r,n,o])=>o.hookReceipts.pop(),
    ([r,n,o])=>o.providers[1].removed.response.installed=true,
    ([r,n,o])=>o.disabledRead.scopeEnabled=true,
    ([r,n,o])=>o.restoredCheckout=false,
  ]){
    const data=testFixture();mutate(data);assert.throws(()=>verifyCandidate(...data));
  }
});
test("candidate producer is separate, exact test-only, and not listed in canonical or shadow workflow",()=>{
  const workflow=readFileSync(new URL("../.github/workflows/e2e-native-hook-candidate.yml",import.meta.url),"utf8");
  let canonical=readFileSync(new URL("../.github/workflows/e2e-regression.yml",import.meta.url),"utf8");
  if(process.env.GE_NATIVE_FROZEN_POLICY==="1"){
    assert.match(canonical,/name: NON-ADMISSION frozen native WebDriver functional E2E pilot/);
    const raw=execFileSync("git",["show","b2a6be1cf1b495a7c156af8b8f8893f53fba989b:.github/workflows/e2e-regression.yml"],{cwd:new URL("..",import.meta.url)});
    assert.equal(createHash("sha256").update(raw).digest("hex"),"eebde9ef60cefa689d2d2aa65dbcf1576f20a50dfac8e950a933b09cf471dc9a");
    canonical=raw.toString("utf8");
  }
  assert.match(workflow,/GE_NATIVE_SCENARIO: agent-hook-candidate/);
  assert.match(workflow,/github\.event\.pull_request\.number == 351/);
  assert.match(workflow,/e2e-native-agent-hook-candidate-/);
  assert.match(workflow,/node scripts\/e2e-native-agent-progress-candidate\.mjs/);
  assert.doesNotMatch(workflow,/schedule:|continue-on-error:/);
  assert.doesNotMatch(canonical,/agent-hook-candidate/);
  assert.ok(isTestOnlyDelta([".github/workflows/e2e-native-hook-candidate.yml","scripts/e2e-native-agent-progress-candidate.mjs","scripts/e2e-native-agent-progress-candidate.test.mjs","scripts/e2e-native-supplemental.mjs"]));
});

test("expected native session refusal stays outside the WebDriver transport error envelope",async()=>{
  const producer=readFileSync(new URL("./e2e-native-agent-progress.mjs",import.meta.url),"utf8");
  const driver=readFileSync(new URL("./e2e-native-linux.mjs",import.meta.url),"utf8");
  const exactBody=producer.match(/const rejectOpen=(async\(repoPath,sessionId\)=>\{[\s\S]*?\n    \});/);
  const exactTransport=driver.match(/const call = (async \(method, endpoint, body\) => \{[\s\S]*?\n\});/);
  assert.ok(exactBody && exactTransport,"expected exact production test helpers");
  const loadReject=new Function("dom","assert",`return (${exactBody[1]})`);
  const loadTransport=new Function("fetch","assert",`return (${exactTransport[1]})`);
  const refusal="invalid argument: This Codex session is not recorded for the selected worktree.";
  const makeCall=(value,status=200)=>loadTransport(async()=>({ok:status===200,status,json:async()=>({value})}),assert);
  // Invoke the exact embedded script with the expected arguments and a
  // separately bound window, simulating only the transport round-trip.
  const exactDom=(invoke,status=200)=>async(script,args)=>{
    const scriptFn=new Function("window",`return function(){${script}};`)({__TAURI_INTERNALS__:{invoke}});
    const value=await scriptFn(...args);
    return makeCall(value,status)("POST","/session/fixture/execute/sync",{});
  };
  const reject=loadReject(exactDom(async()=>{throw refusal;}),assert);
  assert.deepEqual(await reject("/fixture","session"),{repoPath:"/fixture",sessionId:"session",error:refusal});
  const nested=loadReject(exactDom(async()=>{throw {message:"Invalid Codex session ID."};}),assert);
  assert.match((await nested("/fixture","invalid")).error,/Invalid Codex session ID/);
  await assert.rejects(()=>loadReject(exactDom(async()=>null),assert)("/fixture","session"));
  await assert.rejects(()=>loadReject(exactDom(async()=>{throw refusal;},500),assert)("/fixture","session"),/WebDriver POST/);
  await assert.rejects(()=>makeCall({error:"webdriver failure"})("POST","/session/fixture/execute/sync",{}),/webdriver failure/);
});

test("exact workflow refs and events map to independent directories",()=>{const t=realpathSync("/tmp");assert.equal(expectedHookEvidencePath(t,"refs/heads/test/e2e-native-functional-frozen","workflow_dispatch"),path.join(t,"ge-native-frozen-agent-hook-candidate-evidence"));assert.equal(expectedHookEvidencePath(t,"refs/heads/test/e2e-parallel-full-product-coverage","workflow_dispatch"),path.join(t,"ge-native-agent-hook-candidate-evidence"));assert.equal(expectedHookEvidencePath(t,"refs/pull/351/merge","pull_request"),path.join(t,"ge-native-agent-hook-candidate-evidence"));for(const [r,e] of [["refs/heads/master","workflow_dispatch"],["refs/heads/test/e2e-native-functional-frozen","pull_request"],["refs/pull/352/merge","pull_request"],["refs/pull/351/merge","workflow_dispatch"]])assert.throws(()=>expectedHookEvidencePath(t,r,e));});
