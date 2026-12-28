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
  path.join(os.tmpdir(), "gd-sync-conflict-semantic-"),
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
      path.join(dist, "test/apple-repo-browser/sync-conflict-semantic.html"),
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
            "test/apple-repo-browser/sync-conflict-semantic.html",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/sync-conflict-semantic.html`;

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
  await send("Page.navigate", { url: fixture + "?mode=changes" });
  const one = "src/navigation/resolve.ts",
    other = "src/navigation/source-map.ts";
  const info = () => evaluate("window.geSyncConflict()");
  const css = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const text = (s, t) =>
    `[...document.querySelectorAll(${JSON.stringify(s)})].find(e=>e.textContent.trim()===${JSON.stringify(t)})`;
  const click = async (expr) => {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const e=${expr};if(!e||e.disabled||e.getAttribute("aria-disabled")==="true")return null;let r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&hit&&e.contains(hit)?{x,y}:null})()`,
        ),
      "actual visible " + expr,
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
  const waitBody = (t) =>
    until(
      () =>
        evaluate(
          "document.body?.innerText.includes(" + JSON.stringify(t) + ")",
        ),
      "actual " + t,
    );
  await until(
    () =>
      evaluate(
        "!!document.querySelector('[data-row=" +
          JSON.stringify("unstaged:" + other) +
          "]')",
      ),
    "initial unrelated dirty row",
  );
  const before = await info();
  console.log(
    "sync controls",
    await evaluate(
      "JSON.stringify([...document.querySelectorAll('.ge-repo-toolbar button')].map(b=>({text:b.textContent,aria:b.getAttribute('aria-label'),held:b.getAttribute('aria-disabled')})))",
    ),
  );
  await until(
    () =>
      evaluate(
        "[...document.querySelectorAll('button[aria-label^=Pull]')].some(b=>b.getAttribute('aria-label').includes('diverged')&&b.getAttribute('aria-disabled')==='true')",
      ),
    "actual ff-only divergence refusal",
  );
  await click(css('button[aria-label="Pull options"]'));
  await click(text('[role="menuitem"]', "Pull with merge"));
  await waitBody("Synthetic merge conflict");
  await until(
    async () => (await info()).merging === true,
    "backend conflict state",
  );
  await waitBody("Abort");
  await until(
    () =>
      evaluate(
        "document.body.innerText.includes('resolve.ts') && !!document.querySelector('[data-row=" +
          JSON.stringify("unstaged:" + other) +
          "]')",
      ),
    "actual conflict and unrelated working row",
  );
  const conflict = await info();
  assert.deepEqual(conflict.entries, [
    { path: one, staged: "conflicted", unstaged: "conflicted" },
    ...before.entries,
  ]);
  assert.equal(conflict.localTip, before.localTip);
  assert.equal(conflict.remoteTip, before.remoteTip);
  await click(text("button", "Abort"));
  await waitBody("Abort the merge?");
  await click(text('[role="dialog"] button', "Keep going"));
  assert.deepEqual(await info(), conflict);
  await click(text("button", "Abort"));
  await click(text('[role="dialog"] button', "Abort merge"));
  await until(
    async () => (await info()).merging === false,
    "actual abort completion",
  );
  await waitBody("Aborted the merge");
  await until(
    () =>
      evaluate(
        "!!document.querySelector('[data-row=" +
          JSON.stringify("unstaged:" + other) +
          "]')&&!document.body.innerText.includes('resolve.ts')",
      ),
    "only unrelated dirty row remains",
  );
  const after = await info();
  assert.deepEqual(after.entries, before.entries);
  assert.equal(after.localTip, before.localTip);
  assert.equal(after.remoteTip, before.remoteTip);
  assert.deepEqual(after.trace, [
    {
      command: "git_pull",
      args: { repoPath: "/synthetic/orbit-ui", mode: "merge" },
      outcome: "conflict",
    },
    {
      command: "git_op_abort",
      args: { repoPath: "/synthetic/orbit-ui", op: "merge" },
      outcome: "aborted",
    },
  ]);
  evidence(
    "GE-GIT-002",
    "actual-explicit-diverged-pull-merge-conflict-abort-cancel-preserve-dirty",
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
