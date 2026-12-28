// Pi v1.12.0 RPC subset, offline synthetic reference ONLY.
// No real provider, process launch, credential, network or native authority.
import {createHash} from "node:crypto";
import {assertUniqueKeys} from "./index.mjs";
import {createHarnessReference,HARNESS_CAPABILITIES} from "./harness-reference.mjs";
export const PI_RPC_REFERENCE_VERSION="1.12.0";
export const PI_RPC_REFERENCE_COMMIT="145f6b3a1f9239e82e587ad60a17290227ae1b55";
export const PI_RPC_REFERENCE_SCOPE="synthetic-pi-rpc-fixture-v1";
// startSession is an optional declaration for the independently host-launched
// fresh synthetic fixture only; it never creates a real Pi session.
const CAPS=["startSession","subscribeEvents","sendMessage","cancelRun"];
const MAX_FRAME=65536,MAX_TOTAL=4*1024*1024;
const check=(v,reason)=>{if(!v)throw Error("pi-rpc-reference:"+reason);};
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=v=>typeof v==="string"&&/^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(v);
const text=(v,max)=>typeof v==="string"&&v.isWellFormed()&&!v.includes("\0")&&Buffer.byteLength(v)<=max;
const sha=v=>createHash("sha256").update(v).digest("hex");

/** Strict byte stream framing. Optional CR immediately before LF is permitted
 * by Pi. Unicode U+2028/U+2029 inside JSON are not separators. No stderr. */
export function createPiRpcReferenceDecoder(accept){
  check(typeof accept==="function","decoder");
  let pending=Buffer.alloc(0),total=0,closed=false;
  return Object.freeze({
    push(chunk){
      try{
      check(!closed&&Buffer.isBuffer(chunk)&&chunk.length<=MAX_TOTAL-total,"stream-limit");
      total+=chunk.length;
      let start=0;
      while(start<chunk.length){
        const newline=chunk.indexOf(10,start),end=newline<0?chunk.length:newline,part=chunk.subarray(start,end);
        check(pending.length+part.length<=MAX_FRAME+1,"frame-limit");
        pending=Buffer.concat([pending,part]);
        if(newline<0)break;
        let line=pending;pending=Buffer.alloc(0);start=newline+1;
        if(line.at(-1)===13)line=line.subarray(0,-1);
        check(line.length>0&&line.length<=MAX_FRAME&&!line.includes(13),"line-framing");
        const raw=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(line);
        assertUniqueKeys(raw);const obj=JSON.parse(raw);
        check(obj&&typeof obj==="object"&&!Array.isArray(obj),"record-object");
        accept(obj);
      }
      }catch(error){closed=true;pending=Buffer.alloc(0);throw error;}
    },
    end(){const ok=!closed&&pending.length===0;closed=true;pending=Buffer.alloc(0);check(ok,"truncated-or-closed-stream");},
  });
}
const codec=cmd=>Buffer.from(JSON.stringify(cmd)+"\n","utf8");
/** The actual Pi RPC transport emits this uncorrelated event even when an
 * idle client's clear_queue returns empty. It conveys neither authority nor
 * run/session state. Only an exact empty record is benign. */
export function assertPiRpcEmptyQueueUpdate(record){
  check(exact(record,["type","steering","followUp"])&&record.type==="queue_update"&&Array.isArray(record.steering)&&record.steering.length===0&&Array.isArray(record.followUp)&&record.followUp.length===0,"foreign-queued-work");
}
/** Shared state oracle for the synthetic reference and idle actual-process
 * interoperability test. An idle response is not a completed run. */
export function assertPiRpcIdleState(data,sessionId){
  check(id(sessionId)&&data&&typeof data==="object"&&data.sessionId===sessionId&&data.isStreaming===false&&data.isCompacting===false&&data.pendingMessageCount===0,"foreign-session-or-not-idle");
}

/** Create one dedicated run on an already isolated synthetic fixture stream.
 * The supplied context is synthetic, not proof of a host checkout/account.
 * Pi events have no command/session ID; never multiplex or reattach. */
