// Test-only fixed official v1.12.0 executable, never a provider launcher.
import {spawn,spawnSync} from "node:child_process";
import {createPiRpcReferenceDecoder,assertPiRpcEmptyQueueUpdate,assertPiRpcIdleState} from "/sdkrepo/plugin-sdk/pi-rpc-reference.mjs";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const args=["/install/@earendil-works/pi-coding-agent/dist/bundle/cli.js","--mode","rpc","--agent-dir","/state/agent","--session-dir","/state/sessions","--no-session","--no-tools","--no-extensions","--no-mcp","--no-skills","--no-prompt-templates","--no-themes","--no-context-files"];
assert.equal(readFileSync("/proc/net/dev","utf8").split("\n").slice(2).filter(x=>x.trim()).length,1);
assert.match(readFileSync("/proc/net/dev","utf8"),/\blo:/);
assert.equal(readFileSync("/proc/net/route","utf8").trim().split("\n").length,1);
const childEnv={HOME:"/state/home",PATH:"/runtime/bin:/usr/bin:/bin",XDG_CONFIG_HOME:"/state/home/config",XDG_DATA_HOME:"/state/home/data",XDG_CACHE_HOME:"/state/home/cache",TMPDIR:"/state/home",NODE_DISABLE_COMPILE_CACHE:"1"};
const sha=p=>createHash("sha256").update(readFileSync(p)).digest("hex");
const packageManifest=JSON.parse(readFileSync("/install/@earendil-works/pi-coding-agent/package.json","utf8"));
assert.equal(packageManifest.name,"@earendil-works/pi-coding-agent");assert.equal(packageManifest.version,"1.12.0");assert.equal(packageManifest.bin.pi,"dist/bundle/cli.js");
const executable=spawnSync("/runtime/bin/node",[args[0],"--version"],{cwd:"/state/worktree",env:childEnv,encoding:"utf8",timeout:5000,maxBuffer:4096,shell:false});
assert.equal(executable.status,0);assert.equal(executable.stdout.trim(),"1.12.0");assert.equal(executable.stderr,"");
const child=spawn("/runtime/bin/node",args,{cwd:"/state/worktree",env:childEnv,stdio:["pipe","pipe","pipe"],shell:false});
const transcript=[],unsolicited=[],raw=[],stderr=[];let rawBytes=0;let i=0,error=null,errBytes=0,ended=false;
const commands=["get_state","clear_queue","abort","get_state"];
const checkIdle=r=>{assertPiRpcIdleState(r.data,i===0?r.data.sessionId:transcript[0].data.sessionId);assert.equal(r.data.model?.provider,"unknown");assert.equal(r.data.model?.baseUrl,"");assert.equal(r.data.messageCount,0);assert.equal(Object.hasOwn(r.data,"sessionFile"),false);assert.match(r.data.sessionId,/^[0-9a-f-]{36}$/);};
const send=()=>child.stdin.write(JSON.stringify({id:"pi-real-"+(i+1),type:commands[i]})+"\n");
const decoder=createPiRpcReferenceDecoder(r=>{
 if(r.type==="queue_update"){assertPiRpcEmptyQueueUpdate(r);assert.equal(commands[i],"clear_queue");unsolicited.push({beforeCommand:commands[i],record:r});return;}
 assert.equal(r.type,"response");assert.equal(r.id,"pi-real-"+(i+1));assert.equal(r.command,commands[i]);assert.equal(r.success,true);
 if(i===0||i===3){checkIdle(r);if(i===3)assert.equal(r.data.sessionId,transcript[0].data.sessionId);}
 if(i===1)assert.deepEqual(r.data,{steering:[],followUp:[]});
 if(i===2)assert.deepEqual(Object.keys(r).sort(),["command","id","success","type"]);
 transcript.push(r);i++;if(i<commands.length)send();else child.stdin.end();
});
const fail=e=>{error??=e;child.kill("SIGKILL");};
child.stdout.on("data",b=>{try{rawBytes+=b.length;assert.ok(rawBytes<=4*1024*1024);raw.push(b);decoder.push(b);}catch(e){fail(e);}});child.stdout.on("end",()=>{try{decoder.end();ended=true;}catch(e){fail(e);}});
child.stderr.on("data",b=>{errBytes+=b.length;if(errBytes>65536)fail(Error("stderr bound"));else stderr.push(b);});
child.on("error",fail);child.stdin.on("error",fail);
const timer=setTimeout(()=>fail(Error("timeout")),12000);send();
child.on("close",(code,signal)=>{clearTimeout(timer);if(error)throw error;assert.equal(code,0);assert.equal(signal,null);assert.equal(ended,true);assert.equal(i,commands.length);assert.ok(unsolicited.length===1);
 const rawOut=Buffer.concat(raw),rawErr=Buffer.concat(stderr);
 console.log(JSON.stringify({args,version:executable.stdout.trim(),nodeVersion:process.version,childPid:child.pid,packageManifestSha256:sha("/install/@earendil-works/pi-coding-agent/package.json"),cliSha256:sha(args[0]),cliRuntimeSha256:sha("/install/@earendil-works/pi-coding-agent/dist/bundle/cli-runtime.js"),protocolTranscript:transcript,unsolicited,rawStdoutBase64:rawOut.toString("base64"),rawStdoutSha256:createHash("sha256").update(rawOut).digest("hex"),stderrBytes:errBytes,rawStderrBase64:rawErr.toString("base64"),childExit:code,realProviderRun:false,terminalEvent:false},null,2));});
