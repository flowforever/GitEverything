// Private neutral lifecycle correlation ledger. Offline, NOT a native grant,
// transport, provider dispatcher, public SDK export, or v1 wire extension.
const scopes=["adapterId","connectionId","accountId","repoId","worktreeId","generation"];
const bindingFields=[...scopes,"sessionId","transportId","runId"];
const caps=["switchSession","resumeSession","readQueue","clearQueue","cancelRun"];
const maximumRequests=256,maximumDrafts=32;
const require=(condition,code)=>{if(!condition)throw Error("harness-lifecycle:"+code);};
function exact(value,fields){
 require(value!==null&&typeof value==="object"&&!Array.isArray(value)&&
  [Object.prototype,null].includes(Object.getPrototypeOf(value))&&
  Reflect.ownKeys(value).length===fields.length&&fields.every(k=>{
   const d=Object.getOwnPropertyDescriptor(value,k);return d&&Object.hasOwn(d,"value")&&d.enumerable;
  }),"invalid-fields");
}
function list(value,limit){
 require(Array.isArray(value)&&Object.getPrototypeOf(value)===Array.prototype&&value.length<=limit&&Reflect.ownKeys(value).length===value.length+1&&
  Array.from({length:value.length},(_,i)=>Object.getOwnPropertyDescriptor(value,String(i))).every(d=>d&&Object.hasOwn(d,"value")&&d.enumerable),"invalid-list");
 return value;
}
function id(value){require(typeof value==="string"&&/^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(value),"invalid-identity");return value;}
function sha(value){require(typeof value==="string"&&/^[0-9a-f]{64}$/.test(value),"invalid-digest");return value;}
function counter(value){require(Number.isSafeInteger(value)&&value>=0,"invalid-counter");return value;}
function binding(value){
 exact(value,bindingFields);
 const normalized={};for(const key of bindingFields)normalized[key]=key==="runId"&&value[key]===null?null:id(value[key]);
 return normalized;
}
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const sameScope=(a,b)=>scopes.filter(k=>k!=="generation").every(k=>a[k]===b[k]);
const copy=value=>Object.freeze(Array.isArray(value)?value.map(copy):value&&typeof value==="object"?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,copy(v)])):value);
function draft(value){
 exact(value,["draftId","kind","draftSha256"]);
 require(["steer","followUp"].includes(value.kind),"invalid-draft-kind");
 return {draftId:id(value.draftId),kind:value.kind,draftSha256:sha(value.draftSha256)};
}
function queue(value){
 exact(value,["revision","entries"]);
 const entries=list(value.entries,maximumDrafts).map(draft);
 require(new Set(entries.map(e=>e.draftId)).size===entries.length,"duplicate-draft");
 // Pi separates steering/follow-up. Preserve exact category/order; never
 // identify draft ownership by text, hash alone, or provider-assigned IDs.
 return {revision:counter(value.revision),entries};
}
function target(value,current){
 exact(value,["operation","binding","retainedHistorySha256"]);
 require(["switchSession","resumeSession"].includes(value.operation),"invalid-session-operation");
 const next=binding(value.binding);
 require(current.runId===null&&next.runId===null&&sameScope(next,current)&&next.generation!==current.generation&&next.transportId!==current.transportId,"session-retirement-required");
 require(value.operation==="switchSession"?next.sessionId!==current.sessionId:next.sessionId===current.sessionId,"session-operation-mismatch");
 return {operation:value.operation,binding:next,retainedHistorySha256:sha(value.retainedHistorySha256)};
}
function grantShape(value){
 exact(value,["grantId","binding","capabilities","expiresAt","retainedHistorySha256","sessionTarget","queue"]);
 const current=binding(value.binding);
 const capabilities=list(value.capabilities,caps.length).map(c=>{require(caps.includes(c),"capability-unsupported");return c;});
 require(new Set(capabilities).size===capabilities.length,"duplicate-capability");
 const sessionTarget=value.sessionTarget===null?null:target(value.sessionTarget,current);
 const currentQueue=value.queue===null?null:queue(value.queue);
 require(current.runId===null?currentQueue===null:sessionTarget===null,"grant-state-mismatch");
 require(sessionTarget===null||capabilities.includes(sessionTarget.operation),"session-capability-denied");
 // Queue and cancellation are a distinct, explicitly scoped grant. Neither
 // old v1 send/steer capabilities nor adapter declarations imply ownership.
 require(currentQueue===null||capabilities.includes("readQueue"),"queue-read-capability-denied");
 return {grantId:id(value.grantId),binding:current,capabilities,expiresAt:counter(value.expiresAt),
   retainedHistorySha256:sha(value.retainedHistorySha256),sessionTarget,queue:currentQueue};
}
/**
 * Host-only offline correlation contract. Input is a test/host-created DTO;
 * it does not certify the native approval, retained file, queue ownership,
 * or identity. Only a future independent native resolver may supply those.
 * Observations must already be normalized from the separately authenticated
 * transport by that host; raw provider records never satisfy this API.
 */
