// Production RemotePrView mutation-safe MR review E2E, using real Chromium input and
// a strict synthetic Forge/native storage boundary.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-mr-actions-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_MR_ACTION_FIXTURE_DIST;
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
  if (process.env.GE_MR_ACTION_REUSE === "1") {
    assert.ok(savedDist, "GE_MR_ACTION_REUSE needs GE_MR_ACTION_FIXTURE_DIST");
    await readFile(
      path.join(dist, "test/apple-review-browser/mr-actions/fixture.html"),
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
            "test/apple-review-browser/mr-actions/fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved MR actions fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/mr-actions/fixture.html`;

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

  await send("Page.enable");
  await send("Runtime.enable");
  const button = (label) =>
    `[...document.querySelectorAll("button")].find(b => (b.getAttribute("aria-label")===${JSON.stringify(label)} || b.textContent.trim()===${JSON.stringify(label)}) && b.getBoundingClientRect().width && !b.disabled)`;
  async function hitElement(expression, description = expression) {
    return await until(
      () =>
        evaluate(
          `(() => { const e=${expression}; if(!e) return null; const r=e.getBoundingClientRect(); const x=r.x+r.width/2,y=r.y+r.height/2; return r.width && r.height && e.contains(document.elementFromPoint(x,y)) ? {x,y} : null })()`,
        ),
      description,
    );
  }
  async function mouse(point, modifiers = 0, right = false) {
    const button = right ? "right" : "left";
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...point,
      modifiers,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...point,
      modifiers,
      button,
      clickCount: 1,
      buttons: right ? 2 : 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...point,
      modifiers,
      button,
      clickCount: 1,
    });
  }
  const clickButton = async (label) =>
    mouse(await hitElement(button(label), label));
  const getTrace = () =>
    evaluate('JSON.parse(document.documentElement.dataset.actionsTrace??"[]")');
  const remoteWrites = (trace) =>
    trace.filter((r) =>
      /^(?:forge_pr_(?:comment|approve|unapprove|thread_create|thread_reply|thread_resolve|edit_review_comment|review_submit|merge|close|reopen|request_changes)|git_(?:checkout|switch|reset|commit|push|pull|fetch))$/.test(
        r.command,
      ),
    );
  const persisted = () =>
    evaluate(
      `JSON.parse(sessionStorage.getItem("ge-mr-actions-fixture:pr-review-drafts.json")??"{}")`,
    );
  const key = async (type, key, code, windowsVirtualKeyCode, modifiers = 0) =>
    send("Input.dispatchKeyEvent", {
      type,
      key,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
  const draftBody = "Private inline draft";
  const edited = "Edited private inline draft";
  const summary = "Synthetic final review summary";
  async function typeIn(selector, text, replace = false) {
    await mouse(
      await hitElement(
        `document.querySelector(${JSON.stringify(selector)})`,
        selector,
      ),
    );
    if (replace) {
      await key("keyDown", "a", "KeyA", 65, 2);
      await key("keyUp", "a", "KeyA", 65, 2);
    }
    await send("Input.insertText", { text });
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(selector)})?.value===${JSON.stringify(text)}`,
        ),
      "actual input value " + text,
    );
  }
  const head = "a".repeat(40);
  const exactDiff = async () =>
    until(
      () =>
        evaluate(
          `!!document.querySelector('[data-diff-file-path="src/main.ts"][data-diff-head-sha="${head}"]') && [...document.querySelectorAll('td.diff-line-new-content')].some(e=>e.textContent.includes("result = seed + 5"))`,
        ),
      "exact selected MR diff",
      30000,
    );
  async function assertPending(body) {
    await until(
      () =>
        evaluate(
          `document.body.innerText.includes("Review in progress") && document.body.innerText.includes(${JSON.stringify(body)}) && document.body.innerText.includes("1 pending comment")`,
        ),
      "pending review and body " + body,
    );
    const data = await persisted();
    const drafts = data["/fixture/actions/.git"]?.["origin#7"];
    assert.equal(drafts?.length, 1, JSON.stringify(data));
    const [{ id, createdAt, ...actual }] = drafts;
    assert.ok(/^[a-f0-9-]{36}$/.test(id), "actual local draft id");
    assert.ok(
      Number.isFinite(Date.parse(createdAt)),
      "actual local draft timestamp",
    );
    assert.deepEqual(actual, {
      path: "src/main.ts",
      line: 3,
      side: "new",
      body,
    });
    assert.deepEqual(
      remoteWrites(await getTrace()),
      [],
      "pending review must never post to Forge",
    );
    assert.equal(
      await evaluate(`document.documentElement.dataset.actionsViolation`),
      "",
    );
  }
  const section = async (name) =>
    mouse(
      await hitElement(
        `document.querySelector('[data-review-section="${name}"]')`,
        "review section " + name,
      ),
    );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: fixture });
  await exactDiff();
  const gutter = `[...document.querySelectorAll('td.diff-line-new-num')].find(e=>e.querySelector('[data-line-num="3"]'))`;
  const point = await hitElement(gutter, "new line 3 gutter");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  await mouse(
    await hitElement(
      `(${gutter})?.querySelector('[data-add-widget="new"] button')`,
      "actual inline comment button on new line 3",
    ),
  );
  const composer = 'textarea[aria-label="Comment on Line 3 · src/main.ts"]';
  await typeIn(composer, draftBody);
  await clickButton("Start a review");
  await assertPending(draftBody);
  // Browser reload reconnects the real native Store client to the synthetic
  // persisted disk image; do not reseed app/cache state or reopen via callbacks.
  await send("Page.reload", { ignoreCache: true });
  await exactDiff();
  await assertPending(draftBody);
  const pendingEdit = `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()==="Edit" && b.closest('.space-y-1\\\\.5')?.innerText.includes(${JSON.stringify(draftBody)}))`;
  await mouse(await hitElement(pendingEdit, "Edit the pending inline comment"));
  await typeIn('textarea[aria-label="Edit pending comment"]', edited, true);
  await clickButton("Save");
  await assertPending(edited);
  await clickButton("Discard");
  await until(
    () =>
      evaluate(`document.body.innerText.includes("Discard pending review?")`),
    "discard confirmation visible",
  );
  await clickButton("Cancel");
  await assertPending(edited);
  await clickButton("Submit review…");
  await typeIn(
    'textarea[aria-label="Review summary"]',
    "Cancelled summary must not post",
  );
  await clickButton("Cancel");
  await assertPending(edited);
  evidence(
    "GE-MR-003",
    "private-inline-draft-reload-edit-discard-and-submit-cancel",
    "split/light",
  );

  await clickButton("Submit review…");
  await typeIn('textarea[aria-label="Review summary"]', summary);
  await clickButton("Submit review");
  await until(
    () =>
      evaluate(
        `!document.body.innerText.includes("Review in progress") && document.body.innerText.includes("Review submitted — 1 comment posted")`,
      ),
    "actual review submission success and pending bar cleared",
    30000,
  );
  assert.deepEqual(remoteWrites(await getTrace()), [
    {
      command: "forge_pr_review_submit",
      args: {
        repoPath: "/fixture/actions",
        number: 7,
        lens: "origin",
        verdict: "comment",
        summary,
        comments: [{ path: "src/main.ts", line: 3, side: "new", body: edited }],
      },
    },
  ]);
  const afterSubmit = await persisted();
  assert.equal(
    afterSubmit["/fixture/actions/.git"]?.["origin#7"],
    undefined,
    "local pending drafts clear only after post lands",
  );
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes(${JSON.stringify(edited)}) || [...document.querySelectorAll('button')].some(b=>b.getAttribute('aria-label')?.includes('discussion on new line 3'))`,
      ),
    "actual fake-forge returned posted line discussion",
  );
  if (
    !(await evaluate(
      `document.body.innerText.includes(${JSON.stringify(edited)})`,
    ))
  ) {
    await mouse(
      await hitElement(
        `[...document.querySelectorAll('button')].find(b=>b.getAttribute('aria-label')?.startsWith('Expand discussion on new line 3'))`,
        "Expand returned review thread",
      ),
    );
  }
  await until(
    () =>
      evaluate(`document.body.innerText.includes(${JSON.stringify(edited)})`),
    "posted exact review thread displayed",
  );
  assert.equal(
    await evaluate(`document.documentElement.dataset.actionsViolation`),
    "",
  );
  evidence(
    "GE-MR-003",
    "submit-review-posts-one-exact-comment-then-clears-private-draft",
    "split/light",
  );

  // Reply to the actual returned provider thread. Cancelling an unsent reply
  // is local; the subsequent explicit reply is scoped to the exact thread ID.
  await clickButton("Reply…");
  await typeIn(
    'textarea[aria-label="Reply to review thread"]',
    "Cancelled remote reply",
  );
  await clickButton("Cancel");
  assert.equal(
    remoteWrites(await getTrace()).length,
    1,
    "cancelled reply sent nothing",
  );
  await clickButton("Reply…");
  await typeIn(
    'textarea[aria-label="Reply to review thread"]',
    "Synthetic remote thread reply",
  );
  await clickButton("Reply");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("Synthetic remote thread reply") && !document.querySelector('textarea[aria-label="Reply to review thread"]')`,
      ),
    "reply from fresh fake-forge thread response",
  );
  assert.deepEqual(remoteWrites(await getTrace())[1], {
    command: "forge_pr_thread_reply",
    args: {
      repoPath: "/fixture/actions",
      number: 7,
      threadId: "fixture-posted-thread",
      body: "Synthetic remote thread reply",
    },
  });
  // The Review inline card supports replying; provider edit is wired in
  // Conversation. Navigate through the real section tab, preserving the same
  // posted thread, and edit the root note there (not the new reply).
  await section("conversation");
  await until(
    () =>
      evaluate(
        `document.querySelector('.review-conversation-content')?.innerText.includes("Synthetic remote thread reply")`,
      ),
    "same provider thread shown in Conversation",
  );
  const originalActions = `[...document.querySelectorAll('button[aria-label="Comment actions"]')].find(b=>b.getBoundingClientRect().width && b.closest('div.group.space-y-1')?.innerText.includes("Edited private inline draft"))`;
  await mouse(
    await hitElement(originalActions, "original posted comment action menu"),
  );
  await mouse(
    await hitElement(
      `[...document.querySelectorAll('[role="menuitem"]')].find(e=>e.textContent.trim()==="Edit")`,
      "edit own provider comment",
    ),
  );
  await typeIn(
    'textarea[aria-label="Edit comment"]',
    "Edited posted review note",
    true,
  );
  // This Conversation timeline can place Save below the visible scroll area.
  // Use Chromium's real scroll-into-view command before the hit-tested click.
  const saveNode = await send("Runtime.evaluate", {
    expression: button("Save"),
    returnByValue: false,
  });
  assert.ok(saveNode.result?.objectId, "actual edit Save control exists");
  await send("DOM.scrollIntoViewIfNeeded", {
    objectId: saveNode.result.objectId,
  });
  await clickButton("Save");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("Comment updated") && document.body.innerText.includes("Edited posted review note") && document.body.innerText.includes("Synthetic remote thread reply") && !document.body.innerText.includes("Edited private inline draft")`,
      ),
    "edited exact provider note without changing reply",
  );
  assert.deepEqual(remoteWrites(await getTrace())[2], {
    command: "forge_pr_edit_review_comment",
    args: {
      repoPath: "/fixture/actions",
      number: 7,
      commentId: "777",
      body: "Edited posted review note",
    },
  });
  assert.equal(
    remoteWrites(await getTrace()).length,
    3,
    "only one review submit, reply and edit",
  );
  assert.equal(
    await evaluate(`document.documentElement.dataset.actionsViolation`),
    "",
  );
  evidence(
    "GE-MR-003",
    "returned-thread-local-reply-cancel-exact-reply-and-own-comment-edit",
    "split/light",
  );
  await section("conversation");
  await until(
    () =>
      evaluate(
        `!!document.querySelector('textarea[aria-label="Leave a comment"]') && [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==="Approve" && b.getAttribute("aria-pressed")==="false" && !b.disabled && b.getAttribute("aria-disabled")!=="true")`,
      ),
    "actual conversation and unapproved state",
    30000,
  );
  await clickButton("LGTM");
  await until(
    () =>
      evaluate(
        `document.querySelector('.review-conversation-content')?.innerText.includes("LGTM") && [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==="Approve" && b.getAttribute("aria-pressed")==="false")`,
      ),
    "LGTM visible without approval",
  );
  const lgtm = remoteWrites(await getTrace());
  assert.equal(lgtm.length, 4);
  assert.deepEqual(lgtm[3], {
    command: "forge_pr_comment",
    args: {
      repoPath: "/fixture/actions",
      number: 7,
      body: "LGTM",
      asBot: null,
      lens: "origin",
      attachments: null,
    },
  });
  await clickButton("Approve");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("Synthetic approval denied") && [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==="Approve" && b.getAttribute("aria-pressed")==="false" && !b.disabled && b.getAttribute("aria-disabled")!=="true")`,
      ),
    "rejected approval restores unapproved state",
  );
  assert.equal(
    remoteWrites(await getTrace()).filter(
      (r) => r.command === "forge_pr_approve",
    ).length,
    1,
  );
  await clickButton("Approve");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("Approved this") && [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==="Approved" && b.getAttribute("aria-pressed")==="true" && !b.disabled && b.getAttribute("aria-disabled")!=="true")`,
      ),
    "successful explicit approval",
  );
  await clickButton("Approved");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("Approval revoked") && [...document.querySelectorAll('button')].some(b=>b.textContent.trim()==="Approve" && b.getAttribute("aria-pressed")==="false")`,
      ),
    "explicit withdrawal restores unapproved state",
  );
  const approvalTrace = remoteWrites(await getTrace()).slice(4);
  assert.deepEqual(approvalTrace, [
    {
      command: "forge_pr_approve",
      args: { repoPath: "/fixture/actions", number: 7, lens: "origin" },
    },
    {
      command: "forge_pr_approve",
      args: { repoPath: "/fixture/actions", number: 7, lens: "origin" },
    },
    {
      command: "forge_pr_unapprove",
      args: { repoPath: "/fixture/actions", number: 7 },
    },
  ]);
  assert.equal(
    await evaluate(`document.documentElement.dataset.actionsViolation`),
    "",
  );
  evidence(
    "GE-MR-004",
    "lgtm-plain-comment-approval-refusal-rollback-approve-withdraw",
    "split/light",
  );
  const dialog = () => `document.querySelector('[role="dialog"][data-open]')`;
  const dialogText = (needle) =>
    until(
      () =>
        evaluate(`${dialog()}?.innerText.includes(${JSON.stringify(needle)})`),
      "confirmation " + needle,
    );
  const dialogButton = (label) =>
    `[...${dialog()}?.querySelectorAll("button")??[]].find(b=>b.innerText.trim()===${JSON.stringify(label)})`;
  const clickDialog = async (label) =>
    mouse(await hitElement(dialogButton(label), "confirm " + label));
  const mergeMenu = `[...document.querySelectorAll('[role="menuitem"]')].find(e=>e.innerText.trim()==="Squash and merge")`;
  const openMerge = async () => {
    await clickAction("Merge");
    await mouse(await hitElement(mergeMenu, "Squash and merge menu action"));
    await dialogText("Merge merge request #7?");
  };
  const actionButton = (label) =>
    `[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===${JSON.stringify(label)} && b.getClientRects().length && b.getBoundingClientRect().width && b.getBoundingClientRect().height)`;
  const clickAction = async (label) => {
    await evaluate(
      `(${actionButton(label)})?.scrollIntoView({block:"nearest",inline:"nearest"})`,
    );
    await mouse(await hitElement(actionButton(label), "action " + label));
  };
  const afterApproval = remoteWrites(await getTrace()).length;
  await clickAction("Close");
  await dialogText("Close merge request #7?");
  assert.equal(remoteWrites(await getTrace()).length, afterApproval);
  await clickDialog("Cancel");
  await until(() => evaluate(`!${dialog()}`), "close cancel");
  assert.equal(remoteWrites(await getTrace()).length, afterApproval);
  await clickAction("Close");
  await dialogText("Close merge request #7?");
  await clickDialog("Close merge request");
  await until(() => evaluate(`!!${button("Reopen")}`), "closed state");
  assert.deepEqual(remoteWrites(await getTrace()).slice(afterApproval), [
    {
      command: "forge_pr_close",
      args: { repoPath: "/fixture/actions", number: 7, lens: "origin" },
    },
  ]);
  await clickAction("Reopen");
  await until(() => evaluate(`!!${button("Close")}`), "reopened state");
  await openMerge();
  await dialogText("feat/review-actions");
  await clickDialog("Cancel");
  await until(() => evaluate(`!${dialog()}`), "merge cancel");
  assert.equal(remoteWrites(await getTrace()).length, afterApproval + 2);
  await openMerge();
  await clickDialog("Squash and merge");
  await until(
    () => evaluate('document.body.innerText.includes("Merged #7")'),
    "merged success",
  );
  await until(
    () =>
      evaluate(
        `document.body.innerText.split(String.fromCharCode(10)).some(s=>s.trim()==="Merged") && !${actionButton("Close")} && !${actionButton("Merge")} && !${actionButton("Reopen")}`,
      ),
    "merged detail rendered without open actions",
  );
  assert.deepEqual(remoteWrites(await getTrace()).slice(afterApproval), [
    {
      command: "forge_pr_close",
      args: { repoPath: "/fixture/actions", number: 7, lens: "origin" },
    },
    {
      command: "forge_pr_reopen",
      args: { repoPath: "/fixture/actions", number: 7, lens: "origin" },
    },
    {
      command: "forge_pr_merge",
      args: {
        repoPath: "/fixture/actions",
        number: 7,
        strategy: "squash",
        deleteBranch: false,
        sha: "a".repeat(40),
        lens: "origin",
      },
    },
    { command: "git_fetch", args: { repoPath: "/fixture/actions" } },
  ]);
  assert.equal(
    await evaluate("document.documentElement.dataset.actionsViolation"),
    "",
  );
  evidence(
    "GE-MR-004",
    "actual-close-merge-confirm-cancel-exact-sha-and-state",
    "split/light",
  );
  for (const scenario of ["denied", "no-head", "stale"]) {
    await send("Page.navigate", { url: fixture + "?scenario=" + scenario });
    await until(
      () =>
        evaluate(
          `location.search===${JSON.stringify("?scenario=" + scenario)} && !!document.querySelector('.review-conversation-content')`,
        ),
      "scenario " + scenario,
      30000,
    );
    const blocked = (label) =>
      `[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===${JSON.stringify(label)} && b.getBoundingClientRect().width)`;
    if (scenario === "denied" || scenario === "no-head") {
      for (const label of scenario === "denied"
        ? ["Close", "Merge"]
        : ["Merge"]) {
        await until(
          () =>
            evaluate(
              `(() => {const b=${blocked(label)};return !!b&&(b.disabled||b.getAttribute("aria-disabled")==="true")})()`,
            ),
          "guarded " + label,
        );
        // DisabledReasonButton deliberately routes pointer hit testing to the
        // reason wrapper. Click the physical control rectangle, not a synthetic
        // .click() (which would bypass that guard).
        const deniedPoint = await hitElement(
          `(${blocked(label)})?.parentElement`,
          "disabled reason wrapper " + label,
        );
        await mouse(deniedPoint);
      }
      assert.equal(await evaluate(`!!${dialog()}`), false);
      assert.deepEqual(remoteWrites(await getTrace()), []);
    } else {
      await openMerge();
      await clickDialog("Squash and merge");
      await until(
        () =>
          evaluate(
            'document.body.innerText.includes("Synthetic 409: head revision moved")',
          ),
        "head moved refusal",
      );
      assert.deepEqual(remoteWrites(await getTrace()), [
        {
          command: "forge_pr_merge",
          args: {
            repoPath: "/fixture/actions",
            number: 7,
            strategy: "squash",
            deleteBranch: false,
            sha: "a".repeat(40),
            lens: "origin",
          },
        },
      ]);
      assert.ok(
        await evaluate(`!!${button("Close")}`),
        "refused merge remains open",
      );
      assert.equal(
        await evaluate('document.body.innerText.includes("Merged #7")'),
        false,
      );
    }
    assert.equal(
      await evaluate("document.documentElement.dataset.actionsViolation"),
      "",
    );
  }
  evidence(
    "GE-MR-004",
    "actual-permission-missing-head-and-server-stale-merge-guards",
    "split/light",
  );
  console.log(
    "MR draft, submit, explicit approval and state-change journeys passed",
  );
} catch (error) {
  console.error(error);
  if (socket?.readyState === WebSocket.OPEN) {
    const id = 999999;
    try {
      const reply = await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error("diagnostics timeout")),
          3000,
        );
        socket.addEventListener("message", ({ data }) => {
          const msg = JSON.parse(data);
          if (msg.id === id) {
            clearTimeout(timeout);
            resolve(msg.result);
          }
        });
        socket.send(
          JSON.stringify({
            id,
            method: "Runtime.evaluate",
            params: {
              expression:
                'JSON.stringify({text:document.body?.innerText,trace:document.documentElement?.dataset.actionsTrace,violation:document.documentElement?.dataset.actionsViolation,actionButtons:[...document.querySelectorAll("button")].filter(b=>["Close","Reopen","Merge"].includes(b.innerText.trim())).map(b=>{const r=b.getBoundingClientRect();return {text:b.innerText,disabled:b.disabled,aria:b.getAttribute("aria-disabled"),title:b.title,rect:[r.x,r.y,r.width,r.height],hit:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML.slice(0,400)}}),drafts:sessionStorage.getItem("ge-mr-actions-fixture:pr-review-drafts.json"),html:document.querySelector("[data-mr-review-scroller]")?.outerHTML.slice(0,16000)})',
              returnByValue: true,
            },
          }),
        );
      });
      console.error("MR actions failure DOM:", reply?.result?.value);
    } catch (e) {
      console.error(e);
    }
  }
  process.exitCode = 1;
} finally {
  socket?.close();
  chrome?.kill();
  server?.close();
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
