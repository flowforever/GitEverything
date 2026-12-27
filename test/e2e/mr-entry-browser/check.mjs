// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-mr-entry-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_MR_ENTRY_FIXTURE_DIST;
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
  if (process.env.GE_MR_ENTRY_REUSE === "1") {
    assert.ok(savedDist, "GE_MR_ENTRY_REUSE needs GE_MR_ENTRY_FIXTURE_DIST");
    await readFile(path.join(dist, "test/e2e/mr-entry-browser/fixture.html"));
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/e2e/mr-entry-browser/fixture.html"),
        },
      },
    });
    if (savedDist) console.log(`Saved review fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/e2e/mr-entry-browser/fixture.html`;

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
  const sq = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const button = (label) =>
    `[...document.querySelectorAll("button")].find(x=>x.getClientRects().length && x.innerText.trim()===${JSON.stringify(label)})`;
  async function click(expression, label) {
    const p = await until(
      () =>
        evaluate(`(() => {
      const el=${expression}; if(!el || el.disabled || el.getAttribute("aria-disabled")==="true")return null;
      el.scrollIntoView({block:"center",inline:"center"});
      const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;
      return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null;
    })()`),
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
  async function key(key, code = key, modifiers = 0) {
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key,
      code,
      modifiers,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      modifiers,
    });
  }
  async function state() {
    return evaluate(`({calls:JSON.parse(document.documentElement.dataset.fixtureCalls||"[]"),violation:document.documentElement.dataset.fixtureViolation,
      gate:document.documentElement.dataset.fixtureGate,refreshGate:document.documentElement.dataset.fixtureWorkRefresh,landing:document.querySelector("[data-fixture-mr-landing]")?.getAttribute("data-fixture-mr-landing"),
      checkout:document.querySelector("[data-fixture-mr-checkout]")?.getAttribute("data-fixture-mr-checkout"),
      tabs:[...document.querySelectorAll("[data-work-document]")].map(x=>x.getAttribute("data-work-document")), activeTab:document.querySelector("[data-work-tab][aria-selected=true]")?.getAttribute("data-work-tab"),
      text:document.body.innerText, buttons:[...document.querySelectorAll("button")].filter(x=>x.getClientRects().length).map(x=>[x.getAttribute("aria-label"),x.innerText])})`);
  }
  const A =
    "https://git.example.invalid/team-a/sub/project/-/merge_requests/42";
  const B =
    "https://git.example.invalid/team-b/sub/project/-/merge_requests/42";
  const C = "https://git.other.invalid/team-a/sub/project/-/merge_requests/42";
  const C43 = C.replace(/42$/, "43");
  const tab = (u) => {
    const p = new URL(u);
    return JSON.stringify([
      p.host,
      p.pathname.split("/-/")[0].slice(1),
      Number(p.pathname.split("/").at(-1)),
    ]);
  };
  const row = (u) => sq("[data-my-work-url=" + JSON.stringify(u) + "]");
  const mywork = async () => {
    await click(
      `document.querySelector('[data-work-tab="home"]')??[...document.querySelectorAll('button')].find(x=>x.getAttribute("aria-label")==="My works")`,
      "My Work",
    );
    await until(async () => {
      const s = await state();
      return (
        s.activeTab === "home" &&
        !s.landing &&
        (await evaluate('!!document.querySelector("[data-my-work-url]")'))
      );
    }, "My Work navigation settled");
  };
  const landing = (u, p, requireUrl = true) =>
    until(async () => {
      const s = await state();
      return (
        (requireUrl
          ? s.landing === u
          : s.landing === u || s.landing === undefined) &&
        s.activeTab === tab(u) &&
        s.checkout === p &&
        s
      );
    }, "exact landing " + u);
  const open = async (u, p) => {
    await click(row(u), u);
    return landing(u, p);
  };
  const tabs = (s, urls) =>
    assert.deepEqual([...s.tabs].sort(), urls.map(tab).sort());
  const event = (name, detail) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent(${JSON.stringify(name)},{detail:${JSON.stringify(detail)}}))`,
    );
  const bell = sq("[data-global-activity]");
  const unread = async (count) =>
    until(
      () =>
        evaluate(
          `(() => {const el=${bell};return !!el && (Number(el.querySelector("[data-activity-unread]")?.innerText??0)===${count}) && (el.getAttribute("aria-label").includes(${JSON.stringify(count + " unread")})===${count > 0})})()`,
        ),
      "exact unread count " + count,
    );
  const notification = async (name) => {
    await click(
      `[...document.querySelectorAll("button")].find(x=>x.getAttribute("aria-label")?.toLowerCase().startsWith("activity & notifications"))`,
      "notification bell",
    );
    await click(
      `[...document.querySelectorAll("button")].find(x=>x.innerText.includes(${JSON.stringify("Notification " + name)}))`,
      "Notification " + name,
    );
  };
  try {
    for (const variant of ["light", "dark"]) {
      await send("Page.navigate", { url: fixture + "?variant=" + variant });
      await until(
        () =>
          evaluate(
            `location.search===${JSON.stringify("?variant=" + variant)}&&document.querySelector("[data-my-work-url]")!==null`,
          ),
        "MyWork initial rows",
      );
      await unread(4);
      // Actual Chromium hit-tested hover and click, never a read on open.
      const bellPoint = await evaluate(
        `(() => {const r=${bell}.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
      );
      await send("Input.dispatchMouseEvent", {
        type: "mouseMoved",
        ...bellPoint,
      });
      await unread(4);
      assert.ok(
        await evaluate(`!${button("Mark all read")}`),
        "hover did not open or acknowledge the panel",
      );
      await click(bell, "open notification panel");
      await until(
        () => evaluate(`!!${button("Mark all read")}`),
        "real panel open",
      );
      await unread(4);
      await key("Escape");
      await until(
        () => evaluate(`!${button("Mark all read")}`),
        "panel closed",
      );
      let s = await open(A, "/fixture/a");
      assert.ok(
        s.calls.some(
          (c) =>
            c.command === "repo_origin_path" &&
            c.args.repoPath === "/fixture/repointed",
        ),
        "stale matching stored clone consulted",
      );
      tabs(s, [A]);
      await mywork();
      s = await open(A, "/fixture/a");
      tabs(s, [A]);
      await mywork();
      s = await open(B, "/fixture/b");
      tabs(s, [A, B]);
      await mywork();
      s = await open(C, "/fixture/c");
      tabs(s, [A, B, C]);
      assert.equal(s.violation, undefined);
      evidence(
        "GE-MR-001",
        "actual-mywork-full-identity-same-iid-repointed-clone-tab-dedup",
        variant,
      );

      await click(sq('[data-fixture-link="beta"]'), "Related Beta");
      s = await landing(B, "/fixture/b");
      tabs(s, [A, B, C]);
      await click(sq('[data-fixture-link="gamma"]'), "Related Gamma");
      s = await landing(C43, "/fixture/c");
      tabs(s, [A, B, C, C43]);
      const urlReads = s.calls.filter(
        (c) => c.command === "gitlab_work_watch_mr" && c.phase === "done",
      );
      assert.equal(urlReads.at(-1).args.url, C43);
      await click(sq('[data-fixture-link="slow"]'), "Related slow Alpha");
      await until(
        async () => (await state()).gate === "44",
        "pending slow URL resolve",
      );
      await mywork();
      await open(A, "/fixture/a");
      await event("fixture-release", null);
      await until(
        async () =>
          (await state()).calls.some(
            (c) =>
              c.command === "gitlab_work_watch_mr" &&
              c.phase === "done" &&
              c.args.url.endsWith("/44"),
          ),
        "slow URL resolved",
      );
      await delay(300);
      s = await landing(A, "/fixture/a");
      tabs(s, [A, B, C, C43]);
      assert.equal(s.violation, undefined);
      evidence(
        "GE-MR-001",
        "actual-url-canonical-cross-host-open-existing-dedup-and-late-navigation",
        variant,
      );

      await click(
        sq("[data-work-tab=" + JSON.stringify(tab(C)) + "]"),
        "activate Gamma before close",
      );
      await landing(C, "/fixture/c");
      await click(
        sq(
          "[data-work-document=" +
            JSON.stringify(tab(C)) +
            "] button[aria-label^=Close]",
        ),
        "close Gamma",
      );
      s = await until(async () => {
        const next = await state();
        return !next.tabs.includes(tab(C)) && next;
      }, "Gamma tab removed");
      tabs(s, [A, B, C43]);
      await notification("Gamma");
      s = await landing(C, "/fixture/c", false);
      await unread(3);
      tabs(s, [A, B, C, C43]);
      await notification("Beta");
      s = await landing(B, "/fixture/b");
      await unread(2);
      tabs(s, [A, B, C, C43]);
      await mywork();
      await notification("Beta");
      s = await landing(B, "/fixture/b");
      await unread(2);
      tabs(s, [A, B, C, C43]);
      assert.equal(s.violation, undefined);
      evidence(
        "GE-MR-001",
        "actual-notification-authority-exact-project-repeat-tab-dedup",
        variant,
      );
      const A43 = A.replace(/42$/, "43");
      await mywork();
      await event("fixture-browser", { url: A43, foreground: false });
      s = await until(async () => {
        const next = await state();
        return next.tabs.includes(tab(A43)) && next;
      }, "browser bridge background tab");
      assert.equal(
        s.landing,
        undefined,
        "background handoff must stay on My Work",
      );
      tabs(s, [A, B, C, C43, A43]);
      await event("fixture-browser", { url: A43, foreground: true });
      s = await landing(A43, "/fixture/a");
      tabs(s, [A, B, C, C43, A43]);
      await mywork();
      await event("fixture-browser", { url: C, foreground: true });
      s = await landing(C, "/fixture/c", false);
      tabs(s, [A, B, C, C43, A43]);
      assert.equal(s.violation, undefined);
      evidence(
        "GE-MR-001",
        "actual-browser-handoff-background-foreground-exact-dedup",
        variant,
      );
      await notification("Repo Alpha");
      await until(
        () =>
          evaluate(
            'document.querySelector("[data-fixture-repo-landing]")?.getAttribute("data-fixture-repo-landing")==="/fixture/a" && document.querySelector("[data-fixture-repo-tab]")?.getAttribute("data-fixture-repo-tab")==="history"',
          ),
        "exact repository history destination",
      );
      await unread(1);
      await click(bell, "open notification panel again");
      await unread(1);
      await click(button("Mark all read"), "explicit mark all read");
      await unread(0);
      await key("Escape");
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-007",
        "actual-unread-hover-open-exact-mr-repo-route-and-mark-all",
        variant,
      );
      // Refresh semantics are independent of theme; run once after both badge
      // variants so virtual time cannot leak across subsequent navigation.
      if (variant !== "dark") continue;
      await mywork();
      const filter = sq('[aria-label="Filter your work"]');
      await click(filter, "work filter");
      await send("Input.insertText", { text: "Alpha" });
      await until(
        () =>
          evaluate(
            `${filter}.value==="Alpha" && !!${row(A)} && !${row(B)} && !${row(C)}`,
          ),
        "real filter leaves Alpha only",
      );
      const identity = await evaluate(
        `(() => {window.fixtureOldInput=${filter};window.fixtureOldRow=${row(A)};return {timeOrigin:performance.timeOrigin,now:Date.now()}})()`,
      );
      // No hidden cache edits: use Chromium's actual offline/online events and
      // virtual clock to age the 60s query naturally while offline.
      const beforeRefresh = (await state()).calls.filter(
        (c) =>
          c.command === "gitlab_work_items" &&
          c.args.section === "mine" &&
          c.args.status === "open",
      ).length;
      await event("fixture-hold-work-refresh", null);
      await send("Network.enable");
      await send("Network.emulateNetworkConditions", {
        offline: true,
        latency: 0,
        downloadThroughput: 0,
        uploadThroughput: 0,
      });
      await until(
        () => evaluate("navigator.onLine===false"),
        "browser offline",
      );
      await send("Emulation.setVirtualTimePolicy", {
        policy: "advance",
        budget: 61000,
      });
      await until(
        () => evaluate("Date.now()>=" + (identity.now + 60000)),
        "real Chromium virtual time stale threshold",
        25000,
      );
      await send("Emulation.setVirtualTimePolicy", { policy: "pause" });
      assert.equal(
        (await state()).calls.filter(
          (c) =>
            c.command === "gitlab_work_items" &&
            c.args.section === "mine" &&
            c.args.status === "open",
        ).length,
        beforeRefresh,
        "offline must not start the work request",
      );
      assert.ok(
        await evaluate(
          `${filter}===window.fixtureOldInput && ${row(A)}===window.fixtureOldRow`,
        ),
        "offline preserves current DOM",
      );
      await send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
      await until(async () => {
        await send("Emulation.setVirtualTimePolicy", {
          policy: "advance",
          budget: 250,
        });
        return evaluate(
          "navigator.onLine===true && document.documentElement.dataset.fixtureWorkRefresh==='held'",
        );
      }, "automatic native-boundary refresh held after reconnect");
      const bound = (await state()).calls.filter(
        (c) =>
          c.command === "gitlab_work_items" &&
          c.args.section === "mine" &&
          c.args.status === "open",
      ).length;
      assert.equal(bound, beforeRefresh + 1);
      assert.ok(
        await evaluate(
          `performance.timeOrigin===${identity.timeOrigin} && ${filter}===window.fixtureOldInput && ${filter}.value==="Alpha" && ${row(A)}===window.fixtureOldRow && ${row(A)}.innerText.includes("Alpha review 42") && !${row(A)}.innerText.includes("refreshed")`,
        ),
      );
      await event("fixture-release-work-refresh", null);
      await until(async () => {
        await send("Emulation.setVirtualTimePolicy", {
          policy: "advance",
          budget: 250,
        });
        return evaluate(
          `${row(A)}?.innerText.includes("Alpha review 42 refreshed")`,
        );
      }, "new row shown after release");
      assert.ok(
        await evaluate(
          `performance.timeOrigin===${identity.timeOrigin} && ${filter}===window.fixtureOldInput && ${filter}.value==="Alpha" && !${row(B)} && !${row(C)}`,
        ),
      );
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-007",
        "actual-automatic-reconnect-refresh-retains-row-filter-and-document",
        variant,
      );
      evidence(
        "GE-NAT-003",
        "actual-browser-offline-mywork-no-poll-single-reconnect-held-row",
        variant,
      );
    }
  } catch (error) {
    const s = await state();
    console.error(
      JSON.stringify({ ...s, calls: s.calls.slice(-45) }, null, 2).slice(
        0,
        24000,
      ),
    );
    throw error;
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
