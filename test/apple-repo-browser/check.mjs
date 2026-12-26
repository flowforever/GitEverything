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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-apple-repo-"));
const savedDist = process.env.APPLE_REPO_FIXTURE_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
const keepBuild = process.env.APPLE_REPO_KEEP_BUILD === "1";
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
  if (process.env.APPLE_REPO_REUSE === "1") {
    assert.ok(savedDist, "APPLE_REPO_REUSE needs APPLE_REPO_FIXTURE_DIST");
    await readFile(path.join(dist, "test/apple-repo-browser/fixture.html"));
  } else {
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/apple-repo-browser/fixture.html"),
        },
      },
    });
    if (savedDist) console.log("Saved repository fixture build: " + dist);
  }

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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-repo-browser/fixture.html`;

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

  const output = process.env.APPLE_REPO_SCREENSHOT_DIR;
  if (output) await mkdir(output, { recursive: true });
  const expected = {
    tags: ".ge-tag-grid",
    pulls: 'button[data-row^="remote:"] .repo-pr-columns',
    worktrees: ".ge-worktree-row",
    history: ".ge-history-row",
  };
  for (const mode of Object.keys(expected)) {
    for (const width of [1440, 1024]) {
      const url = fixture + "?mode=" + mode;
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await until(
        () =>
          evaluate(
            `location.href === ${JSON.stringify(url)} && document.fonts?.status === "loaded" && !!document.querySelector(${JSON.stringify(expected[mode])})`,
          ),
        mode + " rows",
      );
      const geometry = await evaluate(`(() => {
        const rect = el => {
          const r = el.getBoundingClientRect();
          return {x: r.x, y:r.y, width:r.width, height:r.height, right:r.right,bottom:r.bottom};
        };
        const toolbar = document.querySelector(".ge-repo-toolbar");
        const list = document.querySelector(${JSON.stringify(expected[mode])});
        return {
          viewport: document.documentElement.clientWidth,
          pageScroll: document.documentElement.scrollWidth,
          toolbar: rect(toolbar), row: rect(list),
          rowCount: document.querySelectorAll(${JSON.stringify(expected[mode])}).length,
        };
      })()`);
      console.log(JSON.stringify({ mode, width, ...geometry }));
      if (output) {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(output, mode + "-" + width + ".png"),
          Buffer.from(shot.data, "base64"),
        );
      }
      assert.ok(geometry.pageScroll <= width + 1, "outer page overflow");
      assert.ok(
        geometry.toolbar.height <= 45,
        "repository actions must stay in one compact row",
      );
      assert.ok(
        geometry.rowCount > 0 && geometry.row.y >= geometry.toolbar.bottom,
        "row visible below toolbar",
      );
      assert.ok(geometry.row.right <= width + 2, "row must fit its viewport");
    }
  }
  // Long real table must load on scroll, not present a Show more button.
  const pagingUrl = fixture + "?mode=worktrees&paging=1";
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: pagingUrl });
  await until(
    () =>
      evaluate(
        "location.href === " +
          JSON.stringify(pagingUrl) +
          ' && document.querySelectorAll("[data-worktree-table-scroll] li").length >= 8',
      ),
    "initial worktree page",
  );
  const initialWorktreeRows = await evaluate(
    'document.querySelectorAll("[data-worktree-table-scroll] li").length',
  );
  assert.ok(initialWorktreeRows < 21);
  assert.ok(
    await evaluate(
      '!Array.from(document.querySelectorAll("button")).some(b => b.textContent.trim() === "Show more worktrees")',
    ),
  );
  await evaluate(
    'document.querySelector("[data-worktree-table-scroll]").scrollTop = document.querySelector("[data-worktree-table-scroll]").scrollHeight',
  );
  await until(
    () =>
      evaluate(
        'document.querySelectorAll("[data-worktree-table-scroll] li").length > ' +
          initialWorktreeRows,
      ),
    "automatic load next worktree batch",
  );
  // Explicit docs-only captures; never change the normal geometry gate.
  const confirmationOutput = process.env.GE_TITLEBAR_CONFIRM_DIR;
  if (confirmationOutput) {
    await mkdir(confirmationOutput, { recursive: true });
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const layout of ["vertical", "compact"]) {
      for (const mode of ["pulls", "worktrees", "tags", "history", "changes"]) {
        const url = fixture + `?docs=1&mode=${mode}&layout=${layout}`;
        const selector =
          mode === "changes" ? "[data-diff-file-path]" : expected[mode];
        await send("Page.navigate", { url });
        await until(
          () =>
            evaluate(
              `location.href === ${JSON.stringify(url)} && document.fonts.status === "loaded" && document.documentElement?.dataset.docsOpenApplied === "true" && document.querySelector("[data-docs-repo-tab]")?.dataset.docsRepoTab === ${JSON.stringify(mode)} && !!document.querySelector(${JSON.stringify(selector)}) && !!document.querySelector(".work-titlebar-workspace-host .ge-repo-toolbar")`,
            ),
          "confirmation " + mode + " " + layout,
          30000,
        );
        if (mode === "history") {
          await evaluate('document.querySelector(".ge-history-row").click()');
          await until(
            () =>
              evaluate(
                '!!document.querySelector(".ge-history-overview .ge-history-file")',
              ),
            "selected commit overview",
          );
        }
        await delay(300);
        const alignment = await evaluate(
          `(() => {const content=document.querySelector(".gd-desktop-content").getBoundingClientRect(); const nav=document.querySelector(".work-titlebar-workspace-host .ge-repo-toolbar").getBoundingClientRect(); return {start:content.left+8, nav:nav.left, title:document.querySelector(".work-vertical-chrome-title").textContent}; })()`,
        );
        assert.ok(
          Math.abs(alignment.start - alignment.nav) <= 1,
          JSON.stringify(alignment),
        );
        assert.equal(alignment.title, "");
        const shot = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(confirmationOutput, `repo-${mode}-${layout}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
    }
  }

  const docsOutput = process.env.APPLE_REPO_DOCS_DIR;
  if (docsOutput) {
    await mkdir(docsOutput, { recursive: true });
    async function untilDocs(fn, what, timeout = 20000) {
      try {
        return await until(fn, what, timeout);
      } catch (error) {
        const state = await evaluate(`(() => {
          const main = document.querySelector("[data-docs-repo-tab]");
          return {
            title: document.title,
            location: location.href,
            openApplied: document.documentElement?.dataset.docsOpenApplied,
            tab: main?.dataset.docsRepoTab,
            selectedFile: main?.dataset.docsSelectedFile,
            selectedCommit: main?.dataset.docsSelectedCommit,
            diffFile: document.querySelector("[data-diff-file-path]")?.getAttribute("data-diff-file-path"),
            follow: document.querySelector("[data-agent-follow-highlight]")?.textContent,
            summary: document.querySelector("summary[data-agent-follow-control]")?.textContent,
            body: document.body?.innerText.slice(0, 500),
          };
        })()`).catch(() => null);
        console.error("Docs capture state:", JSON.stringify(state));
        throw error;
      }
    }
    const capture = async (name) => {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(docsOutput, name + ".png"),
        Buffer.from(shot.data, "base64"),
      );
    };
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    for (const mode of ["pulls", "worktrees", "tags", "history", "changes"]) {
      const selector =
        mode === "changes" ? "[data-diff-file-path]" : expected[mode];
      const url = fixture + "?docs=1&mode=" + mode;
      await send("Page.navigate", { url });
      await untilDocs(
        () =>
          evaluate(
            `location.href === ${JSON.stringify(url)} && document.fonts?.status === "loaded" && document.documentElement?.dataset.docsOpenApplied === "true" && document.querySelector("[data-docs-repo-tab]")?.dataset.docsRepoTab === ${JSON.stringify(mode)} && !!document.querySelector(${JSON.stringify(selector)})`,
          ),
        "docs " + mode,
      );
      if (mode === "history") {
        await evaluate('document.querySelector(".ge-history-row").click()');
        await untilDocs(
          () =>
            evaluate(
              '!!document.querySelector(".ge-history-overview .ge-history-file")',
            ),
          "selected commit overview",
        );
      }
      if (mode === "changes") {
        // Before opening activity, wait for the landed selection, its actual
        // rendered diff, and the asynchronous agent query's summary.
        await untilDocs(
          () =>
            evaluate(
              `document.querySelector("[data-docs-selected-file]")?.dataset.docsSelectedFile === "src/navigation/source-map.ts" && !!document.querySelector('[data-diff-file-path="src/navigation/source-map.ts"]') && !!document.querySelector("summary[data-agent-follow-control]")`,
            ),
          "landed file and activity summary",
        );
        await evaluate(
          'document.querySelector("summary[data-agent-follow-control]").click()',
        );
        await untilDocs(
          () =>
            evaluate(
              '!!document.querySelector("[data-agent-follow-control][aria-checked=true]")',
            ),
          "follow enabled",
        );
        // Allow the real diff and agent activity initial state to settle.
        await delay(350);
      }
      await capture("repo-" + mode);
      if (mode === "history") {
        await evaluate(
          'document.querySelector(".ge-history-overview button.ge-history-file").click()',
        );
        await untilDocs(
          () =>
            evaluate('!!document.querySelector("[data-mr-review-scroller]")'),
          "selected commit diff",
        );
        await capture("repo-history-changes");
      }
      if (mode === "changes") {
        for (const [index, file] of [
          "src/navigation/resolve.ts",
          "src/navigation/source-map.ts",
        ].entries()) {
          await evaluate(
            `window.dispatchEvent(new CustomEvent("docs-confirm-edit", {detail: ${JSON.stringify(file)}}))`,
          );
          await untilDocs(
            () =>
              evaluate(
                `document.querySelector("[data-agent-follow-highlight]")?.textContent.includes(${JSON.stringify(file.split("/").at(-1))}) && !!document.querySelector('[data-diff-file-path="' + ${JSON.stringify(file)} + '"]') && !!document.querySelector("[data-agent-follow-lines]")`,
              ),
            "confirmed follow " + file,
            15000,
          );
          await capture("repo-follow-" + (index + 1));
          // The production hook holds each highlight for 2500ms before
          // opening its queued successor. Don't inject a shorter fake hold.
          await delay(2600);
        }
        // Capture the actual Tools launcher only after the Follow Latest
        // sequence: pointer input intentionally interrupts active following.
        const toolTrigger = await untilDocs(
          () =>
            evaluate(`(() => {
            const button = document.querySelector('button[aria-label="Repository tools"]');
            const rect = button?.getBoundingClientRect();
            return rect?.width > 0 && rect?.height > 0
              ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
              : null;
          })()`),
          "Repository Tools trigger",
        );
        await send("Input.dispatchMouseEvent", {
          type: "mousePressed",
          ...toolTrigger,
          button: "left",
          clickCount: 1,
        });
        await send("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          ...toolTrigger,
          button: "left",
          clickCount: 1,
        });
        await untilDocs(
          () =>
            evaluate(`(() => {
            const menu = document.querySelector('[role="menu"][aria-label="Repository tools"]');
            if (!menu?.getBoundingClientRect().height) return false;
            const text = menu.innerText;
            return !!menu.querySelector('input[aria-label="Find a tool"]')
              && !!menu.querySelector('[aria-label="Customize Tabs"]')
              && text.includes("View history")
              && text.includes("Open in terminal")
              && (text.includes("Show in Explorer") || [...menu.querySelectorAll('[role="menuitem"]')].some(
                (item) => item.innerText.trim().startsWith("Open in ") && item.innerText.trim() !== "Open in terminal",
              ));
          })()`),
          "Repository Tools menu actions",
        );
        await delay(250);
        await capture("repo-changes-tools");
      }
    }
  }
  console.log("Repository workbench browser geometry passed.");
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null) {
    chrome.kill();
    await Promise.race([
      new Promise((resolve) => chrome.once("exit", resolve)),
      delay(1500),
    ]);
  }
  server?.closeAllConnections();
  await new Promise((resolve) => (server ? server.close(resolve) : resolve()));
  if (keepBuild && !savedDist)
    console.log("Retained repository fixture build at " + dist);
  else
    await rm(scratch, {
      recursive: true,
      force: true,
      maxRetries: 3,
      retryDelay: 150,
    });
}
