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

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-browser-handoff-"));
const dist = path.join(scratch, "dist");
let server;
let chrome;
let socket;
let debugRead;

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
        input: path.resolve("test/e2e/browser-handoff-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/e2e/browser-handoff-browser/fixture.html`;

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

  debugRead = () =>
    evaluate(
      `({location:location.href,body:document.body?.innerText.slice(0,2400),calls:document.documentElement?.dataset.fixtureCalls,native:document.documentElement?.dataset.fixtureNative,permission:document.documentElement?.dataset.fixturePermission})`,
    );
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
    if (!process.env.GE_BROWSER_HANDOFF_SCREENSHOT_DIR) return;
    const dir = path.resolve(process.env.GE_BROWSER_HANDOFF_SCREENSHOT_DIR);
    await mkdir(dir, { recursive: true });
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(path.join(dir, name + ".png"), Buffer.from(data, "base64"));
  }
  const primary = "git.example.test",
    secondary = "other.example.test",
    unknown = "unrelated.invalid";
  const project = "team/sub/project";
  const mr = (host, iid = 88) =>
    `https://${host}/${project}/-/merge_requests/${iid}`;
  const docId = (host) => JSON.stringify([host, project, 88]);
  const trace = () =>
    evaluate(
      "JSON.parse(document.documentElement.dataset.fixtureNative||'[]')",
    );
  const permission = () =>
    evaluate(
      "JSON.parse(document.documentElement.dataset.fixturePermission||'[]')",
    );
  const command = async (name) =>
    (await calls()).filter((c) => c.command === name);
  const opens = async () =>
    (await trace()).filter((t) => t.request.action === "open");
  const resolved = async () =>
    (await command("gitlab_work_watch_mr")).map((c) => c.args.url);
  const selected = () =>
    evaluate(
      "document.querySelector('[data-work-tab][aria-selected=true]')?.dataset.workTab",
    );
  const tabs = () =>
    evaluate(
      "[...document.querySelectorAll('[data-document-kind=mr] button[data-work-tab]')].map(b=>b.dataset.workTab)",
    );
  const visibleTitle = (host) =>
    evaluate(
      `document.querySelector("#work-mr-panel")?.innerText.includes(${JSON.stringify("Exact synthetic MR " + host)})`,
    );
  const navigate = ({ id, url, activate = false }) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-browser-navigation",{detail:${JSON.stringify({ id, url, activate })}}))`,
    );
  async function clickTab(host) {
    const targetId = docId(host);

    // Some tabs use their text for accessible name; use the exact data id as
    // locator, not ambiguous display number/title.
    const p = await until(
      () =>
        evaluate(
          `(() => { const b=[...document.querySelectorAll("button[data-work-tab]")].find(b=>b.dataset.workTab===${JSON.stringify(targetId)}); if (!b)return null; b.scrollIntoView({block:"center",inline:"nearest"});const r=b.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
        ),
      "exact MR tab " + host,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...p,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...p,
      button: "left",
      clickCount: 1,
    });
    await until(
      async () => (await selected()) === targetId,
      "keyboard/UI selected exact MR " + host,
    );
    await until(() => visibleTitle(host), "actual MR panel " + host);
  }
  async function openSettings() {
    const p = await until(
      () =>
        evaluate(
          `(() =>{const b=document.querySelector("button[data-work-tab=settings]");if(!b)return null;const r=b.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2};})()`,
        ),
      "actual Settings tab",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...p,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...p,
      button: "left",
      clickCount: 1,
    });
    await until(
      async () => (await selected()) === "settings",
      "Settings selected",
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[role=switch][aria-label="git.example.test"]')`,
        ),
      "Browser Integration settings",
    );
  }
  async function toggle(label, checked) {
    await click('[role="switch"]', label);
    await until(
      () =>
        evaluate(
          `[...document.querySelectorAll("[role=switch]")].find(b=>b.getAttribute("aria-label")===${JSON.stringify(label)})?.getAttribute("aria-checked")===${JSON.stringify(String(checked))}`,
        ),
      "verified persisted switch " + label,
    );
  }
  // Test actual shipped browser service-worker handlers for both browser-kind
  // user agents; this simulates browser events/permissions and native bridge,
  // not extension installation in a real Chrome or Edge instance.
  for (const browser of ["chrome", "edge"]) {
    const theme = browser === "edge" ? "dark" : "light";
    await send("Network.setUserAgentOverride", {
      userAgent:
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36" +
        (browser === "edge" ? " Edg/140.0.0.0" : ""),
      platform: "Linux x86_64",
    });
    const url =
      fixture + "?theme=" + theme + (browser === "edge" ? "&edge=1" : "");
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)}&&document.documentElement?.dataset.fixtureExtension==="ready"&&!!document.querySelector('[role=switch][aria-label="git.example.test"]')`,
        ),
      "real Settings and extension listener setup",
    );
    await until(
      async () => (await command("browser_integration_take")).length > 0,
      "cold queue listener ready",
    );
    assert.deepEqual(await tabs(), []);
    // Real extension connect() sees an already-open MR with diff/query/hash.
    await evaluate(
      'window.dispatchEvent(new Event("fixture-extension-installed"))',
    );
    await until(
      async () => (await selected()) === docId(primary),
      "primary foreground MR tab",
    );
    await until(() => visibleTitle(primary), "actual primary MR panel");
    assert.deepEqual(await tabs(), [docId(primary)]);
    assert.deepEqual(await resolved(), [mr(primary)]);
    const accepted = (await trace()).filter((x) => x.accepted);
    assert.deepEqual(
      accepted.map((x) => x.request),
      [
        { action: "ping", browser },
        { action: "open", url: mr(primary), automatic: true, browser },
      ],
    );
    assert.ok(
      accepted.every(
        (x) => x.host === "io.github.flowforever.giteverything_browser",
      ),
    );
    assert.ok(
      (await command("repo_origin_path")).some(
        (c) => c.args.repoPath === "/fixture/stale/project",
      ),
      "wrong-origin saved hint must be inspected",
    );
    assert.ok(
      (await command("forge_pr_view")).some(
        (c) =>
          c.args.repoPath === "/fixture/primary/project" &&
          c.args.number === 88,
      ),
    );
    assert.ok(
      !(await command("forge_pr_view")).some(
        (c) => c.args.repoPath === "/fixture/stale/project",
      ),
    );
    await screenshot("foreground-" + browser);
    evidence(
      "GE-INT-002",
      "extension-connect-canonical-exact-foreground-mr",
      browser + "/" + theme,
    );

    // Browser permissions reject unknown host. Malformed/non-MR URL rejected
    // by actual protocol parser before permission lookup; same canonical MR
    // on same tab suppressed. A browser permission cached for disabled host
    // does not bypass the application's synthetic native allowlist boundary.
    const sentBefore = (await trace()).length;
    const permissionBefore = (await permission()).length;
    await navigate({ id: 1, url: mr(primary) + "/commits#fixture-other" });
    await navigate({ id: 2, url: mr(unknown) });
    await navigate({ id: 3, url: `https://${primary}/${project}/-/issues/88` });
    await navigate({
      id: 4,
      url: `https://name:secret@${primary}/${project}/-/merge_requests/88`,
    });
    await navigate({ id: 5, url: mr(secondary) });
    await until(
      async () =>
        (await opens()).some(
          (x) => x.request.url === mr(secondary) && !x.accepted,
        ),
      "disabled host rejected by synthetic native service",
    );
    await delay(250);
    const extras = (await trace()).slice(sentBefore);
    assert.deepEqual(
      extras.map((x) => ({ url: x.request.url, accepted: x.accepted })),
      [{ url: mr(secondary), accepted: false }],
    );
    assert.deepEqual((await permission()).slice(permissionBefore), [
      [`https://${primary}/*`],
      [`https://${unknown}/*`],
      [`https://${secondary}/*`],
    ]);
    assert.deepEqual(await resolved(), [mr(primary)]);
    assert.deepEqual(await tabs(), [docId(primary)]);
    evidence(
      "GE-INT-002",
      "extension-canonical-dedupe-unknown-invalid-and-disabled-host-rejected",
      browser + "/" + theme,
    );

    // Real Settings switch updates the synthetic native policy. Background mode
    // adds same-iid MR from another host without stealing current Settings focus.
    await openSettings();
    await toggle(secondary, true);
    await toggle("Open in background", true);
    let saves = await command("browser_integration_settings");
    assert.deepEqual(
      saves.map((c) => c.args),
      [
        { hosts: [primary, secondary], automatic: true, background: false },
        { hosts: [primary, secondary], automatic: true, background: true },
      ],
    );
    await navigate({
      id: 5,
      url: mr(secondary) + "/pipelines?fixture-private=second#note",
    });
    await until(
      async () => (await tabs()).includes(docId(secondary)),
      "distinct-host background tab",
    );
    assert.deepEqual(await tabs(), [docId(primary), docId(secondary)]);
    assert.equal(await selected(), "settings");
    assert.deepEqual(await resolved(), [mr(primary), mr(secondary)]);
    // Background tab must not fetch/render its review until chosen.
    assert.equal(
      (await command("forge_pr_view")).some(
        (c) => c.args.repoPath === "/fixture/secondary/project",
      ),
      false,
    );
    await clickTab(secondary);
    assert.equal(
      (await command("forge_pr_view")).some(
        (c) =>
          c.args.repoPath === "/fixture/secondary/project" &&
          c.args.number === 88,
      ),
      true,
    );
    await screenshot("background-selected-" + browser);
    evidence(
      "GE-INT-002",
      "real-host-enable-background-distinct-same-iid-tab-select",
      browser + "/" + theme,
    );

    await openSettings();
    await toggle(primary, false);
    await navigate({ id: 6, url: mr(primary, 99) });
    await until(
      async () =>
        (await opens()).some(
          (x) => x.request.url === mr(primary, 99) && !x.accepted,
        ),
      "revoked host still rejected with browser permission",
    );
    await toggle("Automatically open GitLab MRs", false);
    await navigate({ id: 7, url: mr(secondary, 99), activate: true });
    await until(
      async () =>
        (await opens()).some(
          (x) => x.request.url === mr(secondary, 99) && !x.accepted,
        ),
      "automatic-open disabled rejection",
    );
    await delay(250);
    assert.equal(await selected(), "settings");
    assert.deepEqual(await resolved(), [mr(primary), mr(secondary)]);
    assert.deepEqual(await tabs(), [docId(primary), docId(secondary)]);
    saves = await command("browser_integration_settings");
    assert.deepEqual(
      saves.slice(-2).map((c) => c.args),
      [
        { hosts: [secondary], automatic: true, background: true },
        { hosts: [secondary], automatic: false, background: true },
      ],
    );
    const callsNow = await calls();
    assert.equal(
      callsNow
        .filter((c) =>
          /browser_integration_install|browser_integration_remove|git_clone|approve|merge|post_comment/.test(
            c.command,
          ),
        )
        .filter(
          (c) =>
            ![
              "forge_pr_approvals",
              "forge_pr_mergeability",
              "forge_gl_mr_merge_state",
            ].includes(c.command),
        ).length,
      0,
    );
    await screenshot("disabled-settings-" + browser);
    evidence(
      "GE-INT-002",
      "real-host-revoke-and-automatic-disable-block-new-tabs",
      browser + "/" + theme,
    );
  }
  assert.deepEqual(blocked, []);
  assert.deepEqual(
    network.filter(
      (url) => /^https?:/.test(url) && !url.startsWith(origin + "/"),
    ),
    [],
  );
  console.log(
    "Browser handoff Chromium journeys passed: actual extension JS and renderer; synthetic browser/native bridge and Forge only.",
  );
} catch (error) {
  if (debugRead)
    try {
      console.error(
        "Synthetic fixture state:",
        JSON.stringify(await debugRead()).slice(0, 40000),
      );
    } catch {}
  throw error;
} finally {
  try {
    socket?.close();
  } catch {}
  // Chromium may continue flushing the temporary profile after SIGTERM.
  // Wait for the actual child process rather than racing its profile cleanup.
  if (chrome && chrome.exitCode === null && chrome.signalCode === null && chrome.pid) {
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
  await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
