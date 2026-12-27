import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync,mkdirSync,writeFileSync,realpathSync,rmSync,readFileSync} from "node:fs";
import os from "node:os";
import path from "node:path";
import {EDGE_MR,edgeMrFileContents,edgeMrChanges,edgeMrMatches,nativeEdgeSnapshot,nativeEdgeWheel,validateNativeEdgeTrace,assertNativeEdgeTransition,assertNativeApproach,edgeApproachDelta,settledEdgeState,nativeEdgeTraceLabel,NATIVE_EDGE_DOM,GTK_EDGE_VERSION,exactGtkEdgeVersion,gtkEdgeWire,gtkEdgeModel,verifyGtkEdgeRelease} from "./e2e-native-mr-edge.mjs";
test("real Git fixture comparison: exact long MR revision and three paths",()=>{
 const root=realpathSync(mkdtempSync(path.join(os.tmpdir(),"ge-edge-unit-")));
 const repo=path.join(root,"FixtureCheckout"),linked=path.join(root,"FixtureLinked");
 mkdirSync(repo);
 const env={PATH:"/usr/bin:/bin",HOME:root,GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",
 GIT_AUTHOR_NAME:"Synthetic Fixture",GIT_AUTHOR_EMAIL:"fixture@example.invalid",
 GIT_COMMITTER_NAME:"Synthetic Fixture",GIT_COMMITTER_EMAIL:"fixture@example.invalid",
 GIT_ALLOW_PROTOCOL:"file"};
 const git=(dir,...args)=>{const r=spawnSync("/usr/bin/git",["-C",dir,...args],{env,encoding:"utf8"});
 assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 const write=(dir,phase)=>{for(const [p,content] of Object.entries(edgeMrFileContents(phase))){
 mkdirSync(path.dirname(path.join(dir,p)),{recursive:true});writeFileSync(path.join(dir,p),content);}};
 try{
 git(repo,"init","-b","main");git(repo,"config","commit.gpgsign","false");
 git(repo,"remote","add","origin","https://gitlab.e2e.test/team/project.git");
 write(repo,"base");git(repo,"add",".");git(repo,"commit","-m","base");const base=git(repo,"rev-parse","HEAD");
 git(repo,"worktree","add","-b","fixture/change-4",linked);write(linked,"head");
 git(linked,"add",".");git(linked,"commit","-m","head");const head=git(linked,"rev-parse","HEAD");
 const comparison={root,repo,linked,base,head,sourceBranch:"fixture/change-4"};
 const before=nativeEdgeSnapshot(comparison);
 const c=edgeMrChanges(comparison);assert.deepEqual(c.map(x=>x.new_path),EDGE_MR.paths);
 for(const f of c){assert.equal(f.diff.split("\n").filter(x=>x.startsWith("-")).length,160);
 assert.equal(f.diff.split("\n").filter(x=>x.startsWith("+")).length,160);}
 assert.deepEqual(nativeEdgeSnapshot(comparison),before);
 const row={web_url:EDGE_MR.url,diff_refs:{base_sha:base,start_sha:base,head_sha:head}};
 assert.equal(edgeMrMatches(EDGE_MR.project,EDGE_MR.iid,row,comparison),true);
 assert.equal(edgeMrMatches("team/other",EDGE_MR.iid,row,comparison),false);
 assert.equal(edgeMrMatches(EDGE_MR.project,5,row,comparison),false);
 assert.equal(edgeMrMatches(EDGE_MR.project,EDGE_MR.iid,{...row,diff_refs:{...row.diff_refs,head_sha:"c".repeat(40)}},comparison),false);
 assert.throws(()=>edgeMrChanges({...comparison,head:"a".repeat(40)}));
 }finally{rmSync(root,{recursive:true,force:true});}
});
test("strict W3C wheel payload, guarded viewport and deltas",()=>{
 const points=[{dy:8,pause:20},{dy:-8,pause:0}];
 const result=nativeEdgeWheel(points,12,15,800,600);
 assert.equal(result.actions[0].type,"wheel");
 assert.deepEqual(result.actions[0].actions,[{type:"scroll",x:12,y:15,deltaX:0,deltaY:8,duration:0,origin:"viewport"},{type:"pause",duration:20},{type:"scroll",x:12,y:15,deltaX:0,deltaY:-8,duration:0,origin:"viewport"}]);
 for(const bad of [[{dy:0,pause:0}],[{dy:8,pause:151}],[{dy:Infinity,pause:0}],[]])assert.throws(()=>nativeEdgeWheel(bad,12,15,800,600));
 assert.throws(()=>nativeEdgeWheel(points,800,15,800,600));
});
const a=EDGE_MR.paths[0],b=EDGE_MR.paths[1],c=EDGE_MR.paths[2];
const sample=(path,time,armed=false,cue=armed)=>({path,time,armed,cue,focused:true});
const points=[{dy:8,pause:20},{dy:8,pause:20}];
const events=points.map((p,i)=>({time:10+i*20,dy:p.dy,dx:0,mode:0,trusted:true,onPane:true}));
const good={started:0,events,samples:[sample(a,0),sample(a,32,true),sample(b,250)]};
test("native trace rejects wrong delta, mode, trust and focus",()=>{
 assert.equal(validateNativeEdgeTrace(good,points),good);
 for(const patch of [{trusted:false},{mode:1},{dy:24},{onPane:false},{dx:1}]){
  assert.throws(()=>validateNativeEdgeTrace({...good,events:[{...events[0],...patch},events[1]]},points));
 }
 assert.throws(()=>validateNativeEdgeTrace({...good,events:events.slice(0,1)},points));
 assert.throws(()=>validateNativeEdgeTrace({...good,samples:[{...good.samples[0],focused:false}]},points));
});
test("exact one neighbor and arm; rejects double advance, skipped target, stuck cue",()=>{
 assert.equal(assertNativeEdgeTransition(good,{from:a,to:b,arm:true}),true);
 assert.throws(()=>assertNativeEdgeTransition({...good,samples:[sample(a,0),sample(a,32,true),sample(c,100),sample(b,250)]},{from:a,to:b,arm:true}));
 assert.throws(()=>assertNativeEdgeTransition({...good,samples:[sample(a,0),sample(b,250)]},{from:a,to:b,arm:true}));
 assert.throws(()=>assertNativeEdgeTransition({...good,samples:[sample(a,0),sample(a,32,true),sample(b,250,true)]},{from:a,to:b,arm:true}));
});
test("reverse requires actual cue before observed direction reversal",()=>{
 const r={started:0,events:[events[0],{...events[1],dy:-8}],samples:[sample(b,0),sample(b,20,true),sample(b,250)]};
 assert.equal(assertNativeEdgeTransition(r,{from:b,to:b,arm:true,reverse:true}),true);
 assert.throws(()=>assertNativeEdgeTransition({...r,samples:[sample(b,0),sample(b,40,true),sample(b,250)]},{from:b,to:b,arm:true,reverse:true}));
});
test("observer read-only: no DOM dispatch or scroll setter",()=>{
 const joined=Object.values(NATIVE_EDGE_DOM).join("\n");
 for(const token of ["dispatchEvent","new WheelEvent","scrollTop =","scrollTo(","setAttribute(",".click("]) assert.equal(joined.includes(token),false,token);
 assert.match(joined,/isTrusted/);assert.match(joined,/passive:true/);
 for(const code of Object.values(NATIVE_EDGE_DOM))assert.doesNotThrow(()=>new Function(code));
});

test("adaptive native approach retains exact 5–60px reserve and rejects edge/no progress",()=>{
  assert.equal(edgeApproachDelta({top:0,max:3082}),3057);
  assert.equal(edgeApproachDelta({top:3057,max:5397}),2315);
  assert.equal(edgeApproachDelta({top:5372,max:5397}),null);
  assert.throws(()=>edgeApproachDelta({top:5397,max:5397}));
  assert.throws(()=>edgeApproachDelta({top:5400,max:5397}));
  const trace={started:0,events:[events[0]],samples:[sample(a,0),sample(a,250)]};
  assertNativeApproach({top:0,max:3082},{path:a,top:3057,max:5397},trace,a);
  assert.throws(()=>assertNativeApproach({top:3057,max:5397},{path:a,top:3057,max:5397},trace,a));
  assert.throws(()=>assertNativeApproach({top:3057,max:5397},{path:a,top:5397,max:5397},trace,a));
  assert.throws(()=>assertNativeApproach({top:3057,max:5397},{path:b,top:4000,max:5397},trace,a));
});
test("settle waits for changing native scroll range rather than assuming placeholder geometry",async()=>{
  let calls=0;
  const actual=await settledEdgeState(async()=>({path:a,top:0,max:++calls<3?3082:5397,rect:[1,1,5,5],width:10,height:10}),
    {timeoutMs:500,sampleMs:5,stableMs:25});
  assert.equal(actual.max,5397);assert.ok(calls>=4);
  let n=0;
  await assert.rejects(()=>settledEdgeState(async()=>({path:a,top:0,max:++n,rect:[1,1,5,5]}),
    {timeoutMs:50,sampleMs:5,stableMs:25}),/did not settle/);
});
test("replay authenticated R70 actual trusted wheel without claiming fling passed",{skip:!process.env.GE_NATIVE_EDGE_R70_TRACE},()=>{
  const evidence=JSON.parse(readFileSync(process.env.GE_NATIVE_EDGE_R70_TRACE,"utf8"));
  assert.equal(evidence.label,"approach-bottom");
  assert.equal(evidence.actionError,null);
  assert.deepEqual(evidence.points,[{dy:3057,pause:0}]);
  validateNativeEdgeTrace(evidence.trace,evidence.points);
  const last=evidence.trace.samples.at(-1);
  assert.equal(last.path,a);assert.equal(last.top,3057);assert.equal(last.max,5397);
  assert.equal(edgeApproachDelta(last),2315);
  assertNativeApproach({path:a,top:0,max:3082},last,evidence.trace,a);
});

test("closed native trace filename vocabulary covers all bounded approach attempts and actual gestures",()=>{
  for(const label of [...Array.from({length:5},(_,i)=>"approach-bottom-"+(i+1)),"fling","short-release","next","reverse","previous","release-input-source"])
    assert.equal(nativeEdgeTraceLabel(label),label);
  for(const label of ["approach-bottom","approach-bottom-0","approach-bottom-6","approach-bottom-1/../evil","next\n","../fling",null])
    assert.throws(()=>nativeEdgeTraceLabel(label));
  const source=readFileSync(new URL("./e2e-native-forge-gui.mjs",import.meta.url),"utf8");
  assert.match(source,/const label=nativeEdgeTraceLabel\(trace.label\)/);
  assert.match(source,/native-mr-edge-trace-'.*label.*'\.json'.*flag:'wx'/);
});


test("pinned GTK cumulative transport preserves each signed desired packet and actual timing slots across gestures",()=>{
 const pin="libwebkit2gtk-4.1-0\t"+GTK_EDGE_VERSION+"\nwebkit2gtk-driver\t"+GTK_EDGE_VERSION+"\n";
 assert.equal(exactGtkEdgeVersion(pin),GTK_EDGE_VERSION);
 for(const bad of [pin.replace("2.52.6","2.52.7"),pin.split("\n")[0],pin+"other\t"+GTK_EDGE_VERSION+"\n",pin.replace("webkit2gtk-driver","unverified-driver")])assert.throws(()=>exactGtkEdgeVersion(bad));
 const one=[{dy:130,pause:16},{dy:70,pause:16},{dy:8,pause:16},{dy:-8,pause:0}];
 const old=nativeEdgeWheel(one,12,15,800,600);
 assert.deepEqual(gtkEdgeModel(old).delivered,[130,-130,70,-70,8,-8,-8]);
 const first=gtkEdgeWire(one,12,15,800,600,5372,GTK_EDGE_VERSION);
 assert.equal(first.initial,5372);assert.equal(first.end,5572);
 assert.deepEqual(first.body.actions[0].actions.map(x=>[x.type,x.deltaY,x.duration]),[
  ["scroll",5502,16],["scroll",5572,16],["scroll",5580,16],["scroll",5572,0]]);
 assert.deepEqual(gtkEdgeModel(first.body,first.initial),{delivered:one.map(x=>x.dy),end:5572});
 const second=gtkEdgeWire([{dy:-8,pause:20},{dy:8,pause:0}],12,15,800,600,first.end,GTK_EDGE_VERSION);
 assert.deepEqual(gtkEdgeModel(second.body,second.initial),{delivered:[-8,8],end:5572});
 for(const args of [[one,12,15,800,600,99999,GTK_EDGE_VERSION],[one,12,15,800,600,0,"other"],[one,801,15,800,600,0,GTK_EDGE_VERSION],[[{dy:1,pause:0}],12,15,800,600,0,GTK_EDGE_VERSION]])assert.throws(()=>gtkEdgeWire(...args));
});
test("strict observer rejects idle-separated packets and any foreign release event or state mutation",()=>{
 assert.throws(()=>validateNativeEdgeTrace({...good,events:[events[0],{...events[1],time:events[0].time+160}]},points));
 const s={...sample(a,0),top:5397,max:5397};const trace={events:[],samples:[s,{...s,time:200}]};
 assert.ok(verifyGtkEdgeRelease(trace,5700));
 const reset={time:5,dy:-5700,dx:0,mode:0,trusted:true,onPane:false,x:0,y:0};
 assert.ok(verifyGtkEdgeRelease({...trace,events:[reset]},5700));
 for(const patch of [{onPane:true},{dy:-5699},{trusted:false},{mode:1},{x:15},{y:15},{dx:1}])assert.throws(()=>verifyGtkEdgeRelease({...trace,events:[{...reset,...patch}]},5700));
 assert.throws(()=>verifyGtkEdgeRelease({...trace,events:[reset,reset]},5700));
 assert.throws(()=>verifyGtkEdgeRelease({...trace,events:[reset]},0));
 for(const patch of [{top:0},{path:b},{cue:true},{armed:true},{focused:false},{max:5400}])assert.throws(()=>verifyGtkEdgeRelease({...trace,samples:[s,{...s,...patch}]},5700));
});
test("authenticated R85 raw reproduces every old inverse input; new source model matches intended packets only, not a native pass",{skip:!process.env.GE_NATIVE_EDGE_R85_RAW},()=>{
 const raw=realpathSync(process.env.GE_NATIVE_EDGE_R85_RAW);
 const bytes=readFileSync(raw);
 assert.equal(bytes.length,140222);assert.equal(createHash("sha256").update(bytes).digest("hex"),"0a837d1b58cc1d79407cfc088528d3e31f9f9a91bb383519cd71dbec35c982c0");
 const read=name=>{const r=spawnSync("/usr/bin/unzip",["-p",raw,name],{encoding:"utf8",timeout:10000});assert.equal(r.status,0);return JSON.parse(r.stdout);};
 const report=read("forge-gui-evidence.json");
 assert.equal(report.sourceSha,"4b2bca4d5e44b5231947ca51c24a9f9ad0453a38");assert.equal(report.sourceTree,"d52a5cbbd638fdb1c90833037e26cc679a6541cd");
 assert.equal(report.outcome,"failed");assert.match(report.error,/30 !== 15/);
 const approach=read("native-mr-edge-trace-approach-bottom-1.json"),fling=read("native-mr-edge-trace-fling.json");
 validateNativeEdgeTrace(approach.trace,approach.points);
 assert.deepEqual(approach.points,[{dy:5372,pause:0}]);
 assert.equal(approach.trace.samples.at(-1).top,5372);
 assert.equal(fling.trace.samples[0].top,5372);assert.equal(fling.trace.samples[0].max,5397);
 assert.equal(fling.points.length,15);assert.equal(fling.trace.events.length,30);
 assert.ok(fling.trace.events.every(e=>e.trusted&&e.mode===0&&e.onPane&&e.dx===0));
 const old=nativeEdgeWheel(fling.points,12,15,800,600);
 assert.deepEqual(gtkEdgeModel(old).delivered,fling.trace.events.map(e=>e.dy));
 assert.deepEqual(fling.trace.events.map(e=>e.dy),fling.points.flatMap(p=>[p.dy,-p.dy]));
 assert.throws(()=>validateNativeEdgeTrace(fling.trace,fling.points));
 // Cumulative model using persistent source state after real approach. This
 // is only a predicted native transport correction, not a new actual run.
 const approachWire=gtkEdgeWire(approach.points,12,15,800,600,0,GTK_EDGE_VERSION);
 const corrected=gtkEdgeWire(fling.points,12,15,800,600,approachWire.end,GTK_EDGE_VERSION);
 assert.deepEqual(gtkEdgeModel(corrected.body,corrected.initial).delivered,fling.points.map(p=>p.dy));
 assert.ok(corrected.body.actions[0].actions.every(x=>x.type==="scroll"&&x.duration===16));
});
