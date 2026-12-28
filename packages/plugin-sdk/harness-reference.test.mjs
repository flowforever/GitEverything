import assert from "node:assert/strict";
import test from "node:test";
import { HARNESS_CAPABILITIES, createHarnessReference, declareHarnessCapabilities, referenceReviewContext } from "./harness-reference.mjs";

const binding = {
  ref: {adapterId:"fixture.sdk",connectionId:"A",accountId:"account-A",repoId:"repo-A",
    worktreeId:"tree-A",generation:"gen-A",sessionId:"session-A"},
  transportId:"transport-A",runId:"run-A"
};
const time = "2026-01-01T00:00:00.000Z";
const obs = (kind,payload={})=>({kind,payload,observedAt:time});
const make = caps => createHarnessReference(binding,caps??["startSession","subscribeEvents","sendMessage","cancelRun"]);
function active() {const adapter=make();adapter.hello();adapter.event(binding,obs("run.started"));return adapter;}
test("complete capability roster, closed unsupported declarations and no implicit capabilities",()=>{
  const caps=declareHarnessCapabilities(["startSession","subscribeEvents","sendMessage"]);
  assert.deepEqual(Object.keys(caps),HARNESS_CAPABILITIES);
  assert.equal(caps.review.status,"unsupported");
  assert.equal(caps.cancelRun.reason,"not-declared-by-adapter");
  assert.equal(caps.sendMessage.status,"declared");
  assert.throws(()=>declareHarnessCapabilities(["subscribeEvents","subscribeEvents"]),/duplicate/);
  assert.throws(()=>declareHarnessCapabilities(["review"]),/unsupported/);
  assert.throws(()=>declareHarnessCapabilities(["cancelRun"]),/events-required/);
  assert.throws(()=>declareHarnessCapabilities(["arbitrary"]),/unsupported/);
  assert.ok(Object.isFrozen(caps)&&Object.isFrozen(caps.sendMessage));
});
test("exact identity and handshake, each foreign session field, run and transport denied",()=>{
  const a=make();
  assert.throws(()=>a.event(binding,obs("run.started")),/stale-or-foreign/);
  const hello=a.hello();
  assert.equal(hello.scope.sessionId,undefined);
  assert.deepEqual(hello.capabilities,["startSession","subscribeEvents","sendMessage","cancelRun"]);
  assert.throws(()=>a.hello(),/handshake-not-available/);
  for(const field of Object.keys(binding.ref))
    assert.throws(()=>a.event({...binding,ref:{...binding.ref,[field]:"foreign"}},obs("run.started")),/stale-or-foreign/);
  for(const field of ["runId","transportId"])
    assert.throws(()=>a.event({...binding,[field]:"foreign"},obs("run.started")),/stale-or-foreign/);
  assert.equal(a.event(binding,obs("run.started")).seq,1);
  assert.throws(()=>a.event(binding,obs("run.started")),/already-started/);
});
test("event output copies and exact payloads; malformed, oversized, stale or unsupported events consume no sequence",()=>{
  const a=active();
  for(const bad of [obs("message.delta",{text:"x".repeat(32769)}),obs("message.delta",{text:"\ud800"}),
    obs("message.delta",{text:"ok",extra:"secret"}),obs("review.finding",{text:"x"}),
    {...obs("message.delta",{text:"x"}),observedAt:"2025-01-01T00:00:00.000Z"},
    obs("run.ended",{state:"idle"})])
    assert.throws(()=>a.event(binding,bad));
  const payload={text:"synthetic"};
  const delta=a.event(binding,obs("message.delta",payload));payload.text="modified";
  assert.equal(delta.payload.text,"synthetic");assert.equal(delta.seq,2);
  const error=a.event(binding,obs("error",{code:"synthetic"}));assert.equal(error.seq,3);assert.equal(a.state(),"working");
});
test("request/draft identity, cancellation acknowledgment remains working until exact terminal event",()=>{
  const a=active();
  assert.throws(()=>a.registerRequest(binding,{operation:"steerActiveRun",requestId:"r",draftSha256:"a".repeat(64)}),/unsupported/);
  assert.throws(()=>a.registerRequest(binding,{operation:"sendMessage",requestId:"r",draftSha256:null}),/draft/);
  a.registerRequest(binding,{operation:"cancelRun",requestId:"r",draftSha256:null});
  assert.throws(()=>a.registerRequest(binding,{operation:"cancelRun",requestId:"r",draftSha256:null}),/duplicate/);
  const report=state=>({operation:"cancelRun",requestId:"r",state});
  assert.throws(()=>a.receipt(binding,{...report("received"),requestId:"unknown"}),/unknown/);
  assert.throws(()=>a.receipt(binding,{...report("received"),operation:"sendMessage"}),/unknown/);
  assert.equal(a.receipt(binding,report("received")).state,"received");assert.equal(a.state(),"working");
  assert.equal(a.receipt(binding,report("handled")).state,"handled");assert.equal(a.state(),"working");
  assert.throws(()=>a.receipt(binding,report("started")),/nonmonotonic/);
  assert.equal(a.event(binding,obs("run.ended",{state:"cancelled"})).seq,2);
  assert.equal(a.state(),"cancelled");
  assert.throws(()=>a.event(binding,obs("message.delta",{text:"late"})),/run-not-active/);
  assert.throws(()=>a.registerRequest(binding,{operation:"cancelRun",requestId:"after",draftSha256:null}),/run-not-active/);
});
test("all terminal outcomes distinct, revocation is disconnected not completed/cancelled",()=>{
  for(const state of ["completed","cancelled","failed"]){
    const a=active();a.event(binding,obs("run.ended",{state}));assert.equal(a.state(),state);
  }
  const a=active();a.revoke();assert.equal(a.state(),"disconnected");
  assert.throws(()=>a.event(binding,obs("run.ended",{state:"completed"})),/stale/);
  const held=make([]);held.hello();assert.throws(()=>held.event(binding,obs("run.started")),/unsupported/);
});
test("immutable offline exact comparison, no review capability, no mutable branch or extra context",()=>{
  const c={...binding,comparison:{baseOid:"a".repeat(40),headOid:"b".repeat(40)}};
  const review=referenceReviewContext(c);
  assert.equal(review.availability,"unsupported-by-v1-reference");
  assert.ok(Object.isFrozen(review)&&Object.isFrozen(review.ref)&&Object.isFrozen(review.comparison));
  c.comparison.baseOid="main";assert.equal(review.comparison.baseOid,"a".repeat(40));
  assert.throws(()=>referenceReviewContext(c),/invalid-comparison/);
  for(const bad of ["0".repeat(40),"b".repeat(64),"HEAD"])
    assert.throws(()=>referenceReviewContext({...binding,comparison:{baseOid:"a".repeat(40),headOid:bad}}),/invalid-comparison/);
  assert.throws(()=>referenceReviewContext({...binding,comparison:{baseOid:"a".repeat(40),headOid:"b".repeat(40),path:"/private"}}),/unknown/);
});
test("existing Core tool lifecycle permits only exact scoped ID/category, no payload or replay authority",()=>{
 const a=active(),tool={toolId:"tool-A",category:"read"};
 assert.throws(()=>a.event(binding,obs("tool.progress",tool)),/tool-scope-or-order/);
 assert.throws(()=>a.event(binding,obs("tool.start",{...tool,args:{path:"private"}})));
 assert.equal(a.event(binding,obs("tool.start",tool)).seq,2);
 for(const bad of [obs("tool.start",tool),obs("tool.progress",{...tool,category:"foreign"}),obs("tool.end",{...tool,toolId:"foreign"}),obs("tool.end",{...tool,result:"private"})])assert.throws(()=>a.event(binding,bad));
 assert.equal(a.event(binding,obs("tool.progress",tool)).seq,3);
 assert.equal(a.event(binding,obs("tool.end",tool)).seq,4);
 assert.throws(()=>a.event(binding,obs("tool.start",tool)),/tool-scope-or-order/);
 assert.throws(()=>a.event(binding,obs("tool.end",tool)),/tool-scope-or-order/);
 assert.equal(a.state(),"working");assert.equal(a.capabilitySupport.editActivity.status,"unsupported");
 assert.equal(a.event(binding,obs("run.ended",{state:"completed"})).seq,5);
 assert.throws(()=>a.event(binding,obs("tool.start",{toolId:"new",category:"read"})),/run-not-active/);
});
