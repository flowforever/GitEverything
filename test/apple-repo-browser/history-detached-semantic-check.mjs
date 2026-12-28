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
  path.join(os.tmpdir(), "gd-history-detached-semantic-"),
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
      path.join(dist, "test/apple-repo-browser/history-detached-semantic.html"),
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
            "test/apple-repo-browser/history-detached-semantic.html",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/history-detached-semantic.html`;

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

  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", {
    url: fixture + "?docs=1&mode=history&checkout=dirty",
  });
  const click = async (expr) => {
    const box = await until(
      () =>
        evaluate(
          `(()=>{let e=${expr};if(!e||e.disabled||e.getAttribute("aria-disabled")==="true")return null;let b=e.getBoundingClientRect();return b.width&&b.height?{x:b.x+b.width/2,y:b.y+b.height/2}:null})()`,
        ),
      "enabled visible " + expr,
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...box,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...box,
    });
  };
  const target = "6d1ea77".padEnd(40, "1"),
    row = '[data-hash="' + target + '"]';
  const label = (selector, title) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.textContent.trim()===${JSON.stringify(title)})`;
  const info = () => evaluate("window.geDetachedEvidence()");
  const body = () => evaluate("document.body?.innerText??''");
  const open = async () => {
    const point = await until(
      () =>
        evaluate(
          `(()=>{let e=document.querySelector(${JSON.stringify(row)});if(!e)return null;let b=e.getBoundingClientRect();return b.width&&b.height?{x:b.x+b.width/2,y:b.y+b.height/2}:null})()`,
        ),
      "visible exact SHA row",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "right",
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "right",
      clickCount: 1,
      ...point,
    });
    await click(label("[role=menuitem]", "Checkout commit"));
    await until(
      async () =>
        (await body()).includes("Check out commit 6d1ea77?") &&
        (await body()).includes("HEAD detaches"),
      "exact detached confirmation",
    );
  };
  await open();
  await click(label("button", "Cancel"));
  await until(
    () =>
      evaluate(
        "!document.querySelector('[role=alertdialog]')&&!document.querySelector('[role=dialog]')",
      ),
    "Cancel closes confirmation",
  );
  assert.deepEqual((await info()).attempts, []);
  assert.equal((await info()).detached, false);
  await open();
  await click(label("button", "Check out commit"));
  await until(
    async () => (await info()).attempts.length === 1,
    "exact dirty checkout attempt",
  ).catch(async (error) => {
    console.error(JSON.stringify({ info: await info(), body: await body() }));
    throw error;
  });
  await until(
    async () => (await body()).includes("local changes would be overwritten"),
    "actual refusal shown",
  );
  assert.equal((await info()).detached, false);
  assert.deepEqual((await info()).attempts, [
    { repoPath: "/synthetic/orbit-ui", hash: target },
  ]);
  const dirtyStatus = (await info()).lastStatus;
  assert.equal(dirtyStatus.branch.detached, false);
  assert.deepEqual(dirtyStatus.entries, [
    {
      path: "src/navigation/source-map.ts",
      staged: null,
      unstaged: "modified",
    },
  ]);
  // Separate clean synthetic checkout, not a successful write over dirty bytes.
  const cleanUrl = fixture + "?docs=1&mode=history&checkout=clean";
  await send("Page.navigate", { url: cleanUrl });
  await until(
    () =>
      evaluate(
        "location.href===" +
          JSON.stringify(cleanUrl) +
          " && !!window.geDetachedEvidence",
      ),
    "clean fixture navigation",
  );
  await open();
  await click(label("button", "Check out commit"));
  await until(
    async () => (await info()).detached,
    "backend accepts exact SHA in clean fixture",
  );
  await until(
    async () => (await body()).includes("HEAD is detached"),
    "actual successful detached acknowledgement",
  );
  assert.deepEqual((await info()).attempts, [
    { repoPath: "/synthetic/orbit-ui", hash: target },
  ]);
  await until(
    async () =>
      (await info()).lastStatus?.branch?.detached === true &&
      (await info()).lastStatus.branch.oid === target,
    "exact detached status reread",
  );
  assert.deepEqual((await info()).lastStatus.entries, []);
  evidence(
    "GE-GIT-003",
    "history-exact-detached-checkout-cancel-dirty-refusal-clean-success",
    "synthetic-IPC-real-Chromium",
  );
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
