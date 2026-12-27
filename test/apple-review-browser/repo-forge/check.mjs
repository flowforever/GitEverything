// Production RemotePrView retained MR revision E2E, using real Chromium input and
// a strict synthetic Forge/native storage boundary.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build, createServer as createViteServer } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-repo-forge-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_REPO_FORGE_FIXTURE_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
let server;
let vite;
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
  const dev = process.env.GE_REPO_FORGE_DEV === "1";
  if (dev) {
    vite = await createViteServer({
      server: { host: "127.0.0.1", port: 0, strictPort: true },
      optimizeDeps: { noDiscovery: true },
      cacheDir: path.join(scratch, "vite-cache"),
    });
    await vite.listen();
    server = vite.httpServer;
  } else {
    if (process.env.GE_REPO_FORGE_REUSE === "1") {
      assert.ok(
        savedDist,
        "GE_REPO_FORGE_REUSE needs GE_REPO_FORGE_FIXTURE_DIST",
      );
      await readFile(
        path.join(dist, "test/apple-review-browser/repo-forge/fixture.html"),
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
              "test/apple-review-browser/repo-forge/fixture.html",
            ),
          },
        },
      });
      if (savedDist) console.log(`Saved Repo Forge fixture build: ${dist}`);
    }

    server = createServer(async (req, res) => {
      try {
        const requested = new URL(req.url, "http://127.0.0.1").pathname;
        const file = path.resolve(dist, "." + decodeURIComponent(requested));
        if (!file.startsWith(dist + path.sep)) throw new Error("outside build");
        const bytes = await readFile(file);
        res.writeHead(200, {
          "content-type":
            mime[path.extname(file)] ?? "application/octet-stream",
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
  }
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/repo-forge/fixture.html`;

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
      }, 30000);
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

  await send("Page.enable");
  await send("Runtime.enable");
  const button = (label) =>
    `[...document.querySelectorAll("button")].find(b => (b.getAttribute("aria-label")===${JSON.stringify(label)} || b.textContent.trim()===${JSON.stringify(label)}) && b.getBoundingClientRect().width && !b.disabled)`;
  async function hitElement(expression, description = expression) {
    return await until(
      () =>
        evaluate(
          `(() => { const e=${expression}; if(!e) return null; const r=e.getBoundingClientRect(); const x=r.x+r.width/2,y=r.y+r.height/2; return r.width && r.height && e.contains(document.elementFromPoint(x,y)) ? {x,y} : null })()`,
        ),
      description,
    );
  }
  async function mouse(point, modifiers = 0, right = false) {
    const button = right ? "right" : "left";
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...point,
      modifiers,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...point,
      modifiers,
      button,
      clickCount: 1,
      buttons: right ? 2 : 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...point,
      modifiers,
      button,
      clickCount: 1,
    });
  }
  const clickButton = async (label) =>
    mouse(await hitElement(button(label), label));
  const getTrace = () =>
    evaluate('JSON.parse(document.documentElement.dataset.fixtureCalls??"[]")');
  const key = async (type, key, code, windowsVirtualKeyCode, modifiers = 0) =>
    send("Input.dispatchKeyEvent", {
      type,
      key,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
  const section = async (name) =>
    mouse(
      await hitElement(
        `document.querySelector('[data-review-section="${name}"]')`,
        "review section " + name,
      ),
    );
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: fixture });
  const readTrace = () =>
    evaluate('JSON.parse(document.documentElement.dataset.fixtureCalls??"[]")');
  const writes = async () =>
    (await readTrace()).filter((r) => r.command === "forge_issue_create");
  const noRejected = async () =>
    assert.deepEqual(
      await evaluate(
        'JSON.parse(document.documentElement.dataset.fixtureRejected??"[]")',
      ),
      [],
    );
  const visibleRow = (n) =>
    `document.querySelector('[data-row="remote:${n}"]')`;
  const rowReady = async (n, title) =>
    until(
      () =>
        evaluate(
          `(${visibleRow(n)})?.innerText.includes(${JSON.stringify(title)})`,
        ),
      "row " + n + " " + title,
      60000,
    );
  const buttonLabel = (label) =>
    `[...document.querySelectorAll('button')].find(b=>(b.getAttribute("aria-label")===${JSON.stringify(label)}||b.textContent.trim()===${JSON.stringify(label)}||(${JSON.stringify(label)}==="Load 100 more"&&b.querySelector("span.font-medium")?.textContent.trim()==="Load 100 more")) &&b.getBoundingClientRect().width&&!b.disabled)`;
  const click = async (label) =>
    mouse(await hitElement(buttonLabel(label), label));
  const scroll = async (expr) => {
    // CDP scrolls the actual DOM element into view; input still hit-tests and clicks it.
    await send("DOM.enable");
    const objectId = await until(
      async () => {
        const { result } = await send("Runtime.evaluate", { expression: expr });
        return result.objectId;
      },
      "scroll target found",
      30000,
    );
    await send("DOM.scrollIntoViewIfNeeded", { objectId });
  };
  const clickRow = async (n) => {
    await scroll(visibleRow(n));
    await mouse(await hitElement(visibleRow(n), "row " + n));
  };
  const waitList = async (command, state, limit) =>
    until(
      async () =>
        (await readTrace()).some(
          (r) =>
            r.command === command &&
            r.args.state === state &&
            r.args.limit === limit &&
            r.args.lens === "origin",
        ),
      command + " " + state + " " + limit,
    );
  const field = 'input[placeholder="Search by title, #, author, or label"]';
  const filter = async (text) => {
    await mouse(
      await hitElement(
        `[...document.querySelectorAll('${field}')].find(e=>e.getBoundingClientRect().width)`,
        "list search",
      ),
    );
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      modifiers: 2,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      modifiers: 2,
    });
    await send("Input.insertText", { text });
  };
  await rowReady(200, "Open merge request 200");
  await waitList("forge_pr_list_page", "open", 100);
  assert.equal(await evaluate(`!!(${visibleRow(300)})`), false);
  await click("Merged");
  await rowReady(901, "Merged sentinel");
  await waitList("forge_pr_list_page", "merged", 100);
  assert.equal(await evaluate(`!!(${visibleRow(200)})`), false);
  await click("Closed");
  await rowReady(902, "Closed sentinel");
  await waitList("forge_pr_list_page", "unmerged", 100);
  await click("Open");
  await rowReady(200, "Open merge request 200");
  await scroll(buttonLabel("Load 100 more"));
  await click("Load 100 more");
  await rowReady(300, "Unique late-page merge request");
  await waitList("forge_pr_list_page", "open", 200);
  await filter("Unique late-page merge request");
  await rowReady(300, "Unique late-page merge request");
  await until(
    () => evaluate(`!(${visibleRow(200)})`),
    "filtered excludes unrelated MR",
  );
  await clickRow(300);
  await until(
    () =>
      evaluate(
        'document.querySelector("#work-mr-panel")?.innerText.includes("Immutable synthetic details for !300")',
      ),
    "actual MR document details",
  );
  assert.ok(
    (await readTrace()).some(
      (r) =>
        r.command === "forge_pr_view" &&
        r.args.number === 300 &&
        r.args.lens === "origin",
    ),
  );
  await noRejected();
  assert.equal((await writes()).length, 0);
  evidence(
    "GE-MR-010",
    "repo-mr-state-tabs-pagination-filter-and-open-exact-late-page-document",
    "light",
  );
  // Return via real repository tab, then open Issues from its pinned toolbar.
  const repoTab = `[...document.querySelectorAll('[role="tab"]')].find(t=>t.innerText.includes("orbit-ui")&&!t.closest("#work-mr-panel"))`;
  const repoMrId = JSON.stringify(["git.example.test", "team/orbit-ui", 300]);
  const exactRepoMrTab = () =>
    evaluate(
      `({tabs:[...document.querySelectorAll('[data-work-document][data-document-kind="mr"]')].map(e=>e.getAttribute("data-work-document")),active:document.querySelector('[data-work-tab][aria-selected="true"]')?.getAttribute("data-work-tab")})`,
    );
  const assertExactRepoMr = async () => {
    await until(async () => {
      const s = await exactRepoMrTab();
      return (
        s.active === repoMrId && s.tabs.length === 1 && s.tabs[0] === repoMrId
      );
    }, "exact host, full repository and iid as one active MR Tab");
    assert.ok(
      (await readTrace()).some(
        (r) =>
          r.command === "forge_pr_view" &&
          r.args.repoPath === "/synthetic/orbit-ui/.worktrees/nav" &&
          r.args.number === 300 &&
          r.args.lens === "origin",
      ),
      "exact original checkout and iid",
    );
    await noRejected();
    assert.equal((await writes()).length, 0);
  };
  await assertExactRepoMr();
  await mouse(await hitElement(repoTab, "repository tab"));
  await rowReady(300, "Unique late-page merge request");
  await clickRow(300);
  await assertExactRepoMr();
  evidence(
    "GE-MR-001",
    "actual-repo-mr-list-late-page-exact-host-repo-iid-checkout-and-tab-dedup",
    "light",
  );
  await mouse(await hitElement(repoTab, "repository tab"));
  await mouse(
    await hitElement(
      `[...document.querySelectorAll('[role="tab"],button')].find(b=>b.textContent.trim()==="Issues"&&b.getBoundingClientRect().width)`,
      "Issues repo tab",
    ),
  );
  await rowReady(500, "Open issue 500");
  await waitList("forge_issue_list", "open", 100);
  await click("Closed");
  await rowReady(999, "Closed issue sentinel");
  await waitList("forge_issue_list", "closed", 100);
  await click("Open");
  await rowReady(500, "Open issue 500");
  await scroll(buttonLabel("Load 100 more"));
  await click("Load 100 more");
  await rowReady(600, "Unique late-page issue");
  await waitList("forge_issue_list", "open", 200);
  await filter("Unique late-page issue");
  await until(
    () => evaluate(`!(${visibleRow(500)})`),
    "filtered excludes unrelated issue",
  );
  await clickRow(600);
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("Immutable synthetic details for #600")',
      ),
    "actual exact Issue detail",
  );
  assert.ok(
    (await readTrace()).some(
      (r) =>
        r.command === "forge_issue_view" &&
        r.args.number === 600 &&
        r.args.lens === "origin",
    ),
  );
  await noRejected();
  assert.equal((await writes()).length, 0);
  evidence(
    "GE-MR-010",
    "repo-issue-state-tabs-pagination-filter-and-open-exact-late-page-detail",
    "light",
  );
  await click("New");
  await mouse(
    await hitElement(
      `[...document.querySelectorAll('[role="menuitem"]')].find(e=>e.textContent.trim()==="Issue on GitLab…")`,
      "new remote issue",
    ),
  );
  await until(
    () =>
      evaluate(
        `!!document.querySelector('[role="dialog"] input[placeholder="Summarize the issue"]')`,
      ),
    "create issue dialog",
  );
  const title = '[role="dialog"] input[placeholder="Summarize the issue"]';
  await mouse(
    await hitElement(`document.querySelector('${title}')`, "issue title"),
  );
  await send("Input.insertText", { text: "Synthetic not confirmed" });
  assert.equal((await writes()).length, 0);
  await click("Cancel");
  assert.equal((await writes()).length, 0);
  await click("New");
  await mouse(
    await hitElement(
      `[...document.querySelectorAll('[role="menuitem"]')].find(e=>e.textContent.trim()==="Issue on GitLab…")`,
      "new remote issue again",
    ),
  );
  await mouse(
    await hitElement(`document.querySelector('${title}')`, "issue title"),
  );
  await send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: "a",
    code: "KeyA",
    windowsVirtualKeyCode: 65,
    modifiers: 2,
  });
  await send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: "a",
    code: "KeyA",
    windowsVirtualKeyCode: 65,
    modifiers: 2,
  });
  await send("Input.insertText", { text: "Synthetic confirmed issue" });
  assert.equal((await writes()).length, 0);
  await click("Create issue");
  await until(
    async () => (await writes()).length === 1,
    "exact explicit issue creation",
  );
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("Immutable synthetic details for #1200")',
      ),
    "created issue detail uses same confirmed fake service state",
  );
  await noRejected();
  assert.equal((await writes()).length, 1);
  evidence(
    "GE-MR-010",
    "repo-issue-create-cancel-no-write-explicit-confirm-one-write-and-open-created-detail",
    "light",
  );

  await mouse(await hitElement(repoTab, "repository tab"));
  await mouse(
    await hitElement(
      `[...document.querySelectorAll('[role="tab"],button')].find(b=>b.textContent.trim()==="Merge Requests"&&b.getBoundingClientRect().width)`,
      "Merge Requests repo tab",
    ),
  );
  const mrWrites = async () =>
    (await readTrace()).filter((r) => r.command === "forge_pr_create");
  const openMrCreate = async () => {
    await click("New");
    await mouse(
      await hitElement(
        `[...document.querySelectorAll('[role="menuitem"]')].find(e=>e.textContent.trim()==="Merge request on GitLab…")`,
        "new remote merge request",
      ),
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[role="dialog"] input[placeholder="Summarize the change"]')`,
        ),
      "create MR dialog",
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('[role="dialog"]')?.innerText.includes("1 commit to merge.")`,
        ),
      "exact synthetic ahead result",
    );
  };
  const enterMrField = async (selector, value) => {
    await mouse(
      await hitElement(
        `document.querySelector(${JSON.stringify(selector)})`,
        "MR draft input",
      ),
    );
    await key("keyDown", "a", "KeyA", 65, 2);
    await key("keyUp", "a", "KeyA", 65, 2);
    await send("Input.insertText", { text: value });
  };
  await openMrCreate();
  await enterMrField(
    '[role="dialog"] input[placeholder="Summarize the change"]',
    "Synthetic not confirmed MR",
  );
  assert.equal((await mrWrites()).length, 0);
  await click("Cancel");
  assert.equal((await mrWrites()).length, 0);
  await openMrCreate();
  await enterMrField(
    '[role="dialog"] input[placeholder="Summarize the change"]',
    "Synthetic confirmed MR",
  );
  await enterMrField(
    '[role="dialog"] textarea[placeholder="Describe what changed and why"]',
    "Exact synthetic MR body",
  );
  assert.equal((await mrWrites()).length, 0);
  await click("Create merge request");
  await until(
    async () => (await mrWrites()).length === 1,
    "only confirmed MR write",
  );
  const created = (await mrWrites())[0].args;
  assert.deepEqual(created, {
    repoPath: "/synthetic/orbit-ui/.worktrees/nav",
    base: "master",
    head: "feat/nav",
    title: "Synthetic confirmed MR",
    body: "Exact synthetic MR body",
    draft: false,
    reviewers: null,
    labels: null,
    assignees: null,
    lens: "origin",
    attachments: null,
  });
  await until(
    () =>
      evaluate(
        `!document.querySelector('[role="dialog"] input[placeholder="Summarize the change"]')`,
      ),
    "create dialog closed after service receipt",
  );
  await filter("Synthetic confirmed MR");
  await rowReady(1300, "Synthetic confirmed MR");
  await clickRow(1300);
  await until(
    () =>
      evaluate(
        `document.querySelector("#work-mr-panel")?.innerText.includes("Exact synthetic MR body")`,
      ),
    "created exact MR detail",
  );
  assert.ok(
    (await readTrace()).some(
      (r) =>
        r.command === "forge_pr_view" &&
        r.args.repoPath === "/synthetic/orbit-ui/.worktrees/nav" &&
        r.args.lens === "origin" &&
        r.args.number === 1300,
    ),
  );
  assert.equal((await mrWrites()).length, 1);
  assert.equal((await writes()).length, 1);
  await noRejected();
  evidence(
    "GE-MR-010",
    "repo-mr-create-cancel-no-write-explicit-confirm-one-write-and-open-created-detail",
    "light",
  );
  // Actual Repo Changes > All files renders the typed native refusal without
  // data or retry. The fixture never reads a real computer filesystem.
  await send("Page.navigate", { url: fixture + "?security-preview=1" });
  const allFiles = `document.querySelector('button[role="switch"][aria-label="All files"]')`;
  await until(
    () =>
      evaluate(
        `!!(${allFiles}) && ((${allFiles}).getAttribute("aria-checked")==="true" || document.body.innerText.includes("No local changes"))`,
      ),
    "resolved clean-worktree scope",
  );
  if (await evaluate(`(${allFiles}).getAttribute("aria-checked")!=="true"`))
    await mouse(await hitElement(allFiles, "actual All files switch"));
  await until(
    () => evaluate(`(${allFiles})?.getAttribute("aria-checked")==="true"`),
    "actual all files scope active",
  );
  const previewSel = 'section[aria-label="Read-only file preview"]';
  const selectedPreview = async (name, expected) => {
    const sel = `[data-inventory-path="${name}"] button[data-inventory-row]`;
    await scroll(`document.querySelector(${JSON.stringify(sel)})`);
    await mouse(
      await hitElement(
        `document.querySelector(${JSON.stringify(sel)})`,
        "exact inventory " + name,
      ),
    );
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(previewSel)})?.innerText.includes(${JSON.stringify(expected)})`,
        ),
      "actual preview " + name,
    );
  };
  await selectedPreview(
    "security-good.txt",
    "Synthetic allowed initial preview",
  );
  const before = await readTrace();
  await selectedPreview("security-linked.txt", "Couldn’t read this file.");
  const failure = await evaluate(
    `(()=>{const p=document.querySelector(${JSON.stringify(previewSel)});return {text:p.innerText,content:!!p.querySelector('pre,.cm-content,img'),retry:[...p.querySelectorAll('button')].some(x=>x.innerText.trim()==="Retry"||x.getAttribute('aria-label')==="Find in file")}})()`,
  );
  assert.ok(
    !failure.text.includes("Synthetic allowed initial preview") &&
      !failure.text.includes("Synthetic allowed recovery preview"),
  );
  assert.equal(failure.content, false);
  assert.equal(failure.retry, false);
  const after = await readTrace();
  const srcCalls = (xs) => xs.filter((x) => x.command === "git_file_base64");
  assert.deepEqual(srcCalls(after.slice(before.length)), [
    {
      command: "git_file_base64",
      args: {
        repoPath: "/synthetic/orbit-ui/.worktrees/nav",
        rev: null,
        filePath: "security-linked.txt",
        probeSize: false,
      },
    },
  ]);
  const unsafe = (xs) =>
    xs.filter((x) =>
      /open_in|open_with|clipboard|forge_.*(?:create|merge|approve|post|comment)|git_.*(?:write|stage|commit|push|checkout|discard|stash)/i.test(
        x.command,
      ),
    );
  assert.deepEqual(unsafe(after.slice(before.length)), []);
  await noRejected();
  await selectedPreview(
    "security-recovery.txt",
    "Synthetic allowed recovery preview",
  );
  assert.equal(
    await evaluate(
      `document.querySelector(${JSON.stringify(previewSel)})?.innerText.includes("Synthetic allowed initial preview")`,
    ),
    false,
  );
  const recovered = await readTrace();
  assert.deepEqual(srcCalls(recovered.slice(after.length)), [
    {
      command: "git_file_base64",
      args: {
        repoPath: "/synthetic/orbit-ui/.worktrees/nav",
        rev: null,
        filePath: "security-recovery.txt",
        probeSize: false,
      },
    },
  ]);
  assert.deepEqual(unsafe(recovered.slice(after.length)), []);
  await noRejected();
  evidence(
    "GE-SEC-001",
    "actual-worktree-preview-link-refusal-no-content-retry-or-write",
    "light",
  );
} catch (error) {
  console.error(error);
  if (socket?.readyState === WebSocket.OPEN) {
    const id = 999999;
    try {
      const reply = await new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(Error("diagnostics timeout")),
          3000,
        );
        socket.addEventListener("message", ({ data }) => {
          const msg = JSON.parse(data);
          if (msg.id === id) {
            clearTimeout(timer);
            resolve(msg.result);
          }
        });
        socket.send(
          JSON.stringify({
            id,
            method: "Runtime.evaluate",
            params: {
              expression:
                'JSON.stringify({text:document.body?.innerText,trace:document.documentElement?.dataset.fixtureCalls,violation:document.documentElement?.dataset.fixtureRejected,head:document.documentElement?.dataset.readHead,waiting:document.documentElement?.dataset.patchWaiting,unsupported:document.documentElement.dataset.fixtureUnsupported,markers:[...document.querySelectorAll("[data-diff-file-path]")].map(e=>({html:e.outerHTML.slice(0,600),row:e.querySelector("tr.diff-line")?.outerHTML.slice(0,4000)})),fields:[...document.querySelectorAll("textarea")].map(e=>({label:e.getAttribute("aria-label"),value:e.value,width:e.getBoundingClientRect().width})),buttons:[...document.querySelectorAll("button")].filter(e=>["Start a review","Add single comment","Load new changes","Retry refresh"].includes(e.textContent.trim())).map(e=>({name:e.textContent.trim(),disabled:e.disabled,aria:e.getAttribute("aria-disabled"),width:e.getBoundingClientRect().width}))})',
              returnByValue: true,
            },
          }),
        );
      });
      console.error("Repo Forge failure DOM:", reply?.result?.value);
    } catch (e) {
      console.error(e);
    }
  }
  process.exitCode = 1;
} finally {
  socket?.close();
  chrome?.kill();
  if (vite) await vite.close();
  else server?.close();
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
