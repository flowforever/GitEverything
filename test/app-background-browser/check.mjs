// Actual AppBackgroundShell on the three shared production-component fixtures.
// No build, app packaging, native proof, synthetic style overrides, or private media.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  DARK_THEMES,
  LIGHT_THEMES,
} from "../../src/lib/extensions/appearance-theme-resources.ts";
import {
  assertSemanticDiff,
  diffSemanticProbe,
} from "../theme-surface-probe.mjs";

const shared = process.env.GE_VISUAL_FIXTURE_DIST;
assert.ok(shared, "Reuse existing build: GE_VISUAL_FIXTURE_DIST required");
const dist = path.resolve(shared);
const broad = process.env.GE_BACKGROUND_MATRIX === "1";
const output = process.env.GE_BACKGROUND_OUTPUT;
assert.ok(output && path.isAbsolute(output), "Absolute report path required");
const sourceIdentity = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const sourceTree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], {
  encoding: "utf8",
}).trim();
if (process.env.GITHUB_SHA)
  assert.equal(sourceIdentity, process.env.GITHUB_SHA);
assert.equal(LIGHT_THEMES.length, 11);
assert.equal(DARK_THEMES.length, 11);
const dirs = {
  desktop: "desktop-layout-browser",
  repo: "apple-repo-browser",
  review: "apple-review-browser",
};
const fixtureHashes = {};
for (const d of Object.values(dirs)) {
  const relative = "test/" + d + "/fixture.html";
  fixtureHashes[relative] = createHash("sha256")
    .update(await readFile(path.join(dist, relative)))
    .digest("hex");
}
const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-app-background-"));
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};
const server = createServer((req, res) => {
  try {
    assert.equal(req.method, "GET");
    const file = path.resolve(
      dist,
      "." + decodeURIComponent(new URL(req.url, "http://localhost").pathname),
    );
    assert.ok(file.startsWith(dist + path.sep));
    const stream = createReadStream(file);
    stream.once("error", () => {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    });
    stream.once("open", () => {
      res.setHeader(
        "Content-Type",
        mime[path.extname(file)] ?? "application/octet-stream",
      );
      stream.pipe(res);
    });
  } catch {
    res.writeHead(400);
    res.end();
  }
});
let chrome, socket;
const results = [];
let lifecycle = null;
let fatal = null;
const KEY = "gd-app-background-v1";
const layouts = ["horizontal", "vertical", "compact"];
// Same 13 actual page routes as the approved main matrix (the extra commit
// detail and Settings subpanels remain covered by the original 1062 matrix).
const scenes = [
  [
    "my-works",
    "desktop",
    "page=mywork&aggregate=1",
    "[data-my-work-url]",
    ".work-list",
  ],
  [
    "repositories",
    "desktop",
    "page=repositories&folder-grid=1",
    ".repositories-grid-card",
    ".repositories-card",
  ],
  [
    "repo-changes",
    "repo",
    "mode=changes",
    ".ge-repo-detail-pane",
    ".ge-repo-list-pane",
  ],
  [
    "repo-merge-requests",
    "repo",
    "mode=pulls",
    ".repo-pr-list",
    ".ge-repo-list-pane",
  ],
  [
    "repo-worktrees",
    "repo",
    "mode=worktrees",
    ".ge-worktrees-table",
    ".ge-worktrees-table",
  ],
  [
    "repo-tags",
    "repo",
    "mode=tags",
    ".ge-repo-list-pane",
    ".ge-repo-list-pane",
  ],
  [
    "repo-history",
    "repo",
    "mode=history",
    ".ge-history-row",
    ".ge-repo-list-pane",
  ],
  [
    "mr-conversation",
    "review",
    "mode=conversation",
    ".review-conversation-content",
    ".review-conversation-panel",
  ],
  [
    "mr-commits",
    "review",
    "mode=commits",
    '.ge-mr-selected-commit .ge-history-overview button[title="src/navigation/first-commit.ts"]',
    ".ge-mr-commits-rail",
  ],
  [
    "mr-changes",
    "review",
    "mode=design-diff",
    ".diff-tailwindcss-wrapper",
    ".gd-workspace-list-rail",
  ],
  [
    "mr-review",
    "review",
    "mode=review-center",
    ".review-center-card",
    ".review-center-card",
  ],
  [
    "all-worktrees",
    "desktop",
    "page=all-worktrees",
    ".ge-worktrees-grid-all",
    ".ge-worktrees-table",
  ],
  [
    "settings",
    "desktop",
    "page=settings&panel=appearance&docs=settings",
    "[data-settings-anchor='app-background']",
    ".gd-section-rail",
  ],
];
const representative = scenes.filter((x) =>
  ["my-works", "repo-changes", "mr-changes"].includes(x[0]),
);
const expected = broad ? 258 : 18;
async function until(fn, label, timeout = 15_000) {
  const expires = Date.now() + timeout;
  while (Date.now() < expires) {
    const value = await fn();
    if (value) return value;
    await delay(35);
  }
  throw Error("Timed out: " + label);
}
try {
  await new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  chrome = spawn(
    process.env.CHROME_BIN || "google-chrome",
    [
      "--headless",
      "--no-sandbox",
      "--no-zygote",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--remote-debugging-port=0",
      "--user-data-dir=" + scratch,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let stderr = "",
    browserError;
  chrome.on("error", (error) => {
    browserError = error;
  });
  chrome.stderr.on("data", (data) => {
    stderr = (stderr + data).slice(-16_384);
  });
  const endpoint = await until(() => {
    if (browserError) throw browserError;
    if (chrome.exitCode !== null) throw Error("Chrome exited: " + stderr);
    return stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
  }, "Chrome DevTools");
  const targets = await (
    await fetch("http://" + new URL(endpoint).host + "/json/list")
  ).json();
  socket = new WebSocket(
    targets.find((x) => x.type === "page").webSocketDebuggerUrl,
  );
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let sequence = 0;
  const pending = new Map();
  socket.onmessage = (event) => {
    const m = JSON.parse(event.data);
    if (m.id) {
      const p = pending.get(m.id);
      if (p) {
        pending.delete(m.id);
        clearTimeout(p.timer);
        m.error
          ? p.reject(Error(JSON.stringify(m.error)))
          : p.resolve(m.result);
      }
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence,
        timer = setTimeout(() => {
          pending.delete(id);
          reject(Error("CDP timeout: " + method));
        }, 20_000);
      pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  await send("Page.enable");
  await send("Page.bringToFront");
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const media = (mode, features = []) =>
    send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-color-scheme", value: mode }, ...features],
    });
  const origin = "http://127.0.0.1:" + server.address().port;
  async function settle() {
    await evaluate(
      "document.fonts.ready.then(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))))",
    );
  }
  async function setPreference(prefs) {
    // Exact persisted production preference, using the same storage notification
    // that the real host subscribes to. No CSS/style/DOM overrides.
    await evaluate(
      `(()=>{const key=${JSON.stringify(KEY)},oldValue=localStorage.getItem(key),newValue=${JSON.stringify(JSON.stringify(prefs))};localStorage.setItem(key,newValue);window.dispatchEvent(new StorageEvent("storage",{key,oldValue,newValue,storageArea:localStorage,url:location.href}));})()`,
    );
  }
  const off = { version: 1, mode: "off" };
  async function navigate(scene, palette, mode, layout) {
    const [name, kind, q, selector] = scene;
    const url =
      origin +
      "/test/" +
      dirs[kind] +
      "/fixture.html?layout=" +
      layout +
      "&palette=" +
      palette +
      "&theme=" +
      mode +
      "&" +
      (kind === "desktop" ? "" : "docs=1&") +
      (kind === "repo" ? "visual-matrix=1&" : "") +
      q;
    await send("Page.navigate", { url });
    await send("Page.bringToFront");
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)}&&document.documentElement.dataset.theme===${JSON.stringify(palette)}&&document.querySelector(".work-layout-toggle")?.dataset.layout===${JSON.stringify(layout)}&&!!document.querySelector(${JSON.stringify(selector)})&&!!document.querySelector(".gd-desktop-shell")`,
        ).catch(() => false),
      name + "/" + palette + "/" + layout,
    );
    await setPreference(off);
    await until(
      () =>
        evaluate(
          '!document.querySelector("[data-app-background=active]")&&!document.querySelector(".ge-wallpaper-layer")',
        ),
      "Off",
    );
    await settle();
    await delay(220);
  }
  const state = (anchor) =>
    evaluate(`(()=>{
    const shell=document.querySelector(".gd-desktop-shell"), layer=shell?.querySelector(":scope > .ge-wallpaper-layer"), root=getComputedStyle(document.documentElement);
    const visible=e=>!!e&&e.getClientRects().length>0&&getComputedStyle(e).visibility!=="hidden";
    const first=sel=>[...document.querySelectorAll(sel)].find(visible);
    const rect=e=>{const r=e?.getBoundingClientRect();return r?[r.x,r.y,r.width,r.height]:null};
    const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
    const rgba=css=>{c.clearRect(0,0,1,1);c.fillStyle="rgba(0,0,0,0)";c.fillStyle=css;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data]};
    const code=first(".diff-tailwindcss-wrapper"), statuses=[...document.querySelectorAll('[data-slot="badge"], [data-discussion-count]')].filter(visible).slice(0,30).map(e=>{const s=getComputedStyle(e);return {text:e.textContent,foreground:s.color,background:s.backgroundColor,opacity:s.opacity}});
    const hits=[...shell.querySelectorAll("button")].filter(e=>{const r=e.getBoundingClientRect();return !e.disabled&&r.width>0&&r.height>0&&r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}).slice(0,10).map(e=>{const r=e.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2,e.getAttribute("aria-label")||e.textContent.trim()]});
    const canvas=layer?.querySelector("canvas"),image=layer?.querySelector("img");
    const colors=canvas&&canvas.width>0&&canvas.height>0?[...Array(9)].map((_,i)=>[...canvas.getContext("2d").getImageData(Math.floor(canvas.width*(.1+(i%3)*.4)),Math.floor(canvas.height*(.1+Math.floor(i/3)*.4)),1,1).data].join(",")):[];
    const layerStyle=layer&&getComputedStyle(layer);
    const hasDiff=["--diff-add-content--","--diff-del-content--","--diff-plain-content--"].every(k=>!!first('td[style*="'+k+'"]'));
    return {geometry:{shell:rect(shell),content:rect(first(".gd-desktop-content")),anchor:rect(first(${JSON.stringify(anchor)})),rail:rect(first(".work-document-strip")),layout:rect(first(".work-layout-toggle"))},theme:root.getPropertyValue("--primary").trim(),overflow:document.documentElement.scrollWidth>innerWidth+1,statuses,hits,
      layer:layer&&{rect:rect(layer),opacity:layerStyle.opacity,pointer:layerStyle.pointerEvents,z:layerStyle.zIndex,hidden:layer.getAttribute("aria-hidden"),active:shell.dataset.appBackground,visibility:getComputedStyle(shell).getPropertyValue("--ge-wall-visibility").trim(),tint:getComputedStyle(shell).getPropertyValue("--ge-wall-panel-tint").trim(),canvasId:canvas?.dataset.dynamicWallpaper,canvasPaint:new Set(colors).size,canvasSize:canvas&&[canvas.width,canvas.height],imageDecoded:!!(image?.complete&&image.naturalWidth>0&&image.naturalHeight>0),wash:!!layer.querySelector(".ge-wallpaper-wash")},code:code&&{bg:rgba(getComputedStyle(code).backgroundColor),opacity:getComputedStyle(code).opacity},hasDiff};
  })()`);
  const sameGeometry = (a, b) => {
    for (const key of Object.keys(a)) {
      if (a[key] === null || b[key] === null) {
        assert.equal(a[key], b[key], key);
        continue;
      }
      for (let i = 0; i < 4; i++)
        assert.ok(
          Math.abs(a[key][i] - b[key][i]) <= 1,
          `${key}: ${a[key]} -> ${b[key]}`,
        );
    }
  };
  // Small actual compositor crops at stable shell edge and an interior reading
  // surface. No screenshot storage or full matrix duplication.
  async function crops(anchor) {
    const hashes = [];
    const [ax, ay, aw, ah] = anchor;
    const clamp = (n, limit) => Math.max(0, Math.min(limit, Math.round(n)));
    for (const [x, y] of [
      [1, 80],
      [1, 850],
      [1434, 80],
      [clamp(ax + 8, 1436), clamp(ay + 8, 888)],
      [clamp(ax + Math.min(aw - 10, 20), 1436), clamp(ay + ah - 18, 888)],
    ]) {
      const r = await send("Page.captureScreenshot", {
        format: "png",
        captureBeyondViewport: false,
        clip: { x, y, width: 4, height: 12, scale: 1 },
      });
      hashes.push(createHash("sha256").update(r.data).digest("hex"));
    }
    return hashes;
  }
  async function checkCase(scene, palette, mode, layout) {
    const [name, , , , anchor] = scene;
    await navigate(scene, palette, mode, layout);
    const baseline = await state(anchor);
    assert.ok(
      baseline.geometry.anchor && baseline.geometry.content,
      "actual anchor/content",
    );
    assert.ok(!baseline.layer, "Off shell has no wallpaper layer");
    const diffBefore = baseline.hasDiff
      ? await evaluate(diffSemanticProbe)
      : null;
    if (name === "mr-changes") assert.ok(diffBefore, "real change cells");
    const before = await crops(baseline.geometry.anchor);
    const dynamic = name === "mr-changes" || name === "repo-changes";
    const selection = dynamic
      ? { kind: "dynamic", id: "northern-lights" }
      : { kind: "static", id: "blue-waves" };
    await setPreference({
      version: 1,
      mode: "manual",
      manual: selection,
      pauseMotion: true,
    });
    await until(async () => {
      const a = await state(anchor);
      return (
        a.layer?.active === "active" &&
        (dynamic
          ? a.layer.canvasId === selection.id && a.layer.canvasPaint > 1
          : a.layer.imageDecoded)
      );
    }, "actual wallpaper decode/paint");
    await settle();
    const actual = await state(anchor);
    assert.equal(actual.layer.pointer, "none");
    assert.equal(actual.layer.hidden, "true");
    assert.equal(actual.layer.z, "-1");
    assert.equal(actual.layer.opacity, "1");
    assert.ok(actual.layer.wash);
    sameGeometry(baseline.geometry, actual.geometry);
    sameGeometry(
      { shell: actual.geometry.shell },
      { shell: actual.layer.rect },
    );
    assert.equal(actual.theme, baseline.theme, "theme accent unchanged");
    assert.equal(
      actual.overflow,
      baseline.overflow,
      "viewport overflow unchanged",
    );
    assert.deepEqual(
      actual.statuses,
      baseline.statuses,
      "semantic status badge paint unchanged",
    );
    assert.equal(actual.layer.visibility, mode === "light" ? "45%" : "40%");
    assert.equal(actual.layer.tint, mode === "light" ? "78%" : "82%");
    if (actual.code) {
      assert.equal(actual.code.bg[3], 255, "code surface opaque");
      assert.equal(actual.code.opacity, "1");
    }
    if (diffBefore) {
      const after = await evaluate(diffSemanticProbe);
      assertSemanticDiff(assert, after);
      assert.deepEqual(
        after,
        diffBefore,
        "real add/delete/plain/syntax colors and dark contrast unchanged",
      );
    }
    if (baseline.hits.length > 0) {
      assert.ok(
        await evaluate(
          `(()=>${JSON.stringify(baseline.hits)}.every(([x,y,label])=>{const hit=document.elementFromPoint(x,y),b=hit?.closest("button");return !!b&&(b.getAttribute("aria-label")||b.textContent.trim())===label}))()`,
        ),
        "existing controls remain hit-testable",
      );
    }
    const after = await crops(baseline.geometry.anchor);
    // An opaque page can cover every sampled point. Record this separately;
    // the representative scene roster must still prove actual composited
    // background pixels in all palette/layout combinations.
    const composited = after.some((h, i) => h !== before[i]);
    let materialChanged = false;
    if (name === "mr-changes") {
      // Prove the active material itself is composited, not just a changed
      // shell tint. Keep the same active shell/tokens, switch to a second
      // deterministic paused material with a distinct approved palette.
      await setPreference({
        version: 1,
        mode: "manual",
        manual: { kind: "dynamic", id: "desert-light" },
        pauseMotion: true,
      });
      await until(async () => {
        const a = await state(anchor);
        return (
          a.layer?.active === "active" &&
          a.layer.canvasId === "desert-light" &&
          a.layer.canvasPaint > 1
        );
      }, "second actual material");
      await settle();
      const alternate = await state(anchor);
      sameGeometry(actual.geometry, alternate.geometry);
      assert.equal(alternate.theme, actual.theme);
      assert.equal(alternate.layer.visibility, actual.layer.visibility);
      assert.equal(alternate.layer.tint, actual.layer.tint);
      assert.deepEqual(await evaluate(diffSemanticProbe), diffBefore);
      const alternatePixels = await crops(baseline.geometry.anchor);
      materialChanged = alternatePixels.some((h, i) => h !== after[i]);
      assert.ok(
        materialChanged,
        "Active wallpaper material changes actual compositor pixels",
      );
    }
    await setPreference(off);
    await until(
      () =>
        evaluate(
          '!document.querySelector(".ge-wallpaper-layer")&&!document.querySelector("[data-app-background=active]")',
        ),
      "Off restored",
    );
    await settle();
    sameGeometry(baseline.geometry, (await state(anchor)).geometry);
    return {
      source: selection,
      geometry: actual.geometry,
      composited,
      materialChanged,
      code: !!actual.code,
      diff: !!diffBefore,
      statusChecks: actual.statuses.length,
    };
  }
  for (const mode of ["light", "dark"]) {
    const neutral = "apple-neutral-" + mode;
    await media(mode);
    for (const palette of broad
      ? mode === "light"
        ? LIGHT_THEMES
        : DARK_THEMES
      : [neutral]) {
      for (const layout of layouts) {
        const roster = broad && palette === neutral ? scenes : representative;
        for (const scene of roster) {
          const key = { palette, layout, page: scene[0] };
          try {
            results.push({
              ...key,
              ...(await checkCase(scene, palette, mode, layout)),
              pass: true,
            });
          } catch (error) {
            results.push({
              ...key,
              pass: false,
              error: String(error?.stack || error).slice(0, 2400),
            });
          }
        }
      }
    }
  }
  // Actual Appearance controls, with trusted pointer input, prove device-local
  // persistence and the one animated shell owner; gallery thumbnails are stills.
  await media("light");
  await navigate(scenes.at(-1), "apple-neutral-light", "light", "vertical");
  const section = '[data-settings-anchor="app-background"]';
  async function click(label, within = section) {
    const point = await evaluate(
      `(()=>{const b=[...document.querySelectorAll(${JSON.stringify(within)}+" button")].find(e=>e.textContent.trim()===${JSON.stringify(label)}&&!e.disabled);if(!b)return null;b.scrollIntoView({block:"center"});const r=b.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return b.contains(document.elementFromPoint(x,y))?{x,y}:null})()`,
    );
    assert.ok(point, "Actual Appearance control: " + label);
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
  }
  const assets = await evaluate(
    `(async()=>{const images=[...document.querySelectorAll(${JSON.stringify(section + ' [aria-label="Default images"] img')})];return Promise.all(images.map(async e=>{const i=new Image();i.src=e.src;await i.decode();return {path:new URL(i.src).pathname,width:i.naturalWidth,height:i.naturalHeight}}))})()`,
  );
  assert.equal(assets.length, 20);
  assert.equal(new Set(assets.map((x) => x.path)).size, 20);
  assert.ok(assets.every((x) => x.width > 0 && x.height > 0));
  await click("Dusk lake");
  await until(
    () =>
      evaluate(
        'document.querySelector("[data-app-background=active] .ge-wallpaper-media")?.naturalWidth>0',
      ),
    "actual image selection",
  );
  assert.equal(
    await evaluate(
      `JSON.parse(localStorage.getItem(${JSON.stringify(KEY)})).manual.id`,
    ),
    "dusk-lake",
  );
  await click("Dynamic wallpapers · 20");
  await until(
    () =>
      evaluate(
        `document.querySelectorAll(${JSON.stringify(section + ' [aria-label="Dynamic wallpapers"] button')}).length===20`,
      ),
    "dynamic gallery",
  );
  await click("Dawn Horizon");
  await until(
    () =>
      evaluate(
        'document.querySelector("[data-dynamic-wallpaper=dawn-horizon]")?.width>300',
      ),
    "selected actual canvas",
  );
  const sample = () =>
    evaluate(
      `(()=>{const c=document.querySelector("[data-dynamic-wallpaper=dawn-horizon]"),g=c?.getContext("2d");if(!g)return null;let hash=0;for(let y=1;y<8;y++)for(let x=1;x<8;x++)for(const v of g.getImageData(Math.floor(c.width*x/8),Math.floor(c.height*y/8),1,1).data)hash=(Math.imul(hash,31)+v)|0;return hash})()`,
    );
  assert.equal(
    await evaluate(
      'document.querySelectorAll("[data-dynamic-wallpaper]").length',
    ),
    1,
  );
  let frame = await sample();
  await until(
    async () => (await sample()) !== frame,
    "actual dynamic active frames",
  );
  await click("Motion on");
  await delay(100);
  frame = await sample();
  await delay(220);
  assert.equal(await sample(), frame, "actual pause control");
  await click("Motion off");
  await until(async () => (await sample()) !== frame, "actual resume control");
  await media("light", [{ name: "prefers-reduced-motion", value: "reduce" }]);
  await delay(100);
  frame = await sample();
  await delay(220);
  assert.equal(await sample(), frame, "reduced-motion freeze");
  await media("light", [{ name: "forced-colors", value: "active" }]);
  await until(
    () => evaluate('!document.querySelector(".ge-wallpaper-layer")'),
    "forced-colors fallback",
  );
  await media("light");
  await until(
    () =>
      evaluate(
        '!!document.querySelector("[data-dynamic-wallpaper=dawn-horizon]")',
      ),
    "normal paint restored",
  );
  await click("Off");
  await until(
    () => evaluate('!document.querySelector(".ge-wallpaper-layer")'),
    "actual Off",
  );
  assert.equal(
    await evaluate(
      `JSON.parse(localStorage.getItem(${JSON.stringify(KEY)})).mode`,
    ),
    "off",
  );
  lifecycle = {
    assets,
    actualControls: true,
    dynamicOwner: true,
    pauseResume: true,
    reducedMotion: true,
    forcedColors: true,
    off: true,
  };
  assert.equal(results.length, expected);
  const failures = results.filter((x) => !x.pass);
  // At least one representative surface actually exposes composited wallpaper
  // pixels for every palette/layout; do not accept canvas bytes alone.
  const groups = new Map();
  for (const r of results) {
    if (!representative.some((x) => x[0] === r.page)) continue;
    const key = r.palette + "/" + r.layout;
    groups.set(
      key,
      (groups.get(key) ?? false) || (r.pass && r.materialChanged),
    );
  }
  assert.equal(groups.size, broad ? 66 : 6);
  assert.ok(
    [...groups.values()].every(Boolean),
    "Actual compositor crop unchanged for a palette/layout",
  );
  assert.deepEqual(failures, [], "App Background renderer failures");
} catch (error) {
  fatal = String(error?.stack || error);
  throw error;
} finally {
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(
    output,
    JSON.stringify(
      {
        sourceIdentity,
        sourceTree,
        fixtureHashes,
        broad,
        expected,
        actual: results.length,
        results,
        lifecycle,
        fatal,
        nativeVerification: false,
      },
      null,
      2,
    ) + "\n",
  );
  socket?.close();
  chrome?.kill();
  if (chrome)
    await Promise.race([
      new Promise((r) => chrome.once("exit", r)),
      delay(1000),
    ]);
  await new Promise((r) => server.close(r));
  await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
}
