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

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-security-privacy-"));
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
        input: path.resolve("test/e2e/security-privacy-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/e2e/security-privacy-browser/fixture.html`;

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
  await send("Browser.grantPermissions", {
    origin,
    permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
  });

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
    if (!process.env.GE_SECURITY_SCREENSHOT_DIR) return;
    const dir = path.resolve(process.env.GE_SECURITY_SCREENSHOT_DIR);
    await mkdir(dir, { recursive: true });
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    await writeFile(path.join(dir, name + ".png"), Buffer.from(data, "base64"));
  }
  const preview =
    "document.querySelector(\"textarea[aria-label='Diagnostic report preview']\")";
  const reportCalls = async () =>
    (await calls()).filter((c) => c.command === "create_diagnostic_report");
  const saveCalls = async () =>
    (await calls()).filter((c) => c.command === "save_diagnostic_report");
  for (const theme of ["light", "dark"]) {
    const url = fixture + "?theme=" + theme + "&reject=1";
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!document.querySelector('[data-rail-item=about]')`,
        ),
      "actual Settings rail",
    );
    // Navigate from Settings → About (not a direct mount of the diagnostic section).
    await click("button", "About");
    await until(
      () => evaluate('document.body.innerText.includes("Diagnostic logs")'),
      "About local log controls",
    );
    await evaluate(
      'navigator.clipboard.writeText("isolated clipboard sentinel")',
    );
    assert.equal((await reportCalls()).length, 0);
    assert.equal((await saveCalls()).length, 0);
    assert.equal(await evaluate(`!!${preview}`), false);
    await click("button", "Generate log report");
    await until(
      () =>
        evaluate(
          'document.body.innerText.includes("Could not generate the local report.")',
        ),
      "generic report failure",
    );
    assert.equal(
      await evaluate(
        'document.body.innerText.includes("synthetic-private-token-NA7")',
      ),
      false,
    );
    assert.equal(await evaluate(`!!${preview}`), false);
    let reads = await reportCalls();
    assert.equal(reads.length, 1);
    assert.equal(reads[0].args.endMs - reads[0].args.startMs, 7200000);
    assert.ok(
      reads[0].args.endMs <= reads[0].at &&
        reads[0].at - reads[0].args.endMs < 3000,
    );
    await click("button", "Generate log report");
    const text = await until(
      () => evaluate(`${preview}?.value`),
      "actual report preview",
    );
    assert.match(text, /^GitEverything diagnostic report\n/);
    assert.equal(await evaluate(`${preview}.readOnly`), true);
    assert.equal(
      await evaluate(
        'document.body.innerText.includes("Could not generate the local report.")',
      ),
      false,
    );
    assert.equal((await saveCalls()).length, 0);
    assert.equal(
      await evaluate("navigator.clipboard.readText()"),
      "isolated clipboard sentinel",
    );
    await click("button", "Copy report");
    await until(
      () => evaluate('document.body.innerText.includes("Report copied.")'),
      "explicit copy",
    );
    assert.equal(await evaluate("navigator.clipboard.readText()"), text);
    await click("button", "Save as .txt");
    await until(
      async () => (await saveCalls()).length === 1,
      "explicit cancelable save attempt",
    );
    await until(
      () =>
        evaluate(
          '[...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Save as .txt"&&!b.disabled)',
        ),
      "save cancellation returns idle",
    );
    assert.equal(
      await evaluate('document.body.innerText.includes("Report saved.")'),
      false,
    );
    await click("button", "Save as .txt");
    await until(
      () => evaluate('document.body.innerText.includes("Report saved.")'),
      "second explicit save",
    );
    const saves = await saveCalls();
    assert.deepEqual(
      saves.map((s) => s.args),
      [{ report: text }, { report: text }],
    );
    assert.equal(
      (await calls()).filter((c) => c.command === "plugin:opener|open_url")
        .length,
      0,
    );
    await screenshot("diagnostics-preview-" + theme);
    evidence(
      "GE-SEC-002",
      "diagnostic-failure-private-error-and-explicit-copy-save",
      theme,
    );

    // Change the actual radio controls; old preview is dropped immediately.
    // Label clicks select the native form element, no fake UI state.
    await click("label", "Last 24 hours");
    assert.equal(await evaluate(`!!${preview}`), false);
    await click("button", "Generate log report");
    await until(() => evaluate(`${preview}?.value`), "rolling day preview");
    reads = await reportCalls();
    assert.equal(reads.length, 3);
    assert.equal(reads[2].args.endMs - reads[2].args.startMs, 86400000);
    assert.ok(
      reads[2].args.endMs <= reads[2].at &&
        reads[2].at - reads[2].args.endMs < 3000,
    );
    await click("label", "Custom range");
    assert.equal(await evaluate(`!!${preview}`), false);
    const expectedCustom = await evaluate(
      `[...document.querySelectorAll("input[type=datetime-local]")].map(el=>new Date(el.value).getTime())`,
    );
    assert.equal(expectedCustom.length, 2);
    assert.ok(expectedCustom[0] < expectedCustom[1]);
    await click("button", "Generate log report");
    await until(() => evaluate(`${preview}?.value`), "valid custom preview");
    reads = await reportCalls();
    assert.equal(reads.length, 4);
    assert.deepEqual(reads[3].args, {
      startMs: expectedCustom[0],
      endMs: expectedCustom[1],
    });
    // Current form stays unchanged: a later wall-clock time makes the entire
    // selected range expired, and an earlier wall-clock time places it in the
    // future. These are actual UI Generate clicks on the production component,
    // using only the fixture's synthetic wall clock.
    assert.ok(
      (await evaluate("document.body.innerText")).includes(
        "Keeps up to 30 days of app events on this device.",
      ),
    );
    const storedRange = () =>
      evaluate(
        `[...document.querySelectorAll("input[type=datetime-local]")].map(el=>new Date(el.value).getTime())`,
      );
    for (const days of [31, -1]) {
      assert.equal(
        await evaluate(`window.fixtureDiagnosticClock(${days})`),
        days * 86400000,
      );
      assert.deepEqual(await storedRange(), expectedCustom);
      if (days === 31)
        assert.ok(
          expectedCustom[1] <= (await evaluate("Date.now()-30*86400000")),
        );
      else assert.ok(expectedCustom[1] > (await evaluate("Date.now()")));
      await click("button", "Generate log report");
      await until(
        () =>
          evaluate(
            'document.body.innerText.includes("Choose a valid range that overlaps the last 30 days.")',
          ),
        "actual expired or future diagnostic range rejected",
      );
      assert.equal((await reportCalls()).length, 4);
      assert.equal((await saveCalls()).length, 2);
      assert.equal(await evaluate(`!!${preview}`), false);
      assert.equal(
        await evaluate(
          '[...document.querySelectorAll("button")].some(b=>["Copy report","Save as .txt"].includes(b.textContent.trim()))',
        ),
        false,
      );
      assert.equal(await evaluate("navigator.clipboard.readText()"), text);
    }
    assert.equal(await evaluate("window.fixtureDiagnosticClock(0)"), 0);
    assert.deepEqual(await storedRange(), expectedCustom);
    await click("button", "Generate log report");
    await until(
      () => evaluate(`${preview}?.value`),
      "valid range succeeds after clock restored",
    );
    assert.equal((await reportCalls()).length, 5);
    assert.deepEqual((await reportCalls())[4].args, {
      startMs: expectedCustom[0],
      endMs: expectedCustom[1],
    });
    evidence(
      "GE-NAT-007",
      "diagnostic-retention-and-future-ranges-refuse-without-export",
      theme,
    );

    // Clear the required start with actual keyboard input, rather than setting
    // form values in test state or synthetic JS events.
    const start = await until(
      () =>
        evaluate(
          'document.querySelector("input[type=datetime-local]")?.getBoundingClientRect().toJSON()',
        ),
      "custom start input",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: start.x + 10,
      y: start.y + start.height / 2,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: start.x + 10,
      y: start.y + start.height / 2,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Backspace",
      code: "Backspace",
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Backspace",
      code: "Backspace",
    });
    await until(
      () =>
        evaluate(
          'document.querySelector("input[type=datetime-local]").value===""',
        ),
      "actual incomplete date field",
    );
    await click("button", "Generate log report");
    await until(
      () =>
        evaluate(
          'document.body.innerText.includes("Choose a valid range that overlaps the last 30 days.")',
        ),
      "invalid range local rejection",
    );
    assert.equal((await reportCalls()).length, 5);
    assert.equal(await evaluate(`!!${preview}`), false);
    assert.equal((await saveCalls()).length, 2);
    assert.equal(
      (await calls()).filter((c) =>
        /plugin:store\|(set|save|delete)|plugin:opener\|open_url|set_secret|delete_secret|upload|create.*comment/.test(
          c.command,
        ),
      ).length,
      0,
    );
    evidence(
      "GE-NAT-007",
      "diagnostic-range-two-hours-day-custom-exact-invalid-no-read",
      theme,
    );
  }

  const url = fixture + "?markdown";
  await send("Page.navigate", { url });
  await until(
    () =>
      evaluate(
        `location.href===${JSON.stringify(url)} && document.querySelector("main")?.innerText.includes("Synthetic untrusted merge request text")`,
      ),
    "production Markdown body",
  );
  assert.equal(
    await evaluate(
      'document.querySelector("main script,main form,main iframe,main map,main area,[onclick]")!==null',
    ),
    false,
  );
  assert.equal(
    await evaluate("document.documentElement.dataset.fixtureExecuted"),
    undefined,
  );
  assert.equal(
    await evaluate(
      '[...document.querySelectorAll("main a")].find(a=>a.textContent==="Script URL").hasAttribute("href")',
    ),
    false,
  );
  for (const name of [
    "Script URL",
    "Unsupported scheme",
    "Authority link",
    "Encoded authority link",
    "Forged reference",
    "Inline event",
  ]) {
    await click(name === "Inline event" ? "span" : "a", name);
    assert.equal(await evaluate("location.href"), url);
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureExecuted"),
      undefined,
    );
  }
  // Explicitly hover a legitimate external link; the real link-preview opt-out
  // must prevent any network preview or invocation before clicking.
  const point = await target("a", "Explicit external link");
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  await delay(900);
  assert.equal(
    (await calls()).filter((c) =>
      /preview|opener|forge_repo_url/.test(c.command),
    ).length,
    0,
  );
  assert.equal(await evaluate("location.href"), url);
  await screenshot("hostile-markdown");
  evidence(
    "GE-SEC-001",
    "malicious-markdown-script-form-ref-and-authority-inert",
    "renderer-body",
  );
  await click("a", "Explicit external link");
  await until(
    async () =>
      (await calls()).filter((c) => c.command === "plugin:opener|open_url")
        .length === 1,
    "explicit system-browser handoff",
  );
  assert.deepEqual(
    (await calls())
      .filter((c) => c.command === "plugin:opener|open_url")
      .map((c) => c.args.url),
    ["https://allowed.invalid/documentation"],
  );
  assert.equal(await evaluate("location.href"), url);
  // Browser never reaches either synthetic host; the fake opener is the only
  // intended boundary. Fetch intercept blocks attempts before network I/O.
  assert.deepEqual(blocked, []);
  assert.deepEqual(
    network.filter(
      (url) => /^https?:/.test(url) && !url.startsWith(origin + "/"),
    ),
    [],
  );
  evidence(
    "GE-SEC-002",
    "markdown-preview-opted-out-explicit-handoff-only",
    "renderer-body",
  );
  const forbiddenCanaries = [
    "GE-SYNTHETIC-ARTIFACT-EXTRACT-CANARY",
    "GE-SYNTHETIC-SECRET-FIELD-CANARY",
  ];
  const row = 'button[data-row="gl-secret-synthetic-secret-finding"]';
  const detail = 'section[aria-label="Selected finding detail"]';
  const findingsCalls = async () =>
    (await calls())
      .filter((c) => c.command === "forge_gl_pipeline_findings")
      .map((c) => c.args);
  const openCalls = async () =>
    (await calls())
      .filter((c) => c.command === "plugin:opener|open_url")
      .map((c) => c.args.url);
  const noArtifactLeak = async () => {
    const html = await evaluate('document.querySelector("main")?.outerHTML');
    assert.ok(html);
    const trace = JSON.stringify(await calls());
    for (const token of forbiddenCanaries) {
      assert.ok(!html.includes(token));
      assert.ok(!trace.includes(token));
    }
    assert.equal(
      await evaluate("document.documentElement.dataset.fixtureExecuted"),
      undefined,
    );
    assert.equal(
      await evaluate("navigator.clipboard.readText()"),
      "GE-SYNTHETIC-CLIPBOARD-UNCHANGED",
    );
    assert.deepEqual(
      (await calls()).filter((c) =>
        /hosted_image|link_preview|secret_locations|set_secret|delete_secret|upload|clipboard|save_diagnostic_report|forge_(?!status$|gl_pipeline_findings$)|gh_.*(?:location|secret_value)/i.test(
          c.command,
        ),
      ),
      [],
    );
    assert.deepEqual(blocked, []);
    assert.deepEqual(
      network.filter((u) => /^https?:/.test(u) && !u.startsWith(origin + "/")),
      [],
    );
  };
  for (const theme of ["light", "dark"]) {
    const url = fixture + "?findings=available&theme=" + theme;
    await send("Page.navigate", { url });
    const label = await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(row)})?.textContent.trim()`,
        ),
      "actual secret metadata finding row",
    );
    await evaluate(
      'navigator.clipboard.writeText("GE-SYNTHETIC-CLIPBOARD-UNCHANGED")',
    );
    await noArtifactLeak();
    assert.deepEqual(await openCalls(), []);
    await click(row, label);
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(detail)})?.innerText.includes("Scanner metadata only; no secret content.")`,
        ),
      "actual selected finding detail",
    );
    assert.ok(
      await evaluate(
        `(()=>{const t=document.querySelector(${JSON.stringify(detail)})?.innerText??"";return ["Synthetic secret metadata","src/observed.txt:7","Synthetic scanner","High"].every(x=>t.includes(x))})()`,
      ),
    );
    assert.deepEqual(await findingsCalls(), [
      { repoPath: "/synthetic/review-checkout", limit: 100 },
    ]);
    for (const name of [
      "Blocked file destination",
      "Blocked script destination",
    ]) {
      assert.ok(
        await evaluate(
          `(()=>{const e=[...document.querySelectorAll(${JSON.stringify(detail + ' [data-slot="badge"]')})].find(x=>x.textContent.trim()===${JSON.stringify(name)});return !!e&&!e.closest('button,a,[role=button]')&&!e.hasAttribute('href')&&!e.hasAttribute('tabindex')})()`,
        ),
      );
      await click(detail + ' [data-slot="badge"]', name);
      assert.deepEqual(await openCalls(), []);
      assert.equal(await evaluate("location.href"), url);
      await noArtifactLeak();
    }
    await click(detail + " button", "Allowed reference");
    await until(
      async () => (await openCalls()).length === 1,
      "exact explicit allowed reference",
    );
    await click(detail + " button", "View file on GitLab");
    await until(
      async () => (await openCalls()).length === 2,
      "exact explicit GitLab blob",
    );
    assert.deepEqual(await openCalls(), [
      "https://allowed.invalid/reference",
      "https://synthetic.example.invalid/team/project/-/blob/" +
        "a".repeat(40) +
        "/src/observed.txt#L7",
    ]);
    assert.deepEqual(await findingsCalls(), [
      { repoPath: "/synthetic/review-checkout", limit: 100 },
    ]);
    await noArtifactLeak();
    evidence(
      "GE-SEC-002",
      "actual-secret-artifact-detail-ignores-extra-private-fields-and-scheme-refusal",
      theme,
    );
    const denied = fixture + "?findings=forbidden&theme=" + theme;
    await send("Page.navigate", { url: denied });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(denied)}&&document.body?.innerText.includes("Your GitLab sign-in can't read this project's job artifacts.")`,
        ),
      "actual forbidden artifact denial",
    );
    await evaluate(
      'navigator.clipboard.writeText("GE-SYNTHETIC-CLIPBOARD-UNCHANGED")',
    );
    assert.equal(
      await evaluate(`!!document.querySelector(${JSON.stringify(row)})`),
      false,
    );
    assert.ok(
      await evaluate(
        '!document.body.innerText.includes("No secrets detected in this pipeline") && !document.body.innerText.includes("View file on GitLab") && !document.body.innerText.includes("Synthetic secret metadata")',
      ),
    );
    assert.deepEqual(await findingsCalls(), [
      { repoPath: "/synthetic/review-checkout", limit: 100 },
    ]);
    assert.deepEqual(await openCalls(), []);
    await noArtifactLeak();
    evidence(
      "GE-SEC-002",
      "actual-forbidden-artifact-not-clean-no-secret-action",
      theme,
    );
    const github = fixture + "?findings=github&theme=" + theme;
    await send("Page.navigate", { url: github });
    const ghRow = 'button[data-row="secret-71"]';
    const ghLabel = await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(ghRow)})?.textContent.trim()`,
        ),
      "actual GitHub secret alert row",
    );
    await evaluate(
      'navigator.clipboard.writeText("GE-SYNTHETIC-CLIPBOARD-UNCHANGED")',
    );
    await noArtifactLeak();
    assert.deepEqual(await openCalls(), []);
    await click(ghRow, ghLabel);
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(detail)})?.innerText.includes("Open this alert on GitHub to see where the secret appears and manage it.")`,
        ),
      "actual alert detail without location lookup",
    );
    assert.ok(
      await evaluate(
        `(()=>{const t=document.querySelector(${JSON.stringify(detail)})?.innerText??"";return ["Synthetic GitHub secret metadata","Validity","Publicly leaked","Yes"].every(x=>t.includes(x))})()`,
      ),
    );
    const ghCalls = async () =>
      (await calls())
        .filter((c) => c.command.startsWith("gh_"))
        .map((c) => ({ command: c.command, args: c.args }))
        .sort((a, b) => a.command.localeCompare(b.command));
    const ghExpected = [
      "gh_code_scanning_alerts",
      "gh_dependabot_alerts",
      "gh_repo_advisories",
      "gh_secret_scanning_alerts",
    ].map((command) => ({
      command,
      args: { repoPath: "/synthetic/review-checkout", limit: 100 },
    }));
    assert.deepEqual(await ghCalls(), ghExpected);
    assert.deepEqual(await findingsCalls(), []);
    assert.deepEqual(await openCalls(), []);
    await noArtifactLeak();
    await click(detail + " button", "View on GitHub");
    await until(
      async () => (await openCalls()).length === 1,
      "exact explicit alert handoff",
    );
    assert.deepEqual(await openCalls(), [
      "https://github.example.invalid/team/project/security/secret-scanning/71",
    ]);
    assert.equal(await evaluate("location.href"), github);
    assert.deepEqual(await ghCalls(), ghExpected);
    await noArtifactLeak();
    evidence(
      "GE-SEC-002",
      "actual-github-secret-metadata-no-location-fetch-or-secret-exposure",
      theme,
    );
  }
  console.log(
    "Security/privacy Chromium journeys passed (synthetic native boundary).",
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
