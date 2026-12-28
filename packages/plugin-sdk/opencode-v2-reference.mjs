// Pinned OpenCode V2 protocol projection; no network/launch/provider authority.
import {createHash} from "node:crypto";
import {assertUniqueKeys} from "./index.mjs";
import {createHarnessReference,HARNESS_CAPABILITIES} from "./harness-reference.mjs";
export const OPENCODE_REFERENCE_VERSION="2.3.2";
export const OPENCODE_REFERENCE_COMMIT="c0ad18b402eb2827fc1ee71c171b1177b3fc02d1";
export const OPENCODE_REFERENCE_SCOPE="synthetic-opencode-v2-fixture";
const CAPS=["startSession","subscribeEvents","sendMessage","cancelRun"];
const DURABLE=Object.freeze({
  "session.inbox.enqueued":1,"session.inbox.delivered":1,
  "session.execution.started":1,"session.execution.succeeded":1,
  "session.execution.failed":1,"session.execution.interrupted":1,
  "session.text.started":1,"session.text.ended":1,"session.tool.input.started":1,
  "session.tool.called":1,"session.tool.success":2,"session.tool.failed":2,
});
const EPHEMERAL=["session.text.delta"];
const TYPES=[...Object.keys(DURABLE),...EPHEMERAL];
const MAX_FRAME=65536,MAX_BYTES=4*1024*1024;
const check=(v,code)=>{if(!v)throw new Error("opencode-reference:"+code);};
const obj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const exact=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const fields=(v,required,optional=[])=>obj(v)&&required.every(k=>Object.hasOwn(v,k))&&Object.keys(v).every(k=>required.includes(k)||optional.includes(k));
const id=(v,prefix="")=>typeof v==="string"&&v.startsWith(prefix)&&/^[A-Za-z0-9_-]{1,128}$/.test(v);
const text=(v,max=32768)=>typeof v==="string"&&v.isWellFormed()&&!v.includes("\0")&&Buffer.byteLength(v)<=max;
const count=v=>Number.isSafeInteger(v)&&v>=0;
const hash=v=>createHash("sha256").update(v).digest("hex");

/** Incremental strict SSE data-only subset, CRLF or LF, no reconnect cursor.
 * Actual transport must authenticate and pin peer before forwarding bytes. */
export function createOpenCodeSseDecoder(accept){
  check(typeof accept==="function","decoder");
  let pending=Buffer.alloc(0),data=[],size=0,total=0,closed=false;
  function line(raw){
    if(raw.at(-1)===13)raw=raw.subarray(0,-1);
    check(!raw.includes(13),"sse-framing");
    const line=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(raw);
    if(!line){
      if(data.length){const joined=data.join("\n");data=[];size=0;assertUniqueKeys(joined);const record=JSON.parse(joined);check(obj(record),"sse-record");accept(record);}
      return;
    }
    if(line.startsWith(":"))return;
    check(line.startsWith("data:"),"sse-field-unsupported");
    const value=line.slice(5).replace(/^ /,"");size+=Buffer.byteLength(value)+1;
    check(size<=MAX_FRAME,"frame-limit");data.push(value);
  }
  return Object.freeze({
    push(chunk){
      try{
        check(!closed&&Buffer.isBuffer(chunk)&&chunk.length<=MAX_BYTES-total,"stream-limit");total+=chunk.length;
        let pos=0;
        while(pos<chunk.length){const next=chunk.indexOf(10,pos),end=next<0?chunk.length:next;
          check(pending.length+end-pos<=MAX_FRAME,"line-limit");pending=Buffer.concat([pending,chunk.subarray(pos,end)]);
          if(next<0)break;line(pending);pending=Buffer.alloc(0);pos=next+1;}
      }catch(error){closed=true;pending=Buffer.alloc(0);data=[];throw error;}
    },
    end(){const ok=!closed&&pending.length===0&&data.length===0;closed=true;check(ok,"truncated-or-closed-sse");},
  });
}
const pathFor=(sessionId,part="")=>"/api/session/"+sessionId+part;
const subscribePath="/api/event?"+new URLSearchParams(TYPES.map(t=>["types",t])).toString();

/** One dedicated synthetic session and run. No external endpoint, credentials,
 * shell, provider executable, or arbitrary action. A caller sends descriptors
 * over its separately owned fixture connection, then provides exact replies. */
