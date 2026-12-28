// Offline independent raw replay for the two actual local fixtures.
// Does not launch Pi, load a user's histories, rebind or grant provider work.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {HarnessJsonlReader} from "../../../src/lib/extensions/agent-harness-contract.ts";
import {HarnessPreviewConnection} from "../../../src/lib/extensions/agent-harness-preview.ts";
import {createPiRpcReference,createPiRpcReferenceDecoder,assertPiRpcIdleState,PI_RPC_REFERENCE_SCOPE,PI_RPC_REFERENCE_VERSION,PI_RPC_REFERENCE_COMMIT} from "../pi-rpc-reference.mjs";
const sha=v=>createHash("sha256").update(v).digest("hex");
const fixedCaps=["startSession","subscribeEvents","sendMessage","cancelRun"];
const prompt="Synthetic queue test",steering="Synthetic unsent steering",followUp="Synthetic unsent follow-up";
function load(p){const b=readFileSync(p);assert.ok(b.length>0&&b.length<=1024*1024);return JSON.parse(b);}
function decode(proof){const raw=Buffer.from(proof.rawStdoutBase64,"base64");assert.equal(sha(raw),proof.rawStdoutSha256);const rows=[];const d=createPiRpcReferenceDecoder(r=>rows.push(r));for(let n=0;n<raw.length;n+=13)d.push(raw.subarray(n,n+13));d.end();return rows;}
assert.equal(process.argv.length,4);
const session=load(process.argv[2]),queue=load(process.argv[3]);
for(const proof of [session,queue]){assert.equal(proof.piVersion,"1.12.0");assert.equal(proof.externalInference,false);assert.equal(proof.productionAuthority,false);assert.equal(proof.syntheticGitUnchanged,true);assert.equal(proof.cliSha256,"e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774");}
assert.equal(session.scenario,"session-switch-resume");
assert.equal(session.actualCancelledSwitch,false);
const ids=["11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222"];
assert.deepEqual(session.sessionIds,ids);
const timestamp="2026-01-01T00:00:00.000Z";
for(let i=0;i<2;i++){
 const entry={type:"message",id:i?"bbbbbbbb":"aaaaaaaa",parentId:null,timestamp,message:{role:"user",content:[{type:"text",text:i?"Synthetic history B":"Synthetic history A"}],timestamp:1767225600000}};
 const prefix=[{type:"session",version:3,id:ids[i],timestamp,cwd:"/state/worktree"},entry].map(x=>JSON.stringify(x)).join("\n")+"\n";
 assert.equal(sha(prefix),session.sessionInitialSha256[i]);
 let previous=entry.id;const seen=new Set([previous]);
 const appended=session.appendedMetadata[i];assert.ok(appended.length<= (i?1:3));
 for(const record of appended){assert.deepEqual(Object.keys(record).sort(),["id","parentId","thinkingLevel","timestamp","type"]);assert.equal(record.type,"thinking_level_change");assert.equal(record.thinkingLevel,"off");assert.equal(record.parentId,previous);assert.match(record.id,/^[0-9a-f]{8}$/);assert.ok(!seen.has(record.id));assert.equal(new Date(record.timestamp).toISOString(),record.timestamp);seen.add(record.id);previous=record.id;}
 const suffix=appended.map(x=>JSON.stringify(x)+"\n").join("");assert.equal(sha(prefix+suffix),session.sessionSha256[i]);
}
for(const [p,expected] of [[session.first,[0,1,0]],[session.second,[0]]]){
 assert.equal(p.code,0);const rows=decode(p);assert.deepEqual(rows,p.transcript);
 const responses=rows.filter(r=>r.type==="response");assert.equal(responses.length,p.commands.length);
 assert.deepEqual(responses.map(r=>r.command),["get_state",...expected.flatMap(()=>["switch_session","get_state","get_entries"])]);
 assertPiRpcIdleState(responses[0].data,p.initialId);assert.ok(!ids.includes(p.initialId));assert.equal(responses[0].data.messageCount,0);
 for(let i=0;i<expected.length;i++){
  const k=expected[i], [response,state,history]=responses.slice(1+i*3,4+i*3);
  assert.deepEqual(p.commands[1+i*3],{type:"switch_session",sessionPath:"/state/sessions/"+(k?"b":"a")+".jsonl"});assert.deepEqual(response.data,{cancelled:false});
  assertPiRpcIdleState(state.data,ids[k]);assert.equal(state.data.messageCount,1);assert.equal(state.data.model.provider,"unknown");
  assert.equal(history.data.entries[0].message.content[0].text,k?"Synthetic history B":"Synthetic history A");assert.deepEqual(history.data.entries.slice(1),session.appendedMetadata[k]);assert.equal(history.data.leafId,history.data.entries.at(-1).id);
 }
}
assert.notEqual(session.first.initialId,session.second.initialId);
// The existing external-session capability is not negotiated by the reference;
// an actual successful raw switch does not authorize even synthetic rebinding.
const resumed=session.first.transcript.find(r=>r.command==="get_state"&&r.data.sessionId===ids[0]);
for(const cancelled of [false,true]){
 const ref={adapterId:"fixture.pi",connectionId:"fixture-connection",accountId:"fixture-account",repoId:"fixture-repo",worktreeId:"fixture-worktree",generation:"fixture-generation",sessionId:ids[0]},transportId="fixture-transport";
 const caps=fixedCaps.slice(1);
 const adapter=createPiRpcReference({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding:{ref,transportId,runId:"fixture-run"},requestedCapabilities:caps});
 adapter.start();const command=JSON.parse(adapter.takeCommands()[0]);
 adapter.accept({...resumed,id:command.id});const [hello]=adapter.takeFrames();
 const host=new HarnessPreviewConnection({scope:hello.scope,transportId,capabilities:caps,consent:true,expiresAt:100},()=>1);
 host.handshake(hello,transportId);assert.throws(()=>host.registerVerifiedSession(ref,"external",timestamp));assert.throws(()=>host.registerVerifiedSession(ref,"host-launched",timestamp));
 assert.throws(()=>adapter.accept({type:"response",id:"foreign-switch",command:"switch_session",success:true,data:{cancelled}}));assert.equal(adapter.state(),"disconnected");assert.deepEqual(adapter.takeFrames(),[]);host.revoke();assert.equal(host.read(ref),null);
}
assert.equal(queue.scenario,"nonempty-queue-clear-before-abort");assert.equal(queue.code,0);assert.equal(queue.requests,1);assert.equal(queue.remoteClosedBeforeCleanup,true);assert.equal(queue.sessionFilesAbsent,true);
const rows=decode(queue);assert.deepEqual(rows,queue.records);
assert.deepEqual(queue.commands.map(r=>r.type),["get_state","get_state","prompt","steer","follow_up","get_state","clear_queue","abort","get_state","get_messages"]);
assert.deepEqual(rows.filter(r=>r.type==="queue_update").map(({steering,followUp})=>({steering,followUp})),[{steering:[steering],followUp:[]},{steering:[steering],followUp:[followUp]},{steering:[],followUp:[]}]);
const response=cmd=>{const rs=rows.filter(r=>r.type==="response"&&r.command===cmd);assert.equal(rs.length,1);assert.equal(rs[0].success,true);return rs[0];};
assert.deepEqual(response("steer").data,{disposition:"queued"});assert.deepEqual(response("follow_up").data,{disposition:"queued"});assert.deepEqual(response("clear_queue").data,{steering:[steering],followUp:[followUp]});
assert.equal(rows.find(r=>r.id==="pending").data.pendingMessageCount,2);
assert.deepEqual(rows.filter(r=>r.type==="agent_settled"),[{type:"agent_settled",aborted:true}]);
assert.ok(rows.indexOf(response("clear_queue"))<rows.indexOf(response("abort")));
assertPiRpcIdleState(rows.find(r=>r.id==="final").data,queue.sessionId);
assert.doesNotMatch(JSON.stringify(response("get_messages").data),/Synthetic unsent/);
const ref={adapterId:"fixture.pi",connectionId:"queue-connection",accountId:"synthetic-account",repoId:"synthetic-repo",worktreeId:"synthetic-worktree",generation:"queue-generation",sessionId:queue.sessionId},transportId="queue-transport";
const adapter=createPiRpcReference({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding:{ref,transportId,runId:"queue-run"},requestedCapabilities:fixedCaps});
adapter.start();assert.deepEqual(JSON.parse(adapter.takeCommands()[0]),queue.commands[1]);
const frames=[];
for(const r of rows.slice(1)){if(r.type==="queue_update"){assert.throws(()=>adapter.accept(r),/foreign-queued-work/);break;}
 adapter.accept(r);frames.push(...adapter.takeFrames());if(adapter.state()==="ready"){adapter.prompt(prompt);assert.deepEqual(JSON.parse(adapter.takeCommands()[0]),queue.commands[2]);}}
