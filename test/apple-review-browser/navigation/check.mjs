// Production RemotePrView source-navigation E2E, using real Chromium input and
// a strict synthetic immutable Git/MR transport.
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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-diff-navigation-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_NAV_FIXTURE_DIST;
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
  if (process.env.GE_NAV_REUSE === "1") {
    assert.ok(savedDist, "GE_NAV_REUSE needs GE_NAV_FIXTURE_DIST");
    await readFile(
      path.join(dist, "test/apple-review-browser/navigation/fixture.html"),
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
            "test/apple-review-browser/navigation/fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved diff navigation fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/navigation/fixture.html`;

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
    evaluate(
      'JSON.parse(document.documentElement?.dataset.navigationTrace??"[]")',
    );
  const snapshots = (trace) =>
    trace.filter((e) => e.command.startsWith("git_pr_snapshot_"));
  const assertScope = (trace) => {
    const records = snapshots(trace);
    assert.ok(records.length, "actual snapshot reads observed");
    for (const record of records) {
      assert.equal(record.args.repoPath, "/fixture/navigation");
      assert.equal(record.args.lens, "origin");
      assert.ok(["a".repeat(40), "b".repeat(40)].includes(record.args.headSha));
      if (record.command !== "git_pr_snapshot_file")
        assert.equal(record.args.number, 7);
    }
  };
  // Locate the actual painted symbol by text Range including split syntax spans.
  // Never call navigation callbacks, mutate the selection, or fabricate caret APIs.
  async function symbolPoint(side, symbol, lineFragment) {
    return await until(
      () =>
        evaluate(`(() => {
        const selector=${JSON.stringify(side === "new" ? "td.diff-line-new-content" : "td.diff-line-old-content")};
        const token=${JSON.stringify(symbol)},fragment=${JSON.stringify(lineFragment)};
        for(const cell of document.querySelectorAll(selector)) {
          if(!cell.textContent.includes(fragment)) continue;
          const walker=document.createTreeWalker(cell,NodeFilter.SHOW_TEXT);
          const nodes=[]; let combined="";
          for(let node=walker.nextNode();node;node=walker.nextNode()) {
            nodes.push({node,start:combined.length}); combined+=node.textContent;
          }
          const start=combined.indexOf(token);
          if(start<0) continue;
          const hit=start+Math.min(2,token.length-1);
          const part=nodes.find(n=>n.start<=hit && hit<n.start+n.node.length);
          if(!part)continue;
          const range=document.createRange();
          range.setStart(part.node,hit-part.start);range.setEnd(part.node,hit-part.start+1);
          const r=range.getBoundingClientRect(), x=r.x+r.width*.35,y=r.y+r.height/2;
          if(r.width && r.height && cell.contains(document.elementFromPoint(x,y))) return {x,y,line:combined};
        }
        return null;
      })()`),
      side + " " + lineFragment + " " + symbol,
    );
  }
  const move = async (point, modifiers = 0) =>
    send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: point.x,
      y: point.y,
      modifiers,
    });
  const key = async (type, key, code, windowsVirtualKeyCode, modifiers = 0) =>
    send("Input.dispatchKeyEvent", {
      type,
      key,
      code,
      windowsVirtualKeyCode,
      modifiers,
    });
  const ctrl = (type) =>
    key(type, "Control", "ControlLeft", 17, type === "keyUp" ? 0 : 2);
  async function definitionPoint(side, symbol, fragment) {
    const { x, y } = await symbolPoint(side, symbol, fragment);
    return { x, y };
  }
  const preview = 'section[aria-label="Definition"]';
  const refDrawer = 'section[aria-label="Find References"]';
  async function waitPreview(selector, file, line, revision, content) {
    await until(
      () =>
        evaluate(
          `(() => { const p=document.querySelector(${JSON.stringify(selector)});return !!p && [...p.querySelectorAll("[title]")].some(e=>e.title===${JSON.stringify(file)} && e.textContent===${JSON.stringify(file + ":" + line)}) && p.innerText.includes(${JSON.stringify(revision)}) && p.querySelector("[data-definition-line]")?.getAttribute("data-definition-line")===${JSON.stringify(String(line))} && p.querySelector("[data-definition-line] [data-peek-content]")?.textContent===${JSON.stringify(content)} })()`,
        ),
      `${selector} exact revision ${revision}, line ${line}, ${content}`,
      30000,
    );
  }
  async function closePreview() {
    await mouse(
      await hitElement(
        `Array.from(document.querySelectorAll('section[aria-label="Definition"] button, section[aria-label="Find References"] button')).find(b => b.textContent.trim().endsWith("Back to review"))`,
        "Back to review",
      ),
    );
    await until(
      () =>
        evaluate(
          `!document.querySelector('${preview}') && !document.querySelector('${refDrawer}')`,
        ),
      "preview closed",
    );
  }
  const variant = "split/light";
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 960,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await send("Page.navigate", { url: fixture + "?theme=light" });
  await until(
    () =>
      evaluate(
        '!!document.querySelector("[data-mr-review-scroller]") && !!document.querySelector("td.diff-line-new-content")',
      ),
    "real MR Changes split rows",
    30000,
  );

  const newUse = await definitionPoint("new", "local", "result = local");
  const beforeHover = snapshots(await getTrace()).length;
  await move(newUse);
  await ctrl("keyDown");
  await move(newUse, 2);
  await until(
    () =>
      evaluate(
        'Array.from(CSS.highlights.get("gd-definition-candidate")??[]).map(r=>r.toString()).join("")==="local"',
      ),
    "Ctrl-hover only local token",
  );
  assert.equal(
    snapshots(await getTrace()).length,
    beforeHover,
    "hover alone does not read snapshot",
  );
  await ctrl("keyUp");
  await until(
    () => evaluate('!CSS.highlights.has("gd-definition-candidate")'),
    "release removes definition underline",
  );
  evidence(
    "GE-DIF-011",
    "exact-token-ctrl-hover-no-snapshot-read-release",
    variant,
  );

  await ctrl("keyDown");
  await mouse(newUse, 2);
  await ctrl("keyUp");
  await waitPreview(
    preview,
    "src/main.ts",
    3,
    "New side · aaaaaaaa",
    "const local = 97;",
  );
  const newTrace = await getTrace();
  assertScope(newTrace);
  assert.ok(
    snapshots(newTrace).some(
      (r) =>
        r.command === "git_pr_snapshot_file" &&
        r.args.headSha === "a".repeat(40) &&
        r.args.filePath === "src/main.ts",
    ),
  );
  await closePreview();
  const oldUse = await definitionPoint("old", "local", "result = local");
  await ctrl("keyDown");
  await mouse(oldUse, 2);
  await ctrl("keyUp");
  await waitPreview(
    preview,
    "src/main.ts",
    2,
    "Old side · bbbbbbbb",
    "const local = 17;",
  );
  const oldTrace = await getTrace();
  assertScope(oldTrace);
  assert.ok(
    snapshots(oldTrace).some(
      (r) =>
        r.command === "git_pr_snapshot_file" &&
        r.args.headSha === "b".repeat(40) &&
        r.args.filePath === "src/main.ts",
    ),
  );
  await closePreview();
  evidence(
    "GE-DIF-011",
    "old-new-same-file-local-symbol-exact-immutable-line",
    variant,
  );

  // Right click the actual changed usage, choose Find References, then choose
  // the unchanged consumer from the real result drawer.
  const totalUse = await definitionPoint("new", "total", "result = local");
  await mouse(totalUse, 0, true);
  await clickButton("Find References");
  await until(
    () => evaluate(`!!document.querySelector('${refDrawer}')`),
    "actual Find References drawer",
    30000,
  );
  const result = await until(
    () =>
      evaluate(
        `(() => {const p=document.querySelector('${refDrawer}'); if(!p) return null; const groups=[...p.querySelectorAll("[role=group]")].map(g=>({name:g.getAttribute("aria-label"),paths:[...g.querySelectorAll("button")].map(b=>b.textContent.trim())}));return groups.some(g=>g.paths.some(path=>path==="src/consumer.ts:3"))?groups:null})()`,
      ),
    "reference results include unchanged exact line",
    30000,
  );
  assert.ok(
    result.some(
      (g) => g.name === "Changed files" && g.paths.includes("src/main.ts:4"),
    ),
    JSON.stringify(result),
  );
  assert.ok(
    result.some(
      (g) =>
        g.name === "Unchanged files" && g.paths.includes("src/consumer.ts:3"),
    ),
    JSON.stringify(result),
  );
  assert.ok(
    !result.some((g) => g.paths.some((p) => p.includes("decoy.ts"))),
    JSON.stringify(result),
  );
  await clickButton("src/consumer.ts:3");
  await waitPreview(
    refDrawer,
    "src/consumer.ts",
    3,
    "New side · aaaaaaaa",
    "export const newConsumer = total();",
  );
  const refTrace = await getTrace();
  assertScope(refTrace);
  assert.ok(
    snapshots(refTrace).some(
      (r) =>
        r.command === "git_pr_snapshot_file" &&
        r.args.headSha === "a".repeat(40) &&
        r.args.filePath === "src/consumer.ts",
    ),
  );
  await closePreview();
  evidence(
    "GE-DIF-012",
    "reference-drawer-changed-unchanged-exact-peek-excludes-namesake",
    variant,
  );

  await clickButton("Quick Open");
  await until(
    () =>
      evaluate(
        `!!document.querySelector('input[aria-label="Find a file by path"]')`,
      ),
    "Quick Open actual field",
  );
  const field = await hitElement(
    `document.querySelector('input[aria-label="Find a file by path"]')`,
    "Quick Open input hit",
  );
  await mouse(field);
  await send("Input.insertText", { text: "src/math.ts:2" });
  await until(
    () =>
      evaluate(
        'Array.from(document.querySelectorAll("[role=dialog] button")).some(b=>b.textContent.includes("src/math.ts"))',
      ),
    "Quick Open matches exact file",
    15000,
  );
  await key("keyDown", "Enter", "Enter", 13);
  await key("keyUp", "Enter", "Enter", 13);
  await waitPreview(
    preview,
    "src/math.ts",
    2,
    "New side · aaaaaaaa",
    "export function total() { return 90; }",
  );
  assertScope(await getTrace());
  await closePreview();
  await until(
    () =>
      evaluate(
        '!!document.querySelector("[data-mr-review-scroller]") && [...document.querySelectorAll("td.diff-line-new-content")].some(e=>e.textContent.includes("local = 97"))',
      ),
    "return to original changed diff",
  );
  evidence(
    "GE-DIF-014",
    "quick-open-unchanged-exact-file-line-and-back",
    variant,
  );
  // The MR-wide search is initially changed-files-only. Opting in must read
  // exact head blobs and navigating a source hit must land on the actual
  // immutable source pane. Real file-history buttons then revisit both files.
  await clickButton("Find in review section");
  await clickButton("Search entire MR");
  const searchField = await hitElement(
    `document.querySelector('input[aria-label="Search MR changes"]')`,
    "MR-wide search field",
  );
  await mouse(searchField);
  const beforeSearch = snapshots(await getTrace()).length;
  await send("Input.insertText", { text: "newConsumer" });
  await until(
    () =>
      evaluate(
        `(() => {const input=document.querySelector('input[aria-label="Search MR changes"]');const results=document.querySelector('[aria-label="MR search results"]');return input?.value==="newConsumer" && results?.getAttribute("aria-busy")==="false" && !results.querySelector("button[data-search-result]") && document.body.innerText.includes("No matches")})()`,
      ),
    "unchanged search excludes source before explicit opt-in",
  );
  assert.equal(
    snapshots(await getTrace()).length,
    beforeSearch,
    "changed-only search must not read snapshot blobs",
  );
  await mouse(
    await hitElement(
      `Array.from(document.querySelectorAll('label')).find(l=>l.textContent.includes("Include unchanged files"))?.querySelector('input[type="checkbox"]')`,
      "Include unchanged files",
    ),
  );
  const resultLabel =
    "src/consumer.ts, Head line 3: export const newConsumer = total();";
  await until(
    () =>
      evaluate(
        `!!document.querySelector('[aria-label="MR search results"][aria-busy="false"]')?.querySelector(${JSON.stringify('button[aria-label="' + resultLabel + '"]')}) && [...document.querySelectorAll('[aria-label="MR search results"] button[data-search-result]')].some(b=>b.getAttribute('aria-label')===${JSON.stringify(resultLabel)})`,
      ),
    "actual unchanged search result exact path/head line",
  );
  const searchTrace = snapshots(await getTrace()).slice(beforeSearch);
  assert.ok(
    searchTrace.some(
      (r) =>
        r.command === "git_pr_snapshot_file" &&
        r.args.filePath === "src/consumer.ts" &&
        r.args.headSha === "a".repeat(40),
    ),
    "explicit unchanged search reads exact file at head",
  );
  assertScope(await getTrace());
  await clickButton(resultLabel);
  const sourceMarker =
    '[data-diff-file-path="src/consumer.ts"][data-diff-head-sha="' +
    "a".repeat(40) +
    '"]';
  await until(
    () =>
      evaluate(
        `(() => {const marker=document.querySelector(${JSON.stringify(sourceMarker)});return marker && document.activeElement===marker && marker.querySelector("pre")?.textContent.split(String.fromCharCode(10))[2]==="export const newConsumer = total();"})()`,
      ),
    "search selects exact immutable source pane and focuses it",
    30000,
  );
  await clickButton("Back in file history");
  await until(
    () =>
      evaluate(
        `!!document.querySelector('[data-diff-file-path="src/main.ts"]') && !document.querySelector(${JSON.stringify(sourceMarker)}) && [...document.querySelectorAll("td.diff-line-new-content")].some(e=>e.textContent.includes("local = 97"))`,
      ),
    "history returns to exact changed diff",
  );
  await clickButton("Forward in file history");
  await until(
    () =>
      evaluate(
        `document.querySelector(${JSON.stringify(sourceMarker)})?.querySelector("pre")?.textContent.includes("newConsumer = total();")`,
      ),
    "history revisits immutable source",
  );
  evidence(
    "GE-DIF-014",
    "mr-search-explicit-unchanged-head-and-file-history",
    variant,
  );
  // Navigate to a separate synthetic Monorepo MR; use actual source
  // navigation from painted code, not an already-opened source tab. The
  // snapshot contains package.json exports and an alias-to-barrel chain but
  // no generated JS or declaration output.
  async function enterWorkspace(scenario) {
    const url = fixture + "?theme=light&scenario=" + scenario;
    await send("Page.navigate", { url });
    await until(
      () =>
        evaluate(
          `location.href===${JSON.stringify(url)} && document.querySelector('[data-diff-file-path="apps/web/src/index.ts"][data-diff-head-sha="${"a".repeat(40)}"]') && [...document.querySelectorAll("td.diff-line-new-content")].some(e=>e.textContent.includes("result = workspaceTotal() + leafValue + 1"))`,
        ),
      "real Monorepo MR split Changes",
      30000,
    );
  }
  function readExact(trace, file, revision) {
    return snapshots(trace).some(
      (r) =>
        r.command === "git_pr_snapshot_file" &&
        r.args.filePath === file &&
        r.args.headSha === revision,
    );
  }
  async function jumpWorkspace(side, symbol) {
    const point = await definitionPoint(
      side,
      symbol,
      "result = workspaceTotal",
    );
    await ctrl("keyDown");
    await mouse(point, 2);
    await ctrl("keyUp");
  }
  async function immutablePane(file, line, text) {
    const selector =
      '[data-diff-file-path="' +
      file +
      '"][data-diff-head-sha="' +
      "a".repeat(40) +
      '"]';
    await until(
      () =>
        evaluate(
          `(() => {const marker=document.querySelector(${JSON.stringify(selector)});return marker && document.activeElement===marker && marker.querySelector("pre")?.textContent.split(String.fromCharCode(10))[${line - 1}]===${JSON.stringify(text)}})()`,
        ),
      "workspace unchanged source pane " + file,
      30000,
    );
  }
  async function returnWorkspace() {
    await clickButton("Back in file history");
    await until(
      () =>
        evaluate(
          `!!document.querySelector('[data-diff-file-path="apps/web/src/index.ts"][data-diff-head-sha="${"a".repeat(40)}"]') && [...document.querySelectorAll("td.diff-line-new-content")].some(e=>e.textContent.includes("result = workspaceTotal() + leafValue + 1"))`,
        ),
      "back to verified Monorepo MR diff",
    );
  }
  await enterWorkspace("workspace");
  await jumpWorkspace("old", "workspaceTotal");
  await waitPreview(
    preview,
    "packages/utils/src/math.ts",
    2,
    "Old side · bbbbbbbb",
    "export function workspaceTotal() { return 73; }",
  );
  let workspaceTrace = await getTrace();
  assertScope(workspaceTrace);
  assert.ok(
    readExact(workspaceTrace, "packages/utils/package.json", "b".repeat(40)) &&
      readExact(workspaceTrace, "packages/utils/src/math.ts", "b".repeat(40)),
    "old side uses tracked workspace exports from exact base",
  );
  await closePreview();
  await jumpWorkspace("new", "workspaceTotal");
  await immutablePane(
    "packages/utils/src/math.ts",
    2,
    "export function workspaceTotal() { return 73; }",
  );
  workspaceTrace = await getTrace();
  assertScope(workspaceTrace);
  assert.ok(
    readExact(workspaceTrace, "packages/utils/package.json", "a".repeat(40)) &&
      readExact(workspaceTrace, "packages/utils/src/math.ts", "a".repeat(40)),
    "new side uses tracked workspace exports from exact head",
  );
  assert.ok(
    !workspaceTrace.some(
      (r) =>
        r.command.startsWith("git_code_snapshot_") ||
        r.args?.filePath === "package-lock.json",
    ),
    "tracked workspace package never switches to external repository",
  );
  await returnWorkspace();
  evidence(
    "GE-DIF-011",
    "unbuilt-monorepo-workspace-export-base-peek-and-head-source",
    "split/light/workspace",
  );

  await jumpWorkspace("new", "leafValue");
  await immutablePane("apps/web/src/leaf.ts", 2, "export const leafValue = 7;");
  workspaceTrace = await getTrace();
  assertScope(workspaceTrace);
  for (const file of [
    "apps/web/tsconfig.json",
    "apps/web/src/barrel.ts",
    "apps/web/src/leaf.ts",
  ])
    assert.ok(
      readExact(workspaceTrace, file, "a".repeat(40)),
      "must read exact tracked " + file,
    );
  await returnWorkspace();
  evidence(
    "GE-DIF-011",
    "tracked-nested-tsconfig-alias-and-reexport-head-source",
    "split/light/workspace",
  );

  await enterWorkspace("duplicate-workspace");
  await jumpWorkspace("new", "workspaceTotal");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("No definition found for this workspace package in the selected revision.")`,
      ),
    "duplicate tracked package explicit refusal",
    30000,
  );
  workspaceTrace = await getTrace();
  assertScope(workspaceTrace);
  for (const file of [
    "packages/utils/package.json",
    "packages/duplicate/package.json",
  ])
    assert.ok(
      readExact(workspaceTrace, file, "a".repeat(40)),
      "must inspect each candidate manifest",
    );
  assert.ok(
    !workspaceTrace.some(
      (r) =>
        r.command.startsWith("git_code_snapshot_") ||
        r.args?.filePath === "package-lock.json",
    ),
    "ambiguous workspace cannot silently escape to an external source",
  );
  assert.equal(
    await evaluate(
      `!!document.querySelector('[data-diff-file-path="apps/web/src/index.ts"]') && !document.querySelector('[data-diff-file-path="packages/utils/src/math.ts"], [data-diff-file-path="packages/duplicate/src/math.ts"], ${preview}') && !document.body.innerText.includes("Choose source revision")`,
    ),
    true,
  );
  evidence(
    "GE-DIF-011",
    "duplicate-workspace-package-refuses-arbitrary-or-external-source",
    "split/light/duplicate-workspace",
  );
  // Cross-Repository: no lockfile/source metadata is available. The
  // production resolver must show the repository/revision picker instead of
  // choosing a same-named checkout or the target repo's newest revision.
  const crossUrl = fixture + "?theme=light&scenario=cross-repo";
  await send("Page.navigate", { url: crossUrl });
  await until(
    () =>
      evaluate(
        `location.href===${JSON.stringify(crossUrl)} && !!document.querySelector('[data-diff-file-path="src/main.ts"][data-diff-head-sha="${"a".repeat(40)}"]') && [...document.querySelectorAll("td.diff-line-new-content")].some(e=>e.textContent.includes("result = externalCount() + 1"))`,
      ),
    "cross-repo MR immutable split diff",
    30000,
  );
  const externalPoint = await definitionPoint(
    "new",
    "externalCount",
    "result = externalCount",
  );
  await ctrl("keyDown");
  await mouse(externalPoint, 2);
  await ctrl("keyUp");
  await until(
    () =>
      evaluate(
        `document.body.innerText.includes("Choose source revision") && !!document.querySelector("form select")`,
      ),
    "actual cross-repo revision picker",
    30000,
  );
  const beforeChoice = await getTrace();
  assertScope(beforeChoice);
  assert.ok(
    !beforeChoice.some(
      (r) =>
        r.command.startsWith("git_code_source_") ||
        r.command.startsWith("git_code_snapshot_"),
    ),
    "no repo or revision resolved before user picks one",
  );
  const repoSelect = `Array.from(document.querySelectorAll('form label')).find(l=>l.textContent.trim().startsWith("Repository"))?.querySelector('select')`;
  const tagSelect = `Array.from(document.querySelectorAll('form label')).find(l=>l.textContent.trim().startsWith("Local tag"))?.querySelector('select')`;
  const optionValues = await evaluate(
    `Array.from((${repoSelect}).options).map(o=>({value:o.value,text:o.text}))`,
  );
  assert.ok(
    optionValues.some(
      (o) => o.value === "/fixture/sdk-verified" && o.text.includes("sdk"),
    ) &&
      optionValues.some(
        (o) => o.value === "/fixture/sdk-shadow" && o.text.includes("sdk"),
      ),
    "same-named distinct repositories are visible separately: " +
      JSON.stringify(optionValues),
  );
  // Interact with the native select only using CDP mouse/keyboard. Read its
  // actual options to locate the desired value without setting .value/events.
  async function selectOption(expression, value) {
    const index = await until(
      () =>
        evaluate(
          `(() => {const e=${expression};if(!e || e.disabled) return null;const i=[...e.options].findIndex(o=>o.value===${JSON.stringify(value)});return i>=0?i+1:null})()`,
        ),
      "visible select option " + value,
    );
    const point = await hitElement(expression, "selector for " + value);
    await mouse(point);
    await key("keyDown", "Home", "Home", 36);
    await key("keyUp", "Home", "Home", 36);
    for (let n = 1; n < index; n++) {
      await key("keyDown", "ArrowDown", "ArrowDown", 40);
      await key("keyUp", "ArrowDown", "ArrowDown", 40);
    }
    await key("keyDown", "Enter", "Enter", 13);
    await key("keyUp", "Enter", "Enter", 13);
    await until(
      () => evaluate(`(${expression})?.value===${JSON.stringify(value)}`),
      "actual selected option " + value,
    );
  }
  await selectOption(repoSelect, "/fixture/sdk-verified");
  await selectOption(tagSelect, "v2.4.1");
  await clickButton("Open source");
  const crossCommit = "c".repeat(40);
  const sourceTab = JSON.stringify([
    "repository-source",
    "/fixture/sdk-verified",
    crossCommit,
    "packages/sdk/src/index.ts",
  ]);
  const mrTab = JSON.stringify(["git.example.test", "team/navigation", 7]);
  const tab = (id) =>
    `[...document.querySelectorAll('[data-work-tab]')].find(b=>b.dataset.workTab===${JSON.stringify(id)})`;
  async function assertPinnedPanel() {
    await until(
      () =>
        evaluate(
          `(() => { const panel=document.getElementById("work-source-panel");const selected=${tab(sourceTab)};return selected?.getAttribute("aria-selected")==="true" && panel?.getAttribute("aria-labelledby")===selected.id && panel.innerText.includes("packages/sdk/src/index.ts:2") && panel.innerText.includes("Manually specified · v2.4.1") && panel.innerText.includes(${JSON.stringify(crossCommit.slice(0, 12))}) && panel.innerText.includes("Read-only preview") && panel.querySelector('[data-paged-source-line="1"]')?.textContent.endsWith("export function externalCount() { return 241; }") && !panel.innerText.includes("return 900;") && !panel.innerText.includes("return 999;") })()`,
        ),
      "actual source tab selected exact repository/version/line and read-only pinned bytes",
      30000,
    );
  }
  await assertPinnedPanel();
  const pinnedTrace = await getTrace();
  assertScope(pinnedTrace);
  const commitReads = pinnedTrace.filter(
    (r) => r.command === "git_code_source_commit",
  );
  assert.deepEqual(
    commitReads.map((r) => r.args),
    [{ repoPath: "/fixture/sdk-verified", kind: "tag", name: "v2.4.1" }],
  );
  const sourceReads = pinnedTrace.filter((r) =>
    r.command.startsWith("git_code_snapshot_"),
  );
  assert.ok(
    sourceReads.some((r) => r.command === "git_code_snapshot_listing") &&
      sourceReads.some(
        (r) =>
          r.command === "git_code_snapshot_file" &&
          r.args.filePath === "packages/sdk/package.json",
      ) &&
      sourceReads.some(
        (r) =>
          r.command === "git_code_snapshot_file" &&
          r.args.filePath === "packages/sdk/src/index.ts",
      ),
  );
  assert.ok(
    sourceReads.every(
      (r) =>
        r.args.repoPath === "/fixture/sdk-verified" &&
        r.args.revision === crossCommit,
    ),
    "all source reads stay on chosen repository pinned commit",
  );
  // Switch using the production WorkDocumentBar, which must preserve the
  // previous MR diff and the exact source document identity, without another
  // tag resolution or opening a mutable working checkout.
  await mouse(await hitElement(tab(mrTab), "retained MR tab"));
  await until(
    () =>
      evaluate(
        `(${tab(mrTab)})?.getAttribute("aria-selected")==="true" && !document.getElementById("work-source-panel") && !!document.querySelector('[data-diff-file-path="src/main.ts"][data-diff-head-sha="${"a".repeat(40)}"]') && [...document.querySelectorAll('td.diff-line-new-content')].some(e=>e.textContent.includes("result = externalCount() + 1"))`,
      ),
    "retained exact MR returned via actual work tab",
  );
  await mouse(
    await hitElement(tab(sourceTab), "retained immutable external source tab"),
  );
  await assertPinnedPanel();
  const reopenedTrace = await getTrace();
  assertScope(reopenedTrace);
  assert.equal(
    reopenedTrace.filter((r) => r.command === "git_code_source_commit").length,
    1,
    "reopening a pinned source tab never resolves the mutable tag again",
  );
  assert.ok(
    reopenedTrace
      .filter((r) => r.command.startsWith("git_code_snapshot_"))
      .every(
        (r) =>
          r.args.repoPath === "/fixture/sdk-verified" &&
          r.args.revision === crossCommit,
      ),
  );
  // Exact read-only command allowlist (mergeability is a read, unlike
  // merge). Reject any new/unexpected command rather than relying on a loose
  // prefix match or the transport merely rejecting writes.
  const allowedReads = new Set([
    "agent_progress_settings",
    "repo_origin_path",
    "forge_status",
    "git_remotes",
    "git_repo_identity",
    "forge_pr_view",
    "forge_pr_review_threads",
    "forge_pr_diff",
    "forge_pr_reactions",
    "git_status",
    "git_default_branch",
    "system_health",
    "git_branches",
    "get_secret",
    "forge_repo_labels",
    "forge_repo_write_access",
    "forge_pr_timeline",
    "gitlab_work_mr_statuses",
    "forge_pr_approvals",
    "forge_gl_mr_merge_state",
    "forge_pr_mergeability",
    "git_find_remote_pr_resolve",
    "git_pr_snapshot_comparison",
    "git_objects_present",
    "read_repo_syntax",
    "git_pr_snapshot_files",
    "git_pr_snapshot_file",
    "git_code_source_refs",
    "git_code_source_commit",
    "git_code_snapshot_listing",
    "git_code_snapshot_file",
  ]);
  assert.deepEqual(
    reopenedTrace.filter((r) => !allowedReads.has(r.command)),
    [],
    "source navigation must not request any unexpected or mutating command",
  );
  evidence(
    "GE-DIF-012",
    "cross-repo-manual-tag-pins-selected-checkout-immutable-source-tab",
    "split/light/cross-repo",
  );
  // Separate class member journey: the old/new declaration line and value differ.
  // The actual Ctrl-click must resolve the identifier to its class declaration.
  await send("Page.navigate", {
    url: fixture + "?theme=light&scenario=member",
  });
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("Counter") && !!document.querySelector("td.diff-line-new-content")',
      ),
    "class member comparison",
    30000,
  );
  for (const [side, line, revision, content] of [
    ["old", 2, "Old side · bbbbbbbb", "  private value = 17;"],
    ["new", 3, "New side · aaaaaaaa", "  private value = 97;"],
  ]) {
    const point = await definitionPoint(side, "value", "return this.value");
    await ctrl("keyDown");
    await mouse(point, 2);
    await ctrl("keyUp");
    await waitPreview(preview, "src/main.ts", line, revision, content);
    const trace = await getTrace();
    assertScope(trace);
    assert.ok(
      snapshots(trace).some(
        (r) =>
          r.command === "git_pr_snapshot_file" &&
          r.args.headSha === (side === "old" ? "b" : "a").repeat(40) &&
          r.args.filePath === "src/main.ts",
      ),
    );
    await closePreview();
  }
  assert.deepEqual(
    (await getTrace()).filter((r) => !allowedReads.has(r.command)),
    [],
  );
  evidence(
    "GE-DIF-011",
    "old-new-this-member-exact-class-declaration",
    "split/light/member",
  );
  // A real unavailable tracked source must not be silently represented as
  // complete reference coverage. Verify old and new exact revision/line
  // results, an explicit partial result banner, an actual refused read at
  // the boundary, and no guessed references to unavailable or namesake files.
  await send("Page.navigate", {
    url: fixture + "?theme=light&scenario=partial-references",
  });
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("result = local") && !!document.querySelector("td.diff-line-new-content")',
      ),
    "partial reference comparison",
    30000,
  );
  for (const [side, sha, line, revision] of [
    ["old", "b", 3, "Old side · bbbbbbbb"],
    ["new", "a", 4, "New side · aaaaaaaa"],
  ]) {
    const point = await definitionPoint(side, "total", "result = local");
    await mouse(point, 0, true);
    await clickButton("Find References");
    const groups = await until(
      () =>
        evaluate(
          `(()=>{const p=document.querySelector('${refDrawer}');if(!p||!p.innerText.includes("Partial results · Some files or dependencies were not analyzed."))return null;return [...p.querySelectorAll("[role=group]")].map(g=>({name:g.getAttribute("aria-label"),paths:[...g.querySelectorAll("button")].map(b=>b.textContent.trim())}));})()`,
        ),
      "explicit partial reference result banner",
      30000,
    );
    assert.ok(
      groups.some(
        (g) =>
          g.name === "Changed files" && g.paths.includes("src/main.ts:" + line),
      ),
    );
    assert.ok(
      groups.some(
        (g) =>
          g.name === "Unchanged files" && g.paths.includes("src/consumer.ts:3"),
      ),
    );
    assert.ok(
      !groups.some((g) =>
        g.paths.some(
          (path) =>
            path.includes("decoy.ts") ||
            path.includes("too-large-reference.ts"),
        ),
      ),
    );
    await clickButton("src/consumer.ts:3");
    await waitPreview(
      refDrawer,
      "src/consumer.ts",
      3,
      revision,
      "export const newConsumer = total();",
    );
    const trace = await getTrace();
    assertScope(trace);
    for (const filePath of ["src/too-large-reference.ts", "src/consumer.ts"]) {
      assert.ok(
        snapshots(trace).some(
          (r) =>
            r.command === "git_pr_snapshot_file" &&
            r.args.headSha === sha.repeat(40) &&
            r.args.filePath === filePath,
        ),
        "actual exact snapshot read " + filePath,
      );
    }
    await closePreview();
    await until(
      () => evaluate('!!document.querySelector("td.diff-line-new-content")'),
      "back to unchanged original comparison",
    );
  }
  assert.deepEqual(
    (await getTrace()).filter((r) => !allowedReads.has(r.command)),
    [],
  );
  evidence(
    "GE-DIF-012",
    "partial-unsupported-reference-old-new-exact-peek-no-guessed-target",
    "split/light/partial-references",
  );
  // Actual toolbar operations on the same exact MR snapshot. Use headless
  // Chromium's genuine isolated clipboard and exact synthetic settings writes.
  await send("Page.navigate", {
    url: fixture + "?theme=light&scenario=toolbar",
  });
  await until(
    () =>
      evaluate(
        'document.body?.innerText.includes("result = local") && !!document.querySelector("td.diff-line-new-content")',
      ),
    "actual toolbar comparison",
    30000,
  );
  await send("Browser.grantPermissions", {
    origin: new URL(fixture).origin,
    permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
  });
  const sentinel = "GE_NAVIGATION_SYNTHETIC_CLIPBOARD_SENTINEL";
  assert.equal(
    await evaluate(
      `navigator.clipboard.writeText(${JSON.stringify(sentinel)}).then(()=>true)`,
    ),
    true,
  );
  assert.equal(await evaluate("navigator.clipboard.readText()"), sentinel);
  await clickButton("Copy file path");
  await until(
    () => evaluate('navigator.clipboard.readText().then(t=>t==="src/main.ts")'),
    "actual exact clipboard file path",
  );
  assert.equal(await evaluate("navigator.clipboard.readText()"), "src/main.ts");
  const language = (title) =>
    `[...document.querySelectorAll('button[title]')].find(b=>b.title===${JSON.stringify(title)})`;
  await mouse(
    await hitElement(
      language("Syntax: TypeScript"),
      "TypeScript syntax control",
    ),
  );
  const input = await hitElement(
    `document.querySelector('input[placeholder="Search languages…"]')`,
    "actual syntax search",
  );
  await mouse(input);
  await send("Input.insertText", { text: "javascript" });
  await mouse(
    await hitElement(
      `[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="JavaScriptjavascript")`,
      "exact JavaScript language item",
    ),
  );
  await until(
    () => evaluate(`!!(${language("Syntax: JavaScript")})`),
    "actual JavaScript syntax selected",
  );
  const saved = () =>
    evaluate(
      'JSON.parse(document.documentElement.dataset.navigationToolbarSettings??"[]")',
    );
  await until(
    async () => (await saved()).some((s) => s.syntaxMap.ts === "javascript"),
    "exact persisted syntax preference",
  );
  await clickButton("Diff options");
  const radio = (name) =>
    `[...document.querySelectorAll('[role=radio]')].find(b=>b.labels?.[0]?.textContent.trim()===${JSON.stringify(name)}||document.getElementById(b.getAttribute("aria-labelledby"))?.textContent.trim()===${JSON.stringify(name)}||[...document.querySelectorAll("label")].some(l=>l.htmlFor===b.id&&l.textContent.trim()===${JSON.stringify(name)}))`;
  await mouse(await hitElement(radio("Unified"), "actual Unified diff option"));
  await until(
    async () => (await saved()).some((s) => s.diffViewMode === "unified"),
    "exact persisted Unified diff preference",
  );
  await until(
    () =>
      evaluate(
        '!!document.querySelector("tr[data-line] [data-line-new-num]") && !document.querySelector("td.diff-line-new-content")',
      ),
    "actual Unified diff rows",
  );
  const active = await evaluate("document.body.innerText");
  assert.ok(
    active.includes("const local = 97;") &&
      active.includes("const local = 17;"),
  );
  await until(
    async () =>
      (await getTrace()).filter((r) => r.command === "app_store_lock_release")
        .length === 2,
    "both exact settings lock releases",
  );
  const writes = await saved();
  assert.equal(writes.length, 2);
  assert.equal(writes[0].syntaxMap.ts, "javascript");
  assert.equal(writes[0].diffViewMode, "split");
  assert.equal(writes[1].diffViewMode, "unified");
  assert.deepEqual(writes[1], { ...writes[0], diffViewMode: "unified" });
  const trace = await getTrace();
  assertScope(trace);
  assert.deepEqual(
    trace.filter((r) => !allowedReads.has(r.command)),
    [
      { command: "app_store_lock_acquire", args: { store: "settings.json" } },
      {
        command: "app_store_lock_release",
        args: { id: "toolbar-settings-lock-1" },
      },
      { command: "app_store_lock_acquire", args: { store: "settings.json" } },
      {
        command: "app_store_lock_release",
        args: { id: "toolbar-settings-lock-2" },
      },
    ],
  );
  const currentIdentity = await evaluate(
    `(()=>{const g=document.querySelector('[data-diff-file-path="src/main.ts"]');return [g?.dataset.diffBeforePath,g?.dataset.diffBeforeRevision,g?.dataset.diffAfterPath,g?.dataset.diffAfterRevision]})()`,
  );
  assert.deepEqual(currentIdentity, [
    "src/main.ts",
    "b".repeat(40),
    "src/main.ts",
    "a".repeat(40),
  ]);
  evidence(
    "GE-DIF-014",
    "actual-copy-path-syntax-options-exact-source-no-unintended-write",
    "split/light/toolbar",
  );
  console.log("Exact MR source navigation on the production renderer passed");
} catch (error) {
  console.error(error);
  if (socket?.readyState === WebSocket.OPEN) {
    // Last-state diagnostics are optional; screenshot failures must not turn a failed journey green.
    const id = 999999;
    try {
      const reply = await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error("screenshot timeout")),
          3000,
        );
        socket.addEventListener("message", ({ data }) => {
          const msg = JSON.parse(data);
          if (msg.id === id) {
            clearTimeout(timeout);
            resolve(msg.result);
          }
        });
        socket.send(
          JSON.stringify({
            id,
            method: "Runtime.evaluate",
            params: {
              expression:
                "JSON.stringify({text:document.body?.innerText,trace:document.documentElement?.dataset.navigationTrace,html:document.querySelector('[data-mr-review-scroller]')?.outerHTML.slice(0,16000)})",
              returnByValue: true,
            },
          }),
        );
      });
      console.error("Navigation failure DOM:", reply?.result?.value);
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
