// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-a11y-"));
const savedDist = process.env.GE_A11Y_MR_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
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
  if (process.env.GE_A11Y_MR_REUSE !== "1")
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: true,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve(
            "test/apple-review-browser/mr-sections/fixture.html",
          ),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/mr-sections/fixture.html`;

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

  debugSend = send;
  debugEvaluate = evaluate;
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const origin = new URL(fixture).origin;

  const keys = {
    Tab: 9,
    Enter: 13,
    Escape: 27,
    " ": 32,
    "=": 187,
    "-": 189,
    0: 48,
    k: 75,
  };
  async function key(key, code = key, modifiers = 0) {
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        modifiers,
        windowsVirtualKeyCode: keys[key] ?? 0,
        ...(type === "keyDown" && modifiers === 0 && key === " "
          ? { text: " ", unmodifiedText: " " }
          : {}),
      });
  }
  const active = () =>
    evaluate(
      `(()=>{const e=document.activeElement;return {label:e?.getAttribute("aria-label"),role:e?.getAttribute("role"),text:e?.textContent?.trim().slice(0,100),visible:e?.matches(":focus-visible"),rect:e?.getBoundingClientRect().toJSON(),inDialog:!!e?.closest('[role="dialog"]')}})()`,
    );
  const ax = async () =>
    (await send("Accessibility.getFullAXTree")).nodes.filter((n) => !n.ignored);
  const prop = (node, key) =>
    node.properties?.find((p) => p.name === key)?.value?.value;
  const axHas = (nodes, role, name) =>
    nodes.some((n) => n.role?.value === role && n.name?.value === name);
  const axFocused = async (role, name) =>
    until(
      async () =>
        (await ax()).some(
          (n) =>
            n.role?.value === role &&
            n.name?.value === name &&
            prop(n, "focused") === true,
        ),
      "AX focused " + name,
    );
  // Locate real visible controls and send actual mouse and keyboard events.
  async function click(selector) {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      selector,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...point,
    });
  }
  await send("Accessibility.enable");
  await send("Page.navigate", { url: fixture });
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("Independent MR section fixture overview")',
      ),
    "actual MR detail",
  );
  await click('[data-review-section="files"]');
  await until(
    () =>
      evaluate(`!!document.querySelector('[data-diff-file-path="added.ts"]')`),
    "actual changed file",
  );
  const nodes = await ax();
  assert.ok(axHas(nodes, "button", "Find in review section"));
  assert.ok(
    nodes.some(
      (n) =>
        n.role?.value === "button" &&
        n.name?.value === "Changes (4)" &&
        prop(n, "pressed") === "true",
    ),
  );
  // Actual Tab from active section into adjacent toolbar controls.
  for (let i = 0; i < 60; i++) {
    await key("Tab");
    if ((await active()).label === "Find in review section") break;
  }
  assert.equal((await active()).label, "Find in review section");
  assert.equal((await active()).visible, true);
  await axFocused("button", "Find in review section");
  await key(" ", "Space");
  await until(
    () =>
      evaluate(
        `!![...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")==="Search entire MR"||b.textContent.trim()==="Search entire MR")`,
      ),
    "page search's MR scope control",
  );
  // Walk the actual search control's focus ring until the MR scope action.
  for (let i = 0; i < 30; i++) {
    const f = await active();
    if (f.label === "Search entire MR" || f.text === "Search entire MR") break;
    await key("Tab");
  }
  assert.ok(
    ["Search entire MR"].includes((await active()).label) ||
      ["Search entire MR"].includes((await active()).text),
  );
  await key(" ", "Space");
  await until(
    () =>
      evaluate(
        `document.activeElement?.getAttribute("aria-label")==="Search MR changes"&&!!document.activeElement.closest('[role="dialog"]')`,
      ),
    "actual MR search modal initial focus",
  );
  assert.ok(axHas(await ax(), "dialog", "Search MR changes"));
  await axFocused("searchbox", "Search MR changes");
  for (let i = 0; i < 5; i++) {
    await key("Tab");
    await until(
      async () => (await active()).inDialog,
      "settled focus remains in dialog after Tab",
      2000,
    );
  }
  for (let i = 0; i < 5; i++) {
    await key("Tab", "Tab", 8);
    await until(
      async () => (await active()).inDialog,
      "settled focus remains in dialog after Tab",
      2000,
    );
  }
  await key("Escape");
  await until(
    () => evaluate(`!document.querySelector('[role="dialog"]')`),
    "MR search modal dismissed",
  );
  await until(
    async () => (await active()).label === "Find in review section",
    "exact toolbar focus return",
  );
  await axFocused("button", "Find in review section");
  assert.equal((await active()).visible, true);
  assert.equal(
    await evaluate("document.documentElement.dataset.refreshViolation"),
    "",
  );
  assert.deepEqual(blocked, [], "no external network");
  evidence(
    "GE-NAT-008",
    "chromium-ax-mr-search-dialog-keyboard-initial-focus-trap-escape-toolbar-return",
    "split/light",
  );
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_A11Y_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_A11Y_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    console.error(
      await debugEvaluate(
        "JSON.stringify({active:document.activeElement?.outerHTML.slice(0,1000),body:document.body?.innerText.slice(0,6000),unexpected:document.documentElement.dataset.fixtureUnexpected,calls:document.documentElement.dataset.fixtureCalls?.slice(-10000)})",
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
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
