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

const scratch = await mkdtemp(path.join(os.tmpdir(), "gd-diff-caret-"));
// A persistent output directory makes it possible to reuse a successful
// production build if the browser runtime itself is unavailable.
const savedDist = process.env.GE_DIFF_CARET_FIXTURE_DIST;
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
  if (process.env.GE_DIFF_CARET_REUSE === "1") {
    assert.ok(
      savedDist,
      "GE_DIFF_CARET_REUSE needs GE_DIFF_CARET_FIXTURE_DIST",
    );
    await readFile(
      path.join(dist, "test/apple-review-browser/diff-caret/fixture.html"),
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
            "test/apple-review-browser/diff-caret/fixture.html",
          ),
        },
      },
    });
    if (savedDist) console.log(`Saved Diff caret fixture build: ${dist}`);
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
  const fixture = `http://127.0.0.1:${server.address().port}/test/apple-review-browser/diff-caret/fixture.html`;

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
    {
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, DISPLAY: "", WAYLAND_DISPLAY: "" },
    },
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
  await send("Runtime.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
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
  const head = "a".repeat(40),
    base = "b".repeat(40);
  const expected = {
    codeOld:
      "// 😀旧侧 Alpha\r\nconst before = '旧值🦊';\r\n// shared 文本\r\n",
    codeNew: "// 🧪新侧 Beta\r\nconst after = '新值🐱';\r\n// shared 文本\r\n",
    markdownOld: "# 😀旧标题\r\n\r\n旧正文 **粗体** 🦊\r\n",
    markdownNew: "# 🧪新标题\r\n\r\n新正文 **新加粗** 🐱\r\n",
    ordinary: "// 😀普通源文件\r\nconst value = '普通🦊';\r\n// 最后一行",
  };
  const rendered = {
    codeOld: expected.codeOld.replace(/\r\n/g, "\n").trimEnd(),
    codeNew: expected.codeNew.replace(/\r\n/g, "\n").trimEnd(),
    // Preserve rendered Markdown paragraphs and final newline, not the raw ** or # syntax.
    markdownOld: "😀旧标题\n\n旧正文 粗体 🦊\n",
    markdownNew: "🧪新标题\n\n新正文 新加粗 🐱\n",
    ordinary: expected.ordinary.replace(/\r\n/g, "\n"),
  };
  const bytes = Object.fromEntries(
    Object.entries(expected).map(([k, v]) => [
      k,
      {
        base64: Buffer.from(v, "utf8").toString("base64"),
        size: Buffer.byteLength(v, "utf8"),
        mime: null,
        tooLarge: false,
      },
    ]),
  );
  const readTrace = () =>
    evaluate('JSON.parse(document.documentElement.dataset.refreshTrace??"[]")');
  const verifyBytes = async () =>
    assert.deepEqual(
      await evaluate(
        "JSON.parse(document.documentElement.dataset.fixtureSnapshotBytes)",
      ),
      bytes,
    );
  const verifyReadOnly = async () =>
    assert.equal(
      await evaluate("document.documentElement.dataset.refreshViolation"),
      "",
    );
  const events = () =>
    evaluate('JSON.parse(document.documentElement.dataset.fixtureInput??"[]")');
  const keyboard = async (key, modifiers = 0) => {
    const codes = {
      Home: ["Home", 36],
      ArrowRight: ["ArrowRight", 39],
      ArrowLeft: ["ArrowLeft", 37],
      ArrowDown: ["ArrowDown", 40],
      a: ["KeyA", 65],
      c: ["KeyC", 67],
      x: ["KeyX", 88],
      Backspace: ["Backspace", 8],
      Delete: ["Delete", 46],
    };
    assert.ok(codes[key], key);
    const [code, windowsVirtualKeyCode] = codes[key];
    for (const type of ["keyDown", "keyUp"])
      await send("Input.dispatchKeyEvent", {
        type,
        key,
        code,
        windowsVirtualKeyCode,
        modifiers,
        ...(key === "x" && type === "keyDown"
          ? { text: "x", unmodifiedText: "x" }
          : {}),
      });
  };
  const active = '[data-flow-current="true"]';
  const codeHost = active + " [data-gd-diff-row-focus]";
  const mdHost = active + " [data-markdown-comparison]";
  const sourceHost = active + " pre[data-find-source]";
  const select = async (file) =>
    mouse(
      await hitElement(
        `document.querySelector('[role="treeitem"][data-path="${file}"]')`,
        file,
      ),
    );
  const exactFile = (file) =>
    until(
      () =>
        evaluate(
          `document.querySelector('${active}')?.dataset.reviewFlowPath===${JSON.stringify(file)}`,
        ),
      "active exact revision file " + file,
    );
  const scopeHost = (mode) =>
    mode === "code" ? codeHost : mode === "markdown" ? mdHost : sourceHost;
  const regionSelector = (mode, side) =>
    mode === "code"
      ? `.diff-line-${side}-content [data-template]`
      : mode === "markdown"
        ? `[data-markdown-text-region="${side}"]`
        : "pre[data-find-source]";
  function readCaret(mode, side) {
    return evaluate(`(()=>{
      const host=document.querySelector(${JSON.stringify(scopeHost(mode))}),s=getSelection(),node=s?.focusNode,p=node?.parentElement,a=s?.anchorNode?.parentElement;
      const region=${mode === "source" ? "host" : "p?.closest(" + JSON.stringify(regionSelector(mode, side)) + ")"};
      const other=${mode === "source" ? "host" : "a?.closest(" + JSON.stringify(regionSelector(mode, side)) + ")"};
      let offset=null,anchor=null;if(region&&node&&region.contains(node)){const r=document.createRange();r.selectNodeContents(region);r.setEnd(node,s.focusOffset);offset=r.toString().length;}
      if(other&&s?.anchorNode&&other.contains(s.anchorNode)){const r=document.createRange();r.selectNodeContents(other);r.setEnd(s.anchorNode,s.anchorOffset);anchor=r.toString().length;}
      return {focused:!!host&&document.activeElement===host,readonly:!!host&&!host.isContentEditable&&!p?.isContentEditable,caret:${mode === "source" ? "!!host?.parentElement.querySelector('[data-source-caret]:not([hidden])')" : "!!host?.querySelector('[data-rendered-text-caret]:not([hidden])')"},side:!!region&&!!other,offset,anchor,collapsed:s?.isCollapsed,text:s?.toString(),region:region?.textContent};
    })()`);
  }
  async function clickGlyph(mode, side, token) {
    const where =
      mode === "source"
        ? sourceHost
        : scopeHost(mode) + " " + regionSelector(mode, side);
    const point = await until(
      () =>
        evaluate(`(()=>{
      const nodes=[...document.querySelectorAll(${JSON.stringify(where)})].filter(n=>!n.closest('[inert],[hidden],[aria-hidden="true"]')&&n.textContent.includes(${JSON.stringify(token)}));
      if(nodes.length!==1)return null;
      const root=nodes[0],text=root.textContent,offset=text.indexOf(${JSON.stringify(token)})+${token.length - 2},walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      let consumed=0;for(let n=walker.nextNode();n;n=walker.nextNode()){
        const i=offset-consumed;consumed+=n.length;if(i<0||i>=n.length)continue;
        const range=document.createRange();range.setStart(n,i);range.setEnd(n,i+1);const rect=range.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
        if(rect.width&&rect.height&&root.contains(document.elementFromPoint(x,y)))return {x,y};
      }return null;
    })()`),
      "actual visible glyph " + mode + " " + side + " " + token,
    );
    await mouse(point);
    await until(
      async () => {
        const c = await readCaret(mode, side);
        return (
          c.focused &&
          c.readonly &&
          c.caret &&
          c.collapsed &&
          c.side &&
          c.region?.includes(token)
        );
      },
      "visible immutable caret " + mode + " " + side,
    );
  }
  // An isolated headless browser (no X11/Wayland display), unique user profile,
  // real Chromium clipboard permissions only for this loopback fixture origin.
  // Never read until a known synthetic sentinel was successfully established.
  await send("Browser.grantPermissions", {
    origin: new URL(fixture).origin,
    permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"],
  });
  let copySequence = 0;
  async function copy(expectedText) {
    const sentinel = "GE_SYNTHETIC_CARET_SENTINEL_" + ++copySequence;
    assert.equal(
      await evaluate(
        `navigator.clipboard.writeText(${JSON.stringify(sentinel)}).then(()=>true)`,
      ),
      true,
    );
    assert.equal(await evaluate("navigator.clipboard.readText()"), sentinel);
    const before = (await events()).length;
    await keyboard("c", 2);
    await until(async () => {
      const e = (await events()).slice(before);
      return e.length === 1 && e[0].trusted === true && e[0].type === "copy";
    }, "actual trusted Chromium Copy event");
    let lastClipboard;
    try {
      await until(
        async () => {
          lastClipboard = await evaluate("navigator.clipboard.readText()");
          return lastClipboard === expectedText;
        },
        "actual exact isolated browser clipboard " +
          JSON.stringify(expectedText),
        10000,
      );
    } catch (error) {
      console.error(
        "Clipboard mismatch",
        JSON.stringify({
          expected: expectedText,
          actual: lastClipboard,
          markdown: await evaluate(
            `[...document.querySelectorAll('[data-markdown-text-region]')].map(n=>({side:n.dataset.markdownTextRegion,text:n.textContent,html:n.innerHTML.slice(0,400)}))`,
          ),
          event: (await events()).at(-1),
        }),
      );
      throw error;
    }
    assert.equal((await events()).length, before + 1, "one actual copy event");
  }
  function currentText(mode, side) {
    const where =
      mode === "source"
        ? sourceHost
        : scopeHost(mode) + " " + regionSelector(mode, side);
    return evaluate(
      `[...document.querySelectorAll(${JSON.stringify(where)})].filter(n=>!n.closest('[inert],[hidden],[aria-hidden="true"]')).map(n=>n.textContent)`,
    );
  }
  async function inspectSide(mode, side, token, prefix, emoji, whole) {
    await clickGlyph(mode, side, token);
    await keyboard("Home");
    await until(async () => {
      const c = await readCaret(mode, side);
      return c.collapsed && c.offset === 0 && c.caret;
    }, "actual source line start");
    for (let i = 0; i < prefix; i++) await keyboard("ArrowRight");
    const before = await readCaret(mode, side);
    assert.equal(before.offset, prefix);
    await keyboard("ArrowRight", 8);
    const scalar = await readCaret(mode, side);
    assert.equal(
      scalar.text,
      emoji,
      "whole non-BMP scalar selected, never half a surrogate",
    );
    assert.equal(scalar.anchor, prefix);
    assert.equal(scalar.offset, prefix + 2);
    assert.equal(scalar.readonly, true);
    assert.equal(scalar.side, true);
    await copy(emoji);
    await keyboard("a", 2);
    const full = await readCaret(mode, side);
    assert.equal(full.collapsed, false);
    assert.equal(full.side, true, "selection endpoints remain on chosen side");
    await copy(whole);
    await keyboard("ArrowRight");
    const surfaceText = async () =>
      mode === "source"
        ? await currentText(mode, side)
        : [await currentText(mode, "old"), await currentText(mode, "new")];
    const beforeText = await surfaceText();
    // Passive observer only: verify actual edit attempts reached the exact
    // read-only host via real Chromium input, not an ignored synthetic event.
    await evaluate(
      `(()=>{if(window.__geCaretEditProbe)throw Error("stale probe");const trace=[];const host=document.querySelector(${JSON.stringify(scopeHost(mode))});const onKey=e=>{if(["x","Backspace","Delete"].includes(e.key))trace.push({key:e.key,trusted:e.isTrusted,atHost:e.target===host,editable:e.target.isContentEditable});};document.addEventListener("keydown",onKey,true);window.__geCaretEditProbe={trace,finish:()=>document.removeEventListener("keydown",onKey,true)};return true;})()`,
    );
    await keyboard("x");
    await keyboard("Backspace");
    await keyboard("Delete");
    assert.deepEqual(
      await evaluate(
        `(()=>{const p=window.__geCaretEditProbe;p.finish();delete window.__geCaretEditProbe;return p.trace;})()`,
      ),
      ["x", "Backspace", "Delete"].map((key) => ({
        key,
        trusted: true,
        atHost: true,
        editable: false,
      })),
    );
    const afterText = await surfaceText();
    assert.deepEqual(
      afterText,
      beforeText,
      "actual typing/deletion did not edit immutable source",
    );
    const read = await readCaret(mode, side);
    assert.equal(read.readonly, true);
    assert.equal(read.focused, true);
    await verifyReadOnly();
    await verifyBytes();
  }
  await send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  for (const theme of ["light", "dark"]) {
    await send("Page.navigate", { url: fixture + "?theme=" + theme });
    await until(
      () =>
        evaluate(
          'document.body?.innerText.includes("Immutable Unicode caret fixture overview")',
        ),
      "actual MR Conversation " + theme,
    );
    assert.equal(
      await evaluate('document.documentElement.classList.contains("dark")'),
      theme === "dark",
      "actual applied theme",
    );
    await verifyBytes();
    await mouse(
      await hitElement(
        `document.querySelector('[data-review-section="files"]')`,
        "Changes",
      ),
    );
    await select("unicode.ts");
    await exactFile("unicode.ts");
    // Source path, immutable SHA metadata and actual split rendered lines.
    await until(
      () =>
        evaluate(
          `document.querySelector('${active} [data-diff-file-path="unicode.ts"][data-diff-head-sha="${head}"] [data-gd-diff-row-focus]')?.querySelector('.diff-line-old-content')&&!!document.querySelector('${codeHost} .diff-line-new-content')`,
        ),
      "actual split both sides",
    );
    await inspectSide("code", "old", "Alpha", 3, "😀", rendered.codeOld);
    await inspectSide("code", "new", "Beta", 3, "🧪", rendered.codeNew);
    await verifyReadOnly();
    const codeReads = await readTrace();
    assert.ok(
      codeReads.some(
        (r) =>
          r.command === "forge_pr_diff" &&
          r.args.expectedComparison?.headSha === head &&
          r.args.expectedComparison?.refs.baseSha === base,
      ),
    );
    assert.ok(
      codeReads.some(
        (r) =>
          r.command === "git_pr_snapshot_comparison" &&
          r.args.filePath === "unicode.ts" &&
          r.args.headSha === head,
      ),
    );
    evidence(
      "GE-DIF-008",
      "unicode-crlf-split-code-both-side-exact-scalar-and-column-copy-no-edit",
      "split/" + theme,
    );

    await select("unicode.md");
    await exactFile("unicode.md");
    // Default rendered Markdown comparison, actual two-sided read-only text.
    await until(
      () =>
        evaluate(
          `!!document.querySelector('${mdHost} [data-markdown-text-region="old"]')&&!!document.querySelector('${mdHost} [data-markdown-text-region="new"]')`,
        ),
      "actual Markdown Diff",
    );
    await inspectSide(
      "markdown",
      "old",
      "旧标题",
      0,
      "😀",
      rendered.markdownOld,
    );
    await inspectSide(
      "markdown",
      "new",
      "新标题",
      0,
      "🧪",
      rendered.markdownNew,
    );
    const mdReads = await readTrace();
    assert.ok(
      mdReads.some(
        (r) =>
          r.command === "git_pr_snapshot_comparison" &&
          r.args.filePath === "unicode.md" &&
          r.args.headSha === head,
      ),
    );
    evidence(
      "GE-DIF-008",
      "unicode-crlf-rendered-markdown-both-side-exact-scalar-and-column-copy-no-edit",
      "split/" + theme,
    );

    await mouse(
      await hitElement(
        `document.querySelector('button[aria-label="File scope: MR changes"]')`,
        "All files scope",
      ),
    );
    await select("ordinary.ts");
    await exactFile("ordinary.ts");
    await until(
      () =>
        evaluate(
          `document.querySelector('${sourceHost}')?.textContent===${JSON.stringify(rendered.ordinary)}`,
        ),
      "exact ordinary CRLF source normalized to displayed LF",
    );
    // The source-only path uses the actual PrSourceFile / HighlightedCode and
    // browser native Copy. Selection must contain only its source, not gutter
    // numbers, MR labels, or changes from other files.
    await inspectSide(
      "source",
      "text",
      "普通源文件",
      3,
      "😀",
      rendered.ordinary,
    );
    const sourceReads = await readTrace();
    assert.ok(
      sourceReads.some(
        (r) =>
          r.command === "git_pr_snapshot_files" &&
          r.args.headSha === head &&
          r.args.lens === "origin",
      ),
    );
    assert.ok(
      sourceReads.some(
        (r) =>
          r.command === "git_pr_snapshot_file" &&
          r.args.filePath === "ordinary.ts" &&
          r.args.headSha === head &&
          r.args.lens === "origin",
      ),
    );
    await verifyReadOnly();
    await verifyBytes();
    evidence(
      "GE-DIF-008",
      "unicode-crlf-ordinary-immutable-source-exact-native-copy-no-edit",
      "split/" + theme,
    );
  }
  assert.deepEqual(blocked, [], "no actual external network");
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
      console.error("Diff caret failure DOM:", reply?.result?.value);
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
