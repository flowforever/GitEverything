import test from "node:test";
import assert from "node:assert/strict";
import {steps,validatePlan,validateTrace,verifyTransition,verifyBoundaryCoast,WINDOWS_COAST_PLAN} from "./e2e-native-owned-edge-journey.mjs";
import {validateReceipt,nativeViewport} from "./e2e-native-owned-edge-transport.mjs";
const plan=steps(1,6),point={x:100,y:120},from="a-edge.txt",to="b-edge.txt";
function fixture(){
 const events=plan.map((p,i)=>({time:50+i*55,eventTime:50+i*55,trusted:true,mode:0,dx:0,dy:40,...point,onPane:true}));
 const samples=[{time:0,path:from,cue:false,armed:false,top:800,max:800,focused:true},{time:275,path:from,cue:true,armed:true,top:800,max:800,focused:true},{time:500,path:to,cue:false,armed:false,top:0,max:800,focused:true}];
 return {started:0,events,samples};
}
test("bounded fixed phase and native pulse plan",()=>{assert.deepEqual(validatePlan("next",plan),plan);for(const bad of [[],steps(1,40).concat(steps(1,1)),[{sign:0,pause:40}],[{sign:1,pause:101}],[{sign:1,pause:40,cmd:"bad"}]])assert.throws(()=>validatePlan("next",bad));assert.throws(()=>validatePlan("unknown",plan))});
test("trusted exact delivered packets and quiet pixel transition",()=>{const t=fixture();assert.deepEqual(validateTrace(t,plan,point),{mode:0,step:40});verifyTransition(t,{from,to,mode:0,armed:true})});
test("fail closed for synthetic, missed, wrong target, coalesced, changed mode or stalled delivery",()=>{for(const mutate of [t=>t.events[0].trusted=false,t=>t.events.pop(),t=>t.events[0].x+=5,t=>t.events[0].dy=-40,t=>t.events[0].onPane=false,t=>t.events[1].time=220,t=>t.events[0].mode=1,t=>t.events[1].dy=80,t=>t.samples[0].focused=false]){const t=fixture();mutate(t);assert.throws(()=>validateTrace(t,plan,point,{mode:0,step:40}))}});
test("fail closed for missing arm, premature transition or skipped/repeated file",()=>{for(const mutate of [t=>t.samples[1].armed=false,t=>t.samples[2].time=400,t=>t.samples[2].path="c-edge.txt",t=>t.samples.push({...t.samples[0],time:600})]){const t=fixture();mutate(t);assert.throws(()=>verifyTransition(t,{from,to,mode:0,armed:true}))}});
test("receipt must independently preserve exact app/window, position, plan and no permission change",()=>{const v={nativeWindow:{innerX:20,innerY:30}},r=plan.map((p,i)=>({index:i,...p,pid:444,windowID:3,x:120,y:150,uptime:i/10,existingGrant:true,permissionsChanged:false,globalInputPosted:false}));assert.equal(validateReceipt(r,plan,point,v,"darwin",444),r);for(const mutate of [a=>a.pop(),a=>a[1].pid=5,a=>a[1].windowID=4,a=>a[1].x=121,a=>a[1].permissionsChanged=true,a=>a[0].existingGrant=false,a=>a[1].globalInputPosted=true,a=>a[1].sign=-1]){const a=structuredClone(r);mutate(a);assert.throws(()=>validateReceipt(a,plan,point,v,"darwin",444))}});

test("Linux native receipt must prove exact active client is in private Xvfb pointer ancestry, never a frame alone",()=>{
 const r=plan.map((p,i)=>({index:i,...p,pid:444,windowID:"3",x:120,y:150,uptime:i/10,existingGrant:true,permissionsChanged:false,globalInputPosted:true,activeClient:"3",pointerAncestry:["1","2","3","4"],privateXvfb:true}));
 assert.equal(validateReceipt(r,plan,point,{},"linux",444),r);
 for(const bad of [["1","2","4"],["3","2","4"],["1","3","3"],["1","2"],["1","2","invalid"]]){const a=structuredClone(r);a[1].pointerAncestry=bad;assert.throws(()=>validateReceipt(a,plan,point,{},"linux",444))}
 for(const mutate of [a=>a[0].activeClient="4",a=>a[0].privateXvfb=false,a=>a[0].globalInputPosted=false]){const a=structuredClone(r);mutate(a);assert.throws(()=>validateReceipt(a,plan,point,{},"linux",444))}
});


