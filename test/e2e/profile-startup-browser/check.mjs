// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "vite";
import { verifyLoadingRecoveryJourney } from "./loading-recovery-journey.mjs";
import { verifyReviewHandoffJourney } from "./review-handoff-journey.mjs";
import { verifyShellOpenJourney } from "./shell-open-journey.mjs";
import { verifyWorkspaceTabJourney } from "./workspace-tab-journey.mjs";

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-profile-startup-"));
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

// The full production App graph is served with Vite's real React compiler
// and styles, on-demand to bound memory under parallel E2E suites. The browser
// still exercises the actual src/main.tsx entry and App, not a copied shell.
try {
  server = await createServer({
    cacheDir: path.join(scratch, "node_modules", ".vite"),
    server: {
      host: "127.0.0.1",
      port: 0,
      strictPort: false,
      hmr: false,
      fs: { allow: [process.cwd(), await realpath("node_modules"), scratch] },
    },
    optimizeDeps: {
      entries: ["test/e2e/profile-startup-browser/fixture.html"],
    },
  });
  await server.listen();
  const fixture = `http://127.0.0.1:${server.httpServer.address().port}/test/e2e/profile-startup-browser/fixture.html`;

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
    if (reply.method === "Runtime.exceptionThrown")
      console.error(
        "Chromium exception",
        JSON.stringify(reply.params.exceptionDetails).slice(0, 4000),
      );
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
      }, 120000);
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
  // Simulate Tauri native bootstrap, before the real main entry evaluates.
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source:
      "Object.defineProperty(globalThis, 'isTauri', {value:true, configurable:true});",
  });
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

  const body = () => evaluate("document.body?.innerText??''");
  const has = (selector) =>
    evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const read = (profile) =>
    evaluate(
      `JSON.parse(sessionStorage.getItem(${JSON.stringify("fixture-profile-" + profile)})||'null')`,
    );
  const calls = () =>
    evaluate("JSON.parse(document.documentElement.dataset.fixtureCalls||'[]')");
  const safe = async () => {
    assert.equal(
      (await calls()).filter((c) => c.note === "forbidden-mutation").length,
      0,
    );
  };
  async function repos() {
    if (!(await has("#work-repositories-panel")))
      await click("button", "Repositories");
    await until(() => has("#work-repositories-panel"), "actual Welcome");
  }
  const main = "/synthetic/orbit-ui";
  const worktree = main + "/.worktrees/nav";
  const row = '[data-repo-path="/synthetic/orbit-ui"] [role="option"]';
  const tabCount = (path) =>
    evaluate(
      `[...document.querySelectorAll("[data-work-tab]")].filter(el=>el.dataset.workTab===${JSON.stringify(JSON.stringify(["repository", path]))}).length`,
    );
  const open = async () => {
    const target = await until(
      () =>
        evaluate(
          `(()=>{let el=document.querySelector(${JSON.stringify(row)});if(!el)return null;let r=el.getBoundingClientRect();return {x:r.x+Math.min(r.width/2,100),y:r.y+r.height/2}})()`,
        ),
      "real recent repo row",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...target,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...target,
      button: "left",
      clickCount: 1,
    });
  };
  await verifyReviewHandoffJourney({
    fixture,
    send,
    evaluate,
    until,
    click,
    evidence,
    calls,
    safe,
  });
  await verifyLoadingRecoveryJourney({
    fixture,
    send,
    evaluate,
    until,
    click,
    evidence,
    repos,
    calls,
    safe,
  });
  await verifyWorkspaceTabJourney({
    fixture,
    send,
    evaluate,
    until,
    click,
    evidence,
    repos,
    read,
    calls,
    safe,
  });
  await verifyShellOpenJourney({
    fixture,
    send,
    evaluate,
    until,
    click,
    evidence,
  });
  await send("Page.navigate", {
    url: fixture + "?profile=fresh&mode=changes",
  });
  await until(
    async () => (await body()).includes("Git not found"),
    "missing Git startup screen",
    120000,
  );
  await click("button", "Retry");
  await until(
    async () =>
      (await calls()).filter((c) => c.command === "check_git_installed")
        .length === 2,
    "real Git retry",
  );
  await repos();
  await until(
    async () => (await body()).includes("No repositories yet."),
    "empty Welcome",
  );
  assert.equal(await has(row), false);
  await safe();
  evidence(
    "GE-APP-001",
    "real-app-fresh-profile-git-retry-empty-welcome",
    "light/1440",
  );

  await click("button", "Open repository");
  await until(
    async () =>
      (await has("#work-repository-panel")) &&
      (await body()).includes("master"),
    "actual repository workspace",
    30000,
  );
  await until(
    async () =>
      (await read("fresh"))?.["settings.json"]?.settings?.recentRepos?.some(
        (r) => r.path === main,
      ),
    "persisted recent repo",
  );
  await safe();
  await send("Page.reload");
  await repos();
  await until(() => has(row), "restored recent repo", 40000);
  assert.equal(
    (await read("fresh"))["settings.json"].settings.recentRepos.filter(
      (r) => r.path === main,
    ).length,
    1,
  );
  await open();
  await until(
    async () =>
      (await has("#work-repository-panel")) &&
      (await body()).includes("master"),
    "reopened real repository",
    30000,
  );
  await repos();
  await open();
  await until(
    async () =>
      (await has("#work-repository-panel")) &&
      (await body()).includes("master"),
    "second open same repository",
    30000,
  );
  assert.equal(
    (await read("fresh"))["settings.json"].settings.recentRepos.filter(
      (r) => r.path === main,
    ).length,
    1,
  );
  assert.equal(await tabCount(main), 1);
  await safe();
  evidence(
    "GE-APP-001",
    "real-app-repository-picker-reload-reopen-no-duplicate-recents",
    "light/1440",
  );

  await send("Page.navigate", {
    url: fixture + "?profile=legacy&mode=changes",
  });
  await repos();
  await until(
    async () => (await body()).includes("Legacy orbit"),
    "legacy alias display",
    40000,
  );
  const legacy = await read("legacy");
  assert.equal(
    legacy["settings.json"].settings.recentRepos[0].alias,
    "Legacy orbit",
  );
  assert.equal(legacy["settings.json"].settings.recentRepos[0].pinned, true);
  assert.equal(
    legacy["last-checkout.json"].malformed.path,
    "keep recovery bytes",
  );
  await open();
  await until(
    async () =>
      (await has("#work-repository-panel")) &&
      (await body()).includes("feat/nav"),
    "legacy repository reopened",
    30000,
  );
  await until(
    async () =>
      (await calls()).some(
        (c) => c.command === "git_status" && c.args?.repoPath === worktree,
      ),
    "exact remembered worktree",
  );
  assert.equal(await tabCount(worktree), 1);
  assert.equal(
    await evaluate("document.documentElement.classList.contains('dark')"),
    true,
  );
  const restored = await read("legacy");
  assert.equal(
    restored["settings.json"].settings.recentRepos[0].alias,
    "Legacy orbit",
  );
  assert.equal(restored["settings.json"].settings.recentRepos[0].pinned, true);
  assert.equal(
    restored["last-checkout.json"].malformed.path,
    "keep recovery bytes",
  );
  await safe();
  evidence(
    "GE-APP-002",
    "real-app-legacy-alias-pin-worktree-malformed-record-preserved",
    "dark/1440",
  );
  // Actual current renderer through main/App on both sides of a synthetic
  // native installed-version change. This is not an installer or binary test.
  const installedVersion = async (expected) => {
    await click("button", "About");
    await until(
      () =>
        evaluate(
          `[...document.querySelectorAll('dt')].some(el=>el.textContent.trim()==='App version'&&el.nextElementSibling?.textContent.trim()===${JSON.stringify(expected)})`,
        ),
      "actual About installed version " + expected,
    );
    assert.ok((await calls()).some((c) => c.command === "plugin:app|version"));
  };
  const toggle = (label) =>
    evaluate(
      `(()=>{const el=[...document.querySelectorAll('label')].find(el=>el.textContent.trim()===${JSON.stringify(label)});return el?.parentElement?.parentElement?.querySelector('[role="switch"]')?.getAttribute('aria-checked')})()`,
    );
  const trayLabel = "Keep running in the tray when the window is closed";
  const savedPreferences = () =>
    read("legacy").then((d) => d["settings.json"].settings);
  const verifyVisiblePreferences = async (tray) => {
    await click("button", "General");
    await until(
      () => toggle(trayLabel).then((v) => v === "true" || v === "false"),
      "visible old/new profile tray toggle",
    );
    assert.equal(await toggle(trayLabel), tray, "saved tray preference UI");
    assert.equal(
      await toggle("Include GitHub pull requests in My Works"),
      "false",
    );
    assert.equal(
      await toggle("Open GitLab MR links from the clipboard"),
      "false",
    );
    assert.equal(await toggle("Hide AI features"), "true");
    assert.equal(
      await toggle("Automatically fetch from your remotes"),
      "false",
    );
  };
  await click("button", "Settings");
  await installedVersion("0.15.111");
  await verifyVisiblePreferences("true");
  const traySwitch = await until(
    () =>
      evaluate(
        `(()=>{const label=[...document.querySelectorAll('label')].find(el=>el.textContent.trim()===${JSON.stringify(trayLabel)});const el=label?.parentElement?.parentElement?.querySelector('[role="switch"]');if(!el)return null;el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`,
      ),
    "visible native tray switch",
  );
  for (const type of ["mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", {
      type,
      ...traySwitch,
      button: "left",
      clickCount: 1,
    });
  }
  await until(
    () => toggle(trayLabel).then((v) => v === "false"),
    "changed tray preference",
  );
  await click("button", "Save changes");
  await until(
    async () => (await savedPreferences()).closeToTray === false,
    "saved old-version preference",
  );
  await until(
    async () => !(await body()).includes("You have unsaved changes"),
    "saved Settings settled",
  );
  const beforeUpgrade = await savedPreferences();
  assert.equal(beforeUpgrade.lastSeenVersion, "0.15.111");
  await safe();

  await send("Page.navigate", {
    url: fixture + "?profile=legacy&mode=changes&installed-version=0.15.112",
  });
  await repos();
  await until(
    async () => (await body()).includes("Legacy orbit"),
    "alias on next version",
  );
  await until(
    async () => (await savedPreferences()).lastSeenVersion === "0.15.112",
    "persisted next-version receipt",
  );
  const afterUpgrade = await savedPreferences();
  for (const key of [
    "theme",
    "uiLanguage",
    "hideAi",
    "myWorkIncludeGitHub",
    "openClipboardMergeRequests",
    "autoFetch",
    "autoCheckUpdates",
    "closeToTray",
    "analyticsEnabled",
    "recentRepos",
  ]) {
    assert.deepEqual(
      afterUpgrade[key],
      beforeUpgrade[key],
      "preserved exact preference " + key,
    );
  }
  await open();
  await until(
    async () =>
      (await has("#work-repository-panel")) &&
      (await body()).includes("feat/nav"),
    "exact remembered worktree on next version",
  );
  assert.equal(await tabCount(worktree), 1);
  assert.equal(
    await evaluate("document.documentElement.classList.contains('dark')"),
    true,
  );
  await click("button", "Settings");
  await installedVersion("0.15.112");
  await verifyVisiblePreferences("false");
  await safe();
  evidence(
    "GE-NAT-004",
    "actual-app-about-version-change-preserves-persisted-profile-and-worktree",
    "dark/1440",
  );

  await repos();
  const beforeCorrupt = (await read("legacy"))["settings.json"];
  await evaluate("sessionStorage.setItem('fixture-profile-corrupt','yes')");
  const menuPoint = await until(
    () =>
      evaluate(
        `(()=>{let el=document.querySelector(${JSON.stringify(row)});if(!el)return null; let r=el.getBoundingClientRect();return {x:r.x+r.width/3,y:r.y+r.height/2}})()`,
      ),
    "legacy repo menu anchor",
  );
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    ...menuPoint,
    button: "right",
    clickCount: 1,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    ...menuPoint,
    button: "right",
    clickCount: 1,
  });
  await click('[role="menuitem"]', "Change alias…");
  await until(() => has('[role="dialog"] input'), "actual alias dialog");
  const input = await evaluate(
    "(()=>{const r=document.querySelector('[role=dialog] input').getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()",
  );
  await send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    ...input,
    button: "left",
    clickCount: 1,
  });
  await send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    ...input,
    button: "left",
    clickCount: 1,
  });
  await send("Input.dispatchKeyEvent", {
    type: "rawKeyDown",
    key: "a",
    code: "KeyA",
    modifiers: 2,
    windowsVirtualKeyCode: 65,
    nativeVirtualKeyCode: 65,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "a",
    code: "KeyA",
    modifiers: 2,
    windowsVirtualKeyCode: 65,
    nativeVirtualKeyCode: 65,
  });
  await send("Input.insertText", { text: "Do not overwrite recoverable data" });
  await until(
    () =>
      evaluate(
        "document.querySelector('[role=dialog] input').value==='Do not overwrite recoverable data'",
      ),
    "typed new alias",
  );
  const baselineCallCount = (await calls()).length;
  await click("button", "Save");
  await until(
    async () => (await body()).includes("EOF while parsing an object"),
    "actual user-visible corrupt settings error",
  );
  assert.equal(await has('[role="dialog"] input'), true);
  assert.deepEqual((await read("legacy"))["settings.json"], beforeCorrupt);
  assert.equal(
    (await calls())
      .slice(baselineCallCount)
      .filter(
        (c) => c.command === "plugin:store|set" && c.args?.key === "settings",
      ).length,
    0,
  );
  await safe();
  evidence(
    "GE-APP-002",
    "real-app-corrupt-settings-refuses-alias-overwrite-visible-error",
    "dark/1440",
  );
  assert.deepEqual(blocked, []);
  assert.ok(
    network.every((u) => u.startsWith(origin + "/") || u.startsWith("data:")),
  );
  console.log("Actual app profile startup Chromium journeys passed");
} catch (error) {
  try {
    const shot = await debugSend("Page.captureScreenshot", { format: "png" });
    if (process.env.GE_PROFILE_FAILURE_SCREENSHOT)
      await writeFile(
        process.env.GE_PROFILE_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    console.error(
      await debugEvaluate(
        "JSON.stringify({body:document.body?.innerText.slice(0,5000),rejected:document.documentElement.dataset.fixtureRejected,unsupported:document.documentElement.dataset.fixtureUnsupported,calls:document.documentElement.dataset.fixtureCalls?.slice(-10000)})",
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
  if (server) await server.close();
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
