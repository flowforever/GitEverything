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
  for (const [layout, width, height, theme] of [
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
  ]) {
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
    const active = '[data-flow-current="true"]';
    const mode = (label) =>
      active +
      ' [aria-label="Markdown view"] button[aria-label=' +
      JSON.stringify(label) +
      "]";
    const pressed = (label) =>
      evaluate(
        `document.querySelector(${JSON.stringify(mode(label))})?.getAttribute("aria-pressed")==="true"`,
      );
    const both = () =>
      evaluate(
        `(()=>{const c=document.querySelector('[data-flow-current="true"]');return !!c?.querySelector('[data-markdown-comparison]') && c.innerText.includes("Old first paragraph")&&c.innerText.includes("New first paragraph");})()`,
      );
    const selectMode = async (label, value) => {
      await evaluate(
        `document.querySelector(${JSON.stringify(mode(label))}).click()`,
      );
      await until(() => pressed(label), "actual selected Markdown " + label);
      assert.equal(
        await evaluate(`localStorage.getItem(${JSON.stringify(key)})`),
        value,
      );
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
    await selectMode("Markdown Diff", "diff");
    await until(both, "restore default comparison");
    evidence(
      "GE-DIF-009",
      "actual-markdown-four-modes-exact-synthetic-sides-and-reload",
      layout + "/" + theme,
    );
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
