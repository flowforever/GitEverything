import assert from "node:assert/strict";
import { test } from "node:test";
import { existsSync, readlinkSync } from "node:fs";
import { createHash } from "node:crypto";
import { openReferenceAdapter } from "./agent-harness-stdio-reference.mjs";
import { HARNESS_CAPABILITIES } from "../src/lib/extensions/agent-harness-contract.ts";
import { documentedHarnessMapping } from "../src/lib/extensions/agent-harness-provider-mapping.ts";
const supportedHost=process.platform==="linux"&&process.arch==="x64";
const native={skip:!supportedHost?"Linux x64 reference isolation only; never claim macOS/Windows execution":process.env.GE_RUN_FIXED_HARNESS_REFERENCE!=="1"?"explicit Linux isolated reference test opt-in required":false};
const sha=s=>createHash("sha256").update(s).digest("hex");

test("reference refuses lack of consent, arbitrary interpreter, real path, unknown profile or message before launch",async()=>{
  for(const value of [{approved:false,profile:"A"},{approved:true,profile:"/home/user"},{approved:true,profile:"A",command:"sh"},{approved:true,profile:"A",message:"rm -rf /"},{approved:true,profile:"A",executable:"/usr/bin/bash"}]){
    await assert.rejects(openReferenceAdapter(value));
  }
});

test("actual fixed isolated Python reference delivers exact message, ack then terminal, and exits",native,async()=>{
  const adapter=await openReferenceAdapter({approved:true,profile:"A"});
  try{
    assert.ok(adapter.processPid>1&&existsSync("/proc/"+adapter.processPid));
    assert.notEqual(adapter.proof.netns,readlinkSync("/proc/self/ns/net"));
    assert.notEqual(adapter.proof.pidns,readlinkSync("/proc/self/ns/pid"));
    assert.notEqual(adapter.proof.mountns,readlinkSync("/proc/self/ns/mnt"));
    assert.notEqual(adapter.proof.userns,readlinkSync("/proc/self/ns/user"));
    assert.deepEqual(adapter.proof.environmentKeys,["HOME","LANG","PWD"]);
    assert.equal(adapter.proof.capabilities.CapEff,"0000000000000000");
    assert.equal(adapter.proof.noNewPrivileges,true);
    assert.equal(adapter.proof.fixtureReadOnly,true);assert.equal(adapter.proof.runtimeReadOnly,true);
    assert.deepEqual(adapter.proof.interfaces,["lo"]);
    assert.equal(adapter.proof.ipv4RouteCount,0);
    assert.deepEqual(adapter.proof.rootEntries,["dev","fixture","lib","lib64","proc","tmp","usr"]);
    assert.equal(adapter.snapshot().session.state,"working");
    assert.equal(adapter.snapshot().session.source,"host-launched");
    assert.deepEqual(adapter.snapshot().recentEdits.map(x=>[x.signal,x.paths]),[["intent",["src/fixture.ts"]]]);
    assert.equal(adapter.snapshot().usage[0].output,null);
    assert.equal(adapter.snapshot().usage[0].costUsd,null);
    await assert.rejects(adapter.sendFixtureMessage(false),/approved/);
    const message=await adapter.sendFixtureMessage(true);
    assert.equal(message.receipt.state,"handled");
    assert.equal(message.receipt.sessionId,adapter.ref.sessionId);
    assert.equal(message.receipt.connectionId,adapter.ref.connectionId);
    assert.equal(message.receipt.runId,adapter.runId);
    assert.equal(message.draftSha256,sha("FIXTURE_MESSAGE_A"));
    assert.equal(message.responseSha256,sha("Synthetic fixture reply A"));
    await assert.rejects(adapter.sendFixtureMessage(true),/duplicate/);
    await assert.rejects(adapter.close(),/actual fixture terminal/);
    await assert.rejects(adapter.requestCancellation(false),/approval/);
    const ack=await adapter.requestCancellation(true);
    assert.equal(ack.state,"received");assert.equal(adapter.snapshot().session.state,"working");
    await assert.rejects(adapter.requestCancellation(true),/duplicate/);
    const terminal=await adapter.releaseFixtureCancellation();
    assert.equal(terminal.receipt.requestId,ack.requestId);
    assert.equal(terminal.session.state,"cancelled");
    const result=await adapter.close();
    assert.deepEqual(result.exit,{code:0,signal:null});
    assert.equal(result.finalState,"cancelled");
    assert.equal(result.frameCount,10);
    assert.equal(existsSync("/proc/"+adapter.processPid),false,"exact outer process reaped");
  }finally{await adapter.abort();}
});

test("two real scoped subprocesses share no identities, cancel A leaves B running",native,async()=>{
  const a=await openReferenceAdapter({approved:true,profile:"A"});
  const b=await openReferenceAdapter({approved:true,profile:"B"});
  try{
    assert.notEqual(a.processPid,b.processPid);
    assert.notEqual(a.proof.netns,b.proof.netns);
    for(const key of ["accountId","repoId","worktreeId","connectionId","generation","sessionId"])assert.notEqual(a.ref[key],b.ref[key]);
    const [ra,rb]=await Promise.all([a.sendFixtureMessage(true),b.sendFixtureMessage(true)]);
    assert.equal(ra.responseSha256,sha("Synthetic fixture reply A"));
    assert.equal(rb.responseSha256,sha("Synthetic fixture reply B"));
    assert.notEqual(ra.receipt.requestId,rb.receipt.requestId);
    await a.requestCancellation(true);await a.releaseFixtureCancellation();await a.close();
    assert.equal(b.snapshot().session.state,"working");
    await b.requestCancellation(true);await b.releaseFixtureCancellation();await b.close();
  }finally{await Promise.all([a.abort(),b.abort()]);}
});

test("actual early process exit and transport abort do not create a terminal cancellation",native,async()=>{
  await assert.rejects(openReferenceAdapter({approved:true,profile:"A",faultExitAfterStart:true}),/exited without exact terminal/);
  const a=await openReferenceAdapter({approved:true,profile:"A"});
  const pid=a.processPid;
  const result=await a.abort();
  assert.equal(result.session.state,"disconnected");
  assert.ok(result.exit.signal==="SIGKILL"||result.exit.code!==0);
  assert.equal(existsSync("/proc/"+pid),false);
});

test("official published provider mappings remain explicitly unverified, with every capability accounted for",()=>{
  for(const provider of ["opencode","pi"]){
    const plan=documentedHarnessMapping(provider);
    assert.deepEqual(plan.supported,[]);
    const all=[...plan.candidates,...plan.unavailable].map(x=>x.capability).sort();
    assert.deepEqual(all,[...HARNESS_CAPABILITIES].sort());
    assert.ok(plan.documentation.every(x=>x.startsWith("https://opencode.ai/")||x.startsWith("https://github.com/earendil-works/pi/")));
    assert.ok(plan.unavailable.some(x=>x.capability==="subAgentUsage"));
  }
  assert.throws(()=>documentedHarnessMapping("unknown"));
});
