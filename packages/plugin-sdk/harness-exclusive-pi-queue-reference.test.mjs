import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createExclusivePiQueueReference as create} from "./harness-exclusive-pi-queue-reference.mjs";
const sha=v=>createHash("sha256").update(v).digest("hex");
const cli="e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774";
const owner={childId:"private-child",binding:{adapterId:"fixture.pi",connectionId:"host-connection",accountId:"account",repoId:"repo",worktreeId:"worktree",generation:"generation",sessionId:"session",transportId:"transport",runId:"run"}};
const steer="Synthetic unsent steering",follow="Synthetic unsent follow-up";
const intents=[
 {requestId:"steer",approvalId:"approved-steering",capability:"steerActiveRun",draftSha256:sha(steer)},
 {requestId:"follow",approvalId:"approved-follow",capability:"queueFollowUp",draftSha256:sha(follow)},
 {requestId:"second",approvalId:"approved-second-steer",capability:"steerActiveRun",draftSha256:sha("Second steering")}
];
const proof={protocol:"pi-rpc-1.12.0",origin:"fresh-private-child",channel:owner,executableSha256:cli,privateChild:true,exclusiveWriter:true,externalWriterAbsent:true,ambientQueueSourcesAbsent:true,extensionsDisabled:true,
 startup:{sessionId:"session",isStreaming:false,isCompacting:false,messageCount:0,pendingMessageCount:0,sessionFilePresent:false},
 active:{sessionId:"session",runId:"run",isStreaming:true,isCompacting:false,pendingMessageCount:0,sessionFilePresent:false}};
const grant={grantId:"grant",channel:owner,executableSha256:cli,capabilities:["steerActiveRun","queueFollowUp","readQueue"],expiresAt:100,retainedHistorySha256:"a".repeat(64),approvedIntents:intents};
const queue=(steering=[],followUp=[])=>({type:"queue_update",steering,followUp});
const ack=(id,command)=>({type:"response",id,command,success:true,data:{disposition:"queued"}});
function fixture({proofOverride={},grantOverride={},claim=true}={}){
 let now=1;const p=structuredClone({...proof,...proofOverride}),g=structuredClone({...grant,...grantOverride});
 const ledger=create(p,g,()=>now);const writer=claim?ledger.claimWriter(owner):null;
 const request=(i,text)=>ledger.request({grantId:"grant",channel:owner,requestId:i.requestId,approvalId:i.approvalId,capability:i.capability,draftText:text});
 const observe=r=>ledger.observe(owner,r);
 const read=(requestId="query")=>ledger.readOwnedQueue({grantId:"grant",channel:owner,requestId});
 return {p,g,ledger,writer,request,observe,read,setNow:v=>now=v};
}
function revoked(f,call,pattern){
 assert.throws(call,pattern);const closed=f.ledger.read();assert.equal(closed.phase,"revoked");assert.ok(!Object.hasOwn(closed,"queueRevision"));
 if(f.writer)assert.throws(()=>f.writer.take(),/expired-or-revoked/);assert.deepEqual(f.ledger.read(),closed);
}
function send(f,i,text){const receipt=f.request(i,text);assert.equal(receipt.queued,false);assert.doesNotMatch(JSON.stringify(receipt),/Synthetic unsent/);const line=f.writer.take();assert.equal(line.at(-1),"\n");assert.deepEqual(JSON.parse(line),{id:i.requestId,type:i.capability==="steerActiveRun"?"steer":"follow_up",message:text});assert.equal(f.writer.take(),null);}
function first(f){send(f,intents[0],steer);assert.equal(f.observe(queue([steer])),null);return f.observe(ack("steer","steer"));}

