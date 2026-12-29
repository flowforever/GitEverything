// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Partial evidence only, emitted after actual renderer assertions settle.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(
  path.join(os.tmpdir(), "gd-agent-hooks-tray-semantic-"),
);
const savedDist = process.env.APPLE_REPO_FIXTURE_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
const keepBuild = process.env.APPLE_REPO_KEEP_BUILD === "1";
let server;
let chrome;
let socket;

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
  if (process.env.APPLE_REPO_REUSE === "1") {
    assert.ok(savedDist, "APPLE_REPO_REUSE needs APPLE_REPO_FIXTURE_DIST");
    await readFile(
      path.join(dist, "test/apple-repo-browser/agent-hooks-tray-semantic.html"),
    );
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve(
            "test/apple-repo-browser/agent-hooks-tray-semantic.html",
          ),
        },
      },
    });
    if (savedDist) console.log("Saved repository fixture build: " + dist);
  }

  server = createServer(async (req, res) => {
    try {
      const requested = new URL(req.url, "http://127.0.0.1").pathname;
      const file = path.resolve(dist, "." + decodeURIComponent(requested));
      if (!file.startsWith(dist + path.sep)) throw new Error("outside build");
      const bytes = await readFile(file);
      res.writeHead(200, {
        "content-type": mime[path.extname(file)] ?? "application/octet-stream",
        "content-security-policy": "connect-src 'self'",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/agent-hooks-tray-semantic.html`;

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


  await send("Emulation.setDeviceMetricsOverride", {width: 1450,height: 1050,deviceScaleFactor:1,mobile:false});
  await send("Emulation.setTimezoneOverride",{timezoneId:"UTC"});
  const info = () => evaluate("window.geAgentHooksTray?.()");
  const text = selector => evaluate(`(${selector})?.innerText??''`);
  const route = (scope, name) => `[...(${scope}).querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(name)})`;
  const click = async (selector) => {
    const point = await until(() => evaluate(`(()=>{const e=${selector};if(!e||e.disabled)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&hit&&e.contains(hit)?{x,y}:null})()`), "actual visible agent/Tray control: "+selector);
    await send("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...point});
    await send("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...point});
  };
  const noViolation = async () => assert.equal((await info()).violation,"");
  await send("Page.navigate",{url:fixture+"?mode=hooks"});
  const provider = name => `[...document.querySelectorAll('button')].filter(b=>['Connect','Disconnect'].includes(b.textContent.trim())).find(b=>b.parentElement.parentElement.textContent.includes(${JSON.stringify(name)}))`;
  await until(async()=> (await text("document.body")).includes("/fixture/.codex/hooks.json") && (await text("document.body")).includes("/fixture/.claude/settings.json"),"actual two provider rows");
  await click(provider("Codex"));
  const dialog = "document.querySelector('[role=dialog]')";
  await until(async()=> (await text(dialog)).includes("/fixture/.codex/hooks.json"),"Codex preview");
  assert.match(await text(dialog),/Codex PostToolUse/);
  assert.deepEqual((await info()).writes,[]);
  await click(route(dialog,"Cancel"));
  await until(()=>evaluate("!document.querySelector('[role=dialog]')"),"Codex cancel");
  assert.deepEqual((await info()).writes,[]);
  assert.deepEqual((await info()).installed,{codex:false,claude:false});
  await click(provider("Claude Code"));
  await until(async()=> (await text(dialog)).includes("/fixture/.claude/settings.json"),"Claude preview");
  assert.match(await text(dialog),/Claude PostToolUse/);
  assert.deepEqual((await info()).writes,[]);
  await click(route(dialog,"Install hooks"));
  await until(async()=> (await text("document.body")).includes("Installed · waiting for an event"),"Claude install state");
  let observed=await info();
  assert.deepEqual(observed.writes,[{provider:"claude",action:"install"}]);
  assert.deepEqual(observed.installed,{codex:false,claude:true});
  assert.deepEqual(observed.calls.filter(x=>x.command==="agent_progress_configure").map(x=>[x.args.provider,x.args.action]),[["codex","preview"],["claude","preview"],["claude","install"]]);
  await noViolation();
  evidence("GE-AG-001","codex-preview-cancel-no-write-claude-confirm-only","synthetic-IPC-real-Chromium");
  const a = "document.querySelector('[aria-label=\"Activity /fixture/agents/alpha/linked/shared\"]')";
  const b = "document.querySelector('[aria-label=\"Activity /fixture/agents/beta/linked/shared\"]')";
  assert.equal(await evaluate(`!!(${a}).querySelector('[data-agent-edit-pulse]')`),false);
  assert.doesNotMatch(await text("document.body"),/Last event:/);
  await evaluate("window.geAgentSource('advance')");
  await until(async()=> (await text("document.body")).includes("Last event:") && (await text(a)).includes("Editing in this worktree"),"real activity distinct after installation");
  assert.equal(await evaluate(`!!(${a}).querySelector('[data-agent-edit-pulse]')`),true);
  assert.equal(await evaluate(`!!(${b}).querySelector('[data-agent-edit-pulse]')`),false);
  await click(`(${a}).querySelector('summary')`);
  await click(`(${b}).querySelector('summary')`);
  const opens = scope => `[...(${scope}).querySelectorAll('button')].filter(x=>x.textContent.includes('Open Codex session'))`;
  assert.equal(await evaluate(`${opens(a)}.length`),2);
  assert.equal(await evaluate(`${opens(b)}.length`),1);
  assert.deepEqual(await evaluate(`${opens(a)}.map(b=>b.textContent.match(/[0-9]{8}$/)?.[0]).sort()`),["11111111","33333333"]);
  await click(`${opens(a)}.find(b=>b.textContent.includes("11111111"))`);
  await until(async()=> (await info()).calls.some(c=>c.command==="agent_progress_open_codex_session"),"exact original session open");
  assert.deepEqual((await info()).calls.filter(c=>c.command==="agent_progress_open_codex_session").map(c=>c.args),[{repoPath:"/fixture/agents/alpha/linked/shared",sessionId:"11111111-1111-4111-8111-111111111111"}]);
  await noViolation();
  evidence("GE-AG-001","installed-vs-actual-edit-exact-original-session-checkout","synthetic-IPC-real-Chromium");
  await send("Page.navigate",{url:fixture+"?mode=tray"});
  const active="document.querySelector('[aria-label=\"Active Worktrees\"]')";
  const recent="document.querySelector('[aria-label=\"Recent Worktrees\"]')";
  await until(async()=> (await info())?.trayReads>=1,"initial tray request");
  await evaluate("window.dispatchEvent(new Event('focus'))");
  await until(async()=> (await text(active)).includes("shared · 2 editing files"),"newest active tray generation");
  await evaluate("window.geAgentSource('release-old')");
  await until(async()=> (await info()).oldReleased,"old request released");
  assert.doesNotMatch(await text("document.body"),/STALE ONLY/);
  await click(route(recent,"1h"));
  assert.match(await text(recent),/recent · 1 changed file/);
  assert.doesNotMatch(await text(recent),/shared · 3 changed files|history · 4 changed files/);
  assert.match(await text(active),/shared · 2 editing files/);
  await click(route(recent,"4h"));
  assert.match(await text(recent),/shared · 3 changed files/);
  assert.doesNotMatch(await text(recent),/history · 4 changed files/);
  await click(route(recent,"Today"));
  assert.match(await text(recent),/shared · 3 changed files/);
  assert.doesNotMatch(await text(recent),/history · 4 changed files/);
  await click(route(recent,"3 days"));
  assert.match(await text(recent),/history · 4 changed files/);
  const list="document.querySelector('[role=listbox][aria-label=\"All worktrees\"]')";
  await until(()=>evaluate(`!!(${list})?.querySelector('[title="/fixture/agents/alpha/linked/shared"]')&&!!(${list})?.querySelector('[title="/fixture/agents/beta/linked/shared"]')`),"same named Repositories checkout rows");
  const wa = "Array.from(document.querySelectorAll('.ge-worktree-row')).find(el=>el.textContent.includes('/fixture/agents/alpha/linked/shared'))";
  const wb = "Array.from(document.querySelectorAll('.ge-worktree-row')).find(el=>el.textContent.includes('/fixture/agents/beta/linked/shared'))";
  await until(()=>evaluate(`!!(${wa})?.querySelector('[data-agent-edit-pulse]')&&!(${wb})?.querySelector('[data-agent-edit-pulse]')`),"matching active worktree in actual Repositories manager");
  await evaluate("window.geAgentSource('advance')");
  await until(async()=> (await text(active)).includes("shared · 3 editing files") && await evaluate(`!!(${wb})?.querySelector('[data-agent-edit-pulse]')&&!(${wa})?.querySelector('[data-agent-edit-pulse]')`),"synchronized latest activity after update");
  assert.doesNotMatch(await text("document.body"),/STALE ONLY/);
  await noViolation();
  evidence("GE-AG-005","tray-repositories-latest-generation-time-range-same-named-worktrees","synthetic-IPC-real-Chromium");
  await until(async()=> (await info()).subscriptions.filter(x=>x==="tray-worktree-edit-started").length===2,"two actual mounted Tray edit listeners");
  await evaluate("window.geAgentSource('waves')");
  const inbox="document.querySelector('[aria-label=\"Actual notification store\"]')";
  await until(()=>evaluate(`(${inbox})?.querySelectorAll('p').length===2`),"deduplicated in-app notifications from two mounted consumers").catch(async error=>{console.error(JSON.stringify(await info()).slice(-12000));throw error;});
  assert.equal(await evaluate(`[...(${inbox}).querySelectorAll('p')].filter(x=>x.textContent.includes('/fixture/agents/alpha/linked/shared')).length`),1);
  assert.equal(await evaluate(`[...(${inbox}).querySelectorAll('p')].filter(x=>x.textContent.includes('/fixture/agents/beta/linked/shared')).length`),1);
  await click(`[...(${active}).querySelectorAll('button')].find(b=>b.textContent.includes('shared · 3 editing files'))`);
  await until(async()=> {const o=await info();return o.repoPath==="/fixture/agents/beta/linked/shared"&&o.repoTab==="changes";},"exact Tray row generation and checkout navigation").catch(async error=>{console.error(JSON.stringify(await info()).slice(-12000));throw error;});
  assert.deepEqual((await info()).calls.filter(c=>c.command==="tray_popover_action"&&c.args?.action==="worktree").map(c=>[c.args.generation,c.args.index]),[[3,0]]);
  assert.deepEqual((await info()).writes,[]);
  assert.equal((await info()).calls.some(c=>c.command.startsWith("plugin:notification|")),false);
  await noViolation();
  evidence("GE-AG-005","two-consumers-single-edit-wave-notification-exact-tray-route","synthetic-IPC-real-Chromium");
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) {
    chrome.kill();
    await Promise.race([
      new Promise((resolve) => chrome.once("exit", resolve)),
      delay(1500),
    ]);
  }
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  if (!keepBuild)
    await rm(scratch, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 150,
    });
}
