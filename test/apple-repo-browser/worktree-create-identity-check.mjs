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
  path.join(os.tmpdir(), "gd-worktree-create-identity-"),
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
      path.join(dist, "test/apple-repo-browser/worktree-create-identity.html"),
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
            "test/apple-repo-browser/worktree-create-identity.html",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/worktree-create-identity.html`;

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
  const alpha = "/synthetic/ge-alpha",
    beta = "/synthetic/ge-beta",
    branch = "feat/shared-e2e",
    linked = (r) => r + "/.gitdesktop/worktrees/feat-shared-e2e";
  const info = () => evaluate("window.geCreateIdentity()");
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
  const css = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const text = (s, t) =>
    `[...document.querySelectorAll(${JSON.stringify(s)})].find(e=>e.textContent.trim()===${JSON.stringify(t)})`;
  const tab = async (r) => {
    await click(
      css(
        "[data-work-tab=" +
          JSON.stringify(JSON.stringify(["repository", r])) +
          "]",
      ),
    );
    await until(
      async () => (await info()).active === r,
      "exact active checkout " + r,
    );
  };
  const openRow = async (r) => {
    await click(css("[data-wt-page-path=" + JSON.stringify(r) + "]"));
    await until(
      async () => {
        const state = await info();
        return state.active === r && state.repoTab === "changes";
      },
      "exact linked checkout opens Changes",
    );
  };
  const showForm = async (r) => {
    await click(text("button", "New worktree"));
    await click(css("#wt-new-branch"));
    await send("Input.insertText", { text: branch });
    await click(css("#wt-base"));
    await click(text('[role="option"]', "release/next"));
    await click(css("#wt-path"));
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      modifiers: 2,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      modifiers: 2,
    });
    await send("Input.insertText", { text: linked(r) });
    await until(
      () =>
        evaluate(
          "document.querySelector('#wt-path')?.value===" +
            JSON.stringify(linked(r)),
        ),
      "exact folder",
    );
  };
  const submit = () => click(text('[role="dialog"] button', "Create worktree"));
  const cancel = () => click(text('[role="dialog"] button', "Cancel"));
  const awaitDialogClosed = () =>
    until(
      () => evaluate("!document.querySelector('[role=dialog]')"),
      "create dialog closed",
    );
  const awaitCreatedRow = (r) =>
    until(
      () =>
        evaluate(
          css(
            '[role="region"][aria-label="Worktrees"] [data-wt-page-path=' +
              JSON.stringify(linked(r)) +
              "]",
          ) +
            "?.closest('li')?.innerText.includes(" +
            JSON.stringify(branch) +
            ")",
        ),
      "created exact linked row " + linked(r),
    );
  await tab(alpha);
  const before = await info();
  await showForm(alpha);
  await cancel();
  await awaitDialogClosed();
  assert.deepEqual((await info()).mutations, []);
  assert.deepEqual((await info()).rows, before.rows);
  await showForm(alpha);
  await submit();
  await until(
    () =>
      evaluate(
        "document.body.innerText.includes('E2E creation refused')&&!!document.querySelector('#wt-new-branch')",
      ),
    "actual creation refused, retaining form",
  );
  assert.deepEqual((await info()).rows, before.rows);
  await submit();
  await awaitDialogClosed();
  await awaitCreatedRow(alpha);
  await openRow(linked(alpha));
  await tab(beta);
  await showForm(beta);
  await submit();
  await awaitDialogClosed();
  await awaitCreatedRow(beta);
  await openRow(linked(beta));
  await tab(linked(alpha));
  const after = await info();
  assert.equal(after.active, linked(alpha));
  assert.deepEqual(after.mutations, [
    {
      payload: {
        repoPath: alpha,
        path: linked(alpha),
        branch,
        newBranch: true,
        baseRef: "release/next",
      },
      outcome: "refused",
    },
    {
      payload: {
        repoPath: alpha,
        path: linked(alpha),
        branch,
        newBranch: true,
        baseRef: "release/next",
      },
      outcome: "created",
    },
    {
      payload: {
        repoPath: beta,
        path: linked(beta),
        branch,
        newBranch: true,
        baseRef: "release/next",
      },
      outcome: "created",
    },
  ]);
  for (const [owner, rows] of after.rows) {
    assert.equal(rows.length, 2);
    assert.equal(rows[0].path, owner);
    assert.equal(rows[1].path, linked(owner));
    assert.equal(rows[1].branch, branch);
    assert.equal(
      rows[1].head,
      owner === alpha ? "a".repeat(40) : "b".repeat(40),
    );
  }
  assert.ok(
    after.validations.some((r) => r.path === linked(alpha)) &&
      after.validations.some((r) => r.path === linked(beta)),
  );
  evidence(
    "GE-WT-001",
    "same-branch-cross-owner-create-cancel-refusal-retry-open-switch",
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
