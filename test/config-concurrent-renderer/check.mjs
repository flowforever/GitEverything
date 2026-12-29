// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-config-concurrent-"));
const dist = process.env.APPLE_REPO_FIXTURE_DIST ? path.resolve(process.env.APPLE_REPO_FIXTURE_DIST) : path.join(scratch,"dist");
let server;
let chrome;
let socket;
let primaryError;

async function until(fn, what, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

// Only localhost test fixtures are served; refuse any path outside the build.
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".svg": "image/svg+xml",
};
try {
  if(process.env.APPLE_REPO_REUSE!=="1") await build({
    base: "./",
    build: {
      outDir: dist,
      emptyOutDir: true,
      copyPublicDir: false,
      rolldownOptions: {
        input: path.resolve("test/config-concurrent-renderer/fixture.html"),
      },
    },
  });

  server = createServer(async (req, res) => {
    try {
      const requested = new URL(req.url, "http://127.0.0.1").pathname;
      const file = path.resolve(dist, "." + decodeURIComponent(requested));
      if (!file.startsWith(dist + path.sep)) throw new Error("outside build");
      const bytes = await readFile(file);
      res.writeHead(200, {
        "content-type": mime[path.extname(file)] ?? "application/octet-stream",
      });
      res.end(bytes);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const fixture = `http://127.0.0.1:${server.address().port}/test/config-concurrent-renderer/fixture.html`;

  // The Ubuntu frontend runner has Google Chrome; CHROME_BIN also supports a
  // locally installed Chromium/headless-shell binary.
  chrome = spawn(
    process.env.CHROME_BIN || "google-chrome",
    [
      "--headless",
      "--no-sandbox",
      "--no-zygote",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-proxy-server",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-sync",
      "--remote-debugging-port=0",
      `--user-data-dir=${path.join(scratch, "profile")}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let browserError;
  let stderr = "";
  chrome.on("error", (error) => {
    browserError = error;
  });
  chrome.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-16384);
  });
  const debuggerUrl = await until(() => {
    if (browserError) throw browserError;
    if (chrome.exitCode !== null) throw new Error(`Chrome exited: ${stderr}`);
    return stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
  }, "Chrome DevTools");
  const targets = await (
    await fetch(`http://${new URL(debuggerUrl).host}/json/list`)
  ).json();
  const page = targets.find((target) => target.type === "page");
  assert.ok(page, "Chrome did not start a test page");
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const requests = new Map();
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
    const request = requests.get(reply.id);
    if (!request) return;
    requests.delete(reply.id);
    if (reply.error) request.reject(new Error(JSON.stringify(reply.error)));
    else request.resolve(reply.result);
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const next = ++id;
      const timeout = setTimeout(() => {
        requests.delete(next);
        reject(new Error(`CDP timed out: ${method}`));
      }, 15000);
      requests.set(next, {
        resolve: (value) => {
          clearTimeout(timeout);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timeout);
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id: next, method, params }));
    });
  }
  async function evaluate(expression) {
    const { result, exceptionDetails } = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (exceptionDetails) throw new Error(JSON.stringify(exceptionDetails));
    return result.value;
  }


  const aUrl=fixture+"?window=a",bUrl=fixture+"?window=b";
  await send("Page.navigate",{url:aUrl});
  const {targetId}=await send("Target.createTarget",{url:bUrl,newWindow:true});
  const btarget=await until(async()=> (await(await fetch(`http://${new URL(debuggerUrl).host}/json/list`)).json()).find(t=>t.id===targetId),"second exact window target");
  const bsocket=new WebSocket(btarget.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{bsocket.addEventListener("open",resolve,{once:true});bsocket.addEventListener("error",reject,{once:true});});
  let seq=0;const bRequests=new Map();
  bsocket.addEventListener("message",({data})=>{const x=JSON.parse(data),p=bRequests.get(x.id);if(!p)return;bRequests.delete(x.id);clearTimeout(p.timer);x.error?p.reject(Error(JSON.stringify(x.error))):p.resolve(x.result);});
  const bsend=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq,timer=setTimeout(()=>{bRequests.delete(id);reject(Error("B CDP timeout "+method))},10000);bRequests.set(id,{resolve,reject,timer});bsocket.send(JSON.stringify({id,method,params}));});
  const beval=async expression=>{const r=await bsend("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});assert.ok(!r.exceptionDetails,JSON.stringify(r.exceptionDetails));return r.result.value;};
  const make=(evalFn,sendFn)=>({
   eval:evalFn,send:sendFn,
   async click(id){const pt=await until(()=>evalFn(`(()=>{const e=document.querySelector("#${id}");if(!e)return null;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`),"button "+id);for(const type of ["mousePressed","mouseReleased"])await sendFn("Input.dispatchMouseEvent",{type,...pt,button:"left",clickCount:1});},
   async proof(predicate){return until(async()=>{const e=await evalFn('document.querySelector("#error")?.textContent');if(e)throw Error(e);const t=await evalFn('document.querySelector("#proof")?.textContent');if(!t)return null;const p=JSON.parse(t);return p&&predicate(p)?p:null;},"exact window proof");}
  });
  const a=make(evaluate,send),b=make(beval,bsend);
  try {
   assert.notEqual(page.id,targetId);
   const first=await Promise.all([send("Browser.getWindowForTarget",{targetId:page.id}),bsend("Browser.getWindowForTarget",{targetId})]);assert.notEqual(first[0].windowId,first[1].windowId);
   await Promise.all([until(()=>a.eval('document.querySelector("h1")?.textContent==="Concurrent renderer a"'),"A ready"),until(()=>b.eval('document.querySelector("h1")?.textContent==="Concurrent renderer b"'),"B ready")]);
   await a.click("seed");await a.proof(x=>x.seed);
   await Promise.all([a.click("prepare"),b.click("prepare")]);await Promise.all([a.proof(x=>x.prepared),b.proof(x=>x.prepared)]);
   await Promise.all([a.send("Page.reload"),b.send("Page.reload")]);await Promise.all([until(()=>a.eval('document.querySelector("#proof")?.textContent==="null"'),"A reload"),until(()=>b.eval('document.querySelector("#proof")?.textContent==="null"'),"B reload")]);
   await Promise.all([a.click("restore"),b.click("restore")]);const restored=await Promise.all([a.proof(x=>x.path),b.proof(x=>x.path)]);
   for(let i=0;i<2;i++){const id=["a","b"][i],x=restored[i];assert.equal(x.path,"/fixture/profile-"+id);assert.notEqual(x.active,restored[1-i].active);assert.equal(x.tab,"history");assert.equal(x.commit,id.repeat(40));assert.deepEqual(Object.keys(x.drafts),["/fixture/profile-"+id+":main"]);assert.equal(x.drafts["/fixture/profile-"+id+":main"].title,"fixture profile "+id);assert.equal(x.otherLabel,null);assert.equal(x.otherDoc,null);}
   await Promise.all([a.click("save"),b.click("save")]);const saved=await Promise.all([a.proof(x=>x.saves===1),b.proof(x=>x.saves===1)]);assert.equal(saved[0].locks,1);assert.equal(saved[1].locks,1);
   // Production rollback path on exact B while A persists another independent read.
   await b.click("fail");const rejected=await b.proof(x=>x.failed===true);assert.equal(rejected.theme,"dark");assert.equal(rejected.locks,2);
   // Reload both contexts to force actual store read, not a stale renderer cache.
   await Promise.all([a.send("Page.reload"),b.send("Page.reload")]);await Promise.all([until(()=>a.eval('document.querySelector("#proof")?.textContent==="null"'),"A second reload"),until(()=>b.eval('document.querySelector("#proof")?.textContent==="null"'),"B second reload")]);
   await Promise.all([a.click("read"),b.click("read")]);const final=await Promise.all([a.proof(x=>x.watch),b.proof(x=>x.watch)]);
   for(const x of final)assert.deepEqual(x,{watch:["https://gitlab.e2e.test/team/project/-/merge_requests/4"],team:["fixture-team"],theme:"dark",branch:"fixture-main",sidebar:false,composer:false,saves:0,locks:0});
   console.log("GE_RENDERER_CHECK "+JSON.stringify({id:"GE-NAT-006",check:"two-real-chromium-window-scoped-store-lock-rollback-exact-repo-history-drafts-watch-prefs",variant:"synthetic-native-store-sessionStorage-real-Chromium",nativeCredit:false,caseAdmitted:false,protectedReviewSessionNotProven:true}));
  } finally {bsocket.close();await send("Target.closeTarget",{targetId});}
} catch(error) { primaryError=error;throw error; }
finally {
  socket?.close();
  const exited=()=>!chrome||chrome.exitCode!==null||chrome.signalCode!==null;
  if(!exited()){chrome.kill();await Promise.race([new Promise(r=>chrome.once("exit",r)),delay(1500)]);}
  server?.closeAllConnections();await new Promise(r=>server?server.close(r):r());
  // The enclosing owned-process-group receipt is the final cleanup gate.
  // Retain the private profile when this child has not actually exited.
  if(!exited()){console.error("OWNED_CHROME_EXIT_UNCONFIRMED");if(!primaryError)throw Error("owned Chrome exit not confirmed");}
  // The outer exact owned process-group wrapper alone may delete the private
  // profile, after proving all descendants retired (not merely Chrome leader).
}
