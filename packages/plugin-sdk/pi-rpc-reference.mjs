// Pi v1.12.0 RPC subset, offline synthetic reference ONLY.
// No real provider, process launch, credential, network or native authority.
import {createHash} from "node:crypto";
import {assertUniqueKeys} from "./index.mjs";
import {createHarnessReference,HARNESS_CAPABILITIES} from "./harness-reference.mjs";
export const PI_RPC_REFERENCE_VERSION="1.12.0";
export const PI_RPC_REFERENCE_COMMIT="145f6b3a1f9239e82e587ad60a17290227ae1b55";
export const PI_RPC_REFERENCE_SCOPE="synthetic-pi-rpc-fixture-v1";
const CAPS=["subscribeEvents","sendMessage","cancelRun"];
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
  let seq=0,clock=0,phase="created",promptAck=false,agentStarted=false,agentEnded=false,settled=false,abortAck=false,cancelRequested=false;
  let promptId,abortId,cancelId,streamText="",textOpened=false,textClosed=false,assistantStarted=false,assistantEnded=false,stopReason=null,requestHash,turnStarted=false,turnEnded=false,userStarted=false,userEnded=false;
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
    check(data&&typeof data==="object"&&data.sessionId===sessionId&&data.isStreaming===false&&data.isCompacting===false&&data.pendingMessageCount===0,"foreign-session-or-not-idle");
  }
  function finalAssistant(m){return m&&m.role==="assistant"&&Array.isArray(m.content)&&m.content.length===1&&m.content[0]?.type==="text"&&m.content[0].text===streamText&&m.stopReason===stopReason;}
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
      if(phase==="probing"){phase="ready";frames.push(core.hello());}
      else if(phase==="verifying"){
        check(pending.size===0&&settled&&promptAck&&(!cancelRequested||abortAck),"terminal-pending");
        const outcome=cancelRequested?"cancelled":stopReason==="error"?"failed":"completed";
        event("run.ended",{state:outcome});phase=outcome;
      }else throw Error("pi-rpc-reference:unexpected-state-response");
    }else if(type==="prompt"){
      requireActive();check(record.id===promptId&&!promptAck&&exact(record.data,["disposition"])&&record.data.disposition==="started","nonexclusive-prompt");
      promptAck=true;
      if(agentStarted)receipt(promptId,"sendMessage","started");
      maybeFinalCheck();
    }else if(type==="clear_queue"){
      check(phase==="cancelling"&&exact(record.data,["steering","followUp"])&&Array.isArray(record.data.steering)&&record.data.steering.length===0&&Array.isArray(record.data.followUp)&&record.data.followUp.length===0,"foreign-queued-work");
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
        check(exact(r,["type"])&&!turnStarted,"turn-order");turnStarted=true;break;
      case "message_start":{
        check(exact(r,["type","message"])&&turnStarted&&r.message&&typeof r.message==="object","message-start");
        if(r.message.role==="user"){check(!userStarted&&!userEnded&&!assistantStarted&&typeof r.message.content==="string"&&sha(r.message.content)===requestHash,"foreign-user-message");userStarted=true;break;}
        check(r.message.role==="assistant"&&userEnded&&!assistantStarted&&!assistantEnded,"assistant-start");assistantStarted=true;break;
      }
      case "message_update":{
        check(exact(r,["type","usage","assistantMessageEvent"])&&assistantStarted&&!assistantEnded,"message-update");
        const u=r.assistantMessageEvent;
        check(u&&u.contentIndex===0,"content-index");
        if(u.type==="text_start"){check(exact(u,["type","contentIndex"])&&!textOpened,"text-start");textOpened=true;}
        else if(u.type==="text_delta"){
          check(exact(u,["type","contentIndex","delta"])&&textOpened&&!textClosed&&text(u.delta,32768)&&u.delta.length>0&&Buffer.byteLength(streamText)+Buffer.byteLength(u.delta)<=65536,"delta");
          streamText+=u.delta;event("message.delta",{text:u.delta});
        }else if(u.type==="text_end"){check(exact(u,["type","contentIndex","content"])&&textOpened&&!textClosed&&u.content===streamText,"text-reconciliation");textClosed=true;}
        else throw Error("pi-rpc-reference:unsupported-content");
        break;
      }
      case "message_end":{
        check(exact(r,["type","message"])&&r.message&&typeof r.message==="object","message-end");
        if(r.message.role==="user"){check(userStarted&&!userEnded&&!assistantStarted&&typeof r.message.content==="string"&&sha(r.message.content)===requestHash,"foreign-user-end");userEnded=true;break;}
        check(r.message.role==="assistant"&&assistantStarted&&!assistantEnded&&Array.isArray(r.message.content)&&r.message.content.length===1&&r.message.content[0]?.type==="text"&&r.message.content[0].text===streamText&&textOpened&&textClosed&&["stop","error","aborted"].includes(r.message.stopReason),"assistant-final-message");
        assistantEnded=true;stopReason=r.message.stopReason;break;
      }
      case "turn_end":
        check(exact(r,["type","message","toolResults"])&&assistantEnded&&!turnEnded&&finalAssistant(r.message)&&Array.isArray(r.toolResults)&&r.toolResults.length===0,"turn-end");turnEnded=true;break;
      case "queue_update":
        check(exact(r,["type","steering","followUp"])&&Array.isArray(r.steering)&&r.steering.length===0&&Array.isArray(r.followUp)&&r.followUp.length===0,"foreign-queued-work");break;
      case "agent_end":
        check(exact(r,["type","messages","willRetry"])&&turnEnded&&Array.isArray(r.messages)&&r.messages.length>=1&&r.messages.length<=2&&(r.messages.length===1||(r.messages[0]?.role==="user"&&typeof r.messages[0].content==="string"&&sha(r.messages[0].content)===requestHash))&&finalAssistant(r.messages.at(-1))&&r.willRetry===false,"agent-end-or-retry");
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
        else if(r.type==="agent_settled"){
          requireActive();check(exact(r,["type","aborted"])&&agentEnded&&!settled&&typeof r.aborted==="boolean"&&r.aborted===cancelRequested&&(cancelRequested?stopReason==="aborted":stopReason!=="aborted"),"settlement-mismatch");
          settled=true;maybeFinalCheck();
        }else observe(r);
      }catch(error){rejected();throw error;}
    },
    takeCommands(){return commands.splice(0);},
    takeFrames(){return frames.splice(0);},
    state(){return phase;},
    disconnect(){if(!["completed","failed","cancelled"].includes(phase))rejected();},
  });
}
