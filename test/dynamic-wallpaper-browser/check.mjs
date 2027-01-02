import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

// Independent actual Canvas2D/controller qualification. Transpile only the
// two leaf TypeScript modules; no App/WebDriver/package rebuild or network.
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const sources = ["dynamic-wallpapers", "dynamic-wallpaper-runtime"];
let modules = "";
for (const name of sources) {
  const source = await readFile(
    path.join(root, "src/features/appearance", name + ".ts"),
    "utf8",
  );
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  }).outputText;
  modules += `modules["./${name}"]={exports:{}};(function(exports,require){${compiled}\n})(modules["./${name}"].exports,require);\n`;
}
// Optional private original approved visual compares exact 1200x540 phase-0 pixels.
// Repository CI needs no private asset or fixture.
let reference = "";
if (process.env.GE_DYNAMIC_PREVIEW_REFERENCE) {
  const html = await readFile(process.env.GE_DYNAMIC_PREVIEW_REFERENCE, "utf8");
  const palette = html.match(/const P=(\[[\s\S]*?\]);/)?.[1];
  const functions = html.slice(
    html.indexOf("function grad("),
    html.indexOf("const code=document"),
  );
  assert.ok(palette?.length && functions.includes("function paint("));
  reference = `const P=${palette};const TAU=Math.PI*2,sin=Math.sin,cos=Math.cos;${functions}window.approvedPaint=paint;`;
}
const tmp = await mkdtemp(path.join(tmpdir(), "ge-dynamic-runtime-"));
const htmlPath = path.join(tmp, "fixture.html");
await writeFile(
  htmlPath,
  `<!doctype html><meta charset=utf-8><style>body{margin:0;height:1800px}canvas{display:block;width:400px;height:200px}</style><canvas id="wall"></canvas><canvas id="other"></canvas><script>const modules={};const require=id=>modules[id].exports;${modules}window.wallpapers=require("./dynamic-wallpapers");window.runtime=require("./dynamic-wallpaper-runtime");${reference}</script>`,
);
const chrome = process.env.GE_CHROME || "chromium";
const proc = spawn(
  chrome,
  [
    "--headless",
    "--no-sandbox",
    "--no-zygote",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--disable-breakpad",
    "--disk-cache-size=1",
    "--media-cache-size=1",
    "--remote-debugging-port=0",
    `--user-data-dir=${tmp}/profile`,
    "about:blank",
  ],
  { stdio: ["ignore", "ignore", "pipe"] },
);
let ws;
try {
  let port;
  proc.stderr.on("data", (d) => {
    port ??= String(d).match(/DevTools listening on (ws:\/\/[^\s]+)/)?.[1];
  });
  for (let i = 0; i < 200 && !port; i++) await sleep(25);
  assert.ok(port, "Chrome DevTools");
  const pages = await (
    await fetch("http://" + new URL(port).host + "/json/list")
  ).json();
  ws = new WebSocket(pages.find((x) => x.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let sequence = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) {
      const p = pending.get(m.id);
      if (p) {
        pending.delete(m.id);
        m.error ? p[1](m.error) : p[0](m.result);
      }
    }
  };
  const cmd = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++sequence;
      pending.set(n, [resolve, reject]);
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const ev = async (expression) => {
    const r = await cmd("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (r.exceptionDetails) throw Error(JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  await cmd("Page.enable");
  await cmd("Emulation.setDeviceMetricsOverride", {
    width: 900,
    height: 700,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cmd("Page.navigate", { url: pathToFileURL(htmlPath).href });
  for (let i = 0; i < 200; i++) {
    if (await ev("!!window.wallpapers").catch(() => false)) break;
    await sleep(25);
  }
  const outcomes = await ev(`(() => {
    const {DYNAMIC_WALLPAPERS,paintDynamicWallpaper,TAU}=wallpapers;
    const c=document.createElement("canvas"),g=c.getContext("2d");c.width=240;c.height=135;
    const results=[];
    for (const [i,p] of DYNAMIC_WALLPAPERS.entries()){
      const picture=(phase)=>{paintDynamicWallpaper(g,c.width,c.height,p.id,phase);return c.toDataURL()};
      const a=picture(0),b=picture(.8),same=picture(0),wrap=picture(TAU);
      let reference=null;
      if(window.approvedPaint){
        c.width=1200;c.height=540;
        const approved=c.getContext("2d");
        window.approvedPaint(approved,1200,540,i,0);
        const old=c.toDataURL();
        paintDynamicWallpaper(approved,1200,540,p.id,0);
        reference=old===c.toDataURL();
        c.width=240;c.height=135;
      }
      results.push({id:p.id,animated:a!==b,deterministic:a===same,wrap:a===wrap,reference});
    }
    return results;
  })()`);
  assert.equal(outcomes.length, 20);
  assert.ok(
    outcomes.every((x) => x.animated && x.deterministic && x.wrap),
    JSON.stringify(outcomes),
  );
  if (process.env.GE_DYNAMIC_PREVIEW_REFERENCE)
    assert.ok(
      outcomes.every((x) => x.reference),
      JSON.stringify(outcomes),
    );
  // Actual attached owner with real rAF, observers, visibility CSS and media.
  // Track callbacks without replacing real timestamps or fabricating paints.
  await ev(`(() => {window.outstanding=new Set();window.maxOutstanding=0;const raf=window.requestAnimationFrame.bind(window),cancel=window.cancelAnimationFrame.bind(window);
    window.requestAnimationFrame=cb=>{let handle=raf(t=>{outstanding.delete(handle);cb(t)});outstanding.add(handle);maxOutstanding=Math.max(maxOutstanding,outstanding.size);return handle};
    window.cancelAnimationFrame=handle=>{outstanding.delete(handle);cancel(handle)};
    window.owner=runtime.attachDynamicWallpaper(wall,"dawn-horizon");
  })()`);
  async function stable(condition, label) {
    for (let i = 0; i < 100; i++) {
      if (await ev(condition)) return;
      await sleep(30);
    }
    throw Error(label);
  }
  await stable(
    "wall.width===400&&outstanding.size===1",
    "actual owner started",
  );
  const first = await ev("wall.toDataURL()");
  await sleep(180);
  assert.notEqual(await ev("wall.toDataURL()"), first);
  async function stopped(label) {
    await stable("outstanding.size===0", label);
    const seen = await ev("wall.toDataURL()");
    await sleep(160);
    assert.equal(await ev("wall.toDataURL()"), seen, label);
  }
  for (const blocker of ["paused", "minimized", "lowPower", "visible"]) {
    const value = blocker === "visible" ? "false" : "true";
    await ev(`owner.update("dawn-horizon",{${blocker}:${value}})`);
    await stopped(blocker);
    await ev('owner.update("dawn-horizon",{})');
    await stable("outstanding.size===1", blocker + " resumed");
  }
  await cmd("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: "reduce" }],
  });
  await stopped("reduced motion");
  await cmd("Emulation.setEmulatedMedia", { features: [] });
  await stable("outstanding.size===1", "reduced motion resumed");
  await ev("window.scrollTo(0,1500)");
  await stopped("intersection off-screen");
  await ev("window.scrollTo(0,0)");
  await stable("outstanding.size===1", "intersection resumed");
  await ev('wall.style.width="600px";wall.style.height="300px"');
  await stable("wall.width===600&&wall.height===300", "resize");
  await ev(
    'window.otherOwner=runtime.attachDynamicWallpaper(other,"pastel-atmosphere")',
  );
  await stable("outstanding.size===1", "second canvas owner");
  await stoppedOld();
  async function stoppedOld() {
    const seen = await ev("wall.toDataURL()");
    await sleep(180);
    assert.equal(await ev("wall.toDataURL()"), seen, "retired canvas");
  }
  assert.equal(await ev("maxOutstanding"), 1);
  await ev("otherOwner.dispose()");
  await stable("outstanding.size===0", "disposed all");
  console.log(
    JSON.stringify({
      outcomes,
      actualOwner: "passed",
      blockers: [
        "paused",
        "minimized signal",
        "lowPower signal",
        "visibility signal",
        "reduced-motion media",
        "intersection",
      ],
      resize: true,
      oneOwner: true,
      dispose: true,
    }),
  );
} finally {
  ws?.close();
  proc.kill();
  await Promise.race([
    new Promise((resolve) => proc.once("exit", resolve)),
    sleep(1000),
  ]);
  await rm(tmp, { recursive: true, force: true, maxRetries: 3 });
}
