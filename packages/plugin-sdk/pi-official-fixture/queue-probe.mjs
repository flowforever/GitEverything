// Actual official Pi queue semantics on a private fixed synthetic SSE run.
// The extra direct RPCs belong only to this test driver, not the Core adapter.
import {createServer} from "node:http";
import {spawn} from "node:child_process";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {createPiRpcReferenceDecoder,assertPiRpcIdleState,assertPiRpcEmptyQueueUpdate,createPiRpcReference,PI_RPC_REFERENCE_SCOPE,PI_RPC_REFERENCE_VERSION,PI_RPC_REFERENCE_COMMIT} from "/sdkrepo/plugin-sdk/pi-rpc-reference.mjs";
const prompt="Synthetic queue test",steering="Synthetic unsent steering",followUp="Synthetic unsent follow-up",delta="固定测试";
const sha=v=>createHash("sha256").update(v).digest("hex");
assert.equal(readFileSync("/proc/net/dev","utf8").split("\n").slice(2).filter(x=>x.trim()).length,1);
assert.match(readFileSync("/proc/net/dev","utf8"),/\blo:/);
assert.equal(readFileSync("/proc/net/route","utf8").trim().split("\n").length,1);
let requests=0,remoteClosed=false,serverError=null,requestBody;
const server=createServer(async(req,res)=>{
 try{
  assert.equal(++requests,1);assert.equal(req.method,"POST");assert.equal(req.url,"/v1/chat/completions");assert.equal(req.socket.remoteAddress,"127.0.0.1");assert.equal(req.headers.authorization,"Bearer local-only-dummy");
  let bytes=0;const chunks=[];for await(const b of req){bytes+=b.length;assert.ok(bytes<=512*1024);chunks.push(b);}
  const body=JSON.parse(Buffer.concat(chunks));requestBody=body;assert.equal(body.model,"fixture-model");assert.equal(body.stream,true);
  assert.deepEqual(body.tools?.map(t=>t.function.name),["read"]);assert.deepEqual(body.messages.filter(m=>m.role==="user").map(m=>m.content),[[{type:"text",text:prompt}]]);
  res.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-cache"});
  res.write("data: "+JSON.stringify({id:"only-fixture-request",object:"chat.completion.chunk",created:1767225600,model:"fixture-model",choices:[{index:0,delta:{role:"assistant",content:delta},finish_reason:null}]})+"\n\n");
  res.once("close",()=>{remoteClosed=true;});
 }catch(e){serverError=e;if(!res.headersSent)res.writeHead(400);res.end("fixture rejected");}
});
await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
const port=server.address().port;
writeFileSync("/state/agent/models.json",JSON.stringify({providers:{"local-fixture":{baseUrl:"http://127.0.0.1:"+port+"/v1",api:"openai-completions",apiKey:"local-only-dummy",models:[{id:"fixture-model",name:"Synthetic Queue Fixture",reasoning:false,input:["text"],contextWindow:8192,maxTokens:1024,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}]}}}),{mode:0o600,flag:"wx"});
const args=["/install/@earendil-works/pi-coding-agent/dist/bundle/cli.js","--mode","rpc","--agent-dir","/state/agent","--session-dir","/state/sessions","--no-session","--tools","read","--provider","local-fixture","--model","fixture-model","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--no-context-files"];
const version=JSON.parse(readFileSync("/install/@earendil-works/pi-coding-agent/package.json","utf8"));assert.equal(version.version,"1.12.0");
const child=spawn("/runtime/bin/node",args,{cwd:"/state/worktree",env:{HOME:"/state/home",PATH:"/runtime/bin:/usr/bin:/bin",XDG_CONFIG_HOME:"/state/home/config",XDG_DATA_HOME:"/state/home/data",XDG_CACHE_HOME:"/state/home/cache",TMPDIR:"/state/home",NODE_DISABLE_COMPILE_CACHE:"1"},stdio:["pipe","pipe","pipe"],shell:false});
const commands=[],records=[],wire=[],stderr=[],frames=[];
let adapter,sessionId,phase="initial",failure=null,ended=false,rawSize=0,errSize=0,denied=false,settled=false,abortAck=false;
function send(o){commands.push(o);child.stdin.write(JSON.stringify(o)+"\n");}
function flushAdapter(){for(const b of adapter.takeCommands())send(JSON.parse(b.toString()));}
function fail(e){failure??=e;child.kill("SIGKILL");}
function ack(r,id,command,data){assert.equal(r.type,"response");assert.equal(r.id,id);assert.equal(r.command,command);assert.equal(r.success,true);assert.deepEqual(r.data,data);}
const queueStates=[];
function finishAbort(){if(settled&&abortAck&&phase==="aborting"){phase="final";send({id:"final",type:"get_state"});}}
const decoder=createPiRpcReferenceDecoder(r=>{
 records.push(r);
 if(phase==="initial"){
  assert.equal(r.id,"initial");assert.equal(r.command,"get_state");assert.equal(r.success,true);sessionId=r.data.sessionId;assertPiRpcIdleState(r.data,sessionId);
  adapter=createPiRpcReference({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding:{ref:{adapterId:"fixture.pi",connectionId:"queue-connection",accountId:"synthetic-account",repoId:"synthetic-repo",worktreeId:"synthetic-worktree",generation:"queue-generation",sessionId},transportId:"queue-transport",runId:"queue-run"},requestedCapabilities:["startSession","subscribeEvents","sendMessage","cancelRun"]});
  adapter.start();phase="probe";flushAdapter();return;
 }
 // Feed exact prefix through the existing reference. It must reject first
 // unsolicited nonempty queue and disconnect. Remaining commands are solely
 // the explicit fixture's own cleanup; they never produce a Core receipt.
 if(!denied){
  try{adapter.accept(r);const added=adapter.takeFrames();frames.push(...added);if(phase==="probe"&&adapter.state()==="ready"){phase="run";adapter.prompt(prompt);flushAdapter();}
   if(phase==="run"&&added.some(f=>f.kind==="message.delta"&&f.payload.text===delta)){phase="steering";send({id:"steer",type:"steer",message:steering});}
  }catch(e){if(phase!=="steering")throw Error("reference rejected before queue: "+e.message+" record "+r.type);assert.equal(phase,"steering");assert.equal(r.type,"queue_update");assert.match(e.message,/foreign-queued-work/);assert.equal(adapter.state(),"disconnected");assert.deepEqual(adapter.takeFrames(),[]);assert.deepEqual(adapter.takeCommands(),[]);denied=true;}
  if(!denied)return;
 }
 if(r.type==="queue_update"){
  assert.deepEqual(Object.keys(r).sort(),["followUp","steering","type"]);queueStates.push({steering:r.steering,followUp:r.followUp});
  if(phase==="steering")assert.deepEqual(queueStates.at(-1),{steering:[steering],followUp:[]});
  else if(phase==="followup")assert.deepEqual(queueStates.at(-1),{steering:[steering],followUp:[followUp]});
  else if(phase==="clearing")assertPiRpcEmptyQueueUpdate(r);
  else assert.fail("unexpected queue update "+phase);
  return;
 }
 if(r.type==="response"){
  if(phase==="steering"){ack(r,"steer","steer",{disposition:"queued"});assert.deepEqual(queueStates.at(-1),{steering:[steering],followUp:[]});phase="followup";send({id:"followup",type:"follow_up",message:followUp});}
  else if(phase==="followup"){ack(r,"followup","follow_up",{disposition:"queued"});assert.deepEqual(queueStates.at(-1),{steering:[steering],followUp:[followUp]});phase="pending";send({id:"pending",type:"get_state"});}
  else if(phase==="pending"){assert.equal(r.id,"pending");assert.equal(r.command,"get_state");assert.equal(r.success,true);assert.equal(r.data.sessionId,sessionId);assert.equal(r.data.isStreaming,true);assert.equal(r.data.pendingMessageCount,2);phase="clearing";send({id:"clear",type:"clear_queue"});}
  else if(phase==="clearing"){ack(r,"clear","clear_queue",{steering:[steering],followUp:[followUp]});assert.deepEqual(queueStates.at(-1),{steering:[],followUp:[]});phase="aborting";send({id:"abort",type:"abort"});}
  else if(phase==="aborting"){ack(r,"abort","abort",undefined);abortAck=true;finishAbort();}
  else if(phase==="final"){assert.equal(r.id,"final");assert.equal(r.command,"get_state");assert.equal(r.success,true);assertPiRpcIdleState(r.data,sessionId);assert.ok(!Object.hasOwn(r.data,"sessionFile"));phase="messages";send({id:"messages",type:"get_messages"});}
  else if(phase==="messages"){assert.equal(r.id,"messages");assert.equal(r.command,"get_messages");assert.equal(r.success,true);assert.doesNotMatch(JSON.stringify(r.data),/Synthetic unsent/);assert.equal(r.data.messages.filter(x=>x.role==="user").length,1);phase="done";child.stdin.end();}
  else assert.fail("unexpected response");
  return;
 }
 assert.equal(phase,"aborting");assert.ok(["message_update","message_end","turn_end","agent_end","agent_settled"].includes(r.type));
 if(r.type==="agent_settled"){assert.deepEqual(r,{type:"agent_settled",aborted:true});assert.equal(settled,false);settled=true;finishAbort();}
});
child.stdout.on("data",b=>{try{rawSize+=b.length;assert.ok(rawSize<=4*1024*1024);wire.push(b);decoder.push(b);}catch(e){fail(e);}});
child.stdout.on("end",()=>{try{decoder.end();ended=true;}catch(e){fail(e);}});
child.stderr.on("data",b=>{errSize+=b.length;if(errSize>65536)fail(Error("stderr bound"));else stderr.push(b);});
child.stdin.on("error",fail);child.on("error",fail);
const timer=setTimeout(()=>fail(Error("queue fixture timeout")),20000);send({id:"initial",type:"get_state"});
const [code,signal]=await new Promise(resolve=>child.on("close",(...a)=>resolve(a)));clearTimeout(timer);
const actualClose=remoteClosed;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
const raw=Buffer.concat(wire);
console.log(JSON.stringify({scenario:"nonempty-queue-clear-before-abort",piVersion:version.version,cliSha256:sha(readFileSync(args[0])),phase,code,signal,requests,requestBody,commands,records,queueStates,frames,sessionId,rawStdoutBase64:raw.toString("base64"),rawStdoutSha256:sha(raw),stderr:Buffer.concat(stderr).toString(),coreForeignQueueDenied:denied,remoteClosedBeforeCleanup:actualClose,settled,abortAck,failure:failure?.message??null,serverError:serverError?.message??null,externalInference:false,productionAuthority:false},null,2));
assert.ifError(failure);assert.ifError(serverError);assert.equal(code,0);assert.equal(signal,null);assert.equal(ended,true);assert.equal(phase,"done");assert.equal(denied,true);assert.equal(adapter.state(),"disconnected");assert.equal(actualClose,true);assert.equal(requests,1);assert.equal(settled,true);assert.equal(abortAck,true);
assert.deepEqual(queueStates,[{steering:[steering],followUp:[]},{steering:[steering],followUp:[followUp]},{steering:[],followUp:[]}]);
assert.deepEqual(commands.map(o=>o.type),["get_state","get_state","prompt","steer","follow_up","get_state","clear_queue","abort","get_state","get_messages"]);
assert.ok(frames.some(f=>f.kind==="run.started"));assert.ok(!frames.some(f=>f.kind==="run.ended"||f.operation==="cancelRun"));assert.doesNotMatch(JSON.stringify(frames),/Synthetic unsent/);
