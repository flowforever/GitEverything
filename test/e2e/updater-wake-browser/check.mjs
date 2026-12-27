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

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-updater-wake-"));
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
      entries: ["test/e2e/updater-wake-browser/fixture.html"],
    },
  });
  await server.listen();
  const fixture = `http://127.0.0.1:${server.httpServer.address().port}/test/e2e/updater-wake-browser/fixture.html`;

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

  async function calls() {
    return evaluate(
      "JSON.parse(document.documentElement?.dataset.fixtureCalls || '[]')",
    );
  }
  const byCommand = async (name) =>
    (await calls()).filter((c) => c.command === name);
  const checks = () => byCommand("plugin:updater|check");
  const installs = () => byCommand("plugin:updater|download_and_install");
  const closes = async () =>
    (await byCommand("plugin:resources|close")).map((c) => c.args.rid);
  const dialog = '[role="dialog"][aria-label="GitEverything update"]';
  const reminder = 'button[aria-label="Update available: 0.15.113"]';
  const has = (selector) =>
    evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const content = (text) =>
    evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`);
  const gate = async (name) => {
    await until(
      () =>
        evaluate(
          `document.documentElement.dataset.fixtureGate === ${JSON.stringify(name)}`,
        ),
      "synthetic native gate " + name,
    );
  };
  const releaseGate = (name) =>
    evaluate(
      `window.dispatchEvent(new Event(${JSON.stringify("fixture-native-" + name)}))`,
    );
  const noInstall = async () => {
    assert.equal((await installs()).length, 0);
    assert.equal((await byCommand("preview_open_signed_dmg")).length, 0);
    assert.equal((await byCommand("plugin:updater|download")).length, 0);
    assert.equal((await byCommand("plugin:updater|install")).length, 0);
  };
  const start = Date.UTC(2026, 11, 5, 8);
  const interval = 8 * 60 * 60 * 1000,
    retry = 5 * 60 * 1000;
  const savedKey = "giteverything.updater.stable.lastSuccessAt";
  const preference = "giteverything.updater.stable.checkIntervalHours";
  const saved = () =>
    evaluate(`localStorage.getItem(${JSON.stringify(savedKey)})`);
  const setClock = (time) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-clock",{detail:${time}}))`,
    );
  const nativeFocus = async (focused) => {
    const n = (await byCommand("fixture-native-focus-delivered")).length;
    await evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-native-focus",{detail:${focused}}))`,
    );
    await until(
      async () =>
        (await byCommand("fixture-native-focus-delivered")).length === n + 1,
      "native focus delivered",
    );
  };
  const burst = () =>
    evaluate(
      `(()=>{for(let i=0;i<12;i++){window.dispatchEvent(new Event("focus"));window.dispatchEvent(new Event("online"));document.dispatchEvent(new Event("visibilitychange"));}})()`,
    );
  const nChecks = async (n) => {
    await delay(200);
    assert.equal((await checks()).length, n);
  };
  await send("Page.navigate", { url: fixture + "?theme=light" });
  await until(
    async () =>
      (await checks()).length === 1 && (await saved()) === String(start),
    "actual startup check",
    120000,
  );
  await click("button", "About");
  await until(() => content("No update is available."), "actual About check");
  await nChecks(2);
  await click(
    '[data-slot="select-trigger"]',
    "Automatic update check frequency",
  );
  await delay(200);
  await click('[data-slot="select-item"]', "Every 8 hours");
  await until(
    () => evaluate(`localStorage.getItem(${JSON.stringify(preference)})==="8"`),
    "real saved frequency",
  );
  await click("button", "General");
  assert.equal((await byCommand("fixture-clock-poll-scheduled")).length, 1);
  assert.equal(
    (await byCommand("fixture-clock-poll-scheduled"))[0].args.timeout,
    60_000,
  );

  // No timer advancement: only wall time jumps, like a suspended browser process.
  await setClock(start + interval - 1);
  await nativeFocus(false);
  await burst();
  await nChecks(2);
  const wake = start + interval + 60_000;
  await setClock(wake);
  await nativeFocus(false);
  await nChecks(2);
  await nativeFocus(true);
  await gate("wake-check");
  await burst();
  await nChecks(3);
  assert.equal(await saved(), String(start));
  assert.equal(await has(reminder), false);
  await releaseGate("wake-check");
  await until(
    async () => (await has(reminder)) && (await saved()) === String(wake),
    "passive wake candidate",
  );
  assert.equal(await has(dialog), false);
  await burst();
  await nChecks(3);
  await noInstall();
  evidence(
    "GE-NAT-003",
    "real-updater-wake-native-focus-dedup-saved-frequency",
    "light/1440",
  );

  const failedAt = wake + interval;
  await setClock(failedAt);
  await nativeFocus(true);
  await until(
    async () =>
      (await byCommand("record_diagnostic_event")).some(
        (c) => c.args.event === "update_check_failed",
      ),
    "synthetic offline check rejected",
  );
  await nChecks(4);
  assert.equal(await saved(), String(wake));
  assert.equal(await has(reminder), true);
  assert.equal(await content("Synthetic offline update feed"), false);
  await setClock(failedAt + retry - 1);
  await burst();
  await nChecks(4);
  const recoveredAt = failedAt + retry;
  await setClock(recoveredAt);
  await evaluate('window.dispatchEvent(new Event("online"))');
  await gate("reconnect-check");
  await burst();
  await nChecks(5);
  assert.equal(await saved(), String(wake));
  await releaseGate("reconnect-check");
  const next = 'button[aria-label="Update available: 0.15.114"]';
  await until(
    async () => (await has(next)) && (await saved()) === String(recoveredAt),
    "passive reconnect candidate",
  );
  assert.equal(await has(reminder), false);
  assert.equal(await has(dialog), false);
  assert.deepEqual(await closes(), [101]);
  await burst();
  await nChecks(5);
  await noInstall();
  evidence(
    "GE-NAT-003",
    "real-updater-offline-backoff-reconnect-replaces-passive-candidate",
    "light/1440",
  );

  // An actual renderer root unmount retires the real provider's timer, native
  // and DOM listeners and updater resource; later synthetic wake signals do
  // not create another fetch. Does not claim OS process sleep or shutdown.
  await evaluate('window.dispatchEvent(new Event("fixture-dispose"))');
  await until(
    async () =>
      (await byCommand("fixture-clock-poll-cleared")).length === 1 &&
      JSON.stringify(await closes()) === "[101,102]",
    "actual provider cleanup",
  );
  assert.equal(
    (await byCommand("fixture-clock-poll-cleared"))[0].args.id,
    (await byCommand("fixture-clock-poll-scheduled"))[0].args.id,
  );
  await setClock(recoveredAt + interval + 1);
  await nativeFocus(true);
  await burst();
  await nChecks(5);
  await noInstall();
  assert.deepEqual(blocked, []);
  assert.ok(
    network.every((u) => u.startsWith(origin + "/") || u.startsWith("data:")),
  );
  evidence(
    "GE-NAT-003",
    "real-updater-unmount-retires-wake-timer-listeners-resource",
    "light/1440",
  );
  console.log("Actual updater wake and reconnect Chromium journeys passed");
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_WAKE_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_WAKE_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    console.error(
      await debugEvaluate(
        "JSON.stringify({body:document.body?.innerText.slice(0,5000),triggers:[...document.querySelectorAll('[data-slot=select-trigger]')].map(el=>el.outerHTML.slice(0,500)),rejected:document.documentElement.dataset.fixtureRejected,unsupported:document.documentElement.dataset.fixtureUnsupported,calls:document.documentElement.dataset.fixtureCalls?.slice(-10000)})",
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