export function createPiRpcReference({scope,version,sourceCommit,binding,requestedCapabilities}){
  check(scope===PI_RPC_REFERENCE_SCOPE&&version===PI_RPC_REFERENCE_VERSION&&sourceCommit===PI_RPC_REFERENCE_COMMIT,"unsupported-or-unverified-provider");
  check(Array.isArray(requestedCapabilities)&&requestedCapabilities.includes("subscribeEvents")&&requestedCapabilities.includes("sendMessage")&&JSON.stringify(requestedCapabilities)===JSON.stringify(CAPS.filter(c=>requestedCapabilities.includes(c))),"capability-subset");
  requestedCapabilities=Object.freeze([...requestedCapabilities]);
  const target=structuredClone(binding),sessionId=target.ref?.sessionId;
  check(id(sessionId),"synthetic-session");
  const core=createHarnessReference(target,requestedCapabilities);
  const commands=[],frames=[],pending=new Map();
  // Unsolicited queued text is never trusted as a request; it can only be
  // recovered once by the owner of this exact reference connection.
  let recoveredDrafts=null;
  let seq=0,clock=0,phase="created",promptAck=false,agentStarted=false,agentEnded=false,settled=false,abortAck=false,cancelRequested=false;
  let promptId,abortId,cancelId,assistantStarted=false,assistantEnded=false,stopReason=null,requestHash,turnStarted=false,turnEnded=false,userStarted=false,userEnded=false,turnCount=0,streamBytes=0,assistantDigest=null,systemDigest=null,systemEnded=false,userDigest=null;
  const blocks=[],calls=new Map(),turnCalls=new Map(),messageDigests=[],toolResults=new Map();
  const object=v=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
  function canonical(v){if(Array.isArray(v))return v.map(canonical);if(object(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
  const digest=v=>sha(JSON.stringify(canonical(v)));
  const toolDigest=m=>digest({content:m.content??[],details:m.details??null,isError:m.isError});
  const exactUserText=m=>{
    if(typeof m.content==="string")return m.content;
    if(Array.isArray(m.content)&&m.content.length===1&&exact(m.content[0],["type","text"])&&m.content[0].type==="text"&&text(m.content[0].text,4096))return m.content[0].text;
    return null;
  };
  const systemMessage=m=>exact(m,["role","content","sections","timestamp","toolsAdded"])&&m.role==="system"&&text(m.content,32768)&&object(m.sections)&&Object.keys(m.sections).length<=32&&Object.values(m.sections).every(v=>text(v,32768))&&Number.isSafeInteger(m.timestamp)&&m.timestamp>=0&&Array.isArray(m.toolsAdded)&&m.toolsAdded.length<=64&&m.toolsAdded.every(t=>object(t)&&id(t.name));
  const remainingTool=()=>[...turnCalls.values()].every(c=>c.state==="ended"&&toolResults.get(c.id)?.ended===true);
  function newTurn(){
    check(++turnCount<=8,"turn-limit");blocks.length=0;turnCalls.clear();toolResults.clear();
    assistantStarted=false;assistantEnded=false;assistantDigest=null;stopReason=null;turnStarted=true;turnEnded=false;
  }
  const capabilities=Object.freeze(Object.fromEntries(HARNESS_CAPABILITIES.map(c=>[c,requestedCapabilities.includes(c)?"synthetic-reference-only":"unsupported"])));
  function command(type,extra={}){
    check(pending.size<3&&seq<8,"command-limit");
    const key="pi-fixture-"+(++seq);
    const record={id:key,type,...extra};pending.set(key,type);commands.push(codec(record));return key;
  }
  function event(kind,payload){
    frames.push(core.event(target,{kind,payload,observedAt:new Date(Date.UTC(2026,0,1,0,0,0,++clock)).toISOString()}));
  }
  function receipt(requestId,operation,state){frames.push(core.receipt(target,{requestId,operation,state}));}
  function requireActive(){check(phase==="working"||phase==="cancelling","run-inactive");}
  function idle(data){
    assertPiRpcIdleState(data,sessionId);
  }
  function finalAssistant(m){return m&&m.role==="assistant"&&digest(m)===assistantDigest;}
  function finalMessage(m){
    check(m&&m.role==="assistant"&&Array.isArray(m.content)&&m.content.length===blocks.length&&blocks.length>0&&["stop","error","aborted","toolUse"].includes(m.stopReason),"assistant-final-message");
    for(const [i,b] of blocks.entries()){
      const part=m.content[i];check(b.closed,"unfinished-content-block");
      if(b.kind==="text")check(part?.type==="text"&&part.text===b.text,"text-final-mismatch");
      else check(part?.type==="toolCall"&&part.id===b.id&&part.name===b.name&&object(part.arguments)&&digest(part.arguments)===b.argumentsHash,"tool-final-mismatch");
    }
    check(m.stopReason==="toolUse"?turnCalls.size>0:turnCalls.size===0,"tool-stop-reason");
  }
  function rejected(){phase="disconnected";pending.clear();commands.length=0;frames.length=0;core.revoke();}
  function maybeFinalCheck(){
    // Wait for authoritative run boundary and both relevant responses. An
    // abort ack or agent_end alone is deliberately nonterminal.
    if(settled&&promptAck&&(!cancelRequested||abortAck)&&phase!=="verifying"){
      check(agentEnded&&assistantEnded&&turnEnded,"missing-ordered-terminal-evidence");
      phase="verifying";command("get_state");
    }
  }
  function response(record){
    check(record.type==="response"&&id(record.id)&&pending.get(record.id)===record.command&&record.success===true,"foreign-failed-or-duplicate-response");
    const type=pending.get(record.id);
    check(exact(record,type==="abort"?["id","type","command","success"]:["id","type","command","success","data"]),"response-fields");
    pending.delete(record.id);
    if(type==="get_state"){
      idle(record.data);
      if(phase==="probing"){if(requestedCapabilities.includes("startSession"))check(record.data.messageCount===0&&!Object.hasOwn(record.data,"sessionFile"),"not-fresh-host-launched-session");phase="ready";frames.push(core.hello());}
      else if(phase==="verifying"){
        check(pending.size===0&&settled&&promptAck&&(!cancelRequested||abortAck),"terminal-pending");
        if(requestedCapabilities.includes("startSession"))check(record.data.messageCount===messageDigests.length&&!Object.hasOwn(record.data,"sessionFile"),"final-session-message-count");
        const outcome=cancelRequested?"cancelled":stopReason==="error"?"failed":"completed";
        event("run.ended",{state:outcome});phase=outcome;
      }else throw Error("pi-rpc-reference:unexpected-state-response");
    }else if(type==="prompt"){
      requireActive();check(record.id===promptId&&!promptAck&&exact(record.data,["disposition"])&&record.data.disposition==="started","nonexclusive-prompt");
      promptAck=true;
      if(agentStarted)receipt(promptId,"sendMessage","started");
      maybeFinalCheck();
    }else if(type==="clear_queue"){
      check(phase==="cancelling"&&exact(record.data,["steering","followUp"]),"queue-response");
      const {steering,followUp}=record.data;
      check(Array.isArray(steering)&&Array.isArray(followUp)&&steering.length+followUp.length<=32&&[...steering,...followUp].every(v=>text(v,4096))&&[...steering,...followUp].reduce((n,v)=>n+Buffer.byteLength(v),0)<=32768,"invalid-queue-response");
      // Pi has already removed these strings. Keep them quarantined for
      // a private manual recovery UI, never publish them as Core events,
      // resubmit them or mark cancellation complete. This reference has
      // no queue/steering authorization, so ownership is unproved.
      if(steering.length||followUp.length){
        recoveredDrafts={binding:structuredClone(target),steering:[...steering],followUp:[...followUp],status:"unverified-unsent"};
        throw Error("pi-rpc-reference:foreign-queued-work");
      }
      abortId=command("abort");
    }else if(type==="abort"){
      check(phase==="cancelling"&&record.id===abortId&&!abortAck,"unexpected-abort-ack");
      abortAck=true;receipt(cancelId,"cancelRun","handled");maybeFinalCheck();
    }else throw Error("pi-rpc-reference:unknown-response");
  }
  function observe(r){
    requireActive();check(!settled,"late-event");
    if(r.type==="agent_start"){
      check(exact(r,["type"])&&!agentStarted,"unexpected-agent-start");agentStarted=true;event("run.started",{});
      core.registerRequest(target,{operation:"sendMessage",requestId:promptId,draftSha256:requestHash});
      if(promptAck)receipt(promptId,"sendMessage","started");
      return;
    }
    check(agentStarted&&!agentEnded,"event-outside-run");
    switch(r.type){
      case "turn_start":
        check(exact(r,["type"])&&(!turnStarted||(turnEnded&&stopReason==="toolUse"&&!cancelRequested)),"turn-order");newTurn();break;
      case "message_start":{
        check(exact(r,["type","message"])&&turnStarted&&r.message&&typeof r.message==="object","message-start");
        if(r.message.role==="system"){
          check(turnCount===1&&!systemDigest&&!systemEnded&&!userStarted&&!assistantStarted&&systemMessage(r.message),"foreign-system-message");
          systemDigest=digest(r.message);break;
        }
        if(r.message.role==="user"){const value=exactUserText(r.message);check(!userStarted&&!userEnded&&!assistantStarted&&(!systemDigest||systemEnded)&&text(value,4096)&&sha(value)===requestHash,"foreign-user-message");userStarted=true;userDigest=digest(r.message);break;}
        if(r.message.role==="toolResult"){
          const call=turnCalls.get(r.message.toolCallId);
          check(assistantEnded&&!turnEnded&&call?.state==="ended"&&r.message.toolName===call.name&&typeof r.message.isError==="boolean"&&toolDigest(r.message)===call.resultHash&&!toolResults.has(call.id),"tool-result-start");
          toolResults.set(call.id,{hash:digest(r.message),ended:false});break;
        }
        check(r.message.role==="assistant"&&userEnded&&!assistantStarted&&!assistantEnded,"assistant-start");assistantStarted=true;break;
      }
      case "message_update":{
        check(exact(r,["type","usage","assistantMessageEvent"])&&assistantStarted&&!assistantEnded,"message-update");
        const u=r.assistantMessageEvent;
        check(u&&Number.isSafeInteger(u.contentIndex)&&u.contentIndex>=0&&u.contentIndex<64,"content-index");
        const block=blocks[u.contentIndex];
        if(u.type==="text_start"){check(exact(u,["type","contentIndex"])&&u.contentIndex===blocks.length,"text-start");blocks.push({kind:"text",text:"",closed:false});}
        else if(u.type==="text_delta"){
          check(exact(u,["type","contentIndex","delta"])&&block?.kind==="text"&&!block.closed&&text(u.delta,32768)&&u.delta.length>0&&streamBytes+Buffer.byteLength(u.delta)<=65536,"delta");
          block.text+=u.delta;streamBytes+=Buffer.byteLength(u.delta);event("message.delta",{text:u.delta});
        }else if(u.type==="text_end"){check(exact(u,["type","contentIndex","content"])&&block?.kind==="text"&&!block.closed&&u.content===block.text,"text-reconciliation");block.closed=true;}
        else if(u.type==="toolcall_start"){
          check(exact(u,["type","contentIndex","id","toolName"])&&u.contentIndex===blocks.length&&id(u.id)&&id(u.toolName)&&!calls.has(u.id)&&calls.size<64,"toolcall-start");
          const call={kind:"tool",id:u.id,name:u.toolName,raw:"",closed:false,state:"declared"};blocks.push(call);calls.set(call.id,call);turnCalls.set(call.id,call);
        }else if(u.type==="toolcall_delta"){
          check(exact(u,["type","contentIndex","delta"])&&block?.kind==="tool"&&!block.closed&&text(u.delta,16384)&&Buffer.byteLength(block.raw)+Buffer.byteLength(u.delta)<=16384,"toolcall-delta");block.raw+=u.delta;
        }else if(u.type==="toolcall_end"){
          const t=u.toolCall;check(exact(u,["type","contentIndex","toolCall"])&&block?.kind==="tool"&&!block.closed&&object(t)&&t.type==="toolCall"&&t.id===block.id&&t.name===block.name&&object(t.arguments)&&!Object.hasOwn(t,"argumentsError"),"toolcall-end");
          assertUniqueKeys(block.raw);const args=JSON.parse(block.raw);check(object(args)&&digest(args)===digest(t.arguments),"toolcall-arguments-reconcile");
          block.argumentsHash=digest(t.arguments);block.raw="";block.closed=true;
        }else throw Error("pi-rpc-reference:unsupported-content");
        break;
      }
      case "message_end":{
        check(exact(r,["type","message"])&&r.message&&typeof r.message==="object","message-end");
        if(r.message.role==="system"){
          check(systemDigest&&!systemEnded&&!userStarted&&systemMessage(r.message)&&digest(r.message)===systemDigest,"foreign-system-end");systemEnded=true;messageDigests.push(systemDigest);break;
        }
        if(r.message.role==="user"){const value=exactUserText(r.message);check(userStarted&&!userEnded&&!assistantStarted&&text(value,4096)&&sha(value)===requestHash&&digest(r.message)===userDigest,"foreign-user-end");userEnded=true;messageDigests.push(userDigest);break;}
        if(r.message.role==="toolResult"){
          const result=toolResults.get(r.message.toolCallId);check(result&&!result.ended&&result.hash===digest(r.message),"tool-result-end");result.ended=true;messageDigests.push(result.hash);break;
        }
        check(assistantStarted&&!assistantEnded,"assistant-final-order");finalMessage(r.message);
        assistantEnded=true;stopReason=r.message.stopReason;assistantDigest=digest(r.message);messageDigests.push(assistantDigest);break;
      }
      case "tool_execution_start":
      case "tool_execution_update":
      case "tool_execution_end":{
        const c=turnCalls.get(r.toolCallId),base=["type","toolCallId","toolName"];
        check(assistantEnded&&!turnEnded&&stopReason==="toolUse"&&c?.closed&&r.toolName===c.name,"foreign-tool");
        if(r.type==="tool_execution_start"){
          check(exact(r,[...base,"args"])&&c.state==="declared"&&object(r.args)&&digest(r.args)===c.argumentsHash,"tool-execution-start");
          c.state="running";event("tool.start",{toolId:c.id,category:c.name});
        }else if(r.type==="tool_execution_update"){
          check(exact(r,[...base,"args","partialResult"])&&c.state==="running"&&object(r.args)&&digest(r.args)===c.argumentsHash&&object(r.partialResult),"tool-execution-update");
          event("tool.progress",{toolId:c.id,category:c.name});
        }else{
          check((exact(r,[...base,"result","isError"])||exact(r,[...base,"result","isError","durationMs"]))&&c.state==="running"&&object(r.result)&&typeof r.isError==="boolean"&&(!Object.hasOwn(r,"durationMs")||(Number.isFinite(r.durationMs)&&r.durationMs>=0)),"tool-execution-end");
          c.resultHash=toolDigest({...r.result,isError:r.isError});c.state="ended";
          event("tool.end",{toolId:c.id,category:c.name});if(r.isError)event("error",{code:"pi-tool-failed"});
        }
        break;
      }
      case "turn_end":{
        check(exact(r,["type","message","toolResults"])&&assistantEnded&&!turnEnded&&finalAssistant(r.message)&&Array.isArray(r.toolResults)&&remainingTool()&&r.toolResults.length===toolResults.size,"turn-end");
        const ids=new Set();for(const m of r.toolResults){const t=toolResults.get(m.toolCallId);check(t?.ended&&t.hash===digest(m)&&!ids.has(m.toolCallId),"tool-result-turn-mismatch");ids.add(m.toolCallId);}
        turnEnded=true;break;
      }
      case "queue_update":
        assertPiRpcEmptyQueueUpdate(r);break;
      case "agent_end":
        check(exact(r,["type","messages","willRetry"])&&turnEnded&&stopReason!=="toolUse"&&Array.isArray(r.messages)&&r.messages.length>0&&r.willRetry===false,"agent-end-or-retry");
        const actual=r.messages.map(digest),expected=messageDigests;
        check(JSON.stringify(actual)===JSON.stringify(expected)||(!systemDigest&&JSON.stringify(actual)===JSON.stringify(expected.slice(1))),"agent-end-message-reconciliation");
        agentEnded=true;break;
      default: throw Error("pi-rpc-reference:unsupported-event");
    }
  }
  return Object.freeze({
    capabilities,scope:PI_RPC_REFERENCE_SCOPE,providerInteropVerified:false,nativeAuthority:false,releaseEligible:false,
    start(){check(phase==="created","already-started");phase="probing";command("get_state");},
    prompt(message){
      check(phase==="ready"&&text(message,4096)&&message.length>0&&!message.trimStart().startsWith("/"),"prompt-context");
      phase="working";requestHash=sha(message);promptId=command("prompt",{message});
    },
    cancel(){
      check(requestedCapabilities.includes("cancelRun")&&phase==="working"&&agentStarted&&promptAck&&!agentEnded,"cancel-unsupported-or-inactive");
      phase="cancelling";cancelRequested=true;cancelId="cancel-"+promptId;
      core.registerRequest(target,{operation:"cancelRun",requestId:cancelId,draftSha256:null});
      command("clear_queue");
    },
    accept(r){
      try{
        check(r&&typeof r==="object"&&!Array.isArray(r)&&Buffer.byteLength(JSON.stringify(r))<=MAX_FRAME,"record");
        if(r.type==="response")response(r);
        else if(r.type==="queue_update"&&["probing","ready","verifying"].includes(phase)){
          // No Core frame, request receipt or phase/binding mutation.
          assertPiRpcEmptyQueueUpdate(r);
        }
        else if(r.type==="agent_settled"){
          requireActive();check(exact(r,["type","aborted"])&&agentEnded&&!settled&&typeof r.aborted==="boolean"&&r.aborted===cancelRequested&&(cancelRequested?stopReason==="aborted":stopReason!=="aborted"),"settlement-mismatch");
          settled=true;maybeFinalCheck();
        }else observe(r);
      }catch(error){rejected();throw error;}
    },
    takeCommands(){return commands.splice(0);},
    takeFrames(){return frames.splice(0);},
    takeRecoveredDrafts(){const value=recoveredDrafts;recoveredDrafts=null;return value;},
    state(){return phase;},
    disconnect(){if(!["completed","failed","cancelled"].includes(phase))rejected();},
  });
}
