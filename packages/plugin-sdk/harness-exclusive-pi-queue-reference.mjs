// Private offline Pi 1.12.0 exclusive-transport correlation reference.
// No process, IPC, native grant, real sender, public SDK or v1 integration.
import {createHash} from "node:crypto";
import {createHarnessLifecycleReference} from "./harness-lifecycle-reference.mjs";
const names=["adapterId","connectionId","accountId","repoId","worktreeId","generation","sessionId","transportId","runId"];
const capabilities=["steerActiveRun","queueFollowUp","readQueue"];
const require=(condition,code)=>{if(!condition)throw Error("exclusive-pi-queue:"+code);};
const maxDrafts=32,maxBytes=32768,maxQueries=256;
const officialCliSha256="e79626f2dd6f94aa45d30f3fa63cd84319a6eefcd150b353cfaf274366926774";
function exact(value,fields){
 require(value!==null&&typeof value==="object"&&!Array.isArray(value)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(value))&&Reflect.ownKeys(value).length===fields.length&&
  fields.every(k=>{const d=Object.getOwnPropertyDescriptor(value,k);return d&&Object.hasOwn(d,"value")&&d.enumerable;}),"invalid-fields");
}
function list(value,limit){
 require(Array.isArray(value)&&Object.getPrototypeOf(value)===Array.prototype&&value.length<=limit&&Reflect.ownKeys(value).length===value.length+1&&
  Array.from({length:value.length},(_,i)=>Object.getOwnPropertyDescriptor(value,String(i))).every(d=>d&&Object.hasOwn(d,"value")&&d.enumerable),"invalid-list");
 return value;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const copy=value=>Object.freeze(Array.isArray(value)?value.map(copy):value&&typeof value==="object"?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,copy(v)])):value);
function id(value){require(typeof value==="string"&&/^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(value),"invalid-identity");return value;}
function digest(value){require(typeof value==="string"&&/^[0-9a-f]{64}$/.test(value),"invalid-digest");return value;}
function counter(value){require(Number.isSafeInteger(value)&&value>=0,"invalid-counter");return value;}
function draftText(value){
 require(typeof value==="string"&&value.isWellFormed()&&value.trim().length>0&&!value.trimStart().startsWith("/")&&
   !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)&&Buffer.byteLength(value,"utf8")<=4096,"invalid-draft");
 return value;
}
const sha=value=>createHash("sha256").update(value,"utf8").digest("hex");
function binding(value){exact(value,names);return Object.fromEntries(names.map(k=>[k,id(value[k])]));}
function channel(value){exact(value,["childId","binding"]);return {childId:id(value.childId),binding:binding(value.binding)};}
function startup(value,scope){
 exact(value,["sessionId","isStreaming","isCompacting","messageCount","pendingMessageCount","sessionFilePresent"]);
 require(id(value.sessionId)===scope.sessionId&&value.isStreaming===false&&value.isCompacting===false&&value.messageCount===0&&
  value.pendingMessageCount===0&&value.sessionFilePresent===false,"nonempty-or-existing-session");
}
function active(value,scope){
 exact(value,["sessionId","runId","isStreaming","isCompacting","pendingMessageCount","sessionFilePresent"]);
 require(id(value.sessionId)===scope.sessionId&&id(value.runId)===scope.runId&&value.isStreaming===true&&value.isCompacting===false&&
  value.pendingMessageCount===0&&value.sessionFilePresent===false,"nonexclusive-active-run");
}
function proofShape(value){
 exact(value,["protocol","origin","channel","executableSha256","privateChild","exclusiveWriter","externalWriterAbsent","ambientQueueSourcesAbsent","extensionsDisabled","startup","active"]);
 require(value.protocol==="pi-rpc-1.12.0"&&value.origin==="fresh-private-child"&&value.privateChild===true&&value.exclusiveWriter===true&&
   value.externalWriterAbsent===true&&value.ambientQueueSourcesAbsent===true&&value.extensionsDisabled===true,"unverified-exclusive-origin");
 const owner=channel(value.channel);startup(value.startup,owner.binding);active(value.active,owner.binding);
 require(digest(value.executableSha256)===officialCliSha256,"official-cli-digest-mismatch");
 return {channel:owner,executableSha256:officialCliSha256};
}
function grantShape(value,proof){
 exact(value,["grantId","channel","executableSha256","capabilities","expiresAt","retainedHistorySha256","approvedIntents"]);
 const owner=channel(value.channel);require(same(owner,proof.channel)&&digest(value.executableSha256)===proof.executableSha256,"foreign-grant");
 const caps=list(value.capabilities,capabilities.length).map(c=>{require(capabilities.includes(c),"capability-denied");return c;});
 require(new Set(caps).size===caps.length,"duplicate-capability");
 const intents=list(value.approvedIntents,maxDrafts).map(v=>{
  exact(v,["requestId","approvalId","capability","draftSha256"]);
  require(["steerActiveRun","queueFollowUp"].includes(v.capability)&&caps.includes(v.capability),"intent-capability-denied");
  return {requestId:id(v.requestId),approvalId:id(v.approvalId),capability:v.capability,draftSha256:digest(v.draftSha256)};
 });
 require(new Set(intents.map(i=>i.requestId)).size===intents.length&&new Set(intents.map(i=>i.approvalId)).size===intents.length,"duplicate-intent");
 return {grantId:id(value.grantId),channel:owner,capabilities:caps,expiresAt:counter(value.expiresAt),
  retainedHistorySha256:digest(value.retainedHistorySha256),approvedIntents:intents};
}
// Pi's two arrays have independent ordering. A single exact host roster is
// normalized steering first, then follow-up, without comparing text as IDs.
function ordered(entries){return [...entries.filter(e=>e.kind==="steer"),...entries.filter(e=>e.kind==="followUp")];}
function textRoster(entries){return {steering:entries.filter(e=>e.kind==="steer").map(e=>e.text),followUp:entries.filter(e=>e.kind==="followUp").map(e=>e.text)};}
function readRecord(value){
 exact(value,["type","steering","followUp"]);require(value.type==="queue_update","invalid-queue-observation");
 const steering=list(value.steering,maxDrafts).map(draftText),followUp=list(value.followUp,maxDrafts).map(draftText);
 require(steering.length+followUp.length<=maxDrafts&&[...steering,...followUp].reduce((n,t)=>n+Buffer.byteLength(t),0)<=maxBytes,"queue-bounds");
 return {steering,followUp};
}
function snapshot(revision,entries){return {revision,entries:entries.map(({draftId,kind,draftSha256})=>({draftId,kind,draftSha256}))};}
/**
 * Host-created offline DTO only. A real native host must independently prove
 * the fixed child, signed executable, private pipes and absent other writers/
 * queue sources. This module enforces one logical writer lease; a JavaScript
 * function cannot prove/maintain exclusive kernel handle ownership.
 */
