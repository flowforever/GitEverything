// Closed synthetic endpoint. Real pinned Pi executes the wire and read tool.
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
import {createPiRpcReferenceDecoder,assertPiRpcEmptyQueueUpdate,assertPiRpcIdleState,createPiRpcReference,PI_RPC_REFERENCE_SCOPE,PI_RPC_REFERENCE_VERSION,PI_RPC_REFERENCE_COMMIT} from "/sdkrepo/plugin-sdk/pi-rpc-reference.mjs";
const scenario=process.argv[2];assert.ok(["complete","cancel","denied"].includes(scenario));
const fixtureText="Synthetic fixture contents 中文\n", prompt="Read fixture.txt and report.";
const hash=v=>createHash("sha256").update(v).digest("hex");
assert.equal(readFileSync("/state/worktree/fixture.txt","utf8"),fixtureText);
assert.equal(readFileSync("/proc/net/dev","utf8").split("\n").slice(2).filter(x=>x.trim()).length,1);
assert.equal(readFileSync("/proc/net/route","utf8").trim().split("\n").length,1);
const requests=[],wire=[],errors=[];let serverError=null,activeClosed=false,splitWrites=0;
const sse=(res,o)=>Buffer.from("data: "+JSON.stringify(o)+"\n\n","utf8");
async function sendChunk(res,delta,finish=null,index=0){
 const frame=sse(res,{id:"chatcmpl-fixture-"+index,object:"chat.completion.chunk",created:1767225600,model:"fixture-model",choices:[{index:0,delta,finish_reason:finish}]});
 // Actual byte split across a multibyte Chinese UTF-8 character.
 const at=frame.findIndex((v,i)=>v>=0xe0&&v<=0xef&&i+2<frame.length);
 if(at>=0){splitWrites++;res.write(frame.subarray(0,at+1));await delay(20);res.write(frame.subarray(at+1));}
 else res.write(frame);
}
const server=createServer(async(req,res)=>{
 try{
  assert.equal(req.method,"POST");assert.equal(req.url,"/v1/chat/completions");
  assert.equal(req.socket.remoteAddress,"127.0.0.1");assert.equal(req.headers.authorization,"Bearer local-only-dummy");
  const chunks=[];let n=0;for await(const c of req){n+=c.length;assert.ok(n<=512*1024);chunks.push(c);}
  const body=JSON.parse(Buffer.concat(chunks));assert.equal(body.model,"fixture-model");assert.equal(body.stream,true);
  assert.deepEqual(body.tools?.map(x=>x.function.name),["read"]);
  const round=requests.length;assert.ok(round<2);requests.push(body);
  assert.deepEqual(body.messages.find(x=>x.role==="user")?.content,[{type:"text",text:prompt}]);
  res.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-cache","Connection":"keep-alive"});
  if(round===0){
   await sendChunk(res,{role:"assistant",content:"先读取\u2028"});
   if(scenario==="denied"){
    await sendChunk(res,{tool_calls:[{index:0,id:"call_ge_fixture",type:"function",function:{name:"write",arguments:'{"path":"denied.txt","content":"must not write"}'}}]});
   }else{
    await sendChunk(res,{tool_calls:[{index:0,id:"call_ge_fixture",type:"function",function:{name:"read",arguments:"{\"path\":"}}]});
    await sendChunk(res,{tool_calls:[{index:0,function:{arguments:"\"fixture.txt\"}"}}]});
   }
   await sendChunk(res,{},"tool_calls");
  }else{
   const tool=body.messages.find(x=>x.role==="tool");
   assert.equal(tool?.tool_call_id,"call_ge_fixture");const result=typeof tool.content==="string"?tool.content:JSON.stringify(tool.content);
   if(scenario==="denied")assert.equal(result,"Tool write not found");
   else assert.equal(result,fixtureText);
   await sendChunk(res,{role:"assistant",content:scenario==="denied"?"工具已拒绝\u2028":"读取成功\u2028"});
   if(scenario==="cancel"){await new Promise(resolve=>{res.once("close",()=>{activeClosed=true;resolve();});});return;}
   await sendChunk(res,{content:"结果已核对。"});
   await sendChunk(res,{},"stop");
  }
  res.end("data: [DONE]\n\n");
 }catch(e){serverError=e;if(!res.headersSent)res.writeHead(400);res.end("fixture rejected");}
});
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
const port=server.address().port;
writeFileSync("/state/agent/models.json",JSON.stringify({providers:{"local-fixture":{baseUrl:"http://127.0.0.1:"+port+"/v1",api:"openai-completions",apiKey:"local-only-dummy",models:[{id:"fixture-model",name:"Synthetic Local Fixture",reasoning:false,input:["text"],contextWindow:8192,maxTokens:1024,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}]}}}),{mode:0o600,flag:"wx"});
const args=["/install/@earendil-works/pi-coding-agent/dist/bundle/cli.js","--mode","rpc","--agent-dir","/state/agent","--session-dir","/state/sessions","--no-session","--tools","read","--provider","local-fixture","--model","fixture-model","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--no-context-files"];
const child=spawn("/runtime/bin/node",args,{cwd:"/state/worktree",env:{HOME:"/state/home",PATH:"/runtime/bin:/usr/bin:/bin",XDG_CONFIG_HOME:"/state/home/config",XDG_DATA_HOME:"/state/home/data",XDG_CACHE_HOME:"/state/home/cache",TMPDIR:"/state/home",NODE_DISABLE_COMPILE_CACHE:"1"},stdio:["pipe","pipe","pipe"],shell:false});
let state="initial",sessionId,failCause=null,ended=false,bytes=0,adapter,cancelIssued=false;
const commands=[],records=[],frames=[];
function send(o){commands.push(o);child.stdin.write(JSON.stringify(o)+"\n");}
function writeAdapter(){for(const b of adapter.takeCommands()){const o=JSON.parse(b.toString());send(o);}}

