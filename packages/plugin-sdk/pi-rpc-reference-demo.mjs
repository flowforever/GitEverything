#!/usr/bin/env node
// Developer conformance demonstration: ONLY the exact checked-in synthetic
// fixture is ever spawned. No arbitrary command, Pi install, login or provider.
import {spawn} from "node:child_process";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {createPiRpcReference,createPiRpcReferenceDecoder,PI_RPC_REFERENCE_SCOPE,PI_RPC_REFERENCE_VERSION,PI_RPC_REFERENCE_COMMIT} from "./pi-rpc-reference.mjs";
const allowed=["cancel","complete","error","foreign-session","queued","retry","late","bad-abort","foreign-queue","switch-cancelled","switch-completed","tool-complete","tool-error","tool-run-failure","tool-cancel","tool-foreign","tool-order","tool-args","tool-result","tool-late","dirty-session"];
export function fixtureBinding(){return {ref:{adapterId:"fixture.pi",connectionId:"synthetic-connection",accountId:"synthetic-account",repoId:"synthetic-repo",worktreeId:"synthetic-worktree",generation:"synthetic-generation",sessionId:"synthetic-pi-session"},transportId:"synthetic-transport",runId:"synthetic-run"};}
export async function runPiRpcReferenceFixture(scenario){
  return runFixedFixture(scenario,false);
}
/** The same fixed private newly spawned fixture; explicit registration
 * declaration is not provider discovery, session resume or a grant. */
export async function runPiRpcReferenceConformanceFixture(scenario){
  return runFixedFixture(scenario,true);
}
// Recovery inspection is restricted to the exact checked-in synthetic
// scenario; the normal driver still rejects foreign queued work.
export async function runPiRpcRecoveryFixture(){
  return runFixedFixture("foreign-queue",false,true);
}
async function runFixedFixture(scenario,registerFreshFixture,inspectRecovery=false){

  if(!allowed.includes(scenario))throw Error("synthetic-fixture-scenario");
  const adapter=createPiRpcReference({scope:PI_RPC_REFERENCE_SCOPE,version:PI_RPC_REFERENCE_VERSION,sourceCommit:PI_RPC_REFERENCE_COMMIT,binding:fixtureBinding(),requestedCapabilities:[...(registerFreshFixture?["startSession"]:[]),"subscribeEvents","sendMessage","cancelRun"]});
  const cwd=mkdtempSync(join(tmpdir(),"ge-pi-rpc-reference-"));
  try{
    return await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,[fileURLToPath(new URL("./pi-rpc-reference.fixture.mjs",import.meta.url)),scenario],{cwd,env:{},stdio:["pipe","pipe","pipe"],shell:false,windowsHide:true});
      const outputs=[],commands=[];let failure=null,ended=false,stdinClosed=false,stderrBytes=0,cancelled=false,started=false;
      function fail(e){if(!failure)failure=e;adapter.disconnect();child.kill();}
      const timer=setTimeout(()=>fail(Error("synthetic-fixture-timeout")),5000);
      const write=()=>{
        for(const b of adapter.takeCommands()){
          commands.push(JSON.parse(b.toString("utf8")).type);
          // Total protocol output is bounded; never buffer an unbounded pipe.
          if(!child.stdin.write(b))throw Error("synthetic-fixture-backpressure");
        }
      };
      const decoder=createPiRpcReferenceDecoder(record=>{
        adapter.accept(record);
        const frames=adapter.takeFrames();outputs.push(...frames);
        if(adapter.state()==="ready"&&!started){started=true;adapter.prompt("Synthetic reference prompt");}
        if(["cancel","bad-abort","foreign-queue","tool-cancel"].includes(scenario)&&!cancelled&&frames.some(f=>f.kind==="message.delta")){cancelled=true;adapter.cancel();}
        write();
        if(["completed","failed","cancelled"].includes(adapter.state())&&!stdinClosed){stdinClosed=true;child.stdin.end();}
      });
      child.stdout.on("data",chunk=>{if(!failure)try{decoder.push(chunk);}catch(e){fail(e);}});
      child.stdout.on("end",()=>{if(!failure)try{decoder.end();ended=true;}catch(e){fail(e);}});
      child.stderr.on("data",chunk=>{stderrBytes+=chunk.length;if(stderrBytes>65536)fail(Error("synthetic-fixture-stderr-limit"));});
      child.stdin.on("error",fail);child.stdout.on("error",fail);child.on("error",fail);
      child.on("close",(code,signal)=>{
        clearTimeout(timer);
        if(failure){
          if(inspectRecovery&&failure.message==="pi-rpc-reference:foreign-queued-work"&&adapter.state()==="disconnected"){
            return resolve({state:adapter.state(),commands,frames:outputs,recovery:adapter.takeRecoveredDrafts(),secondRecovery:adapter.takeRecoveredDrafts(),childClosed:true});
          }
          return reject(failure);
        }
        if(code!==0||signal||!ended||!stdinClosed||stderrBytes!==0||!["completed","failed","cancelled"].includes(adapter.state()))return reject(Error("synthetic-fixture-incomplete"));
        resolve({scope:PI_RPC_REFERENCE_SCOPE,piProtocolVersion:PI_RPC_REFERENCE_VERSION,piProtocolCommit:PI_RPC_REFERENCE_COMMIT,syntheticSubprocess:true,providerInteropVerified:false,nativeAuthority:false,releaseEligible:false,childExit:code,commands,frames:outputs,terminal:adapter.state(),capabilities:adapter.capabilities});
      });
      try{adapter.start();write();}catch(e){fail(e);}
    });
  }finally{rmSync(cwd,{recursive:true,force:true});}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const scenario=process.argv[2];
  if(process.argv.length!==3||!["cancel","complete","error"].includes(scenario)){
    process.stderr.write("usage: node pi-rpc-reference-demo.mjs cancel|complete|error (synthetic only)\n");process.exitCode=2;
  }else{
    try{process.stdout.write(JSON.stringify(await runPiRpcReferenceFixture(scenario))+"\n");}
    catch{process.stderr.write("synthetic-fixture-rejected\n");process.exitCode=1;}
  }
}
