// Candidate only: exact current APP008 native session adapter. Must be
// installed in separately pinned reviewed test checkout with private launch
// wrapper, source/artifact guards and actual namespace proof. No local run.
import assert from "node:assert/strict";
import path from "node:path";
import {readFileSync,writeFileSync,realpathSync,lstatSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {setTimeout as delay} from "node:timers/promises";
import {fixtureProcesses} from "./e2e-native-profile-restart.mjs";
import {runNativeAppGlobal} from "./e2e-native-app-global.mjs";
const e=process.env,branch="refs/heads/test/e2e-current-linux-fresh-host-app006-app008-47b85579-lean-v3";
const ELEMENT="element-6066-11e4-a52e-4f735466cecf";
const must=(v)=>assert.equal(v,true);
async function main(){
 assert.equal(e.GITHUB_ACTIONS,"true");assert.equal(e.RUNNER_ENVIRONMENT,"github-hosted");assert.equal(e.GITHUB_REPOSITORY_ID,"1460836179");assert.equal(e.GITHUB_REPOSITORY_OWNER_ID,"1191872");
 assert.equal(e.GITHUB_REF,branch);assert.equal(e.GITHUB_EVENT_NAME,"workflow_dispatch");assert.equal(e.GITHUB_RUN_ATTEMPT,"1");assert.equal(e.GE_NATIVE_SCENARIO,"app-window-handoff");assert.equal(e.GE_CURRENT_NATIVE_RETURN_MODE,"dock");assert.equal(e.GE_NATIVE_NETWORK_ISOLATED,"1");
 assert.equal(e.GH_TOKEN,undefined);assert.equal(e.GITHUB_TOKEN,undefined);
 const root=realpathSync(e.GE_NATIVE_DIR),repo=realpathSync(e.GE_NATIVE_REPO),out=realpathSync(e.GE_E2E_OUTPUT_DIR),bin=realpathSync(e.GE_NATIVE_BIN);
 assert.equal(bin,path.join(root,"gitdesktop"));assert.equal(repo,path.join(root,"home","FixtureCheckout"));assert.equal(path.dirname(root),realpathSync(e.RUNNER_TEMP));assert.equal(path.dirname(out),path.dirname(root));assert.match(path.basename(root),/^ge-native-e2e\.[A-Za-z0-9]+$/);
 for(const x of [root,repo,out]){const s=lstatSync(x);assert.ok(s.isDirectory()&&!s.isSymbolicLink()&&s.uid===process.getuid()&&!(s.mode&0o022));}
 // Mandatory outer proof: not a replacement for actual process checks in
 // runCurrentApp008. New route may not use frozen baseline booleans.
 const source=JSON.parse(readFileSync(path.join(out,"current-forward-source-identity.json"),"utf8"));
 assert.equal(source.sourceSha,e.GITHUB_SHA);assert.equal(source.row,"repo-dock");assert.equal(e.GE_CURRENT_FORWARD_ROW,"repo-dock");assert.equal(source.producerSourceSha,"70072f20e7290b45b2196c8e273547212b9d658d");assert.equal(source.producerSourceTree,"21eaf800770ddc2695283ce17c9cd9e896dc22cf");assert.equal(source.producerArtifactId,18204081796);assert.equal(source.historicalAdmission,false);assert.equal(source.productionPackage,false);
 const call=async(method,endpoint,body)=>{assert.ok(endpoint.startsWith("/status")||endpoint.startsWith("/session"));const r=await fetch("http://127.0.0.1:4444"+endpoint,{method,headers:{"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(35000)});if(r.status===204)return null;const j=await r.json();assert.ok(r.ok&&!j.value?.error,"native WebDriver request rejected");return j.value;};
 const until=async(fn,label,timeout=35000)=>{const deadline=Date.now()+timeout;while(Date.now()<deadline){const v=await fn();if(v)return v;await delay(150);}throw Error("Exact native condition unavailable: "+label);};
 let session;
 try{
  await until(async()=>(await call("GET","/status"))?.ready,"owned retained tauri-driver ready");
  const init=await call("POST","/session",{capabilities:{alwaysMatch:{"tauri:options":{application:path.join(root,"launch")}}}});assert.ok(typeof init.sessionId==="string"&&init.sessionId.length>0);session=init.sessionId;
  const api=(m,p,b)=>call(m,"/session/"+session+p,b),dom=(script,args=[])=>api("POST","/execute/sync",{script,args});
  await until(()=>dom("return Boolean(window.__TAURI_INTERNALS__)&&document.readyState==='complete'"),"actual native WebView ready",120000);
  const processes=fixtureProcesses({root,bin});assert.equal(processes.length,1);const appPid=processes[0].pid,start=processes[0].start;
  const xd=(...args)=>{const r=spawnSync("/usr/bin/xdotool",args,{encoding:"utf8",timeout:10000});assert.equal(r.status,0);return r.stdout.trim();};
  const hwnd=await until(async()=>{const w=xd("getactivewindow");return xd("getwindowpid",w)===String(appPid)&&await dom("return document.hasFocus()")&&w;},"exact app-owned foreground");const handle=await api("GET","/window");
  const guard=async()=>{const p=fixtureProcesses({root,bin});assert.equal(p.length,1);assert.deepEqual([p[0].pid,p[0].start],[appPid,start]);assert.equal(xd("getactivewindow"),hwnd);assert.equal(xd("getwindowpid",hwnd),String(appPid));assert.equal(await api("GET","/window"),handle);assert.deepEqual(await api("GET","/window/handles"),[handle]);must(await dom("return document.hasFocus()"));};
  const observed=(phase)=>{
   const driverPid=e.GE_NATIVE_DRIVER_PID;assert.match(driverPid,/^[1-9][0-9]{0,9}$/);assert.match(String(appPid),/^[1-9][0-9]{0,9}$/);assert.match(String(start),/^[0-9]+$/);
   const r=spawnSync("/usr/bin/python3",["-I",path.join(e.GITHUB_WORKSPACE,"scripts/e2e-current-native-fresh-host-observe.py"),"snapshot",phase,String(appPid),String(start),driverPid],{encoding:"utf8",timeout:180000,maxBuffer:65536});
   assert.equal(r.status,0,"Observed current-host runtime snapshot blocked: "+String(r.stderr||"").slice(-512));
  };
  observed("start");
  // Unique visible exact native element; no generic retry/interception fallback.
  // Passive held node recheck prevents selector remount between inspection/click.
  const clickExact=async(using,selector)=>{
   assert.ok(using==="css selector"||using==="xpath");
   await guard();
   const armed=await dom(String.raw`const using=arguments[0],s=arguments[1];if(window.__geCurrentExactClick)return false;let raw;if(using==="css selector")raw=[...document.querySelectorAll(s)];else{const x=document.evaluate(s,document,null,XPathResult.ORDERED_NODE_SNAPSHOT_TYPE,null);raw=Array.from({length:x.snapshotLength},(_,i)=>x.snapshotItem(i));}const nodes=raw.filter(n=>n?.getClientRects().length>0&&!n.closest("[hidden],[inert],[aria-hidden=true]")&&getComputedStyle(n).visibility==="visible"&&!n.disabled&&n.getAttribute("aria-disabled")!=="true");if(nodes.length!==1)return false;const n=nodes[0],r=n.getBoundingClientRect(),x=Math.floor((Math.max(0,r.left)+Math.min(innerWidth,r.right))/2),y=Math.floor((Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2);if(!n.isConnected||!n.contains(document.elementFromPoint(x,y)))return false;const events=[],listener=e=>events.push({trusted:e.isTrusted,same:e.composedPath().includes(n)});document.addEventListener("click",listener,{capture:true,passive:true});window.__geCurrentExactClick={n,x,y,events,listener};return true;`,[using,selector]);must(armed);
   try{const row=await api("POST","/element",{using,value:selector});const id=row?.[ELEMENT];assert.ok(typeof id==="string"&&id.length>0);
    await guard();must(await dom("const p=window.__geCurrentExactClick;return !!p?.n?.isConnected&&p.events.length===0&&p.n.contains(document.elementFromPoint(p.x,p.y))&&p.n===arguments[0]",[row]));
    await api("POST","/element/"+id+"/click",{});
    // A click that retires the native document is not expected in APP008.
    const ev=await dom("return window.__geCurrentExactClick?.events??[]");assert.deepEqual(ev,[{trusted:true,same:true}]);
   }finally{await dom("const p=window.__geCurrentExactClick;if(p){document.removeEventListener('click',p.listener,true);delete window.__geCurrentExactClick;}return true");}
  };
  await clickExact("css selector",'[data-work-tab="repositories"]');
  const card='[data-repo-path='+JSON.stringify(repo)+']';
  await until(()=>dom("return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest('[hidden]')).length===1",[card]),"one exact private registered checkout");
  await clickExact("css selector",card);
  await until(()=>dom("return [...document.querySelectorAll(arguments[0])].filter(n=>n.getClientRects().length>0&&!n.closest('[hidden]')).length===1",['[data-row="unstaged:e2e-file.txt"]']),"actual current Repo changes");
  const screenshot=async(name)=>{assert.match(name,/^current-app008-[a-z0-9-]+$/);const raw=await api("GET","/screenshot");assert.ok(typeof raw==="string");const png=Buffer.from(raw,"base64");assert.equal(png.subarray(0,8).toString("hex"),"89504e470d0a1a0a");writeFileSync(path.join(out,name+".png"),png,{flag:"wx"});};
  const git=(...args)=>{const allowed=new Set(["rev-parse","diff","status","branch"]);const cmd=args[0]==="--no-optional-locks"?args[1]:args[0];assert.ok(allowed.has(cmd),"unexpected native Repo helper Git call");const r=spawnSync("/usr/bin/git",["-C",repo,...args],{encoding:"utf8",timeout:10000,env:{PATH:"/usr/bin:/bin",HOME:path.join(root,"home"),GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:"/dev/null",GIT_ALLOW_PROTOCOL:"file"}});assert.equal(r.status,0,"private Git observation failed");return r.stdout.trimEnd();};
  const checks=[];const record=(id,name,details)=>{assert.equal(id,"GE-APP-006");checks.push({id,name,details,result:"passed"});};
  await runNativeAppGlobal("app-window-handoff",{api,dom,until,git,repo,out,record});
  assert.equal(checks.length,1);
  observed("end");
  writeFileSync(path.join(out,"current-app006-repo.json"),JSON.stringify({scope:"current native Repo handoff only",returnMode:e.GE_CURRENT_NATIVE_RETURN_MODE,checks,source,currentOnly:true,caseAdmission:false},null,2),{flag:"wx"});
 }finally{if(session)await call("DELETE","/session/"+session);}
}
main().catch(e=>{console.error("Current APP008 native adapter failed:",String(e.message));process.exitCode=1;});
