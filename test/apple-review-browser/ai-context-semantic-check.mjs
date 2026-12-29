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
  path.join(os.tmpdir(), "gd-ai-context-semantic-"),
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
      path.join(dist, "test/apple-review-browser/ai-context-semantic.html"),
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
            "test/apple-review-browser/ai-context-semantic.html",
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
        "content-security-policy": "connect-src 'self'",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/ai-context-semantic.html`;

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
    width: 1200,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const body = () => evaluate("document.body?.innerText??''");
  const info = () => evaluate("window.geAiContext?.()");
  const btn = (text) =>
    `[...document.querySelectorAll("button")].find(b=>b.textContent?.includes(${JSON.stringify(text)}))`;
  async function click(selector) {
    const p = await until(
      () =>
        evaluate(
          `(()=>{const e=${selector};if(!e||e.disabled)return null;e.scrollIntoView({block:"center"});const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return r.width&&r.height&&hit&&e.contains(hit)?{x,y}:null})()`,
        ),
      "visible control " + selector,
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...p,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...p,
    });
  }
  await send("Page.navigate", { url: fixture });
  await until(
    async () => (await body()).includes("New exact finding"),
    "finding summary",
  );
  assert.equal(await evaluate(`${btn("Wrong side")}.disabled`), true);
  assert.equal(await evaluate(`${btn("Excluded file")}.disabled`), true);
  await click(btn("Old exact finding"));
  await until(
    async () => (await body()).includes("Old side evidence."),
    "old finding card",
  );
  assert.deepEqual(
    (await info()).opened.map(
      ({ recordId, severity, side, path, line, detail }) => [
        recordId,
        severity,
        side,
        path,
        line,
        detail,
      ],
    ),
    [
      [
        "exact-current",
        "medium",
        "old",
        "src/cache-renamed.ts",
        40,
        "Old side evidence.",
      ],
    ],
  );
  assert.equal(
    await evaluate(
      'document.querySelector("article")?.innerText.includes("New side evidence.")',
    ),
    false,
  );
  await click(btn("New exact finding"));
  await until(
    async () => (await body()).includes("New side evidence."),
    "new finding card",
  );
  assert.deepEqual((await info()).opened.at(-1).side, "new");
  assert.equal((await info()).opened.at(-1).line, 41);
  assert.equal(
    await evaluate(
      'document.querySelector("article")?.innerText.includes("Old side evidence.")',
    ),
    false,
  );
  evidence(
    "GE-AI-003",
    "actual-finding-severity-side-line-private-evidence",
    "synthetic-IPC-real-Chromium",
  );
  assert.equal(
    (await info()).calls.filter((x) => x.command === "agent_review").length,
    0,
  );
  await click(btn("Re-check finding"));
  await until(
    async () => (await body()).includes("Exact private recheck output."),
    "real recheck output",
  );
  const after = await info();
  assert.equal(
    after.calls.filter((x) => x.command === "agent_review").length,
    1,
  );
  const run = after.calls.find((x) => x.command === "agent_review");
  assert.equal(run.repoPath, "/fixture/ai-exact/exact-reviewed-head");
  assert.equal(run.repoAware, false);
  const prompt = JSON.parse(run.userPrompt);
  assert.equal(prompt.comparison.headSha, "a".repeat(40));
  assert.ok(run.userPrompt.includes("New side evidence."));
  assert.ok(!run.userPrompt.includes("Old side evidence."));
  assert.equal(
    after.storeRows.find((x) => x.id === "exact-current").findingRechecks
      .length,
    1,
  );
  assert.ok(
    after.storeRows
      .find((x) => x.id === "exact-current")
      .text.includes("New side evidence."),
  );
  assert.equal(
    after.storeRows.find((x) => x.id === "old-result").text,
    "Original immutable historical review output.",
  );
  await click(btn("Switch comparison"));
  await until(
    () => evaluate(`${btn("New exact finding")}.disabled`),
    "stale finding disabled",
  );
  assert.equal(await evaluate(`${btn("Old exact finding")}.disabled`), true);
  assert.equal(
    (await info()).calls.filter((x) => x.command === "agent_review").length,
    1,
  );
  evidence(
    "GE-AI-003",
    "actual-private-recheck-exact-revision-original-preserved-stale-blocked",
    "synthetic-IPC-real-Chromium",
  );
  await send("Page.navigate", { url: fixture + "?history=1" });
  await until(
    async () => (await body()).includes("Latest Review"),
    "review history",
  );
  await until(
    () =>
      evaluate(
        '!![...document.querySelectorAll("tr")].find(r=>r.innerText.includes("dddddddd"))',
      ),
    "older row",
  );
  await click(
    `[...document.querySelectorAll("tr")].find(r=>r.innerText.includes("dddddddd")).querySelector("button")`,
  );
  await until(
    async () =>
      (await body()).includes("Original immutable historical review output."),
    "immutable older review",
  );
  assert.equal(
    await evaluate(
      '[...document.querySelectorAll("section")].find(s=>s.querySelector("h2")?.textContent==="Review result")?.innerText.includes("New exact finding")',
    ),
    false,
  );
  assert.equal(
    (await info()).calls.filter((x) => x.command === "agent_review").length,
    0,
  );
  evidence(
    "GE-AI-003",
    "actual-open-selected-immutable-historical-review-result",
    "synthetic-IPC-real-Chromium",
  );
  await send("Page.navigate", { url: fixture + "?chat=1" });
  await until(
    () =>
      evaluate(
        `!!document.querySelector('[aria-label="Message about this MR"]')`,
      ),
    "actual MR chat composer",
  );
  await click(btn("Foreign selection"));
  await until(
    async () => (await body()).includes("another MR snapshot"),
    "foreign selection refusal",
  );
  assert.ok(!(await body()).includes("oldValue"));
  await click(btn("Stale selection"));
  await until(
    async () => (await info()).consumed.includes("stale"),
    "stale selection consumed",
  );
  assert.ok(!(await body()).includes("oldValue"));
  await click(btn("Exact old selection"));
  await until(
    () =>
      evaluate(
        `!!document.querySelector('button[aria-label="Remove src/cache-old.ts"]')`,
      ),
    "exact old-side selection chip",
  );
  assert.deepEqual((await info()).consumed, ["foreign", "stale", "exact"]);
  const editor = `document.querySelector('[aria-label="Message about this MR"]')`;
  await click(editor);
  await send("Input.insertText", { text: "$exact" });
  await until(
    () =>
      evaluate(
        `[...document.querySelectorAll('[role="option"]')].some(x=>x.textContent.includes("exact-audit"))`,
      ),
    "project skill",
  );
  await click(
    `[...document.querySelectorAll('[role="option"]')].find(x=>x.textContent.includes("exact-audit"))`,
  );
  await click(editor);
  await send("Input.insertText", { text: "explain verified old selection" });
  assert.equal(
    (await info()).calls.filter((x) => x.command === "agent_session").length,
    0,
  );
  assert.ok(
    (await evaluate(`${editor}.value`)).includes(
      "explain verified old selection",
    ),
  );
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13,
    nativeVirtualKeyCode: 13,
  });
  await until(
    async () => (await body()).includes("Fixed synthetic MR response."),
    "real chat response",
  );
  const sent = (await info()).calls.filter(
    (x) => x.command === "agent_session",
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0].worktreePath, "/fixture/ai-exact");
  for (const required of [
    "exact-audit",
    "oldValue",
    "b".repeat(40),
    "old side, lines 1–1",
  ])
    assert.ok(sent[0].userPrompt.includes(required), required);
  for (const denied of [
    "newPrivateValue",
    "private-other.ts",
    "UNPROVIDED_TITLE",
    "UNPROVIDED_DESCRIPTION",
    "UNPROVIDED_WHOLE_DIFF",
    "/fixture/foreign",
  ])
    assert.ok(!sent[0].userPrompt.includes(denied), denied);
  assert.deepEqual((await info()).errors, []);
  evidence(
    "GE-AI-005",
    "actual-current-checkout-skill-exact-renamed-old-side-and-foreign-stale-refusal",
    "synthetic-IPC-real-Chromium",
  );
  await send("Page.navigate", { url: fixture + "?late=1" });
  await until(
    async () =>
      (await info())?.calls.some(
        (x) =>
          x.command === "git_pr_snapshot_comparison" &&
          x.path === "src/first-late.ts",
      ),
    "actual hook first comparison pending",
  );
  const currentContext = () =>
    evaluate(
      `document.querySelector('[aria-label="Current verified file context"]')?.textContent`,
    );
  assert.ok((await currentContext()).includes("loading"));
  await click(btn("Select next file"));
  await until(
    async () => (await currentContext())?.includes("NEXT_READY_ONLY_OLD"),
    "next verified comparison",
  );
  assert.ok((await currentContext()).includes("NEXT_READY_ONLY_NEW"));
  assert.ok(!(await currentContext()).includes("FIRST_LATE_ONLY"));
  await click(btn("Deliver old file"));
  await until(
    async () =>
      (await info())?.calls.some(
        (x) => x.command === "old-comparison-delivered",
      ),
    "old response delivered after new",
  );
  await delay(150);
  assert.ok((await currentContext()).includes("src/next-ready.ts ready"));
  assert.ok((await currentContext()).includes("NEXT_READY_ONLY_OLD"));
  assert.ok(!(await currentContext()).includes("FIRST_LATE_ONLY"));
  assert.deepEqual(
    (await info()).calls
      .filter((x) => x.command === "git_pr_snapshot_comparison")
      .map((x) => x.path),
    ["src/first-late.ts", "src/next-ready.ts"],
  );
  evidence(
    "GE-AI-005",
    "actual-production-diff-context-pending-read-deduplicated-late-old-discarded",
    "synthetic-IPC-real-Chromium",
  );
  console.log("Actual AI context semantic checks passed.");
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
