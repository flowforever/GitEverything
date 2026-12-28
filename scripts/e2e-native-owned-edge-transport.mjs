import assert from "node:assert/strict";
import path from "node:path";
import {spawn,spawnSync} from "node:child_process";
import {validatePlan} from "./e2e-native-owned-edge-journey.mjs";
export function validateReceipt(receipt,plan,state,viewport,platform,pid){
 assert.ok(Array.isArray(receipt)&&receipt.length===plan.length);
 const first=receipt[0];
 assert.ok(Number.isSafeInteger(first.pid)&&first.pid>0 && (pid==null||first.pid===pid));
 assert.ok(/^[1-9]\d*$/.test(String(first.windowID)));
 for(const [i,r] of receipt.entries()){
  assert.equal(r.index,i);assert.equal(r.sign,plan[i].sign);assert.equal(r.pause,plan[i].pause);
  if(plan[i].wheelData!==undefined){assert.equal(platform,"win32");assert.equal(r.wheelData,plan[i].wheelData);}
  assert.equal(r.pid,first.pid);assert.equal(r.windowID,first.windowID);assert.equal(r.x,first.x);assert.equal(r.y,first.y);
  assert.ok(Number.isFinite(r.x)&&Number.isFinite(r.y)&&Number.isFinite(r.uptime));
  assert.equal(r.existingGrant,true);assert.equal(r.permissionsChanged,false);assert.equal(r.globalInputPosted,platform!=="darwin");
  if(platform==="linux"){
   assert.equal(r.privateXvfb,true);assert.equal(r.activeClient,r.windowID);
   assert.ok(Array.isArray(r.pointerAncestry)&&r.pointerAncestry.length>=2&&r.pointerAncestry.length<=32&&new Set(r.pointerAncestry).size===r.pointerAncestry.length&&r.pointerAncestry.every(x=>typeof x==="string"&&/^[1-9]\d*$/.test(x))&&r.pointerAncestry[0]!==r.windowID&&r.pointerAncestry.includes(r.windowID),"exact pointer ancestry lacks owned active client");
  }
  if(i)assert.ok(r.uptime>=receipt[i-1].uptime);
 }
 if(platform!=="linux"){
  assert.equal(first.x,viewport.nativeWindow.innerX+state.x);
  assert.equal(first.y,viewport.nativeWindow.innerY+state.y);
 }
 return receipt;
}
export async function nativeViewport(api,state){
 const v=await api("POST","/execute/async",{script:`
 const done=arguments[arguments.length-1],label="main";
 const read=name=>window.__TAURI_INTERNALS__.invoke("plugin:window|"+name,{label});
 const names=["inner_position","inner_size","outer_position","outer_size","scale_factor"];
 Promise.allSettled(names.map(read)).then(results=>{
 const nativeQueries=Object.fromEntries(results.map((r,i)=>[names[i],r.status==="fulfilled"?{status:r.status,value:r.value}:{status:r.status,error:String(r.reason).slice(0,500)}]));
 const [ip,is,op,os,scale]=results.map(r=>r.status==="fulfilled"?r.value:null);
 done({x:arguments[0].x,y:arguments[0].y,screenX:screenX,screenY:screenY,innerWidth,innerHeight,outerWidth,outerHeight,devicePixelRatio,nativeQueries,nativeWindow:{label,scale,innerX:ip?.x,innerY:ip?.y,innerWidth:is?.width,innerHeight:is?.height,outerX:op?.x,outerY:op?.y,outerWidth:os?.width,outerHeight:os?.height}});
 },e=>done({error:String(e).slice(0,500)}));`,args:[{x:state.x,y:state.y}]});
 const allNativeQueries=["inner_position","inner_size","outer_position","outer_size","scale_factor"].every(name=>v?.nativeQueries?.[name]?.status==="fulfilled");
 if(!(v&&!v.error&&allNativeQueries&&v.x===state.x&&v.y===state.y&&v.innerWidth===state.width&&v.innerHeight===state.height&&v.devicePixelRatio===1&&v.nativeWindow?.scale===1&&v.nativeWindow.innerWidth===v.innerWidth&&v.nativeWindow.innerHeight===v.innerHeight)){
  const error=Error("exact native CSS viewport unavailable");
  error.raw={viewport:v??null,expected:{x:state.x,y:state.y,width:state.width,height:state.height,dpr:state.dpr},receipt:null,nativeInputPosted:false};
  throw error;
 }
 return v;
}
export async function sendOwnedNativeWheel({api,phase,plan,state,pid=null}){
 validatePlan(phase,plan);
 const platform=process.platform, e=process.env;
 assert.ok(["linux","win32","darwin"].includes(platform));
 if(phase==="boundary-coast"){assert.equal(platform,"win32");assert.equal(e.GE_OWNED_EDGE_COAST_ONLY,"1");}
 assert.equal(e.GITHUB_ACTIONS,"true");assert.equal(e.RUNNER_ENVIRONMENT,"github-hosted");
 if(platform!=="linux"){assert.equal(e.GITHUB_REF,"refs/heads/test/e2e-native-functional-frozen");assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch")}
 assert.equal(e.RUNNER_OS,{linux:"Linux",win32:"Windows",darwin:"macOS"}[platform]);
 if(platform==="linux"){assert.equal(e.GE_NATIVE_SCENARIO,"repo-edge-native");assert.equal(e.GE_NATIVE_NETWORK_ISOLATED,"1")}
 else assert.equal(e.GE_FROZEN_DESKTOP_SCENARIO,"desktop-repo-edge-native");
 let viewport;
 try{viewport=platform==="linux"?{x:state.x,y:state.y,innerWidth:state.width,innerHeight:state.height,devicePixelRatio:state.dpr}:await nativeViewport(api,state)}
 catch(error){
  if(platform==="darwin"&&error.raw){
   // Fail closed regardless of the diagnostic result. The already pinned
   // compiled helper is allowed only to inspect its own current Quartz frame.
   const probe=spawnSync(path.join(e.GE_NATIVE_DIR,"owned-edge-macos"),[],{env:{...e,GE_OWNED_EDGE_DIAGNOSTIC_ONLY:"1"},encoding:"utf8",timeout:15000,maxBuffer:8192,windowsHide:true});
   let observation=null;try{observation=JSON.parse(probe.stdout)}catch{}
   error.raw.ownedQuartzDiagnostic={observation,exit:probe.status,signal:probe.signal,stderr:String(probe.stderr??probe.error?.message??"").slice(0,2000)};
  }
  throw error;
 }
 const cmd=platform==="linux"?"/usr/bin/python3":platform==="darwin"?path.join(e.GE_NATIVE_DIR,"owned-edge-macos"):path.win32.join(e.WINDIR,"System32","WindowsPowerShell","v1.0","powershell.exe");
 const args=platform==="linux"?["-I","scripts/e2e-native-owned-edge-linux.py"]:platform==="darwin"?[]:["-NoProfile","-NonInteractive","-File","scripts/e2e-native-owned-edge-windows.ps1"];
 const result=await new Promise(resolve=>{
  const p=spawn(cmd,args,{env:{...e,GE_OWNED_EDGE_PHASE:phase,GE_OWNED_EDGE_PLAN_JSON:JSON.stringify(plan),GE_OWNED_EDGE_VIEWPORT_JSON:JSON.stringify(viewport)},windowsHide:true,stdio:["ignore","pipe","pipe"]});let out="",err="",failure=null;
  const timer=setTimeout(()=>{failure="bounded native helper timeout";p.kill()},20000);
  p.stdout.on("data",v=>{out+=String(v);if(out.length>65536){failure="native receipt overflow";p.kill()}});
  p.stderr.on("data",v=>{err+=String(v);if(err.length>8192){failure="native error overflow";p.kill()}});
  p.on("error",e=>failure=e.message);p.on("close",(code,signal)=>{clearTimeout(timer);resolve({code,signal,failure,out,err})});
 });
 let receipt;
 try{receipt=result.out.trim().split(/\r?\n/).map(JSON.parse);assert.ok(result.code===0&&!result.signal&&!result.failure);validateReceipt(receipt,plan,state,viewport,platform,pid)}
 catch(error){const x=Error("Native wheel helper/receipt refused: "+error.message);x.raw={viewport,receipt:receipt??null,exit:result.code,signal:result.signal,failure:result.failure,stderr:result.err.slice(0,2000)};throw x}
 return {viewport,receipt};
}
