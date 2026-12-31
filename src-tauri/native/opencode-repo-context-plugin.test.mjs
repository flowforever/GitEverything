import assert from "node:assert/strict";
import test from "node:test";
import {createBridgePlugin} from "./opencode-repo-context-plugin.mjs";
const gen="1234567890abcdef".repeat(2), nonce="a".repeat(64), receipt="b".repeat(64);
const directory="/fixture/repo", sessionID="ses_fixture", messageID="msg_fixture", callID="call_fixture";
const endpoint="/tmp/ge-oc-capability-"+"c".repeat(32)+".sock";
const value={repository:"repo",worktree:"main",base:"d".repeat(40),head:"e".repeat(40),generation:"1"};
function setupContext(overrides={}){
  let tool, disposed=false;
  return {ctx:{app:{version:"2.3.2"},location:{directory},options:{endpoint,generation:gen,sessionID,directory},
    tool:{async transform(fn){fn({add(t){tool=t;}});return{async dispose(){disposed=true}}}},...overrides},tool:()=>tool,disposed:()=>disposed};
}
function invocation(overrides={}){return{sessionID,messageID,id:callID,agent:"build",signal:new AbortController().signal,...overrides}}
function channel(changes={}){
  let request,accepted=false,closed=false,reads=0;const writes=[];
  const join=()=>({protocol:request.protocol,generation:request.generation,sessionID:request.sessionID,messageID:request.messageID,callID:request.callID,nonce:request.nonce});
  return {writes,closed:()=>closed,
    async write(v){writes.push(v);if(v.type==="invoke") request=v;else{assert.equal(v.type,"accept");assert.deepEqual(v,{type:"accept",...join(),receipt});accepted=true}},
    async read(){++reads;if(reads%2===1)return{type:"offer",...join(),receipt,...(changes.offer??{})};
      assert.ok(accepted);return{type:"result",...join(),receipt,value,...(changes.result??{})}},
    close(){closed=true},
  }
}
const make=(c,platform="linux")=>createBridgePlugin(async()=>c,()=>nonce,platform);
test("exact fixed tool, one native offer/accept and only typed model content",async()=>{
  const c=channel(), fixture=setupContext();const clean=await make(c).setup(fixture.ctx),tool=fixture.tool();
  assert.equal(tool.name,"giteverything_repo_context");assert.deepEqual(tool.options,{codemode:false,permission:tool.name});assert.deepEqual(tool.input,{type:"object",properties:{},additionalProperties:false});
  assert.deepEqual(await tool.execute({},invocation()),{content:JSON.stringify(value)});
  assert.equal(c.writes.length,2);assert.deepEqual(c.writes[0],{type:"invoke",protocol:"ge-local-opencode-capability/1",generation:gen,sessionID,messageID,callID,nonce,capability:"giteverything.repo-context",version:"1.0.0",operation:"read-context",contractDigest:"fc335c28ca9327f210af431c6d75a421299dbfe82662a9a89d31b1c7b8662de6",args:null});
  await assert.rejects(()=>tool.execute({},invocation()));assert.equal(c.writes.length,2);
  await clean();assert.ok(c.closed()&&fixture.disposed());
});
test("wrong version/location/bootstrap, arbitrary URL or extra option denied before registration",async()=>{
  for(const f of [setupContext({app:{version:"2.3.3"}}),setupContext({location:{directory:"/foreign"}}),setupContext({options:{endpoint:"http://127.0.0.1/",generation:gen,sessionID,directory}}),setupContext({options:{endpoint,generation:gen,sessionID,directory,token:"forbidden"}})]){
    await assert.rejects(()=>make(channel()).setup(f.ctx));assert.equal(f.tool(),undefined);
  }
});
test("invalid model args and foreign/cancelled callback never reach native channel",async()=>{
  const c=channel(),f=setupContext();await make(c).setup(f.ctx);const tool=f.tool();
  const abort=new AbortController();abort.abort();
  for(const [args,ctx] of [[{read:"all"},invocation()],[{},invocation({sessionID:"ses_foreign"})],[{},invocation({messageID:"foreign"})],[{},invocation({id:"bad\ncall"})],[{},invocation({signal:abort.signal})]])await assert.rejects(()=>tool.execute(args,ctx));
  assert.equal(c.writes.length,0);
});
test("foreign offer or tampered result retires channel without model-visible data",async()=>{
  for(const c of [channel({offer:{nonce:"f".repeat(64)}}),channel({result:{receipt:"f".repeat(64)}}),channel({result:{value:{...value,secret:"never"}}}),channel({result:{value:{...value,base:"wrong"}}})]){
    const f=setupContext();await make(c).setup(f.ctx);await assert.rejects(()=>f.tool().execute({},invocation()));assert.ok(c.closed());await assert.rejects(()=>f.tool().execute({},invocation({id:"call_next"})));
  }
});
test("parallel callback denied while only one accepted native request is live",async()=>{
  let resolve;const c=channel();const old=c.read;let first=true;
  c.read=async()=>{if(first){first=false;await new Promise(r=>resolve=r)}return old.call(c)};
  const f=setupContext();await make(c).setup(f.ctx);const pending=f.tool().execute({},invocation());
  while(!resolve)await new Promise(r=>setImmediate(r));
  await assert.rejects(()=>f.tool().execute({},invocation({id:"call_parallel"})));resolve();assert.deepEqual(await pending,{content:JSON.stringify(value)});assert.equal(c.writes.length,2);
});
test("abort while native offer pending destroys exact channel and blocks acceptance",async()=>{
  const c=channel();let reject; c.read=()=>new Promise((_,r)=>{reject=r});const old=c.close;c.close=()=>{old();reject?.(new Error("closed"))};
  const f=setupContext();await make(c).setup(f.ctx);const ctrl=new AbortController();const pending=f.tool().execute({},invocation({signal:ctrl.signal}));
  while(!reject)await new Promise(r=>setImmediate(r));ctrl.abort();await assert.rejects(()=>pending);assert.ok(c.closed());assert.equal(c.writes.length,1);
});
test("Windows local named-pipe bootstrap accepted, foreign arbitrary path denied",async()=>{
  const local="\\\\.\\pipe\\ge-oc-capability-"+"c".repeat(32);
  const c=channel(),f=setupContext({options:{endpoint:local,generation:gen,sessionID,directory}});await make(c,"win32").setup(f.ctx);assert.ok(f.tool());
  assert.deepEqual(await f.tool().execute({},invocation()),{content:JSON.stringify(value)});assert.equal(c.writes.length,2);
  await assert.rejects(()=>f.tool().execute({},invocation()));assert.equal(c.writes.length,2);
  const bad=setupContext({options:{endpoint:"\\\\server\\pipe\\ge-oc-capability-"+"c".repeat(32),generation:gen,sessionID,directory}});await assert.rejects(()=>make(channel(),"win32").setup(bad.ctx));
});
