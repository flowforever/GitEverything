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
import { reloadSameFrame } from "./reload-same-frame.mjs";

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-profile-relocate-"));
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

// The full production App graph is served with Vite's real React compiler
// and styles, on-demand to bound memory under parallel E2E suites. The browser
// still exercises the actual src/main.tsx entry and App, not a copied shell.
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
      entries: ["test/e2e/profile-relocate-browser/fixture.html"],
    },
  });
  await server.listen();
  const fixture = `http://127.0.0.1:${server.httpServer.address().port}/test/e2e/profile-relocate-browser/fixture.html`;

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
  const observers = new Set();
  const subscribe = (observer) => {
    observers.add(observer);
    return () => observers.delete(observer);
  };
  const network = [];
  const blocked = [];
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
    for (const observer of observers) observer(reply);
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
    if (reply.error)
      request.reject(
        new Error(`CDP ${request.method}: ${JSON.stringify(reply.error)}`),
      );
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
        method,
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
        const label = el.getAttribute("aria-label") || el.textContent.trim();
        return label === ${JSON.stringify(name)} && el.getClientRects().length && !el.disabled;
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

  const body = () => evaluate("document.body.innerText");
  const has = (selector) =>
    evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const disk = () =>
    evaluate(
      "JSON.parse(sessionStorage.getItem('fixture-profile-migration')||'null')",
    );
  const calls = () =>
    evaluate("JSON.parse(document.documentElement.dataset.fixtureCalls||'[]')");
  const main = "/synthetic/orbit-ui";
  const old = "/synthetic/old/orbit-ui";
  const identity = main + "/.git";
  const oldIdentity = old + "/.git";
  const foreign = "/synthetic/other/.git";
  const row = `[data-repo-path="${old}"] [role="option"]`;
  const layout = () =>
    evaluate(
      "JSON.parse(localStorage.getItem('giteverything.work-tab-layout'))",
    );
  async function repos() {
    if (!(await has("#work-repositories-panel")))
      await click("button", "Repositories");
    await until(() => has("#work-repositories-panel"), "actual repositories");
  }
  async function openOld() {
    const start = (await calls()).length;
    const point = await until(
      () =>
        evaluate(
          `(()=>{const el=document.querySelector(${JSON.stringify(row)}); if(!el)return null; const r=el.getBoundingClientRect();const x=r.x+r.width/3,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return hit&&(hit===el||el.contains(hit))?{x,y}:null})()`,
        ),
      "legacy repo row",
    );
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
    await until(
      async () =>
        (await calls())
          .slice(start)
          .some((c) => c.command === "validate_repo" && c.args?.path === old) &&
        (await body()).includes("no longer a git repository"),
      "actual stale repository notification",
    );
    await delay(300);
    await click("button", "Locate…");
    await until(
      async () =>
        (await calls())
          .slice(start)
          .some((c) => c.command === "plugin:dialog|open"),
      "native picker command",
    );
    await until(
      async () => (await body()).includes('Relocate "Legacy orbit"?'),
      "actual destructive relocation confirmation",
    );
  }
  const safe = async () =>
    assert.equal(
      (await calls()).filter((c) => c.note === "forbidden-mutation").length,
      0,
    );
  await send("Page.navigate", { url: fixture + "?mode=changes" });
  await until(() => has("#work-tab-repositories"), "real App startup", 120000);
  await repos();
  await until(() => has(row), "restored old row");
  const before = await disk(),
    beforeLayout = await layout();
  assert.equal(
    before["settings.json"].settings.recentRepos[0].alias,
    "Legacy orbit",
  );
  assert.equal(before["settings.json"].settings.recentRepos[0].pinned, true);
  assert.equal(
    await evaluate("document.documentElement.classList.contains('dark')"),
    true,
  );
  await openOld();
  await click("button", "Cancel");
  await until(
    async () =>
      (await has(row)) && !(await body()).includes('Relocate "Legacy orbit"?'),
    "cancel restored the old row",
  );
  await delay(300);
  assert.deepEqual(await disk(), before);
  assert.deepEqual(await layout(), beforeLayout);
  await safe();
  evidence(
    "GE-NAT-006",
    "real-profile-relocation-cancel-keeps-all-legacy-records",
    "dark/1440",
  );

  await openOld();
  await click("button", "Relocate");
  await until(
    async () =>
      (await has("#work-repository-panel")) &&
      (await body()).includes("master"),
    "actual relocated repository",
    40000,
  );
  const migrated = await disk();
  assert.equal(migrated["settings.json"].settings.recentRepos.length, 1);
  assert.equal(migrated["settings.json"].settings.recentRepos[0].path, main);
  assert.equal(
    migrated["settings.json"].settings.recentRepos[0].alias,
    "Legacy orbit",
  );
  assert.equal(migrated["settings.json"].settings.recentRepos[0].pinned, true);
  assert.deepEqual(
    migrated["settings.json"].settings.myWorkWatchedMergeRequests,
    before["settings.json"].settings.myWorkWatchedMergeRequests,
  );
  assert.deepEqual(await layout(), beforeLayout);
  assert.deepEqual(migrated["local-prs.json"][identity], [
    ...before["local-prs.json"][identity],
    before["local-prs.json"][oldIdentity][1],
    before["local-prs.json"][old][0],
  ]);
  assert.equal(migrated["local-prs.json"][oldIdentity], undefined);
  assert.equal(migrated["local-prs.json"][old], undefined);
  assert.deepEqual(
    migrated["local-prs.json"][foreign],
    before["local-prs.json"][foreign],
  );
  assert.deepEqual(migrated["pr-review-drafts.json"][identity], {
    ...before["pr-review-drafts.json"][old],
    ...before["pr-review-drafts.json"][oldIdentity],
    ...before["pr-review-drafts.json"][identity],
  });
  assert.equal(migrated["pr-review-drafts.json"][oldIdentity], undefined);
  assert.equal(migrated["pr-review-drafts.json"][old], undefined);
  assert.deepEqual(
    migrated["pr-review-drafts.json"][foreign],
    before["pr-review-drafts.json"][foreign],
  );
  assert.ok(
    (await calls()).some(
      (c) => c.command === "git_status" && c.args?.repoPath === main,
    ),
  );
  await safe();
  evidence(
    "GE-NAT-006",
    "real-profile-relocation-merges-pr-draft-identities-watch-pref",
    "dark/1440",
  );

  assert.deepEqual(migrated["review-notes.json"], before["review-notes.json"]);
  assert.deepEqual(migrated["jira-links.json"], before["jira-links.json"]);
  assert.ok(
    (await calls()).some((c) => c.note === "corrupt-review-notes-refusal"),
  );
  assert.equal(
    (await calls()).filter((c) => c.note === "simulated-jira-save-failure")
      .length,
    1,
  );
  assert.deepEqual(
    migrated["last-checkout.json"].malformed,
    before["last-checkout.json"].malformed,
  );
  // Native Rust-owned Session files are not exercised in this renderer suite.
  await reloadSameFrame({
    send,
    subscribe,
    until,
    expectedUrl: fixture + "?mode=changes",
  });
  await until(() => has("#work-tab-repositories"), "app restart", 40000);
  await repos();
  await until(() => has(`[data-repo-path="${main}"]`), "new row after restart");
  assert.equal(await has(row), false);
  assert.deepEqual(
    (await disk())["local-prs.json"],
    migrated["local-prs.json"],
  );
  assert.deepEqual(
    (await disk())["pr-review-drafts.json"],
    migrated["pr-review-drafts.json"],
  );
  assert.deepEqual(
    (await disk())["review-notes.json"],
    before["review-notes.json"],
  );
  assert.deepEqual(
    (await disk())["jira-links.json"],
    before["jira-links.json"],
  );
  assert.deepEqual(await layout(), beforeLayout);
  await safe();
  evidence(
    "GE-NAT-006",
    "real-profile-relocation-corrupt-store-skip-save-rollback-retained-after-reload",
    "dark/1440",
  );
  assert.deepEqual(blocked, []);
  assert.ok(
    network.every((u) => u.startsWith(origin + "/") || u.startsWith("data:")),
  );
  console.log("Actual app profile relocation Chromium journeys passed");
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_RELOCATE_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_RELOCATE_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    console.error(
      await debugEvaluate(
        "JSON.stringify({body:document.body?.innerText.slice(0,5000),rejected:document.documentElement.dataset.fixtureRejected,unsupported:document.documentElement.dataset.fixtureUnsupported,calls:document.documentElement.dataset.fixtureCalls?.slice(-10000)})",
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
