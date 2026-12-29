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
  path.join(os.tmpdir(), "gd-agent-remaining-semantic-"),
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
      path.join(dist, "test/apple-repo-browser/agent-remaining-semantic.html"),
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
            "test/apple-repo-browser/agent-remaining-semantic.html",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/agent-remaining-semantic.html`;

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
    width: 1100,
    height: 950,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: fixture + "?docs=1&mode=changes" });
  const body = () => evaluate("document.body?.innerText??''");
  const info = () => evaluate("window.geRemainingAgent?.()");
  const startupCommands = [
    "transcript_load_all",
    "git_worktree_prune",
    "git_worktree_list",
  ];
  async function assertHistoryStartup(expectedSessionMode) {
    await until(async () => {
      const value = await info();
      return (
        value?.sessionMode === expectedSessionMode &&
        value.historyPhase === 3 &&
        value.hydrated &&
        !value.historyLoading
      );
    }, "exact persisted synthetic history startup");
    const value = await info();
    assert.equal(value.historyError, null);
    assert.equal(value.violation, "");
    assert.deepEqual(
      value.calls.filter((row) => startupCommands.includes(row.command)),
      [
        { command: "transcript_load_all" },
        { command: "git_worktree_prune", repoPath: "/fixture/agent-project" },
        { command: "git_worktree_list", repoPath: "/fixture/agent-project" },
      ],
    );
    assert.deepEqual(
      value.sessions.map((session) => [session.id, session.worktreePath]),
      [
        ["original-a", "/fixture/agent-project/checkout-a"],
        ["sibling-b", "/fixture/agent-project/checkout-b"],
      ],
    );
  }
  await assertHistoryStartup(false);
  const click = async (selector) => {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const e=${selector};if(!e||e.disabled)return null;let r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return r.width>0&&r.height>0&&hit&&e.contains(hit)?{x,y}:null})()`,
        ),
      "actual visible agent control",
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

  const route = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.textContent.trim()===${JSON.stringify(name)})`;
  const strip = () =>
    evaluate(
      `(()=>{let d=document.querySelector('[aria-label="Exact production Changes panel"] details');if(!d)return null;return {text:d.innerText,open:d.open,buttons:[...d.querySelectorAll("button")].filter(x=>x.textContent.includes("Open Codex session")).map(x=>x.textContent.trim()),pulse:!!d.querySelector("[data-agent-edit-pulse]")}})()`,
    );
  const exactSummary =
    "document.querySelector('[aria-label=\"Exact production Changes panel\"] details summary')";
  const openButton = (ends) =>
    `[...document.querySelectorAll('[aria-label="Exact production Changes panel"] details button')].find(b=>b.textContent.includes("Open Codex session")&&${ends === "" ? "true" : `b.textContent.includes(${JSON.stringify(ends)})`})`;
  const phase = (n) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-agent-phase",{detail:${n}}))`,
    );
  await until(
    async () => (await strip())?.pulse,
    "production activity strip initial exact A",
  );
  await click(exactSummary);
  await until(
    async () => (await strip())?.buttons.length === 2,
    "distinct valid A sessions",
  );
  const initial = await strip();
  assert.deepEqual(
    initial.buttons.map((x) => x.slice(-8)),
    ["22222222", "11111111"],
  );
  assert.ok(initial.text.includes("resolve.ts"));
  assert.ok(
    !initial.text.includes("source-map.ts"),
    "foreign checkout file must not appear in A activity",
  );
  assert.ok(!initial.text.includes("33333333"));
  assert.ok(!initial.text.includes("malformed?"));
  // One actual UI row for duplicate events and duplicate path; group may contain
  // additional UI headings, so count only the source path label in the strip.
  assert.equal(initial.text.split("resolve.ts").length - 1, 1);
  const axNames = async (role) => {
    const { nodes } = await send("Accessibility.getFullAXTree");
    return nodes
      .filter((n) => !n.ignored && n.role?.value === role)
      .map((n) => n.name?.value);
  };
  const aNames = await axNames("button");
  assert.ok(
    aNames.some(
      (n) =>
        typeof n === "string" &&
        n.includes("Open Codex session") &&
        n.includes("22222222"),
    ),
  );
  assert.ok(
    aNames.some(
      (n) =>
        typeof n === "string" &&
        n.includes("Open Codex session") &&
        n.includes("11111111"),
    ),
  );
  await phase(1);
  await until(
    async () => (await info())?.held,
    "real A activity polling request held by synthetic backend",
  );
  await click(route("Fixture checkout B"));
  await until(async () => {
    const r = await strip();
    return (
      r?.pulse &&
      r.text.includes("Editing in this worktree") &&
      (await info()).calls.some(
        (x) =>
          x.command === "agent_progress_read" &&
          x.repoPath.endsWith("checkout-b"),
      )
    );
  }, "real checkout B activity response");
  if (!(await strip()).open) await click(exactSummary);
  await until(
    async () => (await strip())?.buttons.length === 1,
    "B has only its original valid session",
  );
  assert.ok((await strip()).text.includes("source-map.ts"));
  assert.ok(!(await strip()).text.includes("resolve.ts"));
  await evaluate(
    'window.dispatchEvent(new Event("fixture-agent-release-read"))',
  );
  await until(
    async () =>
      (await info()).calls.some((x) => x.command === "held-read-delivered"),
    "old A completion delivered after B navigation",
  );
  await delay(250);
  assert.ok(
    !(await strip()).text.includes("stale.ts"),
    "late A must not render in B",
  );
  assert.equal((await strip()).buttons.length, 1);
  await click(openButton(""));
  const routeCalls = async () =>
    (await info()).calls.filter(
      (x) => x.command === "agent_progress_open_codex_session",
    );
  await until(
    async () => (await routeCalls()).length === 1,
    "original B session opened through real renderer button",
  );
  assert.deepEqual(await routeCalls(), [
    {
      command: "agent_progress_open_codex_session",
      repoPath: "/fixture/agent-project/checkout-b",
      sessionId: "33333333-3333-4333-8333-333333333333",
    },
  ]);
  await phase(2);
  await until(
    async () => !(await strip()),
    "disconnect removes stale editing and session actions",
  );
  await phase(3);
  await until(async () => (await strip())?.pulse, "reconnected exact B");
  await click(route("Fixture checkout A"));
  await until(async () => {
    const r = await strip();
    return r && !r.pulse && r.text.includes("Recent agent activity");
  }, "fresh exact A read after reconnect");
  if (!(await strip()).open) await click(exactSummary);
  await until(
    async () => (await strip())?.text.includes("Source unconfirmed"),
    "overlapping actor exact A sources remain unconfirmed",
  );
  const current = await strip();
  assert.equal(current.buttons.length, 1);
  assert.ok(current.text.includes("source-map.ts"));
  assert.ok(!current.text.includes("stale.ts"));
  assert.ok(!current.text.includes("resolve.ts"));
  await click(openButton(""));
  await until(
    async () => (await routeCalls()).length === 2,
    "fresh original A session button routed exact checkout",
  );
  assert.deepEqual((await routeCalls())[1], {
    command: "agent_progress_open_codex_session",
    repoPath: "/fixture/agent-project/checkout-a",
    sessionId: "44444444-4444-4444-8444-444444444444",
  });
  assert.equal((await info()).violation, "");
  console.log(
    "Exact agent activity route trace",
    JSON.stringify((await info()).calls),
  );
  evidence(
    "GE-AG-002",
    "actual-changes-checkout-duplicate-late-disconnect-recovery-original-session",
    "synthetic-IPC-real-Chromium",
  );

  // New fixture page and clean frontend store. No actual CLI or provider.
  await send("Page.navigate", { url: fixture + "?session=1" });
  await assertHistoryStartup(true);
  const state = async () =>
    (await info())?.sessions?.find((x) => x.id === "original-a");
  const sibling = async () =>
    (await info())?.sessions?.find((x) => x.id === "sibling-b");
  const input =
    "document.querySelector('textarea[aria-label=\"Reply to the agent\"]')";
  await until(
    async () => evaluate(`!!${input}`),
    "actual existing-session composer",
  );
  const siblingBefore = await sibling();
  const textNames = await axNames("textbox");
  assert.ok(
    textNames.includes("Reply to the agent"),
    JSON.stringify(textNames),
  );
  const key = async (key, mods = 0) => {
    const windowsVirtualKeyCode =
      key === "Enter" ? 13 : key.toUpperCase().charCodeAt(0);
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      code: key === "Enter" ? "Enter" : "Key" + key.toUpperCase(),
      modifiers: mods,
      windowsVirtualKeyCode,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code: key === "Enter" ? "Enter" : "Key" + key.toUpperCase(),
      modifiers: mods,
      windowsVirtualKeyCode,
    });
  };
  const prompt = async (text) => {
    await click(input);
    assert.equal(
      await evaluate("document.activeElement?.getAttribute('aria-label')"),
      "Reply to the agent",
    );
    await key("a", 2);
    await send("Input.insertText", { text });
    assert.equal(await evaluate(`${input}.value`), text);
  };
  const sessionCalls = async () =>
    (await info()).calls.filter((x) => x.command === "agent_session");
  await prompt("Explain the original A review");
  await key("Enter");
  await until(
    async () =>
      (await state())?.turns[1]?.status === "error" && !(await state()).running,
    "original turn failure visible",
  );
  assert.ok((await body()).includes("Synthetic original session failure"));
  await delay(400);
  assert.equal(
    (await sessionCalls()).length,
    1,
    "failure must not start new session or retry",
  );
  assert.deepEqual(await sibling(), siblingBefore);
  assert.equal(
    (await state()).nativeSessionId,
    "11111111-1111-4111-8111-111111111111",
  );
  await prompt("Explicit retry of original A");
  await key("Enter");
  await until(
    async () => (await info()).finish && (await state()).running,
    "explicit original retry running",
  );
  await until(
    async () => (await body()).includes("Stop"),
    "actual running composer Stop control",
  );
  await prompt("Duplicate while running");
  await key("Enter");
  await delay(300);
  assert.equal((await sessionCalls()).length, 2);
  assert.equal((await state()).turns.length, 3);
  await evaluate(
    'window.dispatchEvent(new Event("fixture-agent-release-turn"))',
  );
  await until(
    async () =>
      (await state()).turns[2]?.status === "done" && !(await state()).running,
    "original retry terminal",
  );
  assert.ok((await body()).includes("Recovered original A"));
  assert.ok((await body()).includes("$0.250"));
  assert.ok(!(await body()).includes("$99.000"));
  await prompt("Another explicit original A followup");
  await key("Enter");
  await until(
    async () => (await info()).finish && (await state()).running,
    "actual third original followup",
  );
  await evaluate(
    'window.dispatchEvent(new Event("fixture-agent-release-turn"))',
  );
  await until(
    async () =>
      (await state()).turns[3]?.status === "done" && !(await state()).running,
    "unknown cost completed",
  );
  const d = await info();
  assert.equal(d.violation, "");
  const commands = await sessionCalls();
  assert.deepEqual(
    commands.map((c) => c.userPrompt),
    [
      "Explain the original A review",
      "Explicit retry of original A",
      "Another explicit original A followup",
    ],
  );
  assert.ok(
    commands.every(
      (c) =>
        c.worktreePath === "/fixture/agent-project/checkout-a" &&
        c.sessionId === "app-original-a" &&
        c.nativeSessionId === "11111111-1111-4111-8111-111111111111" &&
        c.resume === true &&
        c.fork === false,
    ),
  );
  assert.deepEqual(await sibling(), siblingBefore);
  assert.equal(d.sessions.length, 2);
  assert.equal(
    (await state()).nativeSessionId,
    "11111111-1111-4111-8111-111111111111",
  );
  assert.deepEqual(
    (await state()).turns.map((x) => [x.status, x.costUsd]),
    [
      ["done", 0.125],
      ["error", null],
      ["done", 0.25],
      ["done", null],
    ],
  );
  assert.deepEqual(
    d.calls
      .filter((x) => x.command === "transcript_append_turn")
      .map((x) => x.seq),
    [1, 2, 3],
  );
  assert.deepEqual(
    d.calls
      .filter((x) => x.command === "transcript_append_result")
      .map((x) => [x.seq, x.status, x.costUsd]),
    [
      [1, "error", null],
      [2, "done", 0.25],
      [3, "done", null],
    ],
  );
  assert.equal(
    d.calls.filter((x) => x.command === "git_worktree_commit_all").length,
    2,
  );
  assert.ok((await body()).includes("Unknown cost result A"));
  assert.ok(
    !(await body()).includes("$0.000") && !(await body()).includes("$99.000"),
  );
  console.log(
    "Exact original session synthetic boundary trace",
    JSON.stringify(d.calls),
  );
  evidence(
    "GE-AG-003",
    "actual-existing-session-composer-failure-explicit-retry-no-duplicate-or-new-thread",
    "synthetic-IPC-real-Chromium",
  );
  evidence(
    "GE-NAT-008",
    "actual-agent-session-accessible-labels-and-keyboard-reply-partial",
    "synthetic-IPC-real-Chromium",
  );
  evidence(
    "GE-AG-004",
    "actual-original-session-reported-cost-once-unknown-uninvented",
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
