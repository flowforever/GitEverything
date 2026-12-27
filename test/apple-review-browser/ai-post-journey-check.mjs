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

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-ai-review-post-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_AI_POST_FIXTURE_DIST;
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
  if (process.env.GE_AI_POST_REUSE === "1") {
    assert.ok(savedDist, "GE_AI_POST_REUSE needs GE_AI_POST_FIXTURE_DIST");
    await readFile(
      path.join(dist, "test/apple-review-browser/ai-post-journey-fixture.html"),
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
            "test/apple-review-browser/ai-post-journey-fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved AI post fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/ai-post-journey-fixture.html`;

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
  async function state() {
    return evaluate(`(() => ({
      trace: JSON.parse(document.documentElement?.dataset.fixtureTrace ?? "[]"),
      violation: document.documentElement?.dataset.fixtureViolation,
      text: document.body?.innerText ?? "",
      buttons: [...document.querySelectorAll("button")].map(x=>({text:x.innerText,aria:x.getAttribute("aria-label"),disabled:x.disabled,visible:!!x.getClientRects().length})),
      records: JSON.parse(sessionStorage.getItem("ge-ai-post-fixture:"+new URLSearchParams(location.search).get("scenario")+":pr-reviews.json")??"{}"),
    }))()`);
  }
  // Native browser input, not programmatic DOM click or component state writes.
  async function click(expression, label) {
    const coords = await until(
      () =>
        evaluate(`(() => {
      const el = ${expression};
      if(!el || el.disabled || el.getAttribute("aria-disabled")==="true") return null;
      el.scrollIntoView({block:"center",inline:"center"});
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width && r.height && el.contains(document.elementFromPoint(x,y)) ? {x,y}:null;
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
    `[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===${JSON.stringify(name)} && !!b.getClientRects().length)`;
  const containsButton = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.innerText.includes(${JSON.stringify(name)}) && !!b.getClientRects().length)`;
  const skillButton = (name) =>
    `[...document.querySelectorAll(".review-center-quick .review-center-row")].find(row=>row.innerText.includes(${JSON.stringify(name)}))?.querySelector("button")`;
  async function open(scenario, theme = "light", revision = "old") {
    const url =
      fixture +
      "?scenario=" +
      scenario +
      "&theme=" +
      theme +
      "&revision=" +
      revision;
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && document.documentElement?.dataset.fixtureReady==="true" && !!document.querySelector(".review-conversation-content")`,
        ),
      "real MR Conversation",
      30000,
    );
    await click(button("Review"), "Review tab");
    await until(
      () => evaluate('!!document.querySelector(".review-center-quick")'),
      "real MR Review",
    );
  }
  const provider = (rows) =>
    rows.filter((row) => row.command === "agent_review");
  const clean = (s) =>
    assert.equal(
      s.violation,
      undefined,
      "Unexpected fixture scope: " + s.violation,
    );
  const persisted = (s) => s.records["/fixture/ai-review/.git"] ?? [];
  const hasText = (text) =>
    until(
      () =>
        evaluate(`document.body?.innerText.includes(${JSON.stringify(text)})`),
      text,
    );
  const terminal = (type) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-provider-terminal",{detail:${JSON.stringify(type)}}))`,
    );
  const fixtureFinding = "Actual streamed fixture finding";
  const drafts = () =>
    evaluate(
      `JSON.parse(sessionStorage.getItem("ge-ai-post-fixture:"+new URLSearchParams(location.search).get("scenario")+":pr-review-drafts.json")??"{}")["/fixture/ai-review/.git"]?.["origin#42"]??[]`,
    );
  const writes = async () =>
    (await state()).trace.filter(
      (r) =>
        r.command === "forge_pr_review_submit" ||
        r.command === "forge_pr_comment",
    );
  const postTerminal = () =>
    evaluate(
      'window.dispatchEvent(new CustomEvent("fixture-post-terminal",{detail:"done"}))',
    );
  const dialogButton = (name) =>
    `[...document.querySelectorAll('[role="dialog"] button')].find(b=>b.innerText.trim()===${JSON.stringify(name)}&&!!b.getClientRects().length)`;
  const dialogText = () =>
    evaluate("document.querySelector('[role=\"dialog\"]')?.innerText");
  const waitDialog = (text) =>
    until(async () => ((await dialogText()) ?? "").includes(text), text);
  const closed = () =>
    until(
      () => evaluate("!document.querySelector('[role=\"dialog\"]')"),
      "confirmation closed",
    );
  const records = () => state().then(persisted);
  const expectedRefs = {
    baseSha: "b".repeat(40),
    startSha: "c".repeat(40),
    headSha: "a".repeat(40),
  };
  const runReview = async (scenario) => {
    await open(scenario);
    await click(skillButton("security-review"), "run installed review skill");
    await hasText("Synthetic partial review text");
    assert.equal((await writes()).length, 0);
    await terminal("done");
    await hasText(fixtureFinding);
    const record = await until(
      async () =>
        (await records()).find((r) => r.text.includes(fixtureFinding)),
      "private completed review",
    );
    assert.equal(record.headSha, expectedRefs.headSha);
    assert.equal(record.postedAt, undefined);
    assert.equal((await writes()).length, 0);
    assert.equal((await drafts()).length, 0);
    return record;
  };
  const addFinding = async (record) => {
    await click(containsButton(fixtureFinding), "open verified finding");
    await until(
      () =>
        evaluate(
          'document.body.innerText.includes("Verified location · AI finding")',
        ),
      "verified finding inline",
    );
    await click(button("Add review draft"), "add private finding draft");
    await hasText("Draft added");
    const draft = await until(
      async () => (await drafts())[0],
      "persisted private review draft",
    );
    assert.equal((await drafts()).length, 1);
    assert.equal(draft.path, "src/navigation/resolve.ts");
    assert.equal(draft.line, 2);
    assert.equal(draft.side, "new");
    assert.deepEqual(draft.aiReviewAnchor, {
      headSha: expectedRefs.headSha,
      comparisonKey: record.workbench.comparisonKey,
      recordId: record.id,
      findingId: "1",
    });
    assert.match(draft.body, /Actual streamed fixture finding/);
    assert.equal((await writes()).length, 0);
    return draft;
  };
  const submitDialog = async () => {
    await click(button("Submit review…"), "open review submit dialog");
    await waitDialog("Submit review");
  };
  try {
    const record = await runReview("skills");
    const draft = await addFinding(record);
    await hasText("1 pending comment");
    assert.equal(await evaluate(`(${button("Draft added")})?.disabled`), true);
    await submitDialog();
    assert.match(await dialogText(), /1 pending comment/);
    await click(dialogButton("Cancel"), "cancel explicit review submission");
    await closed();
    assert.equal((await writes()).length, 0);
    assert.deepEqual(await drafts(), [draft]);
    await open("skills");
    await click(containsButton("Changes"), "Changes after renderer reload");
    await hasText("1 pending comment");
    assert.deepEqual(await drafts(), [draft]);
    assert.equal((await writes()).length, 0);
    assert.equal((await records())[0].postedAt, undefined);
    clean(await state());
    evidence(
      "GE-AI-004",
      "actual-finding-private-draft-persistence-dedup-and-submit-cancel",
      "light",
    );

    await submitDialog();
    await click(
      dialogButton("Submit review"),
      "explicitly submit one pending comment",
    );
    const batch = await until(
      async () => (await writes())[0],
      "exact Forge review submit",
    );
    assert.deepEqual(batch, {
      command: "forge_pr_review_submit",
      repoPath: "/fixture/ai-review",
      number: 42,
      verdict: "comment",
      summary: null,
      comments: [
        {
          path: draft.path,
          line: draft.line,
          side: draft.side,
          body: draft.body,
          aiReviewExpectedRefs: expectedRefs,
        },
      ],
      lens: "origin",
    });
    assert.deepEqual(await drafts(), [draft]);
    await until(
      () =>
        evaluate(
          `(()=>{const b=${dialogButton("Submit review")};return !!b&&(b.disabled||b.getAttribute("aria-disabled")==="true")})()`,
        ),
      "in-flight submit disabled",
    );
    // Native input on the disabled control cannot send a second review.
    const xy = await evaluate(
      `(()=>{const r=(${dialogButton("Submit review")}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
    );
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
    assert.equal((await writes()).length, 1);
    await postTerminal();
    await closed();
    await until(
      async () => (await drafts()).length === 0,
      "local pending draft cleared only after acceptance",
    );
    assert.equal((await writes()).length, 1);
    clean(await state());
    evidence(
      "GE-AI-004",
      "explicit-positional-review-submits-once-exact-mr-lens-refs-after-ack",
      "light",
    );

    const staleRecord = await runReview("stale-draft");
    const staleDraft = await addFinding(staleRecord);
    await open("stale-draft", "dark", "new");
    assert.equal(
      await evaluate('document.documentElement.classList.contains("dark")'),
      true,
    );
    await click(containsButton("Changes"), "Changes with revised head");
    await hasText("1 pending comment");
    assert.deepEqual(await drafts(), [staleDraft]);
    await submitDialog();
    await waitDialog("An AI finding draft belongs to an older comparison.");
    assert.equal(
      await evaluate(
        `(()=>{const b=${dialogButton("Submit review")};return !!b&&(b.disabled||b.getAttribute("aria-disabled")==="true")})()`,
      ),
      true,
    );
    assert.equal((await writes()).length, 0);
    await click(dialogButton("Cancel"), "cancel stale submit");
    await closed();
    await click(button("Discard"), "open local discard");
    await waitDialog("Discard pending review?");
    await click(dialogButton("Cancel"), "cancel local discard");
    await closed();
    assert.deepEqual(await drafts(), [staleDraft]);
    await click(button("Discard"), "open discard again");
    await click(
      dialogButton("Discard review"),
      "explicitly discard stale private draft",
    );
    await closed();
    await until(async () => (await drafts()).length === 0, "local discard");
    assert.equal((await writes()).length, 0);
    clean(await state());
    evidence(
      "GE-AI-004",
      "revised-head-refuses-stale-finding-submit-private-discard-confirmed",
      "dark",
    );

    const whole = await runReview("whole-comment");
    await click(button("Open original result"), "show private original review");
    await click(
      button("Post as comment"),
      "request explicit whole review post",
    );
    await waitDialog("Post review with live references?");
    assert.match(await dialogText(), /!77/);
    assert.equal((await writes()).length, 0);
    await click(dialogButton("Cancel"), "cancel warned review post");
    await closed();
    assert.equal((await writes()).length, 0);
    assert.equal((await records())[0].postedAt, undefined);
    await click(button("Post as comment"), "request whole review post again");
    await waitDialog("Post review with live references?");
    await click(dialogButton("Post anyway"), "confirm synthetic Forge comment");
    const comment = await until(
      async () => (await writes())[0],
      "actual whole review comment IPC",
    );
    assert.equal(comment.command, "forge_pr_comment");
    assert.equal(comment.repoPath, "/fixture/ai-review");
    assert.equal(comment.number, 42);
    assert.equal(comment.lens, "origin");
    assert.equal(comment.asBot, true);
    assert.equal(comment.attachments, null);
    assert.ok(comment.body.includes(whole.text));
    assert.equal((await records())[0].postedAt, undefined);
    await postTerminal();
    await until(
      async () => Number.isFinite((await records())[0]?.postedAt),
      "private original gets posted receipt after acceptance",
    );
    assert.equal((await writes()).length, 1);
    await click(
      button("Conversation"),
      "see accepted comment in real Conversation",
    );
    await hasText("fixture-review-bot");
    await hasText(fixtureFinding);
    await click(button("Review"), "reopen review history");
    await click(
      button("Previous reviews (1)"),
      "expand actual saved review history",
    );
    await click(
      `document.querySelector('button[data-row="'+${JSON.stringify(whole.id)}+'"]')`,
      "open exact posted record row",
    );
    await until(
      () => evaluate(`!!(${button("Post again")})`),
      "posted result repeat gate",
    );
    await click(button("Post again"), "attempt duplicate post");
    await waitDialog("Post this review again?");
    assert.match(await dialogText(), /adds a second comment/);
    await click(dialogButton("Cancel"), "cancel duplicate post");
    await closed();
    assert.equal((await writes()).length, 1);
    assert.equal((await records())[0].id, whole.id);
    clean(await state());
    evidence(
      "GE-AI-004",
      "whole-review-warning-cancel-confirm-exact-bot-comment-once-stamped-repeat-refused",
      "light",
    );
    console.log("AI private review posting renderer journey passed");
  } catch (e) {
    console.error(JSON.stringify(await state(), null, 2));
    console.error("private drafts", JSON.stringify(await drafts(), null, 2));
    if (process.env.GE_AI_POST_FAILURE_SCREENSHOT) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        process.env.GE_AI_POST_FAILURE_SCREENSHOT,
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
