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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-ax-zoom-"));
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
        input: path.resolve("test/accessibility-zoom-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/accessibility-zoom-browser/fixture.html`;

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

  await send("Emulation.setDeviceMetricsOverride", {width:960,height:720,deviceScaleFactor:1,mobile:false});
  await send("Page.navigate", {url:fixture});
  await until(()=>evaluate('!!document.querySelector("[data-testid=body]")'),"fixture mounts");
  const find = label => `[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
  const key = async (key,code,vk,modifiers=0) => {
    await send("Input.dispatchKeyEvent",{type:"rawKeyDown",key,code,windowsVirtualKeyCode:vk,modifiers});
    await send("Input.dispatchKeyEvent",{type:"keyUp",key,code,windowsVirtualKeyCode:vk,modifiers});
  };
  const button = async(label) => {
    const pos=await until(()=>evaluate(`(()=>{const b=${find(label)};if(!b)return null; const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2; return b.contains(document.elementFromPoint(x,y))?{x,y}:null})()`),"visible "+label);
    assert.ok(pos,label);
    await send("Input.dispatchMouseEvent",{type:"mousePressed",...pos,button:"left",clickCount:1});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",...pos,button:"left",clickCount:1});
  };
  const dims=()=>evaluate(`(()=>{const rect=t=>document.querySelector('[data-testid="'+t+'"]').getBoundingClientRect().width;return [rect('chrome'),rect('body')]})()`);
  const initial=await dims();
  assert.equal(initial[0],100);assert.equal(initial[1],100);
  await button("Zoom 150 percent");
  await until(()=>evaluate('document.documentElement.dataset.zoomCalls=== "[1.5]" && document.documentElement.style.getPropertyValue("--gd-chrome-zoom")!==""'),"actual native command seam and renderer counterzoom").catch(async e=>{throw Error(e.message+" "+await evaluate("JSON.stringify(document.documentElement.dataset)"));});
  let sizes=await dims();
  assert.ok(Math.abs(sizes[0]-100)<2 && Math.abs(sizes[1]-150)<2,JSON.stringify(sizes));
  await button("Open confirmation");
  const slot='[data-slot="dialog-content"][data-open]';
  await until(()=>evaluate(`!!document.querySelector(${JSON.stringify(slot)})?.contains(document.activeElement)`),"zoomed dialog initial focus");
  const {nodes}=await send("Accessibility.getFullAXTree");
  const dialog=nodes.find(n=>!n.ignored&&n.role?.value==="dialog"&&n.name?.value==="Remove repository?");
  assert.equal(dialog?.description?.value,"This only removes the registration.");
  const visibleLabels=nodes.filter(n=>!n.ignored&&n.role?.value==="button").map(n=>n.name?.value);
  assert.ok(visibleLabels.includes("Cancel")&&visibleLabels.includes("Remove"));
  assert.ok(!visibleLabels.includes("Open confirmation"));
  for(const modifiers of [0,8])for(let i=0;i<3;i++){
    await key("Tab","Tab",9,modifiers);
    await until(()=>evaluate(`!!document.querySelector(${JSON.stringify(slot)})?.contains(document.activeElement)`),"zoomed keyboard containment");
  }
  await key("Escape","Escape",27);
  await until(()=>evaluate(`!document.querySelector(${JSON.stringify(slot)}) && document.documentElement.dataset.decision==="cancel"`),"zoomed Escape cancellation");
  const {nodes:after}=await send("Accessibility.getFullAXTree");
  assert.ok(after.some(n=>!n.ignored&&n.role?.value==="button"&&n.name?.value==="Open confirmation"));
  await button("Reset zoom");
  await until(()=>evaluate('document.documentElement.dataset.zoomCalls==="[1.5,1]" && document.documentElement.style.getPropertyValue("--gd-chrome-zoom")==="1"'),"reset exact command seam").catch(async e=>{throw Error(e.message+" "+await evaluate("JSON.stringify(document.documentElement.dataset)"));});
  sizes=await dims();assert.equal(sizes[0],100);assert.equal(sizes[1],100);
  console.log("GE_RENDERER_CHECK "+JSON.stringify({id:"GE-NAT-008",check:"production-zoom-controller-command-seam-chrome-counterzoom-ax-modal-keyboard-reset",variant:"real-Chromium-synthetic-webview-zoom",nativeCredit:false,physicalCredit:false}));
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
