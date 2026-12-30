import assert from "node:assert/strict";
import test from "node:test";
import {createHarnessLifecycleReference as create} from "./harness-lifecycle-reference.mjs";
const digest=c=>c.repeat(64);
const idle={adapterId:"fixture.adapter",connectionId:"host-connection",accountId:"account",repoId:"repo",worktreeId:"worktree",generation:"g1",sessionId:"session-a",transportId:"transport-a",runId:null};
const live={...idle,runId:"run-a"};
const next={...idle,sessionId:"session-b",generation:"g2",transportId:"transport-b"};
const steer={draftId:"draft-a",kind:"steer",draftSha256:digest("a")};
const follow={draftId:"draft-b",kind:"followUp",draftSha256:digest("b")};
const owned={revision:7,entries:[steer,follow]};
const sw={operation:"switchSession",binding:next,retainedHistorySha256:digest("c")};
const resume={operation:"resumeSession",binding:{...next,sessionId:idle.sessionId},retainedHistorySha256:digest("d")};
function fixture({binding=live,capabilities=["readQueue","clearQueue","cancelRun"],queue=owned,sessionTarget=null,expiresAt=100}={}){
 let now=1;const grant={grantId:"grant-1",binding:structuredClone(binding),capabilities:[...capabilities],queue:structuredClone(queue),sessionTarget:structuredClone(sessionTarget),retainedHistorySha256:digest("e"),expiresAt};
 const ledger=create(grant,()=>now);
 const correlate=(requestId,operation)=>({grantId:"grant-1",binding:structuredClone(binding),requestId,operation});
 const request=(requestId,operation,input)=>ledger.request({...correlate(requestId,operation),input});
 const observe=(requestId,operation,result)=>ledger.acceptHostObservation({...correlate(requestId,operation),result});
 const settle=(requestId,outcome)=>ledger.acceptHostSettlement({grantId:"grant-1",binding:structuredClone(binding),requestId,outcome});
 const confirm=(requestId,overrides={})=>ledger.confirmHostIdle({grantId:"grant-1",binding:structuredClone(binding),requestId,observedBinding:{...binding,runId:null},queueRevision:8,queueEmpty:true,...overrides});
 const finish=(requestId,outcome)=>{settle(requestId,outcome);return confirm(requestId);};
 return {ledger,grant,request,observe,settle,confirm,finish,correlate,setNow:v=>now=v};
}
const switching=target=>fixture({binding:idle,capabilities:[target.operation],queue:null,sessionTarget:target});
function read(f){f.request("read","readQueue",{queueRevision:7});return f.observe("read","readQueue",owned);}
function clear(f){read(f);f.request("clear","clearQueue",{queueRevision:7});return f.observe("clear","clearQueue",{removed:[steer,follow],queue:{revision:8,entries:[]}});}
function ack(f){clear(f);f.request("cancel","cancelRun",{queueRevision:8});return f.observe("cancel","cancelRun",{acknowledged:true});}
function revoked(f,fn,pattern){assert.throws(fn,pattern);assert.equal(f.ledger.read().phase,"revoked");assert.equal(f.ledger.read().successorAuthorized,false);assert.ok(!Object.hasOwn(f.ledger.read(),"queue"));}

