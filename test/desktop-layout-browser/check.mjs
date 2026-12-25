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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-desktop-layout-"));
const savedDist = process.env.GE_DESKTOP_FIXTURE_DIST;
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
  if (process.env.GE_DESKTOP_REUSE === "1") {
    assert.ok(savedDist, "GE_DESKTOP_REUSE needs GE_DESKTOP_FIXTURE_DIST");
  } else
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: true,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/desktop-layout-browser/fixture.html"),
        },
      },
    });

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
  const fixture = `http://127.0.0.1:${server.address().port}/test/desktop-layout-browser/fixture.html`;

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

  // Record the real navigation transactions without replacing or skipping
  // their animation. The DOM may contain the new screen while Chrome is still
  // compositing the outgoing snapshot, so a target selector alone is unsafe.
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const stats = { started: 0, pending: 0 };
      window.__geFixtureTransitions = stats;
      if (!document.startViewTransition) return;
      const native = document.startViewTransition;
      document.startViewTransition = function (...args) {
        const transition = Reflect.apply(native, this, args);
        stats.started++;
        stats.pending++;
        const done = () => { stats.pending--; };
        transition.finished.then(done, done);
        return transition;
      };
    })()`,
  });
  const compositorState = `(() => {
    const active = CSS.supports("selector(:active-view-transition)") &&
      document.documentElement.matches(":active-view-transition");
    const finite = document.getAnimations().filter(animation =>
      animation.effect && Number.isFinite(animation.effect.getComputedTiming().endTime) &&
      (animation.pending || animation.playState === "running")
    ).map(animation => animation.animationName || animation.transitionProperty || animation.id || "animation");
    return { ...window.__geFixtureTransitions, active, finite };
  })()`;
  async function waitForCompositor(surface) {
    const first = await evaluate(compositorState);
    const settled = await until(async () => {
      // Observe two actual rendering opportunities, including transitions that
      // took their old-view snapshot before the target DOM was mounted.
      const result = await evaluate(`(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        return ${compositorState};
      })()`);
      return (
        result.pending === 0 &&
        !result.active &&
        result.finite.length === 0 &&
        result
      );
    }, `${surface} compositor idle`);
    assert.equal(settled.pending, 0);
    assert.equal(settled.active, false);
    assert.deepEqual(settled.finite, []);
    console.log(
      `${surface}: navigation compositor ${JSON.stringify(first)} -> ${JSON.stringify(settled)}`,
    );
  }

  const captureDir = process.env.GE_DESKTOP_CAPTURE_DIR;
  if (captureDir) await mkdir(captureDir, { recursive: true });
  for (const [surface, layout, width, height, dark] of [
    ["mywork", "vertical", 1440, 900, false],
    ["mywork", "compact", 1024, 768, false],
    ["repositories", "vertical", 1440, 900, false],
    ["settings", "vertical", 1440, 900, false],
    ["settings", "compact", 1024, 768, true],
    ["help", "horizontal", 1024, 768, false],
  ]) {
    const url =
      fixture + `?page=${surface}&layout=${layout}&dark=${dark ? 1 : 0}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const result = await send("Page.navigate", { url });
    assert.ok(!result.errorText, result.errorText);
    await until(
      () =>
        evaluate(
          `document.fonts.status === "loaded" && location.href === ${JSON.stringify(url)} && !!document.querySelector(".gd-desktop-content")`,
        ),
      surface,
    );
    if (surface === "mywork") {
      await until(
        () => evaluate('!!document.querySelector("[data-my-work-url]")'),
        "actual My Works rows",
      );
    }
    if (surface === "settings") {
      await until(
        () => evaluate('!!document.querySelector("[data-layout-preview]")'),
        "actual layout picker",
      );
    }
    await waitForCompositor(surface);
    if (surface === "settings" || surface === "mywork") {
      // A clean compositor is not enough if two real DOM surfaces overlap.
      // Check the actual controls and their hit targets as well as the count.
      const controls = await evaluate(`(() => {
        const shown = e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden";
        const inspect = e => {
          const r = e.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width/2, r.y + r.height/2);
          return { text:e.textContent.trim(), x:r.x, y:r.y, right:r.right, bottom:r.bottom, width:r.width, height:r.height, hit:e.contains(hit) };
        };
        if (${JSON.stringify(surface)} === "settings") {
          const previews = [...document.querySelectorAll("[data-layout-preview]")].filter(shown);
          const radios = previews.map(e => e.closest("label")?.querySelector('input[type="radio"]')).filter(Boolean);
          const main = document.querySelector(".gd-desktop-content main");
          return { previews:previews.map(e=>inspect(e.closest("label"))), values:radios.map(e=>e.value), checked:radios.filter(e=>e.checked).map(e=>e.value), mainText:main?.innerText ?? "", general:[...document.querySelectorAll(".gd-desktop-content main")].filter(e=>shown(e) && e.innerText.includes("App behavior")).length };
        }
        const header = document.querySelector('[aria-label="My Work controls"]');
        const status = [...header.querySelectorAll('.work-status-switch button')].filter(shown);
        const search = [...header.querySelectorAll('[data-work-filter]')].filter(shown);
        const queues = [...header.querySelectorAll('select[aria-label="Work queues"]')].filter(shown);
        return { status:status.map(inspect), search:search.map(inspect), queues:queues.map(inspect), header:inspect(header) };
      })()`);
      const noOverlap = (boxes) =>
        boxes.every((a, i) =>
          boxes
            .slice(i + 1)
            .every(
              (b) =>
                a.right <= b.x + 1 ||
                b.right <= a.x + 1 ||
                a.bottom <= b.y + 1 ||
                b.bottom <= a.y + 1,
            ),
        );
      if (surface === "settings") {
        assert.deepEqual(controls.values, [
          "horizontal",
          "vertical",
          "compact",
        ]);
        assert.deepEqual(controls.checked, [layout]);
        assert.ok(controls.mainText.includes("Workspace layout"));
        assert.equal(
          controls.general,
          0,
          "General must not remain visible behind Appearance",
        );
        assert.ok(
          controls.previews.every((b) => b.width > 0 && b.height > 0 && b.hit),
          JSON.stringify(controls),
        );
        assert.ok(noOverlap(controls.previews), JSON.stringify(controls));
      } else {
        assert.deepEqual(
          controls.status.map((b) => b.text),
          ["Open", "Merged", "Closed"],
        );
        assert.equal(
          controls.search.length,
          1,
          "only one visible My Work filter",
        );
        assert.equal(controls.queues.length, layout === "compact" ? 1 : 0);
        const boxes = [
          ...controls.status,
          ...controls.search,
          ...controls.queues,
        ];
        assert.ok(
          boxes.every(
            (b) =>
              b.width > 0 &&
              b.height > 0 &&
              b.hit &&
              b.x >= controls.header.x - 1 &&
              b.right <= controls.header.right + 1 &&
              b.y >= controls.header.y - 1 &&
              b.bottom <= controls.header.bottom + 1,
          ),
          JSON.stringify(controls),
        );
        assert.ok(noOverlap(boxes), JSON.stringify(controls));
      }
    }
    const geometry = await evaluate(`(() => {
      const frame=document.querySelector(".gd-desktop-content");
      const rail=document.querySelector(".work-vertical-tabs");
      const rect=(el)=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
      return {content:rect(frame),rail:rail?rect(rail):null,bodyWidth:document.body.scrollWidth,bodyHeight:document.body.scrollHeight,railBorder:rail?getComputedStyle(rail).borderRightWidth:null,railRadius:rail?getComputedStyle(rail).borderRadius:null,headerBorder:getComputedStyle(document.querySelector(".work-titlebar-tabs")).borderBottomWidth,uiFont:getComputedStyle(document.body).fontFamily};
    })()`);
    if (captureDir) {
      const capture = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
      });
      await writeFile(
        path.join(
          captureDir,
          `${surface}-${layout}-${width}-${dark ? "dark" : "light"}.png`,
        ),
        Buffer.from(capture.data, "base64"),
      );
    }
    assert.ok(
      geometry.content.width > 0 &&
        geometry.content.right <= width + 1 &&
        geometry.content.bottom <= height + 1,
      JSON.stringify(geometry),
    );
    assert.ok(
      geometry.bodyWidth <= width + 1 && geometry.bodyHeight <= height + 1,
      JSON.stringify(geometry),
    );
    if (layout !== "horizontal") {
      assert.ok(
        geometry.rail.x >= 5 && geometry.content.x > geometry.rail.right,
        JSON.stringify(geometry),
      );
      assert.equal(geometry.railBorder, "0px");
      assert.notEqual(geometry.railRadius, "0px");
    } else assert.equal(geometry.rail, null);
    assert.equal(geometry.headerBorder, "0px");
    assert.ok(!geometry.uiFont.includes("JetBrains"), geometry.uiFont);
    console.log(
      `${surface} / ${layout} ${width}x${height}: ${JSON.stringify(geometry)}`,
    );
  }
} finally {
  // Closing the websocket/terminating the process is asynchronous. Chromium
  // may still write its profile after the screenshot is saved, producing an
  // ENOTEMPTY race on rm. Ask it to close, then bound each fallback and wait
  // for an actual process exit before deleting its isolated profile.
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
        // No request entry: the response is optional, and the process exit is
        // the completion signal even if Browser.close disconnects the socket.
        socket.send(
          JSON.stringify({ id: Number.MAX_SAFE_INTEGER, method: "Browser.close" }),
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
    await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  }
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 200,
  });
}
