// Production RemotePrView retained MR revision E2E, using real Chromium input and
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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-mr-refresh-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_MR_REFRESH_FIXTURE_DIST;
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
  if (process.env.GE_MR_REFRESH_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_MR_REFRESH_REUSE needs GE_MR_REFRESH_FIXTURE_DIST",
    );
    await readFile(
      path.join(dist, "test/apple-review-browser/mr-refresh/fixture.html"),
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
            "test/apple-review-browser/mr-refresh/fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved MR refresh fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/mr-refresh/fixture.html`;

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
    evaluate('JSON.parse(document.documentElement.dataset.refreshTrace??"[]")');
  const key = async (type, key, code, windowsVirtualKeyCode, modifiers = 0) =>
    send("Input.dispatchKeyEvent", {
      type,
      key,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
  const section = async (name) =>
    mouse(
      await hitElement(
        `document.querySelector('[data-review-section="${name}"]')`,
        "review section " + name,
      ),
    );
  const value = (selector) =>
    evaluate(`document.querySelector(${JSON.stringify(selector)})?.value`);
  const conversation = 'textarea[aria-label="Leave a comment"]';
  const oldComposer = 'textarea[aria-label="Comment on Line 3 · src/main.ts"]';
  const newComposer = 'textarea[aria-label="Comment on Line 5 · src/main.ts"]';
  async function typeIn(selector, text) {
    await mouse(
      await hitElement(
        `document.querySelector(${JSON.stringify(selector)})`,
        selector,
      ),
    );
    await send("Input.insertText", { text });
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(selector)})?.value===${JSON.stringify(text)}`,
        ),
      "actual text " + text,
    );
  }
  const displayed = (head, line, contents) =>
    `(() => {const marker=document.querySelector('[data-diff-file-path="src/main.ts"]'+(${JSON.stringify(head)}===null?'':'[data-diff-head-sha="'+${JSON.stringify(head)}+'"]'));if(!marker)return false;const cell=Array.from(marker.querySelectorAll('td.diff-line-new-num')).find(n=>n.querySelector('[data-line-num="'+${line}+'"]'));return cell?.nextElementSibling?.querySelector('[data-template]')?.textContent===${JSON.stringify(contents)}})()`;
  const headA = "a".repeat(40),
    headB = "d".repeat(40);
  const oldLine = "export const result = seed + 5;",
    newLine = "export const result = seed + incoming;";
  async function waitDiff(head, line, contents) {
    await until(
      () => evaluate(displayed(head, line, contents)),
      "exact MR marker " + (head?.slice(0, 8) ?? "held") + " line " + line,
      30000,
    );
  }
  async function openInline(line) {
    const gutter = `[...document.querySelectorAll('[data-diff-file-path="src/main.ts"] td.diff-line-new-num')].find(e=>e.querySelector('[data-line-num="${line}"]'))`;
    const point = await hitElement(gutter, "new-side gutter line " + line);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await mouse(
      await hitElement(
        `(${gutter})?.querySelector('[data-add-widget="new"] button')`,
        "actual inline button line " + line,
      ),
    );
  }
  async function refresh() {
    await key("keyDown", "Control", "ControlLeft", 17, 2);
    await key("keyDown", "r", "KeyR", 82, 2);
    await key("keyUp", "r", "KeyR", 82, 2);
    await key("keyUp", "Control", "ControlLeft", 17);
  }
  const writes = (trace) =>
    trace.filter((r) =>
      /^(?:forge_pr_(?:comment|approve|unapprove|thread_create|thread_reply|thread_resolve|edit_review_comment|review_submit|merge|close|request_changes)|git_(?:checkout|switch|reset|commit|push|pull|fetch)|plugin:store\|(?:set|save|delete))$/.test(
        r.command,
      ),
    );
  const noWrites = async () => {
    assert.deepEqual(
      writes(await getTrace()),
      [],
      "refresh/selection must never post or change Git/Forge/native drafts",
    );
    assert.equal(
      await evaluate(`document.documentElement.dataset.refreshViolation`),
      "",
    );
  };
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: fixture });
  await until(
    () =>
      evaluate(
        `document.querySelector('.review-conversation-content')?.innerText.includes("Old revision overview")`,
      ),
    "old retained MR conversation",
    30000,
  );
  const session = await evaluate(
    `document.documentElement.dataset.fixtureSession`,
  );
  await typeIn(conversation, "Unsent conversation feedback across refresh");
  await section("files");
  const mainTree = 'button[data-path="src/main.ts"]';
  const selectedFile = () =>
    evaluate(
      `[...document.querySelectorAll('button[data-path][aria-selected="true"]')].map(e=>e.dataset.path)`,
    );
  await until(
    () =>
      evaluate(
        `!!document.querySelector('button[data-path="src/decoy.ts"]')&&!!document.querySelector(${JSON.stringify(mainTree)})`,
      ),
    "two exact changed-file tree rows",
  );
  await mouse(
    await hitElement(
      `document.querySelector(${JSON.stringify(mainTree)})`,
      "select second exact changed file",
    ),
  );
  await until(
    async () =>
      JSON.stringify(await selectedFile()) === JSON.stringify(["src/main.ts"]),
    "second file selected",
  );
  await waitDiff(headA, 3, oldLine);
  // Exercise real continuous-flow geometry, not jsdom's zero-height cards.
  await clickButton("Continuous files");
  await until(
    () => evaluate(`!!document.querySelector('[data-follow-content="true"]')`),
    "continuous flow enabled",
  );
  await mouse(
    await hitElement(
      `document.querySelector(${JSON.stringify(mainTree)})`,
      "nondefault continuous file",
    ),
  );
  await waitDiff(headA, 3, oldLine);
  await until(
    async () =>
      JSON.stringify(await selectedFile()) === JSON.stringify(["src/main.ts"]),
    "nondefault selected before close",
  );
  await evaluate(
    'window.dispatchEvent(new Event("fixture-affirmative-close"))',
  );
  await until(
    () =>
      evaluate(
        'document.documentElement.dataset.closeComplete==="true" && document.documentElement.dataset.closedNativeReceipt==="true" && !!document.querySelector("[data-fixture-review-closed]")',
      ),
    "affirmative close and no automatic reopening",
  );
  await evaluate('window.dispatchEvent(new Event("fixture-explicit-reopen"))');
  await until(
    () => evaluate('document.documentElement.dataset.reopenComplete==="true"'),
    "explicit reopening",
  );
  await waitDiff(headA, 3, oldLine);
  await delay(1200); // observe actual initial scroll/resize/intersection aftermath
  assert.deepEqual(await selectedFile(), ["src/main.ts"]);
  assert.ok(
    await evaluate(
      `(() => {const host=document.querySelector("[data-mr-review-flow]");const card=document.querySelector('[data-review-flow-path="src/main.ts"] [data-review-file-header]');if(!host||!card)return false;const h=host.getBoundingClientRect(),r=card.getBoundingClientRect();return r.bottom>h.top&&r.top<h.bottom})()`,
    ),
    "restored exact file header intersects real viewport",
  );
  await section("conversation");
  assert.equal(
    await value(conversation),
    "Unsent conversation feedback across refresh",
  );
  await section("files");
  // Restore other existing renderer checks' original per-file layout.
  await clickButton("Single file");
  await until(
    () => evaluate(`!!document.querySelector('[data-follow-content="false"]')`),
    "paged layout restored",
  );
  await waitDiff(headA, 3, oldLine);
  // Paged mode is the default native screenshot configuration. This is a
  // separate close/return/open with no direct path selection after reopening.
  await evaluate(
    'window.dispatchEvent(new Event("fixture-affirmative-close"))',
  );
  await until(
    () =>
      evaluate(
        'document.documentElement.dataset.closeComplete==="true" && document.documentElement.dataset.closedNativeReceipt==="true" && !!document.querySelector("[data-fixture-review-closed]")',
      ),
    "paged affirmative close without auto reopen",
  );
  await evaluate('window.dispatchEvent(new Event("fixture-explicit-reopen"))');
  await until(
    () => evaluate('document.documentElement.dataset.reopenComplete==="true"'),
    "paged explicit reopening",
  );
  await waitDiff(headA, 3, oldLine);
  assert.deepEqual(await selectedFile(), ["src/main.ts"]);
  assert.equal(
    await evaluate("document.documentElement.dataset.reopenedSessionExact"),
    "true",
  );
  await section("conversation");
  assert.equal(
    await value(conversation),
    "Unsent conversation feedback across refresh",
  );
  await section("files");
  await mouse(
    await hitElement(
      `document.querySelector('button[data-path="src/decoy.ts"]')`,
      "explicit newer file selection",
    ),
  );
  await until(
    async () =>
      JSON.stringify(await selectedFile()) === JSON.stringify(["src/decoy.ts"]),
    "newer explicit choice wins",
  );
  await mouse(
    await hitElement(
      `document.querySelector(${JSON.stringify(mainTree)})`,
      "return to main file for existing refresh coverage",
    ),
  );
  await waitDiff(headA, 3, oldLine);
  await openInline(3);
  await typeIn(oldComposer, "Unsaved inline opinion on old line three");
  // Find the actual scroll container through the production file marker,
  // then wheel the real viewport at an actual content hit. No scrollTop writes.
  const scrollState = () =>
    evaluate(`(() => {
    const marker=document.querySelector('[data-diff-file-path="src/main.ts"]');if(!marker)return null;
    let v=marker;while(v&&!(v.scrollHeight-v.clientHeight>100&&/(auto|scroll)/.test(getComputedStyle(v).overflowY)))v=v.parentElement;
    if(!v)return null;const r=v.getBoundingClientRect(), top=Math.max(r.top,0),bottom=Math.min(r.bottom,innerHeight);
    const cells=[...marker.querySelectorAll('td.diff-line-new-num')].map(e=>({line:Number(e.querySelector('[data-line-num]')?.getAttribute('data-line-num')),r:e.getBoundingClientRect()})).filter(o=>o.line>0&&o.r.top>=top+2&&o.r.bottom<=bottom-2);
    const content=marker.getBoundingClientRect();const x=(Math.max(r.left,content.left)+Math.min(r.right,content.right))/2;
    return {top:v.scrollTop,max:v.scrollHeight-v.clientHeight,anchor:cells[0]?.line??null,anchorY:cells[0]?.r.top??null,x,y:(top+bottom)/2,hit:marker.contains(document.elementFromPoint(x,(top+bottom)/2))};
  })()`);
  const initialScroll = await until(async () => {
    const v = await scrollState();
    return v?.max > 900 && v.hit ? v : null;
  }, "long changed file actual scroll range and hit");
  await send("Input.dispatchMouseEvent", {
    type: "mouseWheel",
    x: initialScroll.x,
    y: initialScroll.y,
    deltaX: 0,
    deltaY: 750,
  });
  await until(async () => {
    const v = await scrollState();
    return v?.top > initialScroll.top + 300 && v.anchor > 15 ? v : null;
  }, "real wheel scroll away from old line");
  await delay(250);
  const heldScroll = await scrollState();
  assert.ok(heldScroll.top > 300 && heldScroll.anchor > 15);
  console.log("MR scroll before reconnect", JSON.stringify(heldScroll));
  async function assertRetainedOldDraft() {
    await evaluate(
      `window.dispatchEvent(new Event("fixture-inspect-private-drafts"))`,
    );
    const saved = await evaluate(
      `JSON.parse(document.documentElement.dataset.privateDrafts??"{}")`,
    );
    const matches = Object.entries(saved).filter(
      ([key, text]) =>
        key.includes("|review|src/main.ts|new|3|3|") &&
        key.includes(headA) &&
        text === "Unsaved inline opinion on old line three",
    );
    assert.equal(
      matches.length,
      1,
      "exact old-comparison private draft is retained (production draft export) " +
        JSON.stringify(saved),
    );
    assert.ok(
      !Object.entries(saved).some(
        ([key, text]) =>
          key.includes(headB) &&
          text === "Unsaved inline opinion on old line three",
      ),
      "old draft cannot bind to new comparison",
    );
  }
  async function assertHeldScroll(stage) {
    const s = await scrollState();
    console.log("MR scroll held " + stage, JSON.stringify(s));
    assert.deepEqual(
      await selectedFile(),
      ["src/main.ts"],
      "exact selected changed file retained " + stage,
    );
    assert.ok(
      s?.top > 300 && s.anchor > 15,
      "nonzero scroll range retained " + stage,
    );
    assert.equal(
      s.anchor,
      heldScroll.anchor,
      "visible unchanged line anchor retained " + stage,
    );
    assert.ok(
      Math.abs(s.anchorY - heldScroll.anchorY) <= 32,
      "visible line geometry retained " + stage,
    );
  }
  await noWrites();

  // Let the production 30-second MR queries become stale while Chromium
  // itself is offline. No keyboard shortcut, direct query invalidation, cache
  // mutation or fabricated online manager event. The fixture changes ONLY
  // server revision; actual CDP network restoration must trigger refetch.
  await evaluate(
    `(()=>{window.__mrConnectionEvents=[];for(const name of ["offline","online"])window.addEventListener(name,()=>window.__mrConnectionEvents.push([name,navigator.onLine]));})()`,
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
        `!navigator.onLine && JSON.stringify(window.__mrConnectionEvents)==='[["offline",false]]'`,
      ),
    "actual browser offline event",
  );
  await evaluate(
    `window.dispatchEvent(new Event("fixture-publish-next-head"))`,
  );
  const beforeOffline = (await getTrace()).filter(
    (r) => r.command === "forge_pr_view",
  ).length;
  await delay(31_000);
  assert.equal(
    (await getTrace()).filter((r) => r.command === "forge_pr_view").length,
    beforeOffline,
    "no Forge detail refetch while offline",
  );
  assert.equal(
    await evaluate(`document.documentElement.dataset.readHead`),
    headA,
  );
  await waitDiff(headA, 3, oldLine);
  await assertHeldScroll("offline");
  assert.equal(
    await value(oldComposer),
    "Unsaved inline opinion on old line three",
  );
  assert.equal(
    await evaluate(`document.documentElement.dataset.fixtureSession`),
    session,
  );
  await noWrites();
  await send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await until(
    () =>
      evaluate(
        `navigator.onLine && JSON.stringify(window.__mrConnectionEvents)==='[["offline",false],["online",true]]'`,
      ),
    "actual browser online event",
  );
  await until(
    () =>
      evaluate(
        `document.documentElement.dataset.readHead===${JSON.stringify(headB)} && document.documentElement.dataset.patchWaiting==="true"`,
      ),
    "actual refresh reads incoming MR and requests its delayed exact patch",
    30000,
  );
  assert.equal(
    await evaluate(`document.documentElement.dataset.fixtureSession`),
    session,
    "automatic reconnect refresh must not reload Chromium document",
  );
  await waitDiff(null, 3, oldLine);
  await assertRetainedOldDraft();
  await assertHeldScroll("incoming patch pending");
  assert.equal(
    await evaluate(displayed(headB, 5, newLine)),
    false,
    "new revision must not paint while exact patch unresolved",
  );
  assert.equal(
    await evaluate(`!!${button("Load new changes")}`),
    false,
    "cannot adopt a revision whose exact patch is still pending",
  );
  const beforePatch = await getTrace();
  assert.ok(
    beforePatch.some(
      (r) =>
        r.command === "forge_pr_diff" &&
        r.args.expectedComparison?.headSha === headB &&
        r.args.expectedComparison?.refs?.headSha === headB,
    ),
    "new diff request was comparison-scoped",
  );
  await assertRetainedOldDraft();
  const heldOld = () =>
    evaluate(
      `(() => {const buttons=[...document.querySelectorAll("button")].filter(b=>["Add single comment","Start a review"].includes(b.textContent.trim())&&b.getBoundingClientRect().width);const composer=document.querySelector(${JSON.stringify(oldComposer)});return composer?.getBoundingClientRect().width&&composer.disabled&&composer.value==="Unsaved inline opinion on old line three" && buttons.length===2&&buttons.every(b=>b.disabled||b.getAttribute("aria-disabled")==="true")&&document.querySelectorAll('[data-add-widget]').length===0})()`,
    );
  await until(
    heldOld,
    "old-comparison composer cannot mutate while display is stale",
  );
  await noWrites();
  await evaluate(
    `window.dispatchEvent(new Event("fixture-release-next-diff"))`,
  );
  await until(
    () => evaluate(`!!${button("Load new changes")}`),
    "new exact patch loaded, explicit acceptance offered",
  );
  await waitDiff(null, 3, oldLine);
  await assertHeldScroll("incoming patch ready, not adopted");
  await assertRetainedOldDraft();
  assert.equal(
    await heldOld(),
    true,
    "old write actions remain held after next patch loads",
  );
  await noWrites();
  evidence(
    "GE-MR-005",
    "incoming-head-held-diff-and-scoped-old-draft-write-gated-until-explicit-load",
    "split/light",
  );
  evidence(
    "GE-MR-005",
    "actual-browser-reconnect-auto-refresh-held-comparison-and-private-draft-without-manual-reload",
    "split/light",
  );
  evidence(
    "GE-MR-005",
    "actual-reconnect-retains-nonzero-visible-line-anchor-and-selected-file-with-readonly-old-composer",
    "split/light",
  );

  await clickButton("Load new changes");
  await waitDiff(headB, 5, newLine);
  assert.deepEqual(
    await selectedFile(),
    ["src/main.ts"],
    "explicit adoption retains selected existing file",
  );
  const adoptedScroll = await scrollState();
  console.log("MR scroll after explicit adopt", JSON.stringify(adoptedScroll));
  await assertRetainedOldDraft();
  assert.equal(
    await evaluate(displayed(headA, 3, oldLine)),
    false,
    "old revision no longer shown after explicit load",
  );
  assert.equal(
    await evaluate(`!!document.querySelector(${JSON.stringify(oldComposer)})`),
    false,
    "old line composer cannot travel to new comparison",
  );
  const visibleNewLine = await evaluate(
    `(()=>{const e=document.querySelector('[data-diff-file-path="src/main.ts"] td.diff-line-new-num [data-line-num="5"]');const r=e?.getBoundingClientRect();return !!r&&r.top>=0&&r.bottom<=innerHeight&&e.parentElement.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));})()`,
  );
  if (!visibleNewLine) {
    const s = await scrollState();
    assert.ok(s?.hit, "actual adopted viewport hit");
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: s.x,
      y: s.y,
      deltaX: 0,
      deltaY: -s.max,
    });
    await delay(350);
  }
  await openInline(5);
  await until(
    () =>
      evaluate(
        `!!document.querySelector(${JSON.stringify(newComposer)}) && document.querySelector(${JSON.stringify(newComposer)})?.value===""`,
      ),
    "new comparison composer starts blank at shifted line five",
  );
  await clickButton("Cancel");
  await noWrites();
  await section("conversation");
  await until(
    () =>
      evaluate(
        `document.querySelector('.review-conversation-content')?.innerText.includes("Incoming commit overview") && document.querySelector(${JSON.stringify(conversation)})?.value==="Unsent conversation feedback across refresh"`,
      ),
    "new MR details and original unsent conversation draft preserved",
    30000,
  );
  assert.equal(
    await evaluate(`document.documentElement.dataset.fixtureSession`),
    session,
  );
  evidence(
    "GE-MR-005",
    "explicit-new-comparison-clears-old-line-anchor-preserves-unsent-conversation",
    "split/light",
  );

  // Rate-limited same-revision refresh must keep the previous verified overview
  // and unsent text, expose Retry refresh rather than painting an empty MR.
  await evaluate(
    `window.dispatchEvent(new Event("fixture-rate-limit-refresh"))`,
  );
  await refresh();
  await until(
    () =>
      evaluate(
        `document.documentElement.dataset.readHead==="rate-limited" && !!${button("Retry refresh")}`,
      ),
    "synthetic 429 read exposes Retry refresh",
    30000,
  );
  assert.equal(
    await value(conversation),
    "Unsent conversation feedback across refresh",
  );
  assert.equal(
    await evaluate(
      `document.querySelector('.review-conversation-content')?.innerText.includes("Incoming commit overview")`,
    ),
    true,
  );
  await noWrites();
  await clickButton("Retry refresh");
  await until(
    () =>
      evaluate(
        `document.documentElement.dataset.readHead===${JSON.stringify(headB)} && !${button("Retry refresh")}`,
      ),
    "actual retry restores same exact head",
    30000,
  );
  assert.equal(
    await value(conversation),
    "Unsent conversation feedback across refresh",
  );
  await noWrites();
  evidence(
    "GE-MR-009",
    "rate-limited-retained-mr-refresh-keeps-draft-and-offers-retry",
    "split/light",
  );
  // Browser-level connection loss, not a fake React online flag. A review
  // submit is explicitly blocked offline and must never queue or replay when
  // the connection returns. Plain comment queue semantics are not asserted.
  await clickButton("Submit review…");
  await typeIn(
    'textarea[aria-label="Review summary"]',
    "Offline review must never send",
  );
  await send("Network.enable");
  await send("Network.emulateNetworkConditions", {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  const offlineSubmit = `[...document.querySelectorAll('[role="dialog"] button')].find(b=>b.textContent.trim()==="Submit review")`;
  await until(
    () =>
      evaluate(
        `(() => {const button=${offlineSubmit};return !navigator.onLine && !!button && (button.disabled || button.getAttribute("aria-disabled")==="true") && document.body.innerText.includes("offline")})()`,
      ),
    "browser is offline and real review submit is explicitly held",
    30000,
  );
  // DisabledReasonButton may deliberately give pointer-events to its reason
  // wrapper, not the disabled button. Verify the hit is still in that control
  // and attempt the real click at its center.
  const disabledPoint = await until(
    () =>
      evaluate(
        `(() => {const b=${offlineSubmit};if(!b)return null;const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return r.width&&r.height&&b.parentElement?.contains(hit)?{x,y}:null})()`,
      ),
    "offline submit or its disabled reason wrapper hit",
  );
  await mouse(disabledPoint);
  assert.equal(
    await value('textarea[aria-label="Review summary"]'),
    "Offline review must never send",
  );
  await noWrites();
  await clickButton("Cancel");
  await send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await until(
    () => evaluate(`navigator.onLine && !!${button("Submit review…")}`),
    "browser reconnects and real review action becomes available",
    30000,
  );
  await clickButton("Submit review…");
  await until(
    () =>
      evaluate(
        `(() => {const b=${offlineSubmit};return !!b && !b.disabled && b.getAttribute("aria-disabled")!=="true" && document.querySelector('textarea[aria-label="Review summary"]')?.value===""})()`,
      ),
    "reconnect re-enables explicit submit without replaying cancelled review",
  );
  await clickButton("Cancel");
  assert.equal(
    await value(conversation),
    "Unsent conversation feedback across refresh",
  );
  await noWrites();
  evidence(
    "GE-MR-009",
    "browser-offline-review-submit-refused-and-reconnect-never-replays",
    "split/light",
  );
  console.log(
    "Retained MR refresh, stale anchor and rate-limit journeys passed",
  );
} catch (error) {
  console.error(error);
  if (socket?.readyState === WebSocket.OPEN) {
    const id = 999999;
    try {
      const reply = await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("diagnostics timeout")),
          3000,
        );
        socket.addEventListener("message", ({ data }) => {
          const msg = JSON.parse(data);
          if (msg.id === id) {
            clearTimeout(timer);
            resolve(msg.result);
          }
        });
        socket.send(
          JSON.stringify({
            id,
            method: "Runtime.evaluate",
            params: {
              expression:
                'JSON.stringify({text:document.body?.innerText,trace:document.documentElement?.dataset.refreshTrace,violation:document.documentElement?.dataset.refreshViolation,head:document.documentElement?.dataset.readHead,waiting:document.documentElement?.dataset.patchWaiting,fields:[...document.querySelectorAll("textarea")].map(e=>({label:e.getAttribute("aria-label"),value:e.value,width:e.getBoundingClientRect().width})),buttons:[...document.querySelectorAll("button")].filter(e=>["Start a review","Add single comment","Load new changes","Retry refresh"].includes(e.textContent.trim())).map(e=>({name:e.textContent.trim(),disabled:e.disabled,aria:e.getAttribute("aria-disabled"),width:e.getBoundingClientRect().width}))})',
              returnByValue: true,
            },
          }),
        );
      });
      console.error("MR refresh failure DOM:", reply?.result?.value);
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
