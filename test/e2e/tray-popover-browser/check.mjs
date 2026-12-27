// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "vite";

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-tray-popover-"));
let server;
let chrome;
let socket;
let debugSend;
let debugEvaluate;

async function until(fn, what, timeout = 20000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await delay(50);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

// Serve actual Settings, WorkDocumentBar and updater components with Vite's real
// React compiler and styles on demand, to bound memory during parallel tests.
try {
  server = await createServer({
    cacheDir: path.join(scratch, "node_modules", ".vite"),
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
      hmr: false,
      fs: { allow: [process.cwd(), await realpath("node_modules"), scratch] },
    },
    optimizeDeps: {
      entries: ["test/e2e/tray-popover-browser/fixture.html"],
    },
  });
  await server.listen();
  const fixture = `http://127.0.0.1:${server.httpServer.address().port}/test/e2e/tray-popover-browser/fixture.html`;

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
      "--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1",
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
  const network = [];
  const blocked = [];
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
    if (reply.method === "Runtime.exceptionThrown")
      console.error(
        "Chromium exception",
        JSON.stringify(reply.params.exceptionDetails).slice(0, 4000),
      );
    if (reply.method === "Network.requestWillBeSent")
      network.push(reply.params.request.url);
    if (reply.method === "Fetch.requestPaused") {
      const { requestId, request } = reply.params;
      if (request.url.startsWith(new URL(fixture).origin + "/"))
        void send("Fetch.continueRequest", { requestId }).catch(() => {});
      else {
        blocked.push(request.url);
        void send("Fetch.failRequest", {
          requestId,
          errorReason: "BlockedByClient",
        }).catch(() => {});
      }
    }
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
      }, 120000);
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

  debugSend = send;
  debugEvaluate = evaluate;
  await send("Runtime.enable");
  await send("Page.enable");
  // Simulate Tauri native bootstrap, before the real main entry evaluates.
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source:
      "Object.defineProperty(globalThis, 'isTauri', {value:true, configurable:true});",
  });
  await send("Network.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const origin = new URL(fixture).origin;

  // Use actual pointer events, not directly invoking app callbacks.
  async function target(kind, name) {
    return until(
      () =>
        evaluate(`(() => {
      const elements = [...document.querySelectorAll(${JSON.stringify(kind)})].filter(el => {
        const labels=[el.getAttribute("aria-label"),el.textContent.trim(),el.getAttribute("aria-labelledby")?.split(" ").map(id=>document.getElementById(id)?.innerText.trim()).join(" ")];
        return labels.includes(${JSON.stringify(name)}) && el.getClientRects().length && !el.disabled;
      });
      if (elements.length !== 1) return null;
      elements[0].scrollIntoView({block:"center"});
      const r = elements[0].getBoundingClientRect();
      const x=r.x+r.width/2,y=r.y+r.height/2; const hit=document.elementFromPoint(x,y); return hit&&(hit===elements[0]||elements[0].contains(hit))?{x,y}:null;
    })()`),
      kind + " " + name,
    );
  }
  async function click(kind, name) {
    const { x, y } = await target(kind, name);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  }

  const calls = () =>
    evaluate("JSON.parse(document.documentElement.dataset.fixtureCalls||'[]')");
  const actions = async () =>
    (await calls()).filter(
      (c) => c.command === "tray_popover_action" && !c.note,
    );
  const selected = (key) =>
    evaluate(`sessionStorage.getItem(${JSON.stringify(key)})`);
  const rows = (section) =>
    evaluate(
      `[...document.querySelectorAll(${JSON.stringify('section[aria-label="' + section + '"] .tray-row')})].map(el=>el.title)`,
    );
  const pressed = (section, label) =>
    evaluate(
      `[...document.querySelectorAll(${JSON.stringify('[aria-label="' + section + '"] button')})].find(el=>el.textContent.trim()===${JSON.stringify(label)})?.getAttribute("aria-pressed")`,
    );
  async function clickScoped(selector, label) {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.title===${JSON.stringify(label)}||e.getAttribute("aria-label")===${JSON.stringify(label)}||e.textContent.trim()===${JSON.stringify(label)});if(!el)return null;el.scrollIntoView({block:"nearest"});const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return hit&&(hit===el||el.contains(hit))?{x,y}:null})()`,
        ),
      "actual tray " + label,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...point,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...point,
      button: "left",
      clickCount: 1,
    });
  }
  const workRange = (label) =>
    clickScoped('[aria-label="Worktree activity range"] button', label);
  const mrRange = (label) =>
    clickScoped('[aria-label="Merge Request range"] button', label);
  const nav = "workspace-tools · feat/nav";
  const active = ["workspace-tools · feat/search", nav];
  const recent4 = ["toolbox · feat/new", "workspace-tools · feat/older"];
  const recentToday = [...recent4, "today · feat/morning"];
  const recent3 = [...recentToday, "archive · feat/yesterday"];
  const waitRows = (section, expected) =>
    until(
      async () =>
        JSON.stringify(await rows(section)) === JSON.stringify(expected),
      "actual " + section + " rows " + expected.join(", "),
    );
  const body = () => evaluate("document.body.innerText");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 455,
    height: 730,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: fixture });
  await waitRows("Active Worktrees", active);
  await waitRows("Recent Worktrees", recent4);
  const top = await evaluate(
    '[...document.querySelectorAll(".tray-scroll > section")].map(el=>el.getAttribute("aria-label"))',
  );
  assert.deepEqual(top, [
    "Active Worktrees",
    "Recent Worktrees",
    "Merge Requests",
  ]);
  assert.equal(await pressed("Worktree activity range", "4h"), "true");
  assert.equal(await pressed("Merge Request range", "3 days"), "true");
  assert.ok((await body()).includes("Editing now"));
  await workRange("1h");
  await waitRows("Recent Worktrees", ["toolbox · feat/new"]);
  await waitRows("Active Worktrees", active);
  assert.equal(await pressed("Merge Request range", "3 days"), "true");
  assert.ok((await body()).includes("Improve tracing"));
  assert.deepEqual(await actions(), []);
  await mrRange("24h");
  await until(
    async () => (await pressed("Merge Request range", "24h")) === "true",
    "independent MR range applied",
  );
  assert.equal(await pressed("Worktree activity range", "1h"), "true");
  await waitRows("Recent Worktrees", ["toolbox · feat/new"]);
  assert.ok(!(await body()).includes("Improve tracing"));
  assert.deepEqual((await actions())[0].args, {
    action: "range",
    days: 1,
    generation: 41,
  });
  await workRange("Today");
  await waitRows("Recent Worktrees", recentToday);
  await workRange("3 days");
  await waitRows("Recent Worktrees", recent3);
  await waitRows("Active Worktrees", active);
  assert.ok(!(await body()).includes("feat/future"));
  await send("Page.reload");
  await until(
    async () =>
      (await pressed("Worktree activity range", "3 days")) === "true" &&
      (await pressed("Merge Request range", "24h")) === "true",
    "independent ranges restored after actual remount",
  );
  await waitRows("Recent Worktrees", recent3);
  await waitRows("Active Worktrees", active);
  evidence(
    "GE-NAT-002",
    "real-tray-active-first-independent-worktree-mr-ranges-persist",
    "light/455x730",
  );

  await clickScoped(".tray-mine-row", "Improve navigation");
  await until(
    async () =>
      (await selected("fixture-tray-open-mr")) ===
      "https://git.example.test/demo/ui/-/merge_requests/142",
    "synthetic mine destination",
  );
  assert.deepEqual(
    (await actions()).find((c) => c.args.action === "mine").args,
    { action: "mine", index: 0, generation: 42 },
  );
  await evaluate(
    'window.dispatchEvent(new Event("fixture-native-stale-next"))',
  );
  await clickScoped('section[aria-label="Active Worktrees"] .tray-row', nav);
  await until(
    async () =>
      (await calls()).some((c) => c.note === "stale-native-refused") &&
      (await body()).includes("Activity changed. Please try again."),
    "actual stale snapshot error",
  );
  assert.equal(await selected("fixture-tray-open-worktree"), null);
  assert.deepEqual(
    (await actions()).find((c) => c.args.action === "worktree").args,
    { action: "worktree", index: 1, generation: 42 },
  );
  await waitRows("Active Worktrees", active);
  await clickScoped('section[aria-label="Active Worktrees"] .tray-row', nav);
  await until(
    async () =>
      (await selected("fixture-tray-open-worktree")) ===
      "/synthetic/orbit-ui/.worktrees/nav",
    "fresh reordered native destination",
  );
  const wtActions = (await actions()).filter(
    (c) => c.args.action === "worktree",
  );
  assert.deepEqual(
    wtActions.map((c) => c.args),
    [
      { action: "worktree", index: 1, generation: 42 },
      { action: "worktree", index: 6, generation: 43 },
    ],
  );
  assert.ok(!(await body()).includes("Activity changed. Please try again."));
  evidence(
    "GE-NAT-002",
    "real-tray-stale-generation-refusal-reordered-original-index-mr-action",
    "light/455x730",
  );

  // Separate renderer entry, keeping only the selected native payload. The
  // production main-side hook receives the emitted event and opens actual
  // RepositoryView. This is synthetic IPC/event transport, not OS integration.
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", {
    url: fixture + "?receiver=1&mode=changes&docs=1&compare-e2e=1",
  });
  await until(
    () => evaluate("!!document.querySelector('[data-window-listener-ready]')"),
    "actual main receiver ready",
    120000,
  );
  await delay(200);
  await evaluate(
    'window.dispatchEvent(new Event("fixture-deliver-invalid-tray-event"))',
  );
  await delay(150);
  assert.equal(
    (await calls()).filter((c) => c.command === "validate_repo").length,
    0,
  );
  await evaluate(
    'window.dispatchEvent(new Event("fixture-deliver-tray-event"))',
  );
  await until(
    () =>
      evaluate(
        'document.querySelector("[data-main-path]")?.dataset.mainPath==="/synthetic/orbit-ui/.worktrees/nav" && document.querySelector("[data-main-tab]")?.dataset.mainTab==="changes"',
      ),
    "actual main worktree Changes navigation",
  );
  await until(
    async () =>
      (await body()).includes("feat/nav") &&
      (await evaluate(
        `!!document.querySelector('[data-row="unstaged:src/navigation/source-map.ts"]')`,
      )),
    "actual worktree changes view",
  );
  const validated = (await calls()).filter(
    (c) => c.command === "validate_repo",
  );
  assert.deepEqual(
    validated.map((c) => c.args.path),
    ["/synthetic/orbit-ui/.worktrees/nav"],
  );
  assert.ok(
    (await calls()).some(
      (c) =>
        c.command === "git_status" &&
        c.args.repoPath === "/synthetic/orbit-ui/.worktrees/nav",
    ),
  );
  assert.deepEqual(
    await evaluate(
      "JSON.parse(document.documentElement.dataset.fixtureRejected||'[]')",
    ),
    [],
  );
  assert.deepEqual(blocked, []);
  assert.ok(
    network.every((u) => u.startsWith(origin + "/") || u.startsWith("data:")),
  );
  evidence(
    "GE-NAT-002",
    "real-tray-worktree-payload-main-listener-opens-exact-changes",
    "light/1440",
  );
  console.log("Actual tray popover and main receiver Chromium journeys passed");
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_TRAY_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_TRAY_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    console.error(
      await debugEvaluate(
        "JSON.stringify({body:document.body?.innerText.slice(0,5000),triggers:[...document.querySelectorAll('[data-slot=select-trigger]')].map(el=>el.outerHTML.slice(0,500)),rejected:document.documentElement.dataset.fixtureRejected,unsupported:document.documentElement.dataset.fixtureUnsupported,calls:document.documentElement.dataset.fixtureCalls?.slice(-10000),rejected:document.documentElement.dataset.fixtureRejected})",
      ),
    );
  } catch {}
  throw error;
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = once(chrome, "exit", { signal: AbortSignal.timeout(5000) });
    chrome.kill();
    await exited;
  }
  if (server) await server.close();
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
