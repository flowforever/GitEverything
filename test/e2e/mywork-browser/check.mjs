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

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-mywork-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_MYWORK_FIXTURE_DIST;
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
  if (process.env.GE_MYWORK_REUSE === "1") {
    assert.ok(savedDist, "GE_MYWORK_REUSE needs GE_MYWORK_FIXTURE_DIST");
    await readFile(path.join(dist, "test/e2e/mywork-browser/fixture.html"));
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/e2e/mywork-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/e2e/mywork-browser/fixture.html`;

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
  const option = (label) =>
    `[...document.querySelectorAll('[role="option"]')].find(x=>x.getClientRects().length && x.innerText.trim()===${JSON.stringify(label)})`;
  async function state() {
    return evaluate(`(() => ({
      calls: JSON.parse(document.documentElement?.dataset.fixtureCalls ?? "[]"),
      violation: document.documentElement?.dataset.fixtureViolation,
      gate: document.documentElement?.dataset.fixtureGate,
      text: document.body?.innerText ?? "",
      rows: [...document.querySelectorAll("[data-my-work-url]")].map(x=>x.dataset.myWorkUrl),
      groups: [...document.querySelectorAll('button[aria-expanded]')].map(x=>x.getAttribute('aria-label')).filter(x=>x?.includes("team/")),
      controls:[...document.querySelectorAll("button")].map(x=>({text:x.innerText,label:x.getAttribute("aria-label"),visible:!!x.getClientRects().length})),
    }))()`);
  }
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
  async function select(expression, value) {
    await click(expression, value);
    await key("Home");
    if (value === "github") await key("ArrowDown");
    if (value === "gitlab") {
      await key("ArrowDown");
      await key("ArrowDown");
    }
    await key("Enter");
    await until(
      () => evaluate(`${expression}.value === ${JSON.stringify(value)}`),
      "provider " + value,
    );
  }
  async function input(value) {
    await click(sq('[aria-label="Filter your work"]'), "work filter");
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      modifiers: 2,
      commands: ["selectAll"],
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "a",
      code: "KeyA",
      modifiers: 2,
    });
    await until(
      () =>
        evaluate(
          `(() => {const el=document.querySelector('[aria-label="Filter your work"]'); return el.selectionStart===0 && el.selectionEnd===el.value.length})()`,
        ),
      "actual filter select all",
    );
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Backspace",
      code: "Backspace",
      windowsVirtualKeyCode: 8,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Backspace",
      code: "Backspace",
      windowsVirtualKeyCode: 8,
    });
    if (value) await send("Input.insertText", { text: value });
    await until(
      () =>
        evaluate(
          `document.querySelector('[aria-label="Filter your work"]').value===${JSON.stringify(value)}`,
        ),
      "filter input",
    );
  }
  async function scrollTo(edge) {
    // Drive the real virtualized scroll container using native wheel events.
    const p = await until(
      () =>
        evaluate(`(() => {
      const el=document.querySelector('[role="listbox"][aria-label="Your work"]')?.parentElement?.parentElement;
      if(!el || el.clientHeight===0)return null;
      const r=el.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};
    })()`),
      "work scroller",
    );
    // Virtual row estimates can change after jumping to the end when
    // measured heights arrive. Nothing is selected programmatically; keep
    // using real wheel input until the target footer/header is mounted.
    await until(
      async () => {
        await send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          ...p,
          deltaX: 0,
          deltaY: edge === "bottom" ? 50000 : -50000,
        });
        await delay(300);
        return evaluate(`(() => {
        const el=document.querySelector('[role="listbox"][aria-label="Your work"]')?.parentElement?.parentElement;
        const target=${edge === "bottom" ? `document.querySelector('button[aria-label="Load more · team/project"]')` : `[...document.querySelectorAll('button[aria-expanded]')].find(x=>x.getAttribute('aria-label')?.startsWith('team/project on github.com'))`};
        if(!el || !target)return false;
        const r=target.getBoundingClientRect(),p=el.getBoundingClientRect();
        return r.bottom>p.top && r.top<p.bottom;
      })()`);
      },
      "scrolled " + edge,
      12000,
    );
    await delay(350);
  }
  const row = (url) => sq(`[data-my-work-url="${url}"]`);
  const gh = "https://github.com/team/project/pull/";
  const gl = "https://git.example.invalid/team/project/-/merge_requests/";
  const sh = "https://git.shadow.invalid/team/project/-/merge_requests/";
  const more = sq('button[aria-label="Load more · team/project"]');
  const retry = sq('button[aria-label="Retry · team/project"]');
  const pages = (s) =>
    s.calls
      .filter((x) => x.command === "work_repo_page")
      .map((x) => x.args.request);
  const group = (host, n) =>
    sq(`button[aria-label="team/project on ${host}, ${n} items"]`);
  const waitRow = (url) => until(() => evaluate(`!!${row(url)}`), "row " + url);
  const waitMissing = (url) =>
    until(() => evaluate(`!${row(url)}`), "absent row " + url);
  const waitGroup = (host, n) =>
    until(() => evaluate(`!!${group(host, n)}`), "group " + host + ":" + n);
  const waitButton = (expr, name) =>
    until(() => evaluate(`!!${expr} && !${expr}.disabled`), name);
  async function navigate(variant) {
    await send("Page.navigate", { url: fixture + "?variant=" + variant });
    await until(
      () =>
        evaluate(
          "location.search===" +
            JSON.stringify("?variant=" + variant) +
            " && !!document.querySelector('[aria-label=\"Work provider\"]')",
        ),
      "fresh " + variant,
    );
    for (const url of [gh + 1, gl + 1, sh + 1]) await waitRow(url);
  }
  try {
    for (const variant of ["light", "dark"]) {
      await navigate(variant);
      // Same repo path and IID remain independently keyed by provider and host.
      const ids = await evaluate(
        `[${row(gh + 1)}.id,${row(gl + 1)}.id,${row(sh + 1)}.id]`,
      );
      assert.equal(new Set(ids).size, 3);
      await click(group("git.example.invalid", 1), "collapse primary GL");
      await waitMissing(gl + 1);
      await waitRow(sh + 1);
      await waitRow(gh + 1);
      await click(group("git.example.invalid", 1), "expand primary GL");
      await waitRow(gl + 1);
      await select(sq('select[aria-label="Work provider"]'), "github");
      await waitMissing(gl + 1);
      await waitMissing(sh + 1);
      await waitRow(gh + 1);
      await select(sq('select[aria-label="Work provider"]'), "all");
      await waitRow(gl + 1);
      await waitRow(sh + 1);
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-001",
        "actual-provider-host-iid-independence-and-group-collapse",
        variant,
      );
      // Real category navigation: GitHub is currently supported for My only;
      // GitLab's Team, Mentioned and Todos remain scoped to their connected hosts.
      const queueTab = (label) =>
        `[...document.querySelectorAll('[role="tab"]')].find(x=>x.getClientRects().length && x.innerText.trim().startsWith(${JSON.stringify(label)}))`;
      const waitQueue = (label, count) =>
        until(
          () =>
            evaluate(
              `(() => {const el=${queueTab(label)};return el?.getAttribute("aria-selected")==="true" && el.innerText.trim().endsWith(${JSON.stringify(String(count))})})()`,
            ),
          "selected queue count " + label + " " + count,
        );
      await waitQueue("My Merge Requests", "4+");
      await until(
        () =>
          evaluate(
            `!!${row(gl + 1)}.querySelector('[title="Pipeline: Failed"]') && !!${row(sh + 1)}.querySelector('[title="Pipeline: Not available"]') && !${row(gh + 1)}.querySelector('[title^="Pipeline:"]') && ${row(gl + 1)}.innerText.includes("Reviewed by me") && !${row(sh + 1)}.innerText.includes("Reviewed by me")`,
          ),
        "exact-host failed, reviewed and unknown metadata with no false GitHub pipeline",
      );
      assert.ok(
        await evaluate(
          `${row(gh + 1)}.textContent.includes("github.com") && ${row(gl + 1)}.textContent.includes("git.example.invalid") && ${row(sh + 1)}.textContent.includes("git.shadow.invalid")`,
        ),
      );
      await click(queueTab("Team Merge Requests"), "team queue");
      await waitRow(gl + 1);
      await waitRow(sh + 1);
      await waitMissing(gh + 1);
      await waitQueue("Team Merge Requests", 2);
      assert.equal(
        await evaluate(`!!${sq('select[aria-label="Work provider"]')}`),
        false,
      );
      assert.ok(
        (await state()).calls.some(
          (c) =>
            c.command === "gitlab_work_items" &&
            c.args.section === "team" &&
            c.args.labels.includes("fixture-team"),
        ),
      );
      await click(queueTab("Mentioned Me"), "mentioned queue");
      await waitRow(gl + 901);
      await waitRow(sh + 901);
      await waitMissing(gl + 1);
      await waitQueue("Mentioned Me", 2);
      await click(queueTab("Todos"), "todos queue");
      await until(
        () =>
          evaluate(
            'document.querySelectorAll("[role=listitem]").length===2 && document.body.innerText.includes("Review git.example.invalid") && document.body.innerText.includes("Review git.shadow.invalid")',
          ),
        "two distinct host todos",
      );
      await waitQueue("Todos", 2);
      const todoCalls = () =>
        state().then((s) =>
          s.calls.filter((c) => c.command === "gitlab_work_todo_done"),
        );
      assert.deepEqual(await todoCalls(), []);
      await click(
        sq('[aria-label="Mark complete: Review git.example.invalid"]'),
        "complete exact host todo",
      );
      await until(
        () =>
          evaluate(
            '!document.body.innerText.includes("Review git.example.invalid") && document.body.innerText.includes("Review git.shadow.invalid")',
          ),
        "only exact host todo removed",
      );
      await waitQueue("Todos", 1);
      assert.deepEqual(
        (await todoCalls()).map((c) => c.args),
        [{ host: "git.example.invalid", id: "9007199254740993" }],
      );
      await click(queueTab("My Merge Requests"), "return to unified mine");
      await waitRow(gh + 1);
      await waitRow(gl + 1);
      await waitRow(sh + 1);
      await waitQueue("My Merge Requests", "4+");
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-001",
        "actual-team-mentioned-todo-host-scopes-counts-exact-completion",
        variant,
      );
      await select(sq('select[aria-label="Work provider"]'), "github");
      await click(
        sq('button[aria-label="Work results status"]'),
        "partial status",
      );
      await until(
        () =>
          evaluate(
            'document.body.innerText.includes("Results may be incomplete. Filtering only searches loaded items.")',
          ),
        "explicit partial warning",
      );
      await key("Escape");
      await waitButton(more, "initial Load more");
      await click(more, "Load more first action");
      await waitGroup("github.com", 201);
      let calls = pages(await state());
      assert.equal(calls.length, 2);
      assert.deepEqual(
        calls.map((p) => [p.cursor, p.limit, p.knownUrls.length]),
        [
          [null, 200, 1],
          ["page-b", 100, 101],
        ],
      );
      for (const p of calls)
        assert.deepEqual(
          [p.provider, p.host, p.repoFullName, p.login, p.section, p.status],
          ["github", "github.com", "team/project", "gh-viewer", "mine", "open"],
        );
      assert.ok(
        !calls[1].knownUrls.some(
          (u) =>
            u.includes("git.example.invalid") || u.includes("/team/other/"),
        ),
      );
      await scrollTo("bottom");
      await waitButton(more, "second action");
      await click(more, "Load more transient failure");
      await waitButton(retry, "retry same cursor");
      calls = pages(await state());
      assert.deepEqual(
        [calls[2].cursor, calls[2].limit, calls[2].knownUrls.length],
        ["page-c", 200, 201],
      );
      await click(retry, "Retry exact page");
      await until(() => evaluate(`!${more} && !${retry}`), "terminal page");
      await scrollTo("top");
      await waitGroup("github.com", 261);
      calls = pages(await state());
      assert.equal(calls.length, 4);
      assert.deepEqual(calls[3], calls[2]);
      assert.equal(new Set(calls[3].knownUrls).size, 201);
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-002",
        "actual-200-unique-pagination-retry-provider-isolated-cursor",
        variant,
      );
      // Filtering is a new generation, not reuse of stale continuation rows.
      await select(sq('select[aria-label="Work provider"]'), "all");
      await waitRow(gl + 1);
      await waitRow(sh + 1);
      await click(sq('[aria-label="Filter by author"]'), "author facet");
      await click(option("@bob"), "author bob");
      await waitRow(gl + 1);
      await waitRow(sh + 1);
      await waitMissing(gh + 1);
      await click(sq('[aria-label="Filter by label"]'), "label facet");
      await click(option("feature"), "label feature");
      await waitRow(sh + 1);
      await waitMissing(gl + 1);
      await input("Shadow");
      await waitRow(sh + 1);
      assert.deepEqual((await state()).rows, [sh + 1]);
      await input("absent token");
      await waitMissing(sh + 1);
      assert.equal((await state()).rows.length, 0);
      await input("");
      await waitRow(sh + 1);
      await click(sq('[aria-label="Filter by label"]'), "clear label");
      await click(option("All labels"), "All labels");
      await click(sq('[aria-label="Filter by author"]'), "clear author");
      await click(option("All authors"), "All authors");
      await waitRow(gh + 1);
      await waitRow(gl + 1);
      evidence(
        "GE-MY-003",
        "actual-author-label-title-filter-intersection-and-clear",
        variant,
      );
      // Wait for exact deferred transport, switch actual status, then allow
      // old response. Returning to Open cannot resurrect an abandoned page.
      await select(sq('select[aria-label="Work provider"]'), "github");
      await evaluate('window.dispatchEvent(new Event("fixture-hold-page"))');
      await click(more, "held page");
      await until(
        async () => (await state()).gate === "late-page",
        "held native page",
      );
      await click(button("Merged"), "Merged");
      await waitRow(gh + 501);
      await evaluate(
        'window.dispatchEvent(new Event("fixture-release-late-page"))',
      );
      await until(
        async () => (await state()).gate === "",
        "released old scope",
      );
      await delay(350);
      await waitMissing(gh + 999);
      await waitMissing(gh + 1);
      await click(button("Closed"), "Closed");
      await waitRow(gh + 601);
      await waitMissing(gh + 501);
      await click(button("Settings"), "leave Closed status selected");
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-work-tab="settings"][aria-selected="true"]') && !document.querySelector('[aria-label="Filter your work"]')?.getClientRects().length`,
          ),
        "settings while Closed status retained",
      );
      await click(sq('[data-work-tab="home"]'), "return to Closed status");
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-work-tab="home"][aria-selected="true"]') && document.querySelector('[aria-label="Filter your work"]')?.getClientRects().length`,
          ),
        "visible MyWork after Closed retention",
      );
      assert.equal(
        await evaluate(`(${button("Closed")})?.getAttribute("aria-pressed")`),
        "true",
      );
      assert.equal(
        await evaluate(
          `document.querySelector('select[aria-label="Work provider"]')?.value`,
        ),
        "github",
      );
      await waitRow(gh + 601);
      await waitMissing(gh + 501);
      await click(button("Open"), "Open");
      await waitRow(gh + 1);
      await waitMissing(gh + 999);
      assert.ok(
        (await state()).calls.some(
          (x) =>
            x.command === "github_work_items" && x.args.status === "merged",
        ),
      );
      assert.ok(
        (await state()).calls.some(
          (x) =>
            x.command === "github_work_items" && x.args.status === "closed",
        ),
      );
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-002",
        "actual-late-page-discarded-on-status-change-and-return",
        variant,
      );
      // The application setting, not fixture query manipulation, opts GitHub
      // completely out of the queue. A real save is required before reload.
      await click(button("Settings"), "open actual Settings");
      const toggle = `(() => {const label=[...document.querySelectorAll("label")].find(x=>x.innerText.trim()==="Include GitHub pull requests in My Works");return label?.parentElement?.parentElement?.querySelector('[data-slot="switch"]')})()`;
      await until(
        () => evaluate(`!!(${toggle})`),
        "actual Include GitHub toggle",
      );
      assert.equal(
        await evaluate(`(${toggle}).getAttribute("aria-checked")`),
        "true",
      );
      await click(toggle, "disable GitHub in Settings");
      await click(button("Save changes"), "save settings");
      await until(
        () =>
          evaluate(
            `JSON.parse(sessionStorage.getItem("mywork-fixture-settings-"+${JSON.stringify(variant)})??"{}").myWorkIncludeGitHub===false`,
          ),
        "persisted opt-out",
      );
      await click(sq('[data-work-tab="home"]'), "return to My works");
      await waitRow(gl + 1);
      await waitRow(sh + 1);
      await waitMissing(gh + 1);
      assert.equal(
        await evaluate(`!!${sq('select[aria-label="Work provider"]')}`),
        false,
      );
      const c0 = (await state()).calls.filter((c) =>
        c.command.startsWith("github_work_"),
      ).length;
      await click(button("Merged"), "Merged opted out");
      await waitRow(gl + 502);
      assert.equal(
        (await state()).calls.filter((c) =>
          c.command.startsWith("github_work_"),
        ).length,
        c0,
      );
      const beforeReload = await evaluate("performance.timeOrigin");
      await send("Page.reload");
      await until(
        () => evaluate("performance.timeOrigin!==" + beforeReload),
        "actual reload",
      );
      await waitRow(gl + 1);
      await waitRow(sh + 1);
      await waitMissing(gh + 1);
      assert.equal(
        (await state()).calls.filter((c) =>
          c.command.startsWith("github_work_"),
        ).length,
        0,
      );
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-001",
        "actual-settings-opt-out-preserved-across-reload-no-github-requests",
        variant,
      );
      // Add a custom queue using the actual modal. Reject comma-separated
      // values, then normalize duplicate label lines via the real form.
      await click(button("Add filter"), "add custom queue");
      const dialog = sq('[data-slot="dialog-content"][data-open]');
      const nameField = `(${dialog})?.querySelector("input")`;
      const labelField = `(${dialog})?.querySelector("textarea")`;
      await click(nameField, "filter name");
      await send("Input.insertText", { text: "Synthetic triage" });
      await click(labelField, "filter labels");
      await send("Input.insertText", { text: "feature,fix" });
      await until(
        () => evaluate(`(${button("Save filter")})?.disabled===true`),
        "invalid labels refused",
      );
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: "a",
        code: "KeyA",
        windowsVirtualKeyCode: 65,
        modifiers: 2,
        commands: ["selectAll"],
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: "a",
        code: "KeyA",
        modifiers: 2,
      });
      await send("Input.insertText", { text: "feature\nfeature" });
      await click(button("Save filter"), "save valid custom queue");
      const savedFilter = await until(
        () =>
          evaluate(
            `JSON.parse(sessionStorage.getItem("mywork-fixture-settings-"+${JSON.stringify(variant)})??"{}").myWorkCustomFilters?.find(x=>x.name==="Synthetic triage")`,
          ),
        "persisted custom filter",
      );
      assert.match(savedFilter.id, /^custom:/);
      assert.deepEqual(savedFilter.labels, ["feature"]);
      const queue = `[...document.querySelectorAll('[role="tab"]')].find(x=>x.querySelector('span[title="Synthetic triage"]'))`;
      await waitRow(sh + 1);
      await waitMissing(gl + 1);
      await until(
        () => evaluate(`(${queue})?.getAttribute("aria-selected")==="true"`),
        "custom queue selected",
      );
      const scoped = (await state()).calls.filter(
        (c) => c.command === "gitlab_work_items" && c.args.section === "team",
      );
      assert.ok(
        scoped.some(
          (c) =>
            JSON.stringify(c.args.labels) === '["feature"]' &&
            c.args.status === "open",
        ),
      );
      // Retain the actual scoped saved queue and transient author/label/text
      // via production TabPanel while the genuine Settings tab is active.
      await click(sq('[aria-label="Filter by author"]'), "custom queue author");
      await click(option("@bob"), "custom queue bob");
      await click(sq('[aria-label="Filter by label"]'), "custom queue label");
      await click(option("feature"), "custom queue feature");
      await input("Shadow");
      await waitRow(sh + 1);
      assert.deepEqual((await state()).rows, [sh + 1]);
      await click(button("Settings"), "switch away from filtered queue");
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-work-tab="settings"][aria-selected="true"]') && !document.querySelector('[aria-label="Filter your work"]')?.getClientRects().length`,
          ),
        "Settings visible and retained MyWork hidden",
      );
      await click(
        sq('[data-work-tab="home"]'),
        "return to retained filtered queue",
      );
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-work-tab="home"][aria-selected="true"]') && document.querySelector('[aria-label="Filter your work"]')?.getClientRects().length`,
          ),
        "MyWork visible after return",
      );
      assert.equal(
        await evaluate(
          `document.querySelector('[aria-label="Filter your work"]').value`,
        ),
        "Shadow",
      );
      assert.ok(
        await evaluate(
          `document.querySelector('[aria-label="Filter by author"]')?.innerText.includes("bob")`,
        ),
      );
      assert.ok(
        await evaluate(
          `document.querySelector('[aria-label="Filter by label"]')?.innerText.includes("feature")`,
        ),
      );
      await until(
        () => evaluate(`(${queue})?.getAttribute("aria-selected")==="true"`),
        "same custom queue retained",
      );
      assert.deepEqual((await state()).rows, [sh + 1]);
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-003",
        "actual-saved-queue-transient-filters-retained-across-settings-tab",
        variant,
      );
      await input("");
      await click(sq('[aria-label="Filter by label"]'), "clear retained label");
      await click(option("All labels"), "clear retained label choice");
      await click(
        sq('[aria-label="Filter by author"]'),
        "clear retained author",
      );
      await click(option("All authors"), "clear retained author choice");
      const beforeCustomReload = await evaluate("performance.timeOrigin");
      await send("Page.reload");
      await until(
        () => evaluate("performance.timeOrigin!==" + beforeCustomReload),
        "reload saved filter",
      );
      await click(queue, "open persisted custom filter");
      await waitRow(sh + 1);
      await waitMissing(gl + 1);
      assert.equal(
        (await state()).calls.filter((c) =>
          c.command.startsWith("github_work_"),
        ).length,
        0,
      );
      await click(button("Edit filter"), "edit persisted custom filter");
      await click(button("Remove filter"), "remove synthetic custom filter");
      await until(
        () =>
          evaluate(
            `!JSON.parse(sessionStorage.getItem("mywork-fixture-settings-"+${JSON.stringify(variant)})??"{}").myWorkCustomFilters?.some(x=>x.name==="Synthetic triage")`,
          ),
        "custom filter removal persisted",
      );
      await until(() => evaluate(`!(${queue})`), "custom queue removed");
      assert.equal((await state()).violation, undefined);
      evidence(
        "GE-MY-003",
        "actual-saved-custom-label-queue-validation-dedup-and-reload",
        variant,
      );
    }

    // A separate cold-start fixture uses only one synthetic GitLab account.
    // Source control events change only its fake IPC state, not React/query state.
    const changeMrSource = (mode, hold = false) =>
      evaluate(
        `window.dispatchEvent(new CustomEvent("fixture-mr009-source",{detail:${JSON.stringify({ mode, hold })}}))`,
      );
    const refresh = sq('button[aria-label="Refresh"]');
    const emptyText = "No open items in this category.";
    const visibleText = (text) =>
      until(
        () =>
          evaluate(
            `document.body?.innerText.includes(${JSON.stringify(text)})`,
          ),
        "actual " + text,
      );
    const exactEmpty = async () => {
      await visibleText(emptyText);
      assert.deepEqual((await state()).rows, []);
    };
    for (const [code, message] of [
      ["401", "HTTP 401: Unauthorized"],
      ["403", "HTTP 403: Forbidden"],
      ["429", "HTTP 429: Too Many Requests"],
      ["503", "HTTP 503: Service Unavailable"],
    ]) {
      const query = "?variant=light&scenario=mr009&fault=" + code;
      await send("Page.navigate", { url: fixture + query });
      await until(
        () =>
          evaluate(
            `location.search===${JSON.stringify(query)} && document.body?.innerText.includes("Couldn't load your work")`,
          ),
        "cold provider failure " + code,
      );
      assert.equal((await state()).text.includes(emptyText), false);
      assert.deepEqual((await state()).rows, []);
      await click(button("Details"), "actual error details " + code);
      await until(
        () =>
          evaluate(
            `document.querySelector('[role="dialog"] pre')?.textContent.trim()===${JSON.stringify(message)}`,
          ),
        "exact raw provider error " + code,
      );
      await click(
        `[...document.querySelectorAll('[role="dialog"] button')].find(b=>b.innerText.trim()==="Close")`,
        "close error details",
      );
      await changeMrSource("empty");
      await click(button("Retry"), "actual retry " + code);
      await exactEmpty();
      assert.equal((await state()).violation, undefined);
    }
    await changeMrSource("partial");
    await click(refresh, "refresh into explicitly incomplete response");
    await visibleText("didn't return everything");
    assert.equal((await state()).text.includes(emptyText), false);
    await changeMrSource("empty");
    await click(refresh, "refresh into known complete response");
    await exactEmpty();
    evidence(
      "GE-MR-009",
      "actual-cold-http-errors-details-retry-and-incomplete-empty-distinction",
      "light",
    );

    await changeMrSource("first");
    await click(refresh, "refresh actual first account");
    await waitRow(gl + 17);
    assert.deepEqual((await state()).rows, [gl + 17]);
    await until(
      () =>
        evaluate(
          `!!${row(gl + 17)}.querySelector('[title="Pipeline: Not available"]')`,
        ),
      "unknown pipeline never success",
    );
    assert.equal((await state()).text.includes("Reviewed by me"), false);
    await changeMrSource("second", true);
    await click(refresh, "refresh actual account switch");
    await until(
      () =>
        evaluate(
          `document.documentElement.dataset.fixtureFailureAccount==="second-user" && document.documentElement.dataset.fixtureGate==="mr009-account"`,
        ),
      "second account received while new inbox held",
    );
    await waitMissing(gl + 17);
    assert.equal((await state()).text.includes(emptyText), false);
    assert.deepEqual((await state()).rows, []);
    await evaluate(
      'window.dispatchEvent(new Event("fixture-release-mr009-account"))',
    );
    await waitRow(gl + 18);
    assert.deepEqual((await state()).rows, [gl + 18]);
    assert.equal((await state()).text.includes("First account only"), false);
    await changeMrSource("logout");
    await click(refresh, "actual logout source refresh");
    await visibleText(
      "Connect GitLab or GitHub in Settings → Accounts to see your work.",
    );
    assert.deepEqual((await state()).rows, []);
    assert.equal((await state()).text.includes("Second account only"), false);
    const final = await state();
    assert.equal(final.violation, undefined);
    assert.equal(
      final.calls.some((c) =>
        /^(github_work_|gitlab_work_todo_done|forge_pr_(?:comment|approve|merge|close))/.test(
          c.command,
        ),
      ),
      false,
    );
    evidence(
      "GE-MR-009",
      "actual-active-account-switch-holds-new-result-and-logout-hides-old-rows",
      "light",
    );
    console.log("My Work actual renderer journeys passed");
  } catch (error) {
    const debug = await state();
    console.error(
      JSON.stringify(
        {
          ...debug,
          calls: debug.calls
            .map((c) => ({
              command: c.command,
              args:
                c.command === "work_repo_page"
                  ? {
                      request: {
                        ...c.args.request,
                        knownUrls: c.args.request.knownUrls.length,
                      },
                    }
                  : c.args,
            }))
            .slice(-24),
        },
        null,
        2,
      ).slice(0, 25000),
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
