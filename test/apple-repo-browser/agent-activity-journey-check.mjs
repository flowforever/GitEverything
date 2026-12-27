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

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-agent-activity-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_AGENT_ACTIVITY_FIXTURE_DIST;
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
  if (process.env.GE_AGENT_ACTIVITY_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_AGENT_ACTIVITY_REUSE needs GE_AGENT_ACTIVITY_FIXTURE_DIST",
    );
    await readFile(
      path.join(
        dist,
        "test/apple-repo-browser/agent-activity-journey-fixture.html",
      ),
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
            "test/apple-repo-browser/agent-activity-journey-fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved agent activity fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/agent-activity-journey-fixture.html`;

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
  async function state() {
    return evaluate(
      `({trace:JSON.parse(document.documentElement.dataset.fixtureTrace??"[]"), violation:document.documentElement.dataset.fixtureViolation,text:document.body.innerText, rows:[...document.querySelectorAll(".tray-row")].map(x=>x.title), unread:document.querySelector("[data-activity-unread]")?.textContent})`,
    );
  }
  async function click(expression, label) {
    const coords = await until(
      () =>
        evaluate(
          `(()=>{const el=${expression};if(!el||el.disabled)return null;el.scrollIntoView({block:"center",inline:"center"});const r=el.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return r.width&&r.height&&el.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "clickable " + label,
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...coords });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...coords,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...coords,
    });
  }
  const locate = (s) => `document.querySelector(${JSON.stringify(s)})`;
  const textButton = (selector, label) =>
    `[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.innerText.trim()===${JSON.stringify(label)})`;
  const workRange = (r) =>
    click(textButton('[aria-label="Worktree activity range"] button', r), r);
  const mrRange = (r) =>
    click(textButton('[aria-label="Merge Request range"] button', r), r);
  const sections = () =>
    evaluate(
      `Object.fromEntries(["Active Worktrees","Recent Worktrees","Merge Requests"].map(n=>[n,[...document.querySelectorAll('section[aria-label="'+n+'"] .tray-row')].map(b=>b.title)]))`,
    );
  const exact = (actual, expected) =>
    assert.deepEqual(
      actual,
      expected.map((n) => "Same project · " + n),
    );
  const trace = (cmd) =>
    state().then((s) => s.trace.filter((x) => x.command === cmd));
  const control = (event, detail) =>
    evaluate(
      `window.dispatchEvent(new CustomEvent(${JSON.stringify(event)},{detail:${JSON.stringify(detail)}}))`,
    );
  const clean = async () => assert.equal((await state()).violation, undefined);
  const hasText = (str) =>
    until(
      () =>
        evaluate(`document.body.innerText.includes(${JSON.stringify(str)})`),
      str,
    );
  const openTray = async () => {
    const url = fixture + "?surface=tray&theme=light";
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!document.querySelector('[title="Same project · active-older"]')`,
        ),
      "real tray window",
    );
  };
  const row = (name) => locate('[title="Same project · ' + name + '"]');
  try {
    await openTray();
    await workRange("1h");
    let parts = await sections();
    exact(parts["Active Worktrees"], ["active-older"]);
    exact(parts["Recent Worktrees"], ["recent-today"]);
    await workRange("4h");
    exact((await sections())["Recent Worktrees"], [
      "recent-today",
      "recent-2h",
    ]);
    await workRange("Today");
    const includes2h = await evaluate(
      "Date.now()-new Date().setHours(0,0,0,0)>=7200000",
    );
    exact(
      (await sections())["Recent Worktrees"],
      includes2h ? ["recent-today", "recent-2h"] : ["recent-today"],
    );
    await workRange("3 days");
    exact((await sections())["Recent Worktrees"], [
      "recent-today",
      "recent-2h",
      "recent-26h",
    ]);
    await hasText("Fixture older team MR");
    await mrRange("24h");
    await until(
      () =>
        evaluate('!document.body.innerText.includes("Fixture older team MR")'),
      "MR range update",
    );
    parts = await sections();
    exact(parts["Active Worktrees"], ["active-older"]);
    exact(parts["Recent Worktrees"], [
      "recent-today",
      "recent-2h",
      "recent-26h",
    ]);
    await click(row("recent-2h"), "recent two-hour checkout");
    let selected = await until(async () => {
      const t = await trace("fixture_checkout_target");
      return t.length && t;
    }, "exact checkout action");
    assert.deepEqual(selected, [
      {
        command: "fixture_checkout_target",
        path: "/fixture/trays/project/.worktrees/recent-two",
        index: 0,
        generation: 10,
      },
    ]);
    assert.ok(
      (await trace("tray_popover_action")).some(
        (x) => x.action === "range" && x.days === 1,
      ),
    );
    await openTray();
    exact((await sections())["Recent Worktrees"], [
      "recent-today",
      "recent-2h",
      "recent-26h",
    ]);
    await clean();
    evidence(
      "GE-AG-005",
      "tray-active-pinned-range-independent-index-generation",
      "light",
    );
    await control("fixture-tray-control", "hold-next");
    await click(locate('[aria-label="Refresh activity"]'), "refresh");
    const held = await until(async () => {
      const t = await trace("fixture_snapshot_held");
      return t[0];
    }, "held older snapshot");
    await control("fixture-tray-control", "advance");
    await click(
      locate('[aria-label="Refresh activity"]'),
      "refresh newer snapshot",
    );
    const newer = await until(async () => {
      const t = await trace("fixture_backend_generation");
      return t[0];
    }, "new generation");
    assert.ok(newer.generation > held.generation);
    await hasText("fresh-worktree-" + newer.generation);
    await control("fixture-tray-control", "release-held");
    await until(
      async () => (await trace("fixture_old_snapshot_released")).length,
      "older snapshot released",
    );
    await delay(1200);
    exact((await sections())["Active Worktrees"], [
      "fresh-worktree-" + newer.generation,
    ]);
    assert.equal(
      await evaluate(
        "document.documentElement.dataset.fixtureOldGenerationReappeared",
      ),
      undefined,
    );
    await control("fixture-tray-control", "invalidate-next-action");
    await click(
      row("fresh-worktree-" + newer.generation),
      "stale checkout row",
    );
    const rejected = await until(async () => {
      const t = await trace("fixture_stale_action_rejected");
      return t[0];
    }, "rejected stale index");
    assert.equal(rejected.generation, newer.generation);
    assert.equal((await trace("fixture_checkout_target")).length, 0);
    await hasText("Activity changed. Please try again.");
    await hasText("fresh-worktree-" + rejected.current);
    const latest = (await trace("fixture_backend_generation")).at(-1);
    await click(
      row("fresh-worktree-" + rejected.current),
      "current checkout retry",
    );
    selected = await until(async () => {
      const t = await trace("fixture_checkout_target");
      return t.length && t;
    }, "current generation action");
    assert.deepEqual(selected, [
      {
        command: "fixture_checkout_target",
        path: latest.paths[0],
        index: 0,
        generation: latest.generation,
      },
    ]);
    await clean();
    evidence(
      "GE-AG-005",
      "tray-late-snapshot-stale-action-rejected-before-retry",
      "light",
    );

    const url =
      fixture +
      "?surface=activity&docs=1&mode=changes&layout=vertical&theme=light";
    await send("Page.navigate", { url });
    const summary = "summary[data-agent-follow-control]";
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!document.querySelector(${JSON.stringify(summary)})`,
        ),
      "real Repo Changes agent activity",
      30000,
    );
    const strip = () =>
      evaluate(
        `document.querySelector(${JSON.stringify(summary)})?.closest("details")?.innerText`,
      );
    assert.match(await strip(), /Codex \+ Claude Code/);
    assert.match(await strip(), /Editing in this worktree · 3 sessions/);
    await click(locate(summary), "agent activity disclosure");
    const codexButtons = () =>
      evaluate(
        `[...document.querySelector(${JSON.stringify(summary)})?.closest("details")?.querySelectorAll("button")??[]].filter(x=>x.innerText.includes("Open Codex session")).map(x=>x.innerText)`,
      );
    assert.deepEqual((await codexButtons()).map((s) => s.trim()).sort(), [
      "Open Codex session\n55555555",
      "Open Codex session\n66666666",
    ]);
    assert.match(await strip(), /Source unconfirmed/);
    assert.match(await strip(), /resolve\.ts/);
    assert.doesNotMatch(await strip(), /source-map\.ts|77777777/);
    const openCodex = (suffix) =>
      click(
        `[...document.querySelector(${JSON.stringify(summary)})?.closest("details")?.querySelectorAll("button")??[]].find(x=>x.innerText.includes("Open Codex session")&&x.innerText.includes(${JSON.stringify(suffix)}))`,
        "open Codex " + suffix,
      );
    await openCodex("55555555");
    await openCodex("66666666");
    const path = "/synthetic/orbit-ui/.worktrees/nav";
    const ids = [
      "11111111-2222-4333-8444-555555555555",
      "22222222-3333-4444-8555-666666666666",
    ];
    assert.deepEqual(
      (await trace("agent_progress_open_codex_session")).map((x) => [
        x.repoPath,
        x.sessionId,
      ]),
      ids.map((id) => [path, id]),
    );
    await control("fixture-agent-control", "fail-next-open");
    await openCodex("66666666");
    await hasText("Synthetic Codex opener unavailable");
    assert.deepEqual(
      (await trace("agent_progress_open_codex_session")).map((x) => [
        x.repoPath,
        x.sessionId,
      ]),
      [...ids, ids[1]].map((id) => [path, id]),
    );
    await clean();
    evidence(
      "GE-AG-001",
      "real-repo-agent-session-only-and-exact-open-codex",
      "light",
    );
    await control("fixture-agent-control", "settle");
    await until(
      async () => /Recent agent activity/.test(await strip()),
      "normal polling settles activity",
    );
    assert.doesNotMatch(
      await strip(),
      /Source unconfirmed|Claude Code|source-map\.ts/,
    );
    assert.match(await strip(), /resolve\.ts/);
    assert.ok(
      (await trace("agent_progress_read")).some((x) =>
        x.events.some((e) => e.status === "ended"),
      ),
    );
    // Confirm explicit activity navigation uses the changed file on this exact
    // checkout, not another linked worktree's same repository/branch events.
    await click(
      locate('[data-row="unstaged:src/navigation/source-map.ts"]'),
      "different changed file on same checkout",
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-diff-file-path="src/navigation/source-map.ts"]')`,
        ),
      "different actual Diff visible",
    );
    const beforeActivityDiff = (await trace("git_diff_file")).length;
    await click(
      `[...document.querySelector(${JSON.stringify(summary)})?.closest("details")?.querySelectorAll("button")??[]].find(b=>b.innerText.includes("resolve.ts")&&!b.innerText.includes("Open Codex"))`,
      "open confirmed activity file",
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-diff-file-path="src/navigation/resolve.ts"]')`,
        ),
      "exact confirmed activity Diff visible",
    );
    const activityReads = (await trace("git_diff_file")).slice(
      beforeActivityDiff,
    );
    assert.ok(
      activityReads.some(
        (r) =>
          r.repoPath === path && r.filePath === "src/navigation/resolve.ts",
      ) ||
        (await trace("git_diff_file")).some(
          (r) =>
            r.repoPath === path && r.filePath === "src/navigation/resolve.ts",
        ),
      "native exact checkout Diff source (may already be cached)",
    );
    await clean();
    evidence(
      "GE-AG-001",
      "confirmed-agent-file-opens-exact-worktree-diff-not-other-linked-checkout",
      "light",
    );
    await control("fixture-agent-control", "out-of-scope");
    await until(
      () => evaluate(`!document.querySelector(${JSON.stringify(summary)})`),
      "scope removed by actual poll",
    );
    await clean();
    evidence(
      "GE-AG-002",
      "same-repo-distinct-checkout-duplicate-sessions-conflicting-actor-resync",
      "light",
    );

    await until(
      () =>
        evaluate(
          'document.documentElement.dataset.fixtureNativeListener==="ready"',
        ),
      "actual native listener",
    );
    const wave = (payload) => control("fixture-tray-edit-wave", payload);
    const first = {
      path,
      project: "Fixture shared project",
      worktree: "nav",
      wave: 100,
    };
    await wave(first);
    await wave(first);
    await wave({
      ...first,
      path: "/synthetic/orbit-ui/.worktrees/search",
      worktree: "search",
    });
    await wave({ ...first, path: "https://invalid.example" });
    await until(
      () =>
        evaluate(
          'document.querySelector("[data-activity-unread]")?.textContent==="2"',
        ),
      "two exact-worktree notifications",
    );
    await click(locate("[data-global-activity]"), "Activity bell");
    await until(
      () =>
        evaluate(
          'document.querySelector(".ge-global-activity-popover")?.innerText.includes("Agent editing worktree")',
        ),
      "actual notification rows",
    );
    const notifications = () =>
      evaluate(
        'document.querySelector(".ge-global-activity-popover")?.innerText',
      );
    const noticeText = await notifications();
    assert.equal(noticeText.match(/Agent editing worktree/g)?.length, 2);
    assert.match(noticeText, /Fixture shared project · nav/);
    assert.match(noticeText, /Fixture shared project · search/);
    await wave({ ...first, wave: 101 });
    await until(
      async () =>
        (await notifications())?.match(/Agent editing worktree/g)?.length === 3,
      "new edit wave distinct from duplicate",
    );
    await clean();
    evidence(
      "GE-AG-005",
      "tray-native-edit-wave-dedupes-exact-checkout-in-app",
      "light",
    );
    // Actual Settings user entry; only the native hook/file boundary is inert.
    const settingsUrl = (unsupported = false) =>
      fixture +
      "?surface=settings&page=settings&panel=general&layout=vertical&dark=" +
      (unsupported ? "1&unsupported-claude=1" : "0");
    const openSettings = async (unsupported = false) => {
      const url = settingsUrl(unsupported);
      await send("Page.navigate", { url });
      await until(
        () =>
          evaluate(
            `location.href===${JSON.stringify(url)} && !!document.querySelector('[data-rail-item="agent-integrations"]')`,
          ),
        "actual Settings rail",
        30000,
      );
      await click(
        locate('[data-rail-item="agent-integrations"]'),
        "open Agent integrations",
      );
      await hasText("Local agents");
      await hasText("Codex");
      await hasText("Claude Code");
    };
    const providerRow = (label) =>
      `[...document.querySelectorAll("p")].find(p=>p.innerText.trim()===${JSON.stringify(label)})?.parentElement?.parentElement`;
    const providerText = (label) =>
      evaluate(`(${providerRow(label)})?.innerText`);
    const providerButton = (label) =>
      `(${providerRow(label)})?.querySelector("button")`;
    const providerClick = (label) =>
      click(providerButton(label), label + " configure");
    const dialogButton = (label) => textButton('[role="dialog"] button', label);
    const dialogText = (label) =>
      until(
        () =>
          evaluate(
            `!!document.querySelector('[role="dialog"]')?.innerText.includes(${JSON.stringify(label)})`,
          ),
        label,
      );
    const dialogGone = () =>
      until(
        () => evaluate('!document.querySelector("[role=dialog]")'),
        "hook confirmation closed",
      );
    const configs = () => trace("agent_progress_configure");
    const actualConfig = async () =>
      (await configs()).map((x) => [
        x.provider,
        x.action,
        x.configRoot ?? null,
      ]);
    await openSettings();
    await until(
      async () =>
        /Not connected/.test(await providerText("Codex")) &&
        /Not connected/.test(await providerText("Claude Code")),
      "both agents discovered but not connected",
    );
    await click(locate("#agent-codex-home"), "Custom Codex Home");
    await send("Input.insertText", { text: "/fixture/custom-codex" });
    await providerClick("Codex");
    await dialogText("Install local hooks");
    await dialogText("/fixture/custom-codex/hooks.json");
    await dialogText("PreToolUse: ^apply_patch$|^Bash$");
    assert.deepEqual(await actualConfig(), [
      ["codex", "preview", "/fixture/custom-codex"],
    ]);
    await click(dialogButton("Cancel"), "cancel Codex preview");
    await dialogGone();
    assert.match(await providerText("Codex"), /Not connected/);
    assert.deepEqual(await actualConfig(), [
      ["codex", "preview", "/fixture/custom-codex"],
    ]);
    await providerClick("Codex");
    await dialogText("Install local hooks");
    await click(dialogButton("Install hooks"), "explicit Codex hook install");
    await dialogGone();
    await until(
      async () =>
        /Installed · waiting for an event/.test(await providerText("Codex")),
      "installed no event",
    );
    assert.doesNotMatch(await providerText("Codex"), /Last event/);
    await hasText("Review and trust the hook in Codex Settings");
    await control("fixture-agent-settings-control", "codex-event");
    await until(
      async () => /Last event/.test(await providerText("Codex")),
      "actual polling shows recorded event",
    );
    await providerClick("Claude Code");
    await dialogText("Install local hooks");
    await dialogText("/fixture/claude/settings.json");
    await dialogText("PostToolUseFailure: ^(Edit|Write|Bash)$");
    await click(
      dialogButton("Install hooks"),
      "explicit Claude hook install failure",
    );
    await dialogText("Synthetic Claude hook configuration unavailable");
    assert.match(await providerText("Claude Code"), /Not connected/);
    await control("fixture-agent-settings-control", "claude-ok");
    await click(
      dialogButton("Install hooks"),
      "retry same Claude confirmation",
    );
    await dialogGone();
    await until(
      async () =>
        /Installed · waiting for an event/.test(
          await providerText("Claude Code"),
        ),
      "Claude installed not fabricated event",
    );
    assert.doesNotMatch(await providerText("Claude Code"), /Last event/);
    await providerClick("Codex");
    await dialogText("Remove local hooks");
    await dialogText("/fixture/custom-codex/hooks.json");
    await click(dialogButton("Cancel"), "cancel Codex removal");
    await dialogGone();
    assert.match(await providerText("Codex"), /Last event/);
    await providerClick("Codex");
    await dialogText("Remove local hooks");
    await click(dialogButton("Remove hooks"), "explicit Codex removal");
    await dialogGone();
    await until(
      async () => /Not connected/.test(await providerText("Codex")),
      "Codex removed",
    );
    await providerClick("Claude Code");
    await dialogText("Remove local hooks");
    await click(dialogButton("Remove hooks"), "explicit Claude removal");
    await dialogGone();
    await until(
      async () => /Not connected/.test(await providerText("Claude Code")),
      "Claude removed",
    );
    assert.deepEqual(await actualConfig(), [
      ["codex", "preview", "/fixture/custom-codex"],
      ["codex", "preview", "/fixture/custom-codex"],
      ["codex", "install", "/fixture/custom-codex"],
      ["claude", "preview", null],
      ["claude", "install", null],
      ["claude", "install", null],
      ["codex", "preview", "/fixture/custom-codex"],
      ["codex", "preview", "/fixture/custom-codex"],
      ["codex", "remove", "/fixture/custom-codex"],
      ["claude", "preview", null],
      ["claude", "remove", null],
    ]);
    await clean();
    evidence(
      "GE-AG-001",
      "actual-agent-integrations-codex-claude-preview-cancel-install-failure-retry-poll-remove",
      "light",
    );

    // Manual scope changes, auto opt-in and restoration of exact manual scopes.
    const track = (label) => locate(`button[aria-label="${label}"]`);
    const setScope = (label) => click(track(label), label);
    const present = (label) => evaluate(`!!(${track(label)})`);
    const auto = locate(
      '[role="switch"][aria-describedby="agent-auto-track-hint"]',
    );
    const autoChecked = () =>
      evaluate(`(${auto})?.getAttribute("aria-checked")`);
    assert.equal(await autoChecked(), "false");
    assert.equal(await present("Stop tracking: orbit-ui"), true);
    await setScope("Track repository: api-gateway");
    await until(
      () => present("Stop tracking: api-gateway"),
      "exact manual repo tracked",
    );
    await click(auto, "automatic scope on");
    await until(
      async () =>
        (await autoChecked()) === "true" &&
        !(await present("Stop tracking: orbit-ui")) &&
        !(await present("Stop tracking: api-gateway")),
      "auto mode hides manual controls",
    );
    await click(auto, "automatic scope off");
    await until(
      async () =>
        (await autoChecked()) === "false" &&
        (await present("Stop tracking: orbit-ui")) &&
        (await present("Stop tracking: api-gateway")),
      "manual scope restored",
    );
    await setScope("Stop tracking: api-gateway");
    await until(
      () => present("Track repository: api-gateway"),
      "exact scope removed",
    );
    assert.deepEqual(
      (await trace("agent_progress_set_scope")).map((x) => [
        x.repoPath,
        x.enabled,
      ]),
      [
        ["/Projects/api-gateway", true],
        ["/Projects/api-gateway", false],
      ],
    );
    assert.deepEqual(
      (await trace("agent_progress_set_auto_tracking")).map((x) => x.enabled),
      [true, false],
    );
    const snapshots = await trace("agent_progress_settings");
    assert.deepEqual(snapshots.at(-1).scopeRoots, ["/Projects/orbit-ui"]);
    await clean();
    evidence(
      "GE-AG-001",
      "actual-agent-integrations-manual-scope-auto-opt-in-restores-exact-selected-repositories",
      "light",
    );

    await openSettings(true);
    await until(
      async () =>
        /Automatic setup for this agent is not available/.test(
          await providerText("Claude Code"),
        ),
      "unsupported platform explicitly displayed",
    );
    assert.equal(
      await evaluate(`(${providerButton("Claude Code")})?.disabled`),
      true,
    );
    assert.equal(
      await evaluate(`(${providerButton("Codex")})?.disabled`),
      false,
    );
    assert.deepEqual(await actualConfig(), []);
    await clean();
    evidence(
      "GE-AG-001",
      "actual-agent-integrations-unsupported-hook-capability-explicit-no-configure",
      "dark",
    );
    console.log("Agent activity renderer journey passed");
  } catch (e) {
    console.error(JSON.stringify(await state(), null, 2));
    if (process.env.GE_AGENT_ACTIVITY_FAILURE_SCREENSHOT) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        process.env.GE_AGENT_ACTIVITY_FAILURE_SCREENSHOT,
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
