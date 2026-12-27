// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { once } from "node:events";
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

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-ai-review-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_AI_REVIEW_FIXTURE_DIST;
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
  if (process.env.GE_AI_REVIEW_REUSE === "1") {
    assert.ok(savedDist, "GE_AI_REVIEW_REUSE needs GE_AI_REVIEW_FIXTURE_DIST");
    await readFile(
      path.join(dist, "test/apple-review-browser/ai-journey-fixture.html"),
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
            "test/apple-review-browser/ai-journey-fixture.html",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/ai-journey-fixture.html`;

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
      records: JSON.parse(sessionStorage.getItem("ge-ai-fixture:"+new URLSearchParams(location.search).get("scenario")+":pr-reviews.json")??"{}"),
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
  try {
    await open("skills");
    await hasText("security-review");
    assert.ok(
      await evaluate(
        `[...document.querySelectorAll(".review-center-quick .review-center-row")][0]?.innerText.includes("code-review")`,
      ),
      "project skill is initially first",
    );
    assert.ok((await state()).text.includes("code-review"));
    assert.ok(!(await state()).text.includes("not-a-skill"));
    assert.equal(
      provider((await state()).trace).length,
      0,
      "Review must not run on opening",
    );
    await click(skillButton("security-review"), "global installed skill");
    await hasText("Synthetic partial review text");
    let s = await state();
    clean(s);
    let run = provider(s.trace);
    assert.equal(run.length, 1);
    assert.ok(
      run[0].systemPrompt.includes('use the installed "security-review" skill'),
    );
    assert.ok(run[0].userPrompt.includes("targetSnapshot"));
    assert.equal(run[0].repoPath, "/fixture/ai-review-pinned");
    assert.equal(run[0].repoAware, true);
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "git_review_worktree" &&
          r.sha === "a".repeat(40) &&
          r.forceIsolated === true,
      ),
    );
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "read_agent_commands" &&
          r.repoPath === "/fixture/ai-review-pinned" &&
          r.agent === "codex",
      ),
    );
    assert.equal(persisted(s).length, 0);
    // Change MR sections while the provider is still in-flight. The actual run
    // must remain owned by the same review, without restarting.
    await click(button("Conversation"), "Conversation while streaming");
    await until(
      () =>
        evaluate(
          '!!document.querySelector(".review-conversation-content") && !document.querySelector(".review-center-quick")',
        ),
      "Conversation content and Review unmount",
    );
    await click(button("Review"), "Review again");
    await hasText("Synthetic partial review text");
    assert.equal(provider((await state()).trace).length, 1);
    await terminal("done");
    await hasText(fixtureFinding);
    await until(
      async () =>
        persisted(await state()).some((r) => r.text.includes(fixtureFinding)),
      "actual saved result",
    );
    s = await state();
    clean(s);
    const record = persisted(s).find((r) => r.text.includes(fixtureFinding));
    assert.equal(record.ref, "42");
    assert.equal(record.lens, "origin");
    assert.equal(record.headSha, "a".repeat(40));
    const comparison = {
      headSha: "a".repeat(40),
      targetBranch: "master",
      refs: {
        baseSha: "b".repeat(40),
        startSha: "c".repeat(40),
        headSha: "a".repeat(40),
      },
    };
    assert.deepEqual(JSON.parse(record.workbench.comparisonKey), comparison);
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "forge_pr_diff" &&
          JSON.stringify(r.expectedComparison) === JSON.stringify(comparison),
      ),
    );
    assert.deepEqual(record.workbench.focus, {
      kind: "skill",
      name: "security-review",
      scope: "global",
    });
    assert.equal(record.postedAt, undefined);
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "git_remove_worktree" &&
          r.worktreePath === "/fixture/ai-review-pinned",
      ),
    );
    await until(
      () =>
        evaluate(
          `[...document.querySelectorAll(".review-center-quick .review-center-row")][0]?.innerText.includes("security-review")`,
        ),
      "recent skill sorted first",
    );
    evidence(
      "GE-AI-002",
      "stream-owner-survives-mr-section-switch-and-saves",
      "light",
    );
    const previousBoot = await evaluate("performance.timeOrigin");
    await send("Page.reload");
    await until(
      () =>
        evaluate(
          `performance.timeOrigin!==${previousBoot} && document.documentElement?.dataset.fixtureReady==="true" && !!document.querySelector(".review-conversation-content")`,
        ),
      "reload MR",
    );
    await click(button("Review"), "Review after reload");
    await hasText(fixtureFinding);
    s = await state();
    clean(s);
    assert.equal(provider(s.trace).length, 0, "Reload must not rerun review");
    assert.equal(persisted(s)[0].id, record.id);
    assert.ok(
      await evaluate(
        `[...document.querySelectorAll(".review-center-quick .review-center-row")][0]?.innerText.includes("security-review")`,
      ),
      "recent skill persisted",
    );
    await click(containsButton(fixtureFinding), "Open exact finding");
    await until(
      () =>
        evaluate(
          `document.querySelector("[data-mr-review-scroller]")?.innerText.includes("targetSnapshot")`,
        ),
      "actual Changes target",
    );
    // Actual visible file plus line on head side, not matching seeded text in Review.
    await until(
      () =>
        evaluate(`(() => {
      const file = document.querySelector('[data-diff-file-path="src/navigation/resolve.ts"]');
      const unified = file?.querySelector('[data-line-new-num="2"]')?.closest("tr");
      const split = file?.querySelector('.diff-line-new-num [data-line-num="2"]')?.closest("tr");
      const code = unified?.querySelector(".diff-line-content") ?? split?.querySelector(".diff-line-new-content");
      return !!code && code.innerText.includes("targetSnapshot") &&
        document.body.innerText.includes("Verified location · AI finding") &&
        document.body.innerText.includes("AI Review · 1 verified finding locations");
    })()`),
      "finding exact changed head line and verified annotation",
    );
    evidence(
      "GE-AI-003",
      "reloaded-current-finding-opens-exact-changes-head-line",
      "light",
    );

    // Re-check through the inline finding's real button. This is a distinct
    // private session/receipt, scoped to this exact comparison and patch.
    await click(button("Re-check finding"), "inline finding recheck");
    await until(
      async () => provider((await state()).trace).length === 1,
      "actual recheck provider call",
    );
    s = await state();
    clean(s);
    run = provider(s.trace);
    assert.ok(
      run[0].systemPrompt.startsWith(
        "Recheck only the selected private AI finding",
      ),
    );
    assert.equal(run[0].repoAware, false);
    const recheck = JSON.parse(run[0].userPrompt);
    assert.deepEqual(recheck.comparison, {
      headSha: record.headSha,
      comparisonKey: record.workbench.comparisonKey,
    });
    assert.equal(recheck.finding.id, "1");
    assert.equal(recheck.finding.path, "src/navigation/resolve.ts");
    assert.equal(recheck.finding.line, 2);
    assert.equal(recheck.finding.side, "new");
    assert.ok(recheck.patch.includes("+const workspace = targetSnapshot;"));
    assert.equal(recheck.truncated, false);
    await terminal("done");
    await hasText(
      "Synthetic private recheck: the finding is supported by the supplied patch.",
    );
    await until(
      async () => persisted(await state())[0]?.findingRechecks?.length === 1,
      "saved distinct recheck receipt",
    );
    s = await state();
    clean(s);
    const checkedRecord = persisted(s)[0];
    assert.equal(checkedRecord.id, record.id);
    assert.equal(checkedRecord.text, record.text);
    assert.equal(checkedRecord.postedAt, undefined);
    const receipt = checkedRecord.findingRechecks[0];
    assert.notEqual(receipt.id, record.id);
    assert.equal(receipt.findingId, "1");
    assert.equal(receipt.headSha, record.headSha);
    assert.equal(receipt.comparisonKey, record.workbench.comparisonKey);
    assert.equal(receipt.coverage, "single-file");
    evidence(
      "GE-AI-003",
      "actual-inline-recheck-private-receipt-exact-comparison",
      "light",
    );

    // Re-run the recently used skill from the same real control after reload.
    await click(button("Review"), "Review after opening finding");
    await click(skillButton("security-review"), "recent installed skill rerun");
    await hasText("Synthetic partial review text");
    s = await state();
    clean(s);
    run = provider(s.trace);
    assert.equal(run.length, 2);
    assert.ok(
      run[1].systemPrompt.includes('use the installed "security-review" skill'),
    );
    await click(button("Cancel"), "Cancel recent skill rerun");
    await until(
      async () =>
        (await state()).trace.some(
          (r) =>
            r.command === "agent_review_cancel" &&
            r.reviewId === run[1].reviewId,
        ),
      "recent skill cancellation",
    );
    await until(
      async () =>
        (await state()).trace.some(
          (r) =>
            r.command === "git_remove_worktree" &&
            r.worktreePath === "/fixture/ai-review-pinned",
        ) &&
        (await state()).trace.filter((r) => r.command === "git_remove_worktree")
          .length === 2,
      "recent skill cleanup",
    );
    assert.equal(persisted(await state()).length, 1);
    evidence(
      "GE-AI-001",
      "actual-global-skill-run-recent-order-exact-head",
      "light",
    );

    // Reload the same MR with a different server-provided revision. Keep the
    // historic result visible, but do not permit it to navigate today's diff.
    await open("skills", "light", "new");
    await hasText("Older revision");
    await hasText("Location not verified in current comparison");
    s = await state();
    clean(s);
    assert.equal(provider(s.trace).length, 0);
    assert.equal(persisted(s)[0].headSha, "a".repeat(40));
    assert.ok(
      await evaluate(
        `[...document.querySelectorAll(".review-finding-link")].find(b=>b.innerText.includes("Actual streamed fixture finding"))?.disabled===true`,
      ),
    );
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "forge_pr_diff" &&
          r.expectedComparison?.headSha === "d".repeat(40),
      ),
    );
    evidence(
      "GE-AI-002",
      "older-revision-result-remains-visible-navigation-refused",
      "light",
    );

    await open("prompt", "dark");
    await hasText("No installed skills were found for this provider.");
    assert.equal(provider((await state()).trace).length, 0);
    await click(button("From this MR"), "local MR suggestion");
    assert.equal(
      provider((await state()).trace).length,
      0,
      "MR suggestion is local",
    );
    await click(button("Edit"), "Edit suggestion");
    await click(
      'document.querySelector("textarea[aria-label=\\\"Review focus\\\"]")',
      "Review focus",
    );
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "a",
      code: "KeyA",
      modifiers: 2,
      windowsVirtualKeyCode: 65,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "a",
      code: "KeyA",
      modifiers: 2,
      windowsVirtualKeyCode: 65,
    });
    await send("Input.insertText", {
      text: "Check exact synthetic regression",
    });
    await click(button("Save"), "Save local prompt");
    await click(button("Run prompt"), "Explicit prompt run");
    await hasText("Synthetic partial review text");
    s = await state();
    clean(s);
    run = provider(s.trace);
    assert.equal(run.length, 1);
    assert.ok(
      run[0].systemPrompt.includes(
        "Review focus explicitly selected by the user:\nCheck exact synthetic regression",
      ),
    );
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "git_review_worktree" &&
          r.forceIsolated === true &&
          r.sha === "a".repeat(40),
      ),
    );
    await click(button("Cancel"), "Cancel actual running prompt");
    await until(
      async () =>
        (await state()).trace.some(
          (r) =>
            r.command === "agent_review_cancel" &&
            r.reviewId === run[0].reviewId,
        ),
      "exact cancelled review",
    );
    await until(
      async () =>
        (await state()).trace.some(
          (r) =>
            r.command === "git_remove_worktree" &&
            r.worktreePath === "/fixture/ai-review-pinned",
        ),
      "cancel workspace released",
    );
    s = await state();
    clean(s);
    assert.equal(
      persisted(s).length,
      0,
      "Cancelled result must not be recorded as completed",
    );
    evidence(
      "GE-AI-001",
      "no-skill-local-mr-prompt-edit-save-deliberate-run",
      "dark",
    );
    evidence(
      "GE-AI-002",
      "cancel-exact-active-run-releases-pinned-checkout",
      "dark",
    );

    await open("failed", "light");
    await hasText("No installed skills were found for this provider.");
    await click(button("Run prompt"), "Run prompt for provider failure");
    await hasText("Synthetic partial review text");
    await terminal("failed");
    await hasText("Synthetic provider failed");
    await until(
      async () =>
        persisted(await state()).some(
          (r) =>
            r.phase === "error" &&
            r.text.includes("Synthetic partial review text"),
        ),
      "saved failed partial",
    );
    s = await state();
    clean(s);
    assert.ok(
      persisted(s).every(
        (r) => r.phase === "error" && r.postedAt === undefined,
      ),
    );
    const failedBoot = await evaluate("performance.timeOrigin");
    await send("Page.reload");
    await until(
      () =>
        evaluate(
          `performance.timeOrigin!==${failedBoot} && document.documentElement?.dataset.fixtureReady==="true" && !!document.querySelector(".review-conversation-content")`,
        ),
      "failed reload MR",
    );
    await click(button("Review"), "Review after failed reload");
    await hasText("partial output kept");
    await hasText("Synthetic partial review text");
    s = await state();
    clean(s);
    assert.equal(provider(s.trace).length, 0);
    assert.ok(persisted(s).every((r) => r.phase === "error"));
    assert.ok(!s.text.includes(fixtureFinding));
    evidence(
      "GE-AI-002",
      "provider-failure-keeps-private-partial-not-completed-after-reload",
      "light",
    );
    // Explicit AI suggestion uses MR metadata only and does not publish or
    // create a completed review. The user can retain the generated checklist.
    await open("generated", "dark");
    await hasText("No installed skills were found for this provider.");
    assert.equal(provider((await state()).trace).length, 0);
    await click(button("Generate prompt with AI"), "AI-generated checklist");
    await until(
      async () => provider((await state()).trace).length === 1,
      "actual suggestion provider call",
    );
    s = await state();
    clean(s);
    run = provider(s.trace);
    assert.ok(
      run[0].systemPrompt.startsWith(
        "Create a concise editable code-review checklist",
      ),
    );
    assert.equal(run[0].repoAware, false);
    const metadata = JSON.parse(run[0].userPrompt);
    assert.equal(metadata.revision, "a".repeat(40));
    assert.equal(metadata.title, "Resolve package sources");
    assert.deepEqual(metadata.changedFiles, [
      { path: "src/navigation/resolve.ts", added: 1, deleted: 1 },
    ]);
    assert.ok(!run[0].userPrompt.includes("targetSnapshot"));
    await terminal("done");
    await until(
      () =>
        evaluate(
          `document.querySelector('textarea[aria-label="Review focus"]')?.value==="Synthetic generated checklist"`,
        ),
      "actual editable AI suggestion",
    );
    s = await state();
    clean(s);
    assert.equal(provider(s.trace).length, 1);
    assert.equal(persisted(s).length, 0);
    evidence(
      "GE-AI-001",
      "explicit-ai-suggestion-metadata-only-editable-no-review",
      "dark",
    );

    // A skill discovered in the live checkout may be absent at the pinned
    // revision. Refuse instead of falling back to the live checkout or running
    // with the wrong scope.
    await open("missing-skill");
    await hasText("security-review");
    await click(
      skillButton("security-review"),
      "Unavailable at exact checkout",
    );
    await hasText(
      "The selected skill is unavailable in the exact review checkout.",
    );
    s = await state();
    clean(s);
    assert.equal(provider(s.trace).length, 0);
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "read_agent_commands" &&
          r.repoPath === "/fixture/ai-review-pinned" &&
          r.agent === "codex",
      ),
    );
    assert.ok(
      s.trace.some(
        (r) =>
          r.command === "git_remove_worktree" &&
          r.worktreePath === "/fixture/ai-review-pinned",
      ),
    );
    assert.equal(persisted(s).length, 0);
    evidence(
      "GE-AI-001",
      "discovered-skill-absent-at-exact-head-refused-before-provider",
      "light",
    );

    console.log("AI review renderer journey passed");
  } catch (e) {
    console.error(JSON.stringify(await state(), null, 2));
    if (process.env.GE_AI_REVIEW_FAILURE_SCREENSHOT) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        process.env.GE_AI_REVIEW_FAILURE_SCREENSHOT,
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
  // The owned Chromium profile can finish filesystem cleanup just after exit.
  // Retry only removal of this mkdtemp scratch directory; failures still fail CI.
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
