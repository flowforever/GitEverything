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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-mr-sections-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_MR_SECTIONS_FIXTURE_DIST;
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
  const dev = process.env.GE_MR_SECTIONS_DEV === "1";
  if (dev) {
    vite = await createViteServer({
      server: { host: "127.0.0.1", port: 0, strictPort: true },
      optimizeDeps: { noDiscovery: true },
      cacheDir: path.join(scratch, "vite-cache"),
    });
    await vite.listen();
    server = vite.httpServer;
  } else {
    if (process.env.GE_MR_SECTIONS_REUSE === "1") {
      assert.ok(
        savedDist,
        "GE_MR_SECTIONS_REUSE needs GE_MR_SECTIONS_FIXTURE_DIST",
      );
      await readFile(
        path.join(dist, "test/apple-review-browser/mr-sections/fixture.html"),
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
              "test/apple-review-browser/mr-sections/fixture.html",
            ),
          },
        },
      });
      if (savedDist) console.log(`Saved MR sections fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/mr-sections/fixture.html`;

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
    evaluate('JSON.parse(document.documentElement.dataset.refreshTrace??"[]")');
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
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("Independent MR section fixture overview")',
      ),
    "MR conversation",
    90000,
  );
  await section("files");
  const head = "a".repeat(40),
    commit = "b".repeat(40);
  const noWrite = async () =>
    assert.equal(
      await evaluate("document.documentElement.dataset.refreshViolation"),
      "",
    );
  const select = async (path) =>
    mouse(
      await hitElement(
        `document.querySelector('[role="treeitem"][data-path="${path}"]')`,
        path,
      ),
    );
  const click = async (label) => mouse(await hitElement(button(label), label));
  const checkDiff = async (path, sha, content) =>
    until(
      () =>
        evaluate(
          `(()=>{const marker=document.querySelector('[data-diff-file-path="${path}"][data-diff-head-sha="${sha}"]');return marker&&[...marker.querySelectorAll("td.diff-line-new-content [data-template],td.diff-line-content [data-template]")].some(e=>e.textContent===${JSON.stringify(content)})})()`,
        ),
      `${sha.slice(0, 8)} exact diff ${content}`,
    );
  await select("modified.ts");
  await checkDiff("modified.ts", head, "export const updated = 20;");
  await click("Find in review section");
  await click("Search entire MR");
  const search = 'input[aria-label="Search MR changes"]';
  await mouse(
    await hitElement(`document.querySelector('${search}')`, "MR search"),
  );
  await send("Input.insertText", { text: "updated = 20" });
  const resultLabel = "modified.ts, After line 2: export const updated = 20;";
  await until(
    () =>
      evaluate(
        `!!document.querySelector('[aria-label="MR search results"][aria-busy="false"] button[aria-label="${resultLabel}"]')`,
      ),
    "exact MR search result",
  );
  await click("Minimize search");
  await until(
    () =>
      evaluate(
        `!!document.querySelector('button[aria-label="Restore search: updated = 20"]')`,
      ),
    "minimized query",
  );
  await section("commits");
  await mouse(
    await hitElement(
      `document.querySelector('button[data-row="${commit}"]')`,
      "exact earlier commit",
    ),
  );
  await until(
    () =>
      evaluate(
        `(()=>{const view=document.querySelector('.ge-commit-detail');const m=view?.querySelector('[data-diff-file-path="modified.ts"]');return view?.innerText.includes("bbbbbbb")&&m&&[...m.querySelectorAll("td.diff-line-old-content [data-template]")].some(e=>e.textContent==="export const updated = 4;")&&[...m.querySelectorAll("td.diff-line-new-content [data-template]")].some(e=>e.textContent==="export const updated = 10;")})()`,
      ),
    "exact earlier commit displayed old and new lines",
  );
  assert.equal(
    await evaluate(
      `document.querySelector('.ge-commit-header h2')?.textContent`,
    ),
    "feat: index workspace package sources",
  );
  assert.ok(
    (await getTrace()).some(
      (r) =>
        r.command === "forge_pr_commit_diff" &&
        r.args.oid === commit &&
        r.args.number === 7 &&
        r.args.repoPath === "/fixture/mr-sections",
    ),
  );
  await section("review");
  await until(
    () =>
      evaluate(
        `document.querySelector('[data-review-section="review"]')?.getAttribute("aria-pressed")==="true" && document.body?.innerText.includes("Latest Review")`,
      ),
    "Review selected",
  );
  await section("files");
  await checkDiff("modified.ts", head, "export const updated = 20;");
  await click("Restore search: updated = 20");
  await until(
    () =>
      evaluate(
        `document.querySelector('${search}')?.value==="updated = 20" && !!document.querySelector('[aria-label="MR search results"][aria-busy="false"] button[aria-label="${resultLabel}"]')`,
      ),
    "restored exact search",
  );
  await click(resultLabel);
  await checkDiff("modified.ts", head, "export const updated = 20;");
  await noWrite();
  evidence(
    "GE-MR-008",
    "commit-exact-revision-review-changes-retains-selected-file-and-minimized-mr-search",
    "split/light",
  );
  // Boot the actual detached renderer via the synthetic native receipt, not a
  // state mutation or stand-in toolbar. The actual returned snapshot must
  // retain the exact document, chosen file and original private draft.
  await send("Page.navigate", { url: fixture + "?window=detached" });
  await until(
    () =>
      evaluate(
        'location.search==="?window=detached" && !!document.querySelector(".detached-window-chrome") && JSON.parse(document.documentElement.dataset.refreshTrace||"[]").some(c=>c.command==="review_window_ready")',
      ),
    "actual detached review ready",
    30000,
  );
  await checkDiff("modified.ts", head, "export const updated = 20;");
  assert.ok(
    await evaluate(
      'document.querySelector(".detached-window-chrome [data-review-section=files]")?.getAttribute("aria-pressed")==="true"',
    ),
  );
  await section("conversation");
  await until(
    () =>
      evaluate(
        `document.querySelector(".review-conversation-content") && document.querySelector('textarea[aria-label="Leave a comment"]')?.value==="Exact detached private draft"`,
      ),
    "hydrated exact private draft",
  );
  await section("commits");
  await until(
    () =>
      evaluate(
        'document.querySelector(".detached-window-chrome [data-review-section=commits]")?.getAttribute("aria-pressed")==="true"',
      ),
    "actual detached Commits toolbar",
  );
  await until(
    () =>
      evaluate(
        'document.querySelector(".ge-commit-header h2")?.textContent==="feat: index workspace package sources" && document.querySelector(".ge-commit-detail")?.innerText.includes("bbbbbbb")',
      ),
    "detached exact earlier commit",
  );
  await section("review");
  await until(
    () =>
      evaluate(
        'document.querySelector(".detached-window-chrome [data-review-section=review]")?.getAttribute("aria-pressed")==="true"',
      ),
    "actual detached Review toolbar",
  );
  await section("files");
  await checkDiff("modified.ts", head, "export const updated = 20;");
  await click("Move to Main Window");
  const returned = await until(
    () =>
      evaluate(
        'JSON.parse(document.documentElement.dataset.returnedSnapshot||"null")',
      ),
    "actual dock snapshot",
  );
  assert.deepEqual(
    {
      host: returned.document.host,
      repoFullName: returned.document.repoFullName,
      number: returned.document.number,
      repoPath: returned.document.repoPath,
      selectedPath: returned.document.selectedPath,
      selectedCommitOid: returned.document.selectedCommitOid,
      section: returned.document.section,
    },
    {
      host: "git.example.test",
      repoFullName: "team/mr-sections",
      number: 7,
      repoPath: "/fixture/mr-sections",
      selectedPath: "modified.ts",
      selectedCommitOid: commit,
      section: "files",
    },
  );
  assert.deepEqual(returned.drafts, {
    [JSON.stringify(["git.example.test", "team/mr-sections", 7]) + "|comment"]:
      "Exact detached private draft",
  });
  assert.equal(
    (await getTrace()).filter((c) => c.command === "review_window_return")
      .length,
    1,
  );
  await noWrite();
  evidence(
    "GE-MR-008",
    "actual-detached-review-boot-toolbar-and-dock-exact-context",
    "split/light",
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
                'JSON.stringify({text:document.body?.innerText,trace:document.documentElement?.dataset.refreshTrace,violation:document.documentElement?.dataset.refreshViolation,head:document.documentElement?.dataset.readHead,waiting:document.documentElement?.dataset.patchWaiting,markers:[...document.querySelectorAll("[data-diff-file-path]")].map(e=>({html:e.outerHTML.slice(0,600),row:e.querySelector("tr.diff-line")?.outerHTML.slice(0,4000)})),fields:[...document.querySelectorAll("textarea")].map(e=>({label:e.getAttribute("aria-label"),value:e.value,width:e.getBoundingClientRect().width})),buttons:[...document.querySelectorAll("button")].filter(e=>["Start a review","Add single comment","Load new changes","Retry refresh"].includes(e.textContent.trim())).map(e=>({name:e.textContent.trim(),disabled:e.disabled,aria:e.getAttribute("aria-disabled"),width:e.getBoundingClientRect().width}))})',
              returnByValue: true,
            },
          }),
        );
      });
      console.error("MR sections failure DOM:", reply?.result?.value);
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
