import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { chromeTreeRss,metricMap,summarizeLayout } from "../../scripts/e2e-performance-metrics.mjs";
import {withFixture,until} from "../apple-repo-browser/frozen-cdp-harness.mjs";
const out=process.env.GE_E2E_OUTPUT_DIR;
assert.ok(out);
await withFixture("test/apple-review-browser/fixture.html",async({url,send,evaluate,click,chromePid,delay})=>{
 const layouts={};const version=await send("Browser.getVersion");
 await send("Performance.enable",{timeDomain:"timeTicks"});
 await send("Network.setCacheDisabled",{cacheDisabled:true});
 await send("Emulation.setCPUThrottlingRate",{rate:1});
 const metrics=async()=>metricMap(await send("Performance.getMetrics"));
 for(const [layout,width,height,theme] of [["vertical",1440,1000,"light"],["compact",1024,768,"dark"],["horizontal",1440,900,"light"]]){
  const samples=[];
  for(let index=0;index<5;index++){
   await send("Page.navigate",{url:"about:blank"});await until(()=>evaluate('location.href==="about:blank"'),"isolated sample reset");
   await send("Storage.clearDataForOrigin",{origin:new URL(url).origin,storageTypes:"local_storage"});
   await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:false});
   const target=url+`?mode=design-diff&layout=${layout}&theme=${theme}&docs=1&prefs-demo=1&perf-sample=${index}`;
   let start=performance.now();await send("Page.navigate",{url:target});
   await until(()=>evaluate(`location.href===${JSON.stringify(target)}&&!!document.querySelector('button[aria-label="Full file"]')&&!!document.querySelector('tr[data-line]')`),"actual renderer startup",30000);
   const rendererReadyMs=performance.now()-start;start=performance.now();
   if(!(await evaluate('!!document.querySelector(".review-continuous-flow[data-follow-content=true]")')))await click('button[aria-label="Continuous files"]');
   await until(()=>evaluate('!!document.querySelector(".review-continuous-flow[data-follow-content=true]")'),"continuous mode");
   if(await evaluate('document.querySelector("button[aria-label=\\\"Full file\\\"]")?.getAttribute("aria-pressed")!=="true"'))await click('button[aria-label="Full file"]');
   await until(()=>evaluate('document.querySelector("button[aria-label=\\\"Full file\\\"]")?.getAttribute("aria-pressed")==="true"&&!!document.querySelector("[data-review-full-file-slot] tr[data-line]")'),"full comparison");
   const fullFileReadyMs=performance.now()-start;
   const counts=()=>evaluate('({reads:Number(document.documentElement.dataset.preferenceReads),mounted:document.querySelectorAll("[data-review-flow-body=true]").length,total:document.querySelectorAll("[data-review-flow-path]").length,current:document.querySelector("[data-flow-current=true]")?.dataset.reviewFlowPath})');
   const initial=await counts();assert.ok(initial.total>=100&&initial.mounted<=10&&initial.reads<=10);
   await send("HeapProfiler.collectGarbage");await delay(500);
   const idleStart=await metrics();await delay(500);const idleEnd=await metrics();
   const wheel=await evaluate(`(()=>{const host=document.querySelector('[data-mr-review-flow]');const t=[...host.children].find(n=>n.dataset.reviewFlowPath==="src/large/example-080.ts");const r=host.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,deltaX:0,deltaY:t.getBoundingClientRect().top-r.top-4}})()`);
   const wheelStart=await metrics();start=performance.now();await send("Input.dispatchMouseEvent",{type:"mouseWheel",...wheel});
   await until(()=>evaluate(`(()=>{const a=document.querySelector('[data-flow-current="true"]');const n=Number(a?.dataset.reviewFlowPath?.split("example-")[1]?.split(".")[0]);const h=document.querySelector('[data-mr-review-flow]');const v=h.getBoundingClientRect();return n>=30&&!h.querySelector('[data-review-file-loading]')&&[...a.querySelectorAll('[data-review-full-file-slot] tr[data-line]')].some(x=>{const r=x.getBoundingClientRect();return r.top>=v.top&&r.bottom<=v.bottom})})()`),"distant visible full-file rows",15000);
   const wheelReadyMs=performance.now()-start;const wheelEnd=await metrics();const final=await counts();
   assert.ok(final.reads-initial.reads<=10&&final.mounted<=10);
   await send("HeapProfiler.collectGarbage");const retained=await metrics();
   samples.push({index,rendererReadyMs,fullFileReadyMs,wheelReadyMs,idleTaskMs:(idleEnd.TaskDuration-idleStart.TaskDuration)*1000,wheelTaskMs:(wheelEnd.TaskDuration-wheelStart.TaskDuration)*1000,wheelScriptMs:(wheelEnd.ScriptDuration-wheelStart.ScriptDuration)*1000,heapBytes:retained.JSHeapUsedSize,nodes:retained.Nodes,rssBytes:chromeTreeRss(chromePid),mountedBodies:final.mounted,comparisonReads:final.reads,landedPath:final.current});
  }
  layouts[layout+"/"+theme]={samples,statistics:summarizeLayout(samples)};
 }
 await writeFile(path.join(out,"renderer-104-file-observations.json"),JSON.stringify({scope:"real Chromium renderer 104-file budget and unpaired measurements; competing suites may affect timing; no actual native cold-start or performance admission",sourceSha:process.env.GITHUB_SHA,chrome:version.product,layouts,caseAdmitted:false,performanceCredit:false},null,2)+"\n",{flag:"wx"});
 console.log("GE_RENDERER_CHECK "+JSON.stringify({id:"GE-PERF-001",check:"actual-104-file-renderer-bounded-mount-scroll-and-unpaired-samples-partial",variant:"synthetic-IPC-real-Chromium"}));
});
