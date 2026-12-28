import test from "node:test";
import assert from "node:assert/strict";
import {createPiRpcReference,createPiRpcReferenceDecoder,PI_RPC_REFERENCE_SCOPE,PI_RPC_REFERENCE_VERSION,PI_RPC_REFERENCE_COMMIT} from "@giteverything/plugin-sdk/pi-rpc-reference";
import {fixtureBinding,runPiRpcReferenceFixture} from "./pi-rpc-reference-demo.mjs";
const opts=()=>({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding:fixtureBinding(),requestedCapabilities:["subscribeEvents","sendMessage","cancelRun"]});
const rpc=(id,command,data)=>({id,type:"response",command,success:true,...(data===undefined?{}:{data})});
const commands=a=>a.takeCommands().map(b=>JSON.parse(b.toString("utf8")));
const idle=()=>({sessionId:"synthetic-pi-session",isStreaming:false,isCompacting:false,pendingMessageCount:0});
const user={role:"user",content:"Synthetic reference prompt"};
const final=(stopReason="aborted")=>({role:"assistant",content:[{type:"text",text:"hello"}],stopReason});
function working(a,ackFirst=false){
 a.start();assert.deepEqual(commands(a),[{id:"pi-fixture-1",type:"get_state"}]);
 a.accept(rpc("pi-fixture-1","get_state",idle()));assert.equal(a.state(),"ready");assert.equal(a.takeFrames()[0].type,"hello");
 a.prompt(user.content);assert.deepEqual(commands(a),[{id:"pi-fixture-2",type:"prompt",message:user.content}]);
 if(ackFirst)a.accept(rpc("pi-fixture-2","prompt",{disposition:"started"}));
 a.accept({type:"agent_start"});
 if(!ackFirst)a.accept(rpc("pi-fixture-2","prompt",{disposition:"started"}));
 a.accept({type:"turn_start"});a.accept({type:"message_start",message:user});a.accept({type:"message_end",message:user});a.accept({type:"message_start",message:{role:"assistant",content:[],stopReason:"pending"}});
 for(const assistantMessageEvent of [{type:"text_start",contentIndex:0},{type:"text_delta",contentIndex:0,delta:"hello"},{type:"text_end",contentIndex:0,content:"hello"}])a.accept({type:"message_update",usage:{input:0,output:0},assistantMessageEvent});
 return a;
}
function end(a,reason="aborted"){
 const m=final(reason);a.accept({type:"message_end",message:m});a.accept({type:"turn_end",message:m,toolResults:[]});a.accept({type:"agent_end",messages:[user,m],willRetry:false});
}
test("actual fixed subprocess negotiates exact synthetic session, stream, queue-clear, abort, recheck and terminal",async()=>{
 const r=await runPiRpcReferenceFixture("cancel"),b=fixtureBinding();
 assert.deepEqual(r.commands,["get_state","prompt","clear_queue","abort","get_state"]);
 assert.equal(r.childExit,0);assert.equal(r.syntheticSubprocess,true);assert.equal(r.terminal,"cancelled");
 assert.equal(r.providerInteropVerified,false);assert.equal(r.nativeAuthority,false);assert.equal(r.releaseEligible,false);
 assert.deepEqual(r.frames[0].capabilities,["subscribeEvents","sendMessage","cancelRun"]);
 assert.equal(Object.values(r.capabilities).filter(v=>v==="unsupported").length,12);
 for(const frame of r.frames.slice(1)){for(const [k,v] of Object.entries(b.ref))assert.equal(frame[k],v);assert.equal(frame.runId,b.runId);}
 assert.deepEqual(r.frames.filter(f=>f.type==="event").map(f=>[f.seq,f.kind]),[[1,"run.started"],[2,"message.delta"],[3,"run.ended"]]);
 assert.equal(r.frames[3].payload.text,"Synthetic 你好 \u2028second line");
 assert.equal(r.frames.at(-2).operation,"cancelRun");assert.equal(r.frames.at(-2).state,"handled");assert.equal(r.frames.at(-1).payload.state,"cancelled");
});
test("actual fixed subprocess reports completed versus provider-shaped failed without cancellation or fake usage",async()=>{
 for(const [scenario,state] of [["complete","completed"],["error","failed"]]){
   const r=await runPiRpcReferenceFixture(scenario);assert.equal(r.terminal,state);assert.deepEqual(r.commands,["get_state","prompt","get_state"]);
   assert.equal(r.frames.at(-1).payload.state,state);assert.equal(r.capabilities.usage,"unsupported");assert.equal(r.frames.some(f=>f.operation==="cancelRun"),false);
 }
});
test("actual fixed subprocess denies foreign session, queued prompt, retry, late events, wrong abort and foreign queued work",async()=>{
 for(const scenario of ["foreign-session","queued","retry","late","bad-abort","foreign-queue"])await assert.rejects(runPiRpcReferenceFixture(scenario),/pi-rpc-reference:/);
});
test("version and source pinned exactly; synthetic capability subset copied; all other contexts denied",()=>{
 for(const patch of [{scope:"production"},{version:"1.12.1"},{sourceCommit:"a".repeat(40)},{requestedCapabilities:["subscribeEvents","sendMessage","usage"]},{requestedCapabilities:["sendMessage"]},{requestedCapabilities:["subscribeEvents","sendMessage","sendMessage"]}])assert.throws(()=>createPiRpcReference({...opts(),...patch}));
 const config=opts();config.requestedCapabilities=["subscribeEvents","sendMessage"];
 const a=createPiRpcReference(config);config.requestedCapabilities.push("cancelRun");config.binding.ref.sessionId="foreign";
 working(a);assert.equal(a.capabilities.cancelRun,"unsupported");assert.throws(()=>a.cancel(),/cancel-unsupported/);
});
test("prompt response and low-level agent_end are nonterminal; abort acknowledgment plus settled still require same idle session",()=>{
 const a=working(createPiRpcReference(opts()),true);
 a.cancel();assert.deepEqual(commands(a),[{id:"pi-fixture-3",type:"clear_queue"}]);a.accept(rpc("pi-fixture-3","clear_queue",{steering:[],followUp:[]}));
 assert.deepEqual(commands(a),[{id:"pi-fixture-4",type:"abort"}]);
 end(a);assert.equal(a.state(),"cancelling");assert.equal(a.takeFrames().some(f=>f.kind==="run.ended"),false);
 a.accept({type:"agent_settled",aborted:true});assert.equal(a.state(),"cancelling");
 a.accept(rpc("pi-fixture-4","abort"));assert.equal(a.state(),"verifying");
 assert.deepEqual(commands(a),[{id:"pi-fixture-5",type:"get_state"}]);assert.equal(a.takeFrames().some(f=>f.kind==="run.ended"),false);
 a.accept(rpc("pi-fixture-5","get_state",idle()));assert.equal(a.state(),"cancelled");assert.equal(a.takeFrames()[0].payload.state,"cancelled");
 assert.throws(()=>a.accept({type:"agent_start"}));assert.equal(a.state(),"disconnected");
});
test("foreign/stale response, busy or queued session, duplicate start and unverified events permanently disconnect",()=>{
 for(const data of [{...idle(),sessionId:"other"},{...idle(),isStreaming:true},{...idle(),pendingMessageCount:1},{...idle(),isCompacting:true}]){
   const a=createPiRpcReference(opts());a.start();commands(a);assert.throws(()=>a.accept(rpc("pi-fixture-1","get_state",data)));assert.equal(a.state(),"disconnected");
 }
 for(const r of [{type:"agent_start"},{type:"tool_execution_start",toolCallId:"x",toolName:"bash",args:{}},{type:"message_update",usage:{},assistantMessageEvent:{type:"text_delta",contentIndex:1,delta:"foreign"}},rpc("pi-fixture-2","prompt",{disposition:"started"})]){
   const a=working(createPiRpcReference(opts()));assert.throws(()=>a.accept(r));assert.equal(a.state(),"disconnected");assert.deepEqual(a.takeFrames(),[]);
 }
});
test("LF decoder handles byte fragments, CRLF and Unicode separators; duplicate/oversize/truncation/invalid UTF8 denied",()=>{
 const rows=[],d=createPiRpcReferenceDecoder(r=>rows.push(r)),raw=Buffer.from('{"type":"response","data":"你好\u2028\u2029"}\r\n{"type":"agent_start"}\n');
 for(const byte of raw)d.push(Buffer.from([byte]));d.end();assert.deepEqual(rows,[{type:"response",data:"你好\u2028\u2029"},{type:"agent_start"}]);
 for(const raw of [Buffer.from('{"type":"a","type":"b"}\n'),Buffer.from('\n'),Buffer.from('{}\r {}\n'),Buffer.from([123,34,120,34,58,34,0xc3,0x28,34,125,10]),Buffer.alloc(65539,65)]){
   const x=createPiRpcReferenceDecoder(()=>{});assert.throws(()=>x.push(raw));assert.throws(()=>x.push(Buffer.from("{}\n")),/stream-limit/);
 }
 const x=createPiRpcReferenceDecoder(()=>{});x.push(Buffer.from('{"type":"response"}'));assert.throws(()=>x.end(),/truncated/);
});
