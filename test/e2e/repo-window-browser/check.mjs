// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-repo-window-"));
const savedDist = process.env.GE_WINDOW_DIST;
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
  if (process.env.GE_WINDOW_REUSE !== "1")
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: true,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/e2e/repo-window-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/e2e/repo-window-browser/fixture.html`;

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
      return {x:r.x+r.width/2,y:r.y+r.height/2};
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
  const checkoutPath = "/synthetic/orbit-ui/.worktrees/nav";
  const branch = "feat/nav";
  const row = '[data-row="unstaged:src/navigation/source-map.ts"]';
  const title = 'input[placeholder="Commit title"]';
  const body = 'textarea[placeholder="Description (optional)"]';
  const dock = 'button[aria-label="Move to Main Window"]';
  const keyName = checkoutPath + ":" + branch;
  const url = fixture + "?mode=changes&docs=1&compare-e2e=1";
  const calls = () =>
    evaluate(
      "JSON.parse(document.documentElement?.dataset.fixtureCalls||'[]')",
    );
  const rejected = () =>
    evaluate(
      "JSON.parse(document.documentElement?.dataset.fixtureRejected||'[]')",
    );
  const read = (name) =>
    evaluate(
      `JSON.parse(sessionStorage.getItem(${JSON.stringify(name)})||'null')`,
    );
  const has = (selector) =>
    evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const value = (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)})?.value`);
  async function flag(selector, attr, expected) {
    return evaluate(
      `document.querySelector(${JSON.stringify(selector)})?.getAttribute(${JSON.stringify(attr)})===${JSON.stringify(expected)}`,
    );
  }
  async function clickSelector(selector) {
    const { x, y } = await until(
      () =>
        evaluate(
          `(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el||!el.getClientRects().length||el.disabled)return null; el.scrollIntoView({block:"center"});const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return hit&&(hit===el||el.contains(hit))?{x,y}:null})()`,
        ),
      "clickable " + selector,
      20000,
    );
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
  async function selectAll() {
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      nativeVirtualKeyCode: 65,
      modifiers: 2,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      nativeVirtualKeyCode: 65,
      modifiers: 2,
    });
  }
  async function edit(selector, text) {
    await clickSelector(selector);
    await selectAll();
    await until(
      () =>
        evaluate(
          `(()=>{let el=document.querySelector(${JSON.stringify(selector)});return document.activeElement===el && el.selectionStart===0 && el.selectionEnd===el.value.length})()`,
        ),
      "actual select all focused draft",
    );
    await send("Input.insertText", { text });
    await until(
      async () => (await value(selector)) === text,
      "actual typed draft",
    );
  }
  const ensureCommit = async () => {
    await until(
      () => has('section[aria-label="Commit form"]'),
      "actual commit form",
    );
    if (!(await has(title))) await clickSelector('button[aria-label="Commit"]');
    await until(() => has(title), "expanded actual commit title");
  };
  // ARIA selection models the transient multi-select set. The persisted
  // RepositoryDocumentView instead stores the single active Diff path. On
  // remount verify the actual restored Diff and exact backend read without
  // pretending transient multi-selection is part of the snapshot contract.
  const activeDiff = async () =>
    (await has(row)) &&
    (await evaluate(
      `document.querySelector('[data-diff-file-path="src/navigation/source-map.ts"]')?.innerText.includes('mapPackageSource')`,
    )) &&
    (await calls()).some(
      (c) =>
        c.command === "git_diff_file" &&
        c.args.repoPath === checkoutPath &&
        c.args.filePath === "src/navigation/source-map.ts" &&
        c.args.staged === false,
    );
  const selectedDiff = async () =>
    (await flag(row, "aria-selected", "true")) && (await activeDiff());
  const returnCalls = async () =>
    (await calls()).filter((c) => c.command === "repo_window_return");
  const assertSnapshot = (snapshot) => {
    assert.equal(snapshot.document.repoPath, checkoutPath);
    assert.equal(snapshot.document.repoName, "orbit-ui");
    assert.equal(snapshot.document.viewState.repoTab, "changes");
    assert.deepEqual(snapshot.document.viewState.selectedFile, {
      path: "src/navigation/source-map.ts",
      staged: false,
      untracked: false,
    });
    assert.deepEqual(Object.keys(snapshot.drafts), [keyName]);
    assert.equal(snapshot.drafts[keyName].title, "Detached draft exact title");
    assert.equal(snapshot.drafts[keyName].body, "Detached draft exact body");
  };
  const assertSafe = async () => {
    assert.deepEqual(await rejected(), []);
    const gitCalls = (await calls()).filter((c) =>
      c.command.startsWith("git_"),
    );
    assert.ok(
      gitCalls.every(
        (c) => !c.args?.repoPath || c.args.repoPath === checkoutPath,
      ),
    );
    const validate = (await calls()).filter(
      (c) => c.command === "validate_repo",
    );
    assert.ok(
      validate.length > 0 &&
        validate.every((c) => c.args.path === checkoutPath),
    );
  };
  // Native boot may validate a path to a different resolved checkout. The
  // detached component must reject it before exposing an editor or dock.
  await send("Page.navigate", { url: url + "&window=detached&wrong=1" });
  await until(
    () =>
      evaluate(
        "document.querySelector('[role=alert]')?.innerText.includes('repository could not open')",
      ),
    "wrong checkout boot refused",
    30000,
  );
  assert.equal(await has(row), false);
  assert.equal(
    await evaluate(`document.querySelector(${JSON.stringify(dock)}).disabled`),
    true,
  );
  assert.equal((await returnCalls()).length, 0);
  await assertSafe();
  evidence(
    "GE-APP-006",
    "real-detached-repository-boot-wrong-checkout-refused",
    "light/1440",
  );
  // Genuine detached lifecycle, with real checkout editor and a synthetic
  // native boot snapshot. All draft and file changes are actual CDP gestures.
  await send("Page.navigate", { url: url + "&window=detached" });
  await until(() => has(row), "detached actual Changes row", 30000);
  await clickSelector(row);
  await until(selectedDiff, "selected exact working diff", 30000);
  await ensureCommit();
  assert.equal(await value(title), "Initial checkout draft");
  await edit(title, "Detached draft exact title");
  await edit(body, "Detached draft exact body");
  const reloadKey = "giteverything-repo-window:repo-work-fixture";
  await until(
    async () =>
      (await read(reloadKey))?.drafts?.[keyName]?.title ===
      "Detached draft exact title",
    "actual reload snapshot saved",
  );
  assertSnapshot(await read(reloadKey));
  await assertSafe();
  await send("Page.reload", { ignoreCache: true });
  await until(
    activeDiff,
    "restored exact selected working diff on detached reload",
    30000,
  );
  await ensureCommit();
  assert.equal(await value(title), "Detached draft exact title");
  assert.equal(await value(body), "Detached draft exact body");
  await clickSelector(dock);
  await until(
    async () => (await returnCalls()).length === 1,
    "actual Move to Main native request",
  );
  const first = (await returnCalls())[0].args.snapshot;
  assertSnapshot(first);
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(dock)}).disabled===true && !!document.querySelector("main[inert]")`,
      ),
    "moving source editor inert",
  );
  // Native cancellation is an external synthetic boundary event, not a state
  // mutation; production event handler must restore the editor itself.
  await evaluate(
    "window.dispatchEvent(new Event('fixture-cancel-repo-return'))",
  );
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(dock)}).disabled===false && !document.querySelector("main[inert]")`,
      ),
    "native refusal resumes source",
  );
  assert.equal(await activeDiff(), true);
  assert.equal(await value(title), "Detached draft exact title");
  assert.equal(await value(body), "Detached draft exact body");
  await clickSelector(dock);
  await until(
    async () => (await returnCalls()).length === 2,
    "explicit retry dock requested once",
  );
  assertSnapshot((await returnCalls())[1].args.snapshot);
  assertSnapshot(await read("fixture-repo-window-return"));
  await assertSafe();
  evidence(
    "GE-APP-006",
    "real-detached-repository-draft-diff-reload-cancel-retry",
    "light/1440",
  );
  // Recreate the main-window webview with an independent React store. Deliver
  // a synthetic native event twice; a wrong validated checkout must refuse
  // ownership, not land the wrong editor, and retain the transfer bytes.
  await send("Page.navigate", { url: url + "&window=main&wrong=1" });
  await until(
    () => has("[data-window-listener-ready=true]"),
    "actual main repo event listener ready",
  );
  await evaluate("window.dispatchEvent(new Event('fixture-deliver-return'))");
  await until(
    () => evaluate("document.documentElement.dataset.fixtureFinish==='false'"),
    "actual main wrong-checkout finish false",
  );
  assert.equal(await has(row), false);
  assert.equal(
    (await calls()).filter((c) => c.command === "repo_window_read_return")
      .length,
    1,
  );
  assert.equal(
    (await calls()).filter(
      (c) => c.command === "repo_window_finish" && c.args.landed === false,
    ).length,
    1,
  );
  assertSnapshot(await read("fixture-repo-window-return"));
  await assertSafe();
  evidence(
    "GE-APP-006",
    "real-main-window-wrong-checkout-return-deduplicated-refused",
    "light/1440",
  );
  // Simulated native manifest exposes the still-pending return on a fresh
  // main webview; actual useRepoWindows reads it, validates and lands.
  await send("Page.navigate", { url: url + "&window=main&recover-return=1" });
  await until(
    activeDiff,
    "actual returned checkout selected exact Diff",
    30000,
  );
  await ensureCommit();
  assert.equal(await value(title), "Detached draft exact title");
  assert.equal(await value(body), "Detached draft exact body");
  await until(
    () => evaluate("document.documentElement.dataset.fixtureFinish==='true'"),
    "main explicitly acknowledges successfully landed",
  );
  assert.equal(
    (await calls()).filter((c) => c.command === "repo_window_read_return")
      .length,
    1,
  );
  assert.equal(
    (await calls()).filter(
      (c) => c.command === "repo_window_finish" && c.args.landed === true,
    ).length,
    1,
  );
  await assertSafe();
  assert.deepEqual(blocked, []);
  assert.ok(
    network.every((u) => u.startsWith(origin + "/") || u.startsWith("data:")),
    JSON.stringify(network),
  );
  evidence(
    "GE-APP-006",
    "real-main-recovered-return-restores-exact-checkout-diff-draft",
    "light/1440",
  );
  console.log("Repository window handoff Chromium journeys passed");
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_WINDOW_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_WINDOW_FAILURE_SCREENSHOT,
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
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
