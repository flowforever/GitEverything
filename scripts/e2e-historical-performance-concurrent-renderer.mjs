// Real concurrent Chromium window targets against the same shared test graph.
// Synthetic IPC per fixture document; NOT a native desktop/provider/production
// package or refactor comparison. No C/R marker or formal PERF002 admission.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import path from "node:path";
import os from "node:os";
import { setTimeout as delay } from "node:timers/promises";
const input=process.env.APPLE_REPO_FIXTURE_DIST, out=process.env.GE_E2E_OUTPUT_DIR;
assert.ok(input&&out&&path.isAbsolute(input)&&path.isAbsolute(out));
assert.equal(process.env.APPLE_REPO_REUSE,"1");
const dist=await realpath(input), output=await realpath(out);
const needed=["test/apple-repo-browser/agent-remaining-semantic.html","test/apple-review-browser/ai-context-semantic.html","test/apple-review-browser/fixture.html"];
for(const file of needed)await readFile(path.join(dist,file));
const root=await mkdtemp(path.join(os.tmpdir(),"ge-perf002-concurrent-"));
let server,browser,ws,seq=0;
const pending=new Map(), opened=[], sockets=[];
const sha=b=>createHash("sha256").update(b).digest("hex");
const timestamp=()=>Math.round(performance.now()*1000)/1000;
const timeline=[];
const note=(kind,data={})=>timeline.push({kind,atMs:timestamp(),...data});
async function until(fn,description,timeout=30000){
  const end=performance.now()+timeout;
  while(performance.now()<end){const value=await fn();if(value)return value;await delay(50);}
  throw Error("Timed out: "+description);
}
function cdp(method,params={},sessionId){
  assert.ok(ws?.readyState===WebSocket.OPEN);
  return new Promise((resolve,reject)=>{
    const id=++seq;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error("CDP timeout: "+method));},15000);
    pending.set(id,{resolve,reject,timer});
    ws.send(JSON.stringify({id,method,params,...(sessionId?{sessionId}:{})}));
  });
}
async function makeTarget(name,url){
  const {targetId}=await cdp("Target.createTarget",{url:"about:blank",newWindow:true});
  opened.push(targetId);
  const {windowId}=await cdp("Browser.getWindowForTarget",{targetId});
  const {sessionId}=await cdp("Target.attachToTarget",{targetId,flatten:true});
  const send=(method,params)=>cdp(method,params,sessionId);
  const evaluate=async expression=>{
    const {result,exceptionDetails}=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
    assert.ok(!exceptionDetails,"actual target evaluation failed: "+name);
    return result.value;
  };
  const click=async selector=>{
    const point=await until(()=>evaluate('(()=>{const e='+selector+';if(!e||e.disabled)return null;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&hit&&e.contains(hit)?{x,y}:null})()'),name+" visible exact control");
    for(const type of ["mousePressed","mouseReleased"])await send("Input.dispatchMouseEvent",{type,button:"left",clickCount:1,...point});
  };
  const key=async(key,modifiers=0)=>{
    const code=key==="Enter"?"Enter":"Key"+key.toUpperCase(),windowsVirtualKeyCode=key==="Enter"?13:key.toUpperCase().charCodeAt(0);
    for(const type of ["rawKeyDown","keyUp"])await send("Input.dispatchKeyEvent",{type,key,code,windowsVirtualKeyCode,modifiers});
  };
  await send("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send("Performance.enable",{});
  await send("Page.navigate",{url});
  await until(()=>evaluate("location.href==="+JSON.stringify(url)+"&&!!document.body"),name+" exact URL");
  return {name,targetId,windowId,sessionId,send,evaluate,click,key,body:()=>evaluate("document.body?.innerText??''")};
}
const button=label=>'[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==='+JSON.stringify(label)+')';
const byLabel=label=>'document.querySelector('+JSON.stringify('[aria-label="'+label+'"]')+')';
async function metrics(t){
  const {metrics}=await t.send("Performance.getMetrics",{}),v=Object.fromEntries(metrics.map(x=>[x.name,x.value]));
  const names=["TaskDuration","ScriptDuration","JSHeapUsedSize","Nodes","Documents"];
  for(const n of names)assert.ok(Number.isFinite(v[n])&&v[n]>=0,"missing CDP metric "+n);
  return Object.fromEntries(names.map(n=>[n,v[n]]));
}
async function shot(t,name){
  const {data}=await t.send("Page.captureScreenshot",{format:"png"});
  const b=Buffer.from(data,"base64"),file="perf002-"+name+".png";
  assert.ok(b.length>100);
  await writeFile(path.join(output,file),b,{flag:"wx"});
  return {file,sha256:sha(b),bytes:b.length};
}
try{
  const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".woff2":"font/woff2",".woff":"font/woff",".svg":"image/svg+xml"};
  server=createServer(async(req,res)=>{
    try{
      const url=new URL(req.url,"http://127.0.0.1"),p=path.resolve(dist,"."+decodeURIComponent(url.pathname));
      assert.ok(p.startsWith(dist+path.sep)&&await realpath(p)===p);
      const bytes=await readFile(p);
      res.writeHead(200,{"content-type":mime[path.extname(p)]??"application/octet-stream","content-security-policy":"connect-src 'self'"});
      res.end(bytes);
    }catch{res.writeHead(404).end();}
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const base="http://127.0.0.1:"+server.address().port;
  browser=spawn(process.env.CHROME_BIN||"google-chrome",["--headless","--no-sandbox","--no-zygote","--disable-gpu","--disable-dev-shm-usage","--no-proxy-server","--remote-debugging-port=0","--user-data-dir="+path.join(root,"profile"),"about:blank"],{stdio:["ignore","ignore","pipe"]});
  let stderr="",error=null;
  browser.on("error",e=>{error=e;});browser.stderr.on("data",b=>{stderr=(stderr+b).slice(-16384);});
  const debuggerUrl=await until(()=>{if(error)throw error;if(browser.exitCode!==null)throw Error("Chrome exited");return stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];},"owned Chrome debugger");
  assert.ok(new URL(debuggerUrl).hostname==="127.0.0.1");
  ws=new WebSocket(debuggerUrl);sockets.push(ws);
  await new Promise((resolve,reject)=>{ws.addEventListener("open",resolve,{once:true});ws.addEventListener("error",reject,{once:true});});
  ws.addEventListener("message",({data})=>{
    const msg=JSON.parse(data),p=pending.get(msg.id);if(!p)return;
    pending.delete(msg.id);clearTimeout(p.timer);
    if(msg.error)p.reject(Error("CDP response failed: "+JSON.stringify(msg.error)));else p.resolve(msg.result);
  });
  const existing=(await cdp("Target.getTargets",{})).targetInfos.filter(x=>x.type==="page").map(x=>x.targetId);
  const repo=await makeTarget("repo",base+"/"+needed[0]+"?docs=1&mode=changes");
  const mr=await makeTarget("mr",base+"/"+needed[1]+"?late=1");
  const agent=await makeTarget("agent",base+"/"+needed[0]+"?session=1");
  const diff=await makeTarget("diff",base+"/"+needed[2]+"?mode=design-diff&layout=horizontal&theme=light&docs=1&prefs-demo=1");
  const targets=[repo,mr,agent,diff];
  assert.equal(new Set(targets.map(t=>t.targetId)).size,4);
  assert.equal(new Set(targets.map(t=>t.windowId)).size,4,"not four actual separate Chromium window targets");
  const targetRoster=(await cdp("Target.getTargets",{})).targetInfos.filter(x=>x.type==="page");
  for(const t of targets)assert.ok(targetRoster.some(x=>x.targetId===t.targetId&&x.url.startsWith(base+"/")));
  note("four-owned-window-targets",{targets:targets.map(({name,targetId,windowId})=>({name,targetId,windowId}))});
  const repoInfo=()=>repo.evaluate("window.geRemainingAgent?.()");
  const strip=()=>repo.evaluate('(()=>{let d=document.querySelector(\'[aria-label="Exact production Changes panel"] details\');return d?{text:d.innerText,open:d.open,buttons:[...d.querySelectorAll("button")].filter(x=>x.textContent.includes("Open Codex session")).map(x=>x.textContent.trim()),pulse:!!d.querySelector("[data-agent-edit-pulse]")}:null})()');
  const summary=byLabel("Exact production Changes panel")+".querySelector('details summary')";
  const mrInfo=()=>mr.evaluate("window.geAiContext?.()");
  const context=()=>mr.evaluate(byLabel("Current verified file context")+"?.textContent");
  const agentInfo=()=>agent.evaluate("window.geRemainingAgent?.()");
  const state=async()=> (await agentInfo())?.sessions?.find(x=>x.id==="original-a");
  const sibling=async()=> (await agentInfo())?.sessions?.find(x=>x.id==="sibling-b");
  const input='document.querySelector(\'textarea[aria-label="Reply to the agent"]\')';
  const calls=async()=> (await agentInfo()).calls.filter(x=>x.command==="agent_session");
  async function prompt(text){
    await agent.click(input);
    assert.equal(await agent.evaluate("document.activeElement?.getAttribute('aria-label')"),"Reply to the agent");
    await agent.key("a",2);await agent.send("Input.insertText",{text});
    assert.equal(await agent.evaluate(input+".value"),text);
    await agent.key("Enter");
  }
  await Promise.all([
    until(async()=> (await strip())?.pulse,"repo exact A activity"),
    until(async()=> (await mrInfo())?.calls.some(x=>x.command==="git_pr_snapshot_comparison"&&x.path==="src/first-late.ts"),"MR old pending"),
    until(()=>agent.evaluate("!!"+input),"agent composer"),
    until(()=>diff.evaluate('!!document.querySelector(\'button[aria-label="Full file"]\')&&!!document.querySelector("tr[data-line]")'),"real Diff controls")
  ]);
  const siblingBefore=await sibling();
  await repo.click(summary);
  await until(async()=> (await strip())?.buttons.length===2,"repo two exact original A sessions");
  assert.deepEqual((await strip()).buttons.map(x=>x.slice(-8)),["22222222","11111111"]);
  assert.ok(!(await strip()).text.includes("source-map.ts"));
  await repo.evaluate('window.dispatchEvent(new CustomEvent("fixture-agent-phase",{detail:1}))');
  await prompt("Explain the original A review");
  await until(async()=> (await state())?.turns[1]?.status==="error"&&!(await state()).running,"original failed turn");
  assert.equal((await calls()).length,1);assert.deepEqual(await sibling(),siblingBefore);
  await prompt("Explicit retry of original A");
  await Promise.all([until(async()=> (await repoInfo())?.held,"repo old response held"),until(async()=> (await agentInfo())?.finish&&(await state()).running,"agent exact retry held")]);
  assert.ok((await context()).includes("loading"));
  note("three-pending-before-scroll",{repo:true,mr:true,agent:true});
  await Promise.all([repo.click(button("Fixture checkout B")),mr.click(button("Select next file"))]);
  await Promise.all([until(async()=> (await strip())?.pulse&&(await strip()).text.includes("Editing in this worktree")&&(await repoInfo()).calls.some(x=>x.command==="agent_progress_read"&&x.repoPath.endsWith("checkout-b")),"repo B response"),until(async()=> (await context())?.includes("NEXT_READY_ONLY_OLD"),"MR next verified context")]);
  if(!(await strip()).open)await repo.click(summary);
  await until(async()=> (await strip())?.buttons.length===1,"repo B exact session only");
  assert.ok((await strip()).text.includes("source-map.ts"));assert.ok(!(await strip()).text.includes("resolve.ts"));
  assert.ok((await context()).includes("NEXT_READY_ONLY_NEW"));assert.ok(!(await context()).includes("FIRST_LATE_ONLY"));
  await prompt("Duplicate while running");
  await delay(250);
  assert.equal((await calls()).length,2);assert.equal((await state()).turns.length,3);
  const continuous='document.querySelector(\'button[aria-label="Continuous files"]\')',full='document.querySelector(\'button[aria-label="Full file"]\')';
  if(!await diff.evaluate('!!document.querySelector(\'.review-continuous-flow[data-follow-content="true"]\')'))await diff.click(continuous);
  await until(()=>diff.evaluate('!!document.querySelector(\'.review-continuous-flow[data-follow-content="true"]\')'),"real Continuous diff");
  if(await diff.evaluate(full+".getAttribute('aria-pressed')")!=="true")await diff.click(full);
  await until(()=>diff.evaluate(full+".getAttribute('aria-pressed')==='true'&&!!document.querySelector('[data-review-full-file-slot] tr[data-line]')"),"real full comparison");
  const counts=()=>diff.evaluate('({reads:Number(document.documentElement.dataset.preferenceReads),mounted:document.querySelectorAll(\'[data-review-flow-body="true"]\').length,total:document.querySelectorAll("[data-review-flow-path]").length})');
  const beforeCounts=await counts();assert.ok(beforeCounts.total>=100&&beforeCounts.mounted<=10&&beforeCounts.reads<=10);
  const before=await Promise.all(targets.map(metrics));
  const wheel=await diff.evaluate('(()=>{const host=document.querySelector("[data-mr-review-flow]"),target=[...host.children].find(n=>n.dataset.reviewFlowPath==="src/large/example-080.ts"),rect=host.getBoundingClientRect();return {x:rect.left+rect.width/2,y:rect.top+rect.height/2,deltaX:0,deltaY:target.getBoundingClientRect().top-rect.top-4}})()');
  assert.ok(wheel.deltaY>0&&Number.isFinite(wheel.deltaY));
  assert.ok((await repoInfo()).held);assert.ok((await agentInfo()).finish&&(await state()).running);
  assert.equal((await mrInfo()).calls.some(x=>x.command==="old-comparison-delivered"),false);
  const scrollStart=timestamp();await diff.send("Input.dispatchMouseEvent",{type:"mouseWheel",...wheel});
  const landed=await until(()=>diff.evaluate('(()=>{const active=document.querySelector(\'[data-flow-current="true"]\'),number=Number(active?.dataset.reviewFlowPath?.split("example-")[1]?.split(".")[0]),host=document.querySelector("[data-mr-review-flow]"),viewport=host.getBoundingClientRect();return number>=30&&!!active&&!host.querySelector("[data-review-file-loading]")&&[...active.querySelectorAll("[data-review-full-file-slot] tr[data-line]")].some(row=>{const r=row.getBoundingClientRect();return r.top>=viewport.top&&r.bottom<=viewport.bottom;})?{path:active.dataset.reviewFlowPath,visible:true}:null})()'),"actual distant wheel visible loaded row",15000);
  note("wheel-landed-while-all-held",{path:landed.path,wheelReadyMs:timestamp()-scrollStart});
  const afterCounts=await counts();assert.ok(afterCounts.reads-beforeCounts.reads<=10&&afterCounts.mounted<=10);
  assert.ok((await repoInfo()).held);assert.ok((await agentInfo()).finish&&(await state()).running);
  assert.equal((await mrInfo()).calls.some(x=>x.command==="old-comparison-delivered"),false);
  await Promise.all([repo.evaluate('window.dispatchEvent(new Event("fixture-agent-release-read"))'),mr.click(button("Deliver old file")),agent.evaluate('window.dispatchEvent(new Event("fixture-agent-release-turn"))')]);
  await Promise.all([until(async()=> (await repoInfo()).calls.some(x=>x.command==="held-read-delivered"),"repo late old delivered"),until(async()=> (await mrInfo()).calls.some(x=>x.command==="old-comparison-delivered"),"MR late old delivered"),until(async()=> (await state())?.turns[2]?.status==="done"&&!(await state()).running,"agent exact terminal")]);
  await delay(250);
  assert.ok(!(await strip()).text.includes("stale.ts")&&!(await strip()).text.includes("resolve.ts"));assert.equal((await strip()).buttons.length,1);
  assert.ok((await context()).includes("src/next-ready.ts ready")&&(await context()).includes("NEXT_READY_ONLY_OLD")&&!(await context()).includes("FIRST_LATE_ONLY"));
  assert.deepEqual((await mrInfo()).calls.filter(x=>x.command==="git_pr_snapshot_comparison").map(x=>x.path),["src/first-late.ts","src/next-ready.ts"]);
  assert.equal((await calls()).length,2);assert.deepEqual(await sibling(),siblingBefore);
  assert.ok((await calls()).every(c=>c.worktreePath==="/fixture/agent-project/checkout-a"&&c.sessionId==="app-original-a"&&c.nativeSessionId==="11111111-1111-4111-8111-111111111111"&&c.resume===true&&c.fork===false));
  assert.deepEqual((await state()).turns.map(x=>[x.status,x.costUsd]),[["done",0.125],["error",null],["done",0.25]]);
  assert.deepEqual((await agentInfo()).calls.filter(x=>x.command==="transcript_append_turn").map(x=>x.seq),[1,2]);
  assert.deepEqual((await agentInfo()).calls.filter(x=>x.command==="transcript_append_result").map(x=>[x.seq,x.status]),[[1,"error"],[2,"done"]]);
  assert.equal((await repoInfo()).violation,"");assert.equal((await agentInfo()).violation,"");assert.deepEqual((await mrInfo()).errors,[]);
  const screenshots=await Promise.all(targets.map(t=>shot(t,t.name)));
  const after=await Promise.all(targets.map(metrics));
  await Promise.all(targets.map(t=>t.send("HeapProfiler.collectGarbage",{})));
  const retained=await Promise.all(targets.map(metrics));
  note("all-exact-terminal-no-stale-or-duplicate");
  for(const t of targets){const row=await cdp("Target.closeTarget",{targetId:t.targetId});assert.equal(row.success,true);}
  await until(async()=> (await cdp("Target.getTargets",{})).targetInfos.filter(x=>x.type==="page").every(x=>existing.includes(x.targetId)),"all four exact windows retired");
  assert.deepEqual((await cdp("Target.getTargets",{})).targetInfos.filter(x=>x.type==="page").map(x=>x.targetId).sort(),existing.sort());
  note("all-four-owned-window-targets-retired");
  const receipt={schemaVersion:1,functionalCase:"GE-PERF-002",scope:"four concurrent real Chromium window targets with distinct synthetic renderer transports; not native app concurrency, provider, OS memory leak or refactor pair",runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT,sourceSha:process.env.GITHUB_SHA,targets:targets.map(({name,targetId,windowId})=>({name,targetId,windowId})),timeline,beforeCounts,afterCounts,cdpMetrics:{before,after,retained},screenshots,repoLateDiscarded:true,mrLateDiscarded:true,agentDuplicateBlocked:true,exactOriginalAgentTerminal:true,allTargetsRetired:true,caseAdmitted:false,baselineAdmission:false};
  await writeFile(path.join(output,"perf002-concurrent-renderer.json"),JSON.stringify(receipt,null,2)+"\n",{flag:"wx"});
  console.log("GE_PERFORMANCE_CHECK "+JSON.stringify({id:"GE-PERF-002",check:"four-real-chromium-windows-overlapping-repo-mr-agent-pending-real-diff-scroll",variant:"synthetic-IPC-real-Chromium",caseAdmitted:false}));
}finally{
  if(ws?.readyState===WebSocket.OPEN){
    for(const id of opened){try{await cdp("Target.closeTarget",{targetId:id});}catch{}}
  }
  for(const s of sockets)s.close();
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error("browser closed"));}
  pending.clear();
  if(browser&&browser.exitCode===null){browser.kill();await Promise.race([new Promise(resolve=>browser.once("exit",resolve)),delay(1500)]);if(browser.exitCode===null)browser.kill("SIGKILL");}
  server?.closeAllConnections();await new Promise(resolve=>server?server.close(resolve):resolve());
  await rm(root,{recursive:true,force:true,maxRetries:3,retryDelay:150});
}
