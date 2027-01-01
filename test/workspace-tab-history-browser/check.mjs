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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-workspace-history-"));
const savedDist = process.env.WORKSPACE_HISTORY_FIXTURE_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
const keepBuild = process.env.WORKSPACE_HISTORY_KEEP_BUILD === "1";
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
  if (process.env.WORKSPACE_HISTORY_REUSE === "1") {
    assert.ok(
      savedDist,
      "WORKSPACE_HISTORY_REUSE needs WORKSPACE_HISTORY_FIXTURE_DIST",
    );
    await readFile(
      path.join(dist, "test/workspace-tab-history-browser/fixture.html"),
    );
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        minify: false,
        reportCompressedSize: false,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve(
            "test/workspace-tab-history-browser/fixture.html",
          ),
        },
      },
    });
    if (savedDist)
      console.log("Saved workspace history fixture build: " + dist);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/workspace-tab-history-browser/fixture.html`;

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
  for (const layout of ["horizontal", "vertical", "compact"]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: layout === "compact" ? 1024 : 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url: fixture + "?layout=" + layout });
    await until(
      () =>
        evaluate(
          `document.querySelector('.work-layout-toggle')?.dataset.layout === '${layout}'`,
        ),
      layout + " chrome",
    );
    const geometry = await evaluate(`(() => {
      const group = document.querySelector('.work-layout-controls');
      const toolbar = group.closest('.work-titlebar-tabs');
      const box = el => { const {x,y,width,height}=el.getBoundingClientRect(); return {x,y,width,height,center:y+height/2}; };
      return {buttons:[...group.querySelectorAll('button')].map(box), icons:[...group.querySelectorAll('svg')].map(box), bar:box(toolbar), lights:box(toolbar.querySelector('.work-titlebar-lights')), clip:box(group)};
    })()`);
    assert.equal(geometry.buttons.length, 3);
    assert.equal(geometry.icons.length, 3);
    for (const b of geometry.buttons) {
      assert.equal(b.height, geometry.buttons[0].height);
      assert.ok(Math.abs(b.center - geometry.bar.center) < 1);
      assert.ok(Math.abs(b.center - geometry.lights.center) < 1);
    }
    for (const icon of geometry.icons) {
      assert.equal(icon.width, geometry.icons[0].width);
      assert.equal(icon.height, geometry.icons[0].height);
      assert.ok(Math.abs(icon.center - geometry.lights.center) < 1);
    }
    assert.ok(
      geometry.buttons[0].x < geometry.buttons[1].x &&
        geometry.buttons[1].x < geometry.buttons[2].x,
    );
    assert.equal(
      await evaluate(`document.querySelectorAll('.work-tab-history').length`),
      2,
    );
    const click = async (selector) => {
      const point = await evaluate(
        `(() => { const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`,
      );
      await send("Input.dispatchMouseEvent", {
        type: "mousePressed",
        ...point,
        button: "left",
        clickCount: 1,
      });
      await send("Input.dispatchMouseEvent", {
        type: "mouseReleased",
        ...point,
        button: "left",
        clickCount: 1,
      });
    };
    await click('[id="work-tab-repositories"]');
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-fixture-view]')?.dataset.fixtureView === 'welcome'`,
        ),
      "Repositories visit",
    );
    await click(".work-tab-history:nth-of-type(2)");
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-fixture-view]')?.dataset.fixtureView === 'mywork'`,
        ),
      "Back visit",
    );
    await click(".work-tab-history:nth-of-type(3)");
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-fixture-view]')?.dataset.fixtureView === 'welcome'`,
        ),
      "Forward visit",
    );
    console.log(JSON.stringify({ layout, ...geometry }));
    evidence(
      "GE-APP-004",
      "workspace-visit-history-controls",
      layout + "/light",
    );
  }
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
  if (keepBuild && !savedDist)
    console.log("Retained workspace history fixture build at " + dist);
  else
    await rm(scratch, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 150,
    });
}
