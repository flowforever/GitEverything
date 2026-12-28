// Offline replay of the already authenticated actual private Pi queue capture.
// It creates declared simulated proof DTOs, not kernel/process authority.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {createPiRpcReferenceDecoder} from "./pi-rpc-reference.mjs";
import {createExclusivePiQueueReference} from "./harness-exclusive-pi-queue-reference.mjs";
const sha=v=>createHash("sha256").update(v).digest("hex");
assert.equal(process.argv.length,3);
const rawFile=readFileSync(process.argv[2]);assert.ok(rawFile.length<=1024*1024);
const p=JSON.parse(rawFile);
assert.equal(p.scenario,"nonempty-queue-clear-before-abort");assert.equal(p.piVersion,"1.12.0");assert.equal(p.code,0);assert.equal(p.requests,1);
assert.equal(p.coreForeignQueueDenied,true);assert.equal(p.externalInference,false);assert.equal(p.productionAuthority,false);
assert.equal(p.cliSha256,"e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774");
const raw=Buffer.from(p.rawStdoutBase64,"base64");assert.equal(raw.toString("base64"),p.rawStdoutBase64);assert.equal(sha(raw),p.rawStdoutSha256);
const rows=[],decoder=createPiRpcReferenceDecoder(r=>rows.push(r));for(let n=0;n<raw.length;n+=19)decoder.push(raw.subarray(n,n+19));decoder.end();assert.deepEqual(rows,p.records);
const hello=p.frames[0],start=p.frames.find(f=>f.kind==="run.started");
assert.equal(hello.type,"hello");assert.equal(start.sessionId,p.sessionId);assert.ok(start.runId);assert.deepEqual(p.commands.map(c=>c.type),["get_state","get_state","prompt","steer","follow_up","get_state","clear_queue","abort","get_state","get_messages"]);
const channel={childId:"offline-declared-private-child",binding:{...hello.scope,sessionId:p.sessionId,transportId:hello.transportId,runId:start.runId}};
const initial=rows.find(r=>r.id==="initial");
assert.equal(initial.success,true);assert.equal(initial.data.sessionId,p.sessionId);assert.equal(initial.data.messageCount,0);assert.equal(initial.data.pendingMessageCount,0);assert.equal(Object.hasOwn(initial.data,"sessionFile"),false);assert.equal(initial.data.isStreaming,false);assert.equal(initial.data.isCompacting,false);
const startup={sessionId:p.sessionId,isStreaming:false,isCompacting:false,messageCount:0,pendingMessageCount:0,sessionFilePresent:false};
const proof={protocol:"pi-rpc-1.12.0",origin:"fresh-private-child",channel,executableSha256:p.cliSha256,privateChild:true,exclusiveWriter:true,externalWriterAbsent:true,ambientQueueSourcesAbsent:true,extensionsDisabled:true,startup,
 active:{sessionId:p.sessionId,runId:start.runId,isStreaming:true,isCompacting:false,pendingMessageCount:0,sessionFilePresent:false}};
const commands=p.commands.filter(c=>["steer","follow_up"].includes(c.type));
assert.deepEqual(commands,[{id:"steer",type:"steer",message:"Synthetic unsent steering"},{id:"followup",type:"follow_up",message:"Synthetic unsent follow-up"}]);
const intents=commands.map((cmd,i)=>({requestId:cmd.id,approvalId:"offline-explicit-"+i,capability:cmd.type==="steer"?"steerActiveRun":"queueFollowUp",draftSha256:sha(cmd.message)}));
const grant={grantId:"offline-fixture-grant",channel,executableSha256:p.cliSha256,capabilities:["steerActiveRun","queueFollowUp","readQueue"],expiresAt:100,retainedHistorySha256:"a".repeat(64),approvedIntents:intents};
const ledger=createExclusivePiQueueReference(proof,grant,()=>1),writer=ledger.claimWriter(channel);
const correlated=rows.filter(r=>r.type==="queue_update"||r.type==="response"&&["steer","follow_up"].includes(r.command));
assert.deepEqual(correlated.map(r=>r.type==="response"?r.command:r.type),["queue_update","steer","queue_update","follow_up","queue_update"]);
const receipts=[];
for(let i=0;i<2;i++){
 const intent=intents[i],cmd=commands[i];
 ledger.request({grantId:grant.grantId,channel,requestId:intent.requestId,approvalId:intent.approvalId,capability:intent.capability,draftText:cmd.message});
 assert.deepEqual(JSON.parse(writer.take()),cmd);assert.equal(writer.take(),null);
 assert.equal(ledger.observe(channel,correlated[i*2]),null);
 receipts.push(ledger.observe(channel,correlated[i*2+1]));
}
const snapshot=ledger.readOwnedQueue({grantId:grant.grantId,channel,requestId:"offline-query"});assert.deepEqual(snapshot.receipt.result,{revision:2,entries:receipts.map(r=>r.draft)});
assert.equal(snapshot.clearAuthorized,false);assert.equal(snapshot.cancelAuthorized,false);assert.doesNotMatch(JSON.stringify([snapshot,receipts]),/Synthetic unsent/);
// Actual remaining queue_update belongs to the previous fixture's direct
// controlled cleanup, not an authorized command of this new bridge.
assert.deepEqual(correlated.at(-1),{type:"queue_update",steering:[],followUp:[]});
assert.throws(()=>ledger.observe(channel,correlated.at(-1)),/unsolicited/);
assert.equal(ledger.read().phase,"revoked");assert.throws(()=>writer.take());
console.log(JSON.stringify({sourceRawSha256:p.rawStdoutSha256,actualPriorPiCapture:true,offlineDeclaredIdentityOnly:true,matchedQueueCommands:2,matchedQueueObservations:2,ownedRevision:2,ownedDraftDigests:receipts.map(r=>r.draft.draftSha256),directCleanupRevoked:true,actualNativeExclusiveWriterVerified:false,clearAuthorized:false,cancelAuthorized:false,externalInference:false,productionAuthority:false},null,2));
