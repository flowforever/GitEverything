// Fixed isolated Pi session-history fixture. No production session binding.
import {spawn} from "node:child_process";
import {readFileSync,writeFileSync,readdirSync,lstatSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {createPiRpcReferenceDecoder,assertPiRpcIdleState,assertPiRpcEmptyQueueUpdate,createPiRpcReference,PI_RPC_REFERENCE_SCOPE,PI_RPC_REFERENCE_VERSION,PI_RPC_REFERENCE_COMMIT} from "/sdkrepo/plugin-sdk/pi-rpc-reference.mjs";
const sha=v=>createHash("sha256").update(v).digest("hex");
const timestamp="2026-01-01T00:00:00.000Z";
const ids=["11111111-1111-4111-8111-111111111111","22222222-2222-4222-8222-222222222222"];
const paths=["/state/sessions/a.jsonl","/state/sessions/b.jsonl"];
const entries=ids.map((id,i)=>({type:"message",id:i?"bbbbbbbb":"aaaaaaaa",parentId:null,timestamp,message:{role:"user",content:[{type:"text",text:i?"Synthetic history B":"Synthetic history A"}],timestamp:1767225600000}}));
const rawFiles=ids.map((id,i)=>Buffer.from([JSON.stringify({type:"session",version:3,id,timestamp,cwd:"/state/worktree"}),JSON.stringify(entries[i])].join("\n")+"\n"));
assert.deepEqual(readdirSync("/state/sessions"),[]);
for(let i=0;i<2;i++)writeFileSync(paths[i],rawFiles[i],{mode:0o600,flag:"wx"});
assert.equal(readFileSync("/proc/net/dev","utf8").split("\n").slice(2).filter(x=>x.trim()).length,1);
assert.match(readFileSync("/proc/net/dev","utf8"),/\blo:/);
assert.equal(readFileSync("/proc/net/route","utf8").trim().split("\n").length,1);
const args=["/install/@earendil-works/pi-coding-agent/dist/bundle/cli.js","--mode","rpc","--agent-dir","/state/agent","--session-dir","/state/sessions","--no-session","--no-tools","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--no-context-files"];
const env={HOME:"/state/home",PATH:"/runtime/bin:/usr/bin:/bin",XDG_CONFIG_HOME:"/state/home/config",XDG_DATA_HOME:"/state/home/data",XDG_CACHE_HOME:"/state/home/cache",TMPDIR:"/state/home",NODE_DISABLE_COMPILE_CACHE:"1"};
const version=JSON.parse(readFileSync("/install/@earendil-works/pi-coding-agent/package.json","utf8"));
assert.equal(version.version,"1.12.0");
// The actual v1.12.0 runtime opens a persisted SessionManager even after
// --no-session startup and may append one off-thinking metadata entry on
// resume. Never treat this path as immutable or allow rewritten history.
const observed=[[],[]],visits=[0,0];
function fixedFiles(){
 assert.deepEqual(readdirSync("/state/sessions").sort(),["a.jsonl","b.jsonl"]);
 for(let i=0;i<2;i++){
  const s=lstatSync(paths[i]);assert.ok(s.isFile()&&s.nlink===1&&(s.mode&0o777)===0o600&&s.size<=4096);
  const b=readFileSync(paths[i]);assert.deepEqual(b.subarray(0,rawFiles[i].length),rawFiles[i]);
  const suffix=b.subarray(rawFiles[i].length).toString("utf8");
  const next=suffix? suffix.trimEnd().split("\n").map(JSON.parse):[];
  assert.deepEqual(next.slice(0,observed[i].length),observed[i]);assert.ok(next.length>=observed[i].length&&next.length<=visits[i]);
  let parent=entries[i].id;const seen=new Set([parent]);
  for(const e of next){assert.deepEqual(Object.keys(e).sort(),["id","parentId","thinkingLevel","timestamp","type"]);assert.equal(e.type,"thinking_level_change");assert.equal(e.thinkingLevel,"off");assert.equal(e.parentId,parent);assert.match(e.id,/^[0-9a-f]{8}$/);assert.ok(!seen.has(e.id));assert.equal(new Date(e.timestamp).toISOString(),e.timestamp);seen.add(e.id);parent=e.id;}
  observed[i]=next;
 }
}

async function run(commands,initialIndex){
 const child=spawn("/runtime/bin/node",args,{cwd:"/state/worktree",env,stdio:["pipe","pipe","pipe"],shell:false});
 const transcript=[],wire=[],stderr=[];let offset=0,size=0,errSize=0,ended=false,failure=null,active=initialIndex,initialId;
 function fail(e){failure??=e;child.kill("SIGKILL");}
 function send(){child.stdin.write(JSON.stringify({id:"session-"+(offset+1),...commands[offset]})+"\n");}
 const decoder=createPiRpcReferenceDecoder(r=>{
   const cmd=commands[offset];
   if(r.type==="queue_update"){assertPiRpcEmptyQueueUpdate(r);assert.ok(cmd.type==="switch_session"||cmd.type==="clear_queue");transcript.push(r);return;}
   assert.equal(r.type,"response");assert.equal(r.id,"session-"+(offset+1));assert.equal(r.command,cmd.type);assert.equal(r.success,true);
   if(cmd.type==="get_state"){
     assert.equal(r.data.model?.provider,"unknown");assert.equal(r.data.model?.baseUrl,"");
     if(active===null){initialId=r.data.sessionId;assert.ok(!ids.includes(initialId));assertPiRpcIdleState(r.data,initialId);assert.equal(r.data.messageCount,0);}
     else {assertPiRpcIdleState(r.data,ids[active]);assert.equal(r.data.messageCount,1);if(Object.hasOwn(r.data,"sessionFile"))assert.equal(r.data.sessionFile,paths[active]);}
   }else if(cmd.type==="switch_session"){
     assert.deepEqual(r.data,{cancelled:false});active=paths.indexOf(cmd.sessionPath);assert.ok(active>=0);visits[active]++;fixedFiles();
   }else if(cmd.type==="get_entries"){
     assert.notEqual(active,null);fixedFiles();const actual=[entries[active],...observed[active]];assert.deepEqual(r.data,{entries:actual,leafId:actual.at(-1).id});
   }
   transcript.push(r);offset++;if(offset===commands.length)child.stdin.end();else send();
 });
 child.stdout.on("data",b=>{try{size+=b.length;assert.ok(size<=4*1024*1024);wire.push(b);decoder.push(b);}catch(e){fail(e);}});
 child.stdout.on("end",()=>{try{decoder.end();ended=true;}catch(e){fail(e);}});
 child.stderr.on("data",b=>{errSize+=b.length;if(errSize>65536)fail(Error("stderr bound"));else stderr.push(b);});
 child.on("error",fail);child.stdin.on("error",fail);
 const timer=setTimeout(()=>fail(Error("session fixture timeout")),15000);send();
 const [code,signal]=await new Promise(resolve=>child.on("close",(...a)=>resolve(a)));clearTimeout(timer);
 const raw=Buffer.concat(wire);
 if(failure||code!==0)console.error(JSON.stringify({commands,transcript,error:failure?.message,stderr:Buffer.concat(stderr).toString()}));
 assert.ifError(failure);assert.equal(code,0);assert.equal(signal,null);assert.equal(ended,true);assert.equal(offset,commands.length);fixedFiles();
 return {commands,transcript,rawStdoutBase64:raw.toString("base64"),rawStdoutSha256:sha(raw),stderr:Buffer.concat(stderr).toString(),code,initialId};
}
const state={type:"get_state"}, history={type:"get_entries"}, switchTo=i=>({type:"switch_session",sessionPath:paths[i]});
const first=await run([state,switchTo(0),state,history,switchTo(1),state,history,switchTo(0),state,history],null);
const second=await run([state,switchTo(0),state,history],null);
assert.notEqual(first.initialId,second.initialId);
// Existing Core-backed reference must not silently rebind a previously
// authorized synthetic session when Pi reports another session. Neither
// success nor cancelled switch is an accepted reference operation.
for(const cancelled of [false,true]){
 const reference=createPiRpcReference({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding:{ref:{adapterId:"fixture.pi",connectionId:"fixture-connection",accountId:"fixture-account",repoId:"fixture-repo",worktreeId:"fixture-worktree",generation:"fixture-generation",sessionId:ids[0]},transportId:"fixture-transport",runId:"fixture-run"},requestedCapabilities:["subscribeEvents","sendMessage","cancelRun"]});
 reference.start();const probe=JSON.parse(reference.takeCommands()[0]);
 reference.accept({type:"response",id:probe.id,command:"get_state",success:true,data:first.transcript.find(r=>r.command==="get_state"&&r.data.sessionId===ids[0]).data});
 reference.takeFrames();
 assert.throws(()=>reference.accept({type:"response",id:"session-foreign",command:"switch_session",success:true,data:{cancelled}}));
 assert.equal(reference.state(),"disconnected");assert.deepEqual(reference.takeFrames(),[]);assert.deepEqual(reference.takeCommands(),[]);
}
console.log(JSON.stringify({scenario:"session-switch-resume",piVersion:version.version,cliSha256:sha(readFileSync(args[0])),first,second,sessionIds:ids,sessionInitialSha256:rawFiles.map(sha),sessionSha256:paths.map(p=>sha(readFileSync(p))),appendedMetadata:observed,sessionHistoryPreserved:true,coreForeignSwitchDenied:true,actualCancelledSwitch:false,externalInference:false,productionAuthority:false},null,2));
