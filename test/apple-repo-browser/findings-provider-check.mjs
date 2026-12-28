// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-findings-provider-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_FINDINGS_PROVIDER_FIXTURE_DIST;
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
  if (process.env.GE_FINDINGS_PROVIDER_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_FINDINGS_PROVIDER_REUSE needs GE_FINDINGS_PROVIDER_FIXTURE_DIST",
    );
    await readFile(
      path.join(dist, "test/apple-repo-browser/findings-provider-fixture.html"),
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
            "test/apple-repo-browser/findings-provider-fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved provider fixture build: ${dist}`);
  }

  server = createServer(async (req, res) => {
    try {
      const requested = new URL(req.url, "http://127.0.0.1").pathname;
      const file = path.resolve(dist, "." + decodeURIComponent(requested));
      if (!file.startsWith(dist + path.sep)) throw new Error("outside build");
      const bytes = await readFile(file);
      res.writeHead(200, {
        "content-type": mime[path.extname(file)] ?? "application/octet-stream",
        "content-security-policy": "connect-src 'self'",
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/findings-provider-fixture.html`;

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
  const locator = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const button = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.innerText.trim()===${JSON.stringify(name)}&&!!b.getClientRects().length)`;
  const containsButton = (name) =>
    `[...document.querySelectorAll("button")].find(b=>b.innerText.includes(${JSON.stringify(name)})&&!!b.getClientRects().length)`;
  const row = (id) => locator(`[data-row="${id}"]`);
  const trace = () =>
    evaluate(
      'JSON.parse(document.documentElement?.dataset.fixtureTrace??"[]")',
    );
  const clean = async () =>
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureViolation"),
      undefined,
    );
  const state = () =>
    evaluate(
      `({trace:JSON.parse(document.documentElement?.dataset.fixtureTrace??"[]"),violation:document.documentElement?.dataset.fixtureViolation,text:document.body?.innerText,buttons:[...document.querySelectorAll("button,[role=menuitem]")].filter(x=>!!x.getClientRects().length).map(x=>({text:x.innerText,aria:x.getAttribute("aria-label"),role:x.getAttribute("role"),row:x.getAttribute("data-row")}))})`,
    );
  async function click(expr, label) {
    const p = await until(
      () =>
        evaluate(
          `(()=>{const el=${expr};if(!el||el.disabled||el.getAttribute("aria-disabled")==="true")return null;el.scrollIntoView({block:"center",inline:"center"});const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "clickable " + label,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...p });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...p,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...p,
    });
  }
  const hasText = (s) =>
    until(
      () => evaluate(`document.body?.innerText.includes(${JSON.stringify(s)})`),
      s,
    );
  await send("Page.navigate", { url: fixture });
  await hasText("Activate fixture");
  assert.deepEqual(await trace(), []);
  await click(button("Activate fixture"), "activate real panel");
  await until(
    () => evaluate('document.documentElement.dataset.githubHeld==="true"'),
    "exact held GitHub read",
  );
  await hasText("Couldn't check code scanning alerts.");
  assert.equal((await trace()).length, 4);
  await click(button("bitbucket fixture"), "switch same-name Bitbucket");
  await hasText("Synthetic partial Code Insights walk");
  await hasText("No reports on topic — showing main.");
  await hasText("1234567");
  const high = row("bb-synthetic-report-annotation-high");
  await until(
    () =>
      evaluate(
        `(()=>{const r=${high};return r?.getClientRects().length&&r.textContent.includes("High")&&r.textContent.includes("src/exact.ts:7")})()`,
      ),
    "exact high annotation",
  );
  await click(button("Release held GitHub"), "release stale response");
  await until(
    () =>
      evaluate('document.documentElement.dataset.githubLateSettled==="true"'),
    "old Github query actually settled",
  );
  assert.doesNotMatch(
    (await state()).text,
    /Your GitHub sign-in|Couldn't check code scanning alerts/,
  );
  assert.match((await state()).text, /Synthetic partial Code Insights walk/);
  await click(
    containsButton("Load 100 more"),
    "actual Code Insights page growth",
  );
  await hasText(
    "Couldn't load more findings — showing the ones already loaded.",
  );
  assert.match((await state()).text, /Exact high vulnerability/);
  assert.doesNotMatch((await state()).text, /Unknown severity annotation/);
  await click(
    locator('button[aria-label="Retry loading more findings"]'),
    "explicit growth retry",
  );
  await hasText("Unknown severity annotation");
  const unknown = row("bb-synthetic-report-annotation-unknown");
  await until(
    () =>
      evaluate(
        `(()=>{const r=${unknown};return r?.getClientRects().length&&r.textContent.includes("src/other.ts:19")&&!r.textContent.includes("High")&&!r.textContent.includes("Low")})()`,
      ),
    "exact unknown severity row",
  );
  assert.doesNotMatch((await state()).text, /Couldn't load more findings/);
  assert.equal(await evaluate(`!!(${containsButton("Load 100 more")})`), false);
  await click(button("gitlab fixture"), "switch same-name GitLab");
  await hasText("Synthetic GitLab artifact denied");
  await hasText("Synthetic GitLab artifact expired");
  assert.doesNotMatch(
    (await state()).text,
    /No SAST findings in this pipeline|Exact high vulnerability|Unknown severity annotation/,
  );
  await click(button("github fixture"), "return exact old Github scope");
  await hasText(
    "Your GitHub sign-in can't read dependency alerts on this repository.",
  );
  assert.doesNotMatch(
    (await state()).text,
    /No open Dependabot alerts|Synthetic GitLab artifact denied/,
  );
  const read = await trace();
  assert.equal(read.length, 8);
  assert.deepEqual(
    read
      .filter((x) => x.args.repoPath === "/fixture/bitbucket/same")
      .map((x) => [x.command, x.args.limit]),
    [
      ["forge_bb_commit_findings", 100],
      ["forge_bb_commit_findings", 200],
      ["forge_bb_commit_findings", 200],
    ],
  );
  assert.deepEqual(
    read.filter((x) => x.args.repoPath === "/fixture/gitlab/same"),
    [
      {
        command: "forge_gl_pipeline_findings",
        args: { repoPath: "/fixture/gitlab/same", limit: 100 },
      },
    ],
  );
  assert.deepEqual(
    read
      .filter((x) => x.args.repoPath === "/fixture/github/same")
      .map((x) => [x.command, x.args.limit])
      .sort(),
    [
      ["gh_code_scanning_alerts", 100],
      ["gh_dependabot_alerts", 100],
      ["gh_repo_advisories", 100],
      ["gh_secret_scanning_alerts", 100],
    ],
  );
  await clean();
  console.log("Exact provider read trace", JSON.stringify(read));
  evidence(
    "GE-INT-004",
    "findings-cross-provider-late-response-exact-scope-and-unknown-severity",
    "light",
  );
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  socket?.close();
  chrome?.kill();
  server?.close();
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
