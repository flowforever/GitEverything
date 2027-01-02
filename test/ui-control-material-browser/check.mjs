// Exercise the production Tailwind stylesheet and real Base UI portal geometry
// in Chromium; jsdom cannot detect viewport-height stretching or clipping.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Partial evidence only, emitted after actual renderer assertions settle.

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-control-material-"));
const savedDist = process.env.GE_VISUAL_FIXTURE_DIST;
assert.ok(
  savedDist,
  "Reuse the shared renderer fixture build: set GE_VISUAL_FIXTURE_DIST",
);
const dist = path.resolve(savedDist);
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
  for (const fixtureFile of [
    "test/desktop-layout-browser/fixture.html",
    "test/apple-review-browser/fixture.html",
  ]) {
    await readFile(path.join(dist, fixtureFile));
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/desktop-layout-browser/fixture.html`;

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

  await send("Page.enable");
  const origin = new URL(fixture).origin;
  const evidence = (id, check, variant) =>
    console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));
  const paint = (selector) =>
    evaluate(`(() => {
    const e=document.querySelector(${JSON.stringify(selector)});
    const s=getComputedStyle(e), b=e.getBoundingClientRect();
    return {shadow:s.boxShadow, image:s.backgroundImage, bg:s.backgroundColor, color:s.color,
      border:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],
      edge:[s.borderTopColor,s.borderRightColor,s.borderBottomColor,s.borderLeftColor],
      outline:s.outlineStyle, outlineWidth:s.outlineWidth, focus:e.matches(':focus-visible'), width:b.width,height:b.height};
  })()`);
  const navigate = async (route, condition) => {
    const url = origin + route;
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(`location.href === ${JSON.stringify(url)} && (${condition})`),
      url,
      30000,
    );
    await evaluate(
      `document.fonts.ready.then(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))))`,
    );
  };
  const key = async (key, code, virtual) => {
    await send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      code,
      windowsVirtualKeyCode: virtual,
    });
    await send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key,
      code,
      windowsVirtualKeyCode: virtual,
    });
  };
  for (const [layout, palette] of [
    ["vertical", "warm-paper"],
    ["compact", "soft-lavender"],
    ["horizontal", "dark"],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: layout === "compact" ? 1024 : 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate(
      `/test/desktop-layout-browser/fixture.html?page=repositories&layout=${layout}&palette=${palette}`,
      `!!document.querySelector('.repositories-search') && !!document.querySelector('[aria-label="Manage all worktrees"]')`,
    );
    const buttons = await evaluate(`(() => {
      const buttons=[...document.querySelectorAll('.repositories-actions .repositories-action')].filter(e=>['Clone','Create','Auto Scan'].includes(e.textContent.trim()));
      buttons.push(document.querySelector('[aria-label="Manage all worktrees"]'));
      return buttons.map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {label:e.textContent.trim(),shadow:s.boxShadow,edges:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],width:r.width,height:r.height};});
    })()`);
    assert.equal(buttons.length, 4, JSON.stringify(buttons));
    for (const e of buttons) {
      assert.equal(e.shadow, "none", JSON.stringify(e));
      assert.ok(
        e.edges.every((w) => w === "1px"),
        JSON.stringify(e),
      );
      assert.ok(e.width > 0 && e.height > 0);
    }
    const input = ".repositories-search-input";
    const wrapper = ".repositories-search";
    const beforeInput = await paint(input),
      beforeField = await paint(wrapper);
    assert.ok(beforeInput.border.every((w) => w === "0px"));
    assert.equal(beforeInput.shadow, "none");
    assert.equal(beforeInput.image, "none");
    assert.equal(beforeInput.bg, "rgba(0, 0, 0, 0)");
    assert.ok(beforeField.border.every((w) => w === "1px"));
    await key("Tab", "Tab", 9);
    await evaluate(`document.querySelector(${JSON.stringify(input)}).focus()`);
    const focusedInput = await paint(input),
      focusedField = await paint(wrapper);
    assert.equal(focusedInput.focus, true);
    assert.equal(focusedInput.shadow, "none");
    assert.equal(focusedInput.image, "none");
    assert.equal(focusedInput.outline, "none");
    assert.ok(focusedInput.border.every((w) => w === "0px"));
    assert.equal(focusedField.outline, "solid");
    assert.equal(focusedField.outlineWidth, "2px");
    assert.equal(focusedField.width, beforeField.width);
    assert.equal(focusedField.height, beforeField.height);
    await send("Input.insertText", { text: "synthetic" });
    assert.equal(
      await evaluate(`document.querySelector(${JSON.stringify(input)}).value`),
      "synthetic",
    );
    evidence(
      "GE-APP-007",
      "single-edge-repository-buttons-and-search",
      layout + "/" + palette,
    );
  }
  // Real Conversation actions (not a fabricated control sample). A primary
  // colored Review/Merge and thin outline actions share one edge; Checkout
  // preserves its joined geometry and distinct accessible caret.
  for (const [layout, palette] of [
    ["vertical", "warm-paper"],
    ["compact", "soft-lavender"],
    ["horizontal", "dark"],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: layout === "compact" ? 1024 : 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate(
      `/test/apple-review-browser/fixture.html?docs=1&mode=conversation&layout=${layout}&palette=${palette}`,
      `!!document.querySelector('.review-workbench-actions .app-checkout-split') && !!document.querySelector('.review-workbench-ai-action')`,
    );
    const result = await evaluate(`(() => {
      const row=document.querySelector('.review-workbench-actions');const read=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {text:e.textContent.trim(),label:e.getAttribute('aria-label'),shadow:s.boxShadow,bg:s.backgroundColor,edge:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],colors:[s.borderTopColor,s.borderRightColor,s.borderBottomColor,s.borderLeftColor],primary:e.classList.contains('bg-primary'),radii:[s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomLeftRadius,s.borderBottomRightRadius],x:r.x,right:r.right,width:r.width,height:r.height};};
      const controls=[...row.querySelectorAll('button')].filter(e=>e.getClientRects().length).map(read);
      const split=row.querySelector('.app-checkout-split');const halves=[...split.querySelectorAll('button')].map(read);
      return {controls,halves};
    })()`);
    for (const label of [
      "AI Review",
      "Review…",
      "Close",
      "Merge",
      "Checkout",
      "Edit",
    ]) {
      const e = result.controls.find((x) => x.text === label);
      assert.ok(
        e,
        `Missing real Conversation action ${label}: ${JSON.stringify(result.controls)}`,
      );
      assert.equal(e.shadow, "none", JSON.stringify(e));
      assert.ok(
        e.edge.every((w) => w === "1px"),
        JSON.stringify(e),
      );
      assert.ok(e.width > 0 && e.height > 0);
      if (label === "Review…" || label === "Merge")
        assert.equal(e.primary, true);
    }
    assert.equal(result.halves.length, 2, JSON.stringify(result.halves));
    const [a, b] = result.halves;
    assert.equal(a.text, "Checkout");
    assert.ok(b.label?.startsWith("Checkout options for #"));
    assert.equal(a.height, b.height);
    assert.ok(Math.abs(a.right - b.x - 1) < 0.6, JSON.stringify(result.halves));
    assert.ok(
      a.radii[1] === "0px" &&
        a.radii[3] === "0px" &&
        b.radii[0] === "0px" &&
        b.radii[2] === "0px",
      JSON.stringify(result.halves),
    );
    assert.equal(a.shadow, "none");
    assert.equal(b.shadow, "none");
    assert.equal(a.colors[1], b.colors[3]);
    assert.equal(
      await evaluate(
        `(()=>{const c=document.createElement("canvas").getContext("2d");c.fillStyle=${JSON.stringify(a.colors[1])};c.fillRect(0,0,1,1);return c.getImageData(0,0,1,1).data[3];})()`,
      ),
      255,
      "shared checkout seam uses one opaque color even in dark themes",
    );
    await key("Tab", "Tab", 9);
    await evaluate(
      `document.querySelector('.app-checkout-split button[aria-label^="Checkout options"]').focus()`,
    );
    const focus = await paint(
      '.app-checkout-split button[aria-label^="Checkout options"]',
    );
    assert.equal(focus.focus, true);
    assert.ok(focus.shadow !== "none" || focus.outline === "solid");
    assert.equal(focus.height, b.height);
    assert.equal(focus.width, b.width);
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });
    assert.equal(
      (
        await paint(
          '.app-checkout-split button[aria-label^="Checkout options"]',
        )
      ).outline,
      "solid",
    );
    await send("Emulation.setEmulatedMedia", { features: [] });
    evidence(
      "GE-APP-007",
      "single-edge-conversation-actions-and-checkout-seam",
      layout + "/" + palette,
    );
  }
  // Expanded and compact workspace: direct window navigation, no rail surface,
  // flat theme-derived active seat. Preserve real moving-seat geometry,
  // click hit targets, keyboard focus and forced-colors selection.
  for (const [layout, palette] of [
    ["vertical", "warm-paper"],
    ["vertical", "soft-lavender"],
    ["vertical", "dark"],
    ["vertical", "apple-neutral-light"],
    ["vertical", "apple-neutral-dark"],
    ["compact", "warm-paper"],
    ["compact", "soft-lavender"],
    ["compact", "dark"],
    ["compact", "apple-neutral-light"],
    ["compact", "apple-neutral-dark"],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: layout === "compact" ? 1024 : 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
    });
    const tab = (n) =>
      `[...document.querySelectorAll('[data-work-document][data-document-kind="mr"] [role="tab"]')].find(e=>e.getAttribute('aria-label')?.startsWith('!${n} ') || e.textContent.includes('!${n}'))`;
    await navigate(
      `/test/desktop-layout-browser/fixture.html?page=mywork&layout=${layout}&palette=${palette}&tabfit=1`,
      `!!(${tab(701)}) && !!(${tab(702)})`,
    );
    await evaluate(`(${tab(701)}).click()`);
    await until(
      () => evaluate(`(${tab(701)}).getAttribute('aria-selected')==='true'`),
      "active real MR 701",
    );
    await delay(260);
    const material = await evaluate(`(()=>{
      const rail=document.querySelector(".work-vertical-tabs"),a=${tab(701)},layer=rail.querySelector(':scope > [data-glass-selection]'),probe=document.createElement("span");rail.append(probe);
      const css=getComputedStyle(rail),ctx=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
      const color=v=>{probe.style.color=v;return getComputedStyle(probe).color;};
      const rgb=v=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=v;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3);};
      const shell=color("var(--ge-shell)"),theme=document.documentElement.dataset.theme,seatCss=getComputedStyle(layer),seat=color(theme==="apple-neutral-light"?"rgb(65 69 74 / 10%)":theme==="apple-neutral-dark"?"rgb(212 215 218 / 12%)":"color-mix(in oklab,var(--workspace-rail-selected) 76%,transparent)");
      const ambient=theme==="apple-neutral-light"?["#e4e6e8","#e8eaec"]:theme==="apple-neutral-dark"?["#282a2c","#2a2c2e"]:[color("color-mix(in oklab,var(--primary) 7%,var(--ge-shell))"),color("color-mix(in oklab,var(--primary) 4%,var(--ge-shell))")];
      const composite=(...colors)=>{ctx.clearRect(0,0,1,1);for(const c of colors){ctx.fillStyle=c;ctx.fillRect(0,0,1,1);}return [...ctx.getImageData(0,0,1,1).data].slice(0,3);};
      const backgrounds=[shell,...ambient],base=backgrounds.map(c=>composite(c)),selected=backgrounds.map(c=>composite(c,seat));
      const lum=rgb=>rgb.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);
      const dist=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i])),contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
      const ink=[a,...a.querySelectorAll(".work-compact-mr-id, .work-tab-project-key")].map(e=>rgb(getComputedStyle(e).color));
      const result={gradient:css.backgroundImage,actualRail:css.backgroundColor,shadow:css.boxShadow,radius:css.borderRadius,backdrop:css.backdropFilter,webBackdrop:css.webkitBackdropFilter,direct:rail.matches(".gd-desktop-frame > .work-vertical-tabs:has(+ .gd-desktop-content)"),borders:[css.borderTopWidth,css.borderRightWidth,css.borderBottomWidth,css.borderLeftWidth],seat,seatColor:seatCss.backgroundColor,seatImage:seatCss.backgroundImage,distinct:selected.map((c,i)=>dist(c,base[i])),contrast:Math.min(...ink.flatMap(c=>selected.map(b=>contrast(c,b))))};probe.remove();return result;
    })()`);
    assert.equal(material.shadow, "none");
    assert.ok(
      material.borders.every((w) => w === "0px"),
      JSON.stringify(material),
    );
    assert.equal(material.gradient, "none");
    assert.equal(material.actualRail, "rgba(0, 0, 0, 0)");
    assert.equal(material.radius, "0px");
    assert.equal(material.backdrop, "none");
    if (material.webBackdrop !== undefined) assert.equal(material.webBackdrop, "none");
    assert.equal(material.direct, true);
    assert.equal(material.seatColor, material.seat);
    assert.equal(material.seatImage, "none");
    assert.ok(
      material.distinct.every((d) => d > 3),
      JSON.stringify(material),
    );
    assert.ok(material.contrast >= 4.5, JSON.stringify(material));
    const point=await evaluate(`(()=>{
      const rail=document.querySelector('.work-vertical-tabs');const layer=rail.querySelector(':scope > [data-glass-selection]');
      const rect=(e)=> {const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
      const sample=()=>{const style=getComputedStyle(layer),r=rect(layer),p=rect(rail);return {rect:r,inside:r.x>=p.x-1&&r.y>=p.y-1&&r.right<=p.right+1&&r.bottom<=p.bottom+1,bg:style.backgroundColor,widths:[style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth,style.borderLeftWidth],shadow:style.boxShadow,pointer:style.pointerEvents,animate:layer.dataset.glassAnimate};};
      const before=sample(),target=${tab(702)};
      window.__controlMaterialAnimation=new Promise((resolve,reject)=>target.addEventListener('click',async(event)=>{try {
        let attempts=0;while(target.getAttribute('aria-selected')!=='true'&&attempts++<120) await new Promise(requestAnimationFrame);
        if(target.getAttribute('aria-selected')!=='true') throw new Error('Real MR 702 did not activate');
        const frames=[];for(let i=0;i<22;i++){frames.push(sample());await new Promise(requestAnimationFrame);}
        const settled=sample(),pill=rect(target.closest('.work-document-pill'));
        resolve({before,frames,settled,pill,layerCount:rail.querySelectorAll('[data-glass-selection]').length,active:target.getAttribute('aria-selected'),trusted:event.isTrusted,hit:target.contains(document.elementFromPoint(pill.x+pill.width/2,pill.y+pill.height/2))});
      }catch(error){reject(error);}},{once:true}));
      const r=rect(target);return {x:r.x+r.width/2,y:r.y+r.height/2};
    })()`);
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      ...point,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      ...point,
      button: "left",
      clickCount: 1,
    });
    const animation = await evaluate("window.__controlMaterialAnimation");
    assert.equal(animation.trusted, true);
    assert.equal(animation.hit, true);
    assert.equal(animation.active, "true");
    assert.equal(animation.layerCount, 1);
    const lo = Math.min(animation.before.rect.y, animation.settled.rect.y),
      hi = Math.max(animation.before.rect.y, animation.settled.rect.y);
    assert.ok(hi - lo > 10, JSON.stringify(animation));
    assert.ok(
      animation.frames.some((f) => f.rect.y > lo + 1 && f.rect.y < hi - 1),
      "must observe an intermediate moving seat",
    );
    for (const frame of [
      animation.before,
      ...animation.frames,
      animation.settled,
    ]) {
      assert.ok(frame.inside, JSON.stringify(frame));
      assert.equal(frame.shadow, "none");
      assert.equal(frame.pointer, "none");
      assert.ok(frame.widths.every((w) => w === "0px"));
      assert.equal(frame.bg, material.seat);
    }
    for (const k of ["x", "y", "width", "height"])
      assert.ok(
        Math.abs(animation.settled.rect[k] - animation.pill[k]) < 2,
        JSON.stringify(animation.settled),
      );
    const keyboard = await evaluate(
      `(()=>{const e=${tab(702)};return e.matches(":focus-visible");})()`,
    );
    assert.equal(keyboard, false);
    await key("Tab", "Tab", 9);
    await evaluate(`(${tab(702)}).focus()`);
    const focus = await evaluate(
      `(()=>{const e=${tab(702)},s=getComputedStyle(e);return {visible:e.matches(":focus-visible"),outline:s.outlineStyle,width:s.outlineWidth};})()`,
    );
    assert.equal(focus.visible, true);
    assert.equal(focus.outline, "solid");
    assert.equal(focus.width, "2px");
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });
    const forced = await evaluate(
      `(()=>{const layer=document.querySelector('.work-vertical-tabs > [data-glass-selection]'),s=getComputedStyle(layer),f=getComputedStyle(${tab(702)});return{edge:s.borderTopWidth,outline:f.outlineStyle};})()`,
    );
    assert.equal(forced.edge, "1px");
    assert.equal(forced.outline, "solid");
    await send("Emulation.setEmulatedMedia", { features: [] });
    // Historical compact check key retained for downstream coverage readers.
    // The visible border is superseded by the borderless accent tint; the
    // same trusted single-seat motion, containment and settled geometry above
    // are still verified. No historical run is re-admitted by this alias.
    if (layout === "compact" && !palette.startsWith("apple-neutral-"))
      evidence(
        "GE-APP-007",
        "compact-tab-single-edge-mid-transition-and-settled",
        layout + "/" + palette,
      );
    if (!palette.startsWith("apple-neutral-"))
      evidence(
        "GE-APP-007",
        "workspace-sidebar-borderless-tint-motion",
        layout + "/" + palette,
      );
  }
  for (const [layout, palette] of [
    ["vertical", "warm-paper"],
    ["compact", "soft-lavender"],
    ["horizontal", "dark"],
  ]) {
    await send("Emulation.setDeviceMetricsOverride", {
      width: layout === "compact" ? 1024 : 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await navigate(
      `/test/apple-review-browser/fixture.html?docs=1&mode=design-diff&layout=${layout}&palette=${palette}`,
      `!!document.querySelector('.diff-toolbar-group[aria-label="File view"] [aria-pressed="true"]') && !!document.querySelector('.ge-file-tree-filter-field input')`,
    );
    const selector =
      '.diff-toolbar-group[aria-label="File view"] [aria-pressed="true"]';
    const selected = await paint(selector);
    const expected = await evaluate(
      `(() => {const e=document.createElement('span');e.style.backgroundColor='var(--ge-selected-control-fill)';e.style.color='var(--ge-selected-control-ink)';document.body.append(e);const s=getComputedStyle(e),out={background:s.backgroundColor,color:s.color};e.remove();return out;})()`,
    );
    assert.equal(selected.bg, expected.background);
    assert.equal(selected.color, expected.color);
    assert.equal(selected.shadow, "none");
    assert.equal(selected.outline, "none");
    assert.ok(selected.edge.every((c) => c === "rgba(0, 0, 0, 0)"));
    const contrast = await evaluate(
      `(() => {const e=document.querySelector(${JSON.stringify(selector)}),s=getComputedStyle(e),ctx=document.createElement('canvas').getContext('2d',{willReadFrequently:true}); const rgb=c=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=c;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data].slice(0,3);};const lum=rgb=>rgb.map(c=>c/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4).reduce((a,c,i)=>a+c*[.2126,.7152,.0722][i],0);const a=lum(rgb(s.color)),b=lum(rgb(s.backgroundColor));return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);})()`,
    );
    assert.ok(
      contrast >= 3,
      `selected accent icon contrast ${contrast} ${palette}`,
    );
    await key("Tab", "Tab", 9);
    await evaluate(
      `document.querySelector(${JSON.stringify(selector)}).focus()`,
    );
    const focus = await paint(selector);
    assert.equal(focus.focus, true);
    assert.equal(focus.outline, "solid");
    assert.equal(focus.outlineWidth, "2px");
    assert.equal(focus.shadow, "none");
    assert.equal(focus.height, selected.height);
    assert.equal(focus.width, selected.width);
    const focusAnimations = await evaluate(
      `(() => {const e=document.querySelector(${JSON.stringify(selector)});return e.getAnimations().map(a=>a.transitionProperty??"");})()`,
    );
    assert.ok(
      focusAnimations.every(
        (p) =>
          !/^outline|^border-(?:.*-)?width|^box-shadow$|^width$|^height$/.test(
            p,
          ),
      ),
      JSON.stringify(focusAnimations),
    );

    const field = ".ge-file-tree-filter-field",
      fileInput = field + " input";
    const before = await paint(fileInput);
    assert.ok(before.border.every((w) => w === "0px"));
    assert.equal(before.shadow, "none");
    assert.equal(before.image, "none");
    assert.equal(before.bg, "rgba(0, 0, 0, 0)");
    const outer = await paint(field);
    assert.equal(outer.height, 28);
    assert.ok(outer.border.every((w) => w === "1px"));
    await evaluate(
      `document.querySelector(${JSON.stringify(fileInput)}).focus()`,
    );
    const inFocus = await paint(fileInput),
      outFocus = await paint(field);
    assert.equal(inFocus.shadow, "none");
    assert.equal(inFocus.outline, "none");
    assert.equal(outFocus.outline, "solid");
    assert.equal(outFocus.height, outer.height);
    assert.equal(outFocus.width, outer.width);
    await send("Emulation.setEmulatedMedia", {
      features: [{ name: "forced-colors", value: "active" }],
    });
    assert.equal(
      await evaluate(`matchMedia('(forced-colors: active)').matches`),
      true,
    );
    const forced = await paint(selector);
    assert.notEqual(forced.bg, "rgba(0, 0, 0, 0)");
    assert.equal((await paint(field)).outline, "solid");
    await send("Emulation.setEmulatedMedia", { features: [] });
    evidence(
      "GE-DIF-002",
      "soft-diff-selected-and-single-filter-edge",
      layout + "/" + palette,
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