test("native viewport rejection preserves exact queried values and no input instead of weakening geometry",async()=>{
 const state={x:836,y:436,width:1280,height:768,dpr:1};
 const n={label:"main",scale:1,innerX:320,innerY:71,innerWidth:1280,innerHeight:768,outerX:320,outerY:71,outerWidth:1280,outerHeight:800};
 const valid={x:836,y:436,innerWidth:1280,innerHeight:768,devicePixelRatio:1,nativeWindow:n,nativeQueries:Object.fromEntries(["inner_position","inner_size","outer_position","outer_size","scale_factor"].map(k=>[k,{status:"fulfilled",value:{}}]))};
 assert.deepEqual(await nativeViewport(async()=>valid,state),valid);
 for(const row of [{...valid,nativeWindow:{...n,innerHeight:800}}, {...valid,nativeWindow:{...n,scale:2}}, {...valid,nativeQueries:{...valid.nativeQueries,inner_size:{status:"rejected",error:"unavailable"}},nativeWindow:{...n,innerHeight:undefined}}, {...valid,nativeQueries:{...valid.nativeQueries,outer_size:{status:"rejected",error:"unavailable"}}}]){
  await assert.rejects(()=>nativeViewport(async()=>row,state),e=>e.message==="exact native CSS viewport unavailable"&&e.raw.viewport===row&&e.raw.nativeInputPosted===false&&e.raw.receipt===null&&e.raw.expected.height===768)
 }
});

test("exact sustained declining native tail from existing edge never arms and keeps exact file; refuse any incomplete/coalesced/synthetic evidence",()=>{
  const plan=WINDOWS_COAST_PLAN,point={x:682,y:426},from="a-edge.txt";
  const trace={started:0,
    events:plan.map((p,i)=>({time:20+i*40,eventTime:20+i*40,trusted:true,mode:0,dx:0,dy:100*p.wheelData/120,...point,onPane:true})),
    samples:Array.from({length:42},(_,i)=>({time:i*12,path:from,cue:false,armed:false,top:2518,max:2518,focused:true,mounted:true,...point}))};
  assert.equal(validatePlan("boundary-coast",plan),plan);
  verifyBoundaryCoast(trace,from,{mode:0,step:100});
  for(const mutate of [
    t=>t.events[1].dy=400,t=>t.events[0].dy=100,t=>t.events[0].trusted=false,t=>t.events.pop(),
    t=>t.events[3].time=202,t=>t.samples[0].top=2000,t=>t.samples[10].armed=true,t=>t.samples[12].path="b-edge.txt",
    t=>t.samples.splice(3,20),t=>t.samples.splice(-25),t=>t.samples.at(-1).cue=true,
  ]){const bad=structuredClone(trace);mutate(bad);assert.throws(()=>verifyBoundaryCoast(bad,from,{mode:0,step:100}))}
  for(const bad of [plan.slice(0,4),plan.map(p=>({...p,wheelData:120})),plan.map(p=>({...p,pause:55})),plan.map(p=>({...p,sign:-1}))])assert.throws(()=>validatePlan("boundary-coast",bad));
  const viewport={nativeWindow:{innerX:8,innerY:31}},receipt=plan.map((p,i)=>({index:i,...p,pid:2548,windowID:"655798",x:690,y:457,uptime:i/10,existingGrant:true,permissionsChanged:false,globalInputPosted:true}));
  assert.equal(validateReceipt(receipt,plan,point,viewport,"win32",2548),receipt);
  const bad=structuredClone(receipt);bad[2].wheelData=120;assert.throws(()=>validateReceipt(bad,plan,point,viewport,"win32",2548));
});