function fail(e){failCause??=e;child.kill("SIGKILL");}
const decoder=createPiRpcReferenceDecoder(r=>{
 records.push(r);
 if(state==="initial"){
  assert.equal(r.type,"response");assert.equal(r.id,"initial");assert.equal(r.success,true);
  sessionId=r.data.sessionId;assertPiRpcIdleState(r.data,sessionId);assert.equal(r.data.model.provider,"local-fixture");assert.equal(r.data.messageCount,0);
  adapter=createPiRpcReference({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding:{ref:{adapterId:"fixture.pi",connectionId:"actual-local-connection",accountId:"synthetic-account",repoId:"synthetic-repo",worktreeId:"synthetic-worktree",generation:"synthetic-generation",sessionId},transportId:"actual-local-transport",runId:"actual-local-run"},requestedCapabilities:["startSession","subscribeEvents","sendMessage","cancelRun"]});
  adapter.start();state="probing";writeAdapter();return;
 }
 adapter.accept(r);const newly=adapter.takeFrames();frames.push(...newly);
 if(adapter.state()==="ready"&&state==="probing"){state="running";adapter.prompt(prompt);}
 if(scenario==="cancel"&&!cancelIssued&&newly.some(f=>f.kind==="message.delta"&&f.payload.text==="读取成功\u2028")){cancelIssued=true;adapter.cancel();}
 writeAdapter();
 if(["completed","failed","cancelled"].includes(adapter.state())){state="final";child.stdin.end();}
});
child.stdout.on("data",b=>{try{bytes+=b.length;assert.ok(bytes<=4*1024*1024);wire.push(b);decoder.push(b);}catch(e){fail(e);}});
child.stdout.on("end",()=>{try{decoder.end();ended=true;}catch(e){fail(e);}});
child.stderr.on("data",b=>{errors.push(b);if(Buffer.concat(errors).length>65536)fail(Error("stderr bound"));});
child.stdin.on("error",fail);child.on("error",fail);
const timer=setTimeout(()=>fail(Error("fixture timeout")),20000);
send({id:"initial",type:"get_state"});
const [code,signal]=await new Promise(resolve=>child.on("close",(...a)=>resolve(a)));
clearTimeout(timer);const remoteCloseBeforeCleanup=activeClosed;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
const stdout=Buffer.concat(wire),stderr=Buffer.concat(errors);
console.log(JSON.stringify({scenario,state,adapterState:adapter?.state(),frames,cancelIssued,activeClosed:remoteCloseBeforeCleanup,splitWrites,code,signal,ended,commands,requests,records,rawStdoutBase64:stdout.toString("base64"),rawStdoutSha256:hash(stdout),stderr:stderr.toString(),fixtureTextSha256:hash(fixtureText),serverError:serverError?.message??null,failCause:failCause?.message??null},null,2));
assert.equal(failCause,null);assert.equal(serverError,null);assert.equal(code,0);assert.equal(signal,null);assert.equal(ended,true);assert.equal(state,"final");assert.equal(requests.length,2);assert.equal(adapter.state(),scenario==="cancel"?"cancelled":"completed");
assert.equal(frames.at(-1).payload.state,adapter.state());
const toolStart=records.filter(r=>r.type==="tool_execution_start"),toolEnd=records.filter(r=>r.type==="tool_execution_end");
assert.equal(toolStart.length,1);assert.equal(toolEnd.length,1);
assert.equal(toolStart[0].toolCallId,"call_ge_fixture");assert.equal(toolEnd[0].toolCallId,"call_ge_fixture");
assert.equal(toolStart[0].toolName,scenario==="denied"?"write":"read");assert.equal(toolEnd[0].toolName,toolStart[0].toolName);
assert.deepEqual(toolStart[0].args,scenario==="denied"?{path:"denied.txt",content:"must not write"}:{path:"fixture.txt"});
assert.deepEqual(toolEnd[0].result.content,[{type:"text",text:scenario==="denied"?"Tool write not found":fixtureText}]);
assert.equal(toolEnd[0].isError,scenario==="denied");
if(scenario!=="denied")assert.equal(toolEnd[0].result.structuredContent,fixtureText);
assert.deepEqual(frames.filter(f=>f.kind==="message.delta").map(f=>f.payload.text),["先读取\u2028",scenario==="denied"?"工具已拒绝\u2028":"读取成功\u2028",...(scenario==="cancel"?[]:["结果已核对。"])]);
assert.ok(splitWrites>=2);
const started=frames.findIndex(f=>f.kind==="run.started"),receipt=frames.findIndex(f=>f.operation==="sendMessage"),terminal=frames.findIndex(f=>f.kind==="run.ended");
assert.ok(started>=0&&receipt>started&&terminal>receipt);
assert.equal(records.filter(r=>r.type==="agent_settled").length,1);
assert.equal(records.find(r=>r.type==="agent_settled").aborted,scenario==="cancel");
assert.equal(records.at(-1).data.sessionId,sessionId);assert.equal(records.at(-1).data.messageCount,5);
assert.equal(records.at(-1).data.pendingMessageCount,0);

