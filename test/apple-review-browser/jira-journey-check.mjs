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

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-jira-review-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_JIRA_REVIEW_FIXTURE_DIST;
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
  if (process.env.GE_JIRA_REVIEW_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_JIRA_REVIEW_REUSE needs GE_JIRA_REVIEW_FIXTURE_DIST",
    );
    await readFile(
      path.join(dist, "test/apple-review-browser/jira-journey-fixture.html"),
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
            "test/apple-review-browser/jira-journey-fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved Jira fixture build: ${dist}`);
  }

  server = createServer(async (req, res) => {
    try {
      const requested = new URL(req.url, "http://127.0.0.1").pathname;
      const file = path.resolve(dist, "." + decodeURIComponent(requested));
      if (!file.startsWith(dist + path.sep)) throw new Error("outside build");
      const bytes = await readFile(file);
      res.writeHead(200, {
        "content-type": mime[path.extname(file)] ?? "application/octet-stream",
        "content-security-policy":
          "connect-src 'self'; img-src 'self' data:; frame-src 'none'; object-src 'none'",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/jira-journey-fixture.html`;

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
  const dc = "https://jira.example.test/engineering";
  const cloud = "https://fixture-review.atlassian.net";
  const heading = ".review-workbench-title";
  const link = (key) =>
    `[...document.querySelectorAll(${JSON.stringify(heading + " a")})].find(a=>a.innerText.trim()===${JSON.stringify(key)})`;
  const popup =
    "document.querySelector('button[aria-label=\"Resize Jira preview\"]')?.parentElement?.parentElement";
  const popText = () => evaluate(`${popup}?.innerText`);
  const waitPop = (text) =>
    until(
      async () => ((await popText()) ?? "").includes(text),
      "Jira preview " + text,
    );
  const trace = () =>
    evaluate('JSON.parse(document.documentElement.dataset.fixtureTrace??"[]")');
  const calls = async (command) =>
    (await trace()).filter((r) => r.command === command);
  const clean = async () =>
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureViolation"),
      undefined,
    );
  const state = () =>
    evaluate(
      `({trace:JSON.parse(document.documentElement.dataset.fixtureTrace??"[]"),violation:document.documentElement.dataset.fixtureViolation,body:document.body.innerText,links:[...document.querySelectorAll("a")].map(a=>({text:a.innerText,href:a.getAttribute("href")}))})`,
    );
  const coords = async (expression, label) =>
    until(
      () =>
        evaluate(
          `(()=>{const el=${expression};if(!el||el.disabled)return null;el.scrollIntoView({block:"center",inline:"center"});const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "visible " + label,
    );
  const hover = async (expr, label) =>
    send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...(await coords(expr, label)),
    });
  const click = async (expr, label) => {
    const xy = await coords(expr, label);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...xy });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...xy,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...xy,
    });
  };
  const control = (detail) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent("fixture-jira-control",{detail:${JSON.stringify(detail)}}))`,
    );
  const escape = async () => {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
    });
    await until(() => evaluate(`!(${popup})`), "preview closed");
  };
  const popLink = (text) =>
    `[...(${popup})?.querySelectorAll("a")??[]].find(a=>a.innerText.trim()===${JSON.stringify(text)})`;
  const popButton = (text) =>
    `[...(${popup})?.querySelectorAll("button")??[]].find(a=>a.innerText.trim()===${JSON.stringify(text)})`;
  const exactJiraReads = async () =>
    assert.ok(
      (await trace())
        .filter((r) => r.command.startsWith("jira_"))
        .every((r) =>
          r.command === "jira_project_catalog"
            ? Object.keys(r).sort().join(",") === "command,site"
            : r.command === "jira_issue_view" &&
              Object.keys(r).sort().join(",") === "command,key,site",
        ),
    );
  const open = async (scenario, theme = "light") => {
    const url = fixture + "?scenario=" + scenario + "&theme=" + theme;
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && document.documentElement?.dataset.fixtureReady==="true" && document.querySelector(${JSON.stringify(heading)})?.innerText.includes("Jira review")`,
        ),
      "actual MR Conversation title",
      30000,
    );
    await until(
      async () => (await calls("jira_project_catalog")).length === 2,
      "both configured Jira catalogs",
    );
  };
  try {
    await open("normal");
    await until(
      () =>
        evaluate(
          `!!(${link("SHARED-12")})&&!!(${link("CLOUD-7")})&&!!(${link("LOCKED-9")})`,
        ),
      "resolved Jira links",
    );
    assert.equal(
      await evaluate(`(${link("SHARED-12")}).href`),
      dc + "/browse/SHARED-12",
    );
    assert.equal(
      await evaluate(`(${link("CLOUD-7")}).href`),
      cloud + "/browse/CLOUD-7",
    );
    assert.equal(await evaluate(`!!(${link("UNKNOWN-1")})`), false);
    await until(
      () =>
        evaluate(
          "!!document.querySelector('a[data-review-jira-key=\"SHARED-12\"]')&&!!document.querySelector('a[data-review-jira-key=\"CLOUD-7\"]')",
        ),
      "real Markdown links",
    );
    assert.equal(
      await evaluate(
        "!!document.querySelector('a[data-review-jira-key=\"SHARED-99\"]')",
      ),
      false,
    );
    assert.equal(
      await evaluate(
        "!!document.querySelector('a[data-review-jira-key=\"SHARED-98\"]')",
      ),
      false,
    );
    assert.ok(
      await evaluate(
        '[...document.querySelectorAll("code")].some(c=>c.textContent==="SHARED-99")',
      ),
    );
    assert.equal((await calls("jira_issue_view")).length, 0);
    await control("hold-dc");
    await hover(link("SHARED-12"), "shared key");
    await waitPop("Loading Jira issue");
    await until(
      async () => (await calls("fixture_held_dc")).length === 1,
      "held DC request",
    );
    await hover(
      '[...document.querySelectorAll("a[data-review-jira-key=CLOUD-7]")].at(-1)',
      "cloud key in discussion",
    );
    await waitPop("Cloud fixture exact issue");
    assert.match(await popText(), /Done/);
    assert.match(await popText(), /Cloud Assignee/);
    assert.match(await popText(), /Low/);
    assert.match(await popText(), /Cloud description for CLOUD-7/);
    // Read-only observer covers a transient stale-data flash, not just the
    // screenshot after the old request resolves.
    await evaluate(
      `(()=>{window.__staleJiraPreview=false;window.__jiraObserver=new MutationObserver(()=>{if(/DC fixture exact issue|DC Assignee|DC sanitized/.test((${popup})?.innerText??""))window.__staleJiraPreview=true});window.__jiraObserver.observe(document.body,{subtree:true,childList:true,characterData:true})})()`,
    );
    await control("release-dc");
    await delay(400);
    assert.equal(
      await evaluate(
        "window.__jiraObserver.disconnect();window.__staleJiraPreview",
      ),
      false,
    );
    assert.match(await popText(), /Cloud fixture exact issue/);
    assert.doesNotMatch(
      await popText(),
      /DC fixture exact issue|DC Assignee|DC sanitized/,
    );
    assert.deepEqual(
      (await calls("jira_issue_view")).map((r) => [r.site, r.key]),
      [
        [dc, "SHARED-12"],
        ["fixture-review.atlassian.net", "CLOUD-7"],
      ],
    );
    await exactJiraReads();
    await clean();
    evidence(
      "GE-INT-001",
      "actual-mr-jira-host-resolution-markdown-and-late-hover-isolation",
      "light",
    );

    await escape();
    await hover(link("SHARED-12"), "DC issue again");
    await waitPop("DC fixture exact issue");
    assert.match(await popText(), /In Review/);
    assert.match(await popText(), /DC Assignee/);
    assert.match(await popText(), /High/);
    assert.match(await popText(), /DC sanitized description SHARED-12/);
    const sanitized = await evaluate(
      `(()=>{const p=${popup};return {unsafe:[...p.querySelectorAll("a")].filter(a=>a.innerText.startsWith("Unsafe")).map(a=>a.getAttribute("href")),bad:p.querySelectorAll("img,iframe,script,form,input,[onerror]").length,executed:!!window.__fixtureInjection}})()`,
    );
    assert.deepEqual(sanitized, {
      unsafe: [null, null],
      bad: 0,
      executed: false,
    });
    assert.equal(
      await evaluate(`(${popLink("Fixture safe relative link")}).href`),
      dc + "/secure/FixtureDoc.jspa",
    );
    await click(popLink("Fixture safe relative link"), "safe relative link");
    await until(
      async () => (await calls("plugin:opener|open_url")).length === 1,
      "native opener call",
    );
    assert.equal(
      (await calls("plugin:opener|open_url"))[0].url,
      dc + "/secure/FixtureDoc.jspa",
    );
    const fixtureUrl = await evaluate("location.href");
    assert.ok(fixtureUrl.startsWith(fixture + "?"));
    await hover(link("SHARED-12"), "open parent context");
    await waitPop("DC fixture exact issue");
    await click(popButton("Parent ticket: SHARED-10"), "parent ticket");
    await waitPop("Fixture exact parent");
    assert.equal(
      await evaluate(`(${popLink("Open in Jira")}).href`),
      dc + "/browse/SHARED-10",
    );
    await click(
      popButton("Back to previous Jira ticket"),
      "back to original issue",
    );
    await waitPop("DC fixture exact issue");
    await click(popLink("Open in Jira"), "Open in Jira");
    await until(
      async () => (await calls("plugin:opener|open_url")).length === 2,
      "open original issue",
    );
    assert.deepEqual(
      (await calls("plugin:opener|open_url")).map((r) => r.url),
      [dc + "/secure/FixtureDoc.jspa", dc + "/browse/SHARED-12"],
    );
    assert.equal(await evaluate("location.href"), fixtureUrl);
    await exactJiraReads();
    await clean();
    evidence(
      "GE-INT-001",
      "data-center-fields-parent-roundtrip-sanitized-description-exact-safe-opener",
      "light",
    );

    await hover(link("LOCKED-9"), "unauthorized issue");
    await until(
      () => evaluate(`!!(${popup})?.querySelector('[role="alert"]')`),
      "authorization error displayed",
    );
    const error = await evaluate(
      `(${popup}).querySelector('[role="alert"]').innerText`,
    );
    assert.match(error, /403|access denied|permission|authoriz/i);
    assert.doesNotMatch(
      await popText(),
      /DC Assignee|Cloud Assignee|DC sanitized|Cloud description/,
    );
    assert.equal(
      await evaluate(`(${popLink("Open in Jira")}).href`),
      dc + "/browse/LOCKED-9",
    );
    assert.equal((await calls("plugin:opener|open_url")).length, 2);
    await exactJiraReads();
    await clean();
    evidence(
      "GE-INT-001",
      "unauthorized-hover-reads-only-exact-host-no-stale-fields-or-opening",
      "light",
    );

    await open("account-mismatch", "dark");
    assert.equal(
      await evaluate('document.documentElement.classList.contains("dark")'),
      true,
    );
    await until(
      () => evaluate(`!!(${link("SHARED-12")})`),
      "default host resolves with mismatched other account",
    );
    await delay(500);
    assert.equal(await evaluate(`!!(${link("CLOUD-7")})`), false);
    assert.equal(
      await evaluate(
        "!!document.querySelector('a[data-review-jira-key=\"CLOUD-7\"]')",
      ),
      false,
    );
    assert.equal((await calls("jira_issue_view")).length, 0);
    await hover(link("SHARED-12"), "default host with wrong cloud account");
    await waitPop("DC fixture exact issue");
    assert.deepEqual(
      (await calls("jira_issue_view")).map((r) => [r.site, r.key]),
      [[dc, "SHARED-12"]],
    );
    await exactJiraReads();
    await clean();
    evidence(
      "GE-INT-001",
      "mismatched-catalog-account-refuses-cloud-links-without-fallback",
      "dark",
    );

    await open("ambiguous");
    await until(
      () => evaluate(`!!(${link("CLOUD-7")})&&!!(${link("LOCKED-9")})`),
      "unique host links",
    );
    assert.equal(await evaluate(`!!(${link("SHARED-12")})`), false);
    assert.equal(
      await evaluate(
        "!!document.querySelector('a[data-review-jira-key=\"SHARED-12\"]')",
      ),
      false,
    );
    assert.equal((await calls("jira_issue_view")).length, 0);
    await hover(link("CLOUD-7"), "unique cloud host");
    await waitPop("Cloud fixture exact issue");
    assert.deepEqual(
      (await calls("jira_issue_view")).map((r) => [r.site, r.key]),
      [["fixture-review.atlassian.net", "CLOUD-7"]],
    );
    await exactJiraReads();
    await clean();
    evidence(
      "GE-INT-001",
      "ambiguous-project-without-default-remains-text-unique-host-still-loads",
      "light",
    );
    console.log("Jira review renderer journey passed");
  } catch (e) {
    console.error(JSON.stringify(await state(), null, 2));
    if (process.env.GE_JIRA_REVIEW_FAILURE_SCREENSHOT) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        process.env.GE_JIRA_REVIEW_FAILURE_SCREENSHOT,
        Buffer.from(shot.data, "base64"),
      );
    }
    throw e;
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
