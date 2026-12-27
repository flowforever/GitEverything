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

// Emit only after the corresponding real Chromium assertions complete.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-stable-updater-"));
const dist = path.join(scratch, "dist");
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
  await build({
    base: "./",
    build: {
      outDir: dist,
      emptyOutDir: true,
      copyPublicDir: false,
      rolldownOptions: {
        input: path.resolve("test/e2e/stable-updater-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/e2e/stable-updater-browser/fixture.html`;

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
  const fulfilled = [];
  const releasePage =
    "https://api.github.com/repos/flowforever/GitEverything/releases?per_page=50&page=1";
  const makeRelease = (version, body, flags = {}) => ({
    tag_name: "fork-v" + version,
    body,
    draft: false,
    prerelease: false,
    ...flags,
  });
  const releases = [
    makeRelease("0.15.114", "Beyond offered candidate: refuse"),
    makeRelease("0.15.112", "Earlier eligible change"),
    makeRelease("0.15.111", "Already installed: refuse"),
    makeRelease(
      "0.15.113",
      "Candidate change <script>document.documentElement.dataset.fixtureExecuted='1'</script>",
    ),
    makeRelease("0.15.113", "Duplicate: refuse"),
    makeRelease("0.15.112", "Preview: refuse", { prerelease: true }),
    makeRelease("0.15.113", "Draft: refuse", { draft: true }),
    {
      tag_name: "v0.15.113",
      body: "Unrelated tag",
      draft: false,
      prerelease: false,
    },
  ];
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
    if (reply.method === "Network.requestWillBeSent")
      network.push(reply.params.request.url);
    if (reply.method === "Fetch.requestPaused") {
      const { requestId, request } = reply.params;
      if (request.url.startsWith(new URL(fixture).origin + "/"))
        void send("Fetch.continueRequest", { requestId }).catch(() => {});
      else if (request.url === releasePage && request.method === "GET") {
        fulfilled.push(request);
        void send("Fetch.fulfillRequest", {
          requestId,
          responseCode: 200,
          responseHeaders: [
            { name: "Content-Type", value: "application/json" },
            { name: "Access-Control-Allow-Origin", value: "*" },
          ],
          body: Buffer.from(JSON.stringify(releases)).toString("base64"),
        }).catch(() => {});
      } else {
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
  async function calls() {
    return evaluate(
      "JSON.parse(document.documentElement?.dataset.fixtureCalls || '[]')",
    );
  }
  async function screenshot(name) {
    if (!process.env.GE_UPDATER_SCREENSHOT_DIR) return;
    const dir = path.resolve(process.env.GE_UPDATER_SCREENSHOT_DIR);
    await mkdir(dir, { recursive: true });
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(path.join(dir, name + ".png"), Buffer.from(data, "base64"));
  }
  const byCommand = async (name) =>
    (await calls()).filter((c) => c.command === name);
  const checks = () => byCommand("plugin:updater|check");
  const installs = () => byCommand("plugin:updater|download_and_install");
  const closes = async () =>
    (await byCommand("plugin:resources|close")).map((c) => c.args.rid);
  const dialog = '[role="dialog"][aria-label="GitEverything update"]';
  const reminder = 'button[aria-label="Update available: 0.15.113"]';
  const has = (selector) =>
    evaluate(`!!document.querySelector(${JSON.stringify(selector)})`);
  const content = (text) =>
    evaluate(`document.body.innerText.includes(${JSON.stringify(text)})`);
  const reportedVersion = () =>
    evaluate(
      `[...document.querySelectorAll("dt")].find(e=>e.textContent.trim()==="App version")?.nextElementSibling?.textContent.trim()??null`,
    );
  const gate = async (name) => {
    await until(
      () =>
        evaluate(
          `document.documentElement.dataset.fixtureGate === ${JSON.stringify(name)}`,
        ),
      "synthetic native gate " + name,
    );
  };
  const releaseGate = (name) =>
    evaluate(
      `window.dispatchEvent(new Event(${JSON.stringify("fixture-native-" + name)}))`,
    );
  const noInstall = async () => {
    assert.equal((await installs()).length, 0);
    assert.equal((await byCommand("preview_open_signed_dmg")).length, 0);
    assert.equal((await byCommand("plugin:updater|download")).length, 0);
    assert.equal((await byCommand("plugin:updater|install")).length, 0);
  };
  async function escape() {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      code: "Escape",
      key: "Escape",
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      code: "Escape",
      key: "Escape",
    });
  }
  for (const theme of ["light", "dark"]) {
    let fulfilledBefore = fulfilled.length;
    const url = fixture + "?theme=" + theme;
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!document.querySelector(${JSON.stringify(reminder)})`,
        ),
      "startup passive candidate " + theme,
    );
    assert.equal(await has(dialog), false);
    assert.equal((await checks()).length, 1);
    assert.equal((await checks())[0].args.timeout, 10000);
    assert.equal(fulfilled.length, fulfilledBefore);
    await noInstall();
    await click("button", "Update available: 0.15.113");
    await until(
      () => content("A new version is ready to download."),
      "passive titlebar popover",
    );
    await click("button", "Later");
    await until(
      async () => !(await content("A new version is ready to download.")),
      "titlebar Later closes popover",
    );
    assert.equal(await has(reminder), true);
    await noInstall();
    // Real Settings → About invokes the second check and displays the actual
    // pending state. That request is held at the fake native service boundary.
    await click("button", "About");
    await gate("no-update");
    assert.equal((await checks()).length, 2);
    await until(
      () =>
        evaluate(
          '[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Checking for updates…"&&b.disabled)',
        ),
      "actual pending About check",
    );
    await releaseGate("no-update");
    await until(() => content("No update is available."), "no-update response");
    await until(
      async () => JSON.stringify(await closes()) === "[101]",
      "stale candidate handle closed",
    );
    assert.equal(await has(reminder), false);
    assert.equal(await has(dialog), false);
    await noInstall();
    evidence(
      "GE-NAT-005",
      "stable-passive-later-about-no-update-disposes-resource",
      theme,
    );

    // Explicit check failure does not produce a candidate or leak a private
    // native error. A later explicit check is allowed to recover.
    await click("button", "Check for updates");
    await until(
      () => content("Could not check for updates. Try again."),
      "feed check failure",
    );
    assert.equal((await checks()).length, 3);
    assert.equal(await content("Synthetic private transport error"), false);
    assert.equal(await has(reminder), false);
    assert.equal(await has(dialog), false);
    await noInstall();
    await click("button", "Check for updates");
    await until(() => has(dialog), "manual retry candidate");
    assert.equal((await checks()).length, 4);
    assert.equal(await content("GitEverything 0.15.113 is available."), true);
    await noInstall();
    assert.equal(fulfilled.length, fulfilledBefore);
    evidence(
      "GE-NAT-005",
      "check-failure-generic-error-manual-recovery",
      theme,
    );

    // Only explicit expansion loads public release notes. Respond to the
    // canonical public GET via CDP, with no external network request sent.
    await click("button", "View release notes");
    const notes = await until(
      () =>
        evaluate(
          `document.querySelector('[aria-label="Release notes by version"]')?.innerText`,
        ),
      "bounded synthetic release notes",
    );
    assert.match(notes, /Candidate change/);
    assert.match(notes, /Earlier eligible change/);
    assert.deepEqual(
      await evaluate(
        `[...document.querySelectorAll('[aria-label="Release notes by version"] h3')].map(el=>el.textContent)`,
      ),
      ["v0.15.113", "v0.15.112"],
    );
    assert.doesNotMatch(
      notes,
      /Beyond offered|Already installed|Duplicate: refuse|Preview: refuse|Draft: refuse|Unrelated tag/,
    );
    assert.match(notes, /<script>/); // remote HTML stays text, never injected
    assert.equal(
      await evaluate(
        `!!document.querySelector('[aria-label="Release notes by version"] script')`,
      ),
      false,
    );
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureExecuted"),
      undefined,
    );
    assert.equal(fulfilled.length, fulfilledBefore + 1);
    const headers = Object.keys(fulfilled.at(-1).headers).map((s) =>
      s.toLowerCase(),
    );
    assert.ok(
      !headers.includes("authorization") &&
        !headers.includes("cookie") &&
        !headers.includes("referer"),
    );
    await noInstall();
    await screenshot("bounded-release-notes-" + theme);
    evidence(
      "GE-NAT-005",
      "release-history-bounds-credentials-omit-read-only-disclosure",
      theme,
    );

    // Cancel before download; stable reminder remains available. A same-version
    // manual recheck gets a new native resource but the retained original handle
    // is still the only one eligible for the explicitly consented installation.
    await click("button", "Later");
    await until(
      async () => !(await has(dialog)),
      "manual Later closes update dialog",
    );
    await noInstall();
    assert.equal(await has(reminder), true);
    await click("button", "Check for updates");
    await until(() => has(dialog), "manual candidate recheck");
    await until(
      async () => JSON.stringify(await closes()) === "[101,103]",
      "duplicate resource disposed",
    );
    assert.equal((await checks()).length, 5);
    assert.equal(
      fulfilled.length,
      fulfilledBefore + 1,
      "recheck must not load hidden notes",
    );
    await noInstall();
    await click("button", "Download update");
    await gate("bad-signature");
    await until(
      () => content("Downloading and installing the update…"),
      "installing",
    );
    let install = (await installs())[0];
    assert.equal((await installs()).length, 1);
    assert.equal(install.args.rid, 102);
    assert.equal(install.args.restartAfterInstall, false);
    assert.equal(install.args.timeout, 120000);
    assert.equal(
      await evaluate(
        `[...document.querySelectorAll(${JSON.stringify(dialog + " button")})].some(b=>b.textContent.trim()==="Later"&&b.disabled)`,
      ),
      true,
    );
    await escape();
    assert.equal(
      await has(dialog),
      true,
      "Escape cannot falsely signal cancellation once native install started",
    );
    assert.equal((await installs()).length, 1);
    await releaseGate("bad-signature");
    await until(
      () => content("The update could not be installed. You can try again."),
      "synthetic verifier refusal shown",
    );
    assert.equal(
      await content("Synthetic native verifier refused signature"),
      false,
    );
    assert.equal(await content("Restart to update"), false);
    assert.equal((await installs()).length, 1);
    await screenshot("update-rejected-" + theme);
    await click("button", "Try again");
    await gate("download-failed");
    install = (await installs())[1];
    assert.equal((await installs()).length, 2);
    assert.equal(install.args.rid, 102);
    assert.equal(install.args.restartAfterInstall, false);
    await releaseGate("download-failed");
    await until(
      () => content("The update could not be installed. You can try again."),
      "synthetic download failure shown",
    );
    assert.equal(await content("Update installed."), false);
    assert.equal(await content("Restart to update"), false);
    assert.equal(
      await content("0.15.111"),
      true,
      "About still reports current installed version",
    );
    await click("button", "Later");
    await until(async () => !(await has(dialog)), "decline another retry");
    assert.equal((await installs()).length, 2);
    assert.equal((await checks()).length, 5);
    assert.equal(await has(reminder), true);
    assert.equal((await byCommand("plugin:updater|install")).length, 0);
    assert.equal((await byCommand("plugin:updater|download")).length, 0);
    assert.equal((await byCommand("preview_open_signed_dmg")).length, 0);
    assert.equal((await byCommand("plugin:process|exit")).length, 0);
    assert.equal((await byCommand("plugin:process|restart")).length, 0);
    evidence(
      "GE-NAT-005",
      "explicit-download-duplicate-resource-bounded-failure-retry",
      theme,
    );
    // Third explicit attempt succeeds at the synthetic native boundary.
    // Actual stable UI keeps the old running version, shows restart guidance,
    // and prevents further checks/downloads without auto-quitting.
    await click("button", "Update available: 0.15.113");
    await click("button", "Try again");
    await gate("install-success");
    assert.equal((await installs()).length, 3);
    const third = (await installs())[2].args;
    assert.equal(third.rid, 102);
    assert.equal(third.restartAfterInstall, false);
    assert.equal(third.timeout, 120000);
    await releaseGate("install-success");
    const restart = 'button[aria-label="Restart to update: 0.15.113"]';
    await until(() => has(restart), "actual stable installed restart reminder");
    await until(
      () => content("Restart GitEverything to use this version."),
      "installed restart guidance",
    );
    assert.equal(
      await reportedVersion(),
      "0.15.111",
      "running app version stays old until separate boot",
    );
    assert.equal(await content("Download update"), false);
    assert.equal(await content("Try again"), false);
    await click("button", "Close");
    await until(
      async () =>
        !(await content("Restart GitEverything to use this version.")),
      "Close restart reminder",
    );
    await click("button", "Check for updates");
    await delay(300);
    assert.equal(
      (await checks()).length,
      5,
      "installed handle cannot start a repeat check",
    );
    assert.equal((await installs()).length, 3);
    assert.equal((await byCommand("plugin:process|restart")).length, 0);
    assert.equal((await byCommand("plugin:process|exit")).length, 0);
    assert.equal(await has(restart), true);
    await screenshot("update-success-restart-guidance-" + theme);
    // New document models only the native version returned after a successful
    // synthetic update. No fake process exit or actual package install claim.
    const nextUrl = fixture + "?theme=" + theme + "&after-success";
    await send("Page.navigate", { url: nextUrl });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(nextUrl)}&&!!document.querySelector('[data-rail-item=about]')`,
        ),
      "fresh renderer after synthetic updated version",
    );
    await until(
      async () => (await checks()).length === 1,
      "fresh version startup check",
    );
    await click("button", "About");
    await until(
      () => content("No update is available."),
      "fresh version no candidate",
    );
    await until(
      async () => (await reportedVersion()) === "0.15.113",
      "fresh About exact native version read",
    );
    assert.equal(await reportedVersion(), "0.15.113");
    assert.equal(await has(reminder), false);
    assert.equal(await has(restart), false);
    await noInstall();
    assert.equal((await byCommand("plugin:process|restart")).length, 0);
    evidence(
      "GE-NAT-005",
      "stable-success-no-repeat-install-or-auto-restart-new-version-on-fresh-renderer",
      theme,
    );
    evidence(
      "GE-NAT-004",
      "actual-about-new-version-only-after-synthetic-install-and-fresh-renderer",
      theme,
    );
  }
  // Exercise production platform-specific Mac copy and signed DMG handoff
  // against a synthetic native command; browser platform emulation is not
  // macOS hardware or an actual installer.
  const originalPlatform = await evaluate("navigator.platform");
  const userAgent = await evaluate("navigator.userAgent");
  await send("Emulation.setUserAgentOverride", {
    userAgent,
    platform: "MacIntel",
  });
  for (const [handoff, theme] of [
    ["deferred", "light"],
    ["quitting", "dark"],
  ]) {
    const macUrl = fixture + "?mac-handoff=" + handoff + "&theme=" + theme;
    await send("Page.navigate", { url: macUrl });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(macUrl)}&&navigator.platform==="MacIntel"&&!!document.querySelector(${JSON.stringify(reminder)})`,
        ),
      "real Mac platform renderer",
    );
    await click("button", "About");
    await until(
      async () => (await checks()).length === 2,
      "Mac About rechecks same candidate",
    );
    await click("button", "Update available: 0.15.113");
    await click("button", "Later");
    await until(
      async () => !(await content("A new version is ready to download.")),
      "Mac preinstall Later",
    );
    await noInstall();
    await click("button", "Update available: 0.15.113");
    await click("button", "Download update");
    await gate("mac-signature-refusal");
    assert.deepEqual(
      (await byCommand("preview_open_signed_dmg")).map((c) => c.args),
      [{ expectedVersion: "0.15.113" }],
    );
    await until(
      () => content("Downloading and verifying the disk image…"),
      "Mac handoff in progress",
    );
    await escape();
    assert.equal(
      await content("Downloading and verifying the disk image…"),
      true,
    );
    await releaseGate("mac-signature-refusal");
    await until(
      () =>
        content(
          "The disk image could not be verified or opened. You can try again.",
        ),
      "Mac signature rejection generic copy",
    );
    assert.equal(
      await content("Synthetic private native DMG signature refusal"),
      false,
    );
    assert.equal(await content("Quitting GitEverything"), false);
    await until(
      async () => (await reportedVersion()) === "0.15.111",
      "Mac exact current installed About version",
    );
    assert.equal((await installs()).length, 0);
    await click("button", "Try again");
    await gate("mac-verified-handoff");
    assert.deepEqual(
      (await byCommand("preview_open_signed_dmg")).map((c) => c.args),
      [{ expectedVersion: "0.15.113" }, { expectedVersion: "0.15.113" }],
    );
    await releaseGate("mac-verified-handoff");
    const expected =
      handoff === "deferred"
        ? "Disk image opened. Quit GitEverything before replacing it in Applications."
        : "Disk image opened. Quitting GitEverything…";
    await until(
      () => content(expected),
      "actual native Mac guarded quit result",
    );
    assert.equal(await has(reminder), false);
    assert.equal(await content("Update installed."), false);
    assert.equal((await installs()).length, 0);
    assert.equal((await byCommand("plugin:updater|download")).length, 0);
    assert.equal((await byCommand("plugin:process|restart")).length, 0);
    assert.equal((await byCommand("plugin:process|exit")).length, 0);
    evidence(
      "GE-NAT-005",
      "mac-platform-signed-dmg-exact-version-consent-refusal-and-guarded-handoff",
      handoff + "/" + theme,
    );
  }
  await send("Emulation.setUserAgentOverride", {
    userAgent,
    platform: originalPlatform,
  });
  // Real app identifier guard: this is an upstream build, not GitEverything,
  // though the exact same renderer is mounted with forkStable=true.
  const wrong = fixture + "?wrong-identifier";
  await send("Page.navigate", { url: wrong });
  await until(
    () =>
      evaluate(
        `location.href===${JSON.stringify(wrong)} && !!document.querySelector('[data-rail-item=about]')`,
      ),
    "ineligible Settings",
  );
  await until(
    async () => (await byCommand("plugin:app|identifier")).length === 1,
    "real identifier request",
  );
  await click("button", "About");
  await until(() => content("App version"), "ineligible About");
  assert.equal((await checks()).length, 0);
  assert.equal(await content("Check for updates"), false);
  assert.equal(await has(reminder), false);
  assert.equal(await has(dialog), false);
  await noInstall();
  evidence(
    "GE-NAT-005",
    "upstream-identifier-no-check-no-update-controls",
    "wrong-identifier",
  );
  // All attempted external GETs were intercepted and satisfied by local data.
  assert.equal(fulfilled.length, 2);
  assert.deepEqual(blocked, []);
  assert.deepEqual(
    network.filter(
      (url) => /^https?:/.test(url) && !url.startsWith(origin + "/"),
    ),
    Array(2).fill(releasePage),
  );
  console.log(
    "Stable updater Chromium journeys passed; synthetic IPC and release-response boundaries only.",
  );
} finally {
  try {
    socket?.close();
  } catch {}
  // Chromium may continue flushing the temporary profile after SIGTERM.
  // Wait for the actual child process rather than racing its profile cleanup.
  if (
    chrome &&
    chrome.exitCode === null &&
    chrome.signalCode === null &&
    chrome.pid
  ) {
    const exited = new Promise((resolve) => chrome.once("close", resolve));
    chrome.kill();
    const watchdog = setTimeout(() => chrome.kill("SIGKILL"), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(watchdog);
    }
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