test("fresh private proof only: external or ordinary host-launched session/queue denied",()=>{
 for(const override of [{origin:"external"},{origin:"host-launched"},{privateChild:false},{exclusiveWriter:false},{externalWriterAbsent:false},{ambientQueueSourcesAbsent:false},{extensionsDisabled:false},{protocol:"pi-rpc-1.12.1"},{executableSha256:"a".repeat(64)},{startup:{...proof.startup,messageCount:1}},{startup:{...proof.startup,pendingMessageCount:1}},{startup:{...proof.startup,sessionFilePresent:true}},{active:{...proof.active,pendingMessageCount:1}},{active:{...proof.active,runId:"other"}}])assert.throws(()=>fixture({proofOverride:override}));
 for(const override of [{channel:{...owner,childId:"foreign"}},{executableSha256:"b".repeat(64)},{capabilities:["clearQueue"]},{capabilities:["cancelRun"]}])assert.throws(()=>fixture({grantOverride:override}));
});
test("one affine logical writer and one outstanding exact serialized command",()=>{
 let f=fixture({claim:false});revoked(f,()=>f.request(intents[0],steer),/writer-pending/);
 f=fixture();revoked(f,()=>f.ledger.claimWriter(owner),/writer-already-claimed/);
 f=fixture();send(f,intents[0],steer);assert.equal(f.ledger.read().pending,"steer");assert.equal(f.ledger.read().queueRevision,null);
 revoked(f,()=>f.request(intents[1],follow),/writer-pending/);
 f=fixture();f.request(intents[0],steer);revoked(f,()=>f.observe(queue([steer])),/unsolicited-or-unsent/);
});
test("actual Pi queue update before ack mints only after both exact facts",()=>{
 const f=fixture();send(f,intents[0],steer);assert.equal(f.observe(queue([steer])),null);assert.equal(f.ledger.read().queueRevision,null);
 const receipt=f.observe(ack("steer","steer"));assert.equal(receipt.disposition,"queued-observed");assert.equal(receipt.queueRevision,1);assert.deepEqual(receipt.draft,{draftId:"draft-1",kind:"steer",draftSha256:sha(steer)});
 assert.equal(receipt.providerDeliveryGuaranteed,false);assert.equal(receipt.terminal,false);assert.ok(Object.isFrozen(receipt.draft));assert.doesNotMatch(JSON.stringify(receipt),/Synthetic unsent/);
 assert.equal(f.ledger.read().queueRevision,1);
});
test("ack before queue update remains uncommitted until matching full roster",()=>{
 const f=fixture();send(f,intents[0],steer);assert.equal(f.observe(ack("steer","steer")),null);assert.equal(f.ledger.read().queueRevision,null);
 const receipt=f.observe(queue([steer]));assert.equal(receipt.draft.draftId,"draft-1");
 send(f,intents[1],follow);assert.equal(f.observe(ack("follow","follow_up")),null);
 assert.equal(f.observe(queue([steer],[follow])).draft.draftId,"draft-2");
 const observed=f.read();assert.deepEqual(observed.receipt.result,{revision:2,entries:[{draftId:"draft-1",kind:"steer",draftSha256:sha(steer)},{draftId:"draft-2",kind:"followUp",draftSha256:sha(follow)}]});
 assert.equal(observed.freshProviderRead,false);assert.equal(observed.clearAuthorized,false);assert.equal(observed.cancelAuthorized,false);assert.doesNotMatch(JSON.stringify(observed),/Synthetic unsent/);
});
test("separate Pi steering/follow-up order; stable minted identities across category insertion",()=>{
 const f=fixture();send(f,intents[1],follow);assert.equal(f.observe(queue([],[follow])),null);assert.equal(f.observe(ack("follow","follow_up")).draft.draftId,"draft-1");
 send(f,intents[0],steer);f.observe(queue([steer],[follow]));assert.equal(f.observe(ack("steer","steer")).draft.draftId,"draft-2");
 send(f,intents[2],"Second steering");f.observe(queue([steer,"Second steering"],[follow]));assert.equal(f.observe(ack("second","steer")).draft.draftId,"draft-3");
 assert.deepEqual(f.read().receipt.result.entries.map(e=>e.draftId),["draft-2","draft-3","draft-1"]);
});
test("unknown approval, changed exact text, wrong request or capability never gets command packet",()=>{
 for(const [i,text] of [[{...intents[0],approvalId:"foreign"},steer],[intents[0],steer+"!"],[{...intents[0],requestId:"foreign"},steer],[{...intents[0],capability:"queueFollowUp"},steer],[intents[0],"/skill:foreign"]]){
  const f=fixture();revoked(f,()=>f.request(i,text));
 }
 const f=fixture();first(f);revoked(f,()=>f.request(intents[0],steer),/replayed/);
});
test("duplicate text/digest across distinct queue IDs is ambiguous and denied",()=>{
 const duplicate={requestId:"duplicate",approvalId:"different",capability:"queueFollowUp",draftSha256:sha(steer)};
 const f=fixture({grantOverride:{approvedIntents:[intents[0],duplicate]}});first(f);
 revoked(f,()=>f.request(duplicate,steer),/ambiguous-or-bounded-draft/);
});
test("wrong, missing, duplicate, reordered, altered or autonomous roster denied",()=>{
 for(const record of [queue([]),queue(["foreign"]),queue([steer,steer]),queue([steer],[follow]),{...queue([steer]),extra:true}]){
  const f=fixture();send(f,intents[0],steer);revoked(f,()=>f.observe(record));
 }
 let f=fixture();first(f);revoked(f,()=>f.observe(queue([])),/unsolicited/);
 f=fixture();send(f,intents[0],steer);f.observe(queue([steer]));revoked(f,()=>f.observe(queue([steer])),/duplicate-queue/);
 f=fixture();first(f);send(f,intents[2],"Second steering");revoked(f,()=>f.observe(queue(["Second steering",steer])),/foreign-or-autonomous/);
});
test("wrong correlated response, handled/failed/duplicate or foreign record deny",()=>{
 for(const record of [ack("foreign","steer"),ack("steer","follow_up"),{...ack("steer","steer"),success:false},{...ack("steer","steer"),data:{disposition:"handled"}},{...ack("steer","steer"),extra:1},{type:"agent_settled",aborted:true}]){
  const f=fixture();send(f,intents[0],steer);revoked(f,()=>f.observe(record));
 }
 let f=fixture();send(f,intents[0],steer);f.observe(ack("steer","steer"));revoked(f,()=>f.observe(ack("steer","steer")),/foreign-or-rejected/);
 f=fixture();first(f);revoked(f,()=>f.observe(ack("steer","steer")),/unsolicited/);
});
test("exact child/transport/session/run/generation scope on every observation",()=>{
 for(const key of ["adapterId","connectionId","accountId","repoId","worktreeId","generation","sessionId","transportId","runId"]){
  const f=fixture();send(f,intents[0],steer);revoked(f,()=>f.ledger.observe({...owner,binding:{...owner.binding,[key]:"foreign"}},queue([steer])),/foreign-channel/);
 }
 let f=fixture();send(f,intents[0],steer);revoked(f,()=>f.ledger.observe({...owner,childId:"other"},queue([steer])),/foreign-channel/);
 f=fixture();first(f);revoked(f,()=>f.ledger.readOwnedQueue({grantId:"other",channel:owner,requestId:"query"}),/foreign-grant/);
});
test("neutral snapshot read is explicit, immutable and not fresh provider read/continuing grant",()=>{
 let f=fixture();first(f);const observed=f.read();assert.equal(observed.receipt.operation,"readQueue");assert.equal(observed.receipt.result.revision,1);assert.ok(Object.isFrozen(observed.receipt.result.entries));
 revoked(f,()=>f.read(),/queue-read-denied/);
 f=fixture({grantOverride:{capabilities:["steerActiveRun","queueFollowUp"]}});first(f);assert.ok(!Object.hasOwn(f.ledger.read(),"queue"));revoked(f,()=>f.read(),/queue-read-denied/);
 f=fixture();send(f,intents[0],steer);revoked(f,()=>f.read(),/queue-read-denied/);
});
test("Pi clear/cancel fail closed even after verified owned snapshot; no command output",()=>{
 for(const operation of ["clearQueue","cancelRun"]){
  const f=fixture();first(f);f.read();
  revoked(f,()=>f.ledger.requestDestructive({grantId:"grant",channel:owner,requestId:"destructive",operation}),/pi-atomic-clear-cancel-unsupported/);
 }
 const f=fixture();f.read();revoked(f,()=>f.ledger.requestDestructive({grantId:"grant",channel:owner,requestId:"empty",operation:"cancelRun"}),/pi-atomic-clear-cancel-unsupported/);
});
test("expiry/regression/revocation prevent writer and late acknowledgment",()=>{
 let f=fixture();f.request(intents[0],steer);f.setNow(100);revoked(f,()=>f.writer.take(),/expired-or-revoked/);
 f=fixture();f.setNow(10);send(f,intents[0],steer);f.setNow(9);revoked(f,()=>f.observe(queue([steer])),/clock-regressed/);
 f=fixture();send(f,intents[0],steer);f.ledger.revoke();assert.throws(()=>f.observe(queue([steer])));assert.throws(()=>f.writer.take());assert.equal(f.ledger.read().phase,"revoked");
});
test("immutable proof/grant, bounded input and data properties only; no raw leakage",()=>{
 let f=fixture();f.g.approvedIntents[0].draftSha256=sha("foreign");f.p.channel.binding.sessionId="foreign";f.g.channel.binding.runId="foreign";const receipt=first(f);assert.equal(receipt.draft.draftSha256,sha(steer));assert.equal(receipt.channel.binding.sessionId,"session");assert.doesNotMatch(JSON.stringify(f.ledger.read()),/Synthetic unsent/);
 f=fixture();send(f,intents[0],steer);let invoked=false;const malicious={get type(){invoked=true;return "queue_update";},steering:[steer],followUp:[]};revoked(f,()=>f.observe(malicious),/invalid-fields/);assert.equal(invoked,false);
 f=fixture();send(f,intents[0],steer);revoked(f,()=>f.observe(queue(Array(1))),/invalid-list/);
 const large="x".repeat(4097);f=fixture({grantOverride:{approvedIntents:[{...intents[0],draftSha256:sha(large)}]}});revoked(f,()=>f.request({...intents[0],draftSha256:sha(large)},large),/invalid-draft/);
 assert.throws(()=>fixture({grantOverride:{approvedIntents:Array.from({length:33},(_,i)=>({...intents[0],requestId:"q"+i,approvalId:"a"+i}))}}),/invalid-list/);
});