export function createExclusivePiQueueReference(hostProof,hostGrant,now){
 require(typeof now==="function","clock-required");
 const proof=proofShape(hostProof),grant=grantShape(hostGrant,proof),owner=proof.channel;
 let claimed=false,phase="open",clock=-1,pending=null,revision=0,entries=[],reason=null;
 const consumed=new Set(),queries=new Set();
 function close(code){phase="revoked";reason=code;pending=null;entries=[];}
 function checkLive(){require(phase==="open","expired-or-revoked");const current=counter(now());require(current>=clock,"clock-regressed");clock=current;require(current<grant.expiresAt,"expired-or-revoked");}
 function guarded(fn){try{checkLive();return fn();}catch(error){const code=error instanceof Error&&/^exclusive-pi-queue:[a-z0-9-]+$/.test(error.message)?error.message:"exclusive-pi-queue:observation-denied";if(phase==="open")close(code);throw Error(code);}}
 function own(value){require(same(channel(value),owner),"foreign-channel");}
 function correlation(value,fields){exact(value,fields);require(id(value.grantId)===grant.grantId,"foreign-grant");own(value.channel);return id(value.requestId);}
 function finish(){
  if(!pending.ack||!pending.observed)return null;
  // Mint only after both the exact correlated response and complete current
  // roster are observed on the same private serialized transport.
  const {intent,text,kind}=pending;
  const draft={draftId:"draft-"+(revision+1),kind,draftSha256:intent.draftSha256,text};
  entries=ordered([...entries,draft]);revision++;
  const receipt=copy({grantId:grant.grantId,channel:owner,requestId:intent.requestId,approvalId:intent.approvalId,
   capability:intent.capability,draft:{draftId:draft.draftId,kind,draftSha256:draft.draftSha256},
   queueRevision:revision,disposition:"queued-observed",providerDeliveryGuaranteed:false,terminal:false});
  pending=null;return receipt;
 }
 return Object.freeze({
  claimWriter(observedChannel){return guarded(()=>{
   own(observedChannel);require(!claimed,"writer-already-claimed");claimed=true;
   return Object.freeze({
    // Only the affine logical writer receives raw command bytes. No generic
    // write or dispatch method, and no second packet for an owned intent.
    take(){return guarded(()=>{
     if(!pending||pending.sent)return null;
     pending.sent=true;
     return JSON.stringify({id:pending.intent.requestId,type:pending.command,message:pending.text})+"\n";
    });},
   });
  });},
  request(value){return guarded(()=>{
   const requestId=correlation(value,["grantId","channel","requestId","approvalId","capability","draftText"]);
   require(claimed&&!pending&&!consumed.has(requestId)&&!queries.has(requestId),"writer-pending-or-replayed");
   const approvalId=id(value.approvalId),intent=grant.approvedIntents.find(i=>i.requestId===requestId);
   const text=draftText(value.draftText);
   require(intent&&intent.approvalId===approvalId&&intent.capability===value.capability&&sha(text)===intent.draftSha256,"unapproved-draft");
   // Identical text can be indistinguishable on Pi's wire even if IDs differ.
   // Refuse ownership claims for repeated text/digest across the whole roster.
   require(entries.length<maxDrafts&&!entries.some(d=>d.text===text||d.draftSha256===intent.draftSha256)&&
     entries.reduce((n,d)=>n+Buffer.byteLength(d.text),0)+Buffer.byteLength(text)<=maxBytes,"ambiguous-or-bounded-draft");
   consumed.add(requestId);
   const kind=intent.capability==="steerActiveRun"?"steer":"followUp",command=kind==="steer"?"steer":"follow_up";
   pending={intent,text,kind,command,sent:false,ack:false,observed:false};
   return copy({grantId:grant.grantId,channel:owner,requestId,approvalId,capability:intent.capability,draftSha256:intent.draftSha256,queued:false});
  });},
  observe(observedChannel,record){return guarded(()=>{
   own(observedChannel);require(pending?.sent,"unsolicited-or-unsent-observation");
   require(record!==null&&typeof record==="object"&&!Array.isArray(record),"invalid-fields");
   // Access type via a data descriptor before parsing; do not trigger
   // getters on a purported wire object.
   const type=Object.getOwnPropertyDescriptor(record,"type");require(type&&Object.hasOwn(type,"value"),"invalid-fields");
   if(type.value==="queue_update"){
    require(!pending.observed,"duplicate-queue-observation");
    const roster=readRecord(record),expected=textRoster(ordered([...entries,{kind:pending.kind,text:pending.text}]));
    require(same(roster,expected),"foreign-or-autonomous-queue-mutation");pending.observed=true;
   }else{
    exact(record,["type","id","command","success","data"]);exact(record.data,["disposition"]);
    require(record.type==="response"&&record.id===pending.intent.requestId&&record.command===pending.command&&record.success===true&&record.data.disposition==="queued"&&!pending.ack,"foreign-or-rejected-queue-response");
    pending.ack=true;
   }
   return finish();
  });},
  readOwnedQueue(value){return guarded(()=>{
   const requestId=correlation(value,["grantId","channel","requestId"]);
   require(claimed&&!pending&&grant.capabilities.includes("readQueue")&&!consumed.has(requestId)&&!queries.has(requestId)&&
    !grant.approvedIntents.some(i=>i.requestId===requestId)&&queries.size<maxQueries,"queue-read-denied");
   queries.add(requestId);
   const known=snapshot(revision,entries);
   // Use the prior neutral read contract for this already observed local
   // snapshot, then immediately retire it. Never export a detached grant,
   // claim a fresh provider read, or authorize a subsequent destructive call.
   const lifecycle=createHarnessLifecycleReference({grantId:grant.grantId,binding:owner.binding,capabilities:["readQueue"],
    expiresAt:grant.expiresAt,retainedHistorySha256:grant.retainedHistorySha256,sessionTarget:null,queue:known},()=>clock);
   try{
    const target={grantId:grant.grantId,binding:owner.binding,requestId,operation:"readQueue"};
    lifecycle.request({...target,input:{queueRevision:revision}});
    const receipt=lifecycle.acceptHostObservation({...target,result:known});
    return copy({receipt,source:"owned-correlated-queue-snapshot",freshProviderRead:false,clearAuthorized:false,cancelAuthorized:false});
   }finally{lifecycle.revoke();}
  });},
  requestDestructive(value){return guarded(()=>{
   correlation(value,["grantId","channel","requestId","operation"]);
   require(["clearQueue","cancelRun"].includes(value.operation),"capability-denied");
   // Pi has no conditional clear at an expected revision and can
   // autonomously dequeue even on an exclusively written process.
   // No command, result, or permission to call abort is returned.
   require(false,"pi-atomic-clear-cancel-unsupported");
  });},
  read(){
   if(phase==="open"){try{checkLive();}catch(error){close(error instanceof Error&&/^exclusive-pi-queue:[a-z0-9-]+$/.test(error.message)?error.message:"exclusive-pi-queue:observation-denied");}}
   return phase==="revoked"?copy({phase,reason,clearAuthorized:false,cancelAuthorized:false}):
    copy({phase,writerClaimed:claimed,pending:pending?.intent.requestId??null,queueRevision:pending?null:revision,clearAuthorized:false,cancelAuthorized:false});
  },
  revoke(){close("exclusive-pi-queue:revoked");},
 });
}
