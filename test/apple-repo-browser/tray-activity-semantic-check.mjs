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
import { verifyObservationScope } from "./agent-observation-scope-journey.mjs";

// Partial evidence only, emitted after actual renderer assertions settle.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(
  path.join(os.tmpdir(), "gd-tray-activity-semantic-"),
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
      path.join(dist, "test/apple-repo-browser/tray-activity-semantic.html"),
    );
    await readFile(
      path.join(
        dist,
        "test/apple-repo-browser/agent-observation-scope-fixture.html",
      ),
    );
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: {
            trayActivity: path.resolve(
              "test/apple-repo-browser/tray-activity-semantic.html",
            ),
            observationScope: path.resolve(
              "test/apple-repo-browser/agent-observation-scope-fixture.html",
            ),
          },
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/tray-activity-semantic.html`;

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
    width: 600,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: fixture });
  const body = () => evaluate("document.body?.innerText??''");
  const info = () => evaluate("window.geTraySemantic()");
  const click = async (selector) => {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const e=${selector};if(!e||e.disabled)return null;let r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&hit&&e.contains(hit)?{x,y}:null})()`,
        ),
      "actual visible tray control",
    );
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
  };
  const range = (t) =>
    `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(t)})`;
  const refresh =
    "document.querySelector('button[aria-label=\"Refresh activity\"]')";
  await until(
    async () =>
      (await body()).includes("Editing now") &&
      (await body()).includes("active · 1 editing file"),
    "verified initial active state",
  );
  await click(range("1h"));
  assert.equal(
    await evaluate("localStorage.getItem('giteverything.tray-worktree-range')"),
    "1h",
  );
  assert.ok(!(await body()).includes("older ·"));
  await click(refresh);
  await until(
    async () => (await body()).includes("Activity unavailable"),
    "actual disconnect message",
  );
  const lost = await body();
  console.log("Disconnected actual tray:", JSON.stringify(lost));
  assert.ok(
    !lost.includes("Editing now"),
    "unavailable snapshot must not retain Editing now",
  );
  assert.ok(
    !lost.includes("active · 1 changed file"),
    "uncertain active must not become fake changed file",
  );
  await click(refresh);
  await until(
    async () =>
      (await body()).includes("No active edits") &&
      !(await body()).includes("Activity unavailable"),
    "actual recovery verified no edits",
  );
  await click(range("3 days"));
  await until(
    async () => (await body()).includes("history · 4 changed files"),
    "actual retained time range and known row",
  );
  await click(
    `[...document.querySelectorAll('button')].find(b=>b.innerText.includes("history · 4 changed files"))`,
  );
  await until(
    async () =>
      (await info()).calls.some(
        (x) =>
          x.command === "tray_popover_action" &&
          x.args.action === "worktree" &&
          x.args.index === 2 &&
          x.args.generation === 3,
      ),
    "exact original generation/index route",
  );
  evidence(
    "GE-WT-004",
    "actual-tray-disconnect-no-false-edit-recover-time-filter-exact-route",
    "synthetic-IPC-real-Chromium",
  );
  await verifyObservationScope({
    fixture,
    send,
    evaluate,
    until,
    click,
    evidence,
  });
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
