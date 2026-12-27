// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-mr-chat-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_MR_CHAT_FIXTURE_DIST;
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
  if (process.env.GE_MR_CHAT_REUSE === "1") {
    assert.ok(savedDist, "GE_MR_CHAT_REUSE needs GE_MR_CHAT_FIXTURE_DIST");
    await readFile(
      path.join(dist, "test/apple-review-browser/chat-journey-fixture.html"),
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
            "test/apple-review-browser/chat-journey-fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved review fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/chat-journey-fixture.html`;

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

  const externalRequests = [];
  socket.addEventListener("message", ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method !== "Network.requestWillBeSent") return;
    const url = new URL(msg.params.request.url);
    if (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.origin !== new URL(fixture).origin
    )
      externalRequests.push(url.href);
  });
  await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  async function state() {
    return evaluate(`(()=>({trace:JSON.parse(document.documentElement?.dataset.fixtureTrace??"[]"),violation:document.documentElement?.dataset.fixtureViolation,
      text:document.body?.innerText??"",composer:document.querySelector('textarea[aria-label="Message about this MR"]')?.value,
      selected:document.getSelection()?.toString(),records:JSON.parse(sessionStorage.getItem("ge-chat-fixture:"+new URLSearchParams(location.search).get("scenario")+":mr-chats.json")??"{}"),
      buttons:[...document.querySelectorAll("button")].map(x=>({text:x.innerText,aria:x.getAttribute("aria-label"),disabled:x.disabled,ariaDisabled:x.getAttribute("aria-disabled"),visible:!!x.getClientRects().length})),
      diff:[...document.querySelectorAll("[data-diff-file-path]")].map(x=>({dataset:{...x.dataset},row:[...x.querySelectorAll("tr[data-line]")].slice(0,6).map(r=>({text:r.innerText,html:r.outerHTML.slice(0,5000)}))}))
    }))()`);
  }
  async function click(expression, label) {
    const coords = await until(
      () =>
        evaluate(`(()=>{const el=${expression};if(!el||el.disabled||el.getAttribute("aria-disabled")==="true")return null;
      el.scrollIntoView({block:"center",inline:"center"});const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null;
    })()`),
      "clickable " + label,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...coords });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...coords,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...coords,
    });
  }
  const button = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===${JSON.stringify(name)}&&!!b.getClientRects().length)`;
  const aria = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.getAttribute("aria-label")===${JSON.stringify(name)}&&!!b.getClientRects().length)`;
  const option = (name) =>
    `[...document.querySelectorAll('[role="option"]')].find(b=>b.innerText.includes(${JSON.stringify(name)})&&!!b.getClientRects().length)`;
  const composer =
    "document.querySelector('textarea[aria-label=\"Message about this MR\"]')";
  const ariaClick = (label) => click(aria(label), label);
  const text = (needle) =>
    until(
      () =>
        evaluate(
          `document.body?.innerText.includes(${JSON.stringify(needle)})`,
        ),
      needle,
    );
  const sessionCalls = (s) =>
    s.trace.filter((r) => r.command === "agent_session");
  const steerCalls = (s) =>
    s.trace.filter((r) => r.command === "agent_session_steer");
  const records = (s) => s.records.chats ?? [];
  const clean = (s) =>
    assert.equal(
      s.violation,
      undefined,
      "Unexpected fixture scope: " + s.violation,
    );
  async function type(value) {
    await click(composer, "MR Chat composer");
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "End",
      code: "End",
      windowsVirtualKeyCode: 35,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "End",
      code: "End",
      windowsVirtualKeyCode: 35,
    });
    await send("Input.insertText", { text: value });
  }
  async function ready() {
    await until(
      () =>
        evaluate(
          `(()=>{const c=${composer};return !!c&&!c.readOnly&&c.getBoundingClientRect().width>0})()`,
        ),
      "actual hydrated MR Chat composer",
    );
  }
  async function expand() {
    await ariaClick("Expand MR chat");
    await ready();
  }
  async function open(scenario, theme = "light") {
    const url = fixture + "?scenario=" + scenario + "&theme=" + theme;
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)}&&document.documentElement?.dataset.fixtureReady==="true"&&!!document.querySelector(".review-conversation-content")`,
        ),
      "real MR Conversation",
      30000,
    );
    await expand();
  }
  async function selectFile(file) {
    const target = `[...document.querySelectorAll("button[data-path]")].find(b=>b.dataset.path===${JSON.stringify(file)})`;
    await click(target, "changed file " + file);
    await until(
      () =>
        evaluate(
          `(()=>{const marker=[...document.querySelectorAll("[data-diff-file-path]")].find(x=>x.dataset.diffFilePath===${JSON.stringify(file)}&&!x.closest("[hidden],[inert]")); return !!marker&&marker.dataset.diffContextPending!=="true"&&marker.dataset.diffHeadSha==="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"&&!!marker.querySelector("tr[data-line]")})()`,
        ),
      "exact painted file " + file,
    );
  }
  async function selectToken(file, token) {
    // Read range geometry only; the user's actual drag creates the selection.
    // Never programmatically set Selection or push a synthetic attachment.
    const bounds = await until(
      () =>
        evaluate(`(()=>{const file=[...document.querySelectorAll("[data-diff-file-path]")].find(x=>x.dataset.diffFilePath===${JSON.stringify(file)}&&!x.closest("[hidden],[inert]"));
      if(!file)return null; const line=[...file.querySelectorAll("tr.diff-line")].find(r=>r.querySelector('[data-line-new-num="2"],.diff-line-new-num [data-line-num="2"]')&&r.innerText.includes(${JSON.stringify(token)}));
      const islands=[...line?.querySelectorAll(".diff-line-content-raw [data-template],.diff-line-syntax-raw [data-template]")??[]];
      for(const island of islands){if(!island.textContent.includes(${JSON.stringify(token)})||!island.getClientRects().length||island.closest("[hidden],[inert],[aria-hidden=true]"))continue;
        island.scrollIntoView({block:"center",inline:"nearest"});
        const start=island.textContent.indexOf(${JSON.stringify(token)}),end=start+${token.length};
        const walker=document.createTreeWalker(island,NodeFilter.SHOW_TEXT);let node;let pos=0;let startNode,endNode,startAt,endAt;
        while(node=walker.nextNode()){const len=node.textContent.length;
          if(!startNode&&start>=pos&&start<pos+len){startNode=node;startAt=start-pos}
          if(end>pos&&end<=pos+len){endNode=node;endAt=end-pos;break}
          pos+=len;
        }
        if(!startNode||!endNode)continue;
        const range=document.createRange();range.setStart(startNode,startAt);range.setEnd(endNode,endAt);
        const r=range.getBoundingClientRect();if(r.width>0&&island.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))
          return {x1:r.left+0.2,x2:r.right-0.2,y:r.top+r.height/2};
      }
      return null;
    })()`),
      "code token geometry",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: bounds.x1,
      y: bounds.y,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      buttons: 1,
      clickCount: 1,
      x: bounds.x1,
      y: bounds.y,
    });
    for (let i = 1; i <= 8; i++)
      await send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        button: "left",
        buttons: 1,
        x: bounds.x1 + ((bounds.x2 - bounds.x1) * i) / 8,
        y: bounds.y,
      });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      buttons: 0,
      clickCount: 1,
      x: bounds.x2,
      y: bounds.y,
    });
    await until(
      () =>
        evaluate(
          `document.getSelection()?.toString().includes(${JSON.stringify(token)})`,
        ),
      "native browser selected code",
    );
  }
  const event = (kind) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-chat-provider",{detail:${JSON.stringify(kind)}}))`,
    );
  const nativeId = "11111111-2222-4333-8444-555555555555";
  const repoPath = "/fixture/mr-chat";
  const mrUrl = "https://git.example.test/team/project/-/merge_requests/42";
  const publicPath = "src/navigation/resolve.ts";
  const privatePath = "src/private/fixture-secret.ts";
  function checkInitial(call) {
    assert.equal(call.worktreePath, repoPath);
    assert.equal(call.mcpSelf, true);
    assert.equal(call.mcpSelfRemote, "origin");
    assert.equal(call.isolation, "worktree");
    assert.equal(call.resume, false);
    assert.equal(call.nativeSessionId, null);
    assert.ok(call.userPrompt.includes("MR: " + mrUrl));
    assert.ok(call.userPrompt.includes("Section: Conversation"));
    assert.ok(call.userPrompt.includes("Working checkout: " + repoPath));
    assert.ok(!call.userPrompt.includes("<current-file>"));
    assert.ok(!call.userPrompt.includes("targetSnapshot"));
    assert.ok(!call.userPrompt.includes("SyntheticSecret"));
  }
  try {
    await open("codex");
    assert.equal(sessionCalls(await state()).length, 0);
    // Discover and select custom slash command through the real completion list.
    await type("/fixture-ch");
    await until(
      () =>
        evaluate(
          '!!document.querySelector(\'[role="listbox"][aria-label="Slash commands"]\')',
        ),
      "slash command list",
    );
    await click(option("fixture-check"), "fixture slash command");
    assert.equal((await state()).composer, "/fixture-check ");
    await type("explain initial state");
    await ariaClick("Send message");
    await text("Synthetic streaming answer 1");
    let s = await state();
    clean(s);
    let calls = sessionCalls(s);
    assert.equal(calls.length, 1);
    checkInitial(calls[0]);
    assert.ok(
      calls[0].userPrompt.includes("Inspect fixture MR: explain initial state"),
    );
    assert.equal(calls[0].agent, "codex");
    assert.equal(calls[0].liveSteering, true);
    assert.equal(calls[0].codexApproval, "auto-review");
    const sessionId = calls[0].sessionId;

    // Before the provider advertises steer-ready: keep draft, no lost follow-up
    // or accidental second session invocation.
    await type("Inspect current line with ");
    await text("Codex is working. You can keep editing your draft.");
    s = await state();
    assert.equal(s.composer, "Inspect current line with ");
    assert.equal(steerCalls(s).length, 0);
    assert.equal(sessionCalls(s).length, 1);
    assert.ok(
      s.buttons.some(
        (b) =>
          b.aria === "Send message" &&
          b.visible &&
          (b.disabled || b.ariaDisabled === "true"),
      ),
    );
    await event("steer-ready");
    await text("Send a follow-up to the active Codex turn.");

    // Navigate and select the actual head line. File references and selected
    // code are separate: code bytes are sent only through explicit attachment.
    await click(
      `[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Changes")&&b.getClientRects().length)`,
      "Changes tab",
    );
    await selectFile(publicPath);
    await selectToken(publicPath, "targetSnapshot");
    await ariaClick("Attach selected code");
    await text("new:2–2");
    // The advertised installed skill is added by name. Its contents stay local.
    await type("$fixture-sk");
    await until(
      () =>
        evaluate(
          '!!document.querySelector(\'[role="listbox"][aria-label="Harness skills"]\')',
        ),
      "skill completion",
    );
    await click(option("fixture-skill"), "installed skill");
    await ariaClick("Send message");
    await until(
      async () => steerCalls(await state()).length === 1,
      "real live steering request",
    );
    s = await state();
    clean(s);
    assert.equal(sessionCalls(s).length, 1);
    const steer = steerCalls(s)[0];
    assert.equal(steer.sessionId, sessionId);
    assert.equal(steer.expectedTurnId, "fixture-turn-1");
    assert.ok(steer.userPrompt.includes("Section: Changes"));
    assert.ok(steer.userPrompt.includes("File view: diff"));
    assert.ok(steer.userPrompt.includes("Path: " + publicPath));
    assert.ok(
      steer.userPrompt.includes("Before: " + "b".repeat(40) + ":" + publicPath),
    );
    assert.ok(
      steer.userPrompt.includes("After: " + "a".repeat(40) + ":" + publicPath),
    );
    assert.ok(
      steer.userPrompt.includes(
        "Source: new side, lines 2–2; selected displayed code",
      ),
    );
    assert.ok(steer.userPrompt.includes("Snapshot: " + "a".repeat(40)));
    assert.ok(steer.userPrompt.includes("\ntargetSnapshot\n"));
    assert.ok(steer.userPrompt.includes('Use the "fixture-skill" skill.'));
    assert.ok(!steer.userPrompt.includes("NEVER_UPLOAD_SKILL_CONTENT"));
    assert.ok(!steer.userPrompt.includes("baseSnapshot"));
    assert.ok(!steer.userPrompt.includes("SyntheticSecret"));
    assert.ok(
      !steer.userPrompt.includes("MR: " + mrUrl),
      "Steer must not re-add initial MR link",
    );
    evidence(
      "GE-AI-005",
      "actual-mr-section-file-selection-slash-skill-exact-context",
      "light",
    );
    await event("done");
    await text("Synthetic streaming answer 1 · completed");
    await until(
      async () =>
        records(await state()).some(
          (r) =>
            r.id === sessionId &&
            r.turns[0]?.status === "done" &&
            r.turns[0]?.followUps?.length === 1,
        ),
      "persisted live follow-up in original turn",
    );
    s = await state();
    clean(s);
    let saved = records(s).find((r) => r.id === sessionId);
    assert.equal(saved.nativeSessionId, nativeId);
    assert.deepEqual(saved.mr, {
      host: "git.example.test",
      repoFullName: "team/project",
      number: 42,
    });
    assert.equal(saved.repoPath, repoPath);
    assert.equal(saved.turns.length, 1);
    assert.ok(saved.turns[0].followUps[0].prompt.includes("$fixture-skill"));
    await ariaClick("Copy response");
    await until(
      async () =>
        (await state()).trace.some(
          (r) =>
            r.command === "fixture_clipboard_write" &&
            r.text === "Synthetic streaming answer 1 · completed",
        ),
      "actual Copy response request",
    );
    evidence(
      "GE-AI-006",
      "exact-live-steering-ordered-persistence-and-copy-request",
      "light",
    );

    // Current file location must disappear when the user switches section.
    await click(button("Conversation"), "Conversation tab");
    await type("Explain only the conversation");
    await ariaClick("Send message");
    await text("Synthetic streaming answer 2");
    s = await state();
    clean(s);
    calls = sessionCalls(s);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].sessionId, sessionId);
    assert.equal(calls[1].nativeSessionId, nativeId);
    assert.equal(calls[1].resume, true);
    assert.ok(calls[1].userPrompt.includes("Section: Conversation"));
    assert.ok(!calls[1].userPrompt.includes("<current-file>"));
    assert.ok(!calls[1].userPrompt.includes("<attached-code>"));
    assert.ok(!calls[1].userPrompt.includes("targetSnapshot"));
    await ariaClick("Stop response");
    await until(
      async () =>
        (await state()).trace.some(
          (r) =>
            r.command === "agent_review_cancel" && r.reviewId === sessionId,
        ),
      "actual stop exact session",
    );
    await text("Cancelled.");
    await until(
      async () =>
        records(await state()).some(
          (r) =>
            r.id === sessionId && r.turns[1]?.status === "error" && !r.running,
        ),
      "persisted cancelled turn",
    );
    s = await state();
    clean(s);
    saved = records(s).find((r) => r.id === sessionId);
    assert.equal(saved.turns.length, 2);
    assert.equal(saved.nativeSessionId, nativeId);
    assert.equal(saved.turns[1].error, "Cancelled.");
    evidence(
      "GE-AI-005",
      "section-change-clears-file-and-attached-context-on-resume",
      "light",
    );
    evidence(
      "GE-AI-006",
      "stop-exact-running-session-keeps-conversation-history",
      "light",
    );

    // Reload creates a fresh app runtime. Hydrate the original synthetic
    // app-data store; real UI must resume exact saved native session.
    const boot = await evaluate("performance.timeOrigin");
    await send("Page.reload");
    await until(
      () =>
        evaluate(
          `performance.timeOrigin!==${boot}&&document.documentElement?.dataset.fixtureReady==="true"&&!!document.querySelector(".review-conversation-content")`,
        ),
      "actual MR reload",
    );
    await expand();
    await text("Synthetic streaming answer 1 · completed");
    await text("Cancelled.");
    s = await state();
    clean(s);
    assert.equal(sessionCalls(s).length, 0);
    await type("Continue saved session");
    // A real Chromium lifecycle transition and real connectivity loss/recovery
    // must not silently start/resume an idle saved conversation. The draft is
    // local and the synthetic provider accepts only a later explicit Send.
    const beforeWake = await state();
    const beforeWakeOrigin = await evaluate("performance.timeOrigin");
    assert.equal(beforeWake.composer, "Continue saved session");
    assert.equal(records(beforeWake).length, 1);
    assert.equal(records(beforeWake)[0].id, sessionId);
    assert.equal(records(beforeWake)[0].nativeSessionId, nativeId);
    await evaluate(
      `(()=>{window.__fixtureChatLifecycle=[];for(const name of ["offline","online"])window.addEventListener(name,()=>window.__fixtureChatLifecycle.push([name,navigator.onLine]));for(const name of ["freeze","resume"])document.addEventListener(name,()=>window.__fixtureChatLifecycle.push([name,navigator.onLine]));})()`,
    );
    await send("Network.enable");
    await send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    await until(
      () =>
        evaluate(
          `!navigator.onLine && JSON.stringify(window.__fixtureChatLifecycle)==='[["offline",false]]'`,
        ),
      "actual offline browser event",
    );
    await send("Page.setWebLifecycleState", { state: "frozen" });
    await delay(300);
    await send("Page.setWebLifecycleState", { state: "active" });
    await until(
      () =>
        evaluate(
          `JSON.stringify(window.__fixtureChatLifecycle)==='[["offline",false],["freeze",false],["resume",false]]'`,
        ),
      "actual Chromium freeze/resume events",
    );
    await send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await until(
      () =>
        evaluate(
          `navigator.onLine && JSON.stringify(window.__fixtureChatLifecycle)==='[["offline",false],["freeze",false],["resume",false],["online",true]]'`,
        ),
      "actual reconnect browser event",
    );
    await delay(600);
    const afterWake = await state();
    clean(afterWake);
    assert.equal(await evaluate("performance.timeOrigin"), beforeWakeOrigin);
    assert.deepEqual(records(afterWake), records(beforeWake));
    assert.equal(afterWake.composer, beforeWake.composer);
    assert.equal(sessionCalls(afterWake).length, 0);
    assert.equal(steerCalls(afterWake).length, 0);
    assert.equal(
      afterWake.trace.filter((r) => r.command === "agent_review_cancel").length,
      0,
    );
    await ariaClick("Send message");
    await until(
      async () => sessionCalls(await state()).length === 1,
      "actual resumed call after reload",
    );
    s = await state();
    clean(s);
    const resumed = sessionCalls(s)[0];
    assert.equal(resumed.sessionId, sessionId);
    assert.equal(resumed.nativeSessionId, nativeId);
    assert.equal(resumed.resume, true);
    assert.ok(resumed.userPrompt.includes("Continue saved session"));
    await event("done");
    await until(
      async () =>
        records(await state()).some(
          (r) =>
            r.id === sessionId &&
            r.turns.length === 3 &&
            r.turns[2].status === "done" &&
            !r.running,
        ),
      "persisted resume after reload",
    );
    s = await state();
    clean(s);
    assert.equal(records(s).length, 1);
    evidence(
      "GE-AI-006",
      "reload-hydrates-and-resumes-exact-saved-native-session",
      "light",
    );
    evidence(
      "GE-NAT-003",
      "actual-chat-freeze-offline-reconnect-keeps-draft-explicit-resume-one-session",
      "light",
    );

    // Non-Codex follow-up is queued rather than steered. Queue sends once
    // only after first real stream terminal; ordering is persisted.
    await open("claude", "dark");
    await type("First queued fixture request");
    await ariaClick("Send message");
    await text("Synthetic streaming answer 1");
    s = await state();
    clean(s);
    calls = sessionCalls(s);
    assert.equal(calls.length, 1);
    checkInitial(calls[0]);
    assert.equal(calls[0].agent, "claude");
    const claudeId = calls[0].sessionId;
    await type("Second queued fixture request");
    await ariaClick("Queue message");
    await text("Queued next message");
    s = await state();
    clean(s);
    assert.equal(sessionCalls(s).length, 1);
    assert.equal(steerCalls(s).length, 0);
    await event("done");
    await text("Synthetic streaming answer 2");
    s = await state();
    clean(s);
    calls = sessionCalls(s);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].sessionId, claudeId);
    assert.equal(calls[1].resume, true);
    assert.ok(calls[1].userPrompt.includes("Second queued fixture request"));
    assert.ok(!calls[1].userPrompt.includes("First queued fixture request"));
    await event("done");
    await until(
      async () =>
        records(await state()).some(
          (r) =>
            r.id === claudeId &&
            r.turns.length === 2 &&
            r.turns.every((t) => t.status === "done") &&
            !r.running,
        ),
      "actual queued-turn persistence",
    );
    s = await state();
    clean(s);
    saved = records(s).find((r) => r.id === claudeId);
    assert.deepEqual(
      saved.turns.map((t) => t.prompt),
      ["First queued fixture request", "Second queued fixture request"],
    );
    evidence(
      "GE-AI-006",
      "non-codex-queue-dispatches-once-after-first-terminal",
      "dark",
    );

    // Code attachment rejection and file-reference suggestions respect local
    // user AI exclusion patterns, including names and bytes.
    await open("excluded", "dark");
    await type("@src/");
    await until(
      () =>
        evaluate(
          '!!document.querySelector(\'[role="listbox"][aria-label="Tracked repository files"] [role="option"]\')',
        ),
      "tracked file suggestions",
    );
    assert.ok((await state()).text.includes(publicPath));
    assert.ok(
      !(await evaluate(
        `[...document.querySelectorAll('[role="listbox"] [role="option"]')].some(x=>x.innerText.includes(${JSON.stringify(privatePath)})||x.innerText.includes(".env.fixture"))`,
      )),
    );
    await click(option(publicPath), "permitted tracked file suggestion");
    assert.equal((await state()).composer, "@" + publicPath + " ");
    await click(
      `[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Changes")&&b.getClientRects().length)`,
      "Changes for excluded file",
    );
    await selectFile(privatePath);
    await ariaClick("Attach current file");
    await until(
      () =>
        evaluate(
          `!!document.querySelector('button[aria-label="Remove ${privatePath}"]')`,
        ),
      "actual attached excluded file",
    );
    await ariaClick("Send message");
    await text(
      "An attachment is excluded from AI context. Remove it before sending again.",
    );
    s = await state();
    clean(s);
    assert.equal(sessionCalls(s).length, 0);
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "git_filter_ai_ignored" &&
          r.paths.includes(privatePath) &&
          r.exclude.includes("src/private/**"),
      ),
    );
    evidence(
      "GE-AI-005",
      "tracked-suggestions-and-explicit-attachment-exclusion-refuse-leak",
      "dark",
    );

    // Unsupported live-steering remains a draft, not a second session nor
    // accidental queue. A subsequent normal send can resume the existing id.
    await open("unsupported");
    await type("Initial unsupported turn");
    await ariaClick("Send message");
    await text("Synthetic streaming answer 1");
    s = await state();
    clean(s);
    calls = sessionCalls(s);
    const unsupportedId = calls[0].sessionId;
    await event("unsupported");
    await type("Preserved follow-up");
    await text(
      "This Codex turn cannot receive live follow-ups. You can send your draft after it finishes.",
    );
    s = await state();
    assert.equal(s.composer, "Preserved follow-up");
    assert.equal(sessionCalls(s).length, 1);
    assert.equal(steerCalls(s).length, 0);
    assert.ok(
      s.buttons.some(
        (b) =>
          b.aria === "Send message" &&
          b.visible &&
          (b.disabled || b.ariaDisabled === "true"),
      ),
    );
    await event("done");
    await text("Synthetic streaming answer 1 · completed");
    assert.equal((await state()).composer, "Preserved follow-up");
    await ariaClick("Send message");
    await text("Synthetic streaming answer 2");
    s = await state();
    clean(s);
    calls = sessionCalls(s);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].sessionId, unsupportedId);
    assert.equal(calls[1].nativeSessionId, nativeId);
    assert.equal(calls[1].resume, true);
    assert.ok(calls[1].userPrompt.includes("Preserved follow-up"));
    await event("done");
    await until(
      async () =>
        records(await state()).some(
          (r) =>
            r.id === unsupportedId &&
            r.turns.length === 2 &&
            r.turns.every((t) => t.status === "done") &&
            !r.running,
        ),
      "saved unsupported fallback",
    );
    evidence(
      "GE-AI-006",
      "unsupported-live-steering-keeps-draft-until-normal-resume",
      "light",
    );
    // Hostile MR data is rendered by the actual Conversation and Chat components.
    await open("security");
    await until(
      () =>
        evaluate(
          `!!document.querySelector('section[aria-label^="Notifications"][data-react-aria-top-layer]')`,
        ),
      "mounted real notification host",
    );
    const hostileTitle =
      '<script>document.documentElement.dataset.fixtureExecuted="1"</script>';
    await text(hostileTitle);
    const description =
      'section.conversation-description[aria-label="Description"]';
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(description)})?.innerText.includes("Synthetic hostile MR description")`,
        ),
      "actual hostile text description",
    );
    const beforeHostile = await state();
    assert.equal(
      await evaluate(
        `!!document.querySelector(${JSON.stringify(description)}+" script, "+${JSON.stringify(description)}+" form, "+${JSON.stringify(description)}+" iframe, "+${JSON.stringify(description)}+" [onclick]")`,
      ),
      false,
    );
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureExecuted"),
      undefined,
    );
    for (const label of ["Script URL", "Authority link", "Inline event"]) {
      const locator = `[...document.querySelectorAll(${JSON.stringify(description)}+" a, "+${JSON.stringify(description)}+" span")].find(x=>x.textContent.trim()===${JSON.stringify(label)}&&x.getClientRects().length)`;
      assert.equal(
        await evaluate(`!!(${locator})`),
        true,
        "expected actual hostile label: " + label,
      );
      if (label === "Script URL")
        assert.equal(
          await evaluate(`(${locator}).hasAttribute("href")`),
          false,
          "executable URL not stripped",
        );
      const beforeNetwork = externalRequests.length;
      await click(locator, label);
      assert.equal(
        await evaluate("location.href"),
        fixture + "?scenario=security&theme=light",
      );
      assert.equal(
        await evaluate("document.documentElement.dataset.fixtureExecuted"),
        undefined,
      );
      assert.equal(
        externalRequests.length,
        beforeNetwork,
        "hostile click attempted external network",
      );
    }
    const afterHostile = await state();
    clean(afterHostile);
    assert.equal(sessionCalls(afterHostile).length, 0);
    assert.equal(
      await evaluate("location.search"),
      "?scenario=security&theme=light",
    );
    assert.deepEqual(
      afterHostile.trace
        .slice(beforeHostile.trace.length)
        .filter(
          (x) =>
            /open|write|post|comment|approve|merge|agent_session/i.test(
              x.command,
            ) && !/^plugin:store\|/.test(x.command),
        ),
      [],
    );
    evidence(
      "GE-SEC-001",
      "actual-mr-description-and-title-hostile-text-inert",
      "light",
    );

    await click(
      `[...document.querySelectorAll("button")].find(b=>b.innerText.trim().startsWith("Changes")&&b.getClientRects().length)`,
      "Security Changes",
    );
    await selectFile(privatePath);
    await type("Test synthetic reference boundaries");
    await ariaClick("Send message");
    await text("Synthetic streaming answer 1");
    await event("security-done");
    await until(
      async () =>
        records(await state()).some(
          (r) =>
            r.turns.length === 1 && r.turns[0].status === "done" && !r.running,
        ),
      "settled security response",
    );
    const invalidRefs = [
      "../outside.ts",
      "%2e%2e/outside.ts",
      "/fixture/mr-chat-other/outside.ts",
      "/fixture/mr-chat/../outside.ts",
      "src/navigation/resolve.ts:0",
    ];
    const refusal =
      "Use a path inside this repository and a positive line number.";
    const linkFor = (ref) =>
      `[...document.querySelectorAll('code[data-gd-file][role="button"]')].find(x=>x.textContent.trim()===${JSON.stringify(ref)}&&x.getClientRects().length)`;
    const selectedPath = (path) =>
      evaluate(
        `(()=>{const x=[...document.querySelectorAll('[data-diff-file-path]')].find(x=>x.dataset.diffFilePath===${JSON.stringify(path)}&&!x.closest('[hidden],[inert]')&&x.getClientRects().length);return !!x&&x.dataset.diffHeadSha==="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"&&x.dataset.diffContextPending!=="true"})()`,
      );
    for (const ref of invalidRefs) {
      // Toasts may remain while the real pointer is hovering the notification
      // area. Observe a newly emitted DOM node rather than waiting for timeout.
      await evaluate(
        `window.__fixtureSeenRefusalNodes=new WeakSet([...document.querySelectorAll('[data-sonner-toast]')]);true`,
      );
      const before = await state();
      clean(before);
      assert.ok(await selectedPath(privatePath));
      await click(linkFor(ref), ref);
      await until(
        () =>
          evaluate(
            `[...document.querySelectorAll('[data-sonner-toast][data-mounted="true"]')].some(n=>!window.__fixtureSeenRefusalNodes.has(n)&&n.textContent.includes(${JSON.stringify(refusal)}))`,
          ),
        "fresh actual refusal toast: " + ref,
      );
      const after = await state();
      clean(after);
      assert.ok(await selectedPath(privatePath));
      assert.equal(sessionCalls(after).length, 1);
      assert.deepEqual(
        after.trace
          .slice(before.trace.length)
          .filter(
            (x) =>
              /git_pr_snapshot|open|forge_|agent_session|clipboard|write/i.test(
                x.command,
              ) && !/^plugin:store\|/.test(x.command),
          ),
        [],
        "Refused link caused a native boundary crossing: " + ref,
      );
    }
    await click(linkFor("src/navigation/resolve.ts:2"), "valid control");
    await until(
      () => selectedPath(publicPath),
      "valid control lands exact head",
    );
    await until(
      () =>
        evaluate(
          `(()=>{const el=document.activeElement;return el?.dataset.diffFilePath===${JSON.stringify(publicPath)}&&!!el.querySelector('[data-line-new-num="2"],.diff-line-new-num [data-line-num="2"]')})()`,
        ),
      "valid line-two navigation focus",
    );
    clean(await state());
    evidence(
      "GE-SEC-001",
      "actual-mr-chat-traversal-and-outside-checkout-refused-no-read",
      "light",
    );
    console.log("MR Chat renderer journey passed");
  } catch (e) {
    console.error(JSON.stringify(await state(), null, 2));
    if (process.env.GE_MR_CHAT_FAILURE_SCREENSHOT) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        process.env.GE_MR_CHAT_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    }
    throw e;
  }
} finally {
  socket?.close();
  // Chromium may continue flushing the temporary profile after SIGTERM.
  // Wait for the actual child process rather than racing its profile cleanup.
  if (
    chrome &&
    chrome.exitCode === null &&
    chrome.signalCode === null &&
    chrome.pid
  ) {
    const exited = new Promise((resolve) => chrome.once("close", resolve));
    chrome.kill();
    const watchdog = setTimeout(() => chrome.kill("SIGKILL"), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(watchdog);
    }
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
