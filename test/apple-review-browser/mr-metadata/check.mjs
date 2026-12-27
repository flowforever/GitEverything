// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-mr-metadata-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_MR_METADATA_FIXTURE_DIST;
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
  if (process.env.GE_MR_METADATA_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_MR_METADATA_REUSE needs GE_MR_METADATA_FIXTURE_DIST",
    );
    await readFile(
      path.join(dist, "test/apple-review-browser/mr-metadata/fixture.html"),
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
            "test/apple-review-browser/mr-metadata/fixture.html",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/mr-metadata/fixture.html`;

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
  const sq = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const button = (label) =>
    `[...document.querySelectorAll("button")].find(x=>x.getClientRects().length && x.innerText.trim()===${JSON.stringify(label)})`;
  async function click(expression, label) {
    const p = await until(
      () =>
        evaluate(`(() => {
      const el=${expression}; if(!el || el.disabled || el.getAttribute("aria-disabled")==="true")return null;
      el.scrollIntoView({block:"center",inline:"center"});
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null;
    })()`),
      "clickable " + label,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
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
  async function key(key, code = key, modifiers = 0) {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      modifiers,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      modifiers,
    });
  }
  const byLabel = (label) =>
    `[...document.querySelectorAll("button")].find(x=>x.getClientRects().length&&x.getAttribute("aria-label")===${JSON.stringify(label)})`;
  const clickLabel = (label) => click(byLabel(label), label);
  async function state() {
    return evaluate(`({
     calls:JSON.parse(document.documentElement.dataset.metadataTrace||"[]"),
     violation:document.documentElement.dataset.metadataViolation,
     copies:JSON.parse(document.documentElement.dataset.metadataClipboard||"[]"),
     text:document.body.innerText,
     pipeline:document.querySelector('[aria-label="Pipeline Status"]')?.innerText,
     fields:Object.fromEntries([...document.querySelectorAll("[data-field]")].map(x=>[x.getAttribute("data-field"),x.innerText])),
     buttons:[...document.querySelectorAll("button")].filter(x=>x.getClientRects().length).map(x=>({label:x.getAttribute("aria-label"),text:x.innerText,disabled:x.disabled,ariaDisabled:x.getAttribute("aria-disabled"),pressed:x.getAttribute("aria-pressed"),describedby:x.getAttribute("aria-describedby")})),
     compact:document.querySelector(".review-workbench-nav-meta")?.getAttribute("data-compact"),
    })`);
  }
  const source = "feat/worktree-navigation/retain-exact-review-context";
  const target = "release/2026.12/long-term-support";
  const description =
    '## Synthetic metadata overview\n\n[Build documentation](https://docs.example.invalid/build)\n\n```tsx\nconst status = "ready";\n```';
  const url = "https://git.example.test/team/metadata/-/merge_requests/7";
  const read = (s, command) =>
    s.calls.filter(
      (c) =>
        c.command === command &&
        c.args?.repoPath === "/fixture/metadata" &&
        c.args?.number === 7,
    );
  const checkSafe = (s) => {
    assert.equal(s.violation, "");
    assert.equal(
      s.calls.filter((c) =>
        /^(forge_pr_(comment|approve|unapprove|thread_create|thread_reply|thread_resolve|edit_review_comment|review_submit|merge|close|request_changes)|git_(checkout|switch|reset|commit|push|pull|fetch))$/.test(
          c.command,
        ),
      ).length,
      0,
    );
    assert.ok(read(s, "forge_pr_view").length > 0);
    assert.ok(read(s, "forge_gl_mr_merge_state").length > 0);
    assert.ok(read(s, "forge_pr_approvals").length > 0);
  };
  async function load(variant, mode) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const suffix = "?variant=" + variant + "&mode=" + mode;
    await send("Page.navigate", { url: fixture + suffix });
    await until(
      () =>
        evaluate(
          `location.search===${JSON.stringify(suffix)} && !!document.querySelector('[aria-label="Description"]')&&!!document.querySelector('[aria-label="Pipeline Status"]')`,
        ),
      "loaded metadata and actual conversation",
    );
    return until(async () => {
      const s = await state();
      return (
        read(s, "forge_gl_mr_merge_state").length &&
        read(s, "forge_pr_approvals").length &&
        s
      );
    }, "settled metadata reads");
  }
  function roles(s) {
    assert.ok(
      s.fields.assignees?.includes("assignee.fixture"),
      JSON.stringify(s.fields),
    );
    assert.ok(!s.fields.assignees.includes("reviewer.fixture"));
    assert.ok(s.fields.reviewers?.includes("reviewer.fixture"));
    assert.ok(!s.fields.reviewers.includes("assignee.fixture"));
    assert.ok(s.fields.labels?.includes("fixture-review"));
    assert.ok(s.fields.labels?.includes("requires-validation"));
  }
  async function copies(expected) {
    const s = await until(async () => {
      const s = await state();
      return s.copies.length >= expected.length && s;
    }, "exact clipboard");
    assert.deepEqual(s.copies, expected);
  }
  try {
    for (const variant of ["light", "dark"]) {
      await load(variant, "known");
      let s = await until(async () => {
        const s = await state();
        return (
          s.pipeline?.includes("Pipeline passed") &&
          s.text.includes("1 of 2 approvals") &&
          s
        );
      }, "known pipeline and formal approval count");
      roles(s);
      checkSafe(s);
      assert.ok(
        await evaluate(
          `document.querySelector('.review-workbench-nav-author')?.textContent.includes("author.fixture")`,
        ),
        "author exact",
      );
      await click(
        sq(
          '.review-workbench-nav-meta button[aria-label="Copy source branch name"]',
        ),
        "wide source copy",
      );
      await click(
        sq(
          '.review-workbench-nav-meta button[aria-label="Copy target branch name"]',
        ),
        "wide target copy",
      );
      await clickLabel("Copy MR Link");
      await copies([source, target, url]);
      await send("Emulation.setDeviceMetricsOverride", {
        width: 760,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await until(
        async () => (await state()).compact === "true",
        "compact metadata",
      );
      await clickLabel("Author and branches");
      assert.ok(
        await evaluate(
          `document.querySelector('.review-workbench-nav-author-full')?.textContent.includes("author.fixture")`,
        ),
      );
      await click(
        sq(
          '.review-workbench-nav-branch-full button[aria-label="Copy source branch name"]',
        ),
        "popover source copy",
      );
      await click(
        sq(
          '.review-workbench-nav-branch-full button[aria-label="Copy target branch name"]',
        ),
        "popover target copy",
      );
      await copies([source, target, url, source, target]);
      await key("Escape");
      checkSafe(await state());
      evidence(
        "GE-MR-002",
        "actual-known-author-distinct-roles-labels-pipeline-approval-exact-branch-mr-copy-wide-compact",
        variant,
      );

      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await until(
        () =>
          evaluate(
            `document.querySelector('.review-workbench-nav-meta')?.getAttribute('data-compact')===null`,
          ),
        "restore inline metadata",
      );
      assert.equal(
        await evaluate(
          `document.querySelector('[aria-label="Description"] a')?.getAttribute('href')`,
        ),
        "https://docs.example.invalid/build",
      );
      assert.ok(
        await evaluate(
          `[...document.querySelectorAll('[aria-label="Description"] pre')].some(x=>x.textContent.includes('const status = "ready";'))`,
        ),
        "code fence content preserved",
      );
      await clickLabel("Copy description Markdown");
      await copies([source, target, url, source, target, description]);
      await clickLabel("Collapse description");
      await until(
        () =>
          evaluate(
            `document.querySelector('button[aria-label="Expand description"]')?.getAttribute("aria-expanded")==="false"`,
          ),
        "collapsed description",
      );
      assert.ok(
        await evaluate(
          `document.querySelector('[aria-label="Description"] a')===null && document.activeElement?.getAttribute("aria-label")==="Expand description"`,
        ),
        "collapse hides description and retains focus",
      );
      await clickLabel("Expand description");
      await until(
        () =>
          evaluate(
            `document.querySelector('[aria-label="Description"] a')?.getAttribute("href")==="https://docs.example.invalid/build"`,
          ),
        "restored link",
      );
      s = await state();
      assert.ok(
        s.text.includes("Keep this lookup on the selected workspace snapshot."),
      );
      assert.ok(
        s.text.includes("Agreed. This also covers unbuilt internal packages."),
      );
      checkSafe(s);
      evidence(
        "GE-MR-007",
        "actual-description-code-link-markdown-copy-collapse-focus-discussion",
        variant,
      );

      await load(variant, "unknown");
      s = await until(async () => {
        const s = await state();
        return (
          s.pipeline?.includes("Unknown") &&
          s.text.includes("Couldn't fully load review status") &&
          s.buttons.some(
            (b) =>
              b.text === "Approve" && (b.disabled || b.ariaDisabled === "true"),
          ) &&
          s
        );
      }, "unknown checks and reviewer warning plus disabled approve");
      assert.ok(
        !s.pipeline.includes("Pipeline passed") &&
          !s.pipeline.includes("No checks"),
        s.pipeline,
      );
      assert.ok(
        !s.text.includes("1 of 2 approvals"),
        "unknown approvals not shown as known count",
      );
      const approve = s.buttons.find((b) => b.text === "Approve");
      assert.equal(
        approve.pressed,
        null,
        "unknown approval must not assert false",
      );
      roles(s);
      checkSafe(s);
      evidence(
        "GE-MR-002",
        "actual-unknown-checks-reviewers-approval-never-as-success-empty-or-not-approved",
        variant,
      );

      await load(variant, "failed");
      s = await until(async () => {
        const s = await state();
        return s.pipeline?.includes("Pipeline failed") && s;
      }, "failed pipeline summary");
      assert.ok(!s.pipeline.includes("Pipeline passed"), s.pipeline);
      checkSafe(s);
      await load(variant, "empty");
      s = await until(async () => {
        const s = await state();
        return s.pipeline?.includes("No checks") && s;
      }, "known empty checks");
      assert.ok(
        !s.pipeline.includes("Pipeline passed") &&
          !s.pipeline.includes("Unknown"),
        s.pipeline,
      );
      checkSafe(s);
      evidence(
        "GE-MR-002",
        "actual-failed-pipeline-distinct-from-known-empty-no-success",
        variant,
      );
    }
  } catch (error) {
    const s = await state();
    console.error(
      JSON.stringify({ ...s, calls: s.calls.slice(-45) }, null, 2).slice(
        0,
        24000,
      ),
    );
    throw error;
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
