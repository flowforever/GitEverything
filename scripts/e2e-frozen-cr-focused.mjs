// Fresh frozen-source Renderer candidate ONLY; no production app package.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { build } from "vite";
import { sourceIdentity } from "./e2e-source-identity.mjs";
const groups=new Set();
const owner=process.geteuid();
const proc=(pid)=>{
  try{
    const dir="/proc/"+pid;
    const b=readFileSync(dir+"/stat","utf8");
    const fields=b.slice(b.lastIndexOf(")")+2).split(" ");
    assert.ok(fields.length>19);
    return {pid:Number(pid),state:fields[0],pgid:Number(fields[2]),sid:Number(fields[3]),start:fields[19],uid:statSync(dir).uid};
  }catch(e){if(["ENOENT","ESRCH","EACCES"].includes(e.code))return null;throw e;}
};
function groupState(g){
  const leader=proc(g.pid);
  const members=readdirSync("/proc").filter(x=>/^\d+$/.test(x)).map(proc).filter(x=>x&&(x.pgid===g.pid||x.sid===g.pid));
  const live=members.filter(x=>x.state!=="Z"&&x.state!=="X");
  const exactLeader=!!leader&&leader.uid===owner&&leader.pgid===g.pid&&leader.sid===g.pid&&leader.start===g.start;
  const knownSurvivor=live.some(x=>x.pgid===g.pid&&x.sid===g.pid&&x.uid===owner&&g.known.get(x.pid)===x.start);
  const foreign=!!leader&&!exactLeader||members.some(x=>x.uid!==owner||x.sid!==g.pid||x.pgid!==g.pid);
  const owned=!foreign&&(exactLeader||(!leader&&knownSurvivor));
  if(owned)for(const x of live)g.known.set(x.pid,x.start);
  return {owned,foreign,live:live.length,zombies:members.length-live.length};
}
function signalGroup(g,signal){
  const stat=groupState(g);
  if(!stat.live)return true;
  if(!stat.owned)return false;
  try{process.kill(-g.pid,signal);g.signals.push(signal);return true;}
  catch(e){if(e.code==="ESRCH")return true;throw e;}
}
async function cleanupGroup(g){
  clearInterval(g.monitor);
  let first=groupState(g),safe=true;
  if(first.live){
    safe=signalGroup(g,"SIGTERM");
    for(let i=0;safe&&i<8&&groupState(g).live;i++)await delay(50);
    if(safe&&groupState(g).live)safe=signalGroup(g,"SIGKILL");
    for(let i=0;safe&&i<30&&groupState(g).live;i++)await delay(50);
  }
  const final=groupState(g);
  const receipt={ownedLeaderVerified:g.start!==null,initialLive:first.live,finalLive:final.live,finalZombies:final.zombies,foreign:final.foreign,signals:[...g.signals],clean:safe&&!final.foreign&&final.live===0};
  if(receipt.clean)groups.delete(g);
  return receipt;
}
async function cleanupAll(){
  const receipts=[];
  for(const group of [...groups]){
    try{receipts.push(await cleanupGroup(group));}
    catch{receipts.push({clean:false,reason:"bounded-group-cleanup-failed"});}
  }
  return receipts;
}
for(const [signal,code] of [["SIGINT",130],["SIGTERM",143]]){
  process.once(signal,()=>{void cleanupAll().finally(()=>process.exit(code));});
}
function cleanSource(){
  const r=spawnSync("git",["status","--porcelain","--untracked-files=all"],{encoding:"utf8",maxBuffer:4*1024*1024});
  assert.equal(r.status,0);assert.equal(r.stdout,"","tracked or unexpected untracked source changed");
}
const out=process.env.GE_E2E_OUTPUT_DIR;
assert.ok(out && path.isAbsolute(out));
const manifest=JSON.parse(await readFile("test/e2e/catalog/frozen-cr-focused.json","utf8"));
cleanSource();
const identity=sourceIdentity();
assert.equal(identity.checkedBase,manifest.frozen);
assert.equal(identity.baselineTree,manifest.frozenTree);
assert.equal(identity.sourceSha,process.env.GITHUB_SHA);
assert.ok(["frozen","current"].includes(manifest.sourceKind));
if(manifest.sourceKind==="frozen"){assert.equal(identity.productEquivalent,true);assert.deepEqual(identity.nonTestChanges,[]);}
else {assert.equal(identity.productEquivalent,false);assert.ok(identity.nonTestChanges.length>0);}
const sha=b=>createHash("sha256").update(b).digest("hex");
const artifact=async(name,value)=>await writeFile(path.join(out,name),JSON.stringify(value,null,2)+"\n",{flag:"wx"});
await mkdir(out,{recursive:true});
await artifact("source-identity.json",identity);
const scratch=await mkdtemp(path.join(os.tmpdir(),"ge-frozen-focused-"));
const dist=path.join(scratch,"dist");
const availableSuites={
 "agent-remaining-semantic":"test/apple-repo-browser/agent-remaining-semantic-check.mjs",
 "agent-hooks-tray-semantic":"test/apple-repo-browser/agent-hooks-tray-semantic-check.mjs",
 "ai-context-semantic":"test/apple-review-browser/ai-context-semantic-check.mjs",
 "modal":"test/modal-layout-browser/frozen-check.mjs",
 "config-handoff":"test/apple-repo-browser/frozen-config-handoff-check.mjs",
 "performance-renderer":"test/apple-review-browser/frozen-renderer-performance-check.mjs",
 "performance-concurrent":"scripts/e2e-historical-performance-concurrent-renderer.mjs",
};
assert.equal(new Set(manifest.selectedSuites).size,manifest.selectedSuites.length);
const suites=Object.fromEntries(manifest.selectedSuites.map(x=>{assert.ok(Object.hasOwn(availableSuites,x));return [x,availableSuites[x]];}));
const availableEntries={
  agentRemainingSemantic:path.resolve("test/apple-repo-browser/agent-remaining-semantic.html"),
  agentHooksTraySemantic:path.resolve("test/apple-repo-browser/agent-hooks-tray-semantic.html"),
  aiContextSemantic:path.resolve("test/apple-review-browser/ai-context-semantic.html"),
  modalFixture:path.resolve("test/modal-layout-browser/fixture.html"),
  configHandoff:path.resolve("test/apple-repo-browser/frozen-config-handoff.html"),
  reviewFixture:path.resolve("test/apple-review-browser/fixture.html"),
};
assert.equal(new Set(manifest.fixtureEntries).size,manifest.fixtureEntries.length);
const entries=Object.fromEntries(manifest.fixtureEntries.map(x=>{assert.ok(Object.hasOwn(availableEntries,x));return [x,availableEntries[x]];}));
try {
  await build({configFile:path.resolve("vite.config.ts"),base:"./",build:{outDir:dist,emptyOutDir:true,copyPublicDir:false,rolldownOptions:{input:entries}}});
  // Real browser scripts read one shared readonly fixture graph; each creates
  // a distinct native Chrome profile and local HTTP server. No cross-suite
  // storage, shared mutation, app package build, provider or real account.
  const results=await Promise.all(Object.entries(suites).map(async ([suite,script])=>{
    const started=Date.now();
    const result=await new Promise((resolve)=>{
      const child=spawn(process.execPath,[script],{env:{...process.env,APPLE_REPO_FIXTURE_DIST:dist,APPLE_REPO_REUSE:"1"},detached:true,stdio:["ignore","pipe","pipe"]});
      const group={pid:child.pid,start:null,known:new Map(),signals:[],monitor:null};
      if(Number.isInteger(group.pid))groups.add(group);
      const chunks=[];let bytes=0;let exceeded=false;let reason=null;let stopTimer=null;
      let finished=false;
      const stop=(why)=>{
        if(!reason)reason=why;
        if(!Number.isInteger(group.pid)||!group.start||!signalGroup(group,"SIGKILL"))reason="owned-group-identity-unavailable-"+why;
        if(!stopTimer)stopTimer=setTimeout(()=>{
          // Fail closed if a process group could not be safely identified.
          // The hosted ephemeral job is responsible for any remaining OS cleanup.
          child.stdout.destroy();child.stderr.destroy();child.unref();
          void finish(null,"unconfirmed");
        },2500);
      };
      child.on("spawn",()=>{
        const l=proc(group.pid);
        if(!l||l.uid!==owner||l.pgid!==group.pid||l.sid!==group.pid){stop("leader-proof-failed");return;}
        group.start=l.start;group.known.set(l.pid,l.start);
        group.monitor=setInterval(()=>{try{groupState(group);}catch{stop("group-observation-failed");}},250);
      });
      for(const stream of [child.stdout,child.stderr])stream.on("data",b=>{
        bytes+=b.length;
        if(bytes>8*1024*1024){
          if(!exceeded){exceeded=true;stop("suite-output-overflow");}
          return;
        }
        if(!exceeded)chunks.push(b);
      });
      const timer=setTimeout(()=>stop("suite-timeout"),8*60*1000);
      child.on("error",()=>{reason="suite-spawn-failed"});
      async function finish(status,signal){
        if(finished)return;finished=true;clearTimeout(timer);clearTimeout(stopTimer);
        let cleanup={ownedLeaderVerified:false,finalLive:null,clean:false,signals:[]};
        try{if(Number.isInteger(group.pid))cleanup=await cleanupGroup(group);}
        catch{reason="group-cleanup-failed";}
        resolve({status,signal,reason,log:Buffer.concat(chunks),exceeded,cleanup});
      }
      child.on("close",(status,signal)=>void finish(status,signal));
    });
    await writeFile(path.join(out,suite+".log"),result.log,{flag:"wx"});
    const markers=[];const performanceMarkers=[];let malformed=false;
    for(const line of result.log.toString("utf8").split("\n")){
      if(line.startsWith("GE_PERFORMANCE_CHECK ")){
        try{performanceMarkers.push(JSON.parse(line.slice("GE_PERFORMANCE_CHECK ".length)));}catch{malformed=true;}
        continue;
      }
      if(!line.startsWith("GE_RENDERER_CHECK "))continue;
      try{
        const row=JSON.parse(line.slice("GE_RENDERER_CHECK ".length));
        if(Object.keys(row).sort().join(",")!=="check,id,variant"||![row.id,row.check,row.variant].every(x=>typeof x==="string"))throw Error("bad marker");
        markers.push(row);
      }catch {malformed=true;}
    }
    const key=x=>JSON.stringify([x.id,x.check,x.variant]);
    const actual=markers.map(key);
    const expected=manifest.renderer.filter(x=>x.suite===suite).flatMap(x=>x.variants.map(variant=>key({...x,variant})));
    const exact=actual.length===expected.length&&new Set(actual).size===actual.length&&expected.every(x=>actual.includes(x));
    const performanceExact=suite==="performance-concurrent"?performanceMarkers.length===1&&Object.keys(performanceMarkers[0]).sort().join(",")==="caseAdmitted,check,id,variant"&&Object.entries(manifest.performanceMarker).every(([k,v])=>performanceMarkers[0][k]===v):performanceMarkers.length===0;
    const complete=result.status===0&&result.signal===null&&result.reason===null&&!result.exceeded&&result.cleanup.clean&&result.cleanup.ownedLeaderVerified&&!malformed&&exact&&performanceExact;
    return {suite,complete,exitCode:result.status,signal:result.signal,reason:result.reason,cleanup:result.cleanup,bytes:result.log.length,logSha256:sha(result.log),elapsedMs:Date.now()-started,markerCount:markers.length,markers,performanceMarkers,expectedCount:expected.length,caseAdmitted:false};
  }));
  cleanSource();
  const after=sourceIdentity();
  assert.deepEqual(after,identity);
  await artifact("focused-renderer-result.json",{schemaVersion:1,scope:"synthetic Chromium fixtures only; no product package build",sourceKind:manifest.sourceKind,sourceIdentity:identity,runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,sharedFixtureBuilds:1,results,caseAdmitted:false,canonicalAdmissionChanged:false,signedProductionCredit:false});
  for(const r of results)console.log(r.suite,r.complete?"complete candidate subchecks":"incomplete",r.markerCount+"/"+r.expectedCount);
  if(results.some(x=>!x.complete))process.exitCode=1;
}finally{
  const cleanup=await cleanupAll();
  await rm(scratch,{recursive:true,force:true});
  assert.ok(cleanup.every(x=>x.clean),"owned process group cleanup incomplete");
}
