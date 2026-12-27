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

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-a11y-"));
const savedDist = process.env.GE_A11Y_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
let server;
let chrome;
let socket;
let debugSend;
let debugEvaluate;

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
  if (process.env.GE_A11Y_REUSE !== "1")
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: true,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/e2e/global-workspace-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/e2e/global-workspace-browser/fixture.html`;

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
      "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND,EXCLUDE 127.0.0.1",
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
  const network = [];
  const blocked = [];
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
    if (reply.method === "Network.requestWillBeSent")
      network.push(reply.params.request.url);
    if (reply.method === "Fetch.requestPaused") {
      const { requestId, request } = reply.params;
      if (request.url.startsWith(new URL(fixture).origin + "/"))
        void send("Fetch.continueRequest", { requestId }).catch(() => {});
      else {
        blocked.push(request.url);
        void send("Fetch.failRequest", {
          requestId,
          errorReason: "BlockedByClient",
        }).catch(() => {});
      }
    }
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

  debugSend = send;
  debugEvaluate = evaluate;
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const origin = new URL(fixture).origin;

  const keys = {
    Tab: 9,
    Enter: 13,
    Escape: 27,
    " ": 32,
    "=": 187,
    "-": 189,
    0: 48,
    k: 75,
  };
  async function key(key, code = key, modifiers = 0) {
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        modifiers,
        windowsVirtualKeyCode: keys[key] ?? 0,
        ...(type === "keyDown" && modifiers === 0 && key === " "
          ? { text: " ", unmodifiedText: " " }
          : {}),
      });
  }
  const active = () =>
    evaluate(
      `(()=>{const e=document.activeElement;return {label:e?.getAttribute("aria-label"),role:e?.getAttribute("role"),text:e?.textContent?.trim().slice(0,100),visible:e?.matches(":focus-visible"),rect:e?.getBoundingClientRect().toJSON(),inDialog:!!e?.closest('[role="dialog"]')}})()`,
    );
  const ax = async () =>
    (await send("Accessibility.getFullAXTree")).nodes.filter((n) => !n.ignored);
  const prop = (node, key) =>
    node.properties?.find((p) => p.name === key)?.value?.value;
  const axHas = (nodes, role, name) =>
    nodes.some((n) => n.role?.value === role && n.name?.value === name);
  const axFocused = async (role, name) =>
    until(
      async () =>
        (await ax()).some(
          (n) =>
            n.role?.value === role &&
            n.name?.value === name &&
            prop(n, "focused") === true,
        ),
      "AX focused " + name,
    );
  const nativeCalls = () =>
    evaluate('JSON.parse(document.documentElement.dataset.fixtureCalls??"[]")');
  const saved = () =>
    evaluate(
      'JSON.parse(sessionStorage.getItem("fixture-global-workspace-native-settings")??"null")',
    );
  const waitZoom = async (level) =>
    until(
      async () =>
        (await saved())?.zoom === level &&
        (await nativeCalls()).some(
          (c) =>
            c.command === "plugin:webview|set_webview_zoom" &&
            c.args.value === level,
        ) &&
        (await evaluate(
          `document.querySelector('[data-slot="button-group"] [role="status"]')?.innerText.includes("${Math.round(level * 100)}%")`,
        )),
      "real zoom control " + level,
    );
  await send("Accessibility.enable");
  await send("Page.navigate", { url: fixture + "?theme=light" });
  await until(
    () => evaluate(`!!document.querySelector('button[aria-label="Zoom out"]')`),
    "appearance controls",
  );
  const nodes = await ax();
  assert.ok(
    axHas(nodes, "group", "Interface zoom"),
    "Chromium AX names the Zoom group",
  );
  for (const name of ["Zoom out", "Zoom in", "Reset zoom"])
    assert.ok(axHas(nodes, "button", name), "AX exposes " + name);
  assert.ok(axHas(nodes, "combobox", "Theme"));
  assert.ok(axHas(nodes, "combobox", "Interface language"));
  const statusNode = nodes.find(
    (n) =>
      n.role?.value === "status" &&
      prop(n, "live") === "polite" &&
      n.childIds?.some((id) =>
        nodes.some((c) => c.nodeId === id && c.name?.value.includes("100%")),
      ),
  );
  assert.ok(statusNode, "AX status politesse");
  // Navigate by real Tab from the initial document, never programmatic focus.
  const traversal = [];
  for (let i = 0; i < 80; i++) {
    await key("Tab");
    const f = await active();
    traversal.push(f.label || f.text || f.role);
    if (f.label === "Zoom out") break;
  }
  assert.equal((await active()).label, "Zoom out", JSON.stringify(traversal));
  assert.equal((await active()).visible, true);
  await axFocused("button", "Zoom out");
  await key("Tab");
  assert.equal((await active()).label, "Zoom in");
  assert.equal((await active()).visible, true);
  await axFocused("button", "Zoom in");
  await key(" ", "Space");
  await waitZoom(1.1);
  assert.equal((await active()).label, "Zoom in");
  await key("=", "Equal", 2);
  await waitZoom(1.25);
  const enlargedAx = await ax();
  assert.ok(
    enlargedAx.some(
      (n) =>
        n.role?.value === "status" &&
        prop(n, "live") === "polite" &&
        n.childIds?.some((id) =>
          enlargedAx.some(
            (c) => c.nodeId === id && c.name?.value.includes("125%"),
          ),
        ),
    ),
    "actual AX zoom status reflects 125%",
  );
  await key("-", "Minus", 2);
  await waitZoom(1.1);
  await key("0", "Digit0", 2);
  await waitZoom(1);
  assert.equal((await active()).label, "Zoom in");
  assert.ok(
    (await ax()).some(
      (n) =>
        n.role?.value === "button" &&
        n.name?.value === "Reset zoom" &&
        prop(n, "disabled") === true,
    ),
  );
  assert.deepEqual(
    await evaluate(
      'JSON.parse(document.documentElement.dataset.fixtureUnexpected??"[]")',
    ),
    [],
  );
  evidence(
    "GE-NAT-008",
    "chromium-ax-appearance-names-keyboard-focus-visible-live-zoom-and-action-boundary",
    "light",
  );
  // Keyboard-open real palette over focused settings control; Tab containment
  // and Escape must dismiss. Focus return for this triggerless palette is a
  // separate known gap (focus landed on body in the observed Chromium run);
  // do not count this as return-focus evidence.
  await key("k", "KeyK", 2);
  await until(
    () =>
      evaluate(
        `document.activeElement?.getAttribute("aria-label")==="Search commands"&&!!document.activeElement.closest('[role="dialog"]')`,
      ),
    "actual modal initial focus",
  );
  const modalAx = await ax();
  assert.ok(axHas(modalAx, "dialog", "Command palette"));
  await axFocused("textbox", "Search commands");
  for (let i = 0; i < 4; i++) {
    await key("Tab");
    assert.equal((await active()).inDialog, true);
  }
  for (let i = 0; i < 4; i++) {
    await key("Tab", "Tab", 8);
    assert.equal((await active()).inDialog, true);
  }
  await key("Escape");
  await until(
    () => evaluate(`!document.querySelector('[role="dialog"]')`),
    "palette closed by Escape",
  );
  assert.deepEqual(
    await evaluate(
      'JSON.parse(document.documentElement.dataset.fixtureUnexpected??"[]")',
    ),
    [],
  );
  evidence(
    "GE-NAT-008",
    "chromium-ax-command-palette-modal-initial-focus-tab-trap-escape-dismissal",
    "light",
  );
  assert.deepEqual(blocked, [], "no external network");
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_A11Y_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_A11Y_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    console.error(
      await debugEvaluate(
        "JSON.stringify({active:document.activeElement?.outerHTML.slice(0,1000),body:document.body?.innerText.slice(0,6000),unexpected:document.documentElement.dataset.fixtureUnexpected,calls:document.documentElement.dataset.fixtureCalls?.slice(-10000)})",
      ),
    );
  } catch {}
  throw error;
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