test("exact switch retires old generation, never grants successor",()=>{
 const f=switching(sw);const request=f.request("select","switchSession",sw);
 assert.deepEqual(request.binding,idle);assert.deepEqual(request.input,sw);assert.ok(Object.isFrozen(request.input.binding));
 const receipt=f.observe("select","switchSession",{outcome:"switched",observedBinding:next,retainedHistorySha256:sw.retainedHistorySha256});
 assert.equal(receipt.result.successorAuthorized,false);assert.deepEqual(f.ledger.read(),{phase:"retired",terminal:null,successorAuthorized:false});
 assert.throws(()=>f.request("again","switchSession",sw),/expired-or-retired/);assert.throws(()=>f.observe("select","switchSession",{outcome:"switched",observedBinding:next,retainedHistorySha256:sw.retainedHistorySha256}));
 assert.equal(f.ledger.read().phase,"retired");
});
test("explicit same-session resume requires fresh transport and generation",()=>{
 const f=switching(resume);f.request("resume","resumeSession",resume);
 const result=f.observe("resume","resumeSession",{outcome:"switched",observedBinding:resume.binding,retainedHistorySha256:resume.retainedHistorySha256});
 assert.equal(result.result.observedBinding.sessionId,idle.sessionId);assert.equal(f.ledger.read().phase,"retired");
 for(const bad of [{...resume,binding:{...resume.binding,generation:idle.generation}},{...resume,binding:{...resume.binding,transportId:idle.transportId}},{...resume,binding:{...resume.binding,sessionId:"session-b"}},{...resume,binding:{...resume.binding,repoId:"foreign"}}])assert.throws(()=>switching(bad));
});
test("cancelled switch keeps exact old binding and consumes one-shot approval",()=>{
 const f=switching(sw);f.request("switch","switchSession",sw);
 const result=f.observe("switch","switchSession",{outcome:"cancelled",observedBinding:idle,retainedHistorySha256:digest("e")});
 assert.equal(result.result.successorAuthorized,false);assert.deepEqual(f.ledger.read().binding,idle);assert.equal(f.ledger.read().phase,"idle");
 revoked(f,()=>f.request("switch-again","switchSession",sw),/session-not-authorized/);
});
test("unsolicited, mismatched target, malformed cancellation, wrong history deny",()=>{
 let f=switching(sw);revoked(f,()=>f.observe("foreign","switchSession",{outcome:"switched",observedBinding:next,retainedHistorySha256:sw.retainedHistorySha256}),/unsolicited/);
 f=switching(sw);revoked(f,()=>f.request("select","switchSession",{...sw,retainedHistorySha256:digest("f")}),/foreign-session-target/);
 for(const result of [
  {outcome:"cancelled",observedBinding:next,retainedHistorySha256:digest("e")},
  {outcome:"switched",observedBinding:{...next,generation:"wrong"},retainedHistorySha256:sw.retainedHistorySha256},
  {outcome:"switched",observedBinding:next,retainedHistorySha256:digest("f")},
  {outcome:"switched",observedBinding:next,retainedHistorySha256:sw.retainedHistorySha256,success:true}
 ]){f=switching(sw);f.request("select","switchSession",sw);revoked(f,()=>f.observe("select","switchSession",result));}
});
test("host-bound queue read and clear preserve exact owned draft IDs and digest, no replay",()=>{
 const f=fixture();assert.equal(f.ledger.read().queue,null);const readReceipt=read(f);assert.deepEqual(readReceipt.result,owned);
 assert.ok(Object.isFrozen(readReceipt.result.entries[0]));
 f.request("clear","clearQueue",{queueRevision:7});
 const cleared=f.observe("clear","clearQueue",{removed:[steer,follow],queue:{revision:8,entries:[]}});
 assert.deepEqual(cleared.result.removed,[steer,follow]);assert.equal(cleared.result.draftReplayAuthorized,false);
 assert.deepEqual(f.ledger.read().queue,{revision:8,entries:[]});assert.equal(f.ledger.read().phase,"working");assert.equal(f.ledger.read().terminal,null);
 assert.doesNotMatch(JSON.stringify(cleared),/draftText|prompt|message/);
});
test("queue receipt cannot assert unowned, reordered, duplicate or changed draft bytes",()=>{
 for(const entries of [[follow,steer],[steer,{...follow,draftId:"foreign"}],[steer,{...follow,draftSha256:digest("f")}],[steer,steer],[steer,{...follow,kind:"steer"}],[steer],[]]){
  const f=fixture();f.request("read","readQueue",{queueRevision:7});revoked(f,()=>f.observe("read","readQueue",{revision:7,entries}));
 }
});
test("clear requires exact previous read, revision and removal receipt",()=>{
 let f=fixture();revoked(f,()=>f.request("clear","clearQueue",{queueRevision:7}),/unverified/);
 f=fixture();read(f);revoked(f,()=>f.request("clear","clearQueue",{queueRevision:6}),/stale-queue/);
 for(const result of [
  {removed:[steer],queue:{revision:8,entries:[]}},
  {removed:[follow,steer],queue:{revision:8,entries:[]}},
  {removed:[steer,follow],queue:{revision:7,entries:[]}},
  {removed:[steer,follow],queue:{revision:8,entries:[steer]}},
  {removed:[steer,follow],queue:{revision:8,entries:[]},terminal:true}
 ]){f=fixture();read(f);f.request("clear","clearQueue",{queueRevision:7});revoked(f,()=>f.observe("clear","clearQueue",result));}
});
test("cancel must follow verified empty queue; receipt distinct from actual terminal",()=>{
 let f=fixture();read(f);revoked(f,()=>f.request("cancel","cancelRun",{queueRevision:7}),/clear-verified/);
 f=fixture();const receipt=ack(f);assert.deepEqual(receipt.result,{acknowledged:true,terminal:false});assert.equal(f.ledger.read().phase,"cancelAcknowledged");assert.equal(f.ledger.read().terminal,null);
 const candidate=f.settle("cancel","cancelled");assert.equal(candidate.terminalPublished,false);assert.equal(f.ledger.read().terminal,null);
 const terminal=f.confirm("cancel");assert.equal(terminal.outcome,"cancelled");assert.equal(f.ledger.read().terminal,"cancelled");
 assert.throws(()=>f.finish("cancel","cancelled"));assert.equal(f.ledger.read().terminal,"cancelled");
 for(const outcome of ["completed","failed"]){f=fixture();ack(f);f.finish("cancel",outcome);assert.equal(f.ledger.read().terminal,outcome);}
});
test("actual Pi order: settlement before abort ack, then independently confirmed idle",()=>{
 const f=fixture();clear(f);f.request("cancel","cancelRun",{queueRevision:8});
 const candidate=f.settle("cancel","cancelled");assert.equal(candidate.terminalPublished,false);assert.equal(f.ledger.read().phase,"working");assert.equal(f.ledger.read().terminal,null);
 const ackReceipt=f.observe("cancel","cancelRun",{acknowledged:true});assert.equal(ackReceipt.result.terminal,false);assert.equal(f.ledger.read().phase,"cancelAcknowledged");assert.equal(f.ledger.read().terminal,null);
 assert.equal(f.confirm("cancel").outcome,"cancelled");
});
test("early/foreign/late cancellation or idle evidence never manufactures terminal",()=>{
 let f=fixture();clear(f);revoked(f,()=>f.settle("cancel","cancelled"),/settlement-not-correlated/);
 f=fixture();clear(f);f.request("cancel","cancelRun",{queueRevision:8});f.settle("cancel","cancelled");revoked(f,()=>f.confirm("cancel"),/idle-or-terminal-not-confirmed/);
 f=fixture();ack(f);revoked(f,()=>f.confirm("cancel"),/idle-or-terminal-not-confirmed/);
 f=fixture();ack(f);revoked(f,()=>f.settle("other","cancelled"),/settlement-not-correlated/);
 f=fixture();ack(f);revoked(f,()=>f.ledger.acceptHostSettlement({grantId:"grant-1",binding:{...live,runId:"foreign"},requestId:"cancel",outcome:"cancelled"}),/foreign/);
 f=fixture();ack(f);f.settle("cancel","cancelled");revoked(f,()=>f.settle("cancel","cancelled"),/settlement-not-correlated/);
 for(const overrides of [{observedBinding:{...idle,sessionId:"foreign"}},{observedBinding:{...idle,transportId:"foreign"}},{observedBinding:live},{queueRevision:7},{queueEmpty:false}]){
  f=fixture();ack(f);f.settle("cancel","cancelled");revoked(f,()=>f.confirm("cancel",overrides),/idle-or-terminal-not-confirmed/);
 }
 f=fixture();ack(f);f.settle("cancel","cancelled");f.ledger.revoke();assert.throws(()=>f.confirm("cancel"));assert.equal(f.ledger.read().phase,"revoked");
});
test("expiry, clock regression, revocation and request replay deny exact outstanding work",()=>{
 let f=fixture();f.request("read","readQueue",{queueRevision:7});f.setNow(100);revoked(f,()=>f.observe("read","readQueue",owned),/expired/);
 f=fixture();f.setNow(5);f.request("read","readQueue",{queueRevision:7});f.setNow(4);revoked(f,()=>f.observe("read","readQueue",owned),/clock-regressed/);
 f=fixture();read(f);revoked(f,()=>f.request("read","readQueue",{queueRevision:7}),/pending-replay/);
 f=fixture();f.request("read","readQueue",{queueRevision:7});f.ledger.revoke();assert.throws(()=>f.observe("read","readQueue",owned));
});
test("no capability expansion, unknown grant, generation, transport, session, or scope rejected",()=>{
 let f=fixture({capabilities:["readQueue"]});read(f);revoked(f,()=>f.request("clear","clearQueue",{queueRevision:7}),/capability-denied/);
 for(const key of ["adapterId","connectionId","accountId","repoId","worktreeId","generation","transportId","sessionId","runId"]){
  f=fixture();revoked(f,()=>f.ledger.request({...f.correlate("read","readQueue"),binding:{...live,[key]:"other"},input:{queueRevision:7}}),/foreign-grant-or-binding/);
 }
 f=fixture();revoked(f,()=>f.ledger.request({...f.correlate("read","readQueue"),grantId:"other",input:{queueRevision:7}}),/foreign/);
 assert.throws(()=>fixture({capabilities:["readQueue","sendMessage"]}),/capability-unsupported/);
 assert.throws(()=>fixture({capabilities:["clearQueue"]}),/queue-read-capability-denied/);
 assert.throws(()=>fixture({queue:{revision:7,entries:[steer,steer]}}),/duplicate-draft/);
});
test("mutable originals cannot retarget a grant or pending DTO; getters/extra keys invalid",()=>{
 const f=fixture();f.grant.binding.repoId="foreign";f.grant.queue.entries[0].draftId="foreign";f.grant.capabilities.push("switchSession");
 const input={queueRevision:7};const request=f.request("read","readQueue",input);input.queueRevision=6;
 const response=structuredClone(owned);const receipt=f.observe("read","readQueue",response);response.entries[0].draftId="foreign";
 assert.equal(request.input.queueRevision,7);assert.deepEqual(receipt.result,owned);assert.equal(f.ledger.read().binding.repoId,"repo");
 let g=fixture();let invoked=false;const malicious={get queueRevision(){invoked=true;return 7;}};
 revoked(g,()=>g.request("read","readQueue",malicious),/invalid-fields/);assert.equal(invoked,false);
 g=fixture();g.request("read","readQueue",{queueRevision:7});const sparse=Array(1);revoked(g,()=>g.observe("read","readQueue",{revision:7,entries:sparse}),/invalid-list/);
 g=fixture();g.request("read","readQueue",{queueRevision:7});revoked(g,()=>g.observe("read","readQueue",{revision:7,entries:[...owned.entries],rawDraft:"not allowed"}),/invalid-fields/);
});
test("strict limits on request count, drafts, counters and identity",()=>{
 const f=fixture();for(let i=0;i<256;i++){f.request("r"+i,"readQueue",{queueRevision:7});f.observe("r"+i,"readQueue",owned);}revoked(f,()=>f.request("over","readQueue",{queueRevision:7}),/limit/);
 assert.throws(()=>fixture({queue:{revision:7,entries:Array.from({length:33},(_,i)=>({...steer,draftId:"d"+i}))}}),/invalid-list/);
 assert.throws(()=>fixture({queue:{revision:-1,entries:[]}}),/invalid-counter/);
 assert.throws(()=>fixture({binding:{...live,sessionId:"x".repeat(257)}}),/invalid-identity/);
});
