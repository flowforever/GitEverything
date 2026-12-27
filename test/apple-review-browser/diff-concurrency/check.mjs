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

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-diff-concurrency-"));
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
      entries: ["test/apple-review-browser/diff-concurrency/fixture.html"],
    },
  });
  await server.listen();
  const fixture = `http://127.0.0.1:${server.httpServer.address().port}/test/apple-review-browser/diff-concurrency/fixture.html`;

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

  const trace = () =>
    evaluate("JSON.parse(document.documentElement.dataset.refreshTrace||'[]')");
  const snapshots = async () =>
    (await trace()).filter((c) => c.command === "git_pr_snapshot_comparison");
  const settled = async () =>
    (await trace()).filter((c) => c.command === "fixture-snapshot-settled");
  const alpha = "src/alpha.txt",
    beta = "src/beta.txt",
    head = "a".repeat(40);
  const content = (path) =>
    evaluate(
      `document.querySelector(${JSON.stringify('[role="group"][aria-label="Diff of ' + path + '"]')})?.innerText||""`,
    );
  const has = (selector) =>
    evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const release = (path) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-release-snapshot",{detail:${JSON.stringify(path)}}))`,
    );
  const assertExact = async (paths) => {
    assert.deepEqual(
      (await snapshots()).map((c) => [
        c.args.repoPath,
        c.args.number,
        c.args.headSha,
        c.args.filePath,
        c.args.lens,
      ]),
      paths.map((path) => ["/fixture/concurrent", 7, head, path, "origin"]),
    );
    assert.equal(
      await evaluate("document.documentElement.dataset.refreshViolation"),
      "",
    );
  };
  async function clickElement(expr, desc) {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const el=${expr};if(!el)return null;el.scrollIntoView({block:"nearest",inline:"nearest"});const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);return hit&&(hit===el||el.contains(hit))?{x,y}:null})()`,
        ),
      desc,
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
  const section = (name) =>
    clickElement(
      `document.querySelector('[data-review-section="${name}"]')`,
      "actual MR " + name + " tab",
    );
  const fileRow = (name) =>
    clickElement(
      `[...document.querySelectorAll('[role="treeitem"]')].find(el=>el.textContent.includes(${JSON.stringify(name)}))`,
      "actual file " + name,
    );
  const expand = (path) =>
    clickElement(
      `[...document.querySelectorAll(${JSON.stringify('[role="group"][aria-label="Diff of ' + path + '"] button[title="Expand Up"]')})].find(el=>el.getClientRects().length&&!el.disabled)`,
      "visible expand context " + path,
    );
  await send("Page.navigate", { url: fixture });
  await until(
    () =>
      evaluate(
        "document.querySelector('.review-conversation-content')?.innerText.includes('Synthetic concurrent context overview')",
      ),
    "actual MR conversation",
    120000,
  );
  await until(
    async () => (await snapshots()).length === 1,
    "warmup starts while conversation visible",
  );
  await assertExact([alpha]);
  assert.deepEqual(await settled(), []);
  await section("files");
  await until(
    async () => (await content(alpha)).includes("ALPHA new first"),
    "actual alpha partial diff",
  );
  await until(
    () => has('[role="status"][aria-label="Nearby code"]'),
    "nearby code pending",
  );
  await assertExact([alpha]);
  assert.deepEqual(await settled(), []);
  evidence(
    "GE-PERF-002",
    "real-mr-selected-file-warmup-and-diff-share-one-pending-snapshot",
    "light/1440",
  );

  await fileRow("beta.txt");
  await until(
    async () =>
      (await snapshots()).length === 2 &&
      (await content(beta)).includes("BETA new first"),
    "second selected file pending concurrently",
  );
  await assertExact([alpha, beta]);
  await release(alpha);
  await until(
    async () => (await settled()).some((c) => c.args.filePath === alpha),
    "late alpha snapshot settled",
  );
  assert.equal((await content(beta)).includes("ALPHA"), false);
  assert.equal((await content(beta)).includes("BETA new first"), true);
  // The late result must not steal active tree focus/selection or paint an
  // unrelated file in the selected Single File review area.
  assert.equal(
    await evaluate(
      `document.querySelector('[role="treeitem"][aria-selected="true"]')?.getAttribute("data-path")`,
    ),
    beta,
  );
  assert.equal(await content(alpha), "");
  assert.deepEqual(
    (await settled()).map((c) => c.args.filePath),
    [alpha],
  );
  await release(beta);
  await until(
    async () => (await settled()).some((c) => c.args.filePath === beta),
    "correct beta snapshot ready",
  );
  await expand(beta);
  await until(
    async () => (await content(beta)).includes("BETA context 18"),
    "actual beta expanded context",
  );
  assert.equal((await content(beta)).includes("ALPHA"), false);
  assert.ok(
    await has(
      '[data-diff-file-path="src/beta.txt"][data-diff-head-sha="' + head + '"]',
    ),
  );
  await assertExact([alpha, beta]);
  evidence(
    "GE-PERF-002",
    "real-mr-late-old-file-snapshot-never-paints-current-file",
    "light/1440",
  );

  await fileRow("alpha.txt");
  await until(
    async () => (await content(alpha)).includes("ALPHA new first"),
    "return exact old file",
  );
  await expand(alpha);
  await until(
    async () => (await content(alpha)).includes("ALPHA context 18"),
    "actual cached alpha expanded context",
  );
  assert.equal((await content(alpha)).includes("BETA"), false);
  await assertExact([alpha, beta]);
  await section("conversation");
  await section("files");
  await until(
    async () => (await content(alpha)).includes("ALPHA new first"),
    "actual selected file restored",
  );
  await assertExact([alpha, beta]);
  assert.deepEqual(blocked, []);
  assert.ok(
    network.every((u) => u.startsWith(origin + "/") || u.startsWith("data:")),
  );
  assert.deepEqual(
    (await trace()).filter((r) =>
      /^(?:forge_pr_(?:comment|approve|unapprove|thread_create|thread_reply|thread_resolve|edit_review_comment|review_submit|merge|close|request_changes)|git_(?:checkout|switch|reset|commit|push|pull|fetch)|plugin:store\|(?:set|save|delete))$/.test(
        r.command,
      ),
    ),
    [],
  );
  evidence(
    "GE-PERF-002",
    "real-mr-return-file-and-tab-reuses-isolated-snapshot-cache",
    "light/1440",
  );
  evidence(
    "GE-DIF-006",
    "single-file-late-immutable-snapshot-cannot-replace-selected-file-and-cache-isolated",
    "light/1440",
  );
  console.log("Actual MR concurrent snapshot Chromium journeys passed");
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_DIFF_CONCURRENCY_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_DIFF_CONCURRENCY_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    console.error(
      await debugEvaluate(
        "JSON.stringify({body:document.body?.innerText.slice(0,5000),triggers:[...document.querySelectorAll('[data-slot=select-trigger]')].map(el=>el.outerHTML.slice(0,500)),rejected:document.documentElement.dataset.fixtureRejected,unsupported:document.documentElement.dataset.fixtureUnsupported,calls:document.documentElement.dataset.refreshTrace?.slice(-10000),violation:document.documentElement.dataset.refreshViolation})",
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
