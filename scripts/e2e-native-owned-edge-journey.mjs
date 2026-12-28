// Actual native OS wheel input journey for the shared Repo Single-file Diff.
// Never use embedded WebDriver /actions wheel: tauri-plugin-wdio-webdriver
// 1.5.1 executor.rs dispatch_scroll_event uses new WheelEvent+dispatchEvent.
// A trusted native observation is REQUIRED for every packet. The contract
// and physical trackpad are separate; Linux prior MR cadence failure remains.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

export const EDGE_FILES = ["a-edge.txt", "b-edge.txt", "c-edge.txt"];
export const EDGE_IDLE_MS = 160;
export const EDGE_MIN_PUSH_MS = 180;
export const EDGE_DISTANCE = 120;
export const EDGE_MAX_PACKETS = 40;
export const EDGE_PHASES = ["calibration", "in-file-approach-1", "in-file-approach-2", "in-file-approach-3",
 "short-release", "next", "reverse", "top-restore", "previous"];
export const COAST_PHASES=["calibration","in-file-approach-1","in-file-approach-2","in-file-approach-3","boundary-coast","next"];
export const WINDOWS_COAST_PLAN=Object.freeze([480,360,240,120,120,120,120].map(wheelData=>Object.freeze({sign:1,pause:40,wheelData})));
export function steps(sign, count, pause = 55) {
  assert.ok(sign === 1 || sign === -1);
  assert.ok(Number.isSafeInteger(count) && count > 0 && count <= EDGE_MAX_PACKETS);
  assert.ok(Number.isSafeInteger(pause) && pause >= 20 && pause <= 100);
  return Array.from({ length: count }, () => ({ sign, pause }));
}
export function validatePlan(phase, plan) {
  assert.ok(phase==="boundary-coast"||EDGE_PHASES.includes(phase), "unapproved native wheel phase");
  assert.ok(Array.isArray(plan) && plan.length > 0 && plan.length <= EDGE_MAX_PACKETS);
  if(phase==="boundary-coast"){assert.deepEqual(plan,WINDOWS_COAST_PLAN,"exact declining Windows pulse plan only");return plan;}
  for (const p of plan) {
    assert.deepEqual(Object.keys(p).sort(), ["pause", "sign"]);
    assert.ok(p.sign === -1 || p.sign === 1);
    assert.ok(Number.isInteger(p.pause) && p.pause >= 20 && p.pause <= 100);
  }
  assert.ok(plan.reduce((n, p) => n + p.pause, 0) <= 4000, "bounded native wheel burst");
  return plan;
}
const stateCode = `
const panes=[...document.querySelectorAll(".review-paged-scroll")].filter(e=>e.getClientRects().length&& !e.closest("[inert],[hidden],[aria-hidden=true]"));
if(panes.length!==1)return {invalid:true,focused:document.hasFocus()};
const pane=panes[0],marker=pane.querySelector('[data-flow-current="true"]'),cue=document.querySelector(".review-file-edge-cue");
const r=pane.getBoundingClientRect(),x=Math.floor(r.left+r.width/2),y=Math.floor(r.top+r.height/2),hit=document.elementFromPoint(x,y);
const raw=marker?.dataset.reviewFlowPath??null;const file=raw?.startsWith("unstaged:")?raw.slice(9):null;const shell=marker?.querySelector('[data-local-diff-shell][data-diff-file-path]'),body=shell?.innerText??"";
return {path:raw?.startsWith("unstaged:")?raw.slice(9):null,top:pane.scrollTop,max:pane.scrollHeight-pane.clientHeight,
 cue:!!cue,armed:!!cue?.hasAttribute("data-armed"),focused:document.hasFocus(),rect:[r.x,r.y,r.width,r.height],
 x,y,width:innerWidth,height:innerHeight,dpr:devicePixelRatio,hit:!!hit&&pane.contains(hit)&&!hit.closest('button,input,textarea,select,[contenteditable=true],[role=dialog],[role=menu]'),
 mounted:!!file&&shell?.dataset.diffFilePath===file&&!!shell.querySelector('[data-gd-diff-row-focus] .diff-line')&&body.includes("OLD native edge "+file+" row")&&body.includes("NEW native edge "+file+" row")};
`;
export const EDGE_OBSERVER = {
  state:stateCode,
  start:`if(window.__geOwnedNativeEdge)return false;
  const nonce=arguments[0],read=()=>{${stateCode}},events=[],samples=[],started=performance.now();
  const sample=()=>{if(samples.length<2048)samples.push({time:performance.now(),...read()});};
  const listener=e=>{if(events.length<128)events.push({time:performance.now(),eventTime:e.timeStamp,trusted:e.isTrusted,mode:e.deltaMode,dx:e.deltaX,dy:e.deltaY,x:e.clientX,y:e.clientY,onPane:!!e.target.closest?.(".review-paged-scroll")});};
  document.addEventListener("wheel",listener,{capture:true,passive:true});
  const timer=setInterval(sample,12);sample();
  window.__geOwnedNativeEdge={nonce,events,samples,started,timer,listener};return true;`,
  finish:`const p=window.__geOwnedNativeEdge;if(!p||p.nonce!==arguments[0])return null;
  clearInterval(p.timer);document.removeEventListener("wheel",p.listener,true);delete window.__geOwnedNativeEdge;
  return {events:p.events,samples:p.samples,started:p.started};`
};
export function validateTrace(trace, plan, point, calibration = null) {
  assert.ok(trace && Number.isFinite(trace.started) && Array.isArray(trace.events) &&
    Array.isArray(trace.samples) && trace.samples.length >= 2 && trace.samples.length < 2048);
  assert.equal(trace.events.length, plan.length, "actual native packet lost, coalesced or extra; no pass");
  for(const [i,e] of trace.events.entries()){
    assert.ok(e.trusted===true && e.onPane===true, "non-native or wrong-target wheel input");
    assert.ok([0,1,2].includes(e.mode) && Number.isFinite(e.dy) && Math.sign(e.dy)===plan[i].sign && Math.abs(e.dy)>=(e.mode===0?2:1) && e.dx===0);
    assert.ok(Math.abs(e.x-point.x)<=2 && Math.abs(e.y-point.y)<=2, "native packet hit wrong point");
    assert.ok(Number.isFinite(e.time)&&Number.isFinite(e.eventTime)&&e.time>=trace.started);
    if(calibration)assert.ok(e.mode===calibration.mode&&Math.abs(e.dy)===calibration.step*(plan[i].wheelData===undefined?1:plan[i].wheelData/120),"native packet changed calibrated mode/magnitude");
    if(i)assert.ok(e.time>=trace.events[i-1].time&&e.time-trace.events[i-1].time<EDGE_IDLE_MS,
      "actual WebView delivery stalled at/above 160ms; no gesture claim");
  }
  assert.ok(trace.samples.every(s=>Number.isFinite(s.time)&&s.focused===true&&EDGE_FILES.includes(s.path)&&
    Number.isFinite(s.top)&&Number.isFinite(s.max)), "lost exact native pane/focus");
  return {mode:trace.events[0].mode,step:Math.abs(trace.events[0].dy)};
}
const atBottom=s=>Math.abs(s.max-s.top)<=2,atTop=s=>Math.abs(s.top)<=2;
export function verifyTransition(trace,{from,to,mode,reverse=false,armed=false}) {
  const paths=trace.samples.map(s=>s.path).filter((p,i,a)=>i===0||p!==a[i-1]);
  assert.deepEqual(paths,from===to?[from]:[from,to],"skipped or repeated file transition");
  const first=trace.samples[0],last=trace.samples.at(-1);
  assert.equal(first.path,from);assert.equal(last.path,to);
  assert.equal(last.cue,false,"cue remains after quiet release");
  const arm=trace.samples.find(s=>s.armed===true&&s.path===from);
  if(armed)assert.ok(arm,"actual armed cue not observed");
  else assert.equal(Boolean(arm),false,"unexpected armed cue");
  if(reverse){
    const flip=trace.events.find((e,i,a)=>i>0&&Math.sign(e.dy)!==Math.sign(a[i-1].dy));
    assert.ok(flip,"actual reverse packet missing");
    if(mode===0)assert.ok(arm&&arm.time<=flip.time,"reverse did not occur after actual arm");
  }
  if(from!==to){
    const changed=trace.samples.find(s=>s.path===to);
    const firstEvent=trace.events[0],lastEvent=trace.events.at(-1);
    assert.ok(lastEvent.time-firstEvent.time>=EDGE_MIN_PUSH_MS,"push too short to prove switch");
    assert.ok(changed.time-firstEvent.time>=EDGE_MIN_PUSH_MS,"file switched before sustained push threshold");
    if(mode===0)assert.ok(changed.time-lastEvent.time>=EDGE_IDLE_MS-1,"pixel file changed before actual quiet release");
  }
}
export function verifyBoundaryCoast(trace,from,calibration){
 assert.equal(calibration.mode,0,"native declining amplitude requires actual pixel-mode wheel delivery");
 validateTrace(trace,WINDOWS_COAST_PLAN,{x:trace.samples[0].x,y:trace.samples[0].y},calibration);
 const e=trace.events,s=trace.samples;
 assert.ok(s[0].time<=e[0].time&&s.at(-1).time-e.at(-1).time>=EDGE_IDLE_MS,"must start at already-reached boundary and observe the entire quiet release");
 assert.ok(s.every(x=>x.path===from&&atBottom(x)&&!x.armed&&x.focused&&x.mounted),"declining native tail armed, switched or moved off boundary");
 assert.ok(s.every((x,i)=>i===0||(x.time>=s[i-1].time&&x.time-s[i-1].time<EDGE_IDLE_MS)),"passive sample gap hides possible arm or change");
 for(let i=1;i<=3;i++)assert.ok(e[i].dy<e[i-1].dy&&e[i-1].dy-e[i].dy>0.5,"actual native amplitudes did not strictly decline");
 assert.ok(e[3].time-e[0].time<EDGE_MIN_PUSH_MS,"decline did not precede arm threshold");
 assert.ok(e.at(-1).time-e[0].time>=EDGE_MIN_PUSH_MS&&e.reduce((sum,x)=>sum+x.dy,0)>=EDGE_DISTANCE,"tail too short/small to distinguish deliberate push");
 verifyTransition(trace,{from,to:from,mode:0});
}
export async function runOwnedEdgeJourney({dom,until,guard,burst,screenshot,traceFile,record,coastOnly=false}) {
  assert.ok([dom,until,guard,burst,screenshot,traceFile,record].every(v=>typeof v==="function"));
  const [first,second]=EDGE_FILES;
  const state=()=>dom(EDGE_OBSERVER.state);
  const sane=async(path)=>{const s=await state();assert.equal(s.path,path);assert.ok(s.focused&&s.hit&&s.max>200&&s.mounted,"actual settled long owned Diff pane absent");return s;};
  async function stable(path){
    let last;
    return until(async()=>{const s=await state();
      if(!s.focused||!s.hit||s.path!==path||!s.mounted||s.max<=200){last=null;return false;}
      const settled=last&&Math.abs(last.top-s.top)<=1&&last.max===s.max&&!s.cue;last=s;return settled&&s;
    },"settled exact native Diff pane "+path,15000);
  }
  const traces=[];
  let calibration;
  async function wheel(phase,plan,from){
    validatePlan(phase,plan);await guard();
    const s=await sane(from),point={x:s.x,y:s.y};
    const nonce="owned-native-edge-"+phase;
    assert.equal(await dom(EDGE_OBSERVER.start,[nonce]),true);
    let raw,receipt,error;
    try{receipt=await burst({phase,plan,state:s});await delay(500);}
    catch(e){error=String(e.message);receipt=e.raw??receipt;throw e}
    finally{
      raw=await dom(EDGE_OBSERVER.finish,[nonce]);
      const evidence={phase,plan,from,point,receipt:receipt??null,trace:raw,error:error??null};
      traces.push(evidence);await traceFile(evidence);
    }
    await guard();
    const delivered=validateTrace(raw,plan,point,calibration);
    return {raw,delivered};
  }
  assert.equal(typeof coastOnly,"boolean");
  let before=await stable(first);assert.ok(atTop(before),"exact first file starts at top");
  let r=await wheel("calibration",steps(1,1),first);calibration=r.delivered;
  let after=await stable(first);
  assert.ok(after.top>before.top+1 && !atBottom(after),"real native scroll calibration must advance inside file");
  const moved=after.top-before.top;
  verifyTransition(r.raw,{from:first,to:first,mode:calibration.mode});
  for(let i=1;i<=3&&!atBottom(after);i++){
    const count=Math.max(3,Math.min(EDGE_MAX_PACKETS,Math.ceil((after.max-after.top)/moved)+4));
    before=after;r=await wheel("in-file-approach-"+i,steps(1,count,40),first);
    verifyTransition(r.raw,{from:first,to:first,mode:calibration.mode});
    after=await stable(first);assert.ok(after.top>before.top,"no actual native in-file scroll progress");
  }
  assert.ok(atBottom(after),"actual inside-file burst did not reach exact bottom");
  if(coastOnly){
    assert.equal(calibration.mode,0,"Windows coast fixture must deliver native pixel-mode packets");
    await screenshot("coast-before");
    r=await wheel("boundary-coast",WINDOWS_COAST_PLAN,first);
    verifyBoundaryCoast(r.raw,first,calibration);
    assert.ok(atBottom(await stable(first)));await screenshot("coast-after");
    const sustained=Math.max(6,Math.ceil(EDGE_DISTANCE/calibration.step)+2);
    assert.ok(sustained<=18,"native step too small for bounded intentional contrast");
    r=await wheel("next",steps(1,sustained),first);
    verifyTransition(r.raw,{from:first,to:second,mode:0,armed:true});
    assert.ok(atTop(await stable(second)));await screenshot("coast-contrast-next");await guard();
    record("GE-DIF-013","actual Windows native declining boundary tail and deliberate contrast",{
      calibration,startedAtAlreadyReachedBoundary:true,decliningNativeTailStayed:true,actualDeliberateContrastNext:true,
      tracePhases:traces.map(t=>t.phase),physicalTrackpadVerified:false,fullNativeCaseAdmitted:false,
      scope:"native scripted decreasing SendInput amplitude only; independently union prior #186 before any whole-cell consideration"});
    return;
  }
  await screenshot("inside-burst-stops");
  r=await wheel("short-release",steps(1,2,40),first);
  assert.ok(r.raw.events.at(-1).time-r.raw.events[0].time<EDGE_MIN_PUSH_MS);
  verifyTransition(r.raw,{from:first,to:first,mode:calibration.mode});
  assert.ok(atBottom(await stable(first)));await screenshot("short-release-stops");
  const sustained=Math.max(6,calibration.mode===0?Math.ceil(EDGE_DISTANCE/calibration.step)+2:6);
  assert.ok(sustained<=18,"native step too small for bounded deliberate push");
  r=await wheel("next",steps(1,sustained),first);
  verifyTransition(r.raw,{from:first,to:second,mode:calibration.mode,armed:calibration.mode===0});
  assert.ok(atTop(await stable(second)));await screenshot("exact-next");
  // Pixel input reverses after the actual visible arm. Discrete input
  // switches immediately on arming, so reverse before that point and prove
  // the entire same burst remains blocked instead of claiming armed reversal.
  const reversePlan=calibration.mode===0?[...steps(-1,sustained),...steps(1,1)]:
    [...steps(-1,2),...steps(1,1),...steps(-1,sustained)];
  r=await wheel("reverse",reversePlan,second);
  verifyTransition(r.raw,{from:second,to:second,mode:calibration.mode,armed:calibration.mode===0,reverse:true});
  await screenshot("reverse-cancels");
  after=await stable(second);
  if(!atTop(after)){
    // One bounded native inside-file return. It must stay latched in the
    // same file at the top, never perform the previous-file jump.
    const count=Math.max(3,Math.min(EDGE_MAX_PACKETS,Math.ceil(after.top/moved)+3));
    r=await wheel("top-restore",steps(-1,count,40),second);
    verifyTransition(r.raw,{from:second,to:second,mode:calibration.mode});
    assert.ok(atTop(await stable(second)),"native return to exact top failed");
  }
  r=await wheel("previous",steps(-1,sustained),second);
  verifyTransition(r.raw,{from:second,to:first,mode:calibration.mode,armed:calibration.mode===0});
  assert.ok(atBottom(await stable(first)));await screenshot("exact-previous");await guard();
  record("GE-DIF-013","actual owned native OS wheel shared Repo Diff edge journey",{
    calibration,fromInsideBurstStops:true,shortReleaseStops:true,exactAdjacentNext:true,reverseCancels:true,
    exactAdjacentPrevious:true,pixelArmedReversal:calibration.mode===0,discretePendingReversal:calibration.mode!==0,
    tracePhases:traces.map(t=>t.phase),physicalTrackpadVerified:false,fullNativeCaseAdmitted:false,
    scope:"shared Repo Diff actual native wheel only; no MR stall resolution or physical inertia claim"
  });
}