export function createOpenCodeV2Reference(config){
  check(exact(config,["scope","version","sourceCommit","binding","location","projectId","requestedCapabilities"]),"config");
  check(config.scope===OPENCODE_REFERENCE_SCOPE&&config.version===OPENCODE_REFERENCE_VERSION&&config.sourceCommit===OPENCODE_REFERENCE_COMMIT,"unverified-protocol");
  check(JSON.stringify(config.requestedCapabilities)===JSON.stringify(CAPS),"capabilities");
  const binding=structuredClone(config.binding),sid=binding.ref?.sessionId;
  check(id(sid,"ses_")&&id(config.projectId)&&exact(config.location,["directory"])&&
    typeof config.location.directory==="string"&&/^\/ge-fixture\/[A-Za-z0-9_-]{1,80}$/.test(config.location.directory),"synthetic-location");
  const directory=config.location.directory,projectId=config.projectId,location={directory};
  const core=createHarnessReference(binding,CAPS),requests=[],frames=[],tools=[],seen=new Set(),calls=new Map();
  const caps=Object.freeze(Object.fromEntries(HARNESS_CAPABILITIES.map(c=>[c,CAPS.includes(c)?"synthetic-reference-only":"unsupported"])));
  let phase="created",pending=null,serial=0,seq=-1,clock=0,promptId,promptText,promptAck=false,enqueued=false,delivered=false,started=false,cancelId,cancelAck=false,terminal=null,busyAt,assistant=null,stream="",textOpen=false,textEnded=false;
  function emit(kind,payload){frames.push(core.event(binding,{kind,payload,observedAt:new Date(Date.UTC(2026,0,1,0,0,0,++clock)).toISOString()}));}
  function receipt(requestId,operation,state){frames.push(core.receipt(binding,{requestId,operation,state}));}
  function send(kind,method,path,body=null){
    check(!pending&&serial<12,"request-limit");const request={id:"oc-fixture-"+(++serial),kind,method,path,body};pending=request;
    requests.push(structuredClone(request));return request.id;
  }
  function fail(){phase="disconnected";pending=null;requests.length=0;frames.length=0;tools.length=0;core.revoke();}
  function protect(fn){try{return fn();}catch(error){fail();throw error;}}
  function sessionData(data,newSession){
    check(obj(data)&&data.id===sid&&data.projectID===projectId&&exact(data.location,["directory"])&&data.location.directory===directory&&obj(data.time)&&!Object.hasOwn(data,"parentID"),"session-scope");
    check(count(data.time.created)&&count(data.time.updated)&&data.time.updated>=data.time.created,"session-time");
    if(newSession)check(!Object.hasOwn(data,"outcome")&&!Object.hasOwn(data.time,"busy")&&!Object.hasOwn(data.time,"idle"),"session-not-fresh");
    else check(data.time.busy===busyAt&&count(data.time.idle)&&data.time.idle>=busyAt&&data.outcome===terminal,"session-terminal-readback");
  }
  function acknowledgePrompt(){
    if(started&&promptAck){receipt(promptId,"sendMessage","queued");receipt(promptId,"sendMessage","started");}
  }
  function verifyTerminal(){
    if(terminal&&promptAck&&(!cancelId||cancelAck)&&!pending){
      check(delivered&&started,"execution-without-exact-inbox");
      if(terminal==="succeeded")check(!cancelId&&textEnded&&[...calls.values()].every(c=>["completed","failed"].includes(c.status)),"missing-output-terminal");
      if(terminal==="interrupted")check(Boolean(cancelId)&&cancelAck,"unexpected-interruption");
      phase="verifying";send("terminal-session","GET",pathFor(sid));
    }
  }
  function reply(r){
    check(exact(r,["id","status","body"])&&pending&&r.id===pending.id&&r.status===200,"http-reply");
    const kind=pending.kind;pending=null;const body=r.body;
    if(kind==="create"){
      check(exact(body,["data"]),"create-body");sessionData(body.data,true);
      phase="subscribing";
    }else if(kind==="preflight-active"){
      check(exact(body,["data"])&&obj(body.data)&&!Object.hasOwn(body.data,sid),"session-already-active");
      send("preflight-inbox","GET",pathFor(sid,"/inbox"));
    }else if(kind==="preflight-inbox"){
      check(exact(body,["data"])&&Array.isArray(body.data)&&body.data.length===0,"foreign-inbox");
      phase="ready";frames.push(core.hello());
    }else if(kind==="prompt"){
      const d=body?.data;
      check(exact(body,["data"])&&exact(d,["id","sessionID","time","type","payload","delivery"])&&d.id===promptId&&d.sessionID===sid&&d.type==="user"&&d.delivery==="steer"&&exact(d.payload,["text"])&&d.payload.text===promptText&&exact(d.time,["created"])&&count(d.time.created),"foreign-prompt-admission");
      promptAck=true;acknowledgePrompt();verifyTerminal();
    }else if(kind==="cancel"){
      check(exact(body,["interrupted"])&&body.interrupted===true,"cancel-not-accepted");
      cancelAck=true;receipt(cancelId,"cancelRun","handled");verifyTerminal();
    }else if(kind==="terminal-session"){
      check(exact(body,["data"]),"terminal-body");sessionData(body.data,false);
      if(terminal==="succeeded")send("terminal-message","GET",pathFor(sid,"/message/"+assistant));
      else send("terminal-active","GET","/api/session/active");
    }else if(kind==="terminal-message"){
      const d=body?.data;check(exact(body,["data"])&&obj(d)&&d.id===assistant&&d.type==="assistant"&&obj(d.time)&&count(d.time.completed)&&!Object.hasOwn(d,"error")&&Array.isArray(d.content)&&d.content.length===calls.size+1,"assistant-message-readback");
      const texts=d.content.filter(x=>obj(x)&&x.type==="text"),seenCalls=new Set();
      check(texts.length===1&&texts[0].text===stream,"assistant-text-readback");
      for(const item of d.content.filter(x=>x!==texts[0])){
        const call=calls.get(item?.id);
        check(obj(item)&&item.type==="tool"&&call&&item.name===call.name&&obj(item.state)&&item.state.status===(call.status==="failed"?"error":call.status)&&!seenCalls.has(item.id),"assistant-tool-readback");seenCalls.add(item.id);
      }
      send("terminal-active","GET","/api/session/active");
    }else if(kind==="terminal-active"){
      check(exact(body,["data"])&&obj(body.data)&&!Object.hasOwn(body.data,sid),"terminal-still-active");
      send("terminal-inbox","GET",pathFor(sid,"/inbox"));
    }else if(kind==="terminal-inbox"){
      check(exact(body,["data"])&&Array.isArray(body.data)&&body.data.length===0,"terminal-queued-work");
      const outcome=terminal==="succeeded"?"completed":terminal==="interrupted"?"cancelled":"failed";
      emit("run.ended",{state:outcome});phase=outcome;
    }else throw Error("opencode-reference:unexpected-reply");
  }
  function observe(r){
    check(obj(r)&&id(r.id,"evt_")&&count(r.created)&&!seen.has(r.id)&&seen.size<512,"event-identity");
    seen.add(r.id);
    if(r.type==="server.connected"){
      check(phase==="subscribing"&&exact(r,["id","created","type","data"])&&exact(r.data,[]),"stream-handshake");
      phase="preflight";send("preflight-active","GET","/api/session/active");return;
    }
    const durable=Object.hasOwn(DURABLE,r.type),version=durable?DURABLE[r.type]:undefined;
    check(phase==="prompting"||phase==="working"||phase==="cancelling","event-outside-run");
    check(!terminal&&(durable||EPHEMERAL.includes(r.type))&&exact(r,durable?["id","created","type","data","location","durable"]:["id","created","type","data","location"])&&exact(r.location,["directory"])&&r.location.directory===directory&&obj(r.data)&&r.data.sessionID===sid,"foreign-event-scope");
    if(durable){check(exact(r.durable,["aggregateID","seq","version"])&&r.durable.aggregateID===sid&&count(r.durable.seq)&&r.durable.seq>seq&&r.durable.version===version,"event-cursor");seq=r.durable.seq;}
    const d=r.data;
    if(r.type==="session.inbox.enqueued"){
      check(!enqueued&&exact(d,["sessionID","inboxID","item"])&&d.inboxID===promptId&&exact(d.item,["type","payload","delivery"])&&d.item.type==="user"&&d.item.delivery==="steer"&&exact(d.item.payload,["text"])&&d.item.payload.text===promptText,"foreign-inbox-event");enqueued=true;return;
    }
    if(r.type==="session.inbox.delivered"){
      check(enqueued&&!delivered&&exact(d,["sessionID","inboxID"])&&d.inboxID===promptId,"inbox-delivery");delivered=true;return;
    }
    if(r.type==="session.execution.started"){
      check(enqueued&&!started&&exact(d,["sessionID"]),"execution-start");
      started=true;busyAt=r.created;phase="working";emit("run.started",{});
      core.registerRequest(binding,{operation:"sendMessage",requestId:promptId,draftSha256:hash(promptText)});acknowledgePrompt();return;
    }
    check(started&&delivered,"execution-not-owned");
    if(r.type.startsWith("session.execution.")){
      if(r.type==="session.execution.succeeded"){check(exact(d,["sessionID"]),"success-shape");terminal="succeeded";}
      else if(r.type==="session.execution.failed"){check(exact(d,["sessionID","error"])&&obj(d.error)&&text(d.error.type,256)&&text(d.error.message,32768),"failure-shape");terminal="failed";emit("error",{code:"opencode-execution-failed"});}
      else if(r.type==="session.execution.interrupted"){check(exact(d,["sessionID","reason"])&&d.reason==="user"&&cancelId,"interrupt-shape");terminal="interrupted";}
      else throw Error("opencode-reference:unknown-terminal");
      verifyTerminal();return;
    }
    check(id(d.assistantMessageID,"msg_")&&d.assistantMessageID!==promptId,"assistant-scope");
    if(assistant===null)assistant=d.assistantMessageID;
    check(d.assistantMessageID===assistant,"multiple-assistant-steps-unsupported");
    if(r.type.startsWith("session.text.")){
      check(d.ordinal===0,"text-ordinal");
      if(r.type==="session.text.started"){check(exact(d,["sessionID","assistantMessageID","ordinal"])&&!textOpen&&!textEnded,"text-start");textOpen=true;}
      else if(r.type==="session.text.delta"){check(exact(d,["sessionID","assistantMessageID","ordinal","delta"])&&textOpen&&!textEnded&&text(d.delta)&&d.delta.length>0&&Buffer.byteLength(stream)+Buffer.byteLength(d.delta)<=65536,"text-delta");stream+=d.delta;emit("message.delta",{text:d.delta});}
      else {check(exact(d,["sessionID","assistantMessageID","ordinal","text"])&&textOpen&&!textEnded&&d.text===stream,"text-reconcile");textEnded=true;}
      return;
    }
    check(id(d.id),"tool-id");
    const base=["sessionID","assistantMessageID","id"];
    let call=calls.get(d.id);
    if(r.type==="session.tool.input.started"){
      check(exact(d,[...base,"name"])&&id(d.name)&&!call&&calls.size<64,"tool-start");
      call={name:d.name,status:"streaming"};calls.set(d.id,call);
    }else if(r.type==="session.tool.called"){
      check(fields(d,[...base,"input","executed"],["native"])&&call?.status==="streaming"&&obj(d.input)&&typeof d.executed==="boolean","tool-called");call.status="running";
    }else if(r.type==="session.tool.success"){
      check(fields(d,[...base,"content","executed"],["metadata","native"])&&call?.status==="running"&&Array.isArray(d.content)&&d.content.length>0&&typeof d.executed==="boolean","tool-success");call.status="completed";
    }else if(r.type==="session.tool.failed"){
      check(fields(d,[...base,"error","executed"],["content","metadata","native"])&&call?.status==="running"&&obj(d.error)&&typeof d.executed==="boolean","tool-failure");call.status="failed";
    }else throw Error("opencode-reference:tool-unsupported");
    // Observation only, no arguments/output/credential/path or host action.
    tools.push({binding:structuredClone(binding),assistantMessageId:assistant,toolId:d.id,name:call.name,status:call.status});
  }
  return Object.freeze({
    scope:OPENCODE_REFERENCE_SCOPE,providerInteropVerified:false,nativeAuthority:false,releaseEligible:false,capabilities:caps,subscribePath,
    start(){return protect(()=>{check(phase==="created","start-phase");phase="creating";send("create","POST","/api/session",{id:sid,title:"GitEverything synthetic fixture",location});});},
    prompt(id_,message){return protect(()=>{check(phase==="ready"&&id(id_,"msg_")&&text(message)&&message.length>0,"prompt-phase");promptId=id_;promptText=message;phase="prompting";send("prompt","POST",pathFor(sid,"/prompt"),{id:promptId,text:promptText,delivery:"steer",resume:true});});},
    cancel(requestId){return protect(()=>{check(phase==="working"&&promptAck&&id(requestId)&&!cancelId&&!terminal,"cancel-phase");cancelId=requestId;phase="cancelling";core.registerRequest(binding,{operation:"cancelRun",requestId,draftSha256:null});send("cancel","POST",pathFor(sid,"/interrupt?resume=false"));});},
    acceptReply(r){return protect(()=>reply(r));},
    acceptEvent(r){return protect(()=>observe(r));},
    takeRequests(){return requests.splice(0);},takeFrames(){return frames.splice(0);},takeToolObservations(){return tools.splice(0);},
    state(){return phase;},disconnect(){fail();},
  });
}
