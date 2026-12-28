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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-worktree-semantic-"));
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
      path.join(dist, "test/apple-repo-browser/worktree-manager-semantic.html"),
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
            "test/apple-repo-browser/worktree-manager-semantic.html",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/worktree-manager-semantic.html`;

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
  await send("Page.navigate", { url: fixture });
  const rows = () =>
    evaluate(
      "[...document.querySelectorAll('button[data-wt-page-path]')].map(b=>b.getAttribute('data-wt-page-path'))",
    );
  const exactRows = async (expected) =>
    until(
      async () => JSON.stringify(await rows()) === JSON.stringify(expected),
      "exact worktree rows " + JSON.stringify(expected),
    );
  const click = async (expr) => {
    const box = await until(
      () =>
        evaluate(
          `(()=>{let e=${expr};if(!e||e.disabled)return null;let b=e.getBoundingClientRect();return b.width&&b.height?{x:b.x+b.width/2,y:b.y+b.height/2}:null})()`,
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
  const key = async (key, code = key, virtual = 0, modifiers = 0) => {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      windowsVirtualKeyCode: virtual,
      modifiers,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: virtual,
      modifiers,
    });
  };
  const select = async (name, keys) => {
    await click(`document.querySelector('select[aria-label="${name}"]')`);
    for (const args of keys) await key(...args);
  };
  const rowButton = (p, label) =>
    `[...document.querySelectorAll('button[data-wt-page-path]')].find(b=>b.dataset.wtPagePath===${JSON.stringify(p)})?.closest('li')&&[...[...document.querySelectorAll('button[data-wt-page-path]')].find(b=>b.dataset.wtPagePath===${JSON.stringify(p)}).closest('li').querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
  const info = () => evaluate("window.geWorktreeEvidence()");
  const dirty = "/synthetic/ge-alpha/linked/shared",
    clean = "/synthetic/ge-beta/linked/shared",
    locked = "/synthetic/ge-beta/linked/locked";
  await exactRows([clean, dirty, locked]);
  assert.equal(
    await evaluate(
      `(${rowButton(locked, "Remove")})?.getAttribute("aria-disabled")==="true"`,
    ),
    true,
  );
  await click(rowButton(locked, "Remove"));
  assert.equal(
    await evaluate("document.querySelector('[role=dialog]')!==null"),
    false,
  );
  assert.deepEqual((await info()).writes, []);
  await select("Filter repositories", [
    ["Home", "Home", 36],
    ["ArrowDown", "ArrowDown", 40],
    ["Enter", "Enter", 13],
  ]);
  await exactRows([dirty]);
  await select("Filter repositories", [
    ["Home", "Home", 36],
    ["Enter", "Enter", 13],
  ]);
  await exactRows([clean, dirty, locked]);
  await click(
    "document.querySelector('button[aria-label=\"Refresh worktrees\"]')",
  );
  await exactRows([clean, dirty, locked]);
  await select("Sort worktrees", [
    ["End", "End", 35],
    ["Enter", "Enter", 13],
  ]);
  await exactRows([locked, dirty, clean]);
  await click(
    "document.querySelector('input[aria-label=\"Search repo, branch or path\"]')",
  );
  await send("Input.insertText", { text: "shared" });
  await exactRows([dirty, clean]);
  await click(
    "document.querySelector('input[aria-label=\"Search repo, branch or path\"]')",
  );
  await key("a", "KeyA", 65, 2);
  await key("Backspace", "Backspace", 8);
  await exactRows([locked, dirty, clean]);
  await select("Filter worktree status", [
    ["Home", "Home", 36],
    ["ArrowDown", "ArrowDown", 40],
    ["ArrowDown", "ArrowDown", 40],
    ["Enter", "Enter", 13],
  ]);
  await exactRows([dirty]);
  await click(rowButton(dirty, "Remove"));
  await until(
    () =>
      evaluate(
        "document.querySelector('[role=dialog]')?.innerText.includes('exact-dirty.txt')",
      ),
    "actual dirty preview",
  );
  const dialogButton = (label) =>
    `[...document.querySelectorAll('[role=dialog] button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
  await click(dialogButton("Cancel"));
  await until(
    () => evaluate("!document.querySelector('[role=dialog]')"),
    "cancel closes preview",
  );
  assert.deepEqual((await info()).writes, []);
  await click(rowButton(dirty, "Remove"));
  await click(dialogButton("Force remove"));
  await until(
    async () => (await info()).writes.length === 1,
    "actual scoped dirty write",
  );
  await exactRows([]);
  await select("Filter worktree status", [
    ["Home", "Home", 36],
    ["Enter", "Enter", 13],
  ]);
  await exactRows([locked, clean]);
  await click(rowButton(clean, "Remove"));
  await click(dialogButton("Remove worktree"));
  await until(
    async () => (await info()).writes.length === 2,
    "actual scoped clean write",
  );
  await exactRows([locked]);
  await click(rowButton(locked, "Open worktree"));
  await until(async () => {
    const p = await info();
    return p.repoPath === locked && p.repoTab === "worktrees";
  }, "exact linked checkout navigation");
  const proof = await info();
  assert.deepEqual(proof.writes, [
    {
      repoPath: "/synthetic/ge-alpha",
      path: dirty,
      branch: null,
      force: true,
      requireLinkedUnlocked: true,
    },
    {
      repoPath: "/synthetic/ge-beta",
      path: clean,
      branch: null,
      force: false,
      requireLinkedUnlocked: true,
    },
  ]);
  assert.ok(
    proof.reads.some(
      (r) => r.command === "validate_repo" && r.payload.path === locked,
    ),
  );
  evidence(
    "GE-WT-002",
    "global-linked-only-order-filter-cancel-dirty-clean-owner-scope-open",
    "synthetic-IPC-real-Chromium",
  );
  console.log("Real Chromium All Worktrees semantic path passed.");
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
