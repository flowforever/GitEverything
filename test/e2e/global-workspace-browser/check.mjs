// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-global-workspace-"));
const savedDist = process.env.GE_GLOBAL_DIST;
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
  if (process.env.GE_GLOBAL_REUSE !== "1")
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

  // Use actual pointer events, not directly invoking app callbacks.
  async function target(kind, name) {
    return until(
      () =>
        evaluate(`(() => {
      const elements = [...document.querySelectorAll(${JSON.stringify(kind)})].filter(el => {
        const label = el.getAttribute("aria-label") || el.textContent.trim();
        return label === ${JSON.stringify(name)} && el.getClientRects().length && !el.disabled;
      });
      if (elements.length !== 1) return null;
      elements[0].scrollIntoView({block:"center"});
      const r = elements[0].getBoundingClientRect();
      return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`),
      kind + " " + name,
    );
  }
  async function click(kind, name) {
    const { x, y } = await target(kind, name);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  }
  const calls = () =>
    evaluate(
      "JSON.parse(document.documentElement?.dataset.fixtureCalls || '[]')",
    );
  const settings = () =>
    evaluate(
      "JSON.parse(sessionStorage.getItem('fixture-global-workspace-native-settings')||'null')",
    );
  const layout = () =>
    evaluate(
      "JSON.parse(localStorage.getItem('giteverything.work-tab-layout')||'null')",
    );
  const readMode = () =>
    evaluate("document.querySelector('.work-layout-toggle')?.dataset.layout");
  const has = (selector) =>
    evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const hasText = (text) =>
    evaluate(`document.body?.innerText.includes(${JSON.stringify(text)})`);
  const selected = () =>
    evaluate(
      "document.querySelector('[data-work-tab][aria-selected=true]')?.dataset.workTab",
    );
  const inputChecked = (mode) =>
    evaluate(
      `document.querySelector('input[type=radio][value=${mode}]')?.checked===true`,
    );
  const assertMode = async (mode) => {
    await until(
      async () => (await readMode()) === mode && (await inputChecked(mode)),
      "selected real layout " + mode,
    );
    const stored = await layout();
    if (stored) {
      assert.equal(stored.vertical, mode !== "horizontal");
      assert.equal(stored.railCollapsed, mode === "compact");
    }
    assert.equal(await has("#work-vertical-sidebar"), mode !== "horizontal");
  };
  async function clickSelector(selector) {
    const { x, y } = await until(
      () =>
        evaluate(
          `(() => {const el=document.querySelector(${JSON.stringify(selector)});if(!el||!el.getClientRects().length||el.disabled)return null; el.scrollIntoView({block:"center"});const r=el.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;const hit=document.elementFromPoint(x,y);return hit&&(hit===el||el.contains(hit))?{x,y}:null})()`,
        ),
      "clickable " + selector,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      clickCount: 1,
    });
  }
  async function key(key, code = key, modifiers = 0, text) {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      modifiers,
      ...(text === undefined ? {} : { text, unmodifiedText: text }),
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      modifiers,
    });
  }
  async function type(text) {
    await send("Input.insertText", { text });
  }
  async function reload() {
    assert.deepEqual(
      await evaluate(
        "JSON.parse(document.documentElement.dataset.fixtureUnexpected||'[]')",
      ),
      [],
    );
    await send("Page.reload", { ignoreCache: true });
    await until(
      () => has("input[type=radio][value=horizontal]"),
      "real Settings after reload",
      30000,
    );
  }
  async function dragSidebar(delta) {
    const start = await until(
      () =>
        evaluate(
          `(()=>{let e=document.querySelector('.work-rail-resizer');if(!e)return null;const r=e.getBoundingClientRect();const x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "visible rail separator",
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...start });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...start,
      button: "left",
      buttons: 1,
      clickCount: 1,
    });
    for (let i = 1; i <= 5; i++)
      await send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        x: start.x + (delta * i) / 5,
        y: start.y,
        button: "left",
        buttons: 1,
      });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: start.x + delta,
      y: start.y,
      button: "left",
      clickCount: 1,
    });
  }
  async function assertVisibleBounds(selector) {
    const b = await evaluate(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,w:r.width,h:r.height,iw:innerWidth,ih:innerHeight}})()`,
    );
    assert.ok(
      b &&
        b.w > 0 &&
        b.h > 0 &&
        b.x >= -1 &&
        b.y >= -1 &&
        b.right <= b.iw + 1 &&
        b.bottom <= b.ih + 1,
      JSON.stringify(b),
    );
  }
  const variant = "light/1440-to-900";
  await send("Page.navigate", { url: fixture + "?theme=light" });
  await until(
    () => has("input[type=radio][value=horizontal]"),
    "real global workspace settings",
    30000,
  );
  await assertMode("horizontal");
  await clickSelector("input[type=radio][value=vertical]");
  await assertMode("vertical");
  await dragSidebar(76);
  await until(
    async () => (await layout())?.railWidth >= 310,
    "pointer resize committed",
  );
  const railWidth = (await layout()).railWidth;
  assert.ok(railWidth <= 400);
  // A focused accessible separator responds to keyboard without cycling tabs.
  await clickSelector(".work-rail-resizer");
  await key("ArrowRight");
  await until(
    async () => (await layout()).railWidth === Math.min(400, railWidth + 8),
    "keyboard resize",
  );
  const resized = (await layout()).railWidth;
  await clickSelector(".work-layout-toggle");
  await assertMode("compact");
  assert.equal(await has(".work-rail-resizer"), false);
  await reload();
  await assertMode("compact");
  assert.equal((await layout()).railWidth, resized);
  await clickSelector(".work-layout-toggle");
  await assertMode("horizontal");
  await clickSelector(".work-layout-toggle");
  await assertMode("vertical");
  await until(
    () =>
      evaluate(
        `Number(document.querySelector('.work-rail-resizer')?.getAttribute('aria-valuenow'))===${resized}`,
      ),
    "restored width",
  );
  assert.equal((await layout()).railWidth, resized);
  evidence(
    "GE-APP-003",
    "real-layout-picker-titlebar-pointer-keyboard-and-reload",
    variant,
  );

  // The same real settings controls drive native WebView zoom; only IPC and
  // store persistence are synthetic; no claim of actual platform window zoom.
  await clickSelector('button[aria-label="Zoom in"]');
  await until(
    async () => (await settings())?.zoom === 1.1,
    "zoom settings persisted",
    10000,
  ).catch(async (e) => {
    console.error("ZOOM DEBUG", await settings(), await calls());
    throw e;
  });
  await until(
    async () =>
      (await calls()).some(
        (c) =>
          c.command === "plugin:webview|set_webview_zoom" &&
          c.args.value === 1.1,
      ),
    "real native boundary zoom request",
  );
  assert.equal(await evaluate("Number(localStorage.getItem('gd-zoom'))"), 1.1);
  await reload();
  await until(
    () =>
      evaluate(
        "Math.abs(Number(document.documentElement.style.getPropertyValue('--gd-chrome-zoom'))-1/1.1)<1e-6",
      ),
    "restored zoom and chrome compensation",
  );
  await clickSelector('button[aria-label="Reset zoom"]');
  await until(
    async () =>
      (await settings())?.zoom === 1 &&
      (await evaluate("Number(localStorage.getItem('gd-zoom'))===1")),
    "zoom reset mirror",
  );
  await until(
    async () =>
      (await calls()).some(
        (c) =>
          c.command === "plugin:webview|set_webview_zoom" && c.args.value === 1,
      ),
    "native reset request",
  );
  evidence(
    "GE-APP-003",
    "real-interface-zoom-persist-reload-native-boundary-reset",
    variant,
  );

  // The app-wide keyboard listener, real Command Palette and tab bar; no
  // direct call to application actions from CDP.
  assert.equal(await selected(), "settings");
  await key("k", "KeyK", 2);
  await until(
    () => has("[role=dialog] input"),
    "command palette opened by Ctrl+K",
  );
  await type("Open user guide");
  await until(() => hasText("Open user guide"), "filtered user-guide action");
  await key("Enter");
  await until(
    () => has('input[aria-label="Search help"]'),
    "actual Help content opened",
  );
  assert.equal(await selected(), "help");
  assert.equal(
    await evaluate("document.querySelectorAll('[data-work-tab=help]').length"),
    1,
  );
  await key("F1");
  assert.equal(
    await evaluate("document.querySelectorAll('[data-work-tab=help]').length"),
    1,
  );
  assert.equal(await selected(), "help");
  await clickSelector('input[aria-label="Search help"]');
  await type("zzNoTopicFixture0401");
  await until(
    () => hasText("No matching help topics"),
    "actual empty help result",
  );
  await key("Escape");
  await until(
    () =>
      evaluate(
        `document.querySelector('input[aria-label="Search help"]').value===''`,
      ),
    "Escape clears search without switching",
  );
  assert.equal(await selected(), "help");
  // Ctrl+Shift+] cycles globally; editable text is not overwritten by Tab
  // navigation, and typed ordinary letters don't trigger actions.
  await type("code");
  assert.equal(await selected(), "help");
  await clickSelector("[data-work-tab=settings]");
  await until(
    () => inputChecked("vertical"),
    "Settings restored by actual tab",
  );
  await key("]", "BracketRight", 10);
  await until(
    async () =>
      (await selected()) === "help" &&
      (await has('input[aria-label="Search help"]')),
    "keyboard next opens exact Help",
  );
  await key("[", "BracketLeft", 10);
  await until(
    async () =>
      (await selected()) === "settings" && (await inputChecked("vertical")),
    "keyboard previous returns exact Settings",
  );
  await clickSelector('button[aria-label="Close Help tab"]');
  await until(
    async () => !(await has("[data-work-tab=help]")),
    "actual Help tab closed",
  );
  assert.equal(await selected(), "settings");
  evidence(
    "GE-APP-008",
    "real-command-palette-and-global-tab-shortcuts-editable-search",
    variant,
  );
  evidence(
    "GE-APP-004",
    "real-settings-help-tab-dedupe-close-and-selection",
    variant,
  );

  // Real language selector saves through serialized store writes; localized
  // shell and help controls are checked immediately and after reload.
  async function clickLanguage(preference) {
    const label = await until(
      () =>
        evaluate(
          `(()=>{const label=[...document.querySelectorAll('span[id]')].find(e=>['Interface language','界面语言'].includes(e.textContent.trim()));if(!label)return null;return label.id})()`,
        ),
      "language labelled control",
    );
    await clickSelector(`[role=combobox][aria-labelledby="${label}"]`);
    await click("[role=option]", preference);
  }
  await clickLanguage("简体中文");
  await until(
    async () =>
      (await settings())?.uiLanguage === "zh-CN" && (await hasText("界面语言")),
    "persisted Chinese setting",
  );
  await until(
    () => evaluate("document.documentElement.lang==='zh-CN'"),
    "Chinese document language",
  );
  await reload();
  await until(() => hasText("界面语言"), "Chinese persisted after reload");
  await key("F1");
  await until(
    () => has('input[aria-label="搜索帮助"]'),
    "localized Help control",
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 900,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await assertVisibleBounds('input[aria-label="搜索帮助"]');
  await clickSelector('input[aria-label="搜索帮助"]');
  await type("Code navigation");
  await until(
    () => has("[data-rail-item=code-navigation]"),
    "help search finds exact guide topic",
  );
  await clickSelector("[data-rail-item=code-navigation]");
  await until(
    () =>
      evaluate(
        "document.querySelector('.gd-help-surface main h1')?.textContent.trim()==='Code navigation'",
      ),
    "exact production guide selected",
  );
  await assertVisibleBounds(".gd-help-surface");
  await clickSelector('input[aria-label="搜索帮助"]');
  await key("Escape");
  await until(
    () =>
      evaluate(
        `document.querySelector('input[aria-label="搜索帮助"]')?.value===''`,
      ),
    "clear localized help query",
  );
  // The supported in-app guide has localized topic labels but shares a single
  // English Markdown body. Search by a real Chinese label and verify the exact
  // topic, then compare that same body after returning to English. The actual
  // Online manual menu uses the separate locale-aware external documentation.
  async function readRepoGuide(searchLabel, queryText, topicLabel) {
    await clickSelector('input[aria-label="' + searchLabel + '"]');
    await type(queryText);
    await until(
      () =>
        evaluate(
          `(()=>{const e=document.querySelector('[data-rail-item=repositories]');return !!e&&e.textContent.trim()===${JSON.stringify(topicLabel)}})()`,
        ),
      "localized exact Repositories topic",
    );
    await clickSelector("[data-rail-item=repositories]");
    await until(
      () =>
        evaluate(
          "document.querySelector('.gd-help-surface main h1')?.textContent.trim()==='Repositories'",
        ),
      "exact production repository guide body",
    );
    const article = await evaluate(
      `(()=>{const m=document.querySelector('.gd-help-surface main');return {heading:m.querySelector('h1').textContent.trim(),body:[...m.querySelectorAll('h1,h2,h3,p,li')].map(e=>e.textContent.trim()).filter(Boolean)}})()`,
    );
    assert.equal(article.heading, "Repositories");
    assert.ok(
      article.body.length > 10,
      "guide content is not merely a heading",
    );
    await assertVisibleBounds('input[aria-label="' + searchLabel + '"]');
    await assertVisibleBounds(".gd-help-surface");
    return article;
  }
  async function onlineGuide(label, expectedUrl) {
    await clickSelector("[data-work-tab=repositories]");
    await until(
      () => has(".repositories-workbench"),
      "real Repositories screen",
    );
    const before = (await calls()).filter(
      (c) => c.command === "plugin:opener|open_url",
    ).length;
    await clickSelector('button[aria-label="More repository actions"]');
    await click("[role=menuitem]", label);
    await until(
      async () =>
        (await calls()).filter((c) => c.command === "plugin:opener|open_url")
          .length ===
        before + 1,
      "locale-specific native online manual request",
    );
    const row = (await calls())
      .filter((c) => c.command === "plugin:opener|open_url")
      .at(-1);
    assert.equal(row.args.url, expectedUrl);
    assert.equal(await selected(), "repositories");
    assert.deepEqual(blocked, []);
  }
  const chineseRepoGuide = await readRepoGuide("搜索帮助", "仓库", "仓库");
  await onlineGuide("在线手册", "https://flowforever.github.io/GitEverything/");
  await clickSelector("[data-work-tab=settings]");
  await until(() => hasText("界面语言"), "settings returned");
  await clickLanguage("English");
  await until(
    async () =>
      (await settings())?.uiLanguage === "en" &&
      (await hasText("Interface language")),
    "English restored",
  );
  await until(
    () => evaluate("document.documentElement.lang==='en'"),
    "English document language",
  );
  assert.equal(
    await evaluate("document.documentElement.dataset.fixtureUnexpected||'[]'"),
    "[]",
  );
  assert.deepEqual(blocked, []);
  assert.ok(
    network.every((url) => url.startsWith(origin + "/")),
    JSON.stringify(network),
  );
  evidence(
    "GE-APP-010",
    "real-language-persistence-localized-help-search-narrow-and-return",
    variant,
  );
  await onlineGuide(
    "Online manual",
    "https://flowforever.github.io/GitEverything/en/",
  );
  assert.deepEqual(
    (await calls())
      .filter((c) => c.command === "plugin:opener|open_url")
      .map((c) => c.args.url),
    [
      "https://flowforever.github.io/GitEverything/",
      "https://flowforever.github.io/GitEverything/en/",
    ],
  );
  await clickSelector("[data-work-tab=settings]");
  await until(() => inputChecked("vertical"), "real Settings restored");
  await clickSelector("input[type=radio][value=compact]");
  await assertMode("compact");
  await clickSelector('button[aria-label="Zoom in"]');
  await until(
    async () => (await settings())?.zoom === 1.1,
    "real configured zoom",
  );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 640,
    height: 600,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await key("F1");
  await until(
    () => has('input[aria-label="Search help"]'),
    "minimum-width English Help",
  );
  // Help is remounted by the workspace and may retain its query. Clear it
  // through the actual input before testing the English topic selection.
  await clickSelector('input[aria-label="Search help"]');
  await key("Escape");
  const englishRepoGuide = await readRepoGuide(
    "Search help",
    "Repositories",
    "Repositories",
  );
  assert.deepEqual(
    englishRepoGuide,
    chineseRepoGuide,
    "same exact guide content, localized topic labels",
  );
  const viewport = await evaluate(
    `(()=>{const root=document.querySelector('.gd-help-surface'),main=root.querySelector('main'),heading=main.querySelector('h1');const r=root.getBoundingClientRect(),h=heading.getBoundingClientRect();return {viewport:innerWidth,bodyWidth:document.body.scrollWidth,rootWidth:r.width,headingLeft:h.left,headingRight:h.right,rootLeft:r.left,rootRight:r.right,visibleHeight:r.height,mainScroll:main.scrollWidth,mainWidth:main.clientWidth}})()`,
  );
  assert.ok(
    viewport.bodyWidth <= viewport.viewport + 1 &&
      viewport.rootWidth >= 150 &&
      viewport.visibleHeight > 100 &&
      viewport.headingLeft >= viewport.rootLeft - 1 &&
      viewport.headingRight <= viewport.rootRight + 1,
    JSON.stringify(viewport),
  );
  assert.ok(
    viewport.mainScroll <= viewport.mainWidth + 1,
    JSON.stringify(viewport),
  );
  await clickSelector("[data-work-tab=settings]");
  await until(() => inputChecked("compact"), "real Settings at minimum width");
  await clickSelector('button[aria-label="Reset zoom"]');
  await until(async () => (await settings())?.zoom === 1, "restored 100% zoom");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 900,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await clickSelector("input[type=radio][value=vertical]");
  await assertMode("vertical");
  assert.deepEqual(blocked, []);
  assert.equal(
    await evaluate("document.documentElement.dataset.fixtureUnexpected||'[]'"),
    "[]",
  );
  evidence(
    "GE-APP-010",
    "real-bilingual-online-manual-boundary-localized-topic-and-minimum-width",
    "zh-CN/en-900-to-640",
  );
  // Change the actual Settings scheme and verify the corresponding native
  // store preference, applied dark surface and accessible selected control.
  await click("button.gd-color-scheme", "Dark");
  await until(
    async () =>
      (await settings())?.theme === "dark" &&
      (await evaluate("document.documentElement.classList.contains('dark')")),
    "dark scheme persisted and applied",
  );
  await reload();
  await until(
    () =>
      evaluate(
        "document.documentElement.classList.contains('dark') && [...document.querySelectorAll('button.gd-color-scheme')].some(e=>e.textContent.trim()==='Dark'&&e.getAttribute('aria-pressed')==='true')",
      ),
    "dark scheme restored",
  );
  await key("F1");
  await until(() => has('input[aria-label="Search help"]'), "dark help opened");
  await assertVisibleBounds('input[aria-label="Search help"]');
  const darkContrast = await evaluate(
    `(()=>{const heading=document.querySelector('.gd-help-surface main h1');if(!heading)return null;const canvas=document.createElement('canvas');canvas.width=canvas.height=1;const ctx=canvas.getContext('2d');const parse=v=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=v;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data]};const luminance=c=>c.slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);const fg=parse(getComputedStyle(heading).color);let n=heading,bg=null;while(n){const pixel=parse(getComputedStyle(n).backgroundColor);if(pixel[3]===255){bg=pixel;break}n=n.parentElement}if(!bg)return null;const [a,b]=[luminance(fg),luminance(bg)].sort((a,b)=>b-a);return {fg,bg,ratio:(a+.05)/(b+.05)}})()`,
  );
  assert.ok(darkContrast?.ratio >= 4.5, JSON.stringify(darkContrast));
  assert.equal(await selected(), "help");
  await clickSelector("[data-work-tab=settings]");
  await until(() => has("button.gd-color-scheme"), "settings restored dark");
  await click("button.gd-color-scheme", "Light");
  await until(
    async () =>
      (await settings())?.theme === "light" &&
      (await evaluate("!document.documentElement.classList.contains('dark')")),
    "light restored",
  );
  assert.equal(
    await evaluate("document.documentElement.dataset.fixtureUnexpected||'[]'"),
    "[]",
  );
  assert.deepEqual(blocked, []);
  evidence(
    "GE-APP-007",
    "real-scheme-setting-persist-reload-dark-help-contrast-and-light-return",
    "dark/900",
  );
  console.log("Global workspace Chromium journeys passed");
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_GLOBAL_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_GLOBAL_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    console.error(
      await debugEvaluate(
        "JSON.stringify({body:document.body?.innerText.slice(0,6000),unexpected:document.documentElement.dataset.fixtureUnexpected,calls:document.documentElement.dataset.fixtureCalls?.slice(-10000)})",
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
