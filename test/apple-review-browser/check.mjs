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
import { contrastProbe, verifyGlassMove } from "../glass-motion-probe.mjs";
import {
  assertSemanticDiff,
  assertThemeGeometry,
  BASE_THEME_MATRIX,
  DARK_MATRIX,
  diffSemanticProbe,
  FULL_THEME_MATRIX,
  neutralSurfaceProbe,
  themeGeometryProbe,
} from "../theme-surface-probe.mjs";
import { verifyRailRetention } from "./rail-retention-journey.mjs";
import { verifyInventoryReveal } from "./inventory-reveal-journey.mjs";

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
  ".png": "image/png",
};
try {
  if (process.env.GE_REVIEW_REUSE === "1") {
    assert.ok(savedDist, "GE_REVIEW_REUSE needs GE_REVIEW_FIXTURE_DIST");
    await readFile(path.join(dist, "test/apple-review-browser/fixture.html"));
  } else {
    await build({
      base: "./",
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

  for (const [layout, theme, width] of [
    ["vertical", "light", 1440],
    ["compact", "dark", 1024],
    ["horizontal", "dark", 1440],
  ]) {
    const url =
      fixture +
      `?docs=1&mode=conversation&layout=${layout}&theme=${theme}&image-demo=1`;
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
    const img = `document.querySelector('[aria-label="Description"] img[alt="Synthetic large image"]')`;
    const geometry = await until(
      () =>
        evaluate(
          `(() => {const e=${img};if(!e||!e.complete||e.naturalWidth!==1600||!e.hasAttribute("data-lightbox"))return null;const r=e.getBoundingClientRect(),p=e.closest('[aria-label="Description"]').getBoundingClientRect();return {w:r.width,h:r.height,nw:e.naturalWidth,nh:e.naturalHeight,pw:p.width}})()`,
        ),
      "loaded intrinsic large image " + layout,
    );
    assert.equal(geometry.nh, 900);
    assert.ok(
      geometry.w > 0 &&
        geometry.h > 0 &&
        geometry.w <= geometry.pw &&
        geometry.w <= 672.5 &&
        geometry.h <= 288.5,
    );
    assert.ok(Math.abs(geometry.w / geometry.h - 1600 / 900) < 0.02);
    // Real pointer and keyboard interaction; no forced DOM/viewer state.
    await evaluate(`${img}.scrollIntoView({block:"center",inline:"center"})`);
    const point = await until(
      () =>
        evaluate(
          `(() => {const e=${img},r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return e.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "visible image hit target",
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...point,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...point,
    });
    const viewer = `document.querySelector('[role="dialog"][data-open] img[alt="Synthetic large image"]')`;
    const fit = await until(
      () =>
        evaluate(
          `(() => {const i=${viewer};if(!i||i.naturalWidth!==1600)return null;const r=i.getBoundingClientRect(),p=i.closest('[role="dialog"]').getBoundingClientRect();return {w:r.width,h:r.height,pw:p.width,ph:p.height,text:i.closest('[role="dialog"]').innerText}})()`,
        ),
      "actual viewer fit " + layout,
    );
    assert.ok(
      fit.w <= fit.pw + 1 &&
        fit.h < fit.ph &&
        fit.w > geometry.w &&
        fit.h > geometry.h &&
        fit.text.includes("1600 × 900"),
    );
    assert.ok(Math.abs(fit.w / fit.h - 1600 / 900) < 0.02);
    const zoomPoint = await until(
      () =>
        evaluate(
          `(() => {const i=${viewer};const r=i.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return i.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "viewer zoom hit target",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...zoomPoint,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...zoomPoint,
    });
    await until(
      () =>
        evaluate(
          `(() => {const i=${viewer},r=i?.getBoundingClientRect();return r&&Math.abs(r.width-1600)<1&&Math.abs(r.height-900)<1})()`,
        ),
      "viewer actual 100 percent",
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
          `!${viewer} && !!${img} && ${img}.getBoundingClientRect().height>0`,
        ),
      "close viewer returns to inline image",
    );
    evidence(
      "GE-MR-007",
      "actual-large-conversation-image-aspect-fit-100-percent-and-return",
      layout + "/" + theme,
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
    evidence(
      "GE-APP-007",
      "mr-real-tab-glass-transitions",
      layout + "/" + theme,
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
  const clickLabel = async (label) => {
    const selector = `button[aria-label=${JSON.stringify(label)}]`;
    await until(
      () => evaluate(`!!document.querySelector(${JSON.stringify(selector)})`),
      label,
    );
    await evaluate(
      `(() => { const control = document.querySelector(${JSON.stringify(selector)}); control.scrollIntoView({block:"nearest",inline:"nearest"}); control.click(); })()`,
    );
  };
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

  // Real RemotePrView, shared Single File implementation, browser wheel
  // samples (not a claim about native macOS hardware phase detection).
  const gestureOutput = process.env.GE_FILE_EDGE_SCREENSHOT_DIR;
  if (gestureOutput) await mkdir(gestureOutput, { recursive: true });
  for (const [layout, width, height, theme] of [
    ["vertical", 1440, 1000, "light"],
    ["compact", 1024, 768, "dark"],
    ["horizontal", 1440, 900, "light"],
  ]) {
    const url =
      fixture + `?mode=design-diff&layout=${layout}&theme=${theme}&docs=1`;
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
          `location.href === ${JSON.stringify(url)} && document.getElementById("root")?.dataset.fixtureInit === "ready" && !!document.querySelector(".review-paged-scroll tr[data-line]")`,
        ),
      "production Single File gesture " + layout,
      30000,
    );
    const selector = ".review-paged-scroll";
    const current = () =>
      evaluate(
        `document.querySelector('${selector} [data-flow-current]')?.dataset.reviewFlowPath`,
      );
    const first = await current();
    const fixtureOrder = [
      "src/navigation/resolve.ts",
      "src/navigation/snapshot.ts",
      "src/components/FileHeader.tsx",
      "README.md",
    ];
    const firstIndex = fixtureOrder.indexOf(first);
    assert.ok(firstIndex >= 0 && firstIndex < fixtureOrder.length - 1, first);
    const exactNeighbor = fixtureOrder[firstIndex + 1];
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

    // A deliberately short new outward push must rebound and never advance.
    await evaluate(`(async () => {
      const pane = document.querySelector('${selector}');
      for(let i=0;i<3;i++){pane.dispatchEvent(new WheelEvent("wheel",{deltaY:8,bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,20));}
      await new Promise(r=>setTimeout(r,220));
      return true;
    })()`);
    assert.equal(await current(), first, "early release remains in exact file");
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
      'document.querySelector(".review-paged-sheet").style.getPropertyValue("--review-edge-translation")',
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
    assert.equal(
      next,
      exactNeighbor,
      "release advances exactly one adjacent fixture file",
    );
    await delay(360);
    assert.equal(
      await current(),
      exactNeighbor,
      "quiet period cannot advance twice",
    );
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
    // After reversal settled a fresh deliberate upward push must return
    // exactly one adjacent file and land at the prior file's bottom.
    await evaluate(`(async () => {
      const pane = document.querySelector('${selector}');
      const wheel = deltaY => pane.dispatchEvent(new WheelEvent("wheel",{deltaY,bubbles:true,cancelable:true}));
      pane.scrollTop = 0;
      for(let i=0;i<16;i++){wheel(-8);await new Promise(r=>setTimeout(r,16));}
      await new Promise(r=>setTimeout(r,360));
      return true;
    })()`);
    await until(
      async () => (await current()) === first,
      "exact previous file release",
    );
    await delay(250);
    assert.equal(await current(), first, "upward release advances only once");
    assert.ok(
      await evaluate(
        `(() => {const pane=document.querySelector('${selector}');return Math.abs(pane.scrollHeight-pane.clientHeight-pane.scrollTop)<=2})()`,
      ),
      "previous file lands at its bottom",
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
    await until(
      () => evaluate(`!!(${label("Pin file list")})`),
      "visible pin before Escape",
    );
    await evaluate(`(${label("Pin file list")}).focus()`);
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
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
          `!document.querySelector('[data-rail-flyout-visible]') && document.activeElement===${label("Expand file list")}`,
        ),
      "MR file tree Escape restores its exact trigger",
    );
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1, y: 1 });
    await hover("Expand file list");
    const pinPoint = await until(
      () =>
        evaluate(
          `(()=>{const b=${label("Pin file list")};if(!b)return null;const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return b.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
        ),
      "real Pin hit target",
    );
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      clickCount: 1,
      ...pinPoint,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...pinPoint,
    });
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
      "GE-APP-005",
      "review-file-tree-hover-escape-focus-pin-retained-panel",
      layout,
    );
    evidence(
      "GE-DIF-004",
      "retained-file-tree-hover-pin-opened-files-no-resting-line",
      layout,
    );
  }
  // Real filtered scroll state + selection + actual width drag across
  // collapse/hover/pin. The existing companion journey proves Opened Files.
  for (const [layout, width, height, theme] of [
    ["vertical", 1440, 900, "light"],
    ["compact", 1024, 768, "dark"],
    ["horizontal", 1440, 900, "light"],
  ]) {
    await verifyRailRetention({
      evaluate,
      send,
      until,
      fixture,
      layout,
      width,
      height,
      theme,
    });
    evidence(
      "GE-DIF-004",
      "actual-filter-selection-scroll-and-pointer-width-retained-across-hover-pin",
      layout,
    );
  }
  // Exact recursive All Files counts, default closed folders, real filter
  // and explicit reveal of only the immutable opened source's ancestors.
  for (const [layout, width, height, theme] of [
    ["vertical", 1440, 900, "light"],
    ["compact", 1024, 768, "dark"],
    ["horizontal", 1440, 900, "light"],
  ]) {
    await verifyInventoryReveal({
      evaluate,
      send,
      until,
      fixture,
      layout,
      width,
      height,
      theme,
    });
    evidence(
      "GE-DIF-003",
      "actual-recursive-count-default-collapse-filter-and-exact-source-ancestor-reveal",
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
      return {busy:root.closest("[aria-busy=true]")!==null, tabs:[...nav.querySelectorAll("[data-review-section]")].length, disabled:[...nav.querySelectorAll("[data-review-section]")].every(b=>b.disabled), unsafe:root.querySelectorAll("button,input,textarea,[role=button],[data-slot=badge]").length, fake:/Pipeline passed|Merge request open|Ready for review|Convert to draft/i.test(root.innerText), white:document.documentElement.hasAttribute("data-white-workspace")};
    })()`);
    assert.ok(
      safety.busy &&
        safety.tabs === 4 &&
        safety.disabled &&
        safety.unsafe === 0 &&
        !safety.fake &&
        (!white || safety.white),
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
          `(() => { const content=document.querySelector(".gd-desktop-content").getBoundingClientRect(); const nav=document.querySelector(".work-titlebar-workspace-host .review-workbench-nav").getBoundingClientRect(); return {start:content.left+8, nav:nav.left, title:document.querySelector(".work-vertical-chrome-title").textContent}; })()`,
        );
        assert.ok(
          Math.abs(alignment.start - alignment.nav) <= 1,
          JSON.stringify(alignment),
        );
        assert.equal(alignment.title, "");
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
    const baselines = new Map();
    for (const palette of layout === "compact"
      ? FULL_THEME_MATRIX
      : BASE_THEME_MATRIX) {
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
      const selectors = [
        ".work-titlebar-tabs",
        ".review-workbench-nav",
        ".gd-workspace-list-rail",
      ];
      const observed = await evaluate(neutralSurfaceProbe(selectors));
      const scheme = DARK_MATRIX.includes(palette) ? "dark" : "light";
      if (!baselines.has(scheme)) baselines.set(scheme, observed);
      else if (palette !== "slate")
        assert.deepEqual(
          observed,
          baselines.get(scheme),
          "MR neutral chrome " + palette,
        );
      assertThemeGeometry(
        assert,
        await evaluate(themeGeometryProbe(selectors, palette)),
        palette,
      );
      const contrast = await until(
        () => evaluate(contrastProbe),
        "actual MR workspace contrast " + palette,
      );
      assert.ok(
        contrast.active >= 4.5 &&
          contrast.moving >= 4.5 &&
          contrast.idle >= 4.5,
        JSON.stringify(contrast),
      );
      assertSemanticDiff(assert, await evaluate(diffSemanticProbe));
      evidence(
        "GE-APP-007",
        "mr-rendered-theme-neutral-contrast-diff-geometry",
        layout + "/" + palette,
      );
      if (themeShots && palette === "light-white") {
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
    const remotePath = "src/navigation/resolve.ts";
    const remoteSelector = 'button[data-path="' + remotePath + '"]';
    await until(
      () =>
        evaluate(`!!document.querySelector(${JSON.stringify(remoteSelector)})`),
      "exact remote MR file available",
    );
    await evaluate(
      `document.querySelector(${JSON.stringify(remoteSelector)}).click()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(remoteSelector)})?.getAttribute("aria-selected")==="true" && document.querySelector("[data-mr-review-scroller]")?.innerText.includes("targetSnapshot")`,
        ),
      "exact remote snapshot before local navigation",
    );
    await clickLabel("Local change: src/local-only.ts");
    await until(
      () =>
        evaluate(
          `document.querySelector('[data-mr-local-diff]')?.innerText.includes("localValue = 2")`,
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
          `!document.querySelector('[data-mr-local-diff]') && document.querySelector(${JSON.stringify(remoteSelector)})?.getAttribute("aria-selected")==="true" && document.querySelector("[data-mr-review-scroller]")?.innerText.includes("targetSnapshot") && !document.querySelector("[data-mr-review-scroller]")?.innerText.includes("localValue")`,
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
    const trace = await evaluate(
      'JSON.parse(document.documentElement.dataset.fixtureLocalReads??"[]")',
    );
    const diffs = trace.filter((x) => x.command === "git_diff_file");
    assert.ok(
      diffs.some((x) => x.staged === false) &&
        diffs.some((x) => x.staged === true),
    );
    assert.ok(
      diffs.every(
        (x) =>
          x.repoPath === "/fixture/project/.worktrees/local-review" &&
          x.filePath === "src/local-only.ts",
      ),
    );
    assert.ok(
      trace
        .filter((x) => x.command === "git_worktree_list_user")
        .every((x) => x.prune === false),
    );
    assert.equal(
      await evaluate(
        "document.documentElement.dataset.fixtureLocalAssociation",
      ),
      "matched",
    );
    evidence(
      "GE-MR-006",
      "exact-local-staged-unstaged-remote-diff-isolation",
      layout + "/" + theme,
    );
  }

  // Negative and stale-association journeys wait for the actual production
  // discovery query's outcome; no-match is not inferred from a blank loader.
  for (const [mode, expected] of [
    ["missing", "missing"],
    ["wrong-host", "missing"],
    ["ambiguous", "ambiguous"],
    ["unique", "matched"],
  ]) {
    const url =
      fixture +
      "?mode=local-changes&layout=vertical&theme=light&docs=1&local-association=" +
      mode;
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    const remote = 'button[data-path="src/navigation/resolve.ts"]';
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && document.documentElement?.dataset.fixtureLocalAssociation===${JSON.stringify(expected)} && !!document.querySelector(${JSON.stringify(remote)})`,
        ),
      "actual settled local association " + mode,
      30000,
    );
    await evaluate(`document.querySelector(${JSON.stringify(remote)}).click()`);
    await until(
      () =>
        evaluate(
          `document.querySelector(${JSON.stringify(remote)})?.getAttribute("aria-selected")==="true" && document.querySelector("[data-mr-review-scroller]")?.innerText.includes("targetSnapshot")`,
        ),
      "remote unchanged " + mode,
    );
    if (mode === "unique") {
      await until(
        () =>
          evaluate(
            `!!document.querySelector('section[aria-label="Local Changes"]')`,
          ),
        "real matched local tree",
      );
      await clickLabel("Local change: src/local-only.ts");
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-mr-local-diff]')?.innerText.includes("localValue = 2")`,
          ),
        "real local selection before branch switch",
      );
      await evaluate(
        'window.dispatchEvent(new Event("fixture-local-branch-changed"))',
      );
      await until(
        () =>
          evaluate(
            `JSON.parse(document.documentElement.dataset.fixtureLocalReads??"[]").some(x=>x.command==="git_status"&&x.switched===true) && !document.querySelector('section[aria-label="Local Changes"]') && !document.querySelector('[data-mr-local-diff]') && document.querySelector(${JSON.stringify(remote)})?.getAttribute("aria-selected")==="true" && document.querySelector("[data-mr-review-scroller]")?.innerText.includes("targetSnapshot")`,
          ),
        "actual polling invalidates stale linked checkout and restores remote exact selection",
        20000,
      );
      evidence(
        "GE-MR-006",
        "local-association-refuses-missing-ambiguous-stale",
        "branch-switched",
      );
    } else {
      const trace = await evaluate(
        'JSON.parse(document.documentElement.dataset.fixtureLocalReads??"[]")',
      );
      assert.ok(!trace.some((x) => x.command === "git_diff_file"));
      assert.ok(
        await evaluate(
          `!document.querySelector('section[aria-label="Local Changes"]') && !document.querySelector('[data-mr-local-diff]') && !document.querySelector("[data-mr-review-scroller]")?.innerText.includes("localValue")`,
        ),
      );
      if (mode === "ambiguous")
        assert.deepEqual(
          [
            ...new Set(
              trace
                .filter((x) => x.command === "git_status")
                .map((x) => x.repoPath),
            ),
          ].sort(),
          [
            "/fixture/project-copy/.worktrees/local-review",
            "/fixture/project/.worktrees/local-review",
          ].sort(),
        );
      if (mode === "wrong-host")
        assert.ok(
          trace.some((x) => x.command === "repo_origin_path") &&
            !trace.some((x) => x.command === "git_worktree_list_user"),
        );
      if (mode === "missing")
        assert.ok(
          trace.some((x) => x.command === "git_worktree_list_user") &&
            !trace.some((x) => x.command === "git_status"),
        );
      evidence(
        "GE-MR-006",
        "local-association-refuses-missing-ambiguous-stale",
        mode,
      );
    }
  }

  // Production detached window chrome hosts the document toolbar itself,
  // not a second row beneath it. macOS reservation and native-decoration
  // variant both keep the far-right dock button reachable at minimum width.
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
      const drag = frame.querySelector('.detached-window-drag-region');
      const reserve = frame.querySelector('.detached-window-native-reservation');
      const code = document.querySelector(".review-workbench-diff [data-mr-review-scroller]");
      const a=frame.getBoundingClientRect(), b=toolbar.getBoundingClientRect(),
        c=dock.getBoundingClientRect(), d=drag.getBoundingClientRect(),
        e=reserve.getBoundingClientRect(), f=code.getBoundingClientRect();
      return { header:a.height, toolbar:b.height, toolbarY:b.y, dockY:c.y, dockRight:c.right,
        dragWidth:d.width, reserveWidth:e.width, codeTop:f.y, scroll:document.documentElement.scrollWidth,
        codeHeight:f.height, dockReachable:document.elementFromPoint(c.x+c.width/2,c.y+c.height/2)?.closest("button")===dock };
    })()`);
    assert.ok(
      geometry.header <= 40 &&
        geometry.toolbar <= 38 &&
        geometry.toolbarY < 8 &&
        geometry.dockY < 12 &&
        geometry.dockRight <= width + 1 &&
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
        evaluate("document.documentElement.dataset.fixtureDocked === 'true'"),
      "dock action",
    );
    console.log("Detached review", platform, width, geometry);
  }
  console.log(
    "Review and shared diff geometry and pointer reachability passed.",
  );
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