export function createHarnessLifecycleReference(hostGrant,now){
 require(typeof now==="function","clock-required");
 const grant=grantShape(hostGrant);
 let clock=-1,phase=grant.binding.runId===null?"idle":"working",pending=null,targetUsed=false,queueVerified=false;
 let currentQueue=grant.queue,cancelRequestId=null,closedReason=null,terminal=null,settledOutcome=null;
 const seen=new Set();
 function close(reason){phase="revoked";closedReason=reason;pending=null;currentQueue=null;queueVerified=false;terminal=null;settledOutcome=null;}
 function checkLive(){
  const current=counter(now());require(current>=clock,"clock-regressed");clock=current;
  require(["idle","working","cancelAcknowledged"].includes(phase)&&current<grant.expiresAt,"expired-or-retired");
 }
 function guarded(call){
  try{checkLive();return call();}
  catch(error){if(phase!=="retired"&&phase!=="terminal")close(error instanceof Error?error.message:"invalid");throw error;}
 }
 function context(value,fields){
  exact(value,fields);
  require(id(value.grantId)===grant.grantId&&same(binding(value.binding),grant.binding),"foreign-grant-or-binding");
  return id(value.requestId);
 }
 function operation(op){require(caps.includes(op)&&grant.capabilities.includes(op),"capability-denied");return op;}
 function ensureRun(){require(phase==="working"&&grant.binding.runId!==null&&currentQueue!==null,"run-queue-unavailable");}
 return Object.freeze({
  request(value){return guarded(()=>{
   const requestId=context(value,["grantId","binding","requestId","operation","input"]),op=operation(value.operation);
   require(pending===null&&!seen.has(requestId)&&seen.size<maximumRequests,"pending-replay-or-limit");
   let input;
   if(op==="resumeSession"||op==="switchSession"){
    require(phase==="idle"&&!targetUsed&&grant.sessionTarget?.operation===op,"session-not-authorized");
    input=target(value.input,grant.binding);require(same(input,grant.sessionTarget),"foreign-session-target");targetUsed=true;
   }else{
    ensureRun();exact(value.input,["queueRevision"]);
    require(counter(value.input.queueRevision)===currentQueue.revision,"stale-queue-revision");
    if(op==="clearQueue")require(queueVerified&&currentQueue.entries.length>0&&currentQueue.revision<Number.MAX_SAFE_INTEGER,"unverified-or-empty-queue");
    if(op==="cancelRun"){require(queueVerified&&currentQueue.entries.length===0,"clear-verified-queue-before-cancel");cancelRequestId=requestId;}
    input={queueRevision:currentQueue.revision};
   }
   seen.add(requestId);pending={requestId,operation:op,input};
   return copy({grantId:grant.grantId,binding:grant.binding,...pending});
  });},
  acceptHostObservation(value){return guarded(()=>{
   const requestId=context(value,["grantId","binding","requestId","operation","result"]),op=operation(value.operation);
   require(pending?.requestId===requestId&&pending.operation===op,"unsolicited-stale-or-foreign-receipt");
   const result=value.result;let receipt;
   if(op==="switchSession"||op==="resumeSession"){
    exact(result,["outcome","observedBinding","retainedHistorySha256"]);
    const observed=binding(result.observedBinding),digest=sha(result.retainedHistorySha256);
    require(["switched","cancelled"].includes(result.outcome),"invalid-switch-result");
    if(result.outcome==="cancelled"){
     require(same(observed,grant.binding)&&digest===grant.retainedHistorySha256,"cancelled-switch-rebound");
    }else{
     require(same(observed,grant.sessionTarget.binding)&&digest===grant.sessionTarget.retainedHistorySha256,"switched-target-mismatch");
     // Old authority is consumed. Only a new native grant could authorize the
     // successor. No current session mutation, carryover or implicit rebind.
     phase="retired";
    }
    receipt={outcome:result.outcome,observedBinding:observed,retainedHistorySha256:digest,successorAuthorized:false};
   }else if(op==="readQueue"){
    ensureRun();const observed=queue(result);
    require(same(observed,currentQueue),"foreign-or-mutated-queue");queueVerified=true;
    receipt=observed;
   }else if(op==="clearQueue"){
    ensureRun();exact(result,["removed","queue"]);
    const removed=list(result.removed,maximumDrafts).map(draft),after=queue(result.queue);
    require(queueVerified&&same(removed,currentQueue.entries)&&after.revision===currentQueue.revision+1&&after.entries.length===0,"clear-not-exact");
    currentQueue=after;queueVerified=true;
    receipt={removed,queue:after,draftReplayAuthorized:false};
   }else{
    ensureRun();exact(result,["acknowledged"]);
    require(result.acknowledged===true&&queueVerified&&currentQueue.entries.length===0,"cancel-not-acknowledged");
    phase="cancelAcknowledged";require(cancelRequestId===requestId,"foreign-cancel-ack");
    receipt={acknowledged:true,terminal:false};
   }
   pending=null;
   return copy({grantId:grant.grantId,binding:grant.binding,requestId,operation:op,result:receipt});
  });},
  acceptHostSettlement(value){return guarded(()=>{
   const requestId=context(value,["grantId","binding","requestId","outcome"]);
   // Official Pi can settle before the abort RPC responds. The candidate
   // stays private and cannot publish a terminal until a correlated ack
   // AND independent final same-session idle/empty-queue observation.
   require((phase==="working"&&pending?.operation==="cancelRun"||phase==="cancelAcknowledged"&&pending===null)&&
    grant.binding.runId!==null&&requestId===cancelRequestId&&settledOutcome===null&&
    ["completed","failed","cancelled"].includes(value.outcome),"settlement-not-correlated");
   settledOutcome=value.outcome;
   return copy({grantId:grant.grantId,binding:grant.binding,requestId,settled:true,terminalPublished:false});
  });},
  confirmHostIdle(value){return guarded(()=>{
   const requestId=context(value,["grantId","binding","requestId","observedBinding","queueRevision","queueEmpty"]);
   const observed=binding(value.observedBinding);
   require(phase==="cancelAcknowledged"&&pending===null&&requestId===cancelRequestId&&settledOutcome!==null&&
     same(observed,{...grant.binding,runId:null})&&
     queueVerified&&currentQueue.entries.length===0&&counter(value.queueRevision)===currentQueue.revision&&value.queueEmpty===true,"idle-or-terminal-not-confirmed");
   terminal=settledOutcome;settledOutcome=null;phase="terminal";currentQueue=null;queueVerified=false;
   return copy({grantId:grant.grantId,binding:grant.binding,requestId,outcome:terminal});
  });},
  read(){
   // Retired/terminal receipts are immutable outcomes, not continuing grants.
   if(phase==="retired"||phase==="terminal")return copy({phase,terminal,successorAuthorized:false});
   if(phase!=="revoked"){try{checkLive();}catch(error){close(error.message);}}
   return phase==="revoked"?copy({phase,reason:closedReason,successorAuthorized:false}):
    copy({phase,binding:grant.binding,pending:pending?.requestId??null,queue:queueVerified?currentQueue:null,terminal:null,successorAuthorized:false});
  },
  revoke(){close("revoked");},
 });
}
