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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-stash-semantic-"));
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
      path.join(dist, "test/apple-repo-browser/stash-semantic.html"),
    );
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/apple-repo-browser/stash-semantic.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/stash-semantic.html`;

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
    other = "src/navigation/source-map.ts",
    newSha = "a".repeat(40),
    oldSha = "b".repeat(40);
  const info = () => evaluate("window.geStashSemantic()");
  const css = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const text = (s, t) =>
    `[...document.querySelectorAll(${JSON.stringify(s)})].find(e=>e.textContent.trim()===${JSON.stringify(t)})`;
  const click = async (expr, button = "left") => {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const e=${expr};if(!e||e.disabled||e.getAttribute("aria-disabled")==="true")return null;let r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&hit&&e.contains(hit)?{x,y}:null})()`,
        ),
      "actual visible " + expr,
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button,
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button,
      clickCount: 1,
      ...point,
    });
  };
  const row = (p) => css("[data-row=" + JSON.stringify("unstaged:" + p) + "]");
  const browserRows = async (expected) =>
    until(
      async () =>
        await evaluate(
          `(()=>{let a=[...document.querySelectorAll('[data-row^="unstaged:"]')].map(x=>x.dataset.row.slice(9));return JSON.stringify(a.sort())===${JSON.stringify(JSON.stringify([...expected].sort()))}})()`,
        ),
      "exact working rows " + JSON.stringify(expected),
    );
  const waitState = async (entries, sha) =>
    until(async () => {
      const s = await info();
      return s &&
        JSON.stringify(s.entries.map((x) => x.path)) ===
          JSON.stringify(entries) &&
        JSON.stringify(s.stashes.map((x) => x.sha)) === JSON.stringify(sha)
        ? s
        : false;
    }, "exact working and stash identities");
  const branchAction = async (t) => {
    await click(text(".ge-repo-toolbar button", "feat/nav"));
    await click(text("button", t));
  };
  const confirm = (t) => click(text('[role="dialog"] button', t));
  const close = async () => {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await until(
      () => evaluate("!document.querySelector('[role=dialog]')"),
      "stash dialog closed",
    );
  };
  const openStash = async () => {
    await branchAction("View stashes (2)…");
    await until(
      () =>
        evaluate(
          "!!document.querySelector('[data-stash=" +
            JSON.stringify(newSha + ":0") +
            "]') && !!document.querySelector('[data-stash=" +
            JSON.stringify(oldSha + ":1") +
            "]')",
        ),
      "both exact stash rows",
    );
  };
  await browserRows([one, other]);
  await waitState([one, other], [oldSha]);
  await branchAction("Stash all changes…");
  await confirm("Cancel");
  assert.deepEqual((await info()).trace, []);
  await branchAction("Stash all changes…");
  await confirm("Stash changes");
  await waitState([], [newSha, oldSha]);
  await browserRows([]);
  await openStash();
  await click(css('button[aria-label="Apply stash@{0}"]'));
  await confirm("Cancel");
  assert.equal((await info()).trace.length, 1);
  await click(css('button[aria-label="Apply stash@{0}"]'));
  await confirm("Apply stash");
  await waitState([one, other], [newSha, oldSha]);
  await click(css('button[aria-label="Pop stash@{0}"]'));
  await confirm("Pop stash");
  await until(
    () =>
      evaluate("document.body.innerText.includes('Synthetic stash conflict')"),
    "actual conflict displayed",
  );
  await waitState([one, other], [newSha, oldSha]);
  await close();
  await browserRows([one, other]);
  await click(row(one), "right");
  await click(text('[role="menuitem"]', "Discard changes…"));
  await confirm("Cancel");
  await browserRows([one, other]);
  assert.equal((await info()).trace.length, 3);
  await click(row(one), "right");
  await click(text('[role="menuitem"]', "Discard changes…"));
  await confirm("Discard");
  await waitState([other], [newSha, oldSha]);
  await browserRows([other]);
  await branchAction("Discard all changes…");
  await confirm("Discard all");
  await waitState([], [newSha, oldSha]);
  await browserRows([]);
  await openStash();
  await click(css('button[aria-label="Pop stash@{0}"]'));
  await confirm("Pop stash");
  await waitState([one, other], [oldSha]);
  await close();
  await browserRows([one, other]);
  const s = await info();
  assert.deepEqual(
    s.trace.map((r) => [r.command, r.outcome]),
    [
      ["git_stash_all", "created"],
      ["git_stash_apply", "applied"],
      ["git_stash_apply", "refused"],
      ["git_discard_paths", "discarded-one"],
      ["git_discard_all", "discarded-rest"],
      ["git_stash_apply", "popped"],
    ],
  );
  assert.ok(s.trace.every((r) => r.args.repoPath === "/synthetic/orbit-ui"));
  evidence(
    "GE-GIT-004",
    "real-stash-create-apply-conflict-pop-exact-sibling-discard",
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
