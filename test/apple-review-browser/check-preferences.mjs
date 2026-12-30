// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";
import {
  chromeTreeRss,
  metricMap,
  summarizeLayout,
} from "../../scripts/e2e-performance-metrics.mjs";
import {
  createMarkdownQuietWindow,
  exactQuietGeometry,
} from "./markdown-quiet.mjs";

// Explicit focused developer/diagnostic route only, never a formal full
// geometry receipt. The normal no-option workflow still executes every test.
const diagnosticHorizontalOnly =
  process.argv.length === 3 &&
  process.argv[2] === "--diagnostic-horizontal-markdown";
assert.ok(
  process.argv.length === 2 || diagnosticHorizontalOnly,
  "Unknown review geometry option",
);
assert.ok(
  !diagnosticHorizontalOnly || !process.env.GE_REVIEW_PERF_OUTPUT,
  "Diagnostic and performance modes are distinct",
);
// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log(
    (diagnosticHorizontalOnly
      ? "GE_RENDERER_DIAGNOSTIC "
      : "GE_RENDERER_CHECK ") +
      JSON.stringify({
        id,
        check,
        variant,
        ...(diagnosticHorizontalOnly
          ? { diagnosticOnly: true, formalAdmission: false }
          : {}),
      }),
  );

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

  async function clickText(selector, side) {
    const point = await evaluate(`(() => {
      const regions=[...document.querySelectorAll(${JSON.stringify(selector)})].filter(el=>el.getBoundingClientRect().height>0);
      for(const region of regions){
        const walker=document.createTreeWalker(region,NodeFilter.SHOW_TEXT);
        for(let text=walker.nextNode();text;text=walker.nextNode()){
          if(text.length<3||text.parentElement.closest('button,a,svg'))continue;
          const range=document.createRange();range.setStart(text,1);range.setEnd(text,2);
          const rect=range.getBoundingClientRect();
          if(rect.height&&rect.top>70&&rect.bottom<innerHeight-5){
            const x=rect.left+rect.width/2,y=rect.top+rect.height/2;
            if(region.contains(document.elementFromPoint(x,y)))return {x,y};
          }
        }
      }return {missing:true,regions:regions.length,markdown:[...document.querySelectorAll('[data-flow-current=true] [data-markdown-change]')].map(el=>({side:el.dataset.markdownTextRegion,html:el.outerHTML.slice(0,400),rect:el.getBoundingClientRect().toJSON()})),rows:[...document.querySelectorAll('[data-flow-current=true] tr[data-line]')].slice(10,14).map(el=>el.outerHTML.slice(0,1500))};
    })()`);
    assert.ok(
      point && !point.missing,
      "visible glyph on " + side + " " + JSON.stringify(point),
    );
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
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-flow-current="true"] [data-rendered-text-caret]:not([hidden])')`,
        ),
      "real caret at " + side,
    );
    const read = () =>
      evaluate(`(() => {
      const s=getSelection(), e=s.focusNode?.parentElement;
      return {side:e?.closest('.diff-line-old-content')?'old':e?.closest('.diff-line-new-content')?'new':e?.closest('[data-markdown-text-region]')?.dataset.markdownTextRegion,offset:s.focusOffset,collapsed:s.isCollapsed,text:s.toString()};
    })()`);
    assert.equal((await read()).side, side);
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "ArrowRight",
      code: "ArrowRight",
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowRight",
      code: "ArrowRight",
    });
    assert.equal((await read()).side, side);
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "ArrowRight",
      code: "ArrowRight",
      modifiers: 8,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowRight",
      code: "ArrowRight",
      modifiers: 8,
    });
    const selected = await read();
    assert.equal(selected.side, side);
    assert.equal(selected.collapsed, false, JSON.stringify(selected));
    assert.ok(selected.text.length);
    await send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "ArrowRight",
      code: "ArrowRight",
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "ArrowRight",
      code: "ArrowRight",
    });
  }
  const output = process.env.GE_REVIEW_PREFS_SCREENSHOT_DIR;
  if (output) await mkdir(output, { recursive: true });
  for (const [layout, width, height, theme] of diagnosticHorizontalOnly
    ? []
    : [
        ["vertical", 1440, 1000, "light"],
        ["compact", 1024, 768, "dark"],
        ["horizontal", 1440, 900, "light"],
      ]) {
    const url =
      fixture +
      `?mode=design-diff&layout=${layout}&theme=${theme}&docs=1&prefs-demo=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!document.querySelector('button[aria-label="Full file"]') && !!document.querySelector('tr[data-line]')`,
        ),
      "real MR controls",
      30000,
    );
    await evaluate(`(() => {
      document.querySelector('button[aria-label="Continuous files"]').click();
      return true;
    })()`);
    await until(
      () =>
        evaluate(
          `!!document.querySelector('.review-continuous-flow[data-follow-content="true"]')`,
        ),
      "continuous mode",
    );
    await evaluate(
      `(() => {document.querySelector('button[aria-label="Full file"]').click();return true})()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('button[aria-label="Full file"]')?.getAttribute("aria-pressed")==="true" && !!document.querySelector('[data-review-full-file-slot] tr[data-line]')`,
        ),
      "full comparison",
    );
    const count = await evaluate(
      `({reads:Number(document.documentElement.dataset.preferenceReads),mounted:document.querySelectorAll('[data-review-flow-body="true"]').length,total:document.querySelectorAll('[data-review-flow-path]').length})`,
    );
    assert.ok(count.total >= 100, JSON.stringify(count));
    assert.ok(count.mounted <= 10, JSON.stringify(count));
    assert.ok(count.reads <= 10, JSON.stringify(count));
    if (output) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(output, `review-full-preference-${layout}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    if (layout !== "compact") {
      for (const side of ["old", "new"]) {
        for (const changed of [true, false]) {
          const cell = `[data-flow-current="true"] tr[data-line] .diff-line-${side}-content${changed ? ":has([data-operator])" : ":not(:has([data-operator]))"}`;
          await clickText(
            `${cell} .diff-line-content-raw, ${cell} .diff-line-syntax-raw`,
            side,
          );
        }
      }
    }
    // Stress the explicit tree jump before the new Markdown body and nearby
    // comparisons settle, not just the later distant wheel.
    await send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await evaluate(`(() => {
      document.activeElement.blur();
      const row = document.querySelector('button[data-path="README.md"]');
      if(row) row.click();
      else {
        const filter=document.querySelector('input[aria-label="Filter files by path"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(filter,"README.md");
        filter.dispatchEvent(new Event("input",{bubbles:true}));
      }
      return true;
    })()`);
    await until(
      () =>
        evaluate(`!!document.querySelector('button[data-path="README.md"]')`),
      "README tree row",
    );
    await evaluate(
      `document.querySelector('button[data-path="README.md"]').click()`,
    );
    await until(
      () =>
        evaluate(
          `(() => {
            const card=document.querySelector('[data-flow-current="true"]');
            const host=document.querySelector('[data-mr-review-flow]');
            const r=card?.querySelector('[data-markdown-change]')?.getBoundingClientRect();
            return card?.dataset.reviewFlowPath==="README.md" && r&&r.top>70&&r.bottom<innerHeight-5 &&
              Math.abs(card.getBoundingClientRect().top-host.getBoundingClientRect().top)<15 &&
              !host.querySelector('[data-review-file-loading]');
          })()`,
        ),
      "default rendered Markdown Diff visible after tree jump",
      5000,
    ).catch(async (error) => {
      const details = await evaluate(`(() => {
        const card=document.querySelector('[data-flow-current="true"]');
        const host=document.querySelector('[data-mr-review-flow]');
        const row=card?.querySelector('[data-markdown-change]')?.getBoundingClientRect();
        return {path:card?.dataset.reviewFlowPath,top:card?.getBoundingClientRect().top-host?.getBoundingClientRect().top,scrollTop:host?.scrollTop,loading:!!host?.querySelector('[data-review-file-loading]'),row:row?{top:row.top,bottom:row.bottom}:null,windowHeight:innerHeight};
      })()`);
      throw new Error(
        error.message + " " + JSON.stringify({ layout, details }),
        { cause: error },
      );
    });
    // The production jump uses a brief easing/realignment. Wait for physical
    // geometry to stabilize before delivering the OS-level pointer click.
    // Once the header has first landed, lazy neighboring bodies may grow
    // or remount. Sample the same visible comparison through that settling
    // interval, without accepting a momentary jump away and back.
    for (let sample = 0; sample < 6; sample++) {
      await delay(50);
      const anchor = await evaluate(`(() => {
        const card=document.querySelector('[data-flow-current="true"]');
        const host=document.querySelector('[data-mr-review-flow]');
        const r=card?.querySelector('[data-markdown-change]')?.getBoundingClientRect();
        return {path:card?.dataset.reviewFlowPath, top:card.getBoundingClientRect().top-host.getBoundingClientRect().top, visible:!!r&&r.top>70&&r.bottom<innerHeight-5};
      })()`);
      assert.ok(
        anchor.path === "README.md" &&
          Math.abs(anchor.top) < 15 &&
          anchor.visible,
        `Markdown tree jump remains aligned: ${layout} ${JSON.stringify(anchor)}`,
      );
    }

    await send("Emulation.setCPUThrottlingRate", { rate: 1 });
    // Fresh user intent must release the explicit tree-jump lock even
    // during its bounded settling interval. A real wheel within README
    // must scroll naturally instead of snapping back to its header.
    const wheelWithin = await evaluate(
      `(() => { const h=document.querySelector('[data-mr-review-flow]'); const r=h.getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2,deltaX:0,deltaY:80}; })()`,
    );
    await send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      ...wheelWithin,
    });
    const wheelReleased = () =>
      evaluate(
        `(() => {const c=document.querySelector('[data-flow-current="true"]'),h=document.querySelector('[data-mr-review-flow]');return c?.dataset.reviewFlowPath==="README.md" && c.getBoundingClientRect().top-h.getBoundingClientRect().top < -30;})()`,
      );
    await until(wheelReleased, "fresh wheel released the tree header lock");
    await delay(350);
    assert.ok(await wheelReleased(), "released header does not snap back");
    await evaluate(
      `document.querySelector('button[data-path="README.md"]').click()`,
    );
    await until(
      () =>
        evaluate(
          `(() => {const c=document.querySelector('[data-flow-current="true"]'),h=document.querySelector('[data-mr-review-flow]'),r=c?.querySelector('[data-markdown-change]')?.getBoundingClientRect();return c?.dataset.reviewFlowPath==="README.md" && Math.abs(c.getBoundingClientRect().top-h.getBoundingClientRect().top)<15 && !!r&&r.top>70&&r.bottom<innerHeight-5;})()`,
        ),
      "reselected Markdown header and visible change",
    );
    await delay(200);
    if (output) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(output, `review-markdown-initial-${layout}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    for (const side of ["old", "new"])
      await clickText(
        `[data-flow-current="true"] [data-markdown-text-region="${side}"][data-markdown-change]`,
        side,
      );
    await evaluate(
      `document.querySelector('[data-flow-current="true"] [data-markdown-comparison]').focus()`,
    );
    for (let i = 0; i < 2; i++) {
      await send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: " ",
        code: "Space",
      });
      await send("Input.dispatchKeyEvent", {
        type: "keyUp",
        key: " ",
        code: "Space",
      });
    }
    assert.match(
      await evaluate(
        `document.querySelector('[data-markdown-nav-current]')?.textContent`,
      ),
      /second paragraph/,
    );
    if (output) {
      const shot = await send("Page.captureScreenshot", { format: "png" });
      await writeFile(
        path.join(output, `review-markdown-preference-${layout}.png`),
        Buffer.from(shot.data, "base64"),
      );
    }
    await evaluate(
      "document.activeElement.blur();getSelection().removeAllRanges();true",
    );
    const target = "src/large/example-080.ts";
    const beforeWheel = await evaluate(
      `Number(document.documentElement.dataset.preferenceReads)`,
    );
    const wheel = await evaluate(`(() => {
      const host=document.querySelector('[data-mr-review-flow]');
      const target=[...host.children].find(node=>node.dataset.reviewFlowPath===${JSON.stringify(target)});
      const rect=host.getBoundingClientRect();
      return {x:rect.left+rect.width/2,y:rect.top+rect.height/2,deltaX:0,deltaY:target.getBoundingClientRect().top-rect.top-4};
    })()`);
    // A slower renderer exposes the race between lazy neighboring body
    // hydration, the sticky file selection, and the viewport anchor. Keep
    // the same real wheel and visibility/read-budget assertions under load.
    await send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await send("Input.dispatchMouseEvent", { type: "mouseWheel", ...wheel });
    try {
      await until(
        () =>
          evaluate(`(() => {
        const active=document.querySelector('[data-flow-current="true"]');
        const number=Number(active?.dataset.reviewFlowPath?.split("example-")[1]?.split(".")[0]);
        const host=document.querySelector('[data-mr-review-flow]');
        const viewport=host.getBoundingClientRect();
        return number>=30 && !!active && !host.querySelector('[data-review-file-loading]') && [...active.querySelectorAll('[data-review-full-file-slot] tr[data-line]')].some(row=>{const r=row.getBoundingClientRect();return r.top>=viewport.top&&r.bottom<=viewport.bottom;});
      })()`),
        "distant wheel landed on actual loaded file",
        10000,
      );
    } catch (error) {
      const observed = await evaluate(
        `(() => {const host=document.querySelector('[data-mr-review-flow]');const active=document.querySelector('[data-flow-current="true"]');return {path:active?.dataset.reviewFlowPath,scroll:host.scrollTop,limit:host.scrollHeight-host.clientHeight,reads:document.documentElement.dataset.preferenceReads,activeText:active?.innerText?.slice(0,300),activeHTML:active?.innerHTML?.slice(-1500),body:active?.dataset.reviewFlowBody};})()`,
      );
      if (output) {
        const shot = await send("Page.captureScreenshot", { format: "png" });
        await writeFile(
          path.join(output, `wheel-failed-${layout}.png`),
          Buffer.from(shot.data, "base64"),
        );
      }
      throw new Error(
        error.message + " " + JSON.stringify({ wheel, observed }),
        { cause: error },
      );
    }
    const landed = await evaluate(`(() => {
      const card=document.querySelector('[data-flow-current="true"]');
      const host=document.querySelector('[data-mr-review-flow]');
      const viewport=host.getBoundingClientRect();
      const visible=[...card.querySelectorAll('tr[data-line]')].some(row=>{const r=row.getBoundingClientRect();return r.top>=viewport.top&&r.bottom<=viewport.bottom});
      return {path:card.dataset.reviewFlowPath,relative:card.getBoundingClientRect().top-viewport.top,visible,rows:card.querySelectorAll('tr[data-line]').length};
    })()`);
    assert.ok(landed.visible && landed.rows > 0, JSON.stringify(landed));
    for (let frame = 0; frame < 6; frame++) {
      await delay(50);
      const settledAnchor = await evaluate(
        `(() => {const card=document.querySelector('[data-flow-current="true"]');const host=document.querySelector('[data-mr-review-flow]');const viewport=host.getBoundingClientRect();return {path:card.dataset.reviewFlowPath,relative:card.getBoundingClientRect().top-viewport.top,visible:[...card.querySelectorAll('tr[data-line]')].some(row=>{const r=row.getBoundingClientRect();return r.top>=viewport.top&&r.bottom<=viewport.bottom;})};})()`,
      );
      assert.equal(settledAnchor.path, landed.path);
      assert.ok(
        settledAnchor.visible &&
          Math.abs(settledAnchor.relative - landed.relative) < 4,
        JSON.stringify({ landed, settledAnchor }),
      );
    }
    await send("Emulation.setCPUThrottlingRate", { rate: 1 });
    console.log(
      "real wheel",
      layout,
      landed,
      "comparison reads",
      await evaluate("document.documentElement.dataset.preferenceReads"),
    );
    assert.ok(
      await evaluate(
        `Number(document.documentElement.dataset.preferenceReads)-${beforeWheel}<=10`,
      ),
      "wheel only mounts nearby bodies",
    );
    // Exact file selection via the tree should land the selected card, even
    // after an enormous wheel gesture hydrates a different neighborhood.
    await evaluate(`(() => {
      const row=document.querySelector('button[data-path="${target}"]');
      if(row){row.click();return true;}
      const filter=document.querySelector('input[aria-label="Filter files by path"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(filter,"example-080.ts");
      filter.dispatchEvent(new Event("input",{bubbles:true}));
      return true;
    })()`);
    await until(
      () =>
        evaluate(`!!document.querySelector('button[data-path="${target}"]')`),
      "target tree row",
    );
    await evaluate(
      `document.querySelector('button[data-path="${target}"]').click()`,
    );
    await until(
      () =>
        evaluate(
          `(() => {const card=document.querySelector('[data-flow-current="true"]');const host=document.querySelector('[data-mr-review-flow]');return card?.dataset.reviewFlowPath===${JSON.stringify(target)} && !!card.querySelector('tr[data-line]') && Math.abs(card.getBoundingClientRect().top-host.getBoundingClientRect().top)<40;})()`,
        ),
      "exact tree target physically landed",
      5000,
    );
    const later = await evaluate(
      `({reads:Number(document.documentElement.dataset.preferenceReads),mounted:document.querySelectorAll('[data-review-flow-body="true"]').length,path:document.querySelector('[data-flow-current="true"]')?.dataset.reviewFlowPath,full:document.querySelector('button[aria-label="Full file"]')?.getAttribute("aria-pressed")})`,
    );
    assert.equal(later.full, "true");
    assert.ok(
      later.reads - count.reads <= 25,
      JSON.stringify({ count, later }),
    );
    assert.ok(later.mounted <= 10, JSON.stringify(later));
    // Reload rebuilds the entire app from persisted preferences.
    await send("Page.reload");
    await until(
      () =>
        evaluate(
          `document.querySelector('button[aria-label="Full file"]')?.getAttribute("aria-pressed")==="true"&&!!document.querySelector('[data-review-full-file-slot] tr[data-line]')`,
        ),
      "persisted full mode",
      30000,
    );
    await evaluate(
      `(() => {document.querySelector('button[aria-label="Diff"]').click();document.querySelector('button[aria-label="Single file"]').click();return true})()`,
    );
    await until(
      () =>
        evaluate(
          `document.querySelector('button[aria-label="Diff"]')?.getAttribute("aria-pressed")==="true" && !!document.querySelector('.review-paged-scroll')`,
        ),
      "restore Diff and Single",
    );
    const variant = layout + "/" + theme;
    evidence(
      "GE-DIF-002",
      "full-file-global-preference-reload-and-restore",
      variant,
    );
    evidence(
      "GE-DIF-006",
      "distant-real-wheel-hydration-anchor-and-exact-tree-jump",
      variant,
    );
    evidence(
      "GE-DIF-015",
      "over100-files-bounded-mount-and-comparison-reads",
      variant,
    );
    evidence(
      "GE-DIF-009",
      "default-markdown-diff-and-slow-tree-anchor",
      variant,
    );
    evidence("GE-DIF-007", "rendered-markdown-space-next-change", variant);
    evidence(
      "GE-DIF-008",
      "rendered-markdown-both-side-caret-and-selection",
      variant,
    );
    if (layout !== "compact")
      evidence(
        "GE-DIF-008",
        "full-code-both-side-changed-unchanged-caret-and-selection",
        variant,
      );
    evidence(
      "GE-DIF-003",
      "exact-tree-target-visible-after-distant-wheel",
      variant,
    );
    console.log("review preference", layout, count, later);
  }

  // Separate actual Markdown mode journey: run after the original slow
  // anchor/Space/caret stress so changes in display mode cannot mask those
  // existing checks. Reset only the synthetic browser's relevant preference.
  for (const [layout, width, height, theme] of [
    ["vertical", 1440, 1000, "light"],
    ["compact", 1024, 768, "dark"],
    ["horizontal", 1440, 900, "light"],
  ].filter(([name]) => !diagnosticHorizontalOnly || name === "horizontal")) {
    const url =
      fixture +
      `?mode=design-diff&layout=${layout}&theme=${theme}&docs=1&prefs-demo=1&md-modes=1`;
    await send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && !!document.querySelector('button[aria-label="Full file"]')`,
        ),
      "real mode fixture",
      30000,
    );
    const key = "gitdesktop.review.markdown-view.v1";
    await evaluate(`localStorage.removeItem(${JSON.stringify(key)}); true`);
    await send("Page.reload");
    const openReadme = async () => {
      await until(
        () =>
          evaluate(
            `!!document.querySelector('button[aria-label="Full file"]')`,
          ),
        "restored real MR controls",
        30000,
      );
      // The preceding stress journey intentionally restores Single mode.
      // Enter the real Continuous view before querying its active file card.
      if (
        !(await evaluate(
          `!!document.querySelector('.review-continuous-flow[data-follow-content="true"]')`,
        ))
      ) {
        await evaluate(
          `document.querySelector('button[aria-label="Continuous files"]').click()`,
        );
      }
      await until(
        () =>
          evaluate(
            `!!document.querySelector('.review-continuous-flow[data-follow-content="true"]')`,
          ),
        "actual continuous mode for Markdown journey",
      );
      await evaluate(`(()=>{const row=document.querySelector('button[data-path="README.md"]'); if(row){row.click();return true;}
        const filter=document.querySelector('input[aria-label="Filter files by path"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(filter,"README.md");
        filter.dispatchEvent(new Event("input",{bubbles:true}));return true;})()`);
      await until(
        () =>
          evaluate(`!!document.querySelector('button[data-path="README.md"]')`),
        "exact README tree item",
      );
      await evaluate(
        `document.querySelector('button[data-path="README.md"]').click()`,
      );
      await until(
        () =>
          evaluate(
            `document.querySelector('[data-flow-current="true"]')?.dataset.reviewFlowPath==="README.md" && !!document.querySelector('[data-flow-current="true"] [aria-label="Markdown view"]')`,
          ),
        "real README mode controls",
        30000,
      ).catch(async (error) => {
        const details = await evaluate(
          `(()=>{const c=document.querySelector('[data-flow-current="true"]');return {url:location.href,current:c?.dataset.reviewFlowPath,selected:document.querySelector('button[data-path="README.md"]')?.getAttribute('aria-pressed'),continuous:!!document.querySelector('.review-continuous-flow[data-follow-content="true"]'),groups: [...document.querySelectorAll('[aria-label="Markdown view"]')].map(g=>g.closest('[data-review-flow-path]')?.dataset.reviewFlowPath),body:c?.innerText?.slice(0,500)};})()`,
        );
        if (output) {
          const shot = await send("Page.captureScreenshot", { format: "png" });
          await writeFile(
            path.join(output, `markdown-mode-failure-${layout}.png`),
            Buffer.from(shot.data, "base64"),
          );
        }
        throw new Error(
          error.message + " " + JSON.stringify({ layout, details }),
          { cause: error },
        );
      });
    };
    // Bind the toolbar to the exact active README card, not whichever card
    // happens to become current while the continuous list reflows.
    const active =
      '[data-flow-current="true"][data-review-flow-path="README.md"]';
    const mode = (label) =>
      active +
      ' [aria-label="Markdown view"] button[aria-label=' +
      JSON.stringify(label) +
      "]";
    const pressed = (label) =>
      evaluate(
        `(()=>{const rows=document.querySelectorAll(${JSON.stringify(mode(label))});return rows.length===1&&rows[0].getAttribute("aria-pressed")==="true";})()`,
      );
    const both = () =>
      evaluate(
        `(()=>{const c=document.querySelector('[data-flow-current="true"]');return !!c?.querySelector('[data-markdown-comparison]') && c.innerText.includes("Old first paragraph")&&c.innerText.includes("New first paragraph");})()`,
      );
    const selectMode = async (label, value, quiet = false) => {
      const selector = mode(label);
      const observation = (hold = false) => `(()=> {
          const current=[...document.querySelectorAll('[data-flow-current="true"]')];
          const candidates=[...document.querySelectorAll(${JSON.stringify(selector)})];
          const button=candidates[0], rect=button?.getBoundingClientRect();
          const point=rect?{x:rect.left+rect.width/2,y:rect.top+rect.height/2}:null;
          const visible=!!rect&&rect.width>0&&rect.height>0&&getComputedStyle(button).visibility==="visible"&&
            !button.closest('[hidden],[inert]')&&point.x>=0&&point.y>=0&&point.x<innerWidth&&point.y<innerHeight;
          const enabled=!!button&&!button.disabled&&button.getAttribute("aria-disabled")!=="true";
          const hit=visible&&button.contains(document.elementFromPoint(point.x,point.y));
          const state=window.__geMarkdownModeClick;
          const flow=${quiet}?button?.closest('[data-mr-review-flow][data-follow-content="true"]'):null;
          const card=current.length===1?current[0]:null;
          const box=el=>{const r=el?.getBoundingClientRect();return r?[r.left,r.top,r.width,r.height]:[];};
          const geometry=flow&&card&&flow.contains(card)&&card.contains(button)?
            [...box(flow),...box(card),...box(card.querySelector('[data-review-file-header]')),...box(button),flow.scrollTop,flow.scrollHeight,flow.clientHeight]:[];
          const loading=flow?.querySelectorAll('[data-review-file-loading]').length??-1;
          const qualifies=current.length===1&&current[0].dataset.reviewFlowPath==="README.md"&&
            candidates.length===1&&visible&&enabled&&hit&&button.isConnected;
          if(${quiet}&&state){
            const candidate=qualifies&&geometry.length===19&&loading===0?button:null;
            if(state.quietNode!==candidate){state.quietNode=candidate;state.quietGeneration++;}
          }
          if(${hold}&&state&&!state.held&&qualifies&&(!${quiet}||state.quietNode===button))state.held=button;
          const heldMatch=!!state?.held&&state.held===button&&state.held.isConnected;
          const controls=current.length===1?[...current[0].querySelectorAll('[aria-label="Markdown view"] button')].map(b=>({
            label:b.getAttribute("aria-label"),pressed:b.getAttribute("aria-pressed"),disabled:b.disabled
          })).slice(0,8):[];
          return {current:current.map(c=>c.dataset.reviewFlowPath).slice(0,8),candidateCount:candidates.length,
            visible,enabled,hit,heldMatch,point,controls,stored:localStorage.getItem(${JSON.stringify(key)}),
            events:window.__geMarkdownModeClick?.events??[],
            ...(${quiet}?{geometry,loading,frameTime:performance.now(),quietGeneration:state?.quietGeneration,
              pointerEvents:state?.pointerEvents??[]}: {})};
        })()`;
      const observe = (hold = false, frame = false) =>
        evaluate(
          frame
            ? `new Promise(resolve=>requestAnimationFrame(()=>resolve(${observation(hold)})))`
            : observation(hold),
        );
      let armed = false;
      const quietWindow = quiet ? createMarkdownQuietWindow() : null;
      try {
        const ready = (s) =>
          s.current.length === 1 &&
          s.current[0] === "README.md" &&
          s.candidateCount === 1 &&
          s.visible &&
          s.enabled &&
          s.hit &&
          s.heldMatch;
        // Hold the first qualifying actual DOM element in a passive fixture
        // observer; a same-label remount cannot silently replace it.
        // No product preference, focus, scroll, or synthetic event mutation.
        armed = await evaluate(`(()=> {
          if(window.__geMarkdownModeClick)return false;
          const s={events:[],held:null,quietNode:null,quietGeneration:0,pointerEvents:[]};s.listener=e=>{
            if(s.events.length>=8)return;
            const b=e.target instanceof Element?e.target.closest('button'):null;
            s.events.push({trusted:e.isTrusted,label:b?.getAttribute("aria-label")??null,
              path:b?.closest('[data-review-flow-path]')?.dataset.reviewFlowPath??null,
              sameNode:!!s.held&&b===s.held&&s.held.isConnected});
          };
          s.pointer=e=>{
            if(s.pointerEvents.length>=4)return;
            const b=e.target instanceof Element?e.target.closest('button'):null,flow=s.held?.closest('[data-mr-review-flow]');
            const rect=s.held?.getBoundingClientRect();
            s.pointerEvents.push({type:e.type,trusted:e.isTrusted,label:b?.getAttribute("aria-label")??null,
              path:b?.closest('[data-review-flow-path]')?.dataset.reviewFlowPath??null,sameNode:!!s.held&&b===s.held&&s.held.isConnected,
              current:[...document.querySelectorAll('[data-flow-current="true"]')].map(n=>n.dataset.reviewFlowPath).slice(0,8),
              point:[e.clientX,e.clientY],heldRect:rect?[rect.left,rect.top,rect.width,rect.height]:[],scrollTop:flow?.scrollTop??null,
              frameTime:performance.now()});
          };
          window.__geMarkdownModeClick=s;
          document.addEventListener("click",s.listener,{capture:true,passive:true});
          if(${quiet})for(const type of ["pointerdown","pointerup"])document.addEventListener(type,s.pointer,{capture:true,passive:true});
          return true;
        })()`);
        assert.equal(armed, true);
        let quietProof = null;
        if (quiet) {
          // The production tree jump holds its target through late body
          // measurements until 650ms of stability. Two immediate DOM reads
          // do not prove that geometry has settled. Observe real animation
          // frames against one same-node baseline before arming the sole
          // pointer interaction. No scroll, focus or UI write.
          quietProof = await until(
            async () => quietWindow.observe(await observe(false, true)),
            "measured quiet README Markdown control before any pointer input",
          );
        }
        const before = quiet
          ? await observe(true, true)
          : await until(async () => {
              const s = await observe(true);
              return ready(s) && s;
            }, "unique visible enabled held README Markdown " + label);
        const again = await observe(false, quiet);
        if (quiet) {
          assert.ok(
            ready(before) &&
              quietProof &&
              exactQuietGeometry(quietProof.ground, before) &&
              exactQuietGeometry(quietProof.ground, again),
            "exact quiet README target changed after measured stability; no pointer input",
          );
          assert.equal(
            again.pointerEvents.length,
            0,
            "no pointer before exact quiet proof",
          );
          assert.equal(
            again.events.length,
            0,
            "no click before exact quiet proof",
          );
        }
        assert.ok(
          ready(again),
          "README toolbar target changed before pointer press",
        );
        // Actual fractional layout settling can move a still uniquely hit
        // toolbar center by less than half a CSS pixel (the latest point is
        // used). Larger movement, owner/visibility/hit changes fail closed.
        assert.ok(
          Math.abs(again.point.x - before.point.x) < 0.5 &&
            Math.abs(again.point.y - before.point.y) < 0.5,
          "README toolbar geometry changed before pointer press",
        );
        await send("Input.dispatchMouseEvent", {
          type: "mousePressed",
          button: "left",
          clickCount: 1,
          ...again.point,
        });
        await send("Input.dispatchMouseEvent", {
          type: "mouseReleased",
          button: "left",
          clickCount: 1,
          ...again.point,
        });
        await until(() => pressed(label), "actual selected Markdown " + label);
        const after = await observe();
        assert.deepEqual(
          after.current,
          ["README.md"],
          "exact selected file after mode change",
        );
        assert.deepEqual(
          after.events,
          [{ trusted: true, label, path: "README.md", sameNode: true }],
          "one trusted click on the exact Markdown control",
        );
        if (quiet) {
          assert.deepEqual(
            after.pointerEvents.map(
              ({ type, trusted, label, path, sameNode, current }) => ({
                type,
                trusted,
                label,
                path,
                sameNode,
                current,
              }),
            ),
            ["pointerdown", "pointerup"].map((type) => ({
              type,
              trusted: true,
              label,
              path: "README.md",
              sameNode: true,
              current: ["README.md"],
            })),
            "actual pointer press/release stayed on exact held README control",
          );
          console.log(
            "Markdown focused quiet receipt",
            JSON.stringify({
              layout,
              label,
              quietFrames: quietProof.frames,
              quietMs: again.frameTime - quietProof.ground.frameTime,
              before: again.geometry,
              pointerEvents: after.pointerEvents,
            }),
          );
        }
        assert.equal(after.stored, value);
      } catch (error) {
        const details = await observe();
        if (output) {
          const shot = await send("Page.captureScreenshot", { format: "png" });
          await writeFile(
            path.join(output, `markdown-mode-${value}-failure-${layout}.png`),
            Buffer.from(shot.data, "base64"),
          );
        }
        throw new Error(
          error.message +
            " " +
            JSON.stringify({
              layout,
              label,
              details,
              ...(quietWindow
                ? { quietObservation: quietWindow.summary() }
                : {}),
            }),
          { cause: error },
        );
      } finally {
        if (armed)
          await evaluate(`(()=>{const s=window.__geMarkdownModeClick;
          if(s){document.removeEventListener("click",s.listener,true);for(const type of ["pointerdown","pointerup"])document.removeEventListener(type,s.pointer,true);delete window.__geMarkdownModeClick;}return true;})()`);
      }
    };
    const correctSide = (side) =>
      evaluate(
        `(()=>{const c=document.querySelector('[data-flow-current="true"] [data-markdown-source-mode="preview"]');return !!c&&!c.querySelector('[data-markdown-comparison]')&&c.innerText.includes(${JSON.stringify(side + " first paragraph")})&&c.innerText.includes(${JSON.stringify(side + " second paragraph")})&&!c.innerText.includes(${JSON.stringify((side === "New" ? "Old" : "New") + " first paragraph")});})()`,
      );
    await openReadme();
    await until(
      () => pressed("Markdown Diff"),
      "default Markdown Diff selected",
    );
    await until(both, "both verified synthetic snapshots rendered");
    await selectMode("Raw", "raw");
    await until(
      () =>
        evaluate(
          `(()=>{const c=document.querySelector('[data-flow-current="true"]');return !!c?.querySelector('tr[data-line]')&&!c.querySelector('[data-markdown-comparison]')&&c.innerText.includes("New first paragraph")&&c.innerText.includes("Old first paragraph");})()`,
        ),
      "actual raw diff of both snapshots",
    );
    await selectMode("New", "preview");
    await until(() => correctSide("New"), "only new rendered snapshot");
    await selectMode("Old", "old");
    await until(() => correctSide("Old"), "only old rendered snapshot");
    await send("Page.reload");
    await openReadme();
    await until(
      () => pressed("Old"),
      "remembered Old selection after real reload",
    );
    await until(() => correctSide("Old"), "remembered exact old snapshot");
    await selectMode("Markdown Diff", "diff", layout === "horizontal");
    await until(both, "restore default comparison");
    evidence(
      "GE-DIF-009",
      "actual-markdown-four-modes-exact-synthetic-sides-and-reload",
      layout + "/" + theme,
    );
  }

  // Optional baseline collection occurs only after every existing functional
  // journey passes. No threshold or cross-run comparison is invented here:
  // refactor verification must repeat the identical paired fixture on one
  // runner, not compare noisy unrelated hosted machines.
  const perfOutput = process.env.GE_REVIEW_PERF_OUTPUT;
  if (perfOutput) {
    assert.equal(process.platform, "linux");
    const git = (...args) => {
      const r = spawnSync("git", args, { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout.trim();
    };
    const version = await send("Browser.getVersion");
    await send("Performance.enable", { timeDomain: "timeTicks" });
    await send("Network.enable");
    await send("Network.setCacheDisabled", { cacheDisabled: true });
    await send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const harness = createHash("sha256");
    for (const name of [
      "test/apple-review-browser/check-preferences.mjs",
      "test/apple-review-browser/markdown-quiet.mjs",
      "test/apple-review-browser/fixture.html",
      "test/apple-review-browser/fixture.tsx",
      "test/apple-review-browser/conversation-fixture-data.ts",
      "scripts/e2e-performance-metrics.mjs",
    ]) {
      const bytes = await readFile(name);
      harness.update(name).update("\0").update(bytes).update("\0");
    }
    const perf = {
      schemaVersion: 1,
      benchmarkRevision: 1,
      pairedRunnerId: process.env.GE_PERF_PAIR_ID ?? null,
      harnessSha256: harness.digest("hex"),
      sourceSha: git("rev-parse", "HEAD"),
      sourceTree: git("rev-parse", "HEAD^{tree}"),
      sourceDirty: git("status", "--porcelain", "--untracked-files=all") !== "",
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
        "Real Chromium renderer navigation and 104-file synthetic MR fixture; cache-disabled warm browser process, CPU task time and aggregate chrome-tree RSS (shared pages counted), not native cold start or refactor comparison.",
      cpuThrottleRate: 1,
      cacheDisabled: true,
      sampleCountPerLayout: process.env.GE_PERF_PAIR_ID ? 20 : 5,
      idleWindowMs: 500,
      percentile:
        "nearest-rank empirical; P95 is max at five daily samples, rank 19 at 20 paired samples",
      retainedHeapAfterGc: true,
      layouts: {},
    };
    const origin = new URL(fixture).origin;
    const metrics = async () => metricMap(await send("Performance.getMetrics"));
    for (const [layout, width, height, theme] of [
      ["vertical", 1440, 1000, "light"],
      ["compact", 1024, 768, "dark"],
      ["horizontal", 1440, 900, "light"],
    ]) {
      const samples = [];
      for (let index = 0; index < perf.sampleCountPerLayout; index++) {
        await send("Page.navigate", { url: "about:blank" });
        await until(
          () => evaluate('location.href === "about:blank"'),
          "isolated perf reset",
        );
        // Fixture origin only; no user profile or external service.
        await send("Storage.clearDataForOrigin", {
          origin,
          storageTypes: "local_storage",
        });
        await send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: false,
        });
        const url =
          fixture +
          `?mode=design-diff&layout=${layout}&theme=${theme}&docs=1&prefs-demo=1&perf-sample=${index}`;
        let start = performance.now();
        await send("Page.navigate", { url });
        await until(
          () =>
            evaluate(
              `location.href===${JSON.stringify(url)}&&!!document.querySelector('button[aria-label="Full file"]')&&!!document.querySelector('tr[data-line]')`,
            ),
          "performance actual renderer controls",
          30000,
        );
        const rendererReadyMs = performance.now() - start;
        start = performance.now();
        await evaluate(
          `(()=>{const b=document.querySelector('button[aria-label="Continuous files"]'); if(!document.querySelector('.review-continuous-flow[data-follow-content="true"]'))b.click(); return true})()`,
        );
        await until(
          () =>
            evaluate(
              `!!document.querySelector('.review-continuous-flow[data-follow-content="true"]')`,
            ),
          "performance continuous mode",
        );
        await evaluate(
          `(()=>{const b=document.querySelector('button[aria-label="Full file"]');if(b.getAttribute("aria-pressed")!=="true")b.click();return true})()`,
        );
        await until(
          () =>
            evaluate(
              `document.querySelector('button[aria-label="Full file"]')?.getAttribute("aria-pressed")==="true"&&!!document.querySelector('[data-review-full-file-slot] tr[data-line]')`,
            ),
          "performance full comparison",
        );
        const fullFileReadyMs = performance.now() - start;
        const initial = await evaluate(
          `({reads:Number(document.documentElement.dataset.preferenceReads),mounted:document.querySelectorAll('[data-review-flow-body="true"]').length,total:document.querySelectorAll('[data-review-flow-path]').length})`,
        );
        assert.ok(
          initial.total >= 100 && initial.mounted <= 10 && initial.reads <= 10,
          JSON.stringify(initial),
        );
        // Sample settled idle and retained heap consistently; do not
        // let garbage from earlier navigations dominate heap/DOM measurements.
        await send("HeapProfiler.collectGarbage");
        await delay(500);
        const idleStart = await metrics();
        await delay(perf.idleWindowMs);
        const idleEnd = await metrics();
        const idleTaskMs =
          (idleEnd.TaskDuration - idleStart.TaskDuration) * 1000;
        const wheel = await evaluate(
          `(()=>{const host=document.querySelector('[data-mr-review-flow]');const target=[...host.children].find(n=>n.dataset.reviewFlowPath==="src/large/example-080.ts");const rect=host.getBoundingClientRect();return {x:rect.left+rect.width/2,y:rect.top+rect.height/2,deltaX:0,deltaY:target.getBoundingClientRect().top-rect.top-4}})()`,
        );
        const wheelStart = await metrics();
        start = performance.now();
        await send("Input.dispatchMouseEvent", {
          type: "mouseWheel",
          ...wheel,
        });
        await until(
          () =>
            evaluate(
              `(()=>{const active=document.querySelector('[data-flow-current="true"]');const number=Number(active?.dataset.reviewFlowPath?.split("example-")[1]?.split(".")[0]);const host=document.querySelector('[data-mr-review-flow]');const viewport=host.getBoundingClientRect();return number>=30&&!!active&&!host.querySelector('[data-review-file-loading]')&&[...active.querySelectorAll('[data-review-full-file-slot] tr[data-line]')].some(row=>{const r=row.getBoundingClientRect();return r.top>=viewport.top&&r.bottom<=viewport.bottom;})})()`,
            ),
          "performance distant wheel actual visible rows",
          15000,
        );
        const wheelReadyMs = performance.now() - start;
        const wheelEnd = await metrics();
        const counts = await evaluate(
          `({reads:Number(document.documentElement.dataset.preferenceReads),mounted:document.querySelectorAll('[data-review-flow-body="true"]').length,current:document.querySelector('[data-flow-current="true"]')?.dataset.reviewFlowPath})`,
        );
        assert.ok(
          counts.reads - initial.reads <= 10 && counts.mounted <= 10,
          JSON.stringify(counts),
        );
        // Capture wheel CPU before explicit GC; measure retained JS/DOM
        // after GC in both paired subjects rather than a random heap peak.
        await send("HeapProfiler.collectGarbage");
        const retained = await metrics();
        const sample = {
          index,
          rendererReadyMs,
          fullFileReadyMs,
          wheelReadyMs,
          idleTaskMs,
          wheelTaskMs: (wheelEnd.TaskDuration - wheelStart.TaskDuration) * 1000,
          wheelScriptMs:
            (wheelEnd.ScriptDuration - wheelStart.ScriptDuration) * 1000,
          heapBytes: retained.JSHeapUsedSize,
          nodes: retained.Nodes,
          rssBytes: chromeTreeRss(chrome.pid),
          mountedBodies: counts.mounted,
          comparisonReads: counts.reads,
          landedPath: counts.current,
        };
        samples.push(sample);
      }
      perf.layouts[layout + "/" + theme] = {
        viewport: { width, height },
        samples,
        statistics: summarizeLayout(samples),
      };
      console.log(
        "renderer performance observations",
        layout,
        JSON.stringify(perf.layouts[layout + "/" + theme].statistics),
      );
    }
    await writeFile(perfOutput, JSON.stringify(perf, null, 2) + "\n");
  }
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
