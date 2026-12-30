// Fixed developer conformance fixture using only own 127.0.0.1 server.
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {createOpenCodeV2Reference,createOpenCodeSseDecoder,OPENCODE_REFERENCE_SCOPE,OPENCODE_REFERENCE_VERSION,OPENCODE_REFERENCE_COMMIT} from "./opencode-v2-reference.mjs";
export const fixtureBindingConfig=()=>({scope:OPENCODE_REFERENCE_SCOPE,version:OPENCODE_REFERENCE_VERSION,sourceCommit:OPENCODE_REFERENCE_COMMIT,
  binding:{ref:{adapterId:"opencode",connectionId:"fixture-connection",accountId:"fixture-account",repoId:"repo-A",worktreeId:"checkout-A",generation:"gen-A",sessionId:"ses_fixture"},transportId:"transport-A",runId:"run-A"},
  location:{directory:"/ge-fixture/checkout-A"},projectId:"project_A",requestedCapabilities:["startSession","subscribeEvents","sendMessage","cancelRun"]});
const sid="ses_fixture",messageId="msg_prompt",assistant="msg_answer",prompt="Synthetic text 🧪";
const same=(a,b)=>assert.deepEqual(a,b);
const json=(r,data)=>{r.writeHead(200,{"content-type":"application/json"});r.end(JSON.stringify(data));};
function makeEvents(c){
  let n=0,s=0;
  return (type,data={},version=1)=>({id:"evt_"+(++n),created:1000+n,type,data:{sessionID:sid,...data},location:c.location,
    ...(version===0?{}:{durable:{aggregateID:sid,seq:++s,version}})});
}
async function withServer(mode,fn){
  const c=fixtureBindingConfig(),events=makeEvents(c),requests=[],sockets=new Set();
  let stream=null,session=null,terminal=null,active=false,busyAt,failed=null;
  const send=(record)=>{const bytes=Buffer.from("data: "+JSON.stringify(record)+"\r\n\r\n");for(let i=0;i<bytes.length;i+=7)stream.write(bytes.subarray(i,i+7));};
  function executionEnd(outcome){
    terminal=outcome;active=false;
    if(outcome==="succeeded")send(events("session.execution.succeeded"));
    else if(outcome==="failed")send(events("session.execution.failed",{error:{type:"synthetic",message:"private provider error should not escape"}}));
    else send(events("session.execution.interrupted",{reason:"user"}));
  }
  const server=createServer(async(req,res)=>{
    try{
      assert.equal(req.headers.authorization,undefined);
      let raw="";for await(const chunk of req){raw+=chunk;assert.ok(raw.length<65536);}
      const body=raw?JSON.parse(raw):null;
      requests.push({method:req.method,path:req.url,body});
      if(req.method==="POST"&&req.url==="/api/session"){
        same(body,{id:sid,title:"GitEverything synthetic fixture",location:c.location});
        session={id:sid,projectID:c.projectId,location:c.location,time:{created:1,updated:1},cost:0,tokens:{}};json(res,{data:session});return;
      }
      if(req.method==="GET"&&req.url.startsWith("/api/event?")){
        assert.ok(session&&!stream);const url=new URL(req.url,"http://127.0.0.1");
        same(url.searchParams.getAll("types"),[
          "session.inbox.enqueued","session.inbox.delivered","session.execution.started","session.execution.succeeded","session.execution.failed","session.execution.interrupted",
          "session.text.started","session.text.ended","session.tool.input.started","session.tool.called","session.tool.success","session.tool.failed","session.text.delta",
        ]);
        stream=res;res.writeHead(200,{"content-type":"text/event-stream"});send({id:"evt_connected",created:1,type:"server.connected",data:{}});return;
      }
      if(req.method==="GET"&&req.url==="/api/session/active"){json(res,{data:active||(terminal&&mode==="still-active")?{[sid]:{type:"running"}}:{}});return;}
      if(req.method==="GET"&&req.url==="/api/session/"+sid+"/inbox"){json(res,{data:[]});return;}
      if(req.method==="POST"&&req.url==="/api/session/"+sid+"/prompt"){
        same(body,{id:messageId,text:prompt,delivery:"steer",resume:true});
        // Actual SSE arrives on a separate real HTTP stream before HTTP receipt.
        send(events("session.inbox.enqueued",{inboxID:messageId,item:{type:"user",payload:{text:prompt},delivery:"steer"}}));
        const started=events("session.execution.started");busyAt=started.created;active=true;send(started);
        send(events("session.inbox.delivered",{inboxID:messageId}));
        send(events("session.tool.input.started",{assistantMessageID:assistant,id:"tool1",name:"read"}));
        send(events("session.tool.called",{assistantMessageID:assistant,id:"tool1",input:{secret:"must not escape"},executed:true}));
        send(events("session.tool.success",{assistantMessageID:assistant,id:"tool1",content:[{type:"text",text:"must not escape"}],executed:true},2));
        send(events("session.text.started",{assistantMessageID:assistant,ordinal:0}));
        const delta=events("session.text.delta",{assistantMessageID:assistant,ordinal:0,delta:"Hi "},0);
        send(mode==="foreign-location"?{...delta,location:{directory:"/ge-fixture/other"}}:delta);
        if(mode==="replay")send(delta);
        send(events("session.text.delta",{assistantMessageID:assistant,ordinal:0,delta:"你好 🧪"},0));
        send(events("session.text.ended",{assistantMessageID:assistant,ordinal:0,text:mode==="bad-text"?"different":"Hi 你好 🧪"}));
        json(res,{data:{id:messageId,sessionID:sid,time:{created:2},type:"user",payload:{text:prompt},delivery:"steer"}});
        if(["success","mismatch","still-active","foreign-location","replay","bad-text"].includes(mode))executionEnd("succeeded");else if(mode==="failure")executionEnd("failed");
        return;
      }
      if(req.method==="POST"&&req.url==="/api/session/"+sid+"/interrupt?resume=false"){
        assert.ok(mode.startsWith("cancel"));assert.equal(body,null);assert.equal(active,true);
        json(res,{interrupted:mode==="cancel"});return;
      }
      if(req.method==="GET"&&req.url==="/api/session/"+sid+"/message/"+assistant){
        assert.equal(terminal,"succeeded");json(res,{data:{id:assistant,type:"assistant",agent:"fixture",model:{},cost:0,tokens:{},time:{created:busyAt,completed:busyAt+49},content:[{type:"tool",id:"tool1",name:"read",state:{status:"completed"},time:{created:busyAt,completed:busyAt+40}},{type:"text",text:mode==="mismatch"?"foreign":"Hi 你好 🧪"}]}});return;
      }
      if(req.method==="GET"&&req.url==="/api/session/"+sid){
        assert.ok(terminal);json(res,{data:{...session,outcome:terminal,time:{created:1,updated:busyAt+50,busy:busyAt,idle:busyAt+50}}});return;
      }
      throw Error("unexpected fixture request");
    }catch(error){failed=error;res.writeHead(500);res.end();}
  });
  server.on("connection",socket=>{sockets.add(socket);socket.on("close",()=>sockets.delete(socket));});
  server.listen(0,"127.0.0.1");await once(server,"listening");
  const address=server.address();assert.equal(address.address,"127.0.0.1");
  const origin="http://127.0.0.1:"+address.port;
  const control=new AbortController();const timer=setTimeout(()=>control.abort(),5000);
  const open=async(path,method="GET",body=null)=>fetch(origin+path,{method,redirect:"error",signal:control.signal,
    ...(body===null?{}:{headers:{"content-type":"application/json"},body:JSON.stringify(body)})});
  try{const result=await fn({c,requests,open,executionEnd});assert.ifError(failed);return result;}
  finally{clearTimeout(timer);control.abort();for(const socket of sockets)socket.destroy();await new Promise(resolve=>server.close(resolve));}
}
export async function runOpenCodeV2ReferenceFixture(mode){
  return withServer(mode,async({c,requests,open,executionEnd})=>{
    const adapter=createOpenCodeV2Reference(c);
    const accepted=[],toolStates=[];
    async function drain(){
      for(let i=0;i<12;i++){
        const batch=adapter.takeRequests();if(!batch.length)break;
        for(const request of batch){
          const res=await open(request.path, request.method, request.body);
          adapter.acceptReply({id:request.id,status:res.status,body:await res.json()});
        }
      }
      accepted.push(...adapter.takeFrames());toolStates.push(...adapter.takeToolObservations());
    }
    adapter.start();await drain();assert.equal(adapter.state(),"subscribing");
    const stream=await open(adapter.subscribePath);assert.equal(stream.status,200);assert.match(stream.headers.get("content-type"),/^text\/event-stream/);
    const reader=stream.body.getReader();const decoder=createOpenCodeSseDecoder(r=>adapter.acceptEvent(r));
    async function pumpUntil(predicate){
      for(let i=0;i<128&&!predicate();i++){
        const {value,done}=await reader.read();assert.equal(done,false);decoder.push(Buffer.from(value));await drain();
      }assert.ok(predicate(),"expected exact streamed state");
    }
    await pumpUntil(()=>adapter.state()==="ready");
    same(accepted.map(f=>f.type),["hello"]);
    adapter.prompt(messageId,prompt);
    await drain();
    if(mode.startsWith("cancel")){
      await pumpUntil(()=>accepted.filter(f=>f.kind==="message.delta").length===2);
      adapter.cancel("cancel-fixture");await drain();
      assert.equal(adapter.state(),"cancelling");assert.equal(accepted.at(-1).state,"handled");assert.equal(accepted.some(f=>f.kind==="run.ended"),false);
      executionEnd("interrupted");
    }
    // Process exact terminal verification HTTP requests without waiting for
    // another stream chunk after the terminal event.
    const expected=mode==="success"?"completed":mode==="cancel"?"cancelled":"failed";
    for(let i=0;i<64&&adapter.state()!==expected;i++){
      await drain();if(adapter.state()===expected)break;
      if(adapter.state()==="verifying")continue;
      const {value,done}=await reader.read();assert.equal(done,false);decoder.push(Buffer.from(value));
    }
    assert.equal(adapter.state(),expected);
    assert.equal(accepted.filter(f=>f.kind==="run.ended").length,1);
    same(accepted.filter(f=>f.kind==="message.delta").map(f=>f.payload.text),["Hi ","你好 🧪"]);
    const receipts=accepted.filter(f=>f.type==="receipt"&&f.operation==="sendMessage");
    same(receipts.map(f=>f.state),["queued","started"]);assert.ok(receipts.every(f=>f.requestId===messageId));
    same(toolStates.map(t=>t.status),["streaming","running","completed"]);
    assert.ok(toolStates.every(t=>JSON.stringify(t.binding)===JSON.stringify(c.binding)&&t.toolId==="tool1"));
    assert.doesNotMatch(JSON.stringify({accepted,toolStates}),/must not escape|private provider error/);
    assert.equal(accepted.some(f=>f.kind==="error"),mode==="failure");
    same(requests.slice(mode==="success"?-4:-3).map(r=>r.path),["/api/session/"+sid,...(mode==="success"?["/api/session/"+sid+"/message/"+assistant]:[]),"/api/session/active","/api/session/"+sid+"/inbox"]);
    assert.equal(adapter.providerInteropVerified,false);assert.equal(adapter.capabilities.review,"unsupported");
    assert.throws(()=>adapter.acceptEvent({id:"evt_late",created:9999,type:"session.execution.succeeded",data:{sessionID:sid},location:c.location,durable:{aggregateID:sid,seq:99,version:1}}));
    assert.equal(adapter.state(),"disconnected");same(adapter.takeFrames(),[]);
    await reader.cancel();
    return {binding:c.binding,capabilities:adapter.capabilities,frames:accepted,tools:toolStates,terminal:expected,providerInteropVerified:false,nativeAuthority:false,releaseEligible:false,syntheticLoopback:true};
  });
}