assert.deepEqual(frames.filter(f=>["tool.start","tool.end"].includes(f.kind)).map(f=>f.payload),[0,1].map(()=>({toolId:"call_ge_fixture",category:scenario==="denied"?"write":"read"})));
assert.equal(frames.some(f=>f.kind==="error"&&f.payload.code==="pi-tool-failed"),scenario==="denied");
assert.doesNotMatch(JSON.stringify(frames),/Synthetic fixture contents|must not write|You are a coding assistant/);
if(scenario==="cancel"){assert.equal(cancelIssued,true);assert.equal(remoteCloseBeforeCleanup,true);assert.deepEqual(commands.map(o=>o.type),["get_state","get_state","prompt","clear_queue","abort","get_state"]);}
else assert.deepEqual(commands.map(o=>o.type),["get_state","get_state","prompt","get_state"]);
if(scenario==="cancel"){
 const ack=frames.findIndex(f=>f.operation==="cancelRun");assert.ok(ack>receipt&&ack<terminal);
 assert.equal(records.filter(r=>r.type==="queue_update").length,1);assertPiRpcEmptyQueueUpdate(records.find(r=>r.type==="queue_update"));
 const cleared=records.find(r=>r.type==="response"&&r.command==="clear_queue");assert.deepEqual(cleared.data,{steering:[],followUp:[]});
}
