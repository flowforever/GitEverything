// Trace actual trusted pointer and keyboard input through the production-component
// browser fixtures; do not rebuild the app per scenario. rAF samples bound the
// first opportunity to paint the selected tab and settle the visible content.
// These are renderer measurements, not packaged/native OS timings.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-tab-switch-"));
const dist = path.resolve(process.env.GE_VISUAL_FIXTURE_DIST ?? "");
assert.ok(
  process.env.GE_VISUAL_FIXTURE_DIST,
  "Reuse the existing shared production fixture build",
);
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
  await readFile(path.join(dist, "test/desktop-layout-browser/fixture.html"));
  await readFile(path.join(dist, "test/apple-review-browser/fixture.html"));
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
  const base = `http://127.0.0.1:${server.address().port}`;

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

  const baseline = process.env.GE_TAB_PERF_BASELINE === "1";
  const results = [];
  const captures = process.env.GE_TAB_PERF_CAPTURE_DIR;
  if (captures) await mkdir(captures, { recursive: true });
  const version = await send("Browser.getVersion");
  await send("Page.enable");
  const visible = `e => !!e && e.getClientRects().length > 0 && e.getBoundingClientRect().height > 0 && !e.closest('[hidden],[inert],[aria-hidden=true]')`;
  const selectorVisible = (selector) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].some(${visible})`;
  const buttons = (kind, key) =>
    kind === "workspace"
      ? `#work-tab-${key}`
      : `[data-review-section="${key}"]`;
  const content = {
    home: "[data-my-work-url]",
    repositories: ".repositories-group",
    conversation: ".review-conversation-content",
    commits: "button[data-row]",
    files: "[data-mr-review-scroller] tr[data-line]",
    review: ".review-center",
  };
  async function position(selector) {
    return evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if (!e || e.disabled) throw Error('missing active control'); const r=e.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
  }
  async function click(selector) {
    const point = await position(selector);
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
  }
  async function keyActivate(selector) {
    await evaluate(
      `document.querySelector(${JSON.stringify(selector)}).focus({preventScroll:true})`,
    );
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Enter",
      code: "Enter",
      text: "\r",
      unmodifiedText: "\r",
      windowsVirtualKeyCode: 13,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Enter",
      code: "Enter",
      windowsVirtualKeyCode: 13,
    });
  }
  async function sample(kind, key, method, cycle) {
    const selector = buttons(kind, key);
    const attr = kind === "workspace" ? "aria-selected" : "aria-pressed";
    await evaluate(`(()=>{
      window.__tabMeasurement=null;
      const control=document.querySelector(${JSON.stringify(selector)});
      const event=${JSON.stringify(method === "key" ? "keydown" : "click")};
      const visible=${visible};
      const matches=()=>[...document.querySelectorAll(${JSON.stringify(content[key])})].some(visible);
      const start=(e)=>{
        if(!e.isTrusted || !control.contains(e.target))return;
        document.removeEventListener(event,start,true);
        const begin=performance.now();let first=null,ready=null,stable=0,gap=0,last=begin,frames=0;
        const frame=()=>{
          const now=performance.now();frames++;gap=Math.max(gap,now-last);last=now;
          const current=document.querySelector(${JSON.stringify(selector)});
          const active=visible(current)&&current.getAttribute(${JSON.stringify(attr)})==='true';
          if(active&&first===null)first=now-begin;
          if(active&&matches()){ if(ready===null)ready=now-begin;stable++; }else stable=0;
          if(stable>=3||now-begin>3000){ window.__tabMeasurement={firstPaintOpportunityMs:first,contentReadyMs:ready,usableSettleMs:now-begin,maxFrameGapMs:gap,frames,success:stable>=3};return; }
          requestAnimationFrame(frame);
        };requestAnimationFrame(frame);
      };document.addEventListener(event,start,true);return true;
    })()`);
    if (method === "key") await keyActivate(selector);
    else await click(selector);
    const measured = await until(
      () => evaluate("window.__tabMeasurement"),
      `trusted ${method} ${kind}/${key}`,
    );
    assert.ok(
      measured.success,
      `${kind}/${key}/${method} did not settle: ${JSON.stringify(measured)}`,
    );
    assert.ok(
      (await evaluate(
        `document.querySelectorAll(${JSON.stringify(kind === "workspace" ? "[data-work-tab][aria-selected=true]" : ".review-workbench-tab[aria-pressed=true]")}).length`,
      )) === 1,
      "one active tab",
    );
    if (method === "key") {
      measured.focus = await evaluate(
        `(()=>{const e=document.activeElement;return {target:e===document.querySelector(${JSON.stringify(selector)}),body:e===document.body,visible:(${visible})(e)};})()`,
      );
      // Repositories may intentionally move focus to its search field; MR
      // section controls retain keyboard focus on the selected section.
      assert.ok(
        measured.focus.visible && !measured.focus.body,
        "keyboard focus remains visible",
      );
      if (kind === "mr")
        assert.ok(
          measured.focus.target,
          "selected MR section keeps keyboard focus",
        );
    }
    // Keep the input timing separate from the shared 200 ms decorative seat.
    await delay(230);
    return { key, method, cycle, ...measured };
  }
  const stats = (samples, field) => {
    const a = samples.map((s) => s[field]).sort((x, y) => x - y);
    const middle =
      (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
    return {
      count: a.length,
      p50Ms: Number(middle.toFixed(1)),
      p95Ms: Number(a[Math.ceil(a.length * 0.95) - 1].toFixed(1)),
    };
  };
  for (const variant of [
    { kind: "workspace", layout: "horizontal", dark: false, large: false },
    { kind: "workspace", layout: "vertical", dark: false, large: false },
    { kind: "workspace", layout: "compact", dark: true, large: false },
    { kind: "mr", layout: "horizontal", dark: false, large: false },
    { kind: "mr", layout: "vertical", dark: false, large: true },
    { kind: "mr", layout: "compact", dark: true, large: true },
    { kind: "mr", layout: "compact", dark: false, large: false, reduced: true },
  ]) {
    const { kind, layout, dark, large, reduced = false } = variant;
    const keys =
      kind === "workspace"
        ? ["repositories", "home"]
        : ["commits", "files", "review", "conversation"];
    const url =
      base +
      (kind === "workspace"
        ? `/test/desktop-layout-browser/fixture.html?page=mywork&motion=1&layout=${layout}&dark=${dark ? 1 : 0}`
        : `/test/apple-review-browser/fixture.html?mode=conversation&docs=1&layout=${layout}&theme=${dark ? "dark" : "light"}${large ? "&prefs-demo=1" : ""}`);
    await send("Emulation.setDeviceMetricsOverride", {
      width: layout === "compact" ? 1024 : 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Emulation.setEmulatedMedia", {
      features: [
        {
          name: "prefers-reduced-motion",
          value: reduced ? "reduce" : "no-preference",
        },
      ],
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)}&&${selectorVisible(content[keys.at(-1)])}`,
        ),
      `${kind}/${layout} initial`,
    );
    await delay(350);
    const measures = [];
    for (let cycle = 0; cycle < (reduced ? 2 : 6); cycle++) {
      for (const key of keys)
        measures.push(
          await sample(kind, key, cycle % 2 ? "key" : "click", cycle),
        );
    }
    const warm = measures.filter((s) => s.cycle > 0),
      cold = measures.filter((s) => s.cycle === 0);
    const metrics = (rows) =>
      Object.fromEntries(
        [
          "firstPaintOpportunityMs",
          "contentReadyMs",
          "usableSettleMs",
          "maxFrameGapMs",
        ].map((field) => [field, stats(rows, field)]),
      );
    const summary = {
      ...variant,
      measures,
      cold: metrics(cold),
      warm: metrics(warm),
      perTab: Object.fromEntries(
        keys.map((key) => [key, metrics(warm.filter((m) => m.key === key))]),
      ),
    };
    if (kind === "mr") {
      // Real diff body must be usable; preserve the SAME visible scroller
      // through rapid actual presses, not a hidden duplicate or a new mount.
      await click(buttons(kind, "files"));
      await until(() => evaluate(selectorVisible(content.files)), "diff rows");
      const original = await evaluate(
        `(()=>{const e=[...document.querySelectorAll('[data-mr-review-scroller]')].find(${visible});window.__tabDiff=e; e.scrollTop=Math.min(150,e.scrollHeight-e.clientHeight); return e.scrollTop;})()`,
      );
      const coords = await Promise.all(
        ["conversation", "commits", "files"].map((k) =>
          position(buttons(kind, k)),
        ),
      );
      // No readiness wait between clicks: dispatch native browser input in order.
      for (const point of coords) {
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
      }
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-review-section="files"]')?.getAttribute('aria-pressed')==='true'&&${selectorVisible(content.files)}`,
          ),
        "last rapid section wins",
      );
      if (!baseline) {
        const retained = await evaluate(
          `(()=>{const e=[...document.querySelectorAll('[data-mr-review-scroller]')].find(${visible});return {same:e===window.__tabDiff,offset:e.scrollTop,visiblePanels:[...document.querySelectorAll('[data-review-changes-panel]')].filter(${visible}).length};})()`,
        );
        assert.ok(
          retained.same && retained.visiblePanels === 1,
          "retained exactly one visible diff pane",
        );
        assert.ok(
          original > 0 && Math.abs(retained.offset - original) <= 4,
          `same-file scroll remains on return: ${original} → ${retained.offset}`,
        );
      }
      if (captures) {
        const { data } = await send("Page.captureScreenshot", {
          format: "png",
        });
        await writeFile(
          path.join(
            captures,
            `mr-${layout}-${dark ? "dark" : "light"}-${reduced ? "reduced" : "motion"}.png`,
          ),
          Buffer.from(data, "base64"),
        );
      }
      await click(buttons(kind, "conversation"));
      await until(
        () => evaluate(selectorVisible(content.conversation)),
        "conversation after rapid switching",
      );
      if (!baseline)
        assert.ok(
          await evaluate(
            `document.querySelector('[data-review-changes-panel]')?.hidden&&document.querySelector('[data-review-changes-panel]')?.inert&&!(${selectorVisible(content.files)})`,
          ),
          "hidden diff is inert and excluded from active content",
        );
    } else {
      const coords = await Promise.all(
        ["repositories", "home", "repositories"].map((k) =>
          position(buttons(kind, k)),
        ),
      );
      for (const point of coords) {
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
      }
      await until(
        () =>
          evaluate(
            `document.querySelector('#work-tab-repositories')?.getAttribute('aria-selected')==='true'&&${selectorVisible(content.repositories)}`,
          ),
        "last rapid workspace tab wins",
      );
      if (captures) {
        const { data } = await send("Page.captureScreenshot", {
          format: "png",
        });
        await writeFile(
          path.join(
            captures,
            `workspace-${layout}-${dark ? "dark" : "light"}.png`,
          ),
          Buffer.from(data, "base64"),
        );
      }
    }
    if (reduced)
      assert.ok(
        await evaluate(
          `!document.querySelector('[data-glass-selection][data-glass-animate=true]')`,
        ),
        "reduced motion skips seat transition",
      );
    results.push(summary);
    console.log(
      `${kind}/${layout}/${large ? "104 files" : "small"} ${JSON.stringify(summary.warm)}`,
    );
  }
  const report = {
    schemaVersion: 1,
    browser: version.product,
    scope:
      "Production-component Chromium fixtures; trusted input to rAF first visible selection, visible target content and three consecutive usable frames. Does not claim physical display or native runtime timing.",
    results,
  };
  const output = process.env.GE_TAB_PERF_OUTPUT;
  if (output) {
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, JSON.stringify(report, null, 2) + "\n");
  }
} finally {
  // Chromium can still flush storage after the WebSocket closes. Wait for
  // actual exit before removing the isolated test profile, including bounded
  // fallback signals; never turn cleanup failure into successful evidence.
  const exited = () =>
    !chrome ||
    chrome.pid === undefined ||
    chrome.exitCode !== null ||
    chrome.signalCode !== null;
  async function waitForChromeExit(timeout) {
    if (exited()) return true;
    return new Promise((resolve) => {
      const finish = (success) => {
        clearTimeout(timer);
        chrome.removeListener("exit", onExit);
        resolve(success);
      };
      const onExit = () => finish(true);
      const timer = setTimeout(() => finish(exited()), timeout);
      chrome.once("exit", onExit);
    });
  }
  try {
    if (!exited()) {
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            id: Number.MAX_SAFE_INTEGER,
            method: "Browser.close",
          }),
        );
        await waitForChromeExit(3000);
      }
      if (!exited()) {
        chrome.kill("SIGTERM");
        await waitForChromeExit(3000);
      }
      if (!exited()) {
        chrome.kill("SIGKILL");
        assert.ok(
          await waitForChromeExit(3000),
          "Chromium failed to exit during fixture cleanup",
        );
      }
    }
  } finally {
    socket?.close();
    server?.closeAllConnections();
    await new Promise((resolve) =>
      server ? server.close(resolve) : resolve(),
    );
  }
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
}
