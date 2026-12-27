// Actual production Repositories fixture in Chromium. This renderer-only
// observation is not native startup, actual Git I/O, a virtualization claim,
// paired pre/post-refactor comparison or full GE-PERF-001 admission.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";
import {
  chromeTreeRss,
  describeSample,
  metricMap,
} from "../../scripts/e2e-performance-metrics.mjs";

import { stopOwnedBrowser } from "./owned-browser-cleanup.mjs";

const scratch = await mkdtemp(path.join(os.tmpdir(), "ge-repo-performance-"));
const savedDist = process.env.GE_REPO_PERF_FIXTURE_DIST;
const dist = savedDist ? path.resolve(savedDist) : path.join(scratch, "dist");
let server;
let chrome;
let socket;
const completedVariants = [];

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
  if (process.env.GE_REPO_PERF_REUSE === "1") {
    assert.ok(savedDist, "GE_REPO_PERF_REUSE needs GE_REPO_PERF_FIXTURE_DIST");
  } else
    await build({
      base: "./",
      build: {
        outDir: dist,
        emptyOutDir: true,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/desktop-layout-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/desktop-layout-browser/fixture.html`;

  // The Ubuntu frontend runner has Google Chrome; CHROME_BIN also supports a
  // locally installed Chromium/headless-shell binary.
  chrome = spawn(
    process.env.CHROME_BIN || "google-chrome",
    [
      "--headless",
      "--no-sandbox",
      "--no-zygote",
      "--disable-breakpad",
      "--disable-crash-reporter",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-proxy-server",
      "--remote-debugging-port=0",
      `--user-data-dir=${path.join(scratch, "profile")}`,
      "about:blank",
    ],
    { detached: true, stdio: ["ignore", "ignore", "pipe"] },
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
  const blocked = [];
  socket.addEventListener("message", ({ data }) => {
    const reply = JSON.parse(data);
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

  await send("Page.enable");
  await send("Network.enable");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
  await send("Performance.enable");
  const version = await send("Browser.getVersion");
  const git = (...args) =>
    execFileSync("git", args, { encoding: "utf8" }).trim();
  const harness = createHash("sha256");
  for (const name of [
    "test/desktop-layout-browser/repo-performance-check.mjs",
    "test/desktop-layout-browser/fixture.tsx",
    "test/desktop-layout-browser/fixture-data.ts",
    "test/desktop-layout-browser/fixture.html",
    "scripts/e2e-performance-metrics.mjs",
  ]) {
    harness
      .update(name)
      .update("\0")
      .update(await readFile(name))
      .update("\0");
  }
  const output = {
    schemaVersion: 1,
    benchmarkRevision: 1,
    sourceSha: git("rev-parse", "HEAD"),
    sourceTree: git("rev-parse", "HEAD^{tree}"),
    sourceDirty: git("status", "--porcelain", "--untracked-files=all") !== "",
    harnessSha256: harness.digest("hex"),
    githubRunId: process.env.GITHUB_RUN_ID ?? null,
    chrome: version.product,
    machine: {
      platform: os.platform(),
      arch: os.arch(),
      cpuModel: os.cpus()[0]?.model ?? "unknown",
      logicalCpus: os.cpus().length,
      totalMemoryBytes: os.totalmem(),
      osRelease: os.release(),
    },
    scope:
      "Real Chromium Repositories Grid/List 120 synthetic registered roots, exact search and tab navigation through production RepoList/WorkDocumentBar, native Git and destination content synthetic. Expanded list currently not virtualized; count actual DOM rows and demonstrate collapsed/filter workload only. No native cold startup or paired comparison.",
    sampleCountPerVariant: 5,
    expectedRepositoryCount: 120,
    cacheDisabled: true,
    percentile: "Nearest-rank empirical; at five samples P95 equals maximum.",
    idleWindowMs: 500,
    variants: {},
  };
  const origin = new URL(fixture).origin;
  const clean = async () => {
    await send("Page.navigate", { url: "about:blank" });
    await until(() => evaluate('location.href==="about:blank"'), "blank reset");
    await send("Storage.clearDataForOrigin", {
      origin,
      storageTypes: "local_storage",
    });
  };
  const metrics = async () => metricMap(await send("Performance.getMetrics"));
  const counts = () =>
    evaluate(
      `(()=>{const rows=[...document.querySelectorAll('[data-repo-path]')];return {mounted:rows.length,distinct:new Set(rows.map(r=>r.dataset.repoPath)).size,groupCount:document.querySelectorAll('[role=listbox] button.repositories-group').length};})()`,
    );
  const waitCount = async (n) =>
    until(async () => {
      const sample = await counts();
      return sample.mounted === n && sample.distinct === n ? sample : null;
    }, "exact mounted/distinct repository count " + n);
  async function click(selector) {
    const point = await until(
      () =>
        evaluate(
          `(()=>{const el=document.querySelector(${JSON.stringify(selector)});if(!el||el.disabled)return null;el.scrollIntoView({block:"nearest"});const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
        ),
      "visible " + selector,
    );
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", {
        type,
        ...point,
        button: "left",
        clickCount: 1,
      });
    }
  }
  const key = async (key, code, windowsVirtualKeyCode, modifiers = 0) => {
    for (const type of ["keyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        windowsVirtualKeyCode,
        modifiers,
      });
    }
  };
  for (const [mode, layout, theme, width, height] of [
    ["grid", "vertical", "light", 1440, 900],
    ["list", "compact", "dark", 1024, 768],
  ]) {
    const name = mode + "/" + layout + "/" + theme;
    const samples = [];
    for (let index = 0; index < 5; index++) {
      await clean();
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const url =
        fixture +
        `?page=repositories&layout=${layout}&dark=${theme === "dark" ? 1 : 0}&folder-grid=1&repo-nav-demo=1&repo-perf=1`;
      let start = performance.now();
      await send("Page.navigate", { url });
      await until(
        () =>
          evaluate(
            `location.href===${JSON.stringify(url)} && !!document.querySelector('input[aria-label="Filter repositories"]')`,
          ),
        "repository page ready",
      );
      await waitCount(120);
      // Start the requested actual visual mode from real controls, never by
      // changing component state. List mode setup is excluded from search timing.
      if (mode === "list") {
        await click('button[aria-label="List"]');
        await until(
          () =>
            evaluate("!!document.querySelector('.repositories-table-heading')"),
          "actual List",
        );
        await waitCount(120);
      } else
        assert.equal(
          await evaluate(
            "document.querySelectorAll('.repositories-grid-card').length",
          ),
          120,
        );
      // Includes requested layout setup (List's explicit click); not a
      // same-layout startup comparison or a native cold-start measurement.
      const rendererReadyMs = performance.now() - start;
      const initial = await waitCount(120);
      assert.ok(initial.groupCount >= 3);
      await send("HeapProfiler.collectGarbage");
      await delay(300);
      const idleStart = await metrics();
      await delay(output.idleWindowMs);
      const idleEnd = await metrics();
      const idleTaskMs = (idleEnd.TaskDuration - idleStart.TaskDuration) * 1000;
      const expanded = await metrics();
      const expandedRssBytes = chromeTreeRss(chrome.pid);

      // Collapsing every group really removes all rows rather than mounting
      // hidden cards. Re-expansion returns all 120 identities exactly once.
      start = performance.now();
      await click('button[aria-label="Collapse all folders"]');
      const collapsed = await waitCount(0);
      assert.equal(collapsed.groupCount, initial.groupCount);
      const collapseReadyMs = performance.now() - start;
      start = performance.now();
      await click('button[aria-label="Expand all folders"]');
      await waitCount(120);
      const expandReadyMs = performance.now() - start;

      // Use a different late-index root on each repeat, avoiding reuse of an
      // already-open tab. Measure real pointer focus and text input to exact row.
      const repoIndex = 80 + index;
      const targetName = `perf-checkout-${String(repoIndex).padStart(3, "0")}`;
      const target = `/Benchmark/benchmark-${Math.floor(repoIndex / 16)}/${targetName}`;
      await click('input[aria-label="Filter repositories"]');
      const searchStart = await metrics();
      start = performance.now();
      await send("Input.insertText", { text: targetName });
      await waitCount(1);
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-repo-path]')?.dataset.repoPath===${JSON.stringify(target)}`,
          ),
        "sole exact filtered repo",
      );
      const searchReadyMs = performance.now() - start;
      const searchEnd = await metrics();
      const searchTaskMs =
        (searchEnd.TaskDuration - searchStart.TaskDuration) * 1000;
      const filtered = await counts();
      assert.equal(filtered.mounted, 1);
      assert.equal(filtered.distinct, 1);
      // Search timing above excludes explicit GC. Sample retained DOM/heap
      // comparably to the expanded setup, not transient detached tree nodes.
      await send("HeapProfiler.collectGarbage");
      const filteredMetrics = await metrics();
      // Navigate via the user-facing filter's Enter command, then verify
      // the exact production workspace selected repository tab (fixture only
      // replaces the destination's repository body/native Git).
      const navigationStart = await metrics();
      start = performance.now();
      await key("Enter", "Enter", 13);
      const targetId = JSON.stringify(["repository", target]);
      await until(
        () =>
          evaluate(
            `(()=>{const landing=document.querySelector('[data-fixture-actual-repo-landing]');const tabs=[...document.querySelectorAll('[data-document-kind=repository]')];return landing?.dataset.fixtureActualRepoLanding===${JSON.stringify(target)}&&tabs.length===2&&new Set(tabs.map(t=>t.dataset.workDocument)).size===2&&tabs.some(t=>t.dataset.workDocument===${JSON.stringify(targetId)}&&t.querySelector('[role=tab]')?.getAttribute('aria-selected')==='true');})()`,
          ),
        "exact newly selected repository tab",
      );
      const navigationReadyMs = performance.now() - start;
      const navigationEnd = await metrics();
      const navigationTaskMs =
        (navigationEnd.TaskDuration - navigationStart.TaskDuration) * 1000;
      const sample = {
        index,
        target,
        rendererReadyMs,
        collapseReadyMs,
        expandReadyMs,
        searchReadyMs,
        searchTaskMs,
        navigationReadyMs,
        navigationTaskMs,
        idleTaskMs,
        expandedRows: initial.mounted,
        distinctExpandedRows: initial.distinct,
        expandedGroups: initial.groupCount,
        collapsedRows: collapsed.mounted,
        filteredRows: filtered.mounted,
        expandedHeapBytes: expanded.JSHeapUsedSize,
        expandedNodes: expanded.Nodes,
        expandedRssBytes,
        filteredNodes: filteredMetrics.Nodes,
        filteredHeapBytes: filteredMetrics.JSHeapUsedSize,
      };
      samples.push(sample);
      console.log("repo-performance sample", name, JSON.stringify(sample));
    }
    assert.equal(samples.length, 5);
    const statisticKeys = Object.keys(samples[0]).filter(
      (k) => k !== "index" && k !== "target",
    );
    output.variants[name] = {
      viewport: { width, height },
      samples,
      statistics: Object.fromEntries(
        statisticKeys.map((k) => [k, describeSample(samples.map((x) => x[k]))]),
      ),
    };
    console.log(
      "repo-performance observations",
      name,
      JSON.stringify(output.variants[name].statistics),
    );
  }
  assert.deepEqual(blocked, []);
  const outputPath = process.env.GE_REPO_PERF_OUTPUT;
  assert.ok(outputPath, "GE_REPO_PERF_OUTPUT required");
  await writeFile(outputPath, JSON.stringify(output, null, 2) + "\n");
  for (const [variant, result] of Object.entries(output.variants)) {
    assert.equal(result.samples.length, 5);
    for (const name of [
      "searchReadyMs",
      "navigationReadyMs",
      "idleTaskMs",
      "expandedRssBytes",
    ]) {
      assert.equal(result.statistics[name].count, 5);
    }
    completedVariants.push(variant);
  }
} finally {
  socket?.close();
  try {
    await stopOwnedBrowser(chrome);
  } finally {
    server?.closeAllConnections();
    await new Promise((resolve) =>
      server ? server.close(resolve) : resolve(),
    );
  }
  // Only this invocation's mkdtemp path is removed. If shutdown or deletion
  // fails, propagate the error and leave the fixture for diagnosis.
  await rm(scratch, { recursive: true, force: true });
}
// No successful marker until all assertions and owned-process cleanup pass.
for (const variant of completedVariants) {
  console.log(
    "GE_RENDERER_CHECK " +
      JSON.stringify({
        id: "GE-PERF-001",
        check:
          "actual-renderer-120-repository-search-navigation-p50-p95-workload",
        variant,
      }),
  );
}
