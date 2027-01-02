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
import { verifyGlassMove } from "../glass-motion-probe.mjs";
import {
  assertSemanticDiff,
  diffSemanticProbe,
  neutralSurfaceProbe,
} from "../theme-surface-probe.mjs";
import { checkWorkspacePanelGap } from "../workspace-panel-gap-check.mjs";
import { verifyFileNavigationKeys } from "./file-navigation-keys.mjs";
import {
  createWheelPacketCadence,
  qualifiedWheelGesture,
} from "./qualified-wheel-gesture.mjs";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-review-layout-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_REVIEW_FIXTURE_DIST;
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
const wheelClockOnlyComplete = Symbol("targeted wheel clock completed");
try {
  if (process.env.GE_REVIEW_REUSE === "1") {
    assert.ok(savedDist, "GE_REVIEW_REUSE needs GE_REVIEW_FIXTURE_DIST");
    await readFile(path.join(dist, "test/apple-review-browser/fixture.html"));
  } else {
    await build({
      base: "./",
      define: { "import.meta.env.GE_FIXTURE_WHEEL_CLOCK": JSON.stringify("1") },
      build: {
        outDir: dist,
        emptyOutDir: !savedDist,
        copyPublicDir: false,
        rolldownOptions: {
          input: path.resolve("test/apple-review-browser/fixture.html"),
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/fixture.html`;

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

  if (process.argv.includes("--wheel-clock-only")) {
    const failures = [];
    for (const [layout, width, height, theme] of [
      ["vertical", 1440, 1000, "light"],
      ["compact", 1024, 768, "dark"],
      ["horizontal", 1440, 900, "light"],
    ]) {
      try {
        await qualifyWheelLayout(layout, width, height, theme);
      } catch (error) {
        const failure = { layout, error: String(error) };
        failures.push(failure);
        console.error("Targeted wheel-clock failure", JSON.stringify(failure));
      }
    }
    assert.deepEqual(failures, [], "Targeted wheel-clock qualification failed");
    console.log(
      "Targeted wheel-clock qualification only; not a full renderer suite.",
    );
    throw wheelClockOnlyComplete;
  }
  await verifyFileNavigationKeys({ fixture, send, evaluate, until });

  for (const [layout, theme, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
    ["horizontal", "dark", 1440],
  ]) {
    const url =
      fixture + `?docs=1&mode=conversation&layout=${layout}&theme=${theme}`;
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
          `location.href===${JSON.stringify(url)} && !!document.querySelector('[data-glass-group="review"][data-glass-ready]') && !!document.querySelector('.review-conversation-content') && !document.querySelector('[data-review-loading-nav]')`,
        ),
      "MR glass fixture",
      30000,
    );
    await verifyGlassMove({
      evaluate,
      send,
      until,
      group: "review",
      selector: '[data-review-section="commits"]',
      active: '.review-workbench-tab[aria-pressed="true"]',
      target: '[data-review-section="commits"]',
      name: `review-${layout}-${theme}`,
    });
    await verifyGlassMove({
      evaluate,
      send,
      until,
      group: "review",
      selector: '[data-review-section="files"]',
      active: '.review-workbench-tab[aria-pressed="true"]',
      target: '[data-review-section="files"]',
      name: `review-files-${layout}-${theme}`,
    });
    await verifyGlassMove({
      evaluate,
      send,
      until,
      group: "review",
      selector: '[data-review-section="conversation"]',
      active: '.review-workbench-tab[aria-pressed="true"]',
      target: '[data-review-section="conversation"]',
      name: `review-return-${layout}-${theme}`,
    });
    const conversationPanel = await until(
      () =>
        evaluate(`(() => {
        const shell=document.querySelector("[data-mr-discussion-scroll].ge-rounded-scroll-shell");
        const root=shell?.querySelector(':scope > [data-slot="scroll-area"]');
        if(!root || !root.getBoundingClientRect().height)return null;
        const viewport=root.querySelector('[data-slot="scroll-area-viewport"]');
        const s=shell.getBoundingClientRect(),v=root.getBoundingClientRect();
        const nav=document.querySelector(".review-workbench-nav");
        return {inset:[v.top-s.top,v.left-s.left,s.right-v.right,s.bottom-v.bottom],
          radius:parseFloat(getComputedStyle(shell).borderRadius),
          overflow:getComputedStyle(viewport).overflowY,
          nav:nav.getBoundingClientRect().height,
          tabs:[...nav.querySelectorAll(".review-workbench-tab")].map(e=>e.getBoundingClientRect().height)};
      })()`),
      "real Conversation panel geometry",
    );
    assert.ok(
      conversationPanel.radius > 0 &&
        conversationPanel.inset.every((n) => n >= 4),
    );
    assert.ok(
      Math.max(...conversationPanel.inset) -
        Math.min(...conversationPanel.inset) <=
        1,
    );
    assert.match(conversationPanel.overflow, /auto|scroll/);
    assert.ok(
      Math.abs(conversationPanel.nav - 36) <= 1,
      JSON.stringify(conversationPanel),
    );
    assert.ok(
      conversationPanel.tabs.every((n) => Math.abs(n - 26) <= 1),
      JSON.stringify(conversationPanel),
    );
  }
  const measure = `(() => {
    const rect = e => { const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height, bottom:r.bottom, right:r.right }; };
    const rail = document.querySelector(".ge-file-list-toolbar");
    const dockedRail = document.querySelector(".ge-file-list-rail.ge-sidebar-docked");
    const dock = dockedRail?.querySelector(":scope > [data-rail-flyout-trigger=tree]");
    const dockGeometry = dock ? (()=>{const r=rect(dock); return { ...r, railWidth:rect(dockedRail).width, hit:dock.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)), count:dockedRail.querySelectorAll(":scope > [data-rail-flyout-trigger]").length};})() : null;
    const nav = document.querySelector(".review-workbench-nav");
    const file = [...document.querySelectorAll("[data-review-file-header], [data-diff-path-row]")].find(e => e.getBoundingClientRect().height > 0);
    const code = document.querySelector("[data-mr-review-scroller]");
    if (!rail || !nav || !file || !code) return null;
    const buttons = [...file.querySelectorAll("button")].filter(e => e.getBoundingClientRect().width > 0).map(e => {
      const r = rect(e); const hit = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return { label:e.getAttribute("aria-label") || e.title || e.textContent, ...r, hit:e.disabled || e.getAttribute("aria-disabled") === "true" || e.contains(hit) };
    });
    const visibleRows = new Set([...code.querySelectorAll("tr[data-line]")].map(e => e.getBoundingClientRect()).filter(r => r.height > 0 && r.bottom <= innerHeight && r.y >= Math.max(rect(code).y,0)).map(r => Math.round(r.y)));
    const panel = code.closest("main");
    const gutter = [...code.querySelectorAll("td.diff-line-num > div")].find(el=>el.querySelector("[data-line-old-num]") && el.querySelector("[data-line-new-num]"));
    const oldNum = gutter?.querySelector("[data-line-old-num]");
    const newNum = gutter?.querySelector("[data-line-new-num]");
    return { panel: panel?{...rect(panel), radius:getComputedStyle(panel).borderTopLeftRadius, clip:getComputedStyle(panel).overflow}:null, gutter:oldNum && newNum?{old:rect(oldNum),new:rect(newNum)}:null, visibleRows:visibleRows.size, rail:rect(rail), dock: dockGeometry, nav:rect(nav), file:rect(file), code:rect(code), visibleCodeHeight:Math.min(rect(code).bottom,innerHeight)-Math.max(rect(code).y,0), buttons, bodyWidth:document.body.scrollWidth, viewport:innerWidth, diffRows:code.querySelectorAll("tr[data-line]").length };
  })()`;
  // The approved collapsed state intentionally hides the full-width rail
  // toolbar. Verify the actual one-button dock rather than hidden popup geometry.
  function alignedFileRail(box) {
    if (box.dock) {
      const d = box.dock,
        f = box.file;
      return (
        d.railWidth <= 1 &&
        d.count === 1 &&
        d.hit &&
        d.width >= 20 &&
        d.width <= 32 &&
        d.height >= 20 &&
        d.height <= 32 &&
        d.x >= f.x - 1 &&
        d.right <= f.x + 42 &&
        d.y >= f.y - 1 &&
        d.bottom <= f.bottom + 1
      );
    }
    return (
      Math.abs(box.rail.y - box.file.y) <= 2 &&
      Math.abs(box.rail.height - box.file.height) <= 2
    );
  }
  const output = process.env.GE_REVIEW_SCREENSHOT_DIR;
  if (output) await mkdir(output, { recursive: true });
  for (const [width, height] of [
    [1440, 900],
    [1024, 768],
  ]) {
    for (const mode of ["mr", "shared"]) {
      for (const layout of ["vertical", "compact"]) {
        for (const theme of ["light", "dark"]) {
          const url = fixture + `?mode=${mode}&layout=${layout}&theme=${theme}`;
          await send("Emulation.setDeviceMetricsOverride", {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: false,
          });
          const result = await send("Page.navigate", { url });
          assert.ok(!result.errorText, result.errorText);
          await until(
            () =>
              evaluate(
                `location.href === ${JSON.stringify(url)} && document.fonts.status === "loaded"`,
              ),
            url,
          );
          const box = await until(
            async () => {
              const observed = await evaluate(measure);
              return observed?.diffRows > 0 && observed;
            },
            `rendered diff: ${url}`,
            30000,
          );
          if (output) {
            const capture = await send("Page.captureScreenshot", {
              format: "png",
            });
            await writeFile(
              path.join(
                output,
                `review-${mode}-${layout}-${theme}-${width}.png`,
              ),
              Buffer.from(capture.data, "base64"),
            );
          }
          assert.ok(alignedFileRail(box), JSON.stringify(box));
          if (box.panel) {
            assert.notEqual(box.panel.radius, "0px");
            assert.ok(
              box.panel.clip === "clip" || box.panel.clip === "hidden",
              JSON.stringify(box.panel),
            );
            assert.ok(
              box.panel.bottom <= height - 7,
              JSON.stringify(box.panel),
            );
          }
          if (box.gutter) {
            assert.ok(
              box.gutter.new.x >= box.gutter.old.right + 2,
              JSON.stringify(box.gutter),
            );
          }
          assert.ok(
            box.file.height <= 34 && box.nav.height <= 36,
            JSON.stringify(box),
          );
          assert.ok(
            box.file.right <= width + 1 && box.bodyWidth <= width + 1,
            JSON.stringify(box),
          );
          assert.ok(
            box.visibleCodeHeight >= height * 0.65,
            JSON.stringify(box),
          );
          assert.ok(
            box.buttons.every(
              (b) =>
                b.x >= box.file.x - 1 &&
                b.right <= box.file.right + 1 &&
                b.y >= box.file.y - 1 &&
                b.bottom <= box.file.bottom + 1 &&
                b.hit,
            ),
            JSON.stringify(box),
          );
          console.log(
            `${width}x${height} ${mode} ${layout} ${theme}: nav=${box.nav.height}px header=${box.file.height}px rail=${box.rail.height}px code=${box.visibleCodeHeight}px visibleRows=${box.visibleRows} controls=${box.buttons.length}`,
          );
        }
      }
    }
  }
  // Stress the same production controls with a docked chat and two independently
  // minimized global searches. Keep the ordinary no-chat assertions above intact.
  async function clickLabel(label) {
    const selector = `button[aria-label=${JSON.stringify(label)}]`;
    await until(
      () => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`),
      label,
    );
    await evaluate(
      `(() => { const control = document.querySelector(${JSON.stringify(selector)}); control.scrollIntoView({block:"nearest",inline:"nearest"}); control.click(); })()`,
    );
  }
  for (const [width, height] of [
    [1440, 1000],
    [1024, 768],
  ]) {
    for (const layout of ["vertical", "compact"]) {
      const url = fixture + `?mode=docked&layout=${layout}&theme=light`;
      await send("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const result = await send("Page.navigate", { url });
      assert.ok(!result.errorText, result.errorText);
      await until(
        () =>
          evaluate(
            `location.href === ${JSON.stringify(url)} && document.fonts.status === "loaded" && !!document.querySelector(".review-workbench-chat-header")`,
          ),
        `docked chat: ${url}`,
        30000,
      );
      const baseline = await until(
        async () => {
          const observed = await evaluate(measure);
          return observed?.diffRows > 0 && observed;
        },
        "docked code before searches",
        30000,
      );
      for (const [index, query] of ["workspace", "package"].entries()) {
        await clickLabel("Search");
        await until(
          () =>
            evaluate(
              `!!document.querySelector('input[type="search"][aria-label="Search MR changes"]')`,
            ),
          "search input",
        );
        await evaluate(
          `document.querySelector('input[type="search"][aria-label="Search MR changes"]').focus()`,
        );
        await send("Input.insertText", { text: query });
        await until(
          () =>
            evaluate(
              `document.querySelector('input[type="search"][aria-label="Search MR changes"]')?.value === ${JSON.stringify(query)}`,
            ),
          `query ${query}`,
        );
        await clickLabel("Minimize search");
        await until(
          () =>
            evaluate(
              `document.querySelector("[data-minimized-count]")?.dataset.minimizedCount === "${index + 1}"`,
            ),
          `retained search ${query}`,
        );
        await until(
          () =>
            evaluate(
              `!document.querySelector('input[type="search"][aria-label="Search MR changes"]')`,
            ),
          "search dialog closed",
        );
      }
      const box = await evaluate(measure);
      const assembly = await evaluate(`(() => {
        const nav = document.querySelector(".review-workbench-nav");
        const meta = nav.querySelector(".review-workbench-nav-meta");
        const rect = e => e.getBoundingClientRect();
        const navBox = rect(nav);
        const chat = document.querySelector(".review-workbench-chat-header");
        const inspectText = e => e && {text:e.textContent,width:e.clientWidth,fullWidth:e.scrollWidth};
        const source = inspectText(meta.querySelector(".review-workbench-nav-branch-source > span:first-child"));
        const target = inspectText(meta.querySelector(".review-workbench-nav-branch-target > span:first-child"));
        const author = inspectText(meta.querySelector(".review-workbench-nav-author > span:last-child"));
        // At a narrower viewport the existing toolbar can scroll horizontally
        // instead of wrapping. Test every essential control in its visible seat.
        const controls = [...nav.querySelectorAll("button")];
        const reachable = controls.map(e => {
          e.scrollIntoView({block:"nearest",inline:"nearest"});
          const r = rect(e), hit = document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          return {label:e.getAttribute("aria-label") || e.textContent, ok:r.width>0 && r.y>=navBox.y-1 && r.bottom<=navBox.bottom+1 && (e.disabled || e.getAttribute("aria-disabled") === "true" || e.contains(hit))};
        });
        nav.scrollLeft = 0;
        nav.querySelector(".review-workbench-nav-tabs").scrollLeft = 0;
        return { compact:meta.hasAttribute("data-compact"), source,target,author, reachable, chatTop:rect(chat).y, chatHeight:rect(chat).height, overflow:!!nav.querySelector('button[aria-label="More minimized searches"]') };
      })()`);
      if (output) {
        const capture = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(output, `review-docked-${layout}-${width}.png`),
          Buffer.from(capture.data, "base64"),
        );
      }
      assert.ok(
        Math.abs(assembly.chatTop - box.nav.y) <= 2 &&
          Math.abs(assembly.chatHeight - box.nav.height) <= 2,
        JSON.stringify(assembly),
      );
      assert.ok(
        box.nav.height <= 36 && box.file.height <= 34 && alignedFileRail(box),
        JSON.stringify(box),
      );
      assert.ok(
        Math.abs(box.visibleCodeHeight - baseline.visibleCodeHeight) <= 2 &&
          Math.abs(box.visibleRows - baseline.visibleRows) <= 1 &&
          box.visibleCodeHeight >= height * 0.65,
        JSON.stringify({ baseline, box }),
      );
      assert.ok(
        box.bodyWidth <= width + 1 && box.file.right <= width + 1,
        JSON.stringify(box),
      );
      for (const label of [
        "Conversation",
        "Commits",
        "Changes (4)",
        "Review",
        "Search",
        "Open locally",
        "MR Link",
        "Copy MR Link",
      ]) {
        assert.ok(
          assembly.reachable.some((c) => c.label === label && c.ok),
          JSON.stringify(assembly),
        );
      }
      assert.ok(
        assembly.reachable.every((c) => c.ok),
        JSON.stringify(assembly),
      );
      if (assembly.compact) {
        await clickLabel("Author and branches");
        await until(
          () =>
            evaluate(
              `!!document.querySelector('button[aria-label="Copy source branch name"]')`,
            ),
          "full branch metadata",
        );
        assert.ok(
          await evaluate(
            `document.querySelector(".review-workbench-nav-branch-full > span:first-child")?.textContent === "feat/workspace-navigation/resolver-and-package-source-mapping" && !!document.querySelector('button[aria-label="Copy target branch name"]')`,
          ),
          "compact metadata preserves branch and copy actions",
        );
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
      } else {
        assert.ok(
          assembly.source &&
            assembly.target &&
            assembly.author &&
            assembly.target.width >= assembly.target.fullWidth - 1 &&
            assembly.author.width >= assembly.author.fullWidth - 1,
          JSON.stringify(assembly),
        );
        // The source can fit in wide contexts; if constrained it is the only
        // inline label permitted to truncate before the compact popover takes over.
      }
      if (assembly.overflow) {
        await clickLabel("More minimized searches");
        await until(
          () =>
            evaluate(
              `!!document.querySelector('button[aria-label^="Restore search:"]')`,
            ),
          "overflow search restore",
        );
      }
      for (const term of ["workspace", "package"]) {
        await until(
          () =>
            evaluate(
              `!!document.querySelector('button[aria-label="Restore search: ${term}"]')`,
            ),
          `retained ${term}`,
        );
      }
      console.log(
        `${width}x${height} docked ${layout}: nav=${box.nav.height}px chat=${assembly.chatHeight}px file=${box.file.height}px code=${box.visibleCodeHeight}px visibleRows=${baseline.visibleRows}->${box.visibleRows} metadata=${assembly.compact ? "compact" : "inline"} overflow=${assembly.overflow}`,
      );
    }
  }

  // A timeout should distinguish the actual store initialization from a tab
  // selector or render failure. This browser loads only local synthetic data.
  async function waitForDocumentation(fn, description, timeout = 30000) {
    try {
      return await until(fn, description, timeout);
    } catch (error) {
      const observed = await evaluate(`(() => {
        const root = document.getElementById("root");
        const tabs = [...document.querySelectorAll("[data-work-document]")].map(el => ({
          kind: el.getAttribute("data-document-kind"),
          label: el.querySelector('button[role="tab"]')?.getAttribute("aria-label"),
          selected: el.querySelector('button[role="tab"]')?.getAttribute("aria-selected"),
        }));
        return {
          url: location.pathname + location.search,
          initialization: root?.dataset.fixtureInit ?? null,
          activeMr: root?.dataset.fixtureActiveMr ?? null,
          repository: root?.dataset.fixtureRepository ?? null,
          mrCount: root?.dataset.fixtureMrCount ?? null,
          chatReady: !!document.querySelector(".review-workbench-chat-header"),
          conversationReady: !!document.querySelector(".review-conversation-content"),
          tabs,
        };
      })()`);
      throw new Error(
        `${error.message}; observed fixture: ${JSON.stringify(observed)}`,
        { cause: error },
      );
    }
  }

  // Exact scroll ownership with Chat open: inspect the actual retained Diff
  // path (ancestors + descendants), not the independently scrollable file
  // rail or chat. This guards the old documentation double-track regression.
  for (const [layout, theme, width, height] of [
    ["vertical", "light", 1440, 1000],
    ["compact", "dark", 1024, 768],
    ["horizontal", "light", 1440, 900],
  ]) {
    const url =
      fixture + `?mode=design-diff-chat&layout=${layout}&theme=${theme}&docs=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await waitForDocumentation(
      () =>
        evaluate(
          `location.href === ${JSON.stringify(url)} && document.getElementById("root")?.dataset.fixtureInit === "ready" && !!document.querySelector(".review-workbench-chat-header") && !!document.querySelector("[data-mr-review-flow] tr[data-line]")`,
        ),
      "actual docked Diff scroll owner",
    );
    for (const [mode, follows] of [
      ["Single file", false],
      ["Continuous files", true],
    ]) {
      const option = 'button[aria-label="' + mode + '"]';
      const checked = await evaluate(
        `document.querySelector(${JSON.stringify(option)})?.getAttribute("aria-checked")==="true"`,
      );
      if (!checked) await clickLabel(mode);
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-mr-review-flow][data-follow-content="${follows}"]')?.scrollHeight - document.querySelector('[data-mr-review-flow][data-follow-content="${follows}"]')?.clientHeight > 1`,
          ),
        mode + " scroll range",
      );
      const inspect = () =>
        evaluate(`(() => {
        const flow=document.querySelector('[data-mr-review-flow][data-follow-content="${follows}"]');
        const chat=document.querySelector(".review-workbench-chat-header");
        const pane=flow.closest(".review-workbench-panes");
        const candidates=[flow,...flow.querySelectorAll("*")];
        for(let el=flow.parentElement;el && el!==pane.parentElement;el=el.parentElement)candidates.push(el);
        const owners=candidates.filter(el=>{const r=el.getBoundingClientRect();return r.width>1&&r.height>1&&el.scrollHeight-el.clientHeight>1&&/^(auto|scroll)$/.test(getComputedStyle(el).overflowY)});
        const r=flow.getBoundingClientRect();
        return {count:owners.length,self:owners[0]===flow,independent:!!chat&&!flow.contains(chat),top:flow.scrollTop,max:flow.scrollHeight-flow.clientHeight,x:r.x+r.width/2,y:r.y+r.height/2};
      })()`);
      await evaluate(
        `document.querySelector('[data-mr-review-flow][data-follow-content="${follows}"]').scrollTop=0;true`,
      );
      const before = await inspect();
      assert.equal(before.count, 1, JSON.stringify(before));
      assert.equal(before.self, true);
      assert.equal(before.independent, true);
      await send("Input.dispatchMouseEvent", {
        type: "mouseWheel",
        x: before.x,
        y: before.y,
        deltaX: 0,
        deltaY: 120,
      });
      await until(
        async () => (await inspect()).top > before.top,
        mode + " trusted wheel moved correct owner",
      );
      const after = await inspect();
      assert.equal(after.count, 1, JSON.stringify(after));
      assert.equal(after.self, true);
      evidence(
        "GE-DIF-013",
        "docked-chat-single-effective-diff-scroll-owner",
        `${layout}/${theme}/${follows ? "continuous" : "single"}`,
      );
    }
  }

  // Previous real-renderer cases intentionally toggle the persistent display
  // preference to Continuous Files. Navigation keeps the same origin and
  // localStorage; do not assume a page reload resets this user's setting.
  // Select Single File using the real control before testing its gestures.
  async function openSingleFileGestureScene(url, description) {
    await send("Page.navigate", { url });
    await waitForDocumentation(
      () =>
        evaluate(
          `location.href === ${JSON.stringify(url)} && document.getElementById("root")?.dataset.fixtureInit === "ready" && !!document.querySelector('button[aria-label="Single file"]') && !!document.querySelector("[data-mr-review-flow] tr[data-line]")`,
        ),
      description + " controls and diff",
      30000,
    );
    const modeBefore = await evaluate(
      `document.querySelector('button[aria-label="Single file"]')?.getAttribute("aria-checked")`,
    );
    assert.ok(
      modeBefore === "true" || modeBefore === "false",
      description + " selected mode",
    );
    if (modeBefore === "false") await clickLabel("Single file");
    await waitForDocumentation(
      () =>
        evaluate(
          `document.querySelector('button[aria-label="Single file"]')?.getAttribute("aria-checked") === "true" && !!document.querySelector('.review-paged-scroll[data-follow-content="false"] tr[data-line]')`,
        ),
      description + " actual Single File render",
      30000,
    );
    console.log(
      description +
        ": selected Single File (previously " +
        (modeBefore === "true" ? "Single File" : "Continuous Files") +
        ")",
    );
  }

  async function qualifyWheelLayout(layout, width, height, theme) {
    // First test the approved Balanced default, then the separately supported
    // release-on-quiet profile used by the existing armed-cue checks.
    const defaultUrl =
      fixture + `?mode=design-diff&layout=${layout}&theme=${theme}&docs=1`;
    const url = defaultUrl + "&legacy-edge=1";
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await openSingleFileGestureScene(
      defaultUrl,
      "approved default Single File gesture " + layout,
    );
    const defaultBefore = await evaluate(`(() => {
      const pane = document.querySelector(".review-paged-scroll");
      const current = pane.querySelector("[data-flow-current]");
      return {path:current.dataset.reviewFlowPath, fill:current.style.minBlockSize};
    })()`);
    assert.equal(defaultBefore.fill, "150%");
    // Verify the exact deterministic fixture neighbor, not just a changed
    // path: a batched burst must not hide a skipped intermediate file.
    assert.equal(defaultBefore.path, "src/navigation/resolve.ts");
    const expectedNext = "src/navigation/snapshot.ts";
    // Two independent actual scenes: the first proves the qualifying packet
    // alone switches exactly once, the second qualifies the same push plus
    // five synchronous tail packets before yielding to the new file render.
    // Retry only explicitly invalid delivery, always in a fresh scene.
    for (const tail of [false, true]) {
      let gesture;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (tail || attempt > 0) {
          await openSingleFileGestureScene(
            defaultUrl +
              "&gesture-phase=" +
              (tail ? "tail" : "push") +
              "&gesture-attempt=" +
              attempt,
            "host packet qualification " +
              layout +
              "/" +
              (tail ? "tail" : "push") +
              "/" +
              attempt,
          );
          const retryBefore = await evaluate(`(() => {
            const current = document.querySelector(".review-paged-scroll [data-flow-current]");
            return {path:current.dataset.reviewFlowPath, fill:current.style.minBlockSize};
          })()`);
          assert.deepEqual(retryBefore, defaultBefore);
        }
        gesture = await evaluate(`(async () => {
          const pane = document.querySelector(".review-paged-scroll");
          const frame = () => new Promise(r=>requestAnimationFrame(r));
          pane.scrollTop = pane.scrollHeight - pane.clientHeight;
          await frame(); await frame();
          await new Promise(r=>setTimeout(r,240));
          pane.scrollTop = pane.scrollHeight - pane.clientHeight;
          await frame(); await frame();
          const remaining = pane.scrollHeight-pane.clientHeight-pane.scrollTop;
          if (remaining>1) return {error:"Not at settled bottom edge", remaining};
          return (${qualifiedWheelGesture.toString()})({
            createCadence:(${createWheelPacketCadence.toString()}),
            requireHandlerSample:true,
            current:()=>pane.querySelector("[data-flow-current]")?.dataset.reviewFlowPath,
            wheel:deltaY=>{
              const event=new WheelEvent("wheel",{deltaY,bubbles:true,cancelable:true});
              const slot=Symbol.for("ge.fixture.wheel-handler-clock");
              Object.defineProperty(event,slot,{value:null,writable:true});
              let delivered;
              const observe=seen=>{if(seen===event)delivered=performance.now();};
              pane.addEventListener("wheel",observe,{capture:true});
              try {pane.dispatchEvent(event);}
              finally {pane.removeEventListener("wheel",observe,{capture:true});}
              return {before:delivered,after:performance.now(),handler:event[slot]};
            },
            expectedNext:${JSON.stringify(expectedNext)},
            tail:${JSON.stringify(tail)},
            hasCue:()=>!!document.querySelector(".review-file-edge-cue"),
            isPulling:()=>!!pane.closest(".review-paged-sheet")?.hasAttribute("data-edge-pulling"),
          });
        })()`);
        if (gesture.invalidHostStream !== true) break;
        console.log(
          "Unqualified host wheel stream; discarded scene",
          layout,
          tail ? "tail" : "push",
          attempt + 1,
          JSON.stringify(gesture),
        );
      }
      assert.equal(gesture.error, undefined, JSON.stringify(gesture));
      assert.equal(gesture.timing?.clock, "actual-handler");
      assert.ok(gesture.timing.maxDispatchMs < 40, JSON.stringify(gesture));
      assert.ok(gesture.maxGap < 40, JSON.stringify(gesture));
      assert.equal(gesture.before, defaultBefore.path);
      assert.equal(gesture.next, expectedNext);
      assert.equal(
        gesture.after,
        expectedNext,
        "remaining momentum cannot skip another file",
      );
      assert.ok(
        gesture.duration >= 100 && gesture.events >= 4,
        JSON.stringify(gesture),
      );
      assert.equal(gesture.tailPackets, tail ? 5 : 0);
      assert.equal(gesture.hidden, true);
      console.log(
        "Qualified continuous wheel stream",
        layout,
        tail ? "tail" : "push",
        JSON.stringify(gesture),
      );
    }
    return url;
  }

  // Real RemotePrView, shared Single File implementation, browser wheel
  // samples (not a claim about native macOS hardware phase detection).
  const gestureOutput = process.env.GE_FILE_EDGE_SCREENSHOT_DIR;
  if (gestureOutput) await mkdir(gestureOutput, { recursive: true });
  for (const [layout, width, height, theme] of [
    ["vertical", 1440, 1000, "light"],
    ["compact", 1024, 768, "dark"],
    ["horizontal", 1440, 900, "light"],
  ]) {
    const url = await qualifyWheelLayout(layout, width, height, theme);
    evidence(
      "GE-DIF-013",
      "balanced-default-immediate-switch-hidden-cue-short-fill",
      layout + "/" + theme,
    );
    await openSingleFileGestureScene(
      url,
      "production Single File gesture " + layout,
    );
    await until(
      () =>
        evaluate(
          `!!document.querySelector('.work-titlebar-review-chat-host button[aria-label="Expand MR chat"]')`,
        ),
      "final titlebar MR chat",
    );
    const chatChrome = await evaluate(`(() => {
      const chat=document.querySelector('.work-titlebar-review-chat-host button[aria-label="Expand MR chat"]');
      const bell=document.querySelector('[data-global-activity]');
      const a=chat.getBoundingClientRect(),b=bell.getBoundingClientRect();
      const labels=[...document.querySelectorAll('.review-workbench-nav-branch-copy')];
      return {count:document.querySelectorAll('button[aria-label="Expand MR chat"]').length,right:a.right,x:a.left,bellRight:b.right,cy:a.y+a.height/2,by:b.y+b.height/2,shortcut:!!document.querySelector('.work-titlebar-tabs button[aria-label="Keyboard shortcuts"]'),branchButtons:labels.map(e=>({text:e.textContent,title:e.title,icon:!!e.querySelector("svg")}))};
    })()`);
    assert.equal(chatChrome.count, 1);
    assert.ok(
      !chatChrome.shortcut &&
        chatChrome.x >= chatChrome.bellRight - 1 &&
        width - chatChrome.right <= 14 &&
        Math.abs(chatChrome.cy - chatChrome.by) <= 2,
      JSON.stringify(chatChrome),
    );
    assert.ok(
      chatChrome.branchButtons.every(
        (e) => !!e.text && !e.icon && e.title.includes(e.text),
      ),
      JSON.stringify(chatChrome),
    );
    const selector = ".review-paged-scroll";
    const current = () =>
      evaluate(
        `document.querySelector('${selector} [data-flow-current]')?.dataset.reviewFlowPath`,
      );
    const first = await current();
    const snapshot = await evaluate(`(() => {
      const pane = document.querySelector('${selector}');
      return {max:pane.scrollHeight-pane.clientHeight, header:pane.closest(".review-paged-sheet").querySelector("[data-review-file-header]").getBoundingClientRect().height};
    })()`);
    assert.ok(snapshot.max > 1, JSON.stringify(snapshot));
    assert.ok(snapshot.header <= 34, JSON.stringify(snapshot));
    await evaluate(`(async () => {
      const pane = document.querySelector('${selector}');
      const wheel = (deltaY) => pane.dispatchEvent(new WheelEvent("wheel", {deltaY,bubbles:true,cancelable:true}));
      const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
      pane.scrollTop = pane.scrollHeight-pane.clientHeight-20;
      wheel(130);
      pane.scrollTop = pane.scrollHeight-pane.clientHeight;
      for (const delta of [70,55,45,30,20,12,9,8,12,10,9,8,8,8]) {
        await wait(16); wheel(delta);
      }
      await wait(210);
      return true;
    })()`);
    assert.equal(await current(), first, "fling remains in current file");
    assert.equal(
      await evaluate('!!document.querySelector(".review-file-edge-cue")'),
      false,
    );

    // Keep pushing while capturing the armed cue. The timer is driven by the
    // production wheel handler; no CSS/DOM state is manufactured for the image.
    await evaluate(`(async () => {
      const pane = document.querySelector('${selector}');
      const wheel = (deltaY) => pane.dispatchEvent(new WheelEvent("wheel", {deltaY,bubbles:true,cancelable:true}));
      for (let i=0; i<16; i++) {wheel(8); await new Promise(r=>setTimeout(r,16));}
      window.edgeFixtureTicker = setInterval(()=>wheel(8), 25);
      return true;
    })()`);
    await until(
      () =>
        evaluate(
          '!!document.querySelector(".review-file-edge-cue[data-armed]")',
        ),
      "armed release cue",
    );
    assert.equal(await current(), first, "still current before release");
    const offset = await evaluate(
      '(async()=>{await new Promise(r=>requestAnimationFrame(r));await new Promise(r=>requestAnimationFrame(r));return document.querySelector(".review-paged-sheet").style.getPropertyValue("--review-edge-translation")})()',
    );
    assert.equal(offset, "0 -36px");
    if (gestureOutput) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(gestureOutput, `single-file-release-${layout}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    await evaluate("clearInterval(window.edgeFixtureTicker); true");
    await until(
      async () => (await current()) !== first,
      "release commits next file",
    );
    const next = await current();
    assert.ok(next);
    assert.equal(
      await evaluate(`document.querySelector('${selector}').scrollTop`),
      0,
    );
    // Reverse at the top after an armed previous-file push: no navigation.
    await evaluate(`(async () => {
      const pane = document.querySelector('${selector}');
      const wheel = (deltaY) => pane.dispatchEvent(new WheelEvent("wheel", {deltaY,bubbles:true,cancelable:true}));
      for (let i=0; i<16; i++) {wheel(-8); await new Promise(r=>setTimeout(r,16));}
      wheel(8);
      await new Promise(r=>setTimeout(r,210));
      return true;
    })()`);
    assert.equal(await current(), next, "armed reversal stays in file");
    assert.equal(
      await evaluate('!!document.querySelector(".review-file-edge-cue")'),
      false,
    );
    evidence(
      "GE-DIF-013",
      "browser-synthetic-wheel-fling-armed-release-and-reverse",
      layout + "/" + theme,
    );
    console.log(
      `Single File production ${layout}: fling stop, armed preview, release, reverse verified`,
    );
  }

  // Retained original tree and Opened Files in one docked sidebar, using the exact
  // synthetic request head. No fixture-only controls or DOM-edited content.
  const railOutput = process.env.GE_RAIL_POPOVER_SCREENSHOT_DIR;
  if (railOutput) await mkdir(railOutput, { recursive: true });
  for (const layout of ["vertical", "compact", "horizontal"]) {
    const url =
      fixture +
      (layout === "horizontal"
        ? "?mode=mr&layout=horizontal&rail-demo=1"
        : `?mode=design-diff&layout=${layout}&theme=${layout === "compact" ? "dark" : "light"}&docs=1&rail-demo=1`);
    await send("Emulation.setDeviceMetricsOverride", {
      width: layout === "compact" ? 1024 : 1440,
      height: layout === "compact" ? 768 : 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    const label = (name) =>
      `Array.from(document.querySelectorAll("button")).find(b=>b.getAttribute("aria-label")===${JSON.stringify(name)} && b.getClientRects().length && getComputedStyle(b).visibility==="visible")`;
    const click = async (name) => {
      await until(() => evaluate(`!!(${label(name)})`), name);
      await evaluate(`(${label(name)}).click()`);
    };
    const hover = async (name) => {
      await until(() => evaluate(`!!(${label(name)})`), name);
      const rect = await evaluate(
        `(()=>{const r=(${label(name)}).getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
      );
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...rect });
    };
    const shot = async (name) => {
      if (!railOutput) return;
      const img = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(railOutput, `${name}-${layout}.png`),
        Buffer.from(img.data, "base64"),
      );
    };
    await click("File scope: MR changes");
    await until(
      () =>
        evaluate(
          '!!Array.from(document.querySelectorAll("[data-changed-folder-count]")).find(e=>e.getClientRects().length && Number(e.textContent)>0)',
        ),
      "visible All Files changed folder count",
    );
    await click("Switch to flat list");
    for (const name of ["workspace.ts", "types.ts"]) {
      const expr = `Array.from(document.querySelectorAll('[role="treeitem"]')).find(e=>e.textContent.includes(${JSON.stringify(name)}))`;
      await until(() => evaluate(`!!(${expr})`), name, 30000);
      await evaluate(`(${expr}).click()`);
      await until(
        () =>
          evaluate(
            `Array.from(document.querySelectorAll("[data-opened-file] button[aria-current]")).some(b=>b.getAttribute("aria-label").includes(${JSON.stringify(name)}))`,
          ),
        "opened unchanged file",
        30000,
      );
    }
    const bottom = await evaluate(
      `(()=>{const tree=document.querySelector('[role="tree"]');const opened=document.querySelector('[data-opened-file]');return !!tree&&!!opened&&opened.getBoundingClientRect().top>=tree.getBoundingClientRect().bottom-1})()`,
    );
    assert.ok(bottom, "Opened Files region is below the tree");
    await shot("opened-files-bottom");
    await evaluate(
      `Boolean(window.fixtureTreeFilter=document.querySelector('input[aria-label="Filter files by path"]'))`,
    );
    await click("Collapse file list");
    await until(
      () =>
        evaluate(
          `!!(${label("Expand file list")}) && document.querySelector('[data-rail-flyout-layer="tree"]')?.getAttribute("aria-hidden")==="true"`,
        ),
      "collapsed file tree",
    );
    await delay(250);
    const before = await evaluate(
      `document.querySelector("main.review-workbench-diff, .ge-detail-row > main")?.getBoundingClientRect().x`,
    );
    await hover("Expand file list");
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-rail-flyout-layer="tree"][data-rail-flyout-visible]')`,
        ),
      "hover tree",
    );
    assert.ok(
      await evaluate(
        `window.fixtureTreeFilter===document.querySelector('input[aria-label="Filter files by path"]')`,
      ),
      "same filter node",
    );
    const after = await evaluate(
      `document.querySelector("main.review-workbench-diff, .ge-detail-row > main")?.getBoundingClientRect().x`,
    );
    assert.equal(typeof before, "number", "measure actual code pane");
    assert.equal(after, before, "hover must not move the code pane");
    await until(() => evaluate(`!!(${label("Pin file list")})`), "visible Pin");
    assert.ok(
      await evaluate(`!(${label("Collapse file list")})`),
      "the hover panel has one Pin and no duplicate collapse control",
    );
    await shot("file-tree-hover");
    assert.ok(
      await evaluate(
        `document.querySelectorAll('[data-rail-flyout-trigger]').length === 1`,
      ),
      "exactly one docked sidebar control",
    );
    assert.ok(
      await evaluate(
        `document.querySelector('.ge-sidebar-docked').getBoundingClientRect().width === 0`,
      ),
      "collapsed sidebar consumes no horizontal space",
    );
    await shot("opened-files-hover");
    await click("Close file src/navigation/types.ts");
    await until(
      () =>
        evaluate(
          `!Array.from(document.querySelectorAll('[data-opened-file] button')).some(b=>b.getAttribute("aria-label")==="Open file src/navigation/types.ts")`,
        ),
      "close preview independently",
    );
    await hover("Expand file list");
    await click("Pin file list");
    await until(
      () => evaluate('!!document.querySelector(".gd-resize-separator--quiet")'),
      "resizable pinned file panel",
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
    assert.ok(
      await evaluate(
        `(() => {const grip=document.querySelector(".gd-resize-separator--quiet");return !!grip&&getComputedStyle(grip,"::after").backgroundColor==="rgba(0, 0, 0, 0)";})()`,
      ),
      "the resting resize grip has no vertical line",
    );
    const gripPoint = await evaluate(
      `(() => {const r=document.querySelector(".gd-resize-separator--quiet").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...gripPoint,
    });
    await until(
      () =>
        evaluate(
          `getComputedStyle(document.querySelector(".gd-resize-separator--quiet"),"::after").backgroundColor!=="rgba(0, 0, 0, 0)"`,
        ),
      "resize grip becomes visible on hover",
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
    await until(
      () =>
        evaluate(
          `!document.querySelector('[data-rail-flyout-visible]') && window.fixtureTreeFilter===document.querySelector('input[aria-label="Filter files by path"]')`,
        ),
      "expanded same tree",
    );
    await shot("pinned-files");
    evidence(
      "GE-DIF-003",
      "all-files-folder-count-and-flat-tree-navigation",
      layout,
    );
    evidence(
      "GE-DIF-005",
      "unchanged-file-open-preview-and-independent-close",
      layout,
    );
    evidence(
      "GE-DIF-004",
      "retained-file-tree-hover-pin-opened-files-no-resting-line",
      layout,
    );
  }
  // Hold an actual production MR-detail read, then let that exact read settle.
  // No fixture-only skeletons or fake status/action DOM.
  const loadingOutput = process.env.GE_LOADING_SCREENSHOTS;
  if (loadingOutput) await mkdir(loadingOutput, { recursive: true });
  for (const [
    mode,
    layout,
    theme,
    section,
    width,
    height,
    white,
    collapsed,
  ] of [
    [
      "conversation",
      "vertical",
      "light",
      "conversation",
      1440,
      900,
      false,
      false,
    ],
    ["commits", "compact", "dark", "commits", 1024, 768, false, false],
    ["design-diff", "vertical", "light", "files", 1440, 900, true, false],
    ["review-center", "compact", "dark", "review", 1024, 768, false, false],
    ["design-diff", "horizontal", "light", "files", 1024, 768, false, true],
    ["detached", "horizontal", "dark", "conversation", 1024, 768, false, false],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const url =
      fixture +
      `?docs=1&loading=1&mode=${mode}&layout=${layout}&theme=${theme}${white ? "&palette=light-white" : ""}${collapsed ? "&collapsed-file-list" : ""}`;
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-review-loading-section="${section}"]') && !!document.querySelector('[data-review-loading-nav]')`,
        ),
      "actual pending review " + section,
      30000,
    );
    await delay(220);
    const readGeometry = () =>
      evaluate(`(() => {
      const nav=document.querySelector(".review-workbench-nav"); const r=nav.getBoundingClientRect();
      const pane=document.querySelector(".review-workbench-diff"); const p=pane?.getBoundingClientRect();
      return {nav:{x:r.x,y:r.y,w:r.width,h:r.height}, pane:p?{x:p.x,w:p.width}:null};
    })()`);
    const before = await readGeometry();
    const safety = await evaluate(`(() => {
      const root=document.querySelector("[data-review-loading-section]");
      const nav=document.querySelector("[data-review-loading-nav]");
      return {busy:root.closest("[aria-busy=true]")!==null, tabs:[...nav.querySelectorAll("[data-review-section]")].length, disabled:[...nav.querySelectorAll("[data-review-section]")].every(b=>b.disabled), unsafe:root.querySelectorAll("button,input,textarea,[role=button],[data-slot=badge]").length, fake:/Pipeline passed|Merge request open|Ready for review|Convert to draft/i.test(root.innerText), legacyLight:document.documentElement.dataset.theme==="light" && !document.documentElement.hasAttribute("data-white-workspace")};
    })()`);
    assert.ok(
      safety.busy &&
        safety.tabs === 4 &&
        safety.disabled &&
        safety.unsafe === 0 &&
        !safety.fake &&
        (!white || safety.legacyLight),
      "safe actual loading frame, no fake MR status/actions",
    );
    if (collapsed)
      assert.ok(
        await evaluate(
          '!!document.querySelector("[data-loading-rail-collapsed]") && !document.querySelector("[data-loading-file-rail]")',
        ),
        "collapsed loading rail takes no width",
      );
    if (loadingOutput) {
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(loadingOutput, `mr-loading-${mode}-${layout}.png`),
        Buffer.from(image.data, "base64"),
      );
    }
    await evaluate(
      'window.dispatchEvent(new Event("fixture-release-loading"))',
    );
    await until(
      () =>
        evaluate(
          '!document.querySelector("[data-review-loading-section]") && !!document.querySelector(".review-workbench-nav:not([data-review-loading-nav])")',
        ),
      "settled actual MR " + section,
      30000,
    );
    await delay(300);
    const after = await readGeometry();
    assert.ok(
      Math.abs(before.nav.y - after.nav.y) <= 1 &&
        Math.abs(before.nav.h - after.nav.h) <= 1 &&
        Math.abs(before.nav.x - after.nav.x) <= 2,
      "real toolbar remains aligned through loading",
    );
    if (section === "files" && before.pane && after.pane)
      assert.ok(
        Math.abs(before.pane.x - after.pane.x) <= 2,
        "file rail keeps code pane position",
      );
    evidence(
      "GE-APP-009",
      "real-mr-pending-no-fake-status-and-stable-toolbar",
      mode + "/" + layout,
    );
    console.log("MR loading " + mode + "/" + layout + " passed");
  }
  // Real MR Commits workspace: persistent list and right file tree scroll
  // independently. Selection opens the shared read-only overview, then exact changes.
  for (const [layout, theme, width, height] of [
    ["vertical", "light", 1440, 1000],
    ["compact", "dark", 1024, 768],
    ["horizontal", "light", 1440, 900],
  ]) {
    const url =
      fixture +
      `?mode=commits&docs=1&commit-long=1&layout=${layout}&theme=${theme}`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await waitForDocumentation(
      () =>
        evaluate(
          `location.href === ${JSON.stringify(url)} && !!document.querySelector(".ge-mr-selected-commit .ge-history-overview button[title='src/navigation/first-commit.ts']") && !!document.querySelector(".ge-mr-selected-commit[data-mr-commit-oid]")`,
        ),
      "actual Commit workspace first overview " + layout,
    );
    const measure = () =>
      evaluate(`(() => {
      const rail=document.querySelector(".ge-mr-commits-rail");
      const list=rail.querySelector('[data-mr-commit-list] [data-slot="scroll-area-viewport"]');
      const right=document.querySelector(".ge-mr-selected-commit");
      const tree=right.querySelector('[role="tree"] [data-slot="scroll-area-viewport"]');
      const r=e=>{const b=e.getBoundingClientRect();return {top:e.scrollTop,range:e.scrollHeight-e.clientHeight,x:b.x+b.width/2,y:b.y+b.height/2,edge:b.bottom};};
      if(!list||!tree||list.scrollHeight<=list.clientHeight||tree.scrollHeight<=tree.clientHeight)return null;
      return {list:r(list),tree:r(tree)};
    })()`);
    await clickLabel("Open commit changes");
    const before = await until(
      measure,
      "independently scrollable list and right file tree",
    );
    assert.ok(before.list.x < before.tree.x);
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: before.list.x,
      y: before.list.y,
      deltaX: 0,
      deltaY: 180,
    });
    const listMoved = await until(async () => {
      const v = await measure();
      return v?.list.top > before.list.top ? v : null;
    }, "commit list wheel");
    assert.equal(listMoved.tree.top, before.tree.top);
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: before.tree.x,
      y: before.tree.y,
      deltaX: 0,
      deltaY: 200,
    });
    const treeMoved = await until(async () => {
      const v = await measure();
      return v?.tree.top > before.tree.top ? v : null;
    }, "right file tree wheel");
    assert.equal(treeMoved.list.top, listMoved.list.top);
    await evaluate(
      `document.querySelector(".ge-mr-commits-rail").dataset.fixtureIdentity="persistent"; true`,
    );
    await clickLabel("Back to commit details");
    await until(
      () =>
        evaluate(
          `!!document.querySelector(".ge-mr-selected-commit .ge-history-overview")`,
        ),
      "return to same commit overview",
    );
    await clickLabel("fix: resolve unbuilt ESM package imports");
    await until(
      () =>
        evaluate(
          `document.querySelector(".ge-mr-commits-rail")?.dataset.fixtureIdentity==="persistent" && !!document.querySelector(".ge-mr-selected-commit .ge-history-overview button[title='src/navigation/second-commit.ts']") && !document.querySelector(".ge-mr-selected-commit button[title='src/navigation/first-commit.ts']") && document.querySelector(".ge-mr-selected-commit")?.dataset.mrCommitOid === "${"c".repeat(40)}"`,
        ),
      "exact commit switch retains rail",
    );
    const split = await evaluate(
      `(() => {const e=document.querySelector('[role="separator"][aria-label="Resize MR commit navigation"]');e.focus();return Number(e.getAttribute("aria-valuenow"));})()`,
    );
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    });
    await until(
      () =>
        evaluate(
          `Number(document.querySelector('[role="separator"][aria-label="Resize MR commit navigation"]').getAttribute("aria-valuenow")) > ${split}`,
        ),
      "MR commit navigation keyboard resize",
    );
    await clickLabel("Open commit changes");
    await until(
      () =>
        evaluate(
          `!!document.querySelector(".ge-mr-selected-commit [data-path='src/navigation/second-commit.ts']") && !document.querySelector(".ge-mr-commits-rail [role=tree]")`,
        ),
      "right detail exact file tree",
    );
    evidence(
      "GE-MR-008",
      "persistent-commit-rail-overview-exact-diff-two-scrolls-resize",
      layout + "/" + theme,
    );
  }
  const confirmationOutput = process.env.GE_TITLEBAR_CONFIRM_DIR;
  if (confirmationOutput) {
    await mkdir(confirmationOutput, { recursive: true });
    for (const layout of ["vertical", "compact"]) {
      for (const [mode, section, ready] of [
        [
          "conversation",
          "conversation",
          `document.querySelector(".review-conversation-content")?.innerText.includes("Added the fallback check")`,
        ],
        [
          "commits",
          "commits",
          `document.body.innerText.includes("index workspace package sources") && document.body.innerText.includes("cover internal package navigation")`,
        ],
        [
          "design-diff",
          "files",
          `!!document.querySelector(".review-workbench-diff [data-mr-review-scroller] tr[data-line]")`,
        ],
        [
          "ai-review",
          "review",
          `document.body.innerText.includes("Security audit") && document.body.innerText.includes("Ollama")`,
        ],
      ]) {
        const url =
          fixture +
          `?mode=${mode}&layout=${layout}&theme=light&docs=1` +
          (process.env.GE_REFERENCE_PALETTE
            ? `&palette=${process.env.GE_REFERENCE_PALETTE}`
            : "");
        await send("Emulation.setDeviceMetricsOverride", {
          width: 1440,
          height: 1000,
          deviceScaleFactor: 1,
          mobile: false,
        });
        await send("Page.navigate", { url });
        await waitForDocumentation(
          () =>
            evaluate(
              `location.href === ${JSON.stringify(url)} && document.fonts.status === "loaded" && document.getElementById("root")?.dataset.fixtureInit === "ready" && !!document.querySelector('.work-titlebar-workspace-host [data-review-section="${section}"][aria-pressed="true"]') && (${ready})`,
            ),
          "confirmation " + mode + " " + layout,
          30000,
        );
        await delay(250);
        const alignment = await evaluate(
          `(() => { const content=document.querySelector(".gd-desktop-content"); const rect=content.getBoundingClientRect(); const nav=document.querySelector(".work-titlebar-workspace-host .review-workbench-nav").getBoundingClientRect(); const controls=document.querySelector(".work-layout-controls"); const bar=getComputedStyle(controls.closest(".work-vertical-chrome")); const style=getComputedStyle(content); const inset=parseFloat(style.paddingInlineStart)||0; const zoom=parseFloat(style.zoom)||1; const controlRight=controls.getBoundingClientRect().right; const minLeft=controlRight+(parseFloat(bar.columnGap)||0)*(parseFloat(bar.zoom)||1); const natural=rect.left+8; return {start:natural+inset*zoom, nav:nav.left, title:document.querySelector(".work-vertical-chrome-title").textContent, inset, zoom, natural, minLeft}; })()`,
        );
        assert.ok(
          Math.abs(
            alignment.nav -
              (layout === "compact"
                ? Math.max(alignment.start, alignment.minLeft)
                : alignment.start),
          ) <= 1,
          JSON.stringify(alignment),
        );
        assert.equal(alignment.inset, 0, JSON.stringify(alignment));
        assert.ok(
          alignment.nav >= alignment.minLeft - 1,
          JSON.stringify(alignment),
        );
        assert.equal(alignment.title, "");
        await checkWorkspacePanelGap({
          evaluate,
          layout,
          selector: {
            conversation: ".review-conversation-panel",
            commits: ".ge-mr-commits-rail",
            files: ".gd-workspace-list-rail",
            review: ".review-center-card",
          }[section],
        });
        if (section === "files")
          assertSemanticDiff(assert, await evaluate(diffSemanticProbe));
        const shot = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(confirmationOutput, `mr-${section}-${layout}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
    }
  }

  const designOutput = process.env.GE_DESIGN_DIFF_SCREENSHOT_DIR;
  if (designOutput) {
    await mkdir(designOutput, { recursive: true });
    for (const layout of ["vertical", "compact"]) {
      const url =
        fixture + `?mode=design-diff&layout=${layout}&theme=light&docs=1`;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await waitForDocumentation(
        () =>
          evaluate(
            `location.href === ${JSON.stringify(url)} && document.getElementById("root")?.dataset.fixtureInit === "ready" && !!document.querySelector(".review-workbench-diff [data-mr-review-scroller] tr[data-line]") && !!document.querySelector(".ge-file-tree-filter")`,
          ),
        "production Diff with shell " + layout,
        30000,
      );
      await evaluate("document.fonts.ready.then(()=>true)");
      await delay(250);
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(designOutput, `diff-design-${layout}.png`),
        Buffer.from(shot.data, "base64"),
      );
      if (layout === "compact") {
        await clickLabel("Diff options");
        await until(
          () => evaluate('!!document.querySelector(".diff-toolbar-popup")'),
          "glass diff options",
        );
        const glass = await evaluate(
          `(() => { const e=document.querySelector(".diff-toolbar-popup"), s=getComputedStyle(e); return {background:s.backgroundColor,backdrop:s.backdropFilter,filter:s.filter,transform:s.transform,radius:s.borderRadius}})()`,
        );
        assert.equal(glass.filter, "none");
        assert.equal(glass.transform, "none");
        console.log("Glass popup: " + JSON.stringify(glass));
        const menu = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(designOutput, "diff-glass-options.png"),
          Buffer.from(menu.data, "base64"),
        );
      }
    }
  }

  // Opt-in documentation captures only after the normal geometry checks pass.
  // The real shell replaces the ordinary fixture's size-only rail. The pages
  // use synthetic local data; no forge requests or chat submissions are made.
  const docs = process.env.GE_REVIEW_DOCS_SCREENSHOT_DIR;
  if (docs) {
    await mkdir(docs, { recursive: true });
    const capture = async (name) => {
      await evaluate("document.fonts.ready.then(() => true)");
      await evaluate(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
      );
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(docs, name + ".png"),
        Buffer.from(image.data, "base64"),
      );
    };
    for (const layout of ["vertical", "compact"]) {
      const url =
        fixture + `?mode=design-diff-chat&layout=${layout}&theme=light&docs=1`;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const result = await send("Page.navigate", { url });
      assert.ok(!result.errorText, result.errorText);
      await waitForDocumentation(
        () =>
          evaluate(`location.href === ${JSON.stringify(url)} &&
          document.getElementById("root")?.dataset.fixtureInit === "ready" &&
          !!document.querySelector('[data-document-kind="repository"]') &&
          document.querySelectorAll('[data-document-kind="mr"]').length === 2 &&
          !!document.querySelector('[data-document-kind="mr"] button[aria-selected="true"][aria-label^="!42"]') &&
          !!document.querySelector(".review-workbench-chat-header")`),
        "documentation shell " + layout,
        30000,
      );
      const box = await until(
        async () => {
          const observed = await evaluate(measure);
          return observed?.diffRows > 0 && observed;
        },
        "documentation code",
        30000,
      );
      assert.ok(
        alignedFileRail(box) &&
          box.file.height <= 34 &&
          box.nav.height <= 36 &&
          box.file.right <= 1441 &&
          box.bodyWidth <= 1441 &&
          box.visibleCodeHeight >= 650 &&
          box.buttons.every((button) => button.hit),
        JSON.stringify(box),
      );
      await capture(`mr-changes-${layout}`);
      // Actual search interaction (do not select a fixture-only navigation result).
      await clickLabel("Find in review section");
      await until(
        () =>
          evaluate(
            `Array.from(document.querySelectorAll('[data-mr-scoped-find] button')).some(button => button.textContent.trim() === "Search entire MR")`,
          ),
        "review section search with global search entry",
      );
      await evaluate(
        `Array.from(document.querySelectorAll('[data-mr-scoped-find] button')).find(button => button.textContent.trim() === "Search entire MR").click()`,
      );
      await until(
        () =>
          evaluate(
            "!!document.querySelector('input[aria-label=\"Search MR changes\"]')",
          ),
        "documentation global search",
      );
      await evaluate(
        "document.querySelector('input[aria-label=\"Search MR changes\"]').focus()",
      );
      await send("Input.insertText", { text: "workspace" });
      await until(
        () =>
          evaluate(
            'document.querySelector(\'input[aria-label="Search MR changes"]\')?.value === "workspace"',
          ),
        "documentation search term",
      );
      await until(
        () =>
          evaluate(
            "!!document.querySelector('button[aria-label*=\"workspace\"]')",
          ),
        "documentation search results",
      );
      await capture(`mr-global-search-${layout}`);
      await clickLabel("Minimize search");
      await until(
        () =>
          evaluate(
            "!!document.querySelector('button[aria-label=\"Restore search: workspace\"]') && !document.querySelector('input[aria-label=\"Search MR changes\"]')",
          ),
        "documentation retained search",
      );
      await capture(`mr-minimized-search-${layout}`);
      // Exercise the real AI agent picker without selecting an agent or sending data.
      await clickLabel("Agent");
      await until(
        () =>
          evaluate(
            '!!document.querySelector(\'[role="listbox"]\') && [...document.querySelectorAll(\'[role="option"]\')].some(e => e.textContent.includes("Codex"))',
          ),
        "documentation agent picker",
      );
      await capture(`mr-chat-agent-picker-${layout}`);
    }
  }

  // A fully rendered Conversation must share one reading surface, with
  // independently bounded equal-width discussion cards. Exercise both typical
  // and compact sidebar layouts and theme variants with real fixture threads.
  for (const [layout, theme, width, height] of [
    ["vertical", "light", 1440, 1000],
    ["compact", "dark", 1024, 768],
  ]) {
    const url =
      fixture +
      `?mode=conversation&layout=${layout}&theme=${theme}&docs=1&hierarchy=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await waitForDocumentation(
      () =>
        evaluate(`location.href === ${JSON.stringify(url)} &&
        !!document.querySelector(".review-conversation-panel .conversation-description") &&
        !!document.querySelector('[data-thread-id="fixture-next-unresolved"]') &&
        !!document.querySelector('[data-thread-id="fixture-resolved-discussion"]')`),
      "Conversation thread hierarchy",
    );
    // Actual Conversation and docked chat; keep the existing resize target and
    // scroll geometry even when neither decorative line is visible.
    await clickLabel("Expand MR chat");
    await until(
      () =>
        evaluate(`(() => {
      const toggles = [...document.querySelectorAll('.ge-mr-chat-toggle')].filter(e => e.getBoundingClientRect().width > 0 && !e.closest('[inert]'));
      const e = toggles[0], css = e && getComputedStyle(e);
      return toggles.length === 1 && e.getAttribute('aria-pressed') === 'true' && e.getAttribute('aria-expanded') === 'true'
        && !document.querySelector('.ge-review-chat-panel header button[aria-label="Collapse MR chat"]')
        && css.boxShadow === 'none' && css.borderTopColor === 'rgba(0, 0, 0, 0)';
    })()`),
      "single borderless selected titlebar Chat toggle",
    );
    await clickLabel("Model and reasoning effort");
    await until(
      () =>
        evaluate(`(() => {
      const trigger = document.querySelector('.ge-review-chat-panel button[aria-label="Model and reasoning effort"]');
      const popup = [...document.querySelectorAll('[data-slot="popover-content"]')].find(p => p.textContent.includes("Model & effort"));
      return trigger?.getAttribute("aria-expanded") === "true"
        && !!popup?.querySelector('input[aria-label="Search models or enter custom ID"]')
        && popup.querySelectorAll('input[type="radio"]').length === 5;
    })()`),
      "one actual model and effort menu with independent options",
    );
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
    await until(
      () =>
        evaluate(
          `document.querySelector('.ge-review-chat-panel button[aria-label="Model and reasoning effort"]')?.getAttribute("aria-expanded") === "false"`,
        ),
      "combined menu Escape closes",
    );
    const resize = await until(
      () =>
        evaluate(`(() => {
        const el=document.querySelector('[role="separator"][aria-label="Resize MR chat"]');
        const panel=document.querySelector('.ge-review-chat-panel');
        if(!el || !panel || panel.getBoundingClientRect().width <= 0)return null;
        const b=el.getBoundingClientRect();
        return {x:b.x+b.width/2,y:b.y+b.height/2,width:b.width,value:Number(el.getAttribute('aria-valuenow'))};
      })()`),
      "real expanded MR chat resize separator",
    );
    const line = () =>
      evaluate(`(() => {
      const e=document.querySelector('[role="separator"][aria-label="Resize MR chat"]');
      const css=getComputedStyle(e,"::after");
      return {color:css.backgroundColor,width:parseFloat(css.width),hit:e.getBoundingClientRect().width,tab:e.tabIndex};
    })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 4 });
    await evaluate("document.activeElement?.blur()");
    await until(async () => {
      const v = await line();
      return v.color === "rgba(0, 0, 0, 0)" && v.hit === 8 && v.tab === 0;
    }, "idle divider is transparent while resize remains keyboard focusable");
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: resize.x,
      y: resize.y,
    });
    await until(async () => {
      const v = await line();
      return v.width === 2 && v.color !== "rgba(0, 0, 0, 0)";
    }, "resize hover affordance");
    await evaluate(
      `document.querySelector('[role="separator"][aria-label="Resize MR chat"]').focus()`,
    );
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "ArrowLeft",
      code: "ArrowLeft",
      windowsVirtualKeyCode: 37,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowLeft",
      code: "ArrowLeft",
      windowsVirtualKeyCode: 37,
    });
    await until(
      () =>
        evaluate(
          `Number(document.querySelector('[role="separator"][aria-label="Resize MR chat"]').getAttribute("aria-valuenow")) > ${resize.value}`,
        ),
      "keyboard resize changes actual width",
    );
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    });
    await until(
      () =>
        evaluate(
          `Number(document.querySelector('[role="separator"][aria-label="Resize MR chat"]').getAttribute("aria-valuenow")) === ${resize.value}`,
        ),
      "keyboard resize restores width",
    );

    const scroll = () =>
      evaluate(`(() => {
      const root=document.querySelector('.review-conversation-panel > [data-slot="scroll-area"]');
      const view=root?.querySelector(':scope > [data-slot="scroll-area-viewport"]');
      const bar=root?.querySelector(':scope > [data-slot="scroll-area-scrollbar"][data-orientation="vertical"]');
      if(!bar || !view || view.scrollHeight <= view.clientHeight)return null;
      const r=view.getBoundingClientRect(), t=getComputedStyle(bar);
      return {opacity:Number(t.opacity),events:t.pointerEvents,top:view.scrollTop,height:view.clientHeight,width:view.clientWidth,range:view.scrollHeight-view.clientHeight,x:r.x+r.width/2,y:r.y+r.height/2,position:t.position,scrolling:bar.hasAttribute("data-scrolling")};
    })()`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 4 });
    await evaluate("document.activeElement?.blur()");
    const idle = await until(async () => {
      const v = await scroll();
      return v?.opacity === 0 && v.events === "none" ? v : null;
    }, "idle overlay scrollbar");
    assert.equal(idle.position, "absolute");
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: idle.x,
      y: idle.y,
    });
    const hovered = await until(async () => {
      const v = await scroll();
      return v?.opacity === 1 && v.events === "auto" ? v : null;
    }, "hover overlay scrollbar");
    assert.equal(hovered.width, idle.width);
    assert.equal(hovered.height, idle.height);
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: idle.x,
      y: idle.y,
      deltaX: 0,
      deltaY: 200,
    });
    const moved = await until(async () => {
      const v = await scroll();
      return v?.top > idle.top ? v : null;
    }, "independent actual Conversation scrolling");
    assert.equal(moved.width, idle.width);
    assert.equal(moved.height, idle.height);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 4 });
    await until(async () => {
      const v = await scroll();
      return v?.opacity === 0 && v.events === "none";
    }, "scrollbar hides after interaction");
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });
    await until(async () => {
      const v = await scroll();
      return v?.opacity === 1 && v.events === "auto";
    }, "forced-colors scrollbar stays available");
    await send("Emulation.setEmulatedMedia", { features: [] });
    await clickLabel("Collapse MR chat");
    await until(
      () =>
        evaluate(
          `!document.querySelector('[role="separator"][aria-label="Resize MR chat"]')`,
        ),
      "chat collapse still works",
    );
    evidence(
      "GE-MR-007",
      "conversation-quiet-chat-and-overlay-scroll",
      layout + "/" + theme,
    );

    const geometry = await evaluate(`(() => {
      const surface = document.querySelector(".review-conversation-panel");
      const description = surface.querySelector(".conversation-description");
      const section = surface.querySelector(".review-workbench-discussion");
      const summary = surface.querySelector(".review-workbench-header");
      const pipeline = surface.querySelector(".review-workbench-conversation-pipeline");
      const stack = surface.querySelector(".review-workbench-conversation-stack");
      const cards = [...section.querySelectorAll("[data-discussion-card], .conversation-code-thread")];
      const box = e => { const {left,right,width} = e.getBoundingClientRect(); return {left,right,width}; };
      const css = getComputedStyle(surface);
      return { panel: box(surface), description: box(description), discussion: box(section),
        cards: cards.map(box), fill: css.backgroundColor, radius: parseFloat(css.borderTopLeftRadius),
        transparent: getComputedStyle(description).backgroundColor === "rgba(0, 0, 0, 0)",
        reviewSections: [summary, pipeline, stack, description, section].every(e => surface.contains(e)),
        railRemoved: getComputedStyle(section.querySelector("li"), "::before").display === "none",
      };
    })()`);
    assert.ok(
      geometry.reviewSections &&
        geometry.railRemoved &&
        geometry.transparent &&
        geometry.radius > 0,
      JSON.stringify(geometry),
    );
    assert.ok(
      geometry.cards.length >= 5 &&
        geometry.description.left - geometry.panel.left >= 16,
      JSON.stringify(geometry),
    );
    for (const card of geometry.cards) {
      assert.ok(
        Math.abs(card.left - geometry.description.left) <= 1 &&
          Math.abs(card.right - geometry.description.right) <= 1,
        JSON.stringify(geometry),
      );
    }
    // Expand pipeline/stack without changing the hierarchy and preserve the
    // selected member. Do not click merge, resolve, reply submit or any writes.
    await evaluate(`(() => {
      for (const selector of [".review-workbench-conversation-pipeline", ".review-workbench-conversation-stack"]) {
        const expanded = document.querySelector(selector + ' button[aria-expanded="false"]');
        expanded?.click();
      }
    })()`);
    await until(
      () =>
        evaluate(`document.querySelector(".review-workbench-conversation-pipeline").innerText.includes("Frontend tests") &&
      !!document.querySelector(".review-workbench-conversation-stack [aria-current=true]")`),
      "expanded pipeline and stack",
    );
    const out = process.env.GE_REVIEW_CONVERSATION_SCREENSHOT_DIR;
    if (out) {
      await mkdir(out, { recursive: true });
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(out, `mr-conversation-hierarchy-${layout}-${theme}.png`),
        Buffer.from(image.data, "base64"),
      );
    }
    // Collapse the first thread; jumping must expand, focus and mark it,
    // then next must skip the resolved thread and wrap back to the first.
    await evaluate(
      `document.querySelector('[data-thread-id="fixture-inline-discussion"]').click()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-thread-id="fixture-inline-discussion"]')?.getAttribute("aria-expanded") === "false"`,
        ),
      "collapsed first thread",
    );
    await evaluate(
      `document.querySelector(".conversation-scope button").click()`,
    );
    for (const id of [
      "fixture-inline-discussion",
      "fixture-next-unresolved",
      "fixture-inline-discussion",
    ]) {
      await evaluate(
        `document.querySelector(".conversation-unresolved-jump").click()`,
      );
      await until(
        () =>
          evaluate(`document.activeElement?.dataset.threadId === ${JSON.stringify(id)} &&
        document.activeElement.getAttribute("aria-expanded") === "true" &&
        !!document.activeElement.closest("[data-unresolved-jump]") &&
        document.querySelector(".conversation-scope button").getAttribute("aria-pressed")==="true"`),
        "unresolved navigation " + id,
      );
    }
    evidence(
      "GE-MR-007",
      "conversation-surface-and-unresolved-navigation",
      layout + "/" + theme,
    );
  }

  // Independent opt-in: the full production RemotePrView, not an imitation of
  // its Conversation content. Withhold capture when any required text is missing.
  const conversationDocs = process.env.GE_REVIEW_CONVERSATION_SCREENSHOT_DIR;
  if (conversationDocs) {
    await mkdir(conversationDocs, { recursive: true });
    for (const layout of ["vertical", "compact"]) {
      const url =
        fixture + `?mode=conversation&layout=${layout}&theme=light&docs=1`;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const result = await send("Page.navigate", { url });
      assert.ok(!result.errorText, result.errorText);
      await waitForDocumentation(
        () =>
          evaluate(`location.href === ${JSON.stringify(url)} &&
        document.getElementById("root")?.dataset.fixtureInit === "ready" &&
        !!document.querySelector('[data-document-kind="mr"] button[aria-selected="true"][aria-label^="!42"]') &&
        document.body.innerText.includes("Resolve package sources") &&
        document.querySelector(".review-conversation-content")?.innerText.includes("Resolve workspace packages against the source snapshot") &&
        document.querySelector(".review-conversation-content")?.innerText.includes("The workspace fallback is much clearer now.") &&
        document.querySelector(".review-conversation-content")?.innerText.includes("Added the fallback check") &&
        !!document.querySelector('[aria-label="Leave a comment"]') &&
        !document.querySelector(".review-conversation-content [role=alert]")`),
        "fully rendered production Conversation " + layout,
        30000,
      );
      const body = await evaluate("document.body.innerText");
      assert.doesNotMatch(
        body,
        /Couldn.t load|Failed to load|Could not load|Unexpected fixture command|Retry refresh/i,
      );
      await evaluate("document.fonts.ready.then(() => true)");
      await evaluate(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
      );
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(conversationDocs, `mr-conversation-${layout}.png`),
        Buffer.from(image.data, "base64"),
      );
    }
  }

  // Extra manual figures use the real MR view and the same offline read
  // contract as Conversation. Do not start an AI run or open a model catalog.
  const extraDocs = process.env.GE_REVIEW_EXTRA_DOCS_SCREENSHOT_DIR ?? docs;
  if (extraDocs) {
    await mkdir(extraDocs, { recursive: true });
    for (const [mode, filename] of [
      ["inline-discussion", "review-discussion-01543.png"],
      ["ai-review", "review-ai-pickers.png"],
    ]) {
      const url = fixture + `?mode=${mode}&layout=vertical&theme=light&docs=1`;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const result = await send("Page.navigate", { url });
      assert.ok(!result.errorText, result.errorText);
      const sceneReady =
        mode === "inline-discussion"
          ? `(() => {
            const card = document.querySelector("[data-review-inline-discussion]");
            const marker = document.querySelector('button[aria-label^="Collapse discussion on new line 13"][aria-expanded="true"]');
            const bounds = card?.getBoundingClientRect();
            return !!marker && !!card?.querySelector('button[data-thread-id="fixture-inline-discussion"][aria-expanded="true"]') &&
              card.innerText.includes("Keep this lookup on the selected workspace snapshot.") &&
              card.innerText.includes("Agreed. This also covers unbuilt internal packages.") &&
              !!bounds && bounds.height > 0 && bounds.top >= 0 && bounds.bottom <= innerHeight;
          })()`
          : `(() => {
            const panel = [...document.querySelectorAll("[data-confirm-host]")].find(el =>
              el.querySelector('[data-slot="select-trigger"]')?.textContent.includes("Ollama (local)") &&
              [...el.querySelectorAll("input")].some(input => input.value === "qwen3-coder:30b"));
            const visible = el => {
              const r = el?.getBoundingClientRect();
              return !!r && r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
            };
            const buttons = panel ? [...panel.querySelectorAll("button")] : [];
            return visible(panel?.querySelector('[data-slot="select-trigger"]')) &&
              visible([...(panel?.querySelectorAll("input") ?? [])].find(input => input.value === "qwen3-coder:30b")) &&
              buttons.some(b => b.textContent.trim() === "Review" && visible(b)) &&
              buttons.some(b => b.textContent.trim() === "Security audit" && visible(b));
          })()`;
      await waitForDocumentation(
        () =>
          evaluate(`location.href === ${JSON.stringify(url)} &&
        document.getElementById("root")?.dataset.fixtureInit === "ready" &&
        !!document.querySelector('[data-document-kind="mr"] button[aria-selected="true"][aria-label^="!42"]') &&
        !!document.querySelector('[data-review-section="${mode === "inline-discussion" ? "files" : "review"}"][aria-pressed="true"]') &&
        (${sceneReady})`),
        "fully rendered manual figure " + mode,
        30000,
      );
      const body = await evaluate("document.body.innerText");
      assert.doesNotMatch(
        body,
        /Couldn.t load|Failed to load|Could not load|Unexpected fixture command|Retry refresh/i,
      );
      await evaluate("document.fonts.ready.then(() => true)");
      await evaluate(
        "new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))",
      );
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(extraDocs, filename),
        Buffer.from(image.data, "base64"),
      );
    }
  }

  const themeShots = process.env.GE_THEME_MATRIX_DIR;
  if (themeShots) await mkdir(themeShots, { recursive: true });
  for (const layout of ["vertical", "compact"]) {
    let baseline;
    for (const palette of ["light", "mist-blue"]) {
      const url =
        fixture +
        `?mode=design-diff&layout=${layout}&docs=1&palette=${palette}`;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await waitForDocumentation(
        () =>
          evaluate(
            `location.href === ${JSON.stringify(url)} && document.documentElement?.dataset.theme === ${JSON.stringify(palette)} && !!document.querySelector(".review-workbench-nav") && !!document.querySelector(".gd-workspace-list-rail") && !!document.querySelector("[data-diff-file-path]")`,
          ),
        "MR theme " + palette,
      );
      await evaluate("document.fonts.ready.then(() => true)");
      await checkWorkspacePanelGap({
        evaluate,
        layout,
        selector: ".gd-workspace-list-rail",
      });
      const observed = await evaluate(
        neutralSurfaceProbe([
          ".work-titlebar-tabs",
          ".review-workbench-nav",
          ".gd-workspace-list-rail",
        ]),
      );
      if (!baseline) baseline = observed;
      else assert.deepEqual(observed, baseline, "MR neutral chrome " + palette);
      if (themeShots && palette === "mist-blue") {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(themeShots, `mr-changes-${layout}-${palette}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
    }
  }
  const localDocs = process.env.GE_MR_LOCAL_CHANGES_SCREENSHOT_DIR;
  if (localDocs) await mkdir(localDocs, { recursive: true });
  for (const [layout, width, height, theme] of [
    ["vertical", 1440, 1000, "light"],
    ["compact", 1440, 1000, "light"],
    ["compact", 1024, 768, "dark"],
  ]) {
    const url =
      fixture + `?mode=local-changes&layout=${layout}&theme=${theme}&docs=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(`location.href === ${JSON.stringify(url)} &&
      !!document.querySelector('section[aria-label="Local Changes"]') &&
      document.querySelector('section[aria-label="Local Changes"]').innerText.includes("Local Changes (2)")`),
      "verified MR local worktree",
      30000,
    );
    await clickLabel("Local change: src/local-only.ts");
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-mr-local-diff]')?.innerText.includes("localValue")`,
        ),
      "local working diff",
    );
    assert.ok(
      await evaluate(`(() => {
      const pane = document.querySelector('[data-mr-local-diff]');
      const row = document.querySelector('button[aria-label="Local change: src/local-only.ts"]');
      const box = pane.getBoundingClientRect();
      return row.getAttribute('aria-current') === 'true' &&
        !pane.querySelector('[data-review-thread]') &&
        box.width > 400 && box.right <= innerWidth + 1 &&
        !document.querySelector('button[data-path][aria-selected="true"]');
    })()`),
      "local and MR selection must be distinct",
    );
    // The confirmed one-button dock also retains the Local Changes section.
    await evaluate(
      "Boolean(window.fixtureLocalSection=document.querySelector('section[aria-label=\"Local Changes\"]'))",
    );
    await clickLabel("Collapse file list");
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-rail-flyout-trigger="tree"]')?.getClientRects().length > 0`,
        ),
      "single dock in local diff",
    );
    const dockPosition = await evaluate(
      `(() => { const trigger = document.querySelector('[data-rail-flyout-trigger="tree"]').getBoundingClientRect(); const local = document.querySelector('[data-mr-local-diff] [data-review-file-header]'); const label=local.firstElementChild.getBoundingClientRect(); return {x:trigger.x+trigger.width/2,y:trigger.y+trigger.height/2,clear:trigger.right<=label.left+1}; })()`,
    );
    assert.ok(
      dockPosition.clear,
      "local label must not overlap sidebar trigger",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: dockPosition.x,
      y: dockPosition.y,
    });
    await until(
      () => evaluate('!!document.querySelector("[data-rail-flyout-visible]")'),
      "local panel hover",
    );
    assert.ok(
      await evaluate(
        "window.fixtureLocalSection===document.querySelector('section[aria-label=\"Local Changes\"]')",
      ),
      "same retained local tree DOM",
    );
    await clickLabel("Pin file list");
    await until(
      () =>
        evaluate(
          '!document.querySelector("[data-rail-flyout-visible]") && !!document.querySelector("[data-mr-local-diff]")',
        ),
      "pin preserves selected local diff",
    );
    if (localDocs && theme === "light") {
      await evaluate("document.fonts.ready.then(() => true)");
      const image = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(localDocs, `mr-local-changes-${layout}.png`),
        Buffer.from(image.data, "base64"),
      );
    }
    await evaluate(
      `Array.from(document.querySelectorAll('[data-mr-local-diff] button')).find(b => b.textContent.trim() === "Staged").click()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-mr-local-diff]')?.innerText.includes("localValue = 1")`,
        ),
      "staged local diff",
    );
    await evaluate(
      `Array.from(document.querySelectorAll('[data-mr-local-diff] button')).find(b => b.textContent.trim() === "Back to MR changes").click()`,
    );
    await until(
      () =>
        evaluate(
          `!document.querySelector('[data-mr-local-diff]') && !!document.querySelector('button[data-path]')`,
        ),
      "MR code restored",
    );
    await evaluate(
      `document.querySelector('section[aria-label="Local Changes"] button[aria-expanded="true"]').click()`,
    );
    assert.ok(
      await evaluate(
        `!document.querySelector('button[aria-label="Local change: src/local-only.ts"]')`,
      ),
      "local tree collapses",
    );
  }

  // Production detached window chrome hosts the document toolbar itself,
  // not a second row beneath it. macOS reservation and native-decoration
  // variant both keep the far-right dock button reachable at minimum width.
  // Product material: all existing colors and both Apple Neutral palettes resolve
  // through the real registry. The top-level selected workspace tab is one
  // flat moving seat; MR child tabs keep their separate neutral selection.
  const materialPalettes = [
    "apple-neutral-light",
    "light",
    "warm-paper",
    "mist-blue",
    "sage",
    "soft-lavender",
    "teal",
    "indigo",
    "amber",
    "rose",
    "ink-gray",
    "apple-neutral-dark",
    "dark",
    "slate",
    "warm-graphite",
    "deep-ocean",
    "smoked-violet",
    "teal-dark",
    "indigo-dark",
    "amber-dark",
    "rose-dark",
    "ink-gray-dark",
  ];
  for (const layout of ["vertical", "compact", "horizontal"]) {
    const palettes =
      layout === "vertical"
        ? materialPalettes
        : ["apple-neutral-light", "apple-neutral-dark", "indigo", "teal-dark"];
    for (const palette of palettes) {
      const dark = materialPalettes.indexOf(palette) >= 11;
      const url =
        fixture +
        `?mode=design-diff&layout=${layout}&docs=1&theme=${dark ? "dark" : "light"}&palette=${palette}`;
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await send("Page.navigate", { url });
      await waitForDocumentation(
        () =>
          evaluate(`
        location.href===${JSON.stringify(url)} &&
        document.documentElement?.dataset.theme===${JSON.stringify(palette)} &&
        document.documentElement.hasAttribute("data-ge-bundled-glass") &&
        !!document.querySelector(".work-document-strip[data-glass-ready] > [data-glass-selection]") &&
        !!document.querySelector(".diff-tailwindcss-wrapper")`),
        "bundled material " + palette + "/" + layout,
      );
      await delay(250);
      const material = await evaluate(`(() => {
        const strip = document.querySelector(".work-document-strip");
        const seat = strip.querySelector(":scope > [data-glass-selection]");
        const tab = strip.querySelector(".work-document-pill.is-current");
        const r = seat.getBoundingClientRect(), t = tab.getBoundingClientRect(), p = strip.getBoundingClientRect();
        const s = getComputedStyle(seat), nav=getComputedStyle(document.querySelector(".review-workbench-nav"));
        const row=getComputedStyle(document.querySelector(".ge-detail-row"));
        const file=document.querySelector(".gd-workspace-list-rail").getBoundingClientRect();
        const diff=document.querySelector(".review-workbench-diff").getBoundingClientRect();
        const shell=getComputedStyle(document.querySelector(".gd-desktop-shell"));
        const hit=document.elementFromPoint(t.x+t.width/2,t.y+t.height/2);
        return {image:s.backgroundImage,shadow:s.boxShadow,border:s.borderTopWidth,
          background:s.backgroundColor,radius:parseFloat(s.borderRadius),
          same:[r.x-t.x,r.y-t.y,r.width-t.width,r.height-t.height].every(v=>Math.abs(v)<1),
          inside:r.top>=p.top&&r.bottom<=p.bottom&&r.left>=p.left&&r.right<=p.right,
          hit:!!hit&&tab.contains(hit),nav:nav.backgroundColor,row:row.backgroundColor,
          aligned:Math.abs(file.top-diff.top)<=1&&Math.abs(file.bottom-diff.bottom)<=1,
          code:diff.height>600,shell:shell.backgroundImage};
      })()`);
      assert.ok(
        material.image === "none" &&
          material.shadow === "none" &&
          material.border === "0px" &&
          material.radius > 0 &&
          material.same &&
          material.inside &&
          material.hit &&
          material.aligned &&
          material.code &&
          material.nav === "rgba(0, 0, 0, 0)" &&
          material.row === "rgba(0, 0, 0, 0)" &&
          material.shell !== "none",
        JSON.stringify({ palette, layout, material }),
      );
      evidence(
        "GE-APP-007",
        "review-bundled-flat-tab-material",
        `${layout}/${palette}`,
      );
    }
  }
  // Actual product accessibility fallback: no compositor blur, opaque selection
  // and unchanged keyboard focus, with the existing reduced-motion contract.
  await send("Page.navigate", {
    url:
      fixture +
      "?mode=design-diff&layout=vertical&docs=1&theme=light&palette=apple-neutral-light",
  });
  await waitForDocumentation(
    () =>
      evaluate(`
    document.documentElement?.dataset.theme==="apple-neutral-light" &&
    !!document.querySelector(".work-vertical-tabs[data-glass-ready] > [data-glass-selection]")
  `),
    "Apple Neutral accessibility fixture",
  );
  try {
    await send("Emulation.setEmulatedMedia", {
      features: [
        { name: "prefers-contrast", value: "more" },
        { name: "prefers-reduced-motion", value: "reduce" },
      ],
    });
    const fallback = await evaluate(`(() => {
      const rail=document.querySelector(".work-vertical-tabs");
      const s=getComputedStyle(rail), seat=getComputedStyle(rail.querySelector(":scope > [data-glass-selection]"));
      return {blur:s.backdropFilter||s.webkitBackdropFilter,seat:seat.backgroundImage};
    })()`);
    assert.deepEqual(fallback, { blur: "none", seat: "none" });
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
    const focus = await evaluate(`(() => {
      const tab=document.querySelector(".work-document-pill.is-current[role=tab], .work-document-pill.is-current [role=tab]");tab.focus();
      const s=getComputedStyle(tab);
      return tab.matches(":focus-visible")&&(s.outlineStyle!=="none"||s.boxShadow!=="none");
    })()`);
    assert.ok(focus, "active workspace tab keeps visible keyboard focus");
    await send("Emulation.setEmulatedMedia", {
      features: [
        { name: "forced-colors", value: "active" },
        { name: "prefers-reduced-motion", value: "reduce" },
      ],
    });
    const forced = await evaluate(`(() => {
      const rail=document.querySelector(".work-vertical-tabs");
      const r=getComputedStyle(rail),seat=getComputedStyle(rail.querySelector(":scope > [data-glass-selection]"));
      return {blur:r.backdropFilter||r.webkitBackdropFilter,image:seat.backgroundImage};
    })()`);
    assert.deepEqual(forced, { blur: "none", image: "none" });
    evidence(
      "GE-APP-007",
      "review-bundled-material-accessibility",
      "vertical/apple-neutral-light",
    );
  } finally {
    await send("Emulation.setEmulatedMedia", { features: [] });
  }

  const detachedShots = process.env.GE_DETACHED_REVIEW_SHOTS;
  if (detachedShots) await mkdir(detachedShots, { recursive: true });
  for (const [platform, width] of [
    ["mac", 1440],
    ["mac", 640],
    ["native", 1024],
  ]) {
    const url = fixture + "?mode=detached&docs=1&platform=" + platform;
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
          `location.href === ${JSON.stringify(url)} && !!document.querySelector('.detached-window-toolbar-host .review-workbench-nav') && document.querySelector(".review-workbench-diff [data-mr-review-scroller]")?.innerText.includes("targetSnapshot") && !document.body.innerText.includes("Unexpected fixture command")`,
        ),
      "detached toolbar and code",
    );
    await until(
      () =>
        evaluate(`(() => {
      const dock = document.querySelector('button[aria-label="Move to Main Window"]');
      if (!dock) return false;
      const r = dock.getBoundingClientRect();
      return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest("button") === dock;
    })()`),
      "detached dock pointer reachability",
    );
    const geometry = await evaluate(`(() => {
      const frame = document.querySelector('.detached-window-chrome');
      const toolbar = frame.querySelector(".review-workbench-nav");
      const dock = frame.querySelector('button[aria-label="Move to Main Window"]');
      const chat = frame.querySelector('.detached-window-review-chat-host button[aria-label="Expand MR chat"]');
      const drag = frame.querySelector('.detached-window-drag-region');
      const reserve = frame.querySelector('.detached-window-native-reservation');
      const code = document.querySelector(".review-workbench-diff [data-mr-review-scroller]");
      const a=frame.getBoundingClientRect(), b=toolbar.getBoundingClientRect(),
        c=dock.getBoundingClientRect(), d=drag.getBoundingClientRect(),
        e=reserve.getBoundingClientRect(), f=code.getBoundingClientRect();
      return { header:a.height, toolbar:b.height, toolbarY:b.y, dockY:c.y, dockRight:c.right, chatRight:chat?.getBoundingClientRect().right, chatLeft:chat?.getBoundingClientRect().left,
        dragWidth:d.width, reserveWidth:e.width, codeTop:f.y, scroll:document.documentElement.scrollWidth,
        codeHeight:f.height, dockReachable:document.elementFromPoint(c.x+c.width/2,c.y+c.height/2)?.closest("button")===dock };
    })()`);
    assert.ok(
      geometry.header <= 40 &&
        geometry.toolbar <= 38 &&
        geometry.toolbarY < 8 &&
        geometry.dockY < 12 &&
        geometry.dockRight <= width + 1 &&
        geometry.chatLeft >= geometry.dockRight - 1 &&
        geometry.chatRight <= width + 1 &&
        width - geometry.chatRight <= 12 &&
        geometry.dockReachable &&
        geometry.dragWidth >= 14 &&
        geometry.reserveWidth === (platform === "mac" ? 76 : 0) &&
        geometry.codeTop < 128 &&
        geometry.codeHeight > 600 &&
        geometry.scroll <= width + 1,
      JSON.stringify({ platform, width, geometry }),
    );
    if (detachedShots && width === 1440) {
      await evaluate("document.fonts.ready.then(() => true)");
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(detachedShots, "detached-review.png"),
        Buffer.from(shot.data, "base64"),
      );
    }
    await evaluate(
      `document.querySelector('button[aria-label="Move to Main Window"]').click()`,
    );
    await until(
      () =>
        evaluate("document.documentElement?.dataset.fixtureDocked === 'true'"),
      "dock action",
    );
    console.log("Detached review", platform, width, geometry);
  }
  console.log(
    "Review and shared diff geometry and pointer reachability passed.",
  );
} catch (error) {
  if (error !== wheelClockOnlyComplete) throw error;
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
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 3,
    retryDelay: 150,
  });
}
