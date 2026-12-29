// Independent test-only native MR edge journey. W3C wheel actions and passive
// observation on real embedded WebView. No synthetic DOM WheelEvent,
// application state setters, or physical trackpad claim.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

export const EDGE_MR = Object.freeze({
  project: "team/project",
  iid: 4,
  url: "https://gitlab.e2e.test/team/project/-/merge_requests/4",
  paths: Object.freeze(["src/edge/a.ts", "src/edge/b.ts", "src/edge/c.ts"]),
  lines: 160,
});
const OID=/^[a-f0-9]{40}$/;
const origin="https://gitlab.e2e.test/team/project.git";
export function edgeMrFileContents(phase) {
  assert.ok(["base","head"].includes(phase));
  return Object.fromEntries(EDGE_MR.paths.map((p,index)=>[p,
    Array.from({length:EDGE_MR.lines},(_,i)=>
      "// EDGE "+(phase==="base"?"BEFORE":"AFTER")+" "+index+" ROW "+
        String(i+1).padStart(3,"0")).join("\n")+"\n"]));
}
function fixtureGit(comparison,dir,...args){
  assert.ok(comparison?.root===realpathSync(comparison.root) &&
    lstatSync(comparison.root).uid===process.getuid() &&
    (lstatSync(comparison.root).mode&0o077)===0,"owner-private fixture root required");
  assert.ok([comparison.repo,comparison.linked].includes(dir) &&
    path.dirname(dir)===comparison.root && realpathSync(dir)===dir,
    "exact canonical synthetic checkout required");
  const r=spawnSync("/usr/bin/git",["--no-optional-locks","-C",dir,...args],{
    env:{PATH:"/usr/bin:/bin",HOME:comparison.root,
      GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",
      GIT_ALLOW_PROTOCOL:"file",GIT_OPTIONAL_LOCKS:"0",LC_ALL:"C"},
    encoding:"utf8",timeout:10000,
  });
  assert.equal(r.status,0,"fixture Git observation failed: "+args[0]);
  return r.stdout;
}
function verifyComparison(comparison){
  assert.ok(OID.test(comparison?.base)&&OID.test(comparison?.head)&&
    comparison.base!==comparison.head,"real distinct Git commit OIDs required");
  assert.equal(comparison.sourceBranch,"fixture/change-4");
  for(const [dir,sha,branch] of [[comparison.repo,comparison.base,"main"],
    [comparison.linked,comparison.head,comparison.sourceBranch]]){
    assert.equal(fixtureGit(comparison,dir,"rev-parse","HEAD").trim(),sha);
    assert.equal(fixtureGit(comparison,dir,"rev-parse","--verify",sha+"^{commit}").trim(),sha);
    assert.equal(fixtureGit(comparison,dir,"branch","--show-current").trim(),branch);
    assert.equal(fixtureGit(comparison,dir,"remote","get-url","origin").trim(),origin);
  }
  fixtureGit(comparison,comparison.linked,"merge-base","--is-ancestor",comparison.base,comparison.head);
}
export function edgeMrChanges(comparison) {
  // The fixture response is actual Git output, not invented hunk/SHAs. The
  // caller writes these exact files in the existing fixture's real commits.
  verifyComparison(comparison);
  const old=edgeMrFileContents("base"),next=edgeMrFileContents("head");
  return EDGE_MR.paths.map(file=>{
    assert.equal(fixtureGit(comparison,comparison.linked,"show",comparison.base+":"+file),old[file]);
    assert.equal(fixtureGit(comparison,comparison.linked,"show",comparison.head+":"+file),next[file]);
    const output=fixtureGit(comparison,comparison.linked,"diff","--no-ext-diff",
      "--no-color","--unified=0",comparison.base,comparison.head,"--",file);
    const from=output.indexOf("@@ ");assert.ok(from>=0);
    const diff=output.slice(from);
    assert.equal(diff,["@@ -1,160 +1,160 @@",
      ...old[file].trimEnd().split("\n").map(s=>"-"+s),
      ...next[file].trimEnd().split("\n").map(s=>"+"+s)].join("\n")+"\n");
    return {old_path:file,new_path:file,new_file:false,renamed_file:false,deleted_file:false,diff};
  });
}
export function edgeMrMatches(project,iid,row,comparison) {
  return project===EDGE_MR.project&&iid===EDGE_MR.iid&&
    OID.test(comparison?.base)&&OID.test(comparison?.head)&&comparison.base!==comparison.head&&
    row?.web_url===EDGE_MR.url&&row.diff_refs?.base_sha===comparison.base&&
    row.diff_refs?.start_sha===comparison.base&&row.diff_refs?.head_sha===comparison.head;
}
export function nativeEdgeSnapshot(comparison){
  verifyComparison(comparison);
  return [comparison.repo,comparison.linked].map(dir=>({
    head:fixtureGit(comparison,dir,"rev-parse","HEAD").trim(),
    index:fixtureGit(comparison,dir,"ls-files","--stage"),
    refs:fixtureGit(comparison,dir,"for-each-ref","--format=%(refname):%(objectname)"),
    status:fixtureGit(comparison,dir,"status","--porcelain"),
    fixtureDiff:fixtureGit(comparison,dir,"diff","--binary","--no-ext-diff"),
    indexDiff:fixtureGit(comparison,dir,"diff","--cached","--binary","--no-ext-diff"),
    contents:EDGE_MR.paths.map(file=>readFileSync(path.join(dir,file),"utf8")),
  }));
}
// Native driver endpoint may reject wheel input or emit discrete/altered
// packets. Do not emulated fallback; this is an explicit unsupported gap.
export function nativeEdgeWheel(points, x, y, width, height) {
  assert.ok([x,y,width,height].every(Number.isSafeInteger) &&
    x >= 0 && y >= 0 && x < width && y < height);
  assert.ok(Array.isArray(points) && points.length >= 1 && points.length <= 40);
  const actions = [];
  for (const p of points) {
    assert.ok(Number.isSafeInteger(p.dy) && Math.abs(p.dy) >= 2 &&
      Math.abs(p.dy) <= 100000);
    assert.ok(Number.isSafeInteger(p.pause) && p.pause >= 0 && p.pause <= 150);
    actions.push({type:"scroll", x, y, deltaX:0, deltaY:p.dy,
      duration:0, origin:"viewport"});
    if (p.pause) actions.push({type:"pause",duration:p.pause});
  }
  return {actions:[{type:"wheel",id:"native-mr-edge-wheel",actions}]};
}
// Exact observed Ubuntu WebKitGTK driver from #85 and #144. In 2.52.6
// SimulatedInputDispatcher computes bScrollDelta - aScrollDelta, and an
// explicit Pause keyframe has no delta (thus resets to zero).
// Source: https://raw.githubusercontent.com/WebKit/WebKit/webkitgtk-2.52.6/Source/WebKit/UIProcess/Automation/SimulatedInputDispatcher.cpp
//          https://raw.githubusercontent.com/WebKit/WebKit/webkitgtk-2.52.6/Source/WebDriver/Session.cpp
// Raw #85 proves every old [+dy,-dy] pair, not a valid gesture. Use a
// cumulative backend-state encoding and put the intended timing on each
// Scroll itself. This is only a transport candidate; actual observed trusted
// pixel events must still exactly match every ORIGINAL intended dy.
export const GTK_EDGE_VERSION='2.52.6-0ubuntu0.24.04.2';
const GTK_EDGE_PACKAGES=Object.freeze(['libwebkit2gtk-4.1-0','webkit2gtk-driver']);
export function exactGtkEdgeVersion(output){
 const expected=GTK_EDGE_PACKAGES.map(p=>p+'\t'+GTK_EDGE_VERSION).sort();
 assert.deepEqual(output.trimEnd().split('\n').sort(),expected,'unreviewed WebKitGTK wheel runtime/driver');
 return GTK_EDGE_VERSION;
}
function reviewedGtkEdgeRuntime(){
 assert.equal(process.platform,'linux');assert.equal(process.env.GE_NATIVE_NETWORK_ISOLATED,'1');
 assert.equal(realpathSync('/usr/bin/dpkg-query'),'/usr/bin/dpkg-query');
 const r=spawnSync('/usr/bin/dpkg-query',['-W','-f=${Package}\t${Version}\n',...GTK_EDGE_PACKAGES],
  {env:{PATH:'/usr/bin:/bin',LC_ALL:'C'},encoding:'utf8',timeout:10000});
 assert.equal(r.status,0,'cannot attest actual exact WebKitGTK Wheel runtime/driver');
 return exactGtkEdgeVersion(r.stdout);
}
export function gtkEdgeWire(points,x,y,width,height,initial,version){
 assert.equal(version,GTK_EDGE_VERSION);assert.ok(Number.isSafeInteger(initial)&&Math.abs(initial)<=100000);
 nativeEdgeWheel(points,x,y,width,height); // original desired point/viewport guards
 let end=initial;
 const actions=points.map(p=>{
  end+=p.dy;assert.ok(Number.isSafeInteger(end)&&Math.abs(end)<=100000,'bounded GTK scroll state exceeded');
  return {type:'scroll',x,y,deltaX:0,deltaY:end,duration:p.pause,origin:'viewport'};
 });
 return {body:{actions:[{type:'wheel',id:'native-mr-edge-wheel',actions}]},initial,end};
}
// Independent model of the pinned upstream state-difference rule. Unit/raw
// replay only; never used to filter actual observed events or claim a pass.
export function gtkEdgeModel(body,initial=0){
 assert.ok(Number.isSafeInteger(initial));
 let previous=initial;const delivered=[];
 for(const a of body.actions[0].actions){
  assert.ok(['scroll','pause'].includes(a.type));
  const next=a.type==='scroll'?a.deltaY:0,dy=next-previous;previous=next;
  if(dy)delivered.push(dy);
 }
 return {delivered,end:previous};
}
const obsBody = `
  const pane=document.querySelector(".review-paged-scroll");
  const marker=pane?.querySelector("[data-flow-current]");
  const cue=document.querySelector(".review-file-edge-cue");
  const r=pane?.getBoundingClientRect();
  const hit=r?document.elementFromPoint(Math.floor(r.left+r.width/2),Math.floor(r.top+r.height/2)):null;
  return {path:marker?.dataset.reviewFlowPath??null, top:pane?.scrollTop??null,
    max:pane?pane.scrollHeight-pane.clientHeight:null,
    cue:!!cue, armed:!!cue?.hasAttribute("data-armed"),
    focused:document.hasFocus(),
    rect:r?[r.left,r.top,r.width,r.height]:null,
    width:innerWidth,height:innerHeight, hit:!!pane&&!!hit&&pane.contains(hit)};
`;
export const NATIVE_EDGE_DOM = Object.freeze({
  state: obsBody,
  // Harness-only observer; writes no product attributes, styles or selection.
  // Passive real wheel listeners and a bounded sampling timer only.
  start: `if (window.__geNativeEdgeTrace) return false;
    const read=()=>{${obsBody}};const events=[], samples=[];
    const nonce=arguments[0];const started=performance.now();
    const sample=()=>{if(samples.length<512)samples.push({time:performance.now(),...read()});};
    const listener=e=>{if(events.length<64)events.push({time:performance.now(),
      trusted:e.isTrusted,mode:e.deltaMode,dx:e.deltaX,dy:e.deltaY,x:e.clientX,y:e.clientY,
      onPane:!!e.target.closest?.(".review-paged-scroll")});};
    document.addEventListener("wheel",listener,{capture:true,passive:true});
    const timer=setInterval(sample,12);
    window.__geNativeEdgeTrace={nonce,events,samples,listener,timer,started};sample();return true;`,
  finish: `const p=window.__geNativeEdgeTrace;
    if(!p||p.nonce!==arguments[0])return null;
    clearInterval(p.timer);
    document.removeEventListener("wheel",p.listener,true);
    delete window.__geNativeEdgeTrace;
    return {events:p.events,samples:p.samples,started:p.started};`,
});
export function validateNativeEdgeTrace(trace, points) {
  assert.ok(trace && Array.isArray(trace.events) &&
    Array.isArray(trace.samples) && trace.samples.length>0 && Number.isFinite(trace.started),
    "missing actual native wheel observer data");
  assert.equal(trace.events.length,points.length,
    "native driver coalesced/lost wheel input; exact pixel gesture unverified");
  for (const [i,event] of trace.events.entries()) {
    assert.equal(event.trusted,true,"synthetic wheel cannot count as native");
    assert.equal(event.mode,0,"discrete wheel cannot prove pixel gesture");
    assert.equal(event.onPane,true,"native wheel hit wrong target");
    assert.equal(event.dx,0); assert.equal(event.dy,points[i].dy);
    assert.ok(Number.isFinite(event.time) && event.time>=trace.started);
    if(i) assert.ok(event.time>=trace.events[i-1].time && event.time-trace.events[i-1].time<160,
      "native burst exceeded the actual 160ms gesture idle boundary");
  }
  assert.ok(trace.samples.every(s=>Number.isFinite(s.time) &&
    s.focused===true && EDGE_MR.paths.includes(s.path)),
    "foreign focus, path, or incomplete native observation");
  return trace;
}
// Release Actions on this exact driver resets cumulative state at viewport
// origin (0,0). Treat it as a separate observed transport-cleanup operation,
// never as part of an intended gesture. It must not touch the Diff pane or
// change any selection/scroll/edge state. See WebAutomationSession.cpp
// cancelInteractionSequence and SimulatedInputDispatcher.cpp reset state.
export function verifyGtkEdgeRelease(trace,total){
 assert.ok(trace&&Array.isArray(trace.events)&&Array.isArray(trace.samples)&&trace.samples.length>=2);
 assert.ok(Number.isSafeInteger(total)&&Math.abs(total)<=100000);
 assert.ok(trace.events.length<=1,'unexpected additional cleanup wheel input');
 if(trace.events.length){
  const e=trace.events[0];assert.ok(total!==0&&e.trusted===true&&e.mode===0&&e.dx===0&&e.dy===-total&&e.x===0&&e.y===0&&e.onPane===false,
    'cleanup emitted unexpected or in-pane wheel input');
 }
 const first=trace.samples[0];
 assert.ok(EDGE_MR.paths.includes(first.path)&&first.focused===true&&first.cue===false&&first.armed===false);
 for(const sample of trace.samples){
  assert.equal(sample.path,first.path);assert.equal(sample.top,first.top);assert.equal(sample.max,first.max);
  assert.equal(sample.focused,true);assert.equal(sample.cue,false);assert.equal(sample.armed,false);
 }
 return true;
}
export function assertNativeEdgeTransition(trace,{from,to,arm=false,reverse=false}) {
  assert.ok(EDGE_MR.paths.includes(from) && EDGE_MR.paths.includes(to));
  assert.equal(trace.samples[0].path,from);
  assert.equal(trace.samples.at(-1).path,to);
  const paths=trace.samples.map(s=>s.path)
    .filter((value,i,list)=>i===0||value!==list[i-1]);
  assert.deepEqual(paths,from===to?[from]:[from,to],
    "edge navigation skipped/changed twice");
  const armed=trace.samples.find(s=>s.armed===true&&s.path===from);
  if(arm) assert.ok(armed,"actual visible armed release cue absent");
  else assert.equal(Boolean(armed),false,"unexpected armed cue");
  if(reverse) {
    const signChange=trace.events.find((e,i,list)=>i>0&&Math.sign(e.dy)!==Math.sign(list[i-1].dy));
    assert.ok(armed && signChange && armed.time<=signChange.time,
      "reverse did not occur after actual cue");
  }
  assert.equal(trace.samples.at(-1).cue,false,"cue did not settle/clear");
  return true;
}
// Real native fixture can initially report placeholder scroll height until
// the Diff rows mount. R70 recorded a trusted exact 3057px wheel while the
// scroll range expanded to 5397px. Do not conflate a successful in-file wheel
// with a completed approach, and never set scrollTop in the DOM.
export function edgeApproachDelta(state) {
  assert.ok(Number.isFinite(state.top)&&Number.isFinite(state.max)&&state.top>=0&&state.max>=state.top,
    "invalid native scroll geometry");
  const remaining=state.max-state.top;
  if(remaining>=5&&remaining<=60)return null;
  assert.ok(remaining>60,"native approach reached edge before fling");
  const dy=Math.round(remaining-25);
  assert.ok(dy>=2&&dy<=100000,"native approach outside wheel limits");
  return dy;
}
export function assertNativeApproach(before,after,trace,from) {
  assertNativeEdgeTransition(trace,{from,to:from});
  assert.equal(after.path,from);
  assert.ok(after.top>before.top&&after.max-after.top>=5,
    "trusted native approach did not progress inside current file");
}
export async function settledEdgeState(observe,{timeoutMs=6000,sampleMs=120,stableMs=600}={}) {
  const expires=Date.now()+timeoutMs;
  let previous,since=Date.now();
  do {
    const current=await observe();
    const key=JSON.stringify([current.path,current.top,current.max,current.rect,current.width,current.height]);
    if(key!==previous){previous=key;since=Date.now();}
    if(Date.now()-since>=stableMs)return current;
    await delay(sampleMs);
  } while(Date.now()<expires);
  throw new Error("native Diff geometry did not settle before wheel preparation");
}
// One closed shared vocabulary for the writer and the actual bounded
// approach loop. R76's native callback rejected the new numbered approach
// label before writing the trusted-wheel evidence; never broaden to arbitrary
// filename strings or allow overwrite of an earlier observation.
const NATIVE_EDGE_TRACE_LABELS=new Set([
  ...Array.from({length:5},(_,index)=>"approach-bottom-"+(index+1)),
  "fling","short-release","next","reverse","previous","release-input-source"
]);
export function nativeEdgeTraceLabel(label) {
  assert.ok(NATIVE_EDGE_TRACE_LABELS.has(label),"invalid native edge trace label");
  return label;
}
const ticks=(dy,n,pause=20)=>Array.from({length:n},()=>({dy,pause}));
export async function runNativeMrEdge({
  api,dom,click,guard,until,screenshot,record,comparison,journal,observeTrace=()=>{},
}) {
  assert.ok(["linux","win32","darwin"].includes(process.platform));
  assert.ok(process.env.GITHUB_ACTIONS==="true",
    "actual isolated hosted native app required");
  assert.ok(typeof guard==="function" && typeof screenshot==="function");
  // Native app/CLI process ownership must be guarded by the caller. The
  // actual selected MR, exact real Git refs, route receipt, first path and
  // unchanged local Git are separately verified here.
  const changes=edgeMrChanges(comparison);
  assert.deepEqual(changes.map(x=>x.new_path),EDGE_MR.paths);
  const before=nativeEdgeSnapshot(comparison);
  const traces=[];
  const gtkRuntime=process.platform==="linux"?reviewedGtkEdgeRuntime():null;
  let cumulative=0;
  const snapshotSha256=createHash("sha256").update(JSON.stringify(before)).digest("hex");
  const invariant=async()=>{await guard();assert.deepEqual(nativeEdgeSnapshot(comparison),before,
    "read-only edge journey changed real Git working/index/ref state");};
  const exactTab=()=>dom('const tabs=[...document.querySelectorAll("[data-work-tab]")].filter(x=>x.dataset.workTab===arguments[0]);return tabs.length===1&&tabs[0].getAttribute("aria-selected")==="true";',[JSON.stringify(["gitlab.e2e.test",EDGE_MR.project,EDGE_MR.iid])]);
  await invariant();
  await until(exactTab,"exact active synthetic MR tab");
  await click("xpath",'//nav[@aria-label="Review sections"]//button[starts-with(normalize-space(.),"Changes")]');
  const exactRow='[role="treeitem"][data-path='+JSON.stringify(EDGE_MR.paths[0])+']';
  await until(()=>dom('return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0).length===1;',[exactRow]),"exact real MR edge file");
  await click("css selector",exactRow);
  await until(()=>journal().some(r=>r.host==="gitlab.e2e.test"&&r.method==="GET"&&
    /^\/api\/v4\/projects\/(?:team%2Fproject|1)\/merge_requests\/4\/changes$/i.test(r.path)&&r.status===200),
    "actual authenticated exact MR changes response");
  await invariant();
  const radio='[role="radio"][aria-label="Single file"]';
  const radioState=()=>dom('return document.querySelector(arguments[0])?.getAttribute("aria-checked")==="true"',[radio]);
  if(!await radioState())await click("css selector",radio);
  await until(radioState,"native Single file mode selected");
  const state=()=>dom(NATIVE_EDGE_DOM.state);
  const sane=async(expected)=>{const s=await state();assert.equal(s.path,expected);assert.equal(s.focused,true);
    assert.ok(s.max>200&&s.rect&&s.hit,"not a long visible native Diff pane");return s;};
  const first=EDGE_MR.paths[0],next=EDGE_MR.paths[1];
  await until(async()=>{const s=await state();return s.path===first&&s.max>200&&s.hit;},"exact first synthetic MR file");
  async function wheels(label,points,from,settle=450){
    nativeEdgeTraceLabel(label);
    await invariant();const s=await sane(from);
    const x=Math.floor(s.rect[0]+s.rect[2]/2),y=Math.floor(s.rect[1]+s.rect[3]/2);
    const nonce="edge-"+String(Date.now())+"-"+String(Math.random());
    assert.equal(await dom(NATIVE_EDGE_DOM.start,[nonce]),true);
    let trace,actionError;
    const wire=gtkRuntime?gtkEdgeWire(points,x,y,s.width,s.height,cumulative,gtkRuntime):{body:nativeEdgeWheel(points,x,y,s.width,s.height)};
    try{
      // Standard W3C native input endpoint. Any driver rejection propagates;
      // never substitute dispatchEvent, browser JS scroll or X11 discrete wheel.
      await api("POST","/actions",wire.body);
      if(gtkRuntime)cumulative=wire.end;
      await delay(settle);
    }catch(e){actionError=e;throw e;}finally{
      // Preserve original trusted-event observation even on a driver
      // rejection; cleanup must not replace the initial cause.
      try{
        trace=await dom(NATIVE_EDGE_DOM.finish,[nonce]);
        const evidence={label,points,from,trace,wire,backend:gtkRuntime??"standard-W3C",
          actionError:actionError?String(actionError.message):null};
        traces.push(evidence);await observeTrace(evidence);
        // GTK driver state is deliberately retained across phases. Reset
        // mid-gesture would inject inverse input or lose the cumulative base.
        if(!gtkRuntime)await api("DELETE","/actions");
      }catch(cleanupError){if(!actionError)throw cleanupError;}
    }
    await invariant();
    return validateNativeEdgeTrace(trace,points);
  }
  let pre=await settledEdgeState(()=>sane(first));
  for(let attempt=0;attempt<5;attempt++){
    const dy=edgeApproachDelta(pre);
    if(dy===null)break;
    const trace=await wheels("approach-bottom-"+(attempt+1),[{dy,pause:0}],first);
    const after=await settledEdgeState(()=>sane(first));
    assertNativeApproach(pre,after,trace,first);
    pre=after;
  }
  assert.ok(pre.max-pre.top>=5&&pre.max-pre.top<=60,
    "native input did not land inside file before fling");
  let trace=await wheels("fling",[130,70,55,45,30,20,12,9,8,12,10,9,8,8,8].map(dy=>({dy,pause:16})),first);
  assertNativeEdgeTransition(trace,{from:first,to:first});
  assert.ok(Math.abs((await sane(first)).top-pre.max)<=2,"fling did not reach exact bottom");
  await screenshot("native-mr-edge-fling");
  trace=await wheels("short-release",ticks(8,3),first);
  assertNativeEdgeTransition(trace,{from:first,to:first});
  await screenshot("native-mr-edge-short-release");
  trace=await wheels("next",ticks(8,16),first);
  assertNativeEdgeTransition(trace,{from:first,to:next,arm:true});
  assert.ok((await sane(next)).top<=2);
  await screenshot("native-mr-edge-next");
  trace=await wheels("reverse",[...ticks(-8,16),{dy:8,pause:0}],next);
  assertNativeEdgeTransition(trace,{from:next,to:next,arm:true,reverse:true});
  await screenshot("native-mr-edge-reverse");
  trace=await wheels("previous",ticks(-8,16),next);
  assertNativeEdgeTransition(trace,{from:next,to:first,arm:true});
  const terminal=await sane(first);assert.ok(Math.abs(terminal.max-terminal.top)<=2);
  await screenshot("native-mr-edge-previous");
  await invariant();
  if(gtkRuntime){
    await settledEdgeState(()=>sane(first));
    const nonce="edge-release-"+String(Date.now());
    assert.equal(await dom(NATIVE_EDGE_DOM.start,[nonce]),true);
    let releaseTrace,releaseError;
    try{await api("DELETE","/actions");await delay(200);}
    catch(e){releaseError=e;throw e;}
    finally{
      releaseTrace=await dom(NATIVE_EDGE_DOM.finish,[nonce]);
      const evidence={label:"release-input-source",points:[],from:first,trace:releaseTrace,
        backend:gtkRuntime,cumulativeBeforeRelease:cumulative,actionError:releaseError?String(releaseError.message):null};
      traces.push(evidence);await observeTrace(evidence);
    }
    verifyGtkEdgeRelease(releaseTrace,cumulative);
    await invariant();
  }
  record("GE-DIF-013","native embedded WebView trusted pixel wheel edge sequences",{
    exactMr:EDGE_MR.url,base:comparison.base,head:comparison.head,
    trustedPixelMode:true,flingStops:true,shortReleaseStops:true,
    exactAdjacentNext:true,armedReverseCancels:true,exactAdjacentPrevious:true,
    nativeWheelTraces:traces,untouchedGitSnapshotSha256:snapshotSha256,
    backend:gtkRuntime??"standard-W3C",releaseSeparatelyObserved:!!gtkRuntime,
    physicalTrackpadVerified:false,scope:"native input partial candidate; real hardware separate",
  });
}
