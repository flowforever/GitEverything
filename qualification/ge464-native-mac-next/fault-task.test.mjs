// Real single-threaded JS task A/B; invoke transport mocked with a deliberately
// unresolved begin Promise, not claimed as native WebView timing evidence.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { performance } from "node:perf_hooks";
import test from "node:test";
const source = readFileSync(new URL("./assets/fixture.js",import.meta.url),"utf8");
test("same task enters busy loop before begin Promise settles, and queued pulse follows end",async()=>{
  const seen=[];
  let resolveBegin;
  const beginPromise=new Promise(resolve=>{resolveBegin=resolve});
  const window={__TAURI__:{core:{invoke:(_cmd,args)=>{
    seen.push({ ...args, at:performance.now() });
    return args.kind==="begin"?beginPromise:Promise.resolve();
  }}}};
  vm.runInNewContext(source,{window,document:{querySelector:()=>({textContent:""}),addEventListener:()=>{}},performance});
  setTimeout(()=>{window.fixturePulse(1);resolveBegin()},0);
  const called=performance.now();
  window.fixtureFault(100);
  const returned=performance.now();
  assert.ok(returned-called>=4900,"fault function unexpectedly yielded before full loop");
  assert.deepEqual(seen.map(x=>x.kind),["ready","begin","end"]);
  assert.equal(seen[1].faultPhase,1);assert.equal(seen[2].faultEpoch,100);
  assert.equal(seen[2].faultPhase,2);assert.ok(seen[2].faultElapsedMs>=5000);
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(seen.map(x=>x.kind),["ready","begin","end","pulse"]);
  assert.equal(seen[3].faultPhase,2);assert.ok(seen[3].eventSequence>seen[2].eventSequence);
  assert.ok(seen[3].faultElapsedMs>=seen[2].faultElapsedMs);
});

test("embedded peer input acknowledgement requires armed one-shot trusted focused key", async()=>{
  const seen=[];
  let keydown,focused=false;
  const window={__TAURI__:{core:{invoke:(_cmd,args)=>{seen.push(args);return Promise.resolve();}}}};
  vm.runInNewContext(source,{window,document:{
    querySelector:()=>({textContent:""}),addEventListener:(kind,handler)=>{if(kind==="keydown")keydown=handler;},
    hasFocus:()=>focused,
  },performance});
  window.fixtureArmPeerInput(777);
  const valid={key:"z",repeat:false,isTrusted:true};
  keydown(valid); // not focused
  focused=true;
  keydown({...valid,isTrusted:false});
  keydown({...valid,repeat:true});
  keydown({...valid,key:"x"});
  assert.deepEqual(seen.map(x=>x.kind),["ready","armed"]);
  keydown(valid);
  keydown(valid);
  assert.deepEqual(seen.map(x=>x.kind),["ready","armed","trusted_input"]);
  assert.equal(seen[2].token,777);
});

test("checkpoint captures actual draft and scroll, restores only fresh state",async()=>{
  function renderer(){
    const seen=[],status={textContent:""},draft={value:""},scroller={scrollTop:0};
    const window={__TAURI__:{core:{invoke:(_cmd,args)=>{seen.push(args);return Promise.resolve();}}}};
    vm.runInNewContext(source,{window,document:{
      querySelector:id=>id==="#draft"?draft:id==="#scroll-probe"?scroller:status,
      addEventListener:()=>{}
    },performance});
    return {window,seen,draft,scroller};
  }
  const a=renderer();
  await a.window.fixtureApply(101);
  await a.window.fixtureSeal(2001);
  assert.equal(a.seen.at(-1).kind,"sealed");
  assert.equal(a.seen.at(-1).checkpointText,"synthetic acknowledged text");
  assert.equal(a.seen.at(-1).checkpointScroll,123);
  await assert.rejects(a.window.fixtureSeal(2001),/wrong checkpoint/);
  const a2=renderer();
  await a2.window.fixtureRestore(2004,a.seen.at(-1).checkpointText,a.seen.at(-1).checkpointScroll);
  assert.equal(a2.draft.value,"synthetic acknowledged text");
  assert.equal(a2.scroller.scrollTop,123);
  assert.equal(a2.seen.at(-1).kind,"restored");
  await assert.rejects(a2.window.fixtureRestore(2004,"different",0),/not a fresh renderer/);
});