assert.equal(adapter.state(),"disconnected");assert.deepEqual(adapter.takeFrames(),[]);assert.deepEqual(frames,queue.frames);
const reader=new HarnessJsonlReader(),parsed=[];
for(const f of frames){const b=Buffer.from(JSON.stringify(f)+"\n");for(let n=0;n<b.length;n+=11)parsed.push(...reader.push(b.subarray(n,n+11)));}
reader.finish();const hello=parsed.shift();const host=new HarnessPreviewConnection({scope:hello.scope,transportId,capabilities:fixedCaps,consent:true,expiresAt:100},()=>1);
host.handshake(hello,transportId);host.registerVerifiedSession(ref,"host-launched",timestamp);
for(const frame of parsed){if(frame.type==="event"){assert.equal(host.accept(frame,transportId),"accepted");if(frame.kind==="run.started")host.authorizeIntent(ref,"sendMessage",frame.runId,"pi-fixture-2",true,sha(prompt));}
 else assert.equal(host.acceptReceipt(frame,transportId),"accepted");}
assert.equal(host.read(ref).session.state,"working");assert.ok(!frames.some(f=>f.kind==="run.ended"||f.operation==="cancelRun"));host.revoke();assert.equal(host.read(ref),null);assert.equal(host.accept(parsed.at(-1),transportId),"rejected");
console.log(JSON.stringify({sessionSwitchResume:true,actualCancelledSwitch:false,existingSessionAuthority:false,queueClearBeforeAbort:true,coreDeniedForeignQueue:true,coreQueueFrames:frames.length,coreCancellationReceipt:false,coreTerminal:false,externalInference:false,productionAuthority:false,sessionRaw:[session.first.rawStdoutSha256,session.second.rawStdoutSha256],queueRaw:queue.rawStdoutSha256},null,2));
