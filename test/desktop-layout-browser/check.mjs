// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, mkdir, writeFile } from "node:fs/promises";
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
  } else await build({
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
    const url = fixture + `?page=${surface}&layout=${layout}&dark=${dark ? 1 : 0}`;
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    const result = await send("Page.navigate", { url });
    assert.ok(!result.errorText, result.errorText);
    await until(() => evaluate(`document.fonts.status === "loaded" && location.href === ${JSON.stringify(url)} && !!document.querySelector(".gd-desktop-content")`), surface);
    if (surface === "mywork") {
      await until(() => evaluate('!!document.querySelector("[data-my-work-url]")'), "actual My Works rows");
    }
    if (surface === "settings") {
      await until(() => evaluate('!!document.querySelector("[data-layout-preview]")'), "actual layout picker");
    }
    const geometry = await evaluate(`(() => {
      const frame=document.querySelector(".gd-desktop-content");
      const rail=document.querySelector(".work-vertical-tabs");
      const rect=(el)=>{const r=el.getBoundingClientRect();return{x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom}};
      return {content:rect(frame),rail:rail?rect(rail):null,bodyWidth:document.body.scrollWidth,bodyHeight:document.body.scrollHeight,railBorder:rail?getComputedStyle(rail).borderRightWidth:null,railRadius:rail?getComputedStyle(rail).borderRadius:null,headerBorder:getComputedStyle(document.querySelector(".work-titlebar-tabs")).borderBottomWidth,uiFont:getComputedStyle(document.body).fontFamily};
    })()`);
    if (captureDir) {
      const capture = await send("Page.captureScreenshot", {format:"png", captureBeyondViewport:false});
      await writeFile(path.join(captureDir,`${surface}-${layout}-${width}-${dark?"dark":"light"}.png`), Buffer.from(capture.data,"base64"));
    }
    assert.ok(geometry.content.width > 0 && geometry.content.right <= width + 1 && geometry.content.bottom <= height + 1, JSON.stringify(geometry));
    assert.ok(geometry.bodyWidth <= width + 1 && geometry.bodyHeight <= height + 1, JSON.stringify(geometry));
    if (layout !== "horizontal") {
      assert.ok(geometry.rail.x >= 5 && geometry.content.x > geometry.rail.right, JSON.stringify(geometry));
      assert.equal(geometry.railBorder, "0px");
      assert.notEqual(geometry.railRadius, "0px");
    } else assert.equal(geometry.rail, null);
    assert.equal(geometry.headerBorder, "0px");
    assert.ok(!geometry.uiFont.includes("JetBrains"), geometry.uiFont);
    console.log(`${surface} / ${layout} ${width}x${height}: ${JSON.stringify(geometry)}`);
  }
} finally {
  if (socket) socket.close();
  if (chrome) chrome.kill();
  if (server) server.close();
  await rm(scratch, {recursive:true,force:true});
}
