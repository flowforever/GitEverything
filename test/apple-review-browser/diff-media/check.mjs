// Production RemotePrView retained MR revision E2E, using real Chromium input and
// a strict synthetic Forge/native storage boundary.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { build } from "vite";

// Record only after the corresponding real renderer assertions have run.
const evidence = (id, check, variant) =>
  console.log("GE_RENDERER_CHECK " + JSON.stringify({ id, check, variant }));

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-diff-media-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_DIFF_MEDIA_FIXTURE_DIST;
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
  if (process.env.GE_DIFF_MEDIA_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_DIFF_MEDIA_REUSE needs GE_DIFF_MEDIA_FIXTURE_DIST",
    );
    await readFile(
      path.join(dist, "test/apple-review-browser/diff-media/fixture.html"),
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
            "test/apple-review-browser/diff-media/fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved Diff media fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/diff-media/fixture.html`;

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
        'document.body?.innerText.includes("Immutable media fixture overview")',
      ),
    "MR conversation",
  );
  await section("files");
  const head = "a".repeat(40),
    base = "b".repeat(40);
  const select = async (path) =>
    mouse(
      await hitElement(
        `document.querySelector('[role="treeitem"][data-path="${path}"]')`,
        path,
      ),
    );
  const marker = (path) =>
    `document.querySelector('[data-diff-file-path="${path}"][data-diff-head-sha="${head}"]')`;
  const checkLine = async (path, side, num, content) => {
    await until(
      () =>
        evaluate(
          `(()=>{const m=${marker(path)};if(!m)return false;const n=[...m.querySelectorAll('td.diff-line-${side}-num, td.diff-line-num')].find(e=>e.querySelector('[data-line-num="${num}"] , [data-line-${side}-num="${num}"]'));return n?.nextElementSibling?.querySelector('[data-template]')?.textContent===${JSON.stringify(content)}})()`,
        ),
      path + " " + side + " " + num + " exact line",
    );
  };
  const noSide = async (path, side) =>
    assert.equal(
      await evaluate(
        `[...(${marker(path)})?.querySelectorAll('td.diff-line-${side}-num [data-line-num], td.diff-line-num [data-line-${side}-num]')??[]].some(e=>Number(e.getAttribute("data-line-num")??e.getAttribute("data-line-${side}-num"))>0)`,
      ),
      false,
    );
  const noWrite = async () =>
    assert.equal(
      await evaluate("document.documentElement.dataset.refreshViolation"),
      "",
    );
  const counts = async (path, a, d) => {
    const label = await evaluate(
      `document.querySelector('[role="treeitem"][data-path="${path}"]')?.innerText`,
    );
    console.log("Tree row", path, JSON.stringify(label));
    assert.ok(label?.includes(path));
    assert.equal(
      await evaluate(
        `document.querySelector('[role="treeitem"][data-path="${path}"] [data-file-tree-status] .sr-only')?.textContent.trim().replace(/\\s+/g," ")`,
      ),
      `${a} ${a === 1 ? "line" : "lines"} added, ${d} ${d === 1 ? "line" : "lines"} deleted`,
    );
  };
  await select("added.ts");
  await checkLine("added.ts", "new", 1, "export const created = 42;");
  await checkLine("added.ts", "new", 2, "// created tail");
  await noSide("added.ts", "old");
  await counts("added.ts", 2, 0);
  await select("deleted.ts");
  await checkLine("deleted.ts", "old", 1, "export const removed = 99;");
  await noSide("deleted.ts", "new");
  await counts("deleted.ts", 0, 1);
  await select("modified.ts");
  await checkLine("modified.ts", "old", 2, "export const updated = 10;");
  await checkLine("modified.ts", "new", 2, "export const updated = 20;");
  await counts("modified.ts", 1, 1);
  await select("renamed.ts");
  await checkLine("renamed.ts", "old", 2, "export const renamed = 30;");
  await checkLine("renamed.ts", "new", 2, "export const renamed = 31;");
  assert.equal(
    await evaluate(
      `(${marker("renamed.ts")})?.getAttribute("data-diff-old-file-path")`,
    ),
    "old-name.ts",
  );
  await counts("renamed.ts", 1, 1);
  await noWrite();
  const reads = await getTrace();
  assert.ok(
    reads.some(
      (r) =>
        r.command === "forge_pr_diff" &&
        r.args.expectedComparison?.headSha === head &&
        r.args.expectedComparison?.refs.baseSha === base &&
        r.args.expectedComparison?.refs.startSha === "c".repeat(40),
    ),
  );
  evidence(
    "GE-DIF-001",
    "added-deleted-modified-renamed-mr-diff-exact-comparison-lines-path-and-counts",
    "split/light",
  );
  await select("opaque.dat");
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("Binary file — no text diff available")',
      ),
    "unsupported binary safe placeholder",
  );
  assert.equal(
    await evaluate(
      `!!document.querySelector('[data-diff-file-path="opaque.dat"] td.diff-line-new-num')`,
    ),
    false,
  );
  await noWrite();
  evidence(
    "GE-DIF-010",
    "unknown-binary-mr-no-text-diff-safe-placeholder",
    "split/light",
  );
  await select("guide.md");
  await until(
    () => evaluate(`!!document.querySelector('[aria-label="Markdown view"]')`),
    "Markdown toolbar",
  );
  await mouse(await hitElement(button("Markdown Diff"), "Markdown Diff"));
  await until(
    () =>
      evaluate(
        `document.querySelector('[data-markdown-text-region="old"][data-markdown-change="removed"] h1')?.textContent==="Old heading" && document.querySelector('[data-markdown-text-region="new"][data-markdown-change="added"] h1')?.textContent==="New heading"`,
      ),
    "rendered Markdown paired headings",
  );
  assert.equal(
    await evaluate(
      `document.querySelector('[data-markdown-text-region="old"] strong')?.textContent`,
    ),
    "emphasis",
  );
  assert.equal(
    await evaluate(
      `document.querySelector('[data-markdown-text-region="new"] strong')?.textContent`,
    ),
    "emphasis",
  );
  await mouse(await hitElement(button("Raw"), "Markdown Raw"));
  await checkLine("guide.md", "old", 1, "# Old heading");
  await checkLine("guide.md", "new", 1, "# New heading");
  await noWrite();
  evidence(
    "GE-DIF-010",
    "markdown-rendered-comparison-and-raw-exact-immutable-head",
    "split/light",
  );
  // Canvas reads decoded actual DOM images, not synthetic fixture pixels or dimensions.
  const decoded = (side, w, h, rgba) =>
    `(()=>{const image=[...document.querySelectorAll('figure img[alt="${side}"]')].find(i=>i.complete&&i.naturalWidth===${w}&&i.naturalHeight===${h}&&i.getBoundingClientRect().width);if(!image)return false;const canvas=document.createElement("canvas");canvas.width=${w};canvas.height=${h};const ctx=canvas.getContext("2d");ctx.drawImage(image,0,0);return JSON.stringify([...ctx.getImageData(1,1,1,1).data])===${JSON.stringify(JSON.stringify(rgba))}})()`;
  const verifyDecoded = async (side, w, h, rgba) =>
    until(
      () => evaluate(decoded(side, w, h, rgba)),
      `${side} decoded ${w} × ${h} pixels`,
    );
  const red = [255, 0, 0, 255],
    blue = [0, 0, 255, 255];
  const proofRead = async (path) =>
    assert.ok(
      (await getTrace()).some(
        (r) =>
          r.command === "git_pr_snapshot_comparison" &&
          r.args.filePath === path &&
          r.args.repoPath === "/fixture/diff-media" &&
          r.args.number === 7 &&
          r.args.lens === "origin" &&
          r.args.headSha === head,
      ),
    );
  await select("raster.png");
  await verifyDecoded("Old", 4, 3, red);
  await verifyDecoded("New", 5, 2, blue);
  await proofRead("raster.png");
  await mouse(
    await hitElement(
      button("View New image fullscreen"),
      "new raster fullscreen",
    ),
  );
  await until(
    () =>
      evaluate(
        `[...document.querySelectorAll('[role="dialog"] img')].some(i=>i.complete&&i.naturalWidth===5&&i.naturalHeight===2)`,
      ),
    "decoded new raster in actual lightbox",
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
    () => evaluate(`!document.querySelector('[role="dialog"]')`),
    "fullscreen dismissed",
  );
  await noWrite();
  evidence(
    "GE-DIF-010",
    "verified-mr-png-actual-decoded-old-new-pixels-and-fullscreen",
    "split/light",
  );
  await select("vector.svg");
  const svgButton = (label) =>
    `document.querySelector('[aria-label="SVG view"] button[aria-pressed][aria-label="${label}"]')??[...document.querySelectorAll('[aria-label="SVG view"] button')].find(b=>b.textContent.trim()===${JSON.stringify(label)})`;
  await mouse(await hitElement(svgButton("Text"), "SVG Text"));
  await checkLine(
    "vector.svg",
    "old",
    1,
    '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12"><rect width="16" height="12" fill="#ff0000"/></svg>',
  );
  await checkLine(
    "vector.svg",
    "new",
    1,
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10" fill="#0000ff"/></svg>',
  );
  await mouse(await hitElement(svgButton("Image"), "SVG Image"));
  await verifyDecoded("Old", 16, 12, red);
  await verifyDecoded("New", 20, 10, blue);
  await proofRead("vector.svg");
  await noWrite();
  evidence(
    "GE-DIF-010",
    "verified-mr-svg-text-image-switch-decodes-exact-both-sides",
    "split/light",
  );
  const refusal = async (path, label) => {
    await select(path);
    await verifyDecoded("Old", 4, 3, red);
    await until(
      () =>
        evaluate(
          `[...document.querySelectorAll('figure')].some(f=>f.querySelector('figcaption')?.textContent==="New"&&f.innerText.includes(${JSON.stringify(label)})&&!f.querySelector("img,button[aria-label*='fullscreen']"))`,
        ),
      "refused new side " + path,
    );
    await proofRead(path);
  };
  await refusal("refused.png", "Too large to preview");
  await refusal("not-image.png", "Can't show this file");
  await noWrite();
  evidence(
    "GE-DIF-010",
    "verified-mr-image-oversize-and-html-masquerade-refused-safe-old-side",
    "split/light",
  );
  await select("added.ts");
  await mouse(await hitElement(button("Full file"), "Full file for addition"));
  const fullProvenance = async (path, before, after) => {
    await until(
      () =>
        evaluate(
          `(()=>{const m=document.querySelector('[data-review-full-file-comparison] [data-diff-file-path="${path}"][data-diff-head-sha="${head}"][data-diff-before-path="${before}"][data-diff-after-path="${after}"]');return m?.getAttribute("data-diff-before-revision")===${JSON.stringify(base)}&&m?.getAttribute("data-diff-after-revision")===${JSON.stringify(head)}})()`,
        ),
      "full comparison exact before/after provenance " + path,
    );
  };
  await fullProvenance("added.ts", "", "added.ts");
  await checkLine("added.ts", "new", 1, "export const created = 42;");
  await noSide("added.ts", "old");
  await select("deleted.ts");
  // Full file preference persists to the next file, without mutating the MR.
  await fullProvenance("deleted.ts", "deleted.ts", "");
  await checkLine("deleted.ts", "old", 1, "export const removed = 99;");
  await noSide("deleted.ts", "new");
  await proofRead("added.ts");
  await proofRead("deleted.ts");
  await noWrite();
  evidence(
    "GE-DIF-001",
    "added-deleted-full-file-absent-side-exact-base-head-provenance-persisted",
    "split/light",
  );
  await clickButton("File scope: MR changes");
  await until(
    () =>
      evaluate(
        `!!document.querySelector('[role="tree"][aria-label="All files"]')`,
      ),
    "All files scope",
  );
  // Use the actual tree, opening only the exact ancestors. Paths are fixed
  // synthetic identities, never guessed from display labels.
  const expandFolder = async (name) => {
    const item = `document.querySelector('[role="treeitem"][aria-label="${name}"][aria-expanded="false"]')`;
    await mouse(await hitElement(item, "collapsed folder " + name));
  };
  await expandFolder("context");
  await expandFolder("deep");
  await select("context/deep/exact.ts");
  const sourceMarker = (path) =>
    `document.querySelector('[data-diff-file-path="${path}"][data-diff-after-revision="${head}"]')`;
  const exactText = "export const exact = 72;\n\nexport const tail = 91;";
  await until(
    () =>
      evaluate(
        `(() => {const m=${sourceMarker("context/deep/exact.ts")};return m?.querySelector("pre")?.textContent===${JSON.stringify(exactText)} && m?.querySelector("[data-source-line-numbers]")?.textContent==="1\\n2\\n3"})()`,
      ),
    "exact immutable unchanged source without extra blank rows",
  );
  assert.equal(
    await evaluate(
      `document.querySelector('[role="treeitem"][data-path="context/deep/exact.ts"]')?.getAttribute("aria-selected")`,
    ),
    "true",
  );
  assert.equal(
    await evaluate(
      `document.querySelector('[role="treeitem"][aria-label="unrelated"]')?.getAttribute("aria-expanded")`,
    ),
    "false",
  );
  assert.equal(
    await evaluate(
      `!!document.querySelector('[role="treeitem"][data-path="context/unrelated/other.ts"]')`,
    ),
    false,
  );
  const proofSource = async (path) => {
    const actual = (await getTrace()).filter(
      (r) => r.command === "git_pr_snapshot_file" && r.args.filePath === path,
    );
    assert.equal(actual.length, 1);
    assert.deepEqual(actual[0].args, {
      repoPath: "/fixture/diff-media",
      headSha: head,
      filePath: path,
      lens: "origin",
    });
  };
  await proofSource("context/deep/exact.ts");
  assert.ok(
    !(await getTrace()).some(
      (r) =>
        r.command === "git_pr_snapshot_file" &&
        r.args.filePath === "context/unrelated/other.ts",
    ),
  );
  await noWrite();
  evidence(
    "GE-DIF-005",
    "exact-unchanged-head-source-line-gutter-ancestor-only-no-blank-rows",
    "split/light",
  );
  await expandFolder("encoding");
  const sourceRefusal = async (path, reason) => {
    await select(path);
    await until(
      () =>
        evaluate(
          `(() => {const m=${sourceMarker(path)};return m?.innerText.includes(${JSON.stringify(reason)})&&!m.querySelector("pre,img,iframe,object,script,textarea,[contenteditable=true]")})()`,
        ),
      "safe source refusal " + path,
    );
    await proofSource(path);
  };
  await sourceRefusal(
    "encoding/invalid.txt",
    "Binary file — source preview unavailable.",
  );
  await sourceRefusal(
    "encoding/nul.txt",
    "Binary file — source preview unavailable.",
  );
  await sourceRefusal("encoding/huge.txt", "File too large to preview");
  await select("encoding/unknown.zqx");
  await until(
    () =>
      evaluate(
        `(() => {const m=${sourceMarker("encoding/unknown.zqx")};return m?.querySelector("pre")?.textContent==="<script>not an executable document</script>\\nkept as text"&&!m.querySelector("script,iframe,object")})()`,
      ),
    "unknown extension renders literal text, not active markup",
  );
  await proofSource("encoding/unknown.zqx");
  await noWrite();
  evidence(
    "GE-DIF-010",
    "invalid-utf8-nul-oversize-text-and-unknown-extension-safe-source-refusals",
    "split/light",
  );
  await select("encoding/large.txt");
  const large = `(${sourceMarker("encoding/large.txt")})?.querySelector('.cm-content[contenteditable="false"]')`;
  await until(
    () =>
      evaluate(
        `!!(${large}) && (${large}).innerText.includes("line-1 immutable preview") && (${large}).querySelectorAll('.cm-line').length<500`,
      ),
    "large source virtualized read-only editor",
  );
  await mouse(
    await hitElement(
      `(${large})?.querySelector(".cm-line")`,
      "first visible large source line",
    ),
  );
  await key("keyDown", "End", "End", 35, 2);
  await key("keyUp", "End", "End", 35, 2);
  await until(
    () =>
      evaluate(
        `(${large})?.innerText.includes("line-12000 immutable preview") && (${large}).querySelectorAll('.cm-line').length<500`,
      ),
    "last exact line without mounting all 12000",
  );
  await key("keyDown", "Backspace", "Backspace", 8);
  await key("keyUp", "Backspace", "Backspace", 8);
  await send("Input.insertText", { text: "unintended" });
  assert.ok(
    await evaluate(
      `[...((${large})?.querySelectorAll(".cm-line")??[])].some(line=>line.textContent==="line-12000 immutable preview") && !(${large})?.innerText.includes("unintended")`,
    ),
  );
  await proofSource("encoding/large.txt");
  await noWrite();
  evidence(
    "GE-DIF-010",
    "large-text-source-virtualized-readonly-exact-last-line",
    "split/light",
  );
  // A second actual MR journey, with no carried fixture query-cache state:
  // 112 changed files, one 1800-line real Full File and one 6000-line fallback.
  await send("Page.navigate", { url: fixture + "?large-collection=1" });
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("Immutable media fixture overview")',
      ),
    "large collection actual MR",
  );
  await section("files");
  await until(
    () =>
      evaluate(
        `!!document.querySelector('button[aria-label="Continuous files"]')`,
      ),
    "large collection file controls",
  );
  if (
    !(await evaluate(
      '!!document.querySelector(".review-continuous-flow[data-follow-content=true]")',
    ))
  )
    await clickButton("Continuous files");
  await until(
    () =>
      evaluate(
        '!!document.querySelector(".review-continuous-flow[data-follow-content=true]")',
      ),
    "actual continuous mode",
  );
  if (
    !(await evaluate(
      `document.querySelector('button[aria-label="Full file"]')?.getAttribute("aria-pressed")==="true"`,
    ))
  )
    await clickButton("Full file");
  const active = `document.querySelector('[data-flow-current="true"]')`;
  const choose = async (path) => {
    await mouse(
      await hitElement(
        `document.querySelector('input[aria-label="Filter files by path"]')`,
        "actual tree search",
      ),
    );
    await key("keyDown", "a", "KeyA", 65, 2);
    await key("keyUp", "a", "KeyA", 65, 2);
    await send("Input.insertText", { text: path });
    await select(path);
    await until(
      () =>
        evaluate(
          `(${active})?.dataset.reviewFlowPath===${JSON.stringify(path)}`,
        ),
      "selected continuous " + path,
    );
  };
  const measure = async () => {
    const result = await evaluate(
      `({files:document.querySelectorAll("[data-review-flow-path]").length,mounted:document.querySelectorAll('[data-review-flow-body="true"]').length,rows:document.querySelectorAll('[data-mr-review-flow] tr[data-line]').length,sourceRows:document.querySelectorAll('[data-mr-review-flow] .cm-line').length})`,
    );
    assert.equal(result.files, 112);
    assert.ok(result.mounted <= 10, JSON.stringify(result));
    assert.ok(
      result.rows <= 2500 && result.sourceRows < 500,
      JSON.stringify(result),
    );
    const calls = (await getTrace()).filter(
      (r) => r.command === "git_pr_snapshot_comparison",
    );
    assert.ok(calls.length <= 24, JSON.stringify(calls));
    assert.ok(
      calls.every(
        (r) =>
          r.args.headSha === head &&
          r.args.repoPath === "/fixture/diff-media" &&
          r.args.lens === "origin" &&
          r.args.number === 7,
      ),
    );
    return { ...result, reads: calls.length };
  };
  const fullPath = "mass/file-080.txt";
  await choose(fullPath);
  await until(
    () =>
      evaluate(
        `(() => {const c=${active};const m=c?.querySelector('[data-diff-file-path="${fullPath}"][data-diff-before-revision="${base}"][data-diff-after-revision="${head}"]');return m?.innerText.includes("OLD file-80 marker")&&m?.innerText.includes("NEW file-80 marker")&&m?.innerText.includes("line-1800 file-80 unchanged")&&m.querySelectorAll("tr[data-line]").length>=1800})()`,
      ),
    "verified full 1800-line paired comparison",
    30000,
  );
  const largeMeasure = await measure();
  // Wheel within the large Continuous card, not programmatic scrollTop.
  const wheel = await evaluate(
    `(() => {const host=document.querySelector("[data-mr-review-flow]");const card=${active};const row=[...card.querySelectorAll("tr[data-line]")].find(r=>r.innerText.includes("line-1800 file-80 unchanged"));const h=host.getBoundingClientRect();const r=row.getBoundingClientRect();return {x:h.left+h.width/2,y:h.top+h.height/2,deltaX:0,deltaY:r.top-h.bottom+35}})()`,
  );
  assert.ok(wheel.deltaY > 1000);
  await send("Input.dispatchMouseEvent", { type: "mouseWheel", ...wheel });
  await until(
    () =>
      evaluate(
        `(() => {const c=${active};const h=document.querySelector("[data-mr-review-flow]").getBoundingClientRect();const row=[...c.querySelectorAll("tr[data-line]")].find(r=>r.innerText.includes("line-1800 file-80 unchanged"));const r=row?.getBoundingClientRect();return c?.dataset.reviewFlowPath===${JSON.stringify(fullPath)}&&r&&r.top>=h.top&&r.bottom<=h.bottom})()`,
      ),
    "physical wheel displays exact last full row",
    30000,
  );
  await measure();
  const hugePath = "mass/file-081.txt";
  await choose(hugePath);
  await until(
    () =>
      evaluate(
        `(() => {const c=${active};return c?.innerText.includes("Full comparison is too large. Showing one version at a time.")&&c?.querySelector('.cm-content[contenteditable="false"]')?.innerText.includes("NEW file-81 marker")&&!c.querySelector("tr[data-line]")})()`,
      ),
    "safe 6000-line Full File fallback",
    30000,
  );
  const fallbackMeasure = await measure();
  await clickButton("Before source");
  await until(
    () =>
      evaluate(
        `(${active})?.querySelector('.cm-content[contenteditable="false"]')?.innerText.includes("OLD file-81 marker")`,
      ),
    "exact before source fallback",
  );
  await measure();
  await choose("mass/file-100.txt");
  await until(
    () =>
      evaluate(
        `(${active})?.innerText.includes("NEW file-100 marker")&&(${active})?.innerText.includes("OLD file-100 marker")`,
      ),
    "next far comparison still Full file",
  );
  const finalMeasure = await measure();
  await noWrite();
  console.log(
    "Large collection real DOM/reads",
    JSON.stringify({ largeMeasure, fallbackMeasure, finalMeasure }),
  );
  evidence(
    "GE-DIF-015",
    "112-files-full-1800-row-wheel-6000-row-fallback-and-bounded-reads-dom",
    "light/1440",
  );
  evidence(
    "GE-DIF-002",
    "full-comparison-overbudget-safe-readonly-side-and-next-file-still-full",
    "light/1440",
  );
  // Separate real layout-preference journey. The simulated native store saves
  // the selected mode at the service boundary across actual browser reloads.
  // Neither UI state nor the selected source/line is assigned by this test.
  const layoutUrl = fixture + "?layout-persist=1";
  await send("Page.navigate", { url: layoutUrl });
  const openLayoutFiles = async () => {
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(layoutUrl)}&&document.body?.innerText.includes("Immutable media fixture overview")`,
        ),
      "actual layout MR overview",
      30000,
    );
    await section("files");
    await until(
      () => evaluate(`!!document.querySelector('button[aria-label="Diff"]')`),
      "actual Diff toolbar",
    );
    if (
      !(await evaluate(
        `document.querySelector('button[aria-label="Diff"]')?.getAttribute("aria-pressed")==="true"`,
      ))
    )
      await clickButton("Diff");
    if (!(await evaluate('!!document.querySelector(".review-paged-scroll")')))
      await clickButton("Single file");
    await until(
      () => evaluate('!!document.querySelector(".review-paged-scroll")'),
      "actual Single File layout",
    );
  };
  const persistedMode = () =>
    evaluate('sessionStorage.getItem("ge-synthetic-diff-media-layout-mode")');
  const writes = () =>
    evaluate(
      'JSON.parse(document.documentElement.dataset.mediaLayoutWrites??"[]")',
    );
  const radio = (name) =>
    `[...document.querySelectorAll('[role=radio]')].find(b=>b.labels?.[0]?.textContent.trim()===${JSON.stringify(name)}||document.getElementById(b.getAttribute("aria-labelledby"))?.textContent.trim()===${JSON.stringify(name)}||[...document.querySelectorAll("label")].some(l=>l.htmlFor===b.id&&l.textContent.trim()===${JSON.stringify(name)}))`;
  const verifyExactLayout = async (path, mode, oldText, newText) => {
    await until(
      () =>
        evaluate(
          `(()=>{const m=${marker(path)};if(!m||m.dataset.diffBeforeRevision!==${JSON.stringify(base)}||m.dataset.diffAfterRevision!==${JSON.stringify(head)})return false;const split=!!m.querySelector("td.diff-line-old-content")&&!!m.querySelector("td.diff-line-new-content");return split===${mode === "split"}&&!!m.querySelector('tr[data-line] [data-line-new-num="2"], tr[data-line] .diff-line-new-num [data-line-num="2"]')&&m.innerText.includes(${JSON.stringify(oldText)})&&m.innerText.includes(${JSON.stringify(newText)})})()`,
        ),
      "actual exact " + mode + " layout of " + path,
      30000,
    );
  };
  const modified = [
    "modified.ts",
    "export const updated = 10;",
    "export const updated = 20;",
  ];
  const renamed = [
    "renamed.ts",
    "export const renamed = 30;",
    "export const renamed = 31;",
  ];
  const verifyFile = async (file, mode) => {
    await select(file[0]);
    await verifyExactLayout(file[0], mode, file[1], file[2]);
  };
  const chooseLayout = async (name, mode) => {
    await clickButton("Diff options");
    await mouse(await hitElement(radio(name), "actual " + name + " option"));
    await until(
      async () => (await persistedMode()) === mode,
      "synthetic native settings actually saved " + mode,
    );
    await key("keyDown", "Escape", "Escape", 27);
    await key("keyUp", "Escape", "Escape", 27);
  };
  await openLayoutFiles();
  assert.equal(await persistedMode(), null, "new isolated durable fixture");
  await verifyFile(modified, "split");
  await chooseLayout("Unified", "unified");
  await verifyExactLayout(modified[0], "unified", modified[1], modified[2]);
  await verifyFile(renamed, "unified");
  assert.deepEqual(await writes(), ["unified"]);
  await noWrite();
  await send("Page.reload");
  await openLayoutFiles();
  assert.equal(await persistedMode(), "unified");
  await verifyFile(modified, "unified");
  await verifyFile(renamed, "unified");
  assert.deepEqual(await writes(), []);
  await chooseLayout("Split", "split");
  await verifyExactLayout(renamed[0], "split", renamed[1], renamed[2]);
  await verifyFile(modified, "split");
  assert.deepEqual(await writes(), ["split"]);
  await noWrite();
  await send("Page.reload");
  await openLayoutFiles();
  assert.equal(await persistedMode(), "split");
  await verifyFile(modified, "split");
  await verifyFile(renamed, "split");
  assert.deepEqual(await writes(), []);
  await send("Emulation.setDeviceMetricsOverride", {
    width: 900,
    height: 800,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await verifyExactLayout(renamed[0], "unified", renamed[1], renamed[2]);
  await clickButton("Diff options");
  await until(
    () =>
      evaluate(
        `(()=>{const b=${radio("Split")};const ids=b?.getAttribute("aria-describedby")?.split(/\\s+/)??[];return !!b&&(b.hasAttribute("data-readonly")||b.getAttribute("aria-readonly")==="true")&&ids.some(id=>document.getElementById(id)?.textContent.toLowerCase().includes("narrow"))})()`,
      ),
    "narrow Split read-only with actual reason",
  );
  await mouse(
    await hitElement(radio("Split"), "read-only narrow Split control"),
  );
  await verifyExactLayout(renamed[0], "unified", renamed[1], renamed[2]);
  assert.equal(
    await persistedMode(),
    "split",
    "narrow fallback must not overwrite preference",
  );
  assert.deepEqual(await writes(), []);
  await key("keyDown", "Escape", "Escape", 27);
  await key("keyUp", "Escape", "Escape", 27);
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await verifyExactLayout(renamed[0], "split", renamed[1], renamed[2]);
  assert.equal(await persistedMode(), "split");
  assert.deepEqual(await writes(), []);
  await noWrite();
  evidence(
    "GE-DIF-002",
    "actual-split-unified-global-file-and-reload-persistence-narrow-safe-fallback",
    "light/1440",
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
      console.error("Diff media failure DOM:", reply?.result?.value);
    } catch (e) {
      console.error(e);
    }
  }
  process.exitCode = 1;
} finally {
  socket?.close();
  chrome?.kill();
  server?.close();
  await rm(scratch, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 100,
  });
}
