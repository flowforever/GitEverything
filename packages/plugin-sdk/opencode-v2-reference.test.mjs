import assert from "node:assert/strict";
import test from "node:test";
import {createOpenCodeV2Reference,createOpenCodeSseDecoder} from "./opencode-v2-reference.mjs";
import {fixtureBindingConfig,runOpenCodeV2ReferenceFixture} from "./opencode-v2-reference-demo.mjs";
const sid="ses_fixture";
const same=(a,b)=>assert.deepEqual(a,b);
test("actual loopback HTTP+SSE completes exact fresh OpenCode synthetic session, streams and tools",()=>runOpenCodeV2ReferenceFixture("success"));
test("actual interrupt HTTP acknowledgement is nonterminal before distinct interrupted event and readback",()=>runOpenCodeV2ReferenceFixture("cancel"));
test("actual execution failure is distinct, sanitized and verified inactive with no provider error leakage",()=>runOpenCodeV2ReferenceFixture("failure"));

test("actual HTTP/SSE rejects foreign location, replay, unreconciled text and false terminal readback",async()=>{
  for(const [mode,reason] of [["foreign-location","foreign-event-scope"],["replay","event-identity"],["bad-text","text-reconcile"],["mismatch","assistant-text-readback"],["still-active","terminal-still-active"],["cancel-noop","cancel-not-accepted"]])
    await assert.rejects(runOpenCodeV2ReferenceFixture(mode),new RegExp("opencode-reference:"+reason));
});

test("strict context/version/capability/foreign admission and stale event refusal",()=>{
  for(const patch of [{version:"2.3.3"},{sourceCommit:"unknown"},{requestedCapabilities:["review"]},{location:{directory:"/actual/user/checkout"}}]) assert.throws(()=>createOpenCodeV2Reference({...fixtureBindingConfig(),...patch}));
  const c=fixtureBindingConfig(),a=createOpenCodeV2Reference(c);
  a.start();const r=a.takeRequests()[0];
  assert.throws(()=>a.acceptReply({id:r.id,status:200,body:{data:{id:sid,projectID:"foreign",location:c.location,time:{created:1,updated:1}}}}));
  assert.equal(a.state(),"disconnected");
  same(a.takeFrames(),[]);
});
test("SSE byte fragments, invalid UTF8, duplicated JSON fields, truncation and unknown field are closed",()=>{
  const received=[],valid=Buffer.from('data: {"text":"你好 🧪"}\r\n\r\n');
  const decoder=createOpenCodeSseDecoder(r=>received.push(r));for(const byte of valid)decoder.push(Buffer.of(byte));decoder.end();same(received,[{text:"你好 🧪"}]);
  for(const bytes of [Buffer.from('data: {"x":1,"x":2}\n\n'),Buffer.from('event: fake\n\n'),Buffer.from([100,97,116,97,58,32,0xff,10,10]),Buffer.from('data: '+ 'a'.repeat(65537)+'\n\n')]){
    const d=createOpenCodeSseDecoder(()=>assert.fail());assert.throws(()=>d.push(bytes));assert.throws(()=>d.end());
  }
  const partial=createOpenCodeSseDecoder(()=>assert.fail());partial.push(Buffer.from('data: {}\n'));assert.throws(()=>partial.end());
});
