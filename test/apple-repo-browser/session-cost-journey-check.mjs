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

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-session-cost-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_SESSION_COST_FIXTURE_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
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
  if (process.env.GE_SESSION_COST_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_SESSION_COST_REUSE needs GE_SESSION_COST_FIXTURE_DIST",
    );
    await readFile(
      path.join(
        dist,
        "test/apple-repo-browser/session-cost-journey-fixture.html",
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
          input: path.resolve(
            "test/apple-repo-browser/session-cost-journey-fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved session cost fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/session-cost-journey-fixture.html`;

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
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const row = (id) =>
    `document.querySelector(${JSON.stringify('[role="option"][data-row="' + id + '"]')})`;
  const text = async (expr) => evaluate(`(${expr})?.innerText`);
  const button = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===${JSON.stringify(name)}&&!!b.getClientRects().length)`;
  const menu = (name) =>
    `[...document.querySelectorAll('[role="menuitem"]')].find(b=>b.innerText.trim().split("\\n")[0]===${JSON.stringify(name)}&&!!b.getClientRects().length)`;
  const trace = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureTrace??"[]")',
    );
  const calls = async (cmd) => (await trace()).filter((x) => x.command === cmd);
  const clean = async () =>
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureViolation"),
      undefined,
    );
  const state = () =>
    evaluate(
      `({trace:JSON.parse(document.documentElement?.dataset.fixtureTrace??"[]"),violation:document.documentElement?.dataset.fixtureViolation,text:document.body?.innerText,buttons:[...document.querySelectorAll("button,[role=menuitem]")].map(x=>({text:x.innerText,aria:x.getAttribute("aria-label"),role:x.getAttribute("role"),visible:!!x.getClientRects().length}))})`,
    );
  async function click(expr, label) {
    const xy = await until(
      () =>
        evaluate(
          `(()=>{const el=${expr};if(!el||el.disabled||el.getAttribute("aria-disabled")==="true")return null;el.scrollIntoView({block:"center",inline:"center"});const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "clickable " + label,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...xy });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...xy,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...xy,
    });
  }
  const hasText = (str) =>
    until(
      () =>
        evaluate(`document.body?.innerText.includes(${JSON.stringify(str)})`),
      str,
    );
  const locator = (selector) =>
    `document.querySelector(${JSON.stringify(selector)})`;
  const reply = locator('textarea[aria-label="Reply to the agent"]');
  const task = locator('textarea[aria-label="Describe a task for the agent"]');
  const enterText = async (expr, value) => {
    await click(expr, "composer");
    await send("Input.insertText", { text: value });
    assert.equal(await evaluate(`(${expr}).value`), value);
  };
  const terminal = (detail) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-session-terminal",{detail:${JSON.stringify(detail)}}))`,
    );
  const dialog = () =>
    evaluate("document.querySelector('[role=\"dialog\"]')?.innerText");
  const persisted = () =>
    evaluate(
      `JSON.parse(sessionStorage.getItem("ge-session-cost:"+new URLSearchParams(location.search).get("scenario")+":transcripts")??"[]")`,
    );
  const open = async (scenario, theme = "light") => {
    const url =
      fixture + "?scenario=" + scenario + "&theme=" + theme + "&mode=changes";
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)}&&document.documentElement?.dataset.fixtureReady==="true" && !!document.querySelector(".repo-workbench")`,
        ),
      "production Repo Detail",
      30000,
    );
    await click(button("Tools"), "repository Tools");
    await click(menu("Agent"), "Agent tool");
    await until(
      () => evaluate(`!!(${row("unknown-cost")})`),
      "hydrated Agent list",
    );
  };
  const estimate = async () => {
    await click(button("New"), "new Agent task");
    await enterText(task, "Synthetic estimate preview only");
    await click(locator('[aria-label="Run options"]'), "Run options");
    // Let the anchored popup finish its opening transition before the mouse
    // targets its radio (the production popover moves during the animation).
    await delay(350);
    await click(button("Single"), "focus run-mode radio");
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    });
    await until(
      () =>
        evaluate(
          `(${button("Best-of-N")})?.getAttribute("aria-checked")==="true"`,
        ),
      "best-of-N selected",
    );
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
    await click(button("Best-of-N…"), "preview cost before starting");
    await until(
      async () =>
        ((await dialog()) ?? "").includes("Run this task several ways"),
      "cost confirmation dialog",
    );
  };
  const cancelEstimate = async () => {
    await click(
      `[...document.querySelectorAll('[role="dialog"] button')].find(b=>b.innerText.trim()==="Cancel")`,
      "cancel cost preview",
    );
    await until(
      () => evaluate("!document.querySelector('[role=\"dialog\"]')"),
      "estimate dialog closed",
    );
    assert.equal((await calls("agent_session")).length, 0);
    assert.equal((await calls("transcript_append_turn")).length, 0);
  };
  try {
    await open("mixed");
    assert.match(await text(row("known-cost")), /\$0\.30/);
    assert.match(await text(row("second-cost")), /\$0\.50/);
    assert.doesNotMatch(await text(row("unknown-cost")), /\$/);
    await click(row("known-cost"), "known cost session");
    await hasText("First recorded cost");
    await hasText("Second recorded cost");
    await hasText("Unknown historical result");
    const turnCosts = await evaluate(
      '[...document.querySelectorAll("span.tabular-nums")].map(x=>x.innerText).filter(x=>/^· \\$/.test(x)).sort()',
    );
    assert.deepEqual(turnCosts, ["· $0.100", "· $0.200"]);
    await click(row("unknown-cost"), "unknown cost session");
    await hasText("Cost was not reported");
    await hasText("Cost explicitly zero");
    assert.deepEqual(
      await evaluate(
        '[...document.querySelectorAll("span.tabular-nums")].map(x=>x.innerText).filter(x=>/^· \\$/.test(x))',
      ),
      ["· $0.000"],
    );
    assert.equal((await calls("agent_session")).length, 0);
    await clean();
    evidence(
      "GE-AG-004",
      "agent-list-and-turns-render-reported-cost-not-unknown-zero-distinct",
      "light",
    );
    await estimate();
    assert.match(await dialog(), /Estimated\s*~\$0\.800/);
    assert.match(await dialog(), /2 × \$0\.400 avg of your last\s*2/);
    await click(button("Add arm"), "add third estimate arm");
    assert.match(await dialog(), /Estimated\s*~\$1\.20/);
    assert.match(await dialog(), /3 × \$0\.400 avg of your last\s*2/);
    await cancelEstimate();
    await clean();
    evidence(
      "GE-AG-004",
      "best-of-n-historical-estimate-excludes-unreported-and-zero-cancel-no-run",
      "light",
    );

    await click(row("known-cost"), "original Codex session");
    await enterText(reply, "Exact followup one");
    await click(button("Send"), "send follow-up");
    const first = await until(
      async () => (await calls("agent_session"))[0],
      "resume original native session",
    );
    assert.equal(first.resume, true);
    assert.equal(first.fork, false);
    assert.equal(first.nativeSessionId, "native-fixture-known");
    assert.equal(first.sessionId, "fixture-session-known-cost");
    assert.equal(
      first.worktreePath,
      "/synthetic/orbit-ui/.worktrees/nav/fixture-agents/known-cost",
    );
    assert.equal(first.userPrompt, "Exact followup one");
    await terminal("done");
    await hasText("Exact resumed response for Exact followup one");
    await until(
      async () => (await calls("transcript_append_result")).length === 1,
      "single persisted result",
    );
    let result = (await calls("transcript_append_result"))[0];
    assert.deepEqual(
      [result.id, result.seq, result.costUsd, result.status],
      ["known-cost", 3, 0.025, "done"],
    );
    await enterText(reply, "Retry exact session");
    await click(button("Send"), "send second follow-up");
    await until(
      async () => (await calls("agent_session")).length === 2,
      "second original resume",
    );
    await terminal("failed");
    await hasText("Synthetic provider unavailable");
    await until(
      async () => (await calls("transcript_append_result")).length === 2,
      "failed result persisted",
    );
    result = (await calls("transcript_append_result"))[1];
    assert.deepEqual(
      [result.id, result.seq, result.costUsd, result.status],
      ["known-cost", 4, null, "error"],
    );
    // Product retry control restores the exact failed prompt, never creates a
    // new independent agent or worktree.
    await click(locator('[title="Edit & resend"]'), "retry failed turn");
    assert.equal(await evaluate(`(${reply}).value`), "Retry exact session");
    await click(button("Send"), "retry the original native session");
    await until(
      async () => (await calls("agent_session")).length === 3,
      "third original resume",
    );
    await terminal("done");
    await hasText("Exact resumed response for Retry exact session");
    await until(
      async () => (await calls("transcript_append_result")).length === 3,
      "retry result persisted",
    );
    assert.deepEqual(
      (await calls("agent_session")).map((r) => [
        r.nativeSessionId,
        r.sessionId,
        r.resume,
        r.fork,
      ]),
      Array(3).fill([
        "native-fixture-known",
        "fixture-session-known-cost",
        true,
        false,
      ]),
    );
    assert.deepEqual(
      (await calls("transcript_append_result")).map((r) => [
        r.id,
        r.seq,
        r.costUsd,
      ]),
      [
        ["known-cost", 3, 0.025],
        ["known-cost", 4, null],
        ["known-cost", 5, 0.025],
      ],
    );
    assert.equal((await calls("git_worktree_commit_all")).length, 2);
    await until(
      async () => /\$0\.35/.test(await text(row("known-cost"))),
      "updated recorded aggregate",
    );
    assert.deepEqual(
      (await persisted())
        .find((s) => s.id === "known-cost")
        .turns.map((t) => t.costUsd),
      [0.1, null, 0.2, 0.025, null, 0.025],
    );
    await clean();
    evidence(
      "GE-AG-004",
      "duplicate-terminal-and-return-retry-cost-recorded-once-per-turn",
      "light",
    );
    evidence(
      "GE-AG-003",
      "app-owned-codex-followup-and-retry-resume-original-native-session-and-checkout",
      "light",
    );

    await open("mixed");
    await click(row("known-cost"), "reopen original persisted session");
    await hasText("Exact resumed response for Retry exact session");
    assert.match(await text(row("known-cost")), /\$0\.35/);
    assert.equal((await calls("agent_session")).length, 0);
    await click(
      row("missing-native"),
      "session without original native identity",
    );
    await enterText(reply, "Must not silently create");
    await click(button("Send"), "try original session without identity");
    await hasText("This Codex conversation has no saved session ID.");
    assert.equal((await calls("agent_session")).length, 0);
    await until(
      async () => (await calls("transcript_append_result")).length === 1,
      "missing identity failure recorded",
    );
    assert.equal(
      (await calls("transcript_append_result"))[0].id,
      "missing-native",
    );
    await clean();
    evidence(
      "GE-AG-003",
      "persisted-original-resume-missing-native-id-fails-before-provider-no-new-session",
      "light",
    );

    await open("unknown", "dark");
    await click(
      row("unknown-cost"),
      "inspect unreported history before estimating",
    );
    await hasText("Cost was not reported");
    assert.equal(
      await evaluate('document.documentElement.classList.contains("dark")'),
      true,
    );
    await estimate();
    assert.match(await dialog(), /2 agents, each billed separately/);
    assert.doesNotMatch(await dialog(), /Estimated|\$0\.000|avg of your last/);
    await cancelEstimate();
    await clean();
    evidence(
      "GE-AG-004",
      "unreported-cost-history-shows-separate-billing-not-invented-estimate",
      "dark",
    );
    console.log("Agent session cost and exact resume renderer journey passed");
  } catch (e) {
    console.error(JSON.stringify(await state(), null, 2));
    if (process.env.GE_SESSION_COST_FAILURE_SCREENSHOT) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        process.env.GE_SESSION_COST_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    }
    throw e;
  }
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
