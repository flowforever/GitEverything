import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const mime={".html":"text/html",".js":"text/javascript",".css":"text/css",".svg":"image/svg+xml",".woff2":"font/woff2",".woff":"font/woff"};
export async function until(fn,label,ms=20000){
 const deadline=Date.now()+ms;
 while(Date.now()<deadline){const value=await fn();if(value)return value;await delay(50);}
 throw Error("Timed out actual Chromium "+label);
}
export async function withFixture(relative,run){
 assert.equal(process.env.APPLE_REPO_REUSE,"1");
 const dist=path.resolve(process.env.APPLE_REPO_FIXTURE_DIST??"");
 assert.ok(path.isAbsolute(dist));assert.ok(relative.startsWith("test/"));
 await readFile(path.join(dist,relative));
 const scratch=await mkdtemp(path.join(os.tmpdir(),"ge-focused-cdp-"));
 let server,chrome,socket;
 const pending=new Map();let seq=0;
 try{
  server=createServer(async(req,res)=>{
   try{
    const url=new URL(req.url,"http://127.0.0.1");
    const p=path.resolve(dist,"."+decodeURIComponent(url.pathname));
    if(!p.startsWith(dist+path.sep))throw Error("foreign");
    res.writeHead(200,{"content-type":mime[path.extname(p)]??"application/octet-stream"});
    res.end(await readFile(p));
   }catch{if(!res.headersSent)res.writeHead(404);res.end();}
  });
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(0,"127.0.0.1",resolve);});
  const url="http://127.0.0.1:"+server.address().port+"/"+relative;
  chrome=spawn(process.env.CHROME_BIN??"google-chrome",["--headless","--no-sandbox","--no-zygote","--disable-gpu","--disable-dev-shm-usage","--no-proxy-server","--disable-background-networking","--disable-component-update","--disable-sync","--remote-debugging-port=0",`--user-data-dir=${path.join(scratch,"profile")}`,"about:blank"],{stdio:["ignore","ignore","pipe"]});
  let err="",spawnError;
  chrome.on("error",e=>{spawnError=e;});
  chrome.stderr.on("data",x=>{err=(err+x).slice(-16384)});
  const debug=await until(()=>{if(spawnError)throw spawnError;if(chrome.exitCode!==null)throw Error("Chrome exited");return err.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];},"debugger");
  const targets=await(await fetch("http://"+new URL(debug).host+"/json/list")).json();
  const page=targets.find(x=>x.type==="page");
  assert.ok(page?.webSocketDebuggerUrl);socket=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{socket.addEventListener("open",resolve,{once:true});socket.addEventListener("error",reject,{once:true});});
  socket.addEventListener("message",e=>{
   const r=JSON.parse(e.data);
   if(r.method==="Fetch.requestPaused"){
    const request=r.params.request.url;
    const allowed=request.startsWith(new URL(url).origin+"/")||request==="about:blank"||request.startsWith("data:")||request.startsWith("blob:"+new URL(url).origin+"/");
    void send(allowed?"Fetch.continueRequest":"Fetch.failRequest",allowed?{requestId:r.params.requestId}:{requestId:r.params.requestId,errorReason:"BlockedByClient"}).catch(()=>{});
    return;
   }
   const p=pending.get(r.id);if(!p)return;
   pending.delete(r.id);clearTimeout(p.timer);r.error?p.reject(Error(JSON.stringify(r.error))):p.resolve(r.result);
  });
  const send=(method,params={})=>new Promise((resolve,reject)=>{
   const id=++seq;const timer=setTimeout(()=>{pending.delete(id);reject(Error("CDP timed out "+method));},15000);
   pending.set(id,{resolve,reject,timer});socket.send(JSON.stringify({id,method,params}));
  });
  const evaluate=async expression=>{
   const r=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
   if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;
  };
  const click=async selector=>{
   const pt=await evaluate(`(()=>{const xs=[...document.querySelectorAll(${JSON.stringify(selector)})].filter(x=>x.getClientRects().length);if(xs.length!==1)throw Error("not unique button");const el=xs[0];el.scrollIntoView({block:"center",inline:"nearest"});const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
   await send("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...pt});
   await send("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...pt});
  };
  // Restrict all page content to localhost; the fixtures must never initiate real external provider calls.
  await send("Network.enable");
  await send("Fetch.enable",{patterns:[{urlPattern:"*",requestStage:"Request"}]});
  await run({url,send,evaluate,click,chromePid:chrome.pid,delay});
 }finally{
  for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error("CDP closed"));}
  socket?.close();
  if(chrome&&chrome.exitCode===null){chrome.kill();await Promise.race([new Promise(resolve=>chrome.once("exit",resolve)),delay(1200)]);}
  server?.closeAllConnections();await new Promise(resolve=>server?server.close(resolve):resolve());
  await rm(scratch,{recursive:true,force:true,maxRetries:3,retryDelay:150});
 }
}
